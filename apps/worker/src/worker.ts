import { IMAGE_JOBS_QUEUE } from "@image-api/shared";
import { Worker, type Processor } from "bullmq";
import type { Redis } from "ioredis";

export function createImageWorker(connection: Redis, processor: Processor) {
  return new Worker(IMAGE_JOBS_QUEUE, processor, { connection });
}
