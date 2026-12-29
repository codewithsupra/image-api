import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createDatabase, jobs, type Job } from "@image-api/db";
import { createImageQueue } from "@image-api/queue";
import { transformOptionsSchema } from "@image-api/shared";
import { createStorage, storageEnvSchema } from "@image-api/storage";
import { eq } from "drizzle-orm";
import { Redis } from "ioredis";
import pg from "pg";
import { pino } from "pino";
import { buildApp, type AppDependencies } from "../apps/api/src/app.ts";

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
    getJob,

    buildApp: (overrides: Partial<AppDependencies> = {}) =>
      buildApp({
        db,
        queue,
        storage,
        pingPostgres: () => pool.query("select 1"),
        pingRedis: () => redis.ping(),
        ...overrides,
      }),

    /** Stores an image and its job, exactly as the API does before queueing. */
    async createJob(file: Buffer, options: Record<string, unknown> = {}): Promise<Job> {
      const id = randomUUID();
      const inputKey = `inputs/${id}.jpeg`;
      await storage.put(inputKey, file, "image/jpeg");
      const [job] = await db
        .insert(jobs)
        .values({
          id,
          inputKey,
          options: transformOptionsSchema.parse(options),
          inputFormat: "jpeg",
          inputBytes: file.length,
          inputWidth: 1,
          inputHeight: 1,
        })
        .returning();
      return job!;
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
