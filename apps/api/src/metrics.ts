import cors from "@fastify/cors";
import { getMetrics, type Database } from "@image-api/db";
import type { Metrics } from "@image-api/shared";
import type { FastifyInstance } from "fastify";

/** However many people are watching, the database is asked at most this often. */
const KEEP_FOR_MS = 5_000;

/** Public totals for the Status page. */
export async function registerMetrics(
  app: FastifyInstance,
  { db, webOrigin }: { db: Database; webOrigin: string },
) {
  await app.register(cors, { origin: webOrigin });
  let latest: { answer: Promise<Metrics>; until: number } | undefined;

  app.get("/", async () => {
    if (!latest || Date.now() > latest.until) {
      const answer = getMetrics(db);
      const current = { answer, until: Date.now() + KEEP_FOR_MS };
      latest = current;
      // Don't keep a failure: the next visitor should get a fresh try.
      answer.catch(() => {
        if (latest === current) latest = undefined;
      });
    }
    return latest.answer;
  });
}
