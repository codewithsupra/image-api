import { pgEnum, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";

export const jobStatus = pgEnum("job_status", ["queued", "processing", "completed", "failed"]);

export const jobs = pgTable("jobs", {
  id: uuid().primaryKey().defaultRandom(),
  status: jobStatus().notNull().default("queued"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
