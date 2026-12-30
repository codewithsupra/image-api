import { createDatabase } from "@image-api/db";
import { createImageQueue } from "@image-api/queue";
import { finishReporting, startReporting } from "@image-api/reports";
import { loadEnv } from "@image-api/shared";
import { createStorage, storageEnvSchema } from "@image-api/storage";
import { Redis } from "ioredis";
import { pino } from "pino";
import { z } from "zod";
import { deleteExpiredFiles, deleteStrayFiles } from "./cleanup.ts";
import { recoverJobs } from "./recover.ts";
import { repeat } from "./repeat.ts";
import { createImageWorker } from "./worker.ts";

const RECOVERY_INTERVAL_MS = 10_000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;

const env = loadEnv(
  storageEnvSchema.extend({
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    // Without it, errors only go to the logs.
    SENTRY_DSN: z.string().optional(),
    // Set by Render: which version of the code is running.
    RENDER_GIT_COMMIT: z.string().optional(),
    LOG_LEVEL: z.string().default("info"),
    // Lets tests run a worker without sharing the development queue.
    QUEUE_PREFIX: z.string().optional(),
  }),
);
const hooks = startReporting({
  dsn: env.SENTRY_DSN,
  program: "worker",
  release: env.RENDER_GIT_COMMIT,
});
const log = pino({ name: "worker", level: env.LOG_LEVEL, hooks });

// BullMQ needs null here so the worker keeps waiting through Redis outages.
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on("error", (err) => log.error({ err }, "redis connection error"));
const { db, pool } = createDatabase(env.DATABASE_URL);
pool.on("error", (err) => log.error({ err }, "postgres connection error"));

const queue = createImageQueue(connection, env.QUEUE_PREFIX);
queue.on("error", (err) => log.error({ err }, "queue error"));
const services = { db, queue, storage: createStorage(env), log };

const worker = createImageWorker(services, connection, env.QUEUE_PREFIX);
worker.on("error", (err) => log.error({ err }, "worker error"));
worker.on("failed", (job, err) => log.error({ err, ...job?.data }, "attempt crashed"));

const stopRecovery = repeat(
  () => recoverJobs(services),
  RECOVERY_INTERVAL_MS,
  (err) => log.error({ err }, "recovery check failed"),
);
const stopCleanup = repeat(
  async () => {
    await deleteExpiredFiles(services);
    await deleteStrayFiles(services);
  },
  CLEANUP_INTERVAL_MS,
  (err) => log.error({ err }, "file cleanup failed"),
);

async function shutdown() {
  stopRecovery();
  stopCleanup();
  await worker.close(); // Lets the active job finish first.
  await queue.close();
  connection.disconnect();
  services.storage.close();
  await pool.end();
  await finishReporting();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await worker.waitUntilReady();
log.info("ready");
