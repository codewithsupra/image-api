import { IMAGE_JOBS_QUEUE, type ImageJobPayload } from "@image-api/shared";
import { Worker } from "bullmq";
import type { Redis } from "ioredis";
import { processJob, type WorkerServices } from "./process-job.ts";

export function createImageWorker(services: WorkerServices, connection: Redis, prefix?: string) {
  return new Worker<ImageJobPayload>(
    IMAGE_JOBS_QUEUE,
    (job) => processJob(services, job.data),
    // Images can take a lot of memory, so handle one at a time.
    { connection, prefix, concurrency: 1 },
  );
}
