import { and, eq, gt, lte } from "drizzle-orm";
import type { Database } from "./client.ts";
import { sessions } from "./schema.ts";
import { createToken, hashToken } from "./tokens.ts";

export const SESSION_DAYS = 30;

/** Returns the token to keep in the visitor's cookie. */
export async function createSession(db: Database, accountId: string): Promise<string> {
  // Clearing old sessions here avoids needing a scheduled task.
  await db.delete(sessions).where(lte(sessions.expiresAt, new Date()));
  const token = createToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1_000);
  await db.insert(sessions).values({ tokenHash: hashToken(token), accountId, expiresAt });
  return token;
}

export async function findSessionAccount(db: Database, token: string): Promise<string | null> {
  const [session] = await db
    .select({ accountId: sessions.accountId })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return session?.accountId ?? null;
}

export async function deleteSession(db: Database, token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}
