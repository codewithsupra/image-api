import { Redis } from "ioredis";

/** Forgets this computer's earlier visits, so repeated runs don't hit the hourly limit. */
export default async function globalSetup() {
  const redis = new Redis(process.env.REDIS_URL!);
  await redis.del("rate:playground:127.0.0.1", "rate:playground:0:0:0:0::/64");
  await redis.quit();
}
