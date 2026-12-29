import type { ImageFormat, TransformOptions } from "@image-api/shared";
import { integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const jobStatus = pgEnum("job_status", ["queued", "processing", "completed", "failed"]);

export const jobs = pgTable("jobs", {
  id: uuid().primaryKey().defaultRandom(),
  status: jobStatus().notNull().default("queued"),
  options: jsonb().$type<TransformOptions>().notNull(),

  inputKey: text("input_key").notNull(),
  inputFormat: text("input_format").$type<ImageFormat>().notNull(),
  inputBytes: integer("input_bytes").notNull(),
  inputWidth: integer("input_width").notNull(),
  inputHeight: integer("input_height").notNull(),

  // Set when the job completes.
  outputKey: text("output_key"),
  outputFormat: text("output_format").$type<ImageFormat>(),
  outputBytes: integer("output_bytes"),
  outputWidth: integer("output_width"),
  outputHeight: integer("output_height"),

  // Set when the job fails. The message is shown to users.
  errorCode: text("error_code"),
  errorMessage: text("error_message"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type Job = typeof jobs.$inferSelect;
