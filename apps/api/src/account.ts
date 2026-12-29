import { getAccount, type Database } from "@image-api/db";
import type { FastifyInstance } from "fastify";

export function registerAccountRoutes(app: FastifyInstance, { db }: { db: Database }) {
  app.get("/account", async ({ accountId }) => {
    const { name, balance } = await getAccount(db, accountId);
    return { name, credits: balance };
  });
}
