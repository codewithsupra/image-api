import {
  applySubscription,
  freePeriod,
  getAccount,
  renewFreeCredits,
  startPlanCheck,
  type Account,
  type Database,
} from "@image-api/db";
import type { FastifyBaseLogger } from "fastify";
import type { Billing } from "./stripe.ts";

const RECHECK_AFTER_MS = 5 * 60_000;

/** Asks Stripe for the account's plan and makes the account match it. */
export async function syncPlan(db: Database, billing: Billing, accountId: string) {
  const { check, customerId } = await startPlanCheck(db, accountId);
  if (!customerId) return;
  await applySubscription(db, accountId, check, await billing.findSubscription(customerId));
}

/**
 * Brings plan and credits up to date before they are used or shown. The free server
 * sleeps, so it can miss both the start of a month and a message from Stripe.
 */
export async function refreshAccount(
  db: Database,
  billing: Billing | undefined,
  accountId: string,
  log: FastifyBaseLogger,
): Promise<Account> {
  let account = await getAccount(db, accountId);
  if (billing && isOverdue(account)) {
    try {
      await syncPlan(db, billing, accountId);
      account = await getAccount(db, accountId);
    } catch (error) {
      // Carry on with what we know: a problem at Stripe must not stop the API.
      log.warn({ err: error }, "could not check the plan with Stripe");
    }
  }
  if (account.plan === "free" && account.renewedFor !== freePeriod()) {
    await db.transaction((tx) => renewFreeCredits(tx, accountId));
    account = await getAccount(db, accountId);
  }
  return account;
}

/** The paid period is over, but we haven't heard whether it was renewed. */
function isOverdue({ plan, proUntil, planCheckedAt }: Account): boolean {
  const now = Date.now();
  if (plan !== "pro" || !proUntil || proUntil.getTime() > now) return false;
  return !planCheckedAt || planCheckedAt.getTime() < now - RECHECK_AFTER_MS;
}
