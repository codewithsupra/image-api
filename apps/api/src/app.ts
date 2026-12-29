import type { HealthResponse, ServiceStatus } from "@image-api/shared";
import Fastify, { type FastifyServerOptions } from "fastify";
import { registerErrorHandling } from "./errors.ts";
import { registerJobRoutes, type JobDependencies } from "./jobs/routes.ts";
import { registerUploads } from "./jobs/upload.ts";

const HEALTH_TIMEOUT_MS = 2_000;

export interface AppDependencies extends JobDependencies {
  pingPostgres: () => Promise<unknown>;
  pingRedis: () => Promise<unknown>;
  logger?: FastifyServerOptions["logger"];
}

export async function buildApp({
  pingPostgres,
  pingRedis,
  logger = false,
  ...jobDependencies
}: AppDependencies) {
  const app = Fastify({ logger });
  registerErrorHandling(app);
  await registerUploads(app);
  registerJobRoutes(app, jobDependencies);

  async function check(name: string, ping: () => Promise<unknown>): Promise<ServiceStatus> {
    try {
      await withTimeout(ping(), HEALTH_TIMEOUT_MS);
      return "up";
    } catch (error) {
      // Log the cause, but never expose connection details in the response.
      app.log.warn({ err: error, service: name }, "health check failed");
      return "down";
    }
  }

  app.get("/health", async (_request, reply): Promise<HealthResponse> => {
    const [postgres, redis] = await Promise.all([
      check("postgres", pingPostgres),
      check("redis", pingRedis),
    ]);
    const healthy = postgres === "up" && redis === "up";
    reply.code(healthy ? 200 : 503);
    return { status: healthy ? "ok" : "degraded", services: { postgres, redis } };
  });

  return app;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
