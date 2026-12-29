import { loadEnv } from "@image-api/shared";
import { Redis } from "ioredis";
import { pino } from "pino";
import { z } from "zod";
import { createImageWorker } from "./worker.ts";

const env = loadEnv(z.object({ REDIS_URL: z.url(), LOG_LEVEL: z.string().default("info") }));
const log = pino({ name: "worker", level: env.LOG_LEVEL });

// BullMQ needs null here so the worker keeps waiting through Redis outages.
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on("error", (err) => log.error({ err }, "redis connection error"));

const worker = createImageWorker(connection, async () => {
  throw new Error("Image processing is not implemented yet");
});
worker.on("error", (err) => log.error({ err }, "worker error"));
worker.on("failed", (job, err) => log.error({ err, jobId: job?.id }, "job failed"));

async function shutdown() {
  await worker.close(); // Lets the active job finish first.
  connection.disconnect();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await worker.waitUntilReady();
log.info("ready");
