import { Redis } from "ioredis";
import { afterAll, expect, test } from "vitest";
import { connectServices } from "../../../tests/services.ts";

const services = await connectServices();

// Port 1 has nothing listening, so this behaves like a Redis outage.
const unreachableRedis = new Redis("redis://127.0.0.1:1", { maxRetriesPerRequest: 1 });
unreachableRedis.on("error", () => {});

afterAll(async () => {
  unreachableRedis.disconnect();
  await services.close();
});

test("GET /health returns 200 when Postgres and Redis respond", async () => {
  const app = await services.buildApp();
  const response = await app.inject("/health");
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok", services: { postgres: "up", redis: "up" } });
});

test("GET /health returns 503 and names the service that is down", async () => {
  const app = await services.buildApp({ pingRedis: () => unreachableRedis.ping() });
  const response = await app.inject("/health");
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({
    status: "degraded",
    services: { postgres: "up", redis: "down" },
  });
});

test("GET /health does not hang when a service never answers", async () => {
  const app = await services.buildApp({ pingPostgres: () => new Promise(() => {}) });
  const response = await app.inject("/health");
  expect(response.statusCode).toBe(503);
  expect(response.json().services).toEqual({ postgres: "down", redis: "up" });
});

test("unknown addresses use the standard error shape", async () => {
  const response = await (await services.buildApp()).inject("/nope");
  expect(response.statusCode).toBe(404);
  expect(response.json().error.code).toBe("not_found");
});
