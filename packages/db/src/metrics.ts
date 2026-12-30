import type { Metrics, Timing } from "@image-api/shared";
import { gte, inArray, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { jobs } from "./schema.ts";

const DAY_MS = 24 * 60 * 60_000;

/** Totals for everyone together. It says nothing about any one account. */
export async function getMetrics(db: Database, now = new Date()): Promise<Metrics> {
  const isTimed = sql`${jobs.status} = 'completed' and ${jobs.startedAt} is not null`;
  // Two machines' clocks can differ a little, so a time is never below zero.
  const timing = (from: typeof jobs.createdAt | typeof jobs.startedAt, to: typeof from | End) =>
    sql<number[] | null>`percentile_cont(array[0.5, 0.95]) within group (
      order by greatest(0, extract(epoch from ${to} - ${from}) * 1000)
    ) filter (where ${isTimed})`;

  const [unfinished, [day]] = await Promise.all([
    db
      .select({ status: jobs.status, count: sql<number>`count(*)::int` })
      .from(jobs)
      .where(inArray(jobs.status, ["queued", "processing"]))
      .groupBy(jobs.status),
    db
      .select({
        converted: sql<number>`(count(*) filter (where ${jobs.status} = 'completed'))::int`,
        failed: sql<number>`(count(*) filter (where ${jobs.status} = 'failed'))::int`,
        failedByUs: sql<number>`(count(*) filter (where ${jobs.status} = 'failed' and ${jobs.errorCode} = 'internal_error'))::int`,
        waiting: timing(jobs.createdAt, jobs.startedAt),
        converting: timing(jobs.startedAt, jobs.finishedAt),
        total: timing(jobs.createdAt, jobs.finishedAt),
      })
      .from(jobs)
      .where(gte(jobs.createdAt, new Date(now.getTime() - DAY_MS))),
  ]);

  const countOf = (status: string) => unfinished.find((row) => row.status === status)?.count ?? 0;
  const { converted, failed, failedByUs, waiting, converting, total } = day!;
  return {
    queue: { waiting: countOf("queued"), converting: countOf("processing") },
    lastDay: {
      converted,
      failed,
      failedByUs,
      times:
        waiting && converting && total
          ? { waiting: present(waiting), converting: present(converting), total: present(total) }
          : null,
    },
  };
}

type End = typeof jobs.finishedAt;

const present = ([typical, slow]: number[]): Timing => ({
  typical: Math.round(typical!),
  slow: Math.round(slow!),
});
