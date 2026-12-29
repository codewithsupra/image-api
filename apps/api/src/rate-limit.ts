import { withTimeout } from "@image-api/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { ApiError } from "./errors.ts";

const REDIS_TIMEOUT_MS = 1_000;

interface RateLimitOptions {
  limit: number;
  windowSeconds: number;
  /** Requests with the same key share one allowance. */
  keyFor: (request: FastifyRequest) => string;
  describe: (secondsLeft: number) => string;
}

export function createRateLimit(
  redis: Redis,
  { limit, windowSeconds, keyFor, describe }: RateLimitOptions,
) {
  return async function checkRateLimit(request: FastifyRequest, reply: FastifyReply) {
    const key = `rate:${keyFor(request)}`;
    let count: number;
    let secondsLeft: number;
    try {
      // Sent as one transaction, so a counter can never be left without an expiry.
      const replies = await withTimeout(
        redis.multi().set(key, 0, "EX", windowSeconds, "NX").incr(key).ttl(key).exec(),
        REDIS_TIMEOUT_MS,
      );
      count = Number(replies?.[1]?.[1]);
      secondsLeft = Number(replies?.[2]?.[1]);
    } catch (error) {
      // Credits still cap usage, so stay open without Redis.
      request.log.warn({ err: error }, "rate limit skipped");
      return;
    }

    reply.header("RateLimit-Limit", limit);
    reply.header("RateLimit-Remaining", Math.max(0, limit - count));
    if (count > limit) {
      reply.header("Retry-After", secondsLeft);
      throw new ApiError(429, "rate_limited", describe(secondsLeft));
    }
  };
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
