import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import type { Database } from "./client.ts";
import { accounts, apiKeys } from "./schema.ts";
import { createToken, hashToken } from "./tokens.ts";

export const MAX_API_KEYS = 5;
const KEY_PREFIX = "ik_";
const VISIBLE_CHARACTERS = KEY_PREFIX.length + 6;
const LAST_USED_PRECISION_MS = 60_000;

export class ApiKeyLimitError extends Error {
  constructor() {
    super(`An account can have ${MAX_API_KEYS} active API keys`);
    this.name = "ApiKeyLimitError";
  }
}

const publicColumns = {
  id: apiKeys.id,
  name: apiKeys.name,
  prefix: apiKeys.prefix,
  createdAt: apiKeys.createdAt,
  lastUsedAt: apiKeys.lastUsedAt,
};

/** Creates a key. This is the only time the key itself is available. */
export function createApiKey(db: Database, accountId: string, name: string) {
  return db.transaction(async (tx) => {
    // Locking the account stops simultaneous requests from passing the limit together.
    await tx.select().from(accounts).where(eq(accounts.id, accountId)).for("update");
    const active = await tx.$count(apiKeys, isActive(accountId));
    if (active >= MAX_API_KEYS) throw new ApiKeyLimitError();

    const key = createToken(KEY_PREFIX);
    const [saved] = await tx
      .insert(apiKeys)
      .values({ accountId, name, hash: hashToken(key), prefix: key.slice(0, VISIBLE_CHARACTERS) })
      .returning(publicColumns);
    return { ...saved!, key };
  });
}

export function listApiKeys(db: Database, accountId: string) {
  return db
    .select(publicColumns)
    .from(apiKeys)
    .where(isActive(accountId))
    .orderBy(desc(apiKeys.createdAt));
}

/** Stops a key from working. Returns false if the account has no such active key. */
export async function revokeApiKey(db: Database, accountId: string, id: string): Promise<boolean> {
  const revoked = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), isActive(accountId)))
    .returning({ id: apiKeys.id });
  return revoked.length > 0;
}

/** Finds whose key this is, and notes that it was used. */
export async function findApiKeyAccount(db: Database, key: string): Promise<string | null> {
  const [found] = await db
    .select({ id: apiKeys.id, accountId: apiKeys.accountId, lastUsedAt: apiKeys.lastUsedAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.hash, hashToken(key)), isNull(apiKeys.revokedAt)));
  if (!found) return null;

  // Once a minute is precise enough, and saves a write on most requests.
  const recently = new Date(Date.now() - LAST_USED_PRECISION_MS);
  if (!found.lastUsedAt || found.lastUsedAt < recently) {
    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(
        and(
          eq(apiKeys.id, found.id),
          or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, recently)),
        ),
      );
  }
  return found.accountId;
}

const isActive = (accountId: string) =>
  and(eq(apiKeys.accountId, accountId), isNull(apiKeys.revokedAt));
