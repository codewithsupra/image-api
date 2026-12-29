import type { ImageFormat, TransformOptions } from "@image-api/shared";
import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const jobStatus = pgEnum("job_status", ["queued", "processing", "completed", "failed"]);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid().primaryKey().defaultRandom(),
    status: jobStatus().notNull().default("queued"),
    // How many times processing has started. It also identifies the current
    // attempt, so a worker that lost its job cannot overwrite a newer result.
    attempts: integer().notNull().default(0),
    // When the next attempt was handed to the queue. Empty means it still must be.
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    // While processing: when to assume the worker has died.
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),

    options: jsonb().$type<TransformOptions>().notNull(),

    inputKey: text("input_key").notNull(),
    inputFormat: text("input_format").$type<ImageFormat>().notNull(),
    inputBytes: integer("input_bytes").notNull(),
    inputWidth: integer("input_width").notNull(),
    inputHeight: integer("input_height").notNull(),
    inputDeletedAt: timestamp("input_deleted_at", { withTimezone: true }),

    // Set when the job completes.
    outputKey: text("output_key"),
    outputFormat: text("output_format").$type<ImageFormat>(),
    outputBytes: integer("output_bytes"),
    outputWidth: integer("output_width"),
    outputHeight: integer("output_height"),
    outputDeletedAt: timestamp("output_deleted_at", { withTimezone: true }),

    // Set when the job fails. The message is shown to users.
    errorCode: text("error_code"),
    errorMessage: text("error_message"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // Recovery runs every few seconds, so it must not scan finished jobs.
    index("jobs_unfinished_idx")
      .on(table.status, table.queuedAt)
      .where(sql`${table.status} in ('queued', 'processing')`),
  ],
);

export type Job = typeof jobs.$inferSelect;
