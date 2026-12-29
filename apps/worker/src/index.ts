import { createDatabase } from "@image-api/db";
import { loadEnv } from "@image-api/shared";
import { createStorage, storageEnvSchema } from "@image-api/storage";
import { Redis } from "ioredis";
import { pino } from "pino";
import { z } from "zod";
import { createImageWorker } from "./worker.ts";

const env = loadEnv(
  storageEnvSchema.extend({
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    LOG_LEVEL: z.string().default("info"),
  }),
);
const log = pino({ name: "worker", level: env.LOG_LEVEL });

// BullMQ needs null here so the worker keeps waiting through Redis outages.
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on("error", (err) => log.error({ err }, "redis connection error"));

const { db, pool } = createDatabase(env.DATABASE_URL);
pool.on("error", (err) => log.error({ err }, "postgres connection error"));
const storage = createStorage(env);

const worker = createImageWorker({ connection, db, storage });
worker.on("completed", (job) => log.info({ jobId: job.data.jobId }, "job finished"));
worker.on("error", (err) => log.error({ err }, "worker error"));
worker.on("failed", (job, err) => log.error({ err, jobId: job?.data.jobId }, "job failed"));

async function shutdown() {
  await worker.close(); // Lets the active job finish first.
  connection.disconnect();
  storage.close();
  await pool.end();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await worker.waitUntilReady();
log.info("ready");
