import { IMAGE_JOBS_QUEUE, type ImageJobPayload } from "@image-api/shared";
import { Worker } from "bullmq";
import type { Redis } from "ioredis";
import { processJob, type ProcessDependencies } from "./process-job.ts";

export interface WorkerDependencies extends ProcessDependencies {
  connection: Redis;
  prefix?: string;
}

export function createImageWorker({ connection, prefix, ...dependencies }: WorkerDependencies) {
  return new Worker<ImageJobPayload>(
    IMAGE_JOBS_QUEUE,
    (job) => processJob(dependencies, job.data.jobId),
    // Images can take a lot of memory, so handle one at a time.
    { connection, prefix, concurrency: 1 },
  );
}
