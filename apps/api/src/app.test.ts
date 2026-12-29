import { createDatabase } from "@image-api/db";
import { Redis } from "ioredis";
import { afterAll, expect, test } from "vitest";
import { buildApp } from "./app.ts";

const { pool } = createDatabase(process.env.TEST_DATABASE_URL!);
const redis = new Redis(process.env.TEST_REDIS_URL!);

// Port 1 has nothing listening, so this behaves like a Redis outage.
const unreachableRedis = new Redis("redis://127.0.0.1:1", { maxRetriesPerRequest: 1 });
unreachableRedis.on("error", () => {});

afterAll(async () => {
  redis.disconnect();
  unreachableRedis.disconnect();
  await pool.end();
});

const pingPostgres = () => pool.query("select 1");

test("GET /health returns 200 when Postgres and Redis respond", async () => {
  const app = buildApp({ pingPostgres, pingRedis: () => redis.ping() });
  const response = await app.inject("/health");
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok", services: { postgres: "up", redis: "up" } });
});

test("GET /health returns 503 and names the service that is down", async () => {
  const app = buildApp({ pingPostgres, pingRedis: () => unreachableRedis.ping() });
  const response = await app.inject("/health");
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({
    status: "degraded",
    services: { postgres: "up", redis: "down" },
  });
});

test("GET /health does not hang when a service never answers", async () => {
  const app = buildApp({
    pingPostgres: () => new Promise(() => {}),
    pingRedis: () => redis.ping(),
  });
  const response = await app.inject("/health");
  expect(response.statusCode).toBe(503);
  expect(response.json().services).toEqual({ postgres: "down", redis: "up" });
});
