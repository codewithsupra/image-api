import { withTimeout, type HealthResponse, type ServiceStatus } from "@image-api/shared";
import Fastify, { type FastifyServerOptions } from "fastify";
import { registerAccountRoutes } from "./account.ts";
import { registerErrorHandling } from "./errors.ts";
import { registerJobRoutes, type JobDependencies } from "./jobs/routes.ts";
import { registerUploads } from "./jobs/upload.ts";
import { registerPlayground, type PlaygroundDependencies } from "./playground/routes.ts";

const HEALTH_TIMEOUT_MS = 2_000;

export interface AppDependencies extends JobDependencies, PlaygroundDependencies {
  pingPostgres: () => Promise<unknown>;
  pingRedis: () => Promise<unknown>;
  logger?: FastifyServerOptions["logger"];
}

export async function buildApp({
  pingPostgres,
  pingRedis,
  logger = false,
  ...dependencies
}: AppDependencies) {
  const app = Fastify({ logger });
  registerErrorHandling(app);
  await registerUploads(app);
  await app.register(
    async (v1) => {
      registerJobRoutes(v1, dependencies);
      registerAccountRoutes(v1, dependencies);
    },
    { prefix: "/v1" },
  );
  await app.register((playground) => registerPlayground(playground, dependencies), {
    prefix: "/playground",
  });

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
