import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  accounts,
  createSession,
  creditEntries,
  FREE_CREDITS,
  PRO_CREDITS,
  signInWithGitHub,
} from "@image-api/db";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connectServices, uploadForm } from "../../../../tests/services.ts";
import { createBilling } from "./stripe.ts";

const PRICE = "price_pro";
const WEBHOOK_SECRET = "whsec_test";
const ORIGIN = "http://web.test";
const DAY = 86_400_000;

interface FakeSubscription {
  id: string;
  start: number;
  end: number;
  status: string;
  invoice: string;
  isEnding: boolean;
}

/** Stands in for Stripe's API. Tests decide what it knows about each customer. */
function createFakeStripe() {
  const state = {
    subscriptions: new Map<string, FakeSubscription>(),
    requests: [] as { method: string; path: string; body: URLSearchParams }[],
    openSessions: [] as string[],
    isDown: false,
    /** Runs after an answer is prepared and before it is sent. */
    beforeAnswer: async () => {},
  };
  let customers = 0;
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", async () => {
      const { pathname, searchParams } = new URL(request.url!, "http://stripe.test");
      const body = new URLSearchParams(text);
      state.requests.push({ method: request.method!, path: pathname, body });
      const answer = JSON.stringify(respond(request.method!, pathname, searchParams));
      const status = state.isDown ? 500 : 200;
      await state.beforeAnswer();
      response.writeHead(status, { "content-type": "application/json" }).end(answer);
    });
  });

  function respond(method: string, path: string, query: URLSearchParams) {
    if (state.isDown) return { error: { type: "api_error", message: "down" } };
    if (path === "/v1/customers") return { id: `cus_${process.pid}_${++customers}` };
    if (path === "/v1/checkout/sessions" && method === "GET") {
      return { object: "list", data: state.openSessions.map((id) => ({ id })), has_more: false };
    }
    if (path === "/v1/checkout/sessions") return { url: "https://checkout.stripe.test/pay" };
    if (path.endsWith("/expire")) return { id: "expired" };
    if (path === "/v1/billing_portal/sessions") return { url: "https://billing.stripe.test/" };
    if (path === "/v1/subscriptions") {
      const found = state.subscriptions.get(query.get("customer")!);
      const matches = found && found.status === query.get("status") && query.get("price") === PRICE;
      return { object: "list", has_more: false, data: matches ? [present(found)] : [] };
    }
    throw new Error(`Unexpected request: ${method} ${path}`);
  }

  const present = (subscription: FakeSubscription) => ({
    id: subscription.id,
    status: subscription.status,
    cancel_at_period_end: subscription.isEnding,
    cancel_at: null,
    latest_invoice: { status: subscription.invoice },
    items: {
      data: [
        {
          current_period_start: Math.floor(subscription.start / 1_000),
          current_period_end: Math.floor(subscription.end / 1_000),
        },
      ],
    },
  });

  return { server, state };
}

let services: Awaited<ReturnType<typeof connectServices>>;
const fake = createFakeStripe();
const stripe = new Stripe("sk_test_x");
let billing: ReturnType<typeof createBilling>;
let people = 5_000;

beforeAll(async () => {
  services = await connectServices();
  await new Promise<void>((resolve) => fake.server.listen(0, "127.0.0.1", resolve));
  const { port } = fake.server.address() as AddressInfo;
  billing = createBilling({
    secretKey: "rk_test_x",
    webhookSecret: WEBHOOK_SECRET,
    priceId: PRICE,
    server: { protocol: "http", host: "127.0.0.1", port },
  });
});
afterAll(async () => {
  await services.close();
  await new Promise((resolve) => fake.server.close(resolve));
});
beforeEach(() => {
  fake.state.requests.length = 0;
  fake.state.openSessions = [];
  fake.state.isDown = false;
  fake.state.beforeAnswer = async () => {};
});

