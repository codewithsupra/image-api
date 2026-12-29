import { getAccount, type Database } from "@image-api/db";
import type { FastifyInstance } from "fastify";

export interface AccountDependencies {
  db: Database;
  accountId: string;
}

export function registerAccountRoutes(
  app: FastifyInstance,
  { db, accountId }: AccountDependencies,
) {
  app.get("/v1/account", async () => {
    const { name, balance } = await getAccount(db, accountId);
    return { name, credits: balance };
  });
}
