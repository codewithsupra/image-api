import type { ImageFormat, TransformOptions } from "@image-api/shared";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const plan = pgEnum("plan", ["free", "pro"]);

/** The balance is a running total of the account's credit entries. */
export const accounts = pgTable(
  "accounts",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    // Only accounts of people who signed in have one. Names can change, IDs can't.
    githubId: bigint("github_id", { mode: "number" }).unique(),
    balance: integer().notNull().default(0),

    // Empty for the playground and test accounts, whose credits never renew by themselves.
    plan: plan(),
    // The period the current credits were given for, such as "free:2027-01".
    renewedFor: text("renewed_for"),

    // A copy of what Stripe says. Stripe stays the source of truth.
    stripeCustomerId: text("stripe_customer_id").unique(),
    proUntil: timestamp("pro_until", { withTimezone: true }),
    proIsEnding: boolean("pro_is_ending").notNull().default(false),
    // Checks with Stripe are numbered, so a slow answer can't overwrite a newer one.
    planChecks: integer("plan_checks").notNull().default(0),
    planApplied: integer("plan_applied").notNull().default(0),
    planCheckedAt: timestamp("plan_checked_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("accounts_balance_not_negative", sql`${table.balance} >= 0`)],
);

/** Signed-in browsers. Only a hash of the cookie is stored. */
export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** Only a hash of each key is stored, so a leaked database reveals no working keys. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    name: text().notNull(),
    hash: text().notNull().unique(),
    // The first characters, so people can tell their keys apart.
    prefix: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [index("api_keys_account_idx").on(table.accountId)],
);

export type Account = typeof accounts.$inferSelect;

export const jobStatus = pgEnum("job_status", ["queued", "processing", "completed", "failed"]);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid().primaryKey().defaultRandom(),
    status: jobStatus().notNull().default("queued"),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    // Lets a client safely resend a request. The hash detects a reused key.
    idempotencyKey: text("idempotency_key"),
    requestHash: text("request_hash"),

    // How many times processing has started. It also identifies the current
    // attempt, so a worker that lost its job cannot overwrite a newer result.
    attempts: integer().notNull().default(0),
    // When the next attempt was handed to the queue. Empty means it still must be.
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    // When the current or last attempt began. Missing on jobs from before we recorded it.
    startedAt: timestamp("started_at", { withTimezone: true }),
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
    unique("jobs_idempotency_key").on(table.accountId, table.idempotencyKey),
    // Recovery runs every few seconds, so it must not scan finished jobs.
    index("jobs_unfinished_idx")
      .on(table.status, table.queuedAt)
      .where(sql`${table.status} in ('queued', 'processing')`),
    index("jobs_created_idx").on(table.createdAt),
    index("jobs_account_recent_idx").on(table.accountId, table.createdAt),
  ],
);

export type Job = typeof jobs.$inferSelect;

export const creditReason = pgEnum("credit_reason", ["grant", "job", "refund", "renewal"]);

/** Every credit change, ever. Rows are only added, never edited or deleted. */
export const creditEntries = pgTable(
  "credit_entries",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    jobId: uuid("job_id").references(() => jobs.id),
    amount: integer().notNull(),
    reason: creditReason().notNull(),
    // Set on renewals: the month or paid period they are for.
    period: text(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // At most one charge and one refund per job, enforced by the database.
    unique("credit_entries_once_per_job").on(table.jobId, table.reason),
    // Each period renews at most once, however often Stripe tells us about it.
    unique("credit_entries_once_per_period").on(table.accountId, table.period),
    index("credit_entries_account_idx").on(table.accountId),
  ],
);
