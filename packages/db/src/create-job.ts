import { and, eq } from "drizzle-orm";
import type { Database } from "./client.ts";
import { chargeForJob } from "./credits.ts";
import { jobs, type Job } from "./schema.ts";

/**
 * Saves a job and charges for it, or does neither. If the account already used
 * this idempotency key, returns that job instead and charges nothing.
 */
export function createJob(
  db: Database,
  values: typeof jobs.$inferInsert,
): Promise<{ job: Job; created: boolean }> {
  return db.transaction(async (tx) => {
    // Two requests with the same key can get here together. The unique index
    // makes the second wait for the first, then insert nothing.
    const [job] = await tx
      .insert(jobs)
      .values(values)
      .onConflictDoNothing({ target: [jobs.accountId, jobs.idempotencyKey] })
      .returning();
    if (job) {
      await chargeForJob(tx, job.accountId, job.id);
      return { job, created: true };
    }

    const existing = await findJobByKey(tx, values.accountId, values.idempotencyKey!);
    if (!existing) throw new Error("The job with this idempotency key has disappeared");
    return { job: existing, created: false };
  });
}

export async function findJobByKey(
  db: Pick<Database, "select">,
  accountId: string,
  idempotencyKey: string,
): Promise<Job | null> {
  const [job] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.accountId, accountId), eq(jobs.idempotencyKey, idempotencyKey)));
  return job ?? null;
}
