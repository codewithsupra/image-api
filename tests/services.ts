import { randomUUID } from "node:crypto";
import { createDatabase } from "@image-api/db";
import { createStorage, storageEnvSchema } from "@image-api/storage";
import { Redis } from "ioredis";
import { buildApp } from "../apps/api/src/app.ts";
import { createImageQueue } from "../apps/api/src/queue.ts";

/** Connects to the real test services. Each call gets its own private queue. */
export async function connectServices() {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL!);
  const redis = new Redis(process.env.TEST_REDIS_URL!, { maxRetriesPerRequest: null });
  const prefix = `test-${randomUUID()}`;
  const queue = createImageQueue(redis, prefix);
  const storage = createStorage(
    storageEnvSchema.parse({ ...process.env, S3_BUCKET: process.env.TEST_S3_BUCKET }),
  );
  const dependencies = {
    db,
    queue,
    storage,
    pingPostgres: () => pool.query("select 1"),
    pingRedis: () => redis.ping(),
  };

  return {
    ...dependencies,
    redis,
    prefix,
    buildApp: (overrides: Partial<typeof dependencies> = {}) =>
      buildApp({ ...dependencies, ...overrides }),
    async close() {
      await queue.obliterate({ force: true });
      await queue.close();
      redis.disconnect();
      storage.close();
      await pool.end();
    },
  };
}

export function uploadForm(file: Buffer | null, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  if (file) form.append("file", new Blob([new Uint8Array(file)]), "photo.jpg");
  return form;
}
