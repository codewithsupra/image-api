import { and, count, eq, gte, isNull, ne, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { capCredits, lockAccount, renewCredits } from "./credits.ts";
import { PLAYGROUND_ACCOUNT_ID } from "./playground-account.ts";
import { accounts, jobs } from "./schema.ts";

export const FREE_CREDITS = 100;
export const PRO_CREDITS = 10_000;

/** What we need to know about someone's active subscription. */
export interface Subscription {
  id: string;
  periodStart: Date;
  periodEnd: Date;
  /** Whether the current period has been paid for. A renewal takes about an hour. */
  isPaid: boolean;
  /** Cancelled, but still running until the end of the period. */
  isEnding: boolean;
}

/** Free credits renew at the start of each month (UTC). */
export const freePeriod = (now = new Date()) => `free:${now.toISOString().slice(0, 7)}`;

/** Gives a Free account this month's credits, unless it already had them. */
export async function renewFreeCredits(tx: Transaction, accountId: string, now = new Date()) {
  const account = await lockAccount(tx, accountId);
  if (account.plan === "free") await renewCredits(tx, account, freePeriod(now), FREE_CREDITS);
}

/** Numbers a check with Stripe. Call it before asking, and pass the number on with the answer. */
export async function startPlanCheck(db: Database, accountId: string) {
  const [account] = await db
    .update(accounts)
    .set({ planChecks: sql`${accounts.planChecks} + 1`, planCheckedAt: new Date() })
    .where(eq(accounts.id, accountId))
    .returning({ check: accounts.planChecks, customerId: accounts.stripeCustomerId });
  if (!account) throw new Error(`Account ${accountId} does not exist`);
  return account;
}

/**
 * Makes the account match its subscription in Stripe. This compares states instead
 * of following events, so repeated, late and reordered events are all harmless.
 */
export function applySubscription(
  db: Database,
  accountId: string,
  check: number,
  subscription: Subscription | null,
): Promise<void> {
  return db.transaction(async (tx) => {
    const account = await lockAccount(tx, accountId);
    if (check <= account.planApplied) return; // A newer answer is already in place.

    await tx
      .update(accounts)
      .set({
        planApplied: check,
        plan: subscription ? "pro" : "free",
        proUntil: subscription?.periodEnd ?? null,
        proIsEnding: subscription?.isEnding ?? false,
      })
      .where(eq(accounts.id, accountId));

    if (subscription?.isPaid) {
      const period = `pro:${subscription.id}:${subscription.periodStart.toISOString()}`;
      await renewCredits(tx, account, period, PRO_CREDITS);
    }
    if (!subscription && account.plan === "pro") await capCredits(tx, account, FREE_CREDITS);
  });
}

/** Remembers the account's customer in Stripe. Returns the one already saved, if any. */
export async function saveCustomer(
  db: Database,
  accountId: string,
  customerId: string,
): Promise<string> {
  await db
    .update(accounts)
    .set({ stripeCustomerId: customerId })
    .where(and(eq(accounts.id, accountId), isNull(accounts.stripeCustomerId)));
  const [account] = await db
    .select({ customerId: accounts.stripeCustomerId })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  return account!.customerId!;
}

export async function findAccountByCustomer(
  db: Database,
  customerId: string,
): Promise<string | null> {
  const [account] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.stripeCustomerId, customerId));
  return account?.id ?? null;
}

/** Counts today's images (UTC) from everyone but the playground, which has its own limit. */
export async function countImagesToday(db: Database, now = new Date()): Promise<number> {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const [result] = await db
    .select({ images: count() })
    .from(jobs)
    .where(and(gte(jobs.createdAt, today), ne(jobs.accountId, PLAYGROUND_ACCOUNT_ID)));
  return result!.images;
}