/** A signed-in person on the Free plan, with everything a test needs to act as them. */
async function createPerson(options: { billing?: undefined; dailyImages?: number } = {}) {
  const { db } = services;
  const id = await signInWithGitHub(db, { id: ++people, login: `person-${people}` });
  const session = await createSession(db, id);
  const token = typeof session === "string" ? session : (session as { token: string }).token;
  const app = await services.buildApp({ as: id, billing, webOrigin: ORIGIN, ...options });
  const headers = { cookie: `session=${token}`, origin: ORIGIN };
  const customer = `cus_test_${people}`;

  return {
    id,
    app,
    customer,
    post: (url: string) => app.inject({ method: "POST", url, headers }),
    get: (url: string) => app.inject({ url, headers }),
    dashboard: async () => (await app.inject({ url: "/dashboard", headers })).json(),
    balance: () => services.getBalance(id),
    set: (values: Partial<typeof accounts.$inferInsert>) =>
      db.update(accounts).set(values).where(eq(accounts.id, id)),
    linkCustomer: () =>
      db.update(accounts).set({ stripeCustomerId: customer }).where(eq(accounts.id, id)),
    submit: () => app.inject({ method: "POST", url: "/v1/jobs", payload: uploadForm(null) }),
    subscribe(changes: Partial<FakeSubscription> = {}) {
      fake.state.subscriptions.set(customer, {
        id: `sub_${customer}`,
        start: Date.now() - DAY,
        end: Date.now() + 29 * DAY,
        status: "active",
        invoice: "paid",
        isEnding: false,
        ...changes,
      });
    },
    unsubscribe: () => fake.state.subscriptions.delete(customer),
    /** Delivers a signed message, as Stripe would. */
    notify(type = "invoice.paid", { secret = WEBHOOK_SECRET, tamper = false } = {}) {
      const payload = JSON.stringify({
        id: "evt_1",
        object: "event",
        type,
        data: { object: { customer } },
      });
      const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
      return app.inject({
        method: "POST",
        url: "/webhooks/stripe",
        headers: { "content-type": "application/json", "stripe-signature": signature },
        payload: tamper ? payload.replace("evt_1", "evt_2") : payload,
      });
    },
  };
}

const requestsTo = (path: string) => fake.state.requests.filter((r) => r.path === path);

describe("upgrading", () => {
  it("opens Stripe's payment page for a new customer", async () => {
    const person = await createPerson();
    const response = await person.post("/billing/checkout");
    expect(response.json()).toEqual({ url: "https://checkout.stripe.test/pay" });

    const { body } = requestsTo("/v1/checkout/sessions").find((r) => r.method === "POST")!;
    expect(body.get("mode")).toBe("subscription");
    expect(body.get("line_items[0][price]")).toBe(PRICE);
    expect(body.get("success_url")).toBe(`${ORIGIN}/api/billing/return`);
    expect(body.get("custom_text[submit][message]")).toContain("No real money");
  });

  it("reuses the customer and closes payment pages left open", async () => {
    const person = await createPerson();
    await person.post("/billing/checkout");
    fake.state.openSessions = ["cs_old"];
    await person.post("/billing/checkout");
    expect(requestsTo("/v1/customers")).toHaveLength(1);
    expect(requestsTo("/v1/checkout/sessions/cs_old/expire")).toHaveLength(1);
  });

  it("refuses a second subscription, even if we missed the first", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    const response = await person.post("/billing/checkout");
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("already_pro");
  });

  it("shows the new plan as soon as Stripe sends the person back", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    const response = await person.get("/billing/return");
    expect(response.headers.location).toBe(`${ORIGIN}/dashboard`);
    expect(await person.dashboard()).toMatchObject({
      credits: PRO_CREDITS,
      plan: { name: "pro", monthlyCredits: PRO_CREDITS, isEnding: false, canUpgrade: false },
    });
  });

  it("still returns to the dashboard when Stripe is down", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    fake.state.isDown = true;
    expect((await person.get("/billing/return")).statusCode).toBe(302);
  });

  it("opens the page for managing the plan, for customers only", async () => {
    const person = await createPerson();
    expect((await person.post("/billing/portal")).statusCode).toBe(409);
    await person.linkCustomer();
    expect((await person.post("/billing/portal")).json().url).toContain("billing.stripe.test");
  });

  it("needs a session, and says so when payments are not set up", async () => {
    const person = await createPerson({ billing: undefined });
    expect((await person.post("/billing/checkout")).statusCode).toBe(503);
    expect((await person.notify()).statusCode).toBe(503);
    expect((await person.dashboard()).plan.canUpgrade).toBe(false);
    const stranger = await person.app.inject({
      method: "POST",
      url: "/billing/checkout",
      headers: { origin: ORIGIN },
    });
    expect(stranger.statusCode).toBe(401);
  });

  it("never accepts a real key", () => {
    const options = { webhookSecret: "x", priceId: PRICE };
    expect(() => createBilling({ secretKey: "sk_live_x", ...options })).toThrow("test key");
  });
});

