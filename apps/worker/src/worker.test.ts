import { IMAGE_JOBS_QUEUE } from "@image-api/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, expect, test } from "vitest";
import { createImageWorker } from "./worker.ts";

const connection = new Redis(process.env.TEST_REDIS_URL!, { maxRetriesPerRequest: null });
const queue = new Queue(IMAGE_JOBS_QUEUE, { connection });

afterAll(async () => {
  await queue.obliterate({ force: true });
  await queue.close();
  connection.disconnect();
});

test("the worker receives a queued job", async () => {
  const received = Promise.withResolvers<unknown>();
  const worker = createImageWorker(connection, async (job) => received.resolve(job.data));
  try {
    await queue.add("process", { jobId: "abc" });
    expect(await received.promise).toEqual({ jobId: "abc" });
  } finally {
    await worker.close();
  }
});
