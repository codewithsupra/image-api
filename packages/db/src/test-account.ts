import { and, eq } from "drizzle-orm";
import type { Database } from "./client.ts";
import { grantCredits } from "./credits.ts";
import { accounts, creditEntries } from "./schema.ts";

/** For local development only. Production never creates it. */
export const TEST_ACCOUNT_ID = "00000000-0000-4000-8000-000000000001";
const STARTING_CREDITS = 100;

/** Creates the test account with its starting credits. Safe to run repeatedly. */
export function seedTestAccount(db: Database): Promise<void> {
  return db.transaction(async (tx) => {
    await tx
      .insert(accounts)
      .values({ id: TEST_ACCOUNT_ID, name: "Test account" })
      .onConflictDoNothing();
    // Locking the account stops two seeds from both granting credits.
    await tx.select().from(accounts).where(eq(accounts.id, TEST_ACCOUNT_ID)).for("update");
    const grants = await tx
      .select({ id: creditEntries.id })
      .from(creditEntries)
      .where(and(eq(creditEntries.accountId, TEST_ACCOUNT_ID), eq(creditEntries.reason, "grant")))
      .limit(1);
    if (grants.length === 0) await grantCredits(tx, TEST_ACCOUNT_ID, STARTING_CREDITS);
  });
}
