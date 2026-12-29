import { withTimeout } from "@image-api/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import ipaddr from "ipaddr.js";
import { ApiError } from "../errors.ts";

const WINDOW_SECONDS = 60 * 60;
const REDIS_TIMEOUT_MS = 1_000;

/** Allows each visitor a number of requests per hour. */
export function createRateLimit(redis: Redis, limit: number, clientIpHeader?: string) {
  return async function checkRateLimit(request: FastifyRequest, reply: FastifyReply) {
    const key = `rate:playground:${visitorKey(clientIp(request, clientIpHeader))}`;
    let count: number;
    let secondsLeft: number;
    try {
      // Sent as one transaction, so a counter can never be left without an expiry.
      const replies = await withTimeout(
        redis.multi().set(key, 0, "EX", WINDOW_SECONDS, "NX").incr(key).ttl(key).exec(),
        REDIS_TIMEOUT_MS,
      );
      count = Number(replies?.[1]?.[1]);
      secondsLeft = Number(replies?.[2]?.[1]);
    } catch (error) {
      // The shared daily credits still cap usage, so stay open without Redis.
      request.log.warn({ err: error }, "rate limit skipped");
      return;
    }

    reply.header("RateLimit-Limit", limit);
    reply.header("RateLimit-Remaining", Math.max(0, limit - count));
    if (count > limit) {
      reply.header("Retry-After", secondsLeft);
      const minutes = Math.ceil(secondsLeft / 60);
      throw new ApiError(
        429,
        "rate_limited",
        `You have used your ${limit} images for this hour. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      );
    }
  };
}

/** Behind a hosting provider's proxy, the connection itself comes from the proxy. */
function clientIp(request: FastifyRequest, header?: string): string {
  const reported = header && request.headers[header];
  return typeof reported === "string" && ipaddr.isValid(reported) ? reported : request.ip;
}

/** One IPv6 customer usually controls a whole /64 block, so count it as one. */
export function visitorKey(ip: string): string {
  const address = ipaddr.process(ip);
  if (address.kind() === "ipv4") return address.toString();
  return `${(address as ipaddr.IPv6).parts
    .slice(0, 4)
    .map((part) => part.toString(16))
    .join(":")}::/64`;
}
