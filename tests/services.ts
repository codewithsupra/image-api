import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  accounts,
  createApiKey,
  createDatabase,
  createJob,
  creditEntries,
  getAccount,
  grantCredits,
  jobs,
  type Job,
} from "@image-api/db";
import { createImageQueue } from "@image-api/queue";
import { transformOptionsSchema } from "@image-api/shared";
import { createStorage, storageEnvSchema } from "@image-api/storage";
import { eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { Redis } from "ioredis";
import pg from "pg";
import { expect } from "vitest";
import { pino } from "pino";
import { buildApp, type AppDependencies } from "../apps/api/src/app.ts";
import { createDownloader } from "../apps/api/src/remote/download.ts";

/** Connects to the real test services, with a private database and queue. */
export async function connectServices() {
  const database = await copyTestDatabase();
  const { db, pool } = createDatabase(database.url);
  const redis = new Redis(process.env.TEST_REDIS_URL!, { maxRetriesPerRequest: null });
  const prefix = `test-${randomUUID()}`;
  const queue = createImageQueue(redis, prefix);
  const storage = createStorage(
    storageEnvSchema.parse({ ...process.env, S3_BUCKET: process.env.TEST_S3_BUCKET }),
  );
  const log = pino({ level: "silent" });

  async function createAccount(credits: number) {
    const [account] = await db.insert(accounts).values({ name: "Test" }).returning();
    await db.transaction((tx) => grantCredits(tx, account!.id, credits));
    return account!.id;
  }
  const accountId = await createAccount(100);

  const keys = new Map<string, Promise<string>>();
  /** A working API key for an account, created the first time it is needed. */
  function keyFor(id: string) {
    if (!keys.has(id))
      keys.set(
        id,
        createApiKey(db, id, "Test key").then(({ key }) => key),
      );
    return keys.get(id)!;
  }

  /** Every credit must be accounted for, whatever a test did. */
  async function checkLedger() {
    const entries = await db.select().from(creditEntries);
    const total = (matching: typeof entries) => matching.reduce((sum, e) => sum + e.amount, 0);

    for (const { id, balance } of await db.select().from(accounts)) {
      expect(balance, "balance matches ledger").toBe(
        total(entries.filter((e) => e.accountId === id)),
      );
    }
    for (const { id, status } of await db.select().from(jobs)) {
      const paid = total(entries.filter((e) => e.jobId === id));
      expect(paid, `net cost of a ${status} job`).toBe(status === "failed" ? 0 : -1);
    }
  }

  async function getJob(id: string): Promise<Job> {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    if (!job) throw new Error(`No job ${id}`);
    return job;
  }

  return {
    db,
    queue,
    storage,
    log,
    redis,
    prefix,
    databaseUrl: database.url,
    accountId,
    createAccount,
    checkLedger,
    getBalance: async (id = accountId) => (await getAccount(db, id)).balance,
    getJob,

    /** Sends requests with the API key of `as`, or without any key if that is null. */
    async buildApp({
      as = accountId,
      ...overrides
    }: Partial<AppDependencies> & { as?: string | null } = {}) {
      const app = await buildApp({
        db,
        queue,
        storage,
        download: createDownloader(),
        redis,
        webOrigin: "http://web.test",
        pingPostgres: () => pool.query("select 1"),
        pingRedis: () => redis.ping(),
        ...overrides,
      });
      const auth = as ? { authorization: `Bearer ${await keyFor(as)}` } : {};
      return {
        inject(request: string | InjectOptions) {
          const options = typeof request === "string" ? { url: request } : request;
          return app.inject({ ...options, headers: { ...auth, ...options.headers } });
        },
      };
    },

    /** Stores an image and its job, exactly as the API does before queueing. */
    async submitJob(file: Buffer, options: Record<string, unknown> = {}): Promise<Job> {
      const id = randomUUID();
      const inputKey = `inputs/${id}.jpeg`;
      await storage.put(inputKey, file, "image/jpeg");
      const { job } = await createJob(db, {
        accountId,
        id,
        inputKey,
        options: transformOptionsSchema.parse(options),
        inputFormat: "jpeg",
        inputBytes: file.length,
        inputWidth: 1,
        inputHeight: 1,
      });
      return job;
    },

    /** Removes this file's queue data, as a Redis restart would. */
    async wipeRedis() {
      const keys = await redis.keys(`${prefix}:*`);
      if (keys.length) await redis.del(keys);
    },

    async waitFor(id: string, isReady: (job: Job) => boolean): Promise<Job> {
      for (;;) {
        const job = await getJob(id);
        if (isReady(job)) return job;
        await sleep(20);
      }
    },

    async close() {
      await checkLedger();
      await queue.obliterate({ force: true });
      await queue.close();
      redis.disconnect();
      storage.close();
      await pool.end();
      await database.drop();
    },
  };
}

export const isFinished = (job: Job) => job.status === "completed" || job.status === "failed";

export function uploadForm(file: Buffer | null, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  if (file) form.append("file", new Blob([new Uint8Array(file)]), "photo.jpg");
  return form;
}

async function copyTestDatabase() {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const template = url.pathname.slice(1);
  const name = `${template}_copy_${randomUUID().slice(0, 8)}`;
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  async function run(sql: string) {
    const admin = new pg.Client({ connectionString: adminUrl.toString() });
    await admin.connect();
    try {
      await admin.query(sql);
    } finally {
      await admin.end();
    }
  }

  await run(`create database "${name}" template "${template}"`);
  url.pathname = `/${name}`;
  return { url: url.toString(), drop: () => run(`drop database "${name}" with (force)`) };
}
