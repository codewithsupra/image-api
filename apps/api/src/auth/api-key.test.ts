import { apiKeys, createApiKey, findApiKeyAccount, listApiKeys, revokeApiKey } from "@image-api/db";
import { makeTestImage } from "@image-api/images/testing";
import { eq } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { connectServices, uploadForm } from "../../../../tests/services.ts";

const services = await connectServices();
const app = await services.buildApp({ as: null });
const limited: string[] = [];
afterAll(async () => {
  if (limited.length) await services.redis.del(limited);
  await services.close();
});

const getAccount = (authorization?: string) =>
  app.inject({ url: "/v1/account", headers: authorization ? { authorization } : {} });

test("a key gives access to its own account until it is cancelled", async () => {
  const accountId = await services.createAccount(7);
  const { id, key } = await createApiKey(services.db, accountId, "Mine");
  expect((await getAccount(`Bearer ${key}`)).json()).toEqual({ name: "Test", credits: 7 });

  await revokeApiKey(services.db, accountId, id);
  const refused = await getAccount(`Bearer ${key}`);
  expect(refused.statusCode).toBe(401);
  expect(refused.json().error.code).toBe("invalid_api_key");
});

test("every /v1 address refuses requests without a working key", async () => {
  const attempts = [
    { method: "GET", url: "/v1/account" },
    { method: "POST", url: "/v1/jobs" },
    { method: "GET", url: "/v1/jobs/00000000-0000-4000-8000-000000000000" },
  ] as const;
  for (const attempt of attempts) {
    const response = await app.inject(attempt);
    expect(response.statusCode).toBe(401);
    expect(response.headers["www-authenticate"]).toBe("Bearer");
    expect(response.json().error.code).toBe("missing_api_key");
  }
  for (const wrong of ["Bearer ik_wrong", "Basic abc", "Bearer ", "ik_wrong"]) {
    expect((await getAccount(wrong)).statusCode).toBe(401);
  }
});

test("the database never holds a key itself", async () => {
  const { id, key, prefix } = await createApiKey(services.db, services.accountId, "Secret");
  const [row] = await services.db.select().from(apiKeys).where(eq(apiKeys.id, id));
  expect(JSON.stringify(row)).not.toContain(key.slice(prefix.length));
  // Knowing what is stored must not be enough to get in.
  expect(await findApiKeyAccount(services.db, row!.hash)).toBeNull();
});

test("notes when a key was last used, at most once a minute", async () => {
  const accountId = await services.createAccount(1);
  const { key } = await createApiKey(services.db, accountId, "Used");
  const lastUsed = async () => (await listApiKeys(services.db, accountId))[0]!.lastUsedAt;
  expect(await lastUsed()).toBeNull();
  await getAccount(`Bearer ${key}`);
  const first = await lastUsed();
  expect(first).not.toBeNull();
  await getAccount(`Bearer ${key}`);
  expect(await lastUsed()).toEqual(first);
});

test("each account can send 60 images a minute, whichever key it uses", async () => {
  const photo = await makeTestImage(20, 20);
  const accountId = await services.createAccount(100);
  limited.push(`rate:account:${accountId}`);
  const keys = await Promise.all(
    ["One", "Two"].map((name) => createApiKey(services.db, accountId, name)),
  );
  // Requests without an image are refused later, so they cost nothing but still count.
  const send = (index: number, payload: FormData | object = {}) =>
    app.inject({
      method: "POST",
      url: "/v1/jobs",
      headers: { authorization: `Bearer ${keys[index % 2]!.key}` },
      payload,
    });
  await Promise.all(Array.from({ length: 59 }, (_, index) => send(index)));
  expect((await send(0, uploadForm(photo))).statusCode).toBe(202);

  const refused = await send(1, uploadForm(photo));
  expect(refused.statusCode).toBe(429);
  expect(refused.json().error.message).toMatch(
    /^You can send 60 images a minute\. Try again in \d+ seconds?\.$/,
  );
  expect(await services.getBalance(accountId)).toBe(99);
  // Other accounts are not affected.
  expect((await (await services.buildApp()).inject("/v1/account")).statusCode).toBe(200);
});
