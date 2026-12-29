import { jobs, type Database } from "@image-api/db";
import { LEASE_MS, type ImageJobPayload } from "@image-api/shared";
import { and, eq } from "drizzle-orm";

/**
 * Takes a queued attempt. Returns null if it was already taken or replaced,
 * which is expected: a queue may deliver the same message more than once.
 */
export async function claimAttempt(db: Database, { jobId, attempt }: ImageJobPayload) {
  const [job] = await db
    .update(jobs)
    .set({
      status: "processing",
      attempts: attempt,
      leaseExpiresAt: new Date(Date.now() + LEASE_MS),
    })
    .where(and(eq(jobs.id, jobId), eq(jobs.status, "queued"), eq(jobs.attempts, attempt - 1)))
    .returning();
  return job ?? null;
}

/**
 * Ends an attempt, but only if it is still the current one. Returns false when
 * a newer attempt has replaced it, so its result must be ignored.
 */
export async function endAttempt(
  db: Database,
  { jobId, attempt }: ImageJobPayload,
  values: Partial<typeof jobs.$inferInsert>,
): Promise<boolean> {
  const updated = await db
    .update(jobs)
    .set({ leaseExpiresAt: null, ...values })
    .where(and(eq(jobs.id, jobId), eq(jobs.status, "processing"), eq(jobs.attempts, attempt)))
    .returning({ id: jobs.id });
  return updated.length > 0;
}

export const INTERNAL_ERROR = {
  errorCode: "internal_error",
  errorMessage: "Something went wrong on our side.",
};
