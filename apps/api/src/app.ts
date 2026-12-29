import cookie from "@fastify/cookie";
import { withTimeout, type HealthResponse, type ServiceStatus } from "@image-api/shared";
import Fastify, { type FastifyServerOptions } from "fastify";
import { registerAccountRoutes } from "./account.ts";
import { requireApiKey } from "./auth/api-key.ts";
import { registerAuth, type AuthDependencies } from "./auth/routes.ts";
import { createCookies } from "./auth/session.ts";
import { registerDashboard } from "./dashboard.ts";
import { registerErrorHandling } from "./errors.ts";
import { registerJobRoutes } from "./jobs/routes.ts";
import { registerUploads } from "./jobs/upload.ts";
import { registerPlayground, type PlaygroundDependencies } from "./playground/routes.ts";
import { createRateLimit, plural } from "./rate-limit.ts";

const HEALTH_TIMEOUT_MS = 2_000;
const IMAGES_PER_MINUTE = 60;

declare module "fastify" {
  interface FastifyRequest {
    /** Whose request this is. Each group of routes sets it before anything else runs. */
    accountId: string;
  }
}

export interface AppDependencies extends PlaygroundDependencies, AuthDependencies {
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
  await app.register(cookie);
  app.decorateRequest("accountId", "");

  await app.register(
    async (v1) => {
      v1.addHook("onRequest", requireApiKey(dependencies.db));
      registerJobRoutes(v1, dependencies, {
        beforeSubmit: createRateLimit(dependencies.redis, {
          limit: IMAGES_PER_MINUTE,
          windowSeconds: 60,
          keyFor: ({ accountId }) => `account:${accountId}`,
          describe: (secondsLeft) =>
            `You can send ${IMAGES_PER_MINUTE} images a minute. Try again in ${plural(secondsLeft, "second")}.`,
        }),
      });
      registerAccountRoutes(v1, dependencies);
    },
    { prefix: "/v1" },
  );

  const website = { ...dependencies, cookies: createCookies(dependencies.webOrigin) };
  await app.register((auth) => registerAuth(auth, website), { prefix: "/auth" });
  await app.register((dashboard) => registerDashboard(dashboard, website), {
    prefix: "/dashboard",
  });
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
