import { afterAll, expect, test } from "vitest";
import { createDatabase, jobs } from "./index.ts";

const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL!);
afterAll(() => pool.end());

test("a new job starts as queued", async () => {
  const [job] = await db.insert(jobs).values({}).returning();
  expect(job).toMatchObject({ status: "queued", createdAt: expect.any(Date) });
});
