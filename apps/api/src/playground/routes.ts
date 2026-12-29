import cors from "@fastify/cors";
import { PLAYGROUND_ACCOUNT_ID, refillPlayground } from "@image-api/db";
import {
  PLAYGROUND_MAX_AVIF_PIXELS,
  PLAYGROUND_MAX_FILE_BYTES,
  PLAYGROUND_MAX_HEIGHT,
  PLAYGROUND_MAX_WIDTH,
  type TransformOptions,
} from "@image-api/shared";
import { ImageError, type ImageInfo } from "@image-api/images";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { registerJobRoutes, type JobDependencies } from "../jobs/routes.ts";
import { createRateLimit, plural } from "../rate-limit.ts";
import { clientIp, visitorKey } from "./visitor.ts";

const IMAGES_PER_HOUR = 10;

export interface PlaygroundDependencies extends JobDependencies {
  redis: Redis;
  webOrigin: string;
  /** The header in which the hosting provider reports the visitor's address. */
  clientIpHeader?: string;
}

/** The website's own endpoints: no API key, but strict limits. */
export async function registerPlayground(
  app: FastifyInstance,
  { redis, webOrigin, clientIpHeader, ...dependencies }: PlaygroundDependencies,
) {
  await app.register(cors, { origin: webOrigin, exposedHeaders: ["RateLimit-Remaining"] });
  app.addHook("onRequest", async (request) => {
    request.accountId = PLAYGROUND_ACCOUNT_ID;
  });
  const checkRateLimit = createRateLimit(redis, {
    limit: IMAGES_PER_HOUR,
    windowSeconds: 60 * 60,
    keyFor: (request) => `playground:${visitorKey(clientIp(request, clientIpHeader))}`,
    describe: (secondsLeft) =>
      `You have used your ${IMAGES_PER_HOUR} images for this hour. Try again in ${plural(Math.ceil(secondsLeft / 60), "minute")}.`,
  });

  // The website calls this to find out whether the server is awake.
  app.get("/status", async () => ({ ready: true }));

  registerJobRoutes(app, dependencies, {
    acceptUrls: false,
    maxFileBytes: PLAYGROUND_MAX_FILE_BYTES,
    limitOptions: keepSmall,
    checkImage: refuseLargeAvif,
    beforeSubmit: async (request, reply) => {
      await checkRateLimit(request, reply);
      await refillPlayground(dependencies.db);
    },
  });
}

/** Large results take more memory than the free server has. */
function keepSmall(options: TransformOptions): TransformOptions {
  return {
    ...options,
    width: Math.min(options.width ?? PLAYGROUND_MAX_WIDTH, PLAYGROUND_MAX_WIDTH),
    height: Math.min(options.height ?? PLAYGROUND_MAX_HEIGHT, PLAYGROUND_MAX_HEIGHT),
  };
}

function refuseLargeAvif({ format, width, height }: ImageInfo) {
  if (format === "avif" && width * height > PLAYGROUND_MAX_AVIF_PIXELS) {
    throw new ImageError(
      "image_too_large",
      `The playground accepts AVIF images up to ${PLAYGROUND_MAX_AVIF_PIXELS / 1_000_000} megapixels. Try a JPEG, PNG or WebP.`,
    );
  }
}
