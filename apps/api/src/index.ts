import { createDatabase } from "@image-api/db";
import { createImageQueue } from "@image-api/queue";
import { finishReporting, startReporting } from "@image-api/reports";
import { loadEnv } from "@image-api/shared";
import { createStorage, storageEnvSchema } from "@image-api/storage";
import { Redis } from "ioredis";
import { z } from "zod";
import { buildApp } from "./app.ts";
import { createGitHub } from "./auth/github.ts";
import { createBilling } from "./billing/stripe.ts";
import { createDownloader } from "./remote/download.ts";

const env = loadEnv(
  storageEnvSchema.extend({
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    WEB_ORIGIN: z.url(),
    CLIENT_IP_HEADER: z.string().toLowerCase().optional(),
    // Without these the API still works, but nobody can sign in.
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    // Without these everything works except upgrading to Pro.
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    STRIPE_PRICE_ID: z.string().optional(),
    // Without it, errors only go to the logs.
    SENTRY_DSN: z.string().optional(),
    // Set by Render: which version of the code is running.
    RENDER_GIT_COMMIT: z.string().optional(),
    PORT: z.coerce.number().int().default(4000),
    LOG_LEVEL: z.string().default("info"),
  }),
);

const hooks = startReporting({
  dsn: env.SENTRY_DSN,
  program: "api",
  release: env.RENDER_GIT_COMMIT,
});

const { db, pool } = createDatabase(env.DATABASE_URL);
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
const queue = createImageQueue(redis);
const storage = createStorage(env);

const { GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret } = env;
const github =
  clientId && clientSecret
    ? createGitHub({
        clientId,
        clientSecret,
        // Through the website, so that its cookies belong to the website's own address.
        redirectUri: `${env.WEB_ORIGIN}/api/auth/github/callback`,
      })
    : undefined;

const {
  STRIPE_SECRET_KEY: secretKey,
  STRIPE_WEBHOOK_SECRET: webhookSecret,
  STRIPE_PRICE_ID: priceId,
} = env;
const billing =
  secretKey && webhookSecret && priceId
    ? createBilling({ secretKey, webhookSecret, priceId })
    : undefined;

const app = await buildApp({
  db,
  github,
  billing,
  queue,
  storage,
  download: createDownloader(),
  redis,
  webOrigin: env.WEB_ORIGIN,
  clientIpHeader: env.CLIENT_IP_HEADER,
  pingPostgres: () => pool.query("select 1"),
  pingRedis: () => redis.ping(),
  logger: { level: env.LOG_LEVEL, hooks },
});

// Without listeners, a dropped connection would crash the process.
pool.on("error", (err) => app.log.error({ err }, "postgres connection error"));
redis.on("error", (err) => app.log.error({ err }, "redis connection error"));
queue.on("error", (err) => app.log.error({ err }, "queue error"));

async function shutdown() {
  await app.close();
  await queue.close();
  storage.close();
  redis.disconnect();
  await pool.end();
  await finishReporting();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await app.listen({ port: env.PORT, host: "0.0.0.0" });
