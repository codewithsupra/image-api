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

test("keeps results small enough for the free server", async () => {
  const optionsFor = async (fields: Record<string, string>) => {
    const response = await app.inject({
      method: "POST",
      url: "/playground/jobs",
      remoteAddress: newVisitor(),
      payload: uploadForm(photo, fields),
    });
    return (await services.getJob(response.json().id)).options;
  };
  expect(await optionsFor({ width: "4000", height: "4000" })).toMatchObject({
    width: 1600,
    height: 2400,
  });
  expect(await optionsFor({})).toMatchObject({ width: 1600, height: 2400 });
  expect(await optionsFor({ width: "800" })).toMatchObject({ width: 800 });
});

test("refuses files over 5 MB, which /v1 still accepts", async () => {
  const large = Buffer.concat([photo, Buffer.alloc(5 * 1024 * 1024)]);
  const send = (url: string) =>
    app.inject({ method: "POST", url, remoteAddress: newVisitor(), payload: uploadForm(large) });
  const refused = await send("/playground/jobs");
  expect(refused.statusCode).toBe(413);
  expect(refused.json().error.message).toBe("The file is over the 5 MB limit.");
  expect((await send("/v1/jobs")).statusCode).toBe(202);
});

test("tells visitors apart behind a proxy, using only the trusted header", async () => {
  const proxied = await services.buildApp({ clientIpHeader: "x-real-visitor" });
  const [proxy, first, second] = [newVisitor(), newVisitor(), newVisitor()];
  const remaining = async (headers: Record<string, string>) => {
    const response = await proxied.inject({
      method: "POST",
      url: "/playground/jobs",
      remoteAddress: proxy,
      headers,
      payload: {},
    });
    return response.headers["ratelimit-remaining"];
  };
  expect(await remaining({ "x-real-visitor": first })).toBe("9");
  expect(await remaining({ "x-real-visitor": second })).toBe("9");
  expect(await remaining({ "x-real-visitor": first, "x-forwarded-for": second })).toBe("8");
  expect(await remaining({ "x-real-visitor": "nonsense" })).toBe("9"); // Counts the proxy.
});

test("/v1 is switched off unless it is given an account", async () => {
  const closed = await services.buildApp({ accountId: undefined });
  expect((await closed.inject("/v1/account")).statusCode).toBe(404);
  expect((await closed.inject({ method: "POST", url: "/v1/jobs" })).statusCode).toBe(404);
  expect((await closed.inject("/playground/status")).statusCode).toBe(200);
});

test("refuses large AVIF images, which need the most memory to open", async () => {
  const send = async (width: number) =>
    app.inject({
      method: "POST",
      url: "/playground/jobs",
      remoteAddress: newVisitor(),
      payload: uploadForm(await makeTestImage(width, 2_000, "avif")),
    });
  expect((await send(3_010)).json().error.code).toBe("image_too_large");
  expect((await send(100)).statusCode).toBe(202);
});
