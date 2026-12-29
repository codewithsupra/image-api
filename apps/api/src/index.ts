import { createDatabase } from "@image-api/db";
import { loadEnv } from "@image-api/shared";
import { Redis } from "ioredis";
import { z } from "zod";
import { buildApp } from "./app.ts";

const env = loadEnv(
  z.object({
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    PORT: z.coerce.number().int().default(4000),
    LOG_LEVEL: z.string().default("info"),
  }),
);

const { pool } = createDatabase(env.DATABASE_URL);
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });

const app = buildApp({
  pingPostgres: () => pool.query("select 1"),
  pingRedis: () => redis.ping(),
  logger: { level: env.LOG_LEVEL },
});

// Without listeners, a dropped connection would crash the process.
pool.on("error", (err) => app.log.error({ err }, "postgres connection error"));
redis.on("error", (err) => app.log.error({ err }, "redis connection error"));

async function shutdown() {
  await app.close();
  redis.disconnect();
  await pool.end();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await app.listen({ port: env.PORT, host: "0.0.0.0" });
