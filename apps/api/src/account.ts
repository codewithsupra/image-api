import type { FastifyInstance } from "fastify";
import { refreshAccount } from "./billing/plans.ts";
import type { BillingDependencies } from "./billing/routes.ts";

export function registerAccountRoutes(
  app: FastifyInstance,
  { db, billing }: Pick<BillingDependencies, "db" | "billing">,
) {
  app.get("/account", async ({ accountId, log }) => {
    const { name, balance } = await refreshAccount(db, billing, accountId, log);
    return { name, credits: balance };
  });
}
