import { jobs } from "@image-api/db";
import { INPUT_RETENTION_MS, OUTPUT_RETENTION_MS, STRAY_FILE_AGE_MS } from "@image-api/shared";
import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import type { WorkerServices } from "./process-job.ts";

const BATCH_SIZE = 100;

/** Deletes files past their keep-until date. The job records stay. */
export async function deleteExpiredFiles(
  { db, storage, log }: Pick<WorkerServices, "db" | "storage" | "log">,
  now = new Date(),
) {
  const before = (ms: number) => new Date(now.getTime() - ms);

  const inputs = await deleteInBatches(
    () =>
      db
        .select({ id: jobs.id, key: jobs.inputKey })
        .from(jobs)
        .where(
          and(
            isNull(jobs.inputDeletedAt),
            isNotNull(jobs.finishedAt), // Unfinished jobs still need their input.
            lt(jobs.createdAt, before(INPUT_RETENTION_MS)),
          ),
        )
        .limit(BATCH_SIZE),
    (id) => db.update(jobs).set({ inputDeletedAt: now }).where(eq(jobs.id, id)),
  );

  const outputs = await deleteInBatches(
    () =>
      db
        .select({ id: jobs.id, key: jobs.outputKey })
        .from(jobs)
        .where(
          and(
            isNull(jobs.outputDeletedAt),
            isNotNull(jobs.outputKey),
            lt(jobs.finishedAt, before(OUTPUT_RETENTION_MS)),
          ),
        )
        .limit(BATCH_SIZE),
    (id) => db.update(jobs).set({ outputDeletedAt: now }).where(eq(jobs.id, id)),
  );

  if (inputs || outputs) log.info({ inputs, outputs }, "deleted expired files");
  return { inputs, outputs };

  async function deleteInBatches(
    findBatch: () => PromiseLike<{ id: string; key: string | null }[]>,
    markDeleted: (id: string) => PromiseLike<unknown>,
  ) {
    let count = 0;
    for (;;) {
      const batch = await findBatch();
      // Delete first: if marking fails, the next run simply deletes it again.
      for (const { id, key } of batch) {
        if (key) await storage.delete(key);
        await markDeleted(id);
        count++;
      }
      if (batch.length < BATCH_SIZE) return count;
    }
  }
}

/**
 * Deletes files that no job knows about, such as an upload whose job was never
 * saved. Neon doesn't run storage expiry rules, so this does the same work.
 */
export async function deleteStrayFiles(
  { storage, log }: Pick<WorkerServices, "storage" | "log">,
  { now = new Date(), prefix = "" } = {},
) {
  let count = 0;
  const cutoff = new Date(now.getTime() - STRAY_FILE_AGE_MS);
  for await (const key of storage.listOlderThan(cutoff, prefix)) {
    await storage.delete(key);
    count++;
  }
  if (count) log.warn({ count }, "deleted stray files");
  return count;
}
