import {
  ApiKeyLimitError,
  createApiKey,
  FREE_CREDITS,
  jobs,
  listApiKeys,
  MAX_API_KEYS,
  PRO_CREDITS,
  revokeApiKey,
} from "@image-api/db";
import type { Storage } from "@image-api/storage";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { forbidCaching, requireOwnWebsite, requireSession, type Cookies } from "./auth/session.ts";
import { refreshAccount } from "./billing/plans.ts";
import type { BillingDependencies } from "./billing/routes.ts";
import { ApiError } from "./errors.ts";
import { presentJob } from "./jobs/present.ts";

const RECENT_JOBS = 20;

const newKeySchema = z.object({ name: z.string().trim().min(1).max(50) });

export interface DashboardDependencies extends BillingDependencies {
  storage: Storage;
}

/** What signed-in people see and manage on the website. */
export async function registerDashboard(
  app: FastifyInstance,
  { db, storage, billing, webOrigin, cookies }: DashboardDependencies & { cookies: Cookies },
) {
  app.addHook("onRequest", forbidCaching);
  app.addHook("onRequest", requireOwnWebsite(webOrigin));
  app.addHook("onRequest", requireSession(db, cookies));

  app.get("/", async ({ accountId, log }) => {
    const [account, keys, recent] = await Promise.all([
      refreshAccount(db, billing, accountId, log),
      listApiKeys(db, accountId),
      db
        .select()
        .from(jobs)
        .where(eq(jobs.accountId, accountId))
        .orderBy(desc(jobs.createdAt))
        .limit(RECENT_JOBS),
    ]);
    return {
      name: account.name,
      credits: account.balance,
      plan: {
        name: account.plan ?? "free",
        monthlyCredits: account.plan === "pro" ? PRO_CREDITS : FREE_CREDITS,
        // When credits start fresh or, for a cancelled plan, when it ends.
        renewsAt: account.plan === "pro" ? account.proUntil : startOfNextMonth(),
        isEnding: account.proIsEnding,
        canUpgrade: billing !== undefined && account.plan === "free",
      },
      keys,
      jobs: await Promise.all(recent.map((job) => presentJob(job, storage))),
    };
  });

  app.post("/keys", async (request, reply) => {
    const body = newKeySchema.safeParse(request.body);
    if (!body.success) {
      throw new ApiError(400, "invalid_name", "Give the key a name of 1 to 50 characters.");
    }
    try {
      return await reply.code(201).send(await createApiKey(db, request.accountId, body.data.name));
    } catch (error) {
      if (!(error instanceof ApiKeyLimitError)) throw error;
      throw new ApiError(
        409,
        "too_many_keys",
        `You can have ${MAX_API_KEYS} keys. Delete one you no longer use first.`,
      );
    }
  });

  app.delete<{ Params: { id: string } }>("/keys/:id", async (request, reply) => {
    const id = z.uuid().safeParse(request.params.id);
    if (!id.success || !(await revokeApiKey(db, request.accountId, id.data))) {
      throw new ApiError(404, "key_not_found", "You have no active key with this ID.");
    }
    return reply.code(204).send();
  });
}

function startOfNextMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}
