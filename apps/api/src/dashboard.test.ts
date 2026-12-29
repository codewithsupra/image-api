import { randomUUID } from "node:crypto";
import { createSession, MAX_API_KEYS } from "@image-api/db";
import { makeTestImage } from "@image-api/images/testing";
import type { InjectOptions } from "fastify";
import { afterAll, expect, test } from "vitest";
import { connectServices, uploadForm } from "../../../tests/services.ts";

const WEB = "http://web.test";
const services = await connectServices();
const app = await services.buildApp({ as: null, webOrigin: WEB });
afterAll(() => services.close());

/** Someone signed in to a new account, using the website. */
async function newPerson(credits = 5) {
  const accountId = await services.createAccount(credits);
  const session = await createSession(services.db, accountId);
  const send = (options: InjectOptions) =>
    app.inject({ headers: { origin: WEB }, cookies: { session }, ...options });
  return {
    send,
    view: async () => (await send({ url: "/dashboard" })).json(),
    createKey: (name: unknown = "My key") =>
      send({ method: "POST", url: "/dashboard/keys", payload: { name } }),
    cancelKey: (id: string) => send({ method: "DELETE", url: `/dashboard/keys/${id}` }),
  };
}
const submitWith = async (key: string) =>
  app.inject({
    method: "POST",
    url: "/v1/jobs",
    headers: { authorization: `Bearer ${key}` },
    payload: uploadForm(await makeTestImage(40, 20)),
  });

test("create a key, use it, see the image, cancel the key", async () => {
  const person = await newPerson();
  const created = await person.createKey("  Laptop ");
  expect(created.statusCode).toBe(201);
  const { key, ...shown } = created.json();
  expect(shown).toMatchObject({ name: "Laptop", prefix: key.slice(0, 9), lastUsedAt: null });

  const job = (await submitWith(key)).json();
  const view = await person.view();
  expect(view).toMatchObject({ credits: 4, keys: [{ id: shown.id }], jobs: [job] });
  expect(JSON.stringify(view)).not.toContain(key); // Shown once, never again.

  expect((await person.cancelKey(shown.id)).statusCode).toBe(204);
  expect((await submitWith(key)).statusCode).toBe(401);
  expect((await person.view()).keys).toEqual([]);
  expect((await person.cancelKey(shown.id)).statusCode).toBe(404);
});

test("nobody can see or cancel what belongs to someone else", async () => {
  const [ana, ben] = [await newPerson(), await newPerson()];
  const { id, key } = (await ana.createKey()).json();
  await submitWith(key);

  expect(await ben.view()).toMatchObject({ credits: 5, keys: [], jobs: [] });
  expect((await ben.cancelKey(id)).statusCode).toBe(404);
  expect((await submitWith(key)).statusCode).toBe(202);
});

test("10 requests at once cannot create more than the allowed keys", async () => {
  const person = await newPerson();
  const responses = await Promise.all(Array.from({ length: 10 }, () => person.createKey()));
  const created = responses.filter(({ statusCode }) => statusCode === 201);
  expect(created).toHaveLength(MAX_API_KEYS);
  const refused = responses.find(({ statusCode }) => statusCode !== 201)!;
  expect(refused.statusCode).toBe(409);
  expect(refused.json().error.code).toBe("too_many_keys");

  await person.cancelKey(created[0]!.json().id);
  expect((await person.createKey()).statusCode).toBe(201);
});

test("needs a working session, and an API key is not one", async () => {
  const person = await newPerson();
  const { key } = (await person.createKey()).json();
  for (const headers of [{}, { cookie: "session=wrong" }, { authorization: `Bearer ${key}` }]) {
    const response = await app.inject({ url: "/dashboard", headers });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("not_signed_in");
  }
});

test("other websites cannot make changes with someone's session", async () => {
  const person = await newPerson();
  for (const headers of [{}, { origin: "http://evil.test" }, { origin: "null" }]) {
    const payload = { name: "Forged" };
    const response = await person.send({
      method: "POST",
      url: "/dashboard/keys",
      payload,
      headers,
    });
    expect(response.statusCode).toBe(403);
  }
  expect((await person.view()).keys).toEqual([]);
});

test("rejects unusable names and IDs", async () => {
  const person = await newPerson();
  for (const name of ["", "   ", "x".repeat(51), 5, undefined]) {
    const response = await person.send({
      method: "POST",
      url: "/dashboard/keys",
      payload: { name },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("invalid_name");
  }
  for (const id of ["not-an-id", randomUUID()]) {
    expect((await person.cancelKey(id)).statusCode).toBe(404);
  }
});

test("shows the 20 newest images first, and is never cached", async () => {
  const person = await newPerson(25);
  const { key } = (await person.createKey()).json();
  const ids: string[] = [];
  for (let i = 0; i < 22; i++) ids.push((await submitWith(key)).json().id);
  const response = await person.send({ url: "/dashboard" });
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.json().jobs.map((job: { id: string }) => job.id)).toEqual(
    ids.reverse().slice(0, 20),
  );
});
