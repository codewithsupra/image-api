import { and, eq, gte, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { accounts, creditEntries } from "./schema.ts";

export const JOB_COST = 1;

export class InsufficientCreditsError extends Error {
  constructor() {
    super("The account does not have enough credits");
    this.name = "InsufficientCreditsError";
  }
}

// Each function changes the balance and records why. They take a transaction so
// that both always happen together, along with whatever caused the change.

export async function chargeForJob(tx: Transaction, accountId: string, jobId: string) {
  // Checking and subtracting in one statement is what makes this safe when many
  // requests arrive at once: Postgres applies them to the row one at a time.
  const charged = await tx
    .update(accounts)
    .set({ balance: sql`${accounts.balance} - ${JOB_COST}` })
    .where(and(eq(accounts.id, accountId), gte(accounts.balance, JOB_COST)))
    .returning({ id: accounts.id });
  if (charged.length === 0) throw new InsufficientCreditsError();

  await tx.insert(creditEntries).values({ accountId, jobId, amount: -JOB_COST, reason: "job" });
}

/** Gives back what the job cost. Repeating it does nothing. */
export async function refundJob(tx: Transaction, jobId: string) {
  const [charge] = await tx
    .select()
    .from(creditEntries)
    .where(and(eq(creditEntries.jobId, jobId), eq(creditEntries.reason, "job")));
  if (!charge) return;

  const { accountId } = charge;
  const amount = -charge.amount;
  const refunded = await tx
    .insert(creditEntries)
    .values({ accountId, jobId, amount, reason: "refund" })
    .onConflictDoNothing()
    .returning({ id: creditEntries.id });
  if (refunded.length > 0) await addToBalance(tx, accountId, amount);
}

export async function grantCredits(tx: Transaction, accountId: string, amount: number) {
  await tx.insert(creditEntries).values({ accountId, amount, reason: "grant" });
  await addToBalance(tx, accountId, amount);
}

export async function getAccount(db: Database, id: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.id, id));
  if (!account) throw new Error(`Account ${id} does not exist`);
  return account;
}

async function addToBalance(tx: Transaction, accountId: string, amount: number) {
  await tx
    .update(accounts)
    .set({ balance: sql`${accounts.balance} + ${amount}` })
    .where(eq(accounts.id, accountId));
}
