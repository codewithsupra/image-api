import { jobs } from "@image-api/db";
import { enqueueJob } from "@image-api/queue";
import { MAX_ATTEMPTS } from "@image-api/shared";
import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { failAttempt, INTERNAL_ERROR } from "./attempts.ts";
import type { WorkerServices } from "./process-job.ts";

/** Waiting longer than this may mean Redis lost the job, so queue it again. */
const REQUEUE_AFTER_MS = 60_000;
const BATCH_SIZE = 200;

/**
 * Puts right anything a crash or a Redis outage left behind. Every step is safe
 * to repeat, so several workers can run this at the same time.
 */
export async function recoverJobs(
  { db, queue, log }: Pick<WorkerServices, "db" | "queue" | "log">,
  now = new Date(),
) {
  const lostWorker = and(eq(jobs.status, "processing"), lt(jobs.leaseExpiresAt, now));

  // An image that keeps killing its worker must not be retried forever.
  const exhausted = await db
    .select({ jobId: jobs.id, attempt: jobs.attempts })
    .from(jobs)
    .where(and(lostWorker, gte(jobs.attempts, MAX_ATTEMPTS)))
    .limit(BATCH_SIZE);
  let abandoned = 0;
  for (const attempt of exhausted) {
    if (await failAttempt(db, attempt, INTERNAL_ERROR)) abandoned++;
  }

  const released = await db
    .update(jobs)
    .set({ status: "queued", queuedAt: null, leaseExpiresAt: null })
    .where(and(lostWorker, lt(jobs.attempts, MAX_ATTEMPTS)))
    .returning({ id: jobs.id });

  // Jobs that are merely waiting their turn are included too. Queueing them
  // again does nothing, because each attempt has a fixed queue ID.
  const unqueued = await db
    .select({ id: jobs.id, attempts: jobs.attempts, queuedAt: jobs.queuedAt })
    .from(jobs)
    .where(
      and(
        eq(jobs.status, "queued"),
        or(isNull(jobs.queuedAt), lt(jobs.queuedAt, new Date(now.getTime() - REQUEUE_AFTER_MS))),
      ),
    )
    .orderBy(sql`${jobs.queuedAt} asc nulls first`)
    .limit(BATCH_SIZE);
  await Promise.all(unqueued.map((job) => enqueueJob(db, queue, job)));

  const result = {
    abandoned,
    released: released.length,
    requeued: unqueued.length,
  };
  if (unqueued.length || abandoned) log.warn(result, "recovered jobs");
  return result;
}
