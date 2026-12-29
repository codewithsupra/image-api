import { findAccountByCustomer, getAccount, saveCustomer, type Database } from "@image-api/db";
import type { FastifyInstance } from "fastify";
import { forbidCaching, requireOwnWebsite, requireSession, type Cookies } from "../auth/session.ts";
import { ApiError } from "../errors.ts";
import { syncPlan } from "./plans.ts";
import type { Billing } from "./stripe.ts";

export interface BillingDependencies {
  db: Database;
  /** Missing until the Stripe settings are filled in. */
  billing?: Billing;
  webOrigin: string;
}

/** Upgrading and managing the plan. Both happen on Stripe's own pages. */
export async function registerBilling(
  app: FastifyInstance,
  { db, billing, webOrigin, cookies }: BillingDependencies & { cookies: Cookies },
) {
  app.addHook("onRequest", forbidCaching);
  app.addHook("onRequest", requireOwnWebsite(webOrigin));
  app.addHook("onRequest", requireSession(db, cookies));

  const returnUrl = `${webOrigin}/api/billing/return`;
  const dashboardUrl = `${webOrigin}/dashboard`;

  app.post("/checkout", async ({ accountId }) => {
    if (!billing) throw unavailable();
    await syncPlan(db, billing, accountId);
    const account = await getAccount(db, accountId);
    if (account.plan === "pro") throw new ApiError(409, "already_pro", "You already have Pro.");
    const customerId =
      account.stripeCustomerId ??
      (await saveCustomer(db, accountId, await billing.createCustomer(accountId)));
    return { url: await billing.startCheckout(customerId, returnUrl, dashboardUrl) };
  });

  app.post("/portal", async ({ accountId }) => {
    if (!billing) throw unavailable();
    const { stripeCustomerId } = await getAccount(db, accountId);
    if (!stripeCustomerId) throw new ApiError(409, "no_plan", "You have no paid plan to manage.");
    return { url: await billing.openPortal(stripeCustomerId, returnUrl) };
  });

  // Stripe sends people back here. Checking now means they see their new plan at once.
  app.get("/return", async ({ accountId, log }, reply) => {
    try {
      if (billing) await syncPlan(db, billing, accountId);
    } catch (error) {
      log.warn({ err: error }, "could not check the plan; Stripe's message will do it");
    }
    return reply.redirect(dashboardUrl);
  });
}

/** Messages from Stripe about payments and plans. */
export async function registerStripeWebhook(
  app: FastifyInstance,
  { db, billing }: Pick<BillingDependencies, "db" | "billing">,
) {
  // The signature covers the exact bytes, so the body must not be parsed first.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (_request, body, done) =>
    done(null, body),
  );

  app.post("/stripe", async (request, reply) => {
    if (!billing) throw unavailable();
    let customerId: string | null;
    try {
      const signature = String(request.headers["stripe-signature"] ?? "");
      customerId = billing.readWebhook(request.body as Buffer, signature);
    } catch (cause) {
      throw new ApiError(400, "invalid_signature", "The signature is not valid.", { cause });
    }
    // The message only says that something changed. syncPlan asks Stripe what is true
    // now, so messages may repeat or arrive in any order. If it fails, Stripe retries.
    const accountId = customerId && (await findAccountByCustomer(db, customerId));
    if (accountId) await syncPlan(db, billing, accountId);
    return reply.code(200).send({ received: true });
  });
}

const unavailable = () =>
  new ApiError(503, "billing_unavailable", "Payments are not set up on this server yet.");
