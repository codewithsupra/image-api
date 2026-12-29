import type { Subscription } from "@image-api/db";
import Stripe from "stripe";

const TIMEOUT_MS = 10_000;

/** Everything the app needs from Stripe, in the app's own terms. */
export interface Billing {
  createCustomer(accountId: string): Promise<string>;
  /** Returns the address of Stripe's payment page. */
  startCheckout(customerId: string, returnUrl: string, cancelUrl: string): Promise<string>;
  /** Returns the address of Stripe's page for managing the plan. */
  openPortal(customerId: string, returnUrl: string): Promise<string>;
  findSubscription(customerId: string): Promise<Subscription | null>;
  /** Checks the signature, then returns whose billing changed. Null if nobody's did. */
  readWebhook(body: Buffer, signature: string): string | null;
}

interface BillingOptions {
  secretKey: string;
  webhookSecret: string;
  priceId: string;
  /** Tests point this at a stand-in for Stripe. */
  server?: { protocol: "http"; host: string; port: number };
}

const RELEVANT_EVENTS = new Set<string>([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] satisfies Stripe.Event.Type[]);

export function createBilling({
  secretKey,
  webhookSecret,
  priceId,
  server,
}: BillingOptions): Billing {
  // This is a demo: refusing real keys means it can never charge anyone.
  if (!/^[rs]k_test_/.test(secretKey)) throw new Error("STRIPE_SECRET_KEY must be a test key");

  const stripe = new Stripe(secretKey, {
    apiVersion: "2026-12-16.endive",
    timeout: TIMEOUT_MS,
    maxNetworkRetries: 1,
    ...server,
  });

  return {
    async createCustomer(accountId) {
      const { id } = await stripe.customers.create(
        { metadata: { accountId } },
        { idempotencyKey: `customer-${accountId}` }, // Two clicks make one customer.
      );
      return id;
    },

    async startCheckout(customer, returnUrl, cancelUrl) {
      // A forgotten payment page in another tab could lead to a second subscription.
      const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 10 });
      await Promise.all(open.data.map(({ id }) => stripe.checkout.sessions.expire(id)));

      const session = await stripe.checkout.sessions.create({
        customer,
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: returnUrl,
        cancel_url: cancelUrl,
        integration_identifier: "image_api_kvqzhtwm",
        custom_text: {
          submit: {
            message:
              "This is a demo. No real money is taken. Use the test card 4242 4242 4242 4242, any future date and any CVC.",
          },
        },
      });
      return session.url!;
    },

    async openPortal(customer, returnUrl) {
      const session = await stripe.billingPortal.sessions.create({
        customer,
        return_url: returnUrl,
      });
      return session.url;
    },

    async findSubscription(customer) {
      const { data } = await stripe.subscriptions.list({
        customer,
        price: priceId,
        status: "active",
        limit: 1, // The newest.
        expand: ["data.latest_invoice"],
      });
      const [subscription] = data;
      const item = subscription?.items.data[0];
      if (!subscription || !item) return null;
      const invoice = subscription.latest_invoice as Stripe.Invoice | null;
      return {
        id: subscription.id,
        periodStart: new Date(item.current_period_start * 1_000),
        periodEnd: new Date(item.current_period_end * 1_000),
        isPaid: invoice?.status === "paid",
        isEnding: subscription.cancel_at_period_end || subscription.cancel_at !== null,
      };
    },

    readWebhook(body, signature) {
      const event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
      if (!RELEVANT_EVENTS.has(event.type)) return null;
      const { customer } = event.data.object as { customer?: string | { id: string } | null };
      return typeof customer === "string" ? customer : (customer?.id ?? null);
    },
  };
}
