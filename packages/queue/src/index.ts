import { jobs, type Database, type Job } from "@image-api/db";
import { IMAGE_JOBS_QUEUE, type ImageJobPayload } from "@image-api/shared";
import { Queue } from "bullmq";
import { and, eq } from "drizzle-orm";
import type { Redis } from "ioredis";

export function createImageQueue(connection: Redis, prefix?: string) {
  return new Queue<ImageJobPayload>(IMAGE_JOBS_QUEUE, {
    connection,
    prefix,
    // Postgres decides what runs and when to retry. Finished entries must go,
    // or they would block the same attempt from being queued again.
    defaultJobOptions: { attempts: 1, removeOnComplete: true, removeOnFail: true },
  });
}

export type ImageQueue = ReturnType<typeof createImageQueue>;

/**
 * Queues a job's next attempt and records that it was queued.
 *
 * Safe to repeat: each attempt has a fixed queue ID, so queueing it twice does
 * nothing. A crash part-way leaves queuedAt unset, and recovery tries again.
 */
export async function enqueueJob(
  db: Database,
  queue: ImageQueue,
  job: Pick<Job, "id" | "attempts">,
  delay = 0,
): Promise<void> {
  const attempt = job.attempts + 1;
  await queue.add("process", { jobId: job.id, attempt }, { jobId: `${job.id}-${attempt}`, delay });
  await db
    .update(jobs)
    .set({ queuedAt: new Date() })
    .where(and(eq(jobs.id, job.id), eq(jobs.status, "queued"), eq(jobs.attempts, job.attempts)));
}
