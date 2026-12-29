import { IMAGE_JOBS_QUEUE, type ImageJobPayload } from "@image-api/shared";
import { Queue } from "bullmq";
import type { Redis } from "ioredis";

export function createImageQueue(connection: Redis, prefix?: string) {
  return new Queue<ImageJobPayload>(IMAGE_JOBS_QUEUE, {
    connection,
    prefix,
    // Postgres keeps the history, so Redis only needs unfinished work.
    defaultJobOptions: { removeOnComplete: true, removeOnFail: 1_000 },
  });
}

export type ImageQueue = ReturnType<typeof createImageQueue>;
