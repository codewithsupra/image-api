import { setTimeout as sleep } from "node:timers/promises";
import type { Socket } from "node:net";
import { jobs, type Database, type Job } from "@image-api/db";
import { eq } from "drizzle-orm";

const POLL_MS = 200;

/** Returns the finished job, or null if time runs out or the caller hangs up. */
export async function waitUntilFinished(
  db: Database,
  id: string,
  maxWaitMs: number,
  socket: Socket,
): Promise<Job | null> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline && !socket.destroyed) {
    await sleep(POLL_MS);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    if (job?.status === "completed" || job?.status === "failed") return job;
  }
  return null;
}
