import { randomUUID } from "node:crypto";
import { creditEntries, jobs } from "@image-api/db";
import { makeTestImage } from "@image-api/images/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connectServices, uploadForm } from "../../../../tests/services.ts";

const services = await connectServices();
let photo: Buffer;
let otherPhoto: Buffer;

beforeAll(async () => {
  photo = await makeTestImage(60, 40);
  otherPhoto = await makeTestImage(40, 60);
});
afterAll(() => services.close());

/** An app whose requests belong to a new account, with every stored file tracked. */
async function appWithCredits(credits: number) {
  const accountId = await services.createAccount(credits);
  const stored = new Set<string>();
  const storage: typeof services.storage = {
    ...services.storage,
    put: async (key, ...rest) => {
      await services.storage.put(key, ...rest);
      stored.add(key);
    },
    delete: async (key) => {
      await services.storage.delete(key);
      stored.delete(key);
    },
  };
  const app = await services.buildApp({ as: accountId, storage });
  return {
    app,
    stored,
    balance: () => services.getBalance(accountId),
    jobCount: () => services.db.$count(jobs, eq(jobs.accountId, accountId)),
    submit: (options: { file?: Buffer; key?: string; fields?: Record<string, string> } = {}) =>
      app.inject({
        method: "POST",
        url: "/v1/jobs",
        headers: options.key ? { "idempotency-key": options.key } : {},
        payload: uploadForm(options.file ?? photo, options.fields),
      }),
  };
}

const countBy = (responses: { statusCode: number }[], status: number) =>
  responses.filter(({ statusCode }) => statusCode === status).length;

test("a job costs one credit and the account shows what is left", async () => {
  const { app, submit } = await appWithCredits(5);
  expect((await submit()).statusCode).toBe(202);
  expect((await app.inject("/v1/account")).json()).toEqual({ name: "Test", credits: 4 });
});

test("50 requests at once with 10 credits: exactly 10 are accepted", async () => {
  const { submit, balance, jobCount, stored } = await appWithCredits(10);
  const responses = await Promise.all(Array.from({ length: 50 }, () => submit()));
  expect(countBy(responses, 202)).toBe(10);
  expect(countBy(responses, 402)).toBe(40);
  expect(await balance()).toBe(0);
  expect(await jobCount()).toBe(10);
  expect(stored.size).toBe(10); // Files from refused requests are cleaned up.
});

test("without credits the request is refused with a clear reason", async () => {
  const { submit, stored } = await appWithCredits(0);
  const response = await submit();
  expect(response.statusCode).toBe(402);
  expect(response.json().error.code).toBe("insufficient_credits");
  expect(stored.size).toBe(0);
});

test("refuses uploads it has no memory for, then recovers", async () => {
  const { submit, balance, stored } = await appWithCredits(20);
  const file = Buffer.concat([photo, Buffer.alloc(9 * 1024 * 1024)]);
  const responses = await Promise.all(Array.from({ length: 10 }, () => submit({ file })));
  const accepted = countBy(responses, 202);
  expect(countBy(responses, 503)).toBe(10 - accepted);
  expect(accepted).toBeLessThan(10);
  expect(responses.find((r) => r.statusCode === 503)!.json().error.code).toBe("server_busy");
  expect(await balance()).toBe(20 - accepted);
  expect(stored.size).toBe(accepted);

  // All the memory is given back, whatever happened to the uploads.
  const later = await Promise.all(Array.from({ length: 3 }, () => submit({ file })));
  expect(countBy(later, 202)).toBe(3);
});

test("rejected uploads cost nothing", async () => {
  const { submit, balance } = await appWithCredits(3);
  expect((await submit({ file: Buffer.from("text") })).statusCode).toBe(415);
  expect((await submit({ fields: { width: "0" } })).statusCode).toBe(400);
  expect(await balance()).toBe(3);
});

test("resending with the same key returns the first job and costs nothing", async () => {
  const { submit, balance } = await appWithCredits(1);
  const key = randomUUID();
  const first = await submit({ key, fields: { width: "20" } });
  const second = await submit({ key, fields: { width: "20" } });

  expect(first.headers["idempotent-replayed"]).toBeUndefined();
  expect(second.headers["idempotent-replayed"]).toBe("true");
  expect(second.json()).toEqual(first.json());
  expect(await balance()).toBe(0); // The replay works even with no credits left.
});

test("20 identical requests at once with one key create and charge one job", async () => {
  const { submit, balance, jobCount, stored } = await appWithCredits(10);
  const key = randomUUID();
  const responses = await Promise.all(Array.from({ length: 20 }, () => submit({ key })));
  expect(countBy(responses, 202)).toBe(20);
  expect(new Set(responses.map((response) => response.json().id)).size).toBe(1);
  expect(await balance()).toBe(9);
  expect(await jobCount()).toBe(1);
  expect(stored.size).toBe(1);
});

test("reusing a key for something else is refused", async () => {
  const { submit, balance } = await appWithCredits(5);
  const key = randomUUID();
  await submit({ key });
  for (const change of [{ file: otherPhoto }, { fields: { width: "20" } }]) {
    const response = await submit({ key, ...change });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("idempotency_key_reused");
  }
  expect(await balance()).toBe(4);
});

test("accounts cannot see each other's jobs or clash over keys", async () => {
  const one = await appWithCredits(1);
  const two = await appWithCredits(1);
  const first = await one.submit({ key: "same-key" });
  const second = await two.submit({ key: "same-key" });
  expect(second.statusCode).toBe(202);
  expect(second.json().id).not.toBe(first.json().id);
  expect((await two.app.inject(`/v1/jobs/${first.json().id}`)).statusCode).toBe(404);
});

test("rejects unusable keys", async () => {
  const { submit } = await appWithCredits(1);
  for (const key of ["has a space", "x".repeat(256)]) {
    const response = await submit({ key });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("invalid_idempotency_key");
  }
});

test("the ledger refuses a second charge for the same job", async () => {
  const { submit } = await appWithCredits(5);
  const { id } = (await submit()).json();
  const { accountId } = await services.getJob(id);
  await expect(
    services.db.insert(creditEntries).values({ accountId, jobId: id, amount: -1, reason: "job" }),
  ).rejects.toThrow();
});
