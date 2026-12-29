import cors from "@fastify/cors";
import { PLAYGROUND_ACCOUNT_ID, refillPlayground } from "@image-api/db";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { registerJobRoutes, type JobDependencies } from "../jobs/routes.ts";
import { createRateLimit } from "./rate-limit.ts";

const IMAGES_PER_HOUR = 10;

export interface PlaygroundDependencies extends Omit<JobDependencies, "accountId"> {
  redis: Redis;
  webOrigin: string;
}

/** The website's own endpoints: no API key, but strict limits. */
export async function registerPlayground(
  app: FastifyInstance,
  { redis, webOrigin, ...dependencies }: PlaygroundDependencies,
) {
  await app.register(cors, { origin: webOrigin, exposedHeaders: ["RateLimit-Remaining"] });
  const checkRateLimit = createRateLimit(redis, IMAGES_PER_HOUR);

  // The website calls this to find out whether the server is awake.
  app.get("/status", async () => ({ ready: true }));

  registerJobRoutes(
    app,
    { ...dependencies, accountId: PLAYGROUND_ACCOUNT_ID },
    {
      acceptUrls: false,
      beforeSubmit: async (request, reply) => {
        await checkRateLimit(request, reply);
        await refillPlayground(dependencies.db);
      },
    },
  );
}