describe("messages from Stripe", () => {
  it("adds credits once, however often and in whatever order messages arrive", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    const types = ["invoice.paid", "customer.subscription.created", "checkout.session.completed"];
    const responses = await Promise.all(
      [...types, ...types, ...types].map((t) => person.notify(t)),
    );
    expect(responses.map((r) => r.statusCode)).toEqual(Array(9).fill(200));
    expect(await person.balance()).toBe(PRO_CREDITS);

    const entries = await services.db
      .select()
      .from(creditEntries)
      .where(eq(creditEntries.accountId, person.id));
    expect(entries.filter((e) => e.period?.startsWith("pro:"))).toHaveLength(1);
  });

  it("refuses unsigned, wrongly signed and altered messages", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    const unsigned = await person.app.inject({
      method: "POST",
      url: "/webhooks/stripe",
      payload: { type: "invoice.paid" },
    });
    const forged = await person.notify("invoice.paid", { secret: "whsec_other" });
    const altered = await person.notify("invoice.paid", { tamper: true });
    expect([unsigned, forged, altered].map((r) => r.statusCode)).toEqual([400, 400, 400]);
    expect(await person.balance()).toBe(FREE_CREDITS);
  });

  it("ignores other messages and unknown customers", async () => {
    const person = await createPerson();
    expect((await person.notify("invoice.paid")).statusCode).toBe(200);
    expect((await person.notify("customer.updated")).statusCode).toBe(200);
    expect(fake.state.requests).toHaveLength(0);
  });

  it("fails when Stripe can't be asked, so that Stripe sends it again", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    fake.state.isDown = true;
    expect((await person.notify()).statusCode).toBe(500);
    fake.state.isDown = false;
    expect((await person.notify()).statusCode).toBe(200);
    expect(await person.balance()).toBe(PRO_CREDITS);
  });

  it("does not let a slow, older answer undo a newer one", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let isFirst = true;
    let reached = () => {};
    const firstAsked = new Promise<void>((resolve) => (reached = resolve));
    fake.state.beforeAnswer = async () => {
      if (!isFirst) return;
      isFirst = false;
      reached();
      await held;
    };
    const slow = person.notify(); // Answered "Pro", but only delivered at the end.
    await firstAsked;
    person.unsubscribe();
    await person.notify("customer.subscription.deleted");
    release();
    await slow;
    expect((await person.dashboard()).plan.name).toBe("free");
    expect(await person.balance()).toBe(FREE_CREDITS);
  });
});

describe("each month", () => {
  it("starts Pro credits fresh only once the new period is paid", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    await person.notify();
    await services.db.transaction(async (tx) => {
      await tx
        .insert(creditEntries)
        .values({ accountId: person.id, amount: -400, reason: "grant" });
      await tx
        .update(accounts)
        .set({ balance: PRO_CREDITS - 400 })
        .where(eq(accounts.id, person.id));
    });

    const next = { start: Date.now() + 29 * DAY, end: Date.now() + 59 * DAY };
    person.subscribe({ ...next, invoice: "draft" });
    await person.notify("customer.subscription.updated");
    expect(await person.balance()).toBe(PRO_CREDITS - 400);

    person.subscribe({ ...next, invoice: "paid" });
    await person.notify();
    expect(await person.balance()).toBe(PRO_CREDITS);
  });

  it("starts Free credits fresh, once, when the account is next used", async () => {
    const person = await createPerson();
    await services.db
      .update(creditEntries)
      .set({ period: "free:2020-01", amount: 3 })
      .where(eq(creditEntries.accountId, person.id));
    await person.set({ renewedFor: "free:2020-01", balance: 3 });
    const answers = await Promise.all([1, 2, 3, 4].map(() => person.app.inject("/v1/account")));
    expect(answers.map((a) => a.json().credits)).toEqual(Array(4).fill(FREE_CREDITS));
  });

  it("notices a missed renewal by itself, and survives Stripe being down", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    await person.notify();
    const overdue = { proUntil: new Date(Date.now() - DAY), planCheckedAt: null };

    await person.set(overdue);
    fake.state.isDown = true;
    expect((await person.app.inject("/v1/account")).statusCode).toBe(200);

    fake.state.isDown = false;
    await person.set(overdue);
    person.unsubscribe();
    expect((await person.app.inject("/v1/account")).json().credits).toBe(FREE_CREDITS);
  });

  it("keeps Pro until the end after cancelling, then returns to Free", async () => {
    const person = await createPerson();
    await person.linkCustomer();
    person.subscribe();
    await person.notify();
    person.subscribe({ isEnding: true });
    await person.notify("customer.subscription.updated");
    expect(await person.dashboard()).toMatchObject({
      credits: PRO_CREDITS,
      plan: { name: "pro", isEnding: true },
    });
    person.unsubscribe();
    await person.notify("customer.subscription.deleted");
    expect(await person.dashboard()).toMatchObject({
      credits: FREE_CREDITS,
      plan: { name: "free", isEnding: false, canUpgrade: true },
    });
  });
});

describe("the daily limit for everyone", () => {
  it("stops new images but nothing else", async () => {
    const person = await createPerson({ dailyImages: 0 });
    const response = await person.submit();
    expect(response.statusCode).toBe(429);
    expect(response.json().error.code).toBe("daily_limit");
    expect((await person.app.inject("/v1/account")).statusCode).toBe(200);
  });
});
