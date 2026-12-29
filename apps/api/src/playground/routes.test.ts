import { randomUUID } from "node:crypto";
import {
  accounts,
  PLAYGROUND_ACCOUNT_ID,
  PLAYGROUND_DAILY_CREDITS,
  refillPlayground,
} from "@image-api/db";
import { makeTestImage } from "@image-api/images/testing";
import { eq, sql } from "drizzle-orm";
import { Redis } from "ioredis";
import { afterAll, expect, test } from "vitest";
import { connectServices, uploadForm } from "../../../../tests/services.ts";
import { visitorKey } from "./rate-limit.ts";

const services = await connectServices();
const app = await services.buildApp();
const photo = await makeTestImage(60, 40);
const usedKeys: string[] = [];
afterAll(async () => {
  if (usedKeys.length) await services.redis.del(usedKeys);
  await services.close();
});

/** A visitor nobody has seen before, so test runs don't share a limit. */
function newVisitor() {
  const ip = `2001:db8:${randomUUID().slice(0, 4)}:${randomUUID().slice(0, 4)}::1`;
  usedKeys.push(`rate:playground:${visitorKey(ip)}`);
  return ip;
}
const submit = (remoteAddress: string, target = app) =>
  target.inject({
    method: "POST",
    url: "/playground/jobs",
    remoteAddress,
    payload: uploadForm(photo, { width: "20" }),
  });
const playgroundBalance = () => services.getBalance(PLAYGROUND_ACCOUNT_ID);

test("anyone can submit an image, paid for by the playground account", async () => {
  const response = await submit(newVisitor());
  expect(response.statusCode).toBe(202);
  expect(response.headers["ratelimit-remaining"]).toBe("9");
  expect(await playgroundBalance()).toBe(PLAYGROUND_DAILY_CREDITS - 1);
  expect(await services.getBalance()).toBe(100);

  const { id } = response.json();
  expect((await app.inject(`/playground/jobs/${id}`)).statusCode).toBe(200);
  expect((await app.inject(`/v1/jobs/${id}`)).statusCode).toBe(404);
});

test("each visitor gets 10 images an hour", async () => {
  const visitor = newVisitor();
  const responses = await Promise.all(Array.from({ length: 12 }, () => submit(visitor)));
  expect(responses.filter(({ statusCode }) => statusCode === 202)).toHaveLength(10);

  const refused = responses.find(({ statusCode }) => statusCode === 429)!;
  expect(refused.json().error).toMatchObject({
    code: "rate_limited",
    message: "You have used your 10 images for this hour. Try again in 60 minutes.",
  });
  expect(Number(refused.headers["retry-after"])).toBeGreaterThan(3_500);
  expect((await submit(newVisitor())).statusCode).toBe(202);
});

test("an IPv6 visitor cannot get more by changing address within their block", () => {
  expect(visitorKey("2001:db8:1:2::1")).toBe(visitorKey("2001:db8:1:2:ffff::9"));
  expect(visitorKey("2001:db8:1:2::1")).not.toBe(visitorKey("2001:db8:1:3::1"));
  expect(visitorKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
});

test("still works while Redis is down", async () => {
  const redis = new Redis("redis://127.0.0.1:1", { maxRetriesPerRequest: 1 });
  redis.on("error", () => {});
  const offline = await services.buildApp({ redis });
  expect((await submit(newVisitor(), offline)).statusCode).toBe(202);
  redis.disconnect();
});

test("does not fetch web addresses", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/playground/jobs",
    remoteAddress: newVisitor(),
    payload: { url: "https://example.com/photo.jpg" },
  });
  expect(response.statusCode).toBe(400);
});

test("only the website may call it from a browser", async () => {
  const status = (origin: string) => app.inject({ url: "/playground/status", headers: { origin } });
  expect((await status("http://web.test")).headers["access-control-allow-origin"]).toBe(
    "http://web.test",
  );
  // The browser compares this with the page's own address and refuses a mismatch.
  expect((await status("http://evil.test")).headers["access-control-allow-origin"]).not.toBe(
    "http://evil.test",
  );
  const v1 = await app.inject({ url: "/v1/account", headers: { origin: "http://web.test" } });
  expect(v1.headers["access-control-allow-origin"]).toBeUndefined();
});

test("refills to the daily allowance once a day", async () => {
  const spend = (credits: number) =>
    services.db.transaction(async (tx) => {
      await tx.execute(sql`insert into credit_entries (account_id, amount, reason)
        values (${PLAYGROUND_ACCOUNT_ID}, ${-credits}, 'grant')`);
      await tx
        .update(accounts)
        .set({ balance: sql`${accounts.balance} - ${credits}` })
        .where(eq(accounts.id, PLAYGROUND_ACCOUNT_ID));
    });
  await refillPlayground(services.db);
  await spend(await playgroundBalance());
  await refillPlayground(services.db);
  expect(await playgroundBalance()).toBe(0);
  expect((await submit(newVisitor())).statusCode).toBe(402);

  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1_000);
  await Promise.all([1, 2, 3].map(() => refillPlayground(services.db, tomorrow)));
  expect(await playgroundBalance()).toBe(PLAYGROUND_DAILY_CREDITS);
});
