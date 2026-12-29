import { and, eq, gte, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { accounts, creditEntries, type Account } from "./schema.ts";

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

/**
 * Sets the balance to a new allowance, so unused credits don't carry over. Does
 * nothing if this period was already renewed. The account must be locked.
 */
export async function renewCredits(
  tx: Transaction,
  account: Pick<Account, "id" | "balance">,
  period: string,
  allowance: number,
): Promise<void> {
  const amount = allowance - account.balance;
  const renewed = await tx
    .insert(creditEntries)
    .values({ accountId: account.id, amount, reason: "renewal", period })
    .onConflictDoNothing({ target: [creditEntries.accountId, creditEntries.period] })
    .returning({ id: creditEntries.id });
  if (renewed.length > 0) await addToBalance(tx, account.id, amount);
  await tx.update(accounts).set({ renewedFor: period }).where(eq(accounts.id, account.id));
}

/** Lowers the balance to a limit, if it is above it. The account must be locked. */
export async function capCredits(
  tx: Transaction,
  { id: accountId, balance }: Pick<Account, "id" | "balance">,
  limit: number,
) {
  if (balance <= limit) return;
  const amount = limit - balance;
  await tx.insert(creditEntries).values({ accountId, amount, reason: "renewal" });
  await addToBalance(tx, accountId, amount);
}

/** Reads the account and stops others from changing it until the transaction ends. */
export async function lockAccount(tx: Transaction, id: string): Promise<Account> {
  const [account] = await tx.select().from(accounts).where(eq(accounts.id, id)).for("update");
  if (!account) throw new Error(`Account ${id} does not exist`);
  return account;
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
