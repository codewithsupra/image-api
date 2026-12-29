import {
  ApiKeyLimitError,
  createApiKey,
  getAccount,
  jobs,
  listApiKeys,
  MAX_API_KEYS,
  revokeApiKey,
  type Database,
} from "@image-api/db";
import type { Storage } from "@image-api/storage";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { forbidCaching, requireOwnWebsite, requireSession, type Cookies } from "./auth/session.ts";
import { ApiError } from "./errors.ts";
import { presentJob } from "./jobs/present.ts";

const RECENT_JOBS = 20;

const newKeySchema = z.object({ name: z.string().trim().min(1).max(50) });

export interface DashboardDependencies {
  db: Database;
  storage: Storage;
  webOrigin: string;
}

/** What signed-in people see and manage on the website. */
export async function registerDashboard(
  app: FastifyInstance,
  { db, storage, webOrigin, cookies }: DashboardDependencies & { cookies: Cookies },
) {
  app.addHook("onRequest", forbidCaching);
  app.addHook("onRequest", requireOwnWebsite(webOrigin));
  app.addHook("onRequest", requireSession(db, cookies));

  app.get("/", async ({ accountId }) => {
    const [account, keys, recent] = await Promise.all([
      getAccount(db, accountId),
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
