import { and, eq, gte, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { grantCredits } from "./credits.ts";
import { accounts, creditEntries } from "./schema.ts";

/** All playground visitors share this account. */
export const PLAYGROUND_ACCOUNT_ID = "00000000-0000-4000-8000-000000000002";
export const PLAYGROUND_DAILY_CREDITS = 100;

/**
 * Tops the playground up to its daily allowance, once per day (UTC). This runs
 * when someone uses the playground, so no scheduled task is needed.
 */
export function refillPlayground(db: Database, now = new Date()): Promise<void> {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);

  return db.transaction(async (tx) => {
    await tx
      .insert(accounts)
      .values({ id: PLAYGROUND_ACCOUNT_ID, name: "Playground" })
      .onConflictDoNothing();
    // Locking the account stops two visitors from both triggering a refill.
    const [account] = await tx
      .select()
      .from(accounts)
      .where(eq(accounts.id, PLAYGROUND_ACCOUNT_ID))
      .for("update");
    const missing = PLAYGROUND_DAILY_CREDITS - account!.balance;
    if (missing <= 0) return;

    const [refill] = await tx
      .select({ id: creditEntries.id })
      .from(creditEntries)
      .where(
        and(
          eq(creditEntries.accountId, PLAYGROUND_ACCOUNT_ID),
          eq(creditEntries.reason, "grant"),
          gte(creditEntries.createdAt, sql`${today.toISOString()}::timestamptz`),
        ),
      )
      .limit(1);
    if (!refill) await grantCredits(tx, PLAYGROUND_ACCOUNT_ID, missing);
  });
}
