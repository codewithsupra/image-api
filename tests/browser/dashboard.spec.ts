import { readFileSync } from "node:fs";
import {
  accounts,
  apiKeys,
  createDatabase,
  createSession,
  creditEntries,
  grantCredits,
  jobs,
  sessions,
} from "@image-api/db";
import { expect, test, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";

const API_URL = process.env.API_URL!;
const { db, pool } = createDatabase(process.env.DATABASE_URL!);
const created: string[] = [];

test.afterAll(async () => {
  for (const id of created) {
    await db.delete(creditEntries).where(eq(creditEntries.accountId, id));
    await db.delete(jobs).where(eq(jobs.accountId, id));
    await db.delete(apiKeys).where(eq(apiKeys.accountId, id));
    await db.delete(sessions).where(eq(sessions.accountId, id));
    await db.delete(accounts).where(eq(accounts.id, id));
  }
  await pool.end();
});

/** Signs in without GitHub, which the API's own tests cover. */
async function signIn(page: Page) {
  const [account] = await db.insert(accounts).values({ name: "browser-test" }).returning();
  created.push(account!.id);
  await db.transaction((tx) => grantCredits(tx, account!.id, 100));
  const value = await createSession(db, account!.id);
  await page.context().addCookies([{ name: "session", value, domain: "localhost", path: "/" }]);
}

test("from signing in to a finished image, then out again", async ({ page, request }) => {
  await signIn(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Convert your first image" })).toBeVisible();
  await expect(page.locator("code").last()).toContainText("YOUR_API_KEY");

  await page.getByRole("button", { name: "Create key" }).click();
  const newKey = page.getByRole("status").locator("code");
  await expect(newKey).toHaveText(/^ik_[\w-]{43}$/);
  const key = await newKey.innerText();
  await expect(page.locator("code").last()).toContainText(`Bearer ${key}`);

  const submitted = await request.post(`${API_URL}/v1/jobs`, {
    headers: { authorization: `Bearer ${key}` },
    multipart: {
      width: "400",
      format: "webp",
      file: {
        name: "photo.jpg",
        mimeType: "image/jpeg",
        buffer: readFileSync("apps/web/public/samples/space-station.jpg"),
      },
    },
  });
  expect(submitted.status()).toBe(202);

  // The page notices by itself.
  const images = page.getByRole("list", { name: "Recent images" });
  await expect(images.getByText(/^\d+% smaller$/)).toBeVisible({ timeout: 15_000 });
  await expect(images).toContainText(/557\sKB JPEG to \d+\sKB WebP, 400\s×\s\d+/);
  await expect(page.getByLabel("Credits", { exact: true })).toContainText("99");
  const download = page.waitForEvent("download");
  await images.getByRole("button", { name: /^Download/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.webp$/);

  // After a reload the key is gone for good.
  await page.reload();
  await expect(page.getByText(key.slice(0, 9))).toBeVisible();
  await expect(page.getByText(key)).toHaveCount(0);

  await page.getByRole("button", { name: "Delete My first key" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("list", { name: "Your keys" })).toBeHidden();
  const refused = await request.get(`${API_URL}/v1/account`, {
    headers: { authorization: `Bearer ${key}` },
  });
  expect(refused.status()).toBe(401);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
});

test("the playground leads to signing in with GitHub", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Get an API key" }).click();
  await expect(page).toHaveURL("/dashboard");
  await page.route("**/api/auth/github", (route) =>
    route.fulfill({ contentType: "text/html", body: "GitHub" }),
  );
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await expect(page.getByText("GitHub", { exact: true })).toBeVisible();
});

test("explains a sign-in that failed", async ({ page }) => {
  await page.goto("/dashboard?sign-in=failed");
  await expect(page.locator("main").getByRole("alert")).toContainText("try again");
});

const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const input = { format: "png", bytes: 3_650_757, width: 1500, height: 1008 };
const output = {
  format: "webp",
  bytes: 207_002,
  width: 1200,
  height: 806,
  expired: false,
  url: "/x",
};
const job = (id: number, values: object) => ({
  id: String(id),
  status: "completed",
  input,
  output,
  error: null,
  createdAt: ago(id * HOUR),
  ...values,
});
const FREE_PLAN = {
  name: "free",
  monthlyCredits: 100,
  renewsAt: "2027-01-01T00:00:00.000Z",
  isEnding: false,
  canUpgrade: true,
};
const PRO_PLAN = {
  name: "pro",
  monthlyCredits: 10_000,
  renewsAt: "2027-01-30T23:30:00.000Z",
  isEnding: false,
  canUpgrade: false,
};
const FULL = {
  name: "a-person-with-quite-a-long-github-name",
  credits: 1_000,
  plan: FREE_PLAN,
  keys: Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    name: i ? `Key ${i}` : "x".repeat(50),
    prefix: "ik_AbC123",
    createdAt: ago(HOUR),
    lastUsedAt: i ? ago(i * HOUR) : null,
  })),
  jobs: [
    job(0, { status: "queued", output: null }),
    job(1, { status: "processing", output: null }),
    job(2, {}),
    job(3, { output: { ...output, format: "png", bytes: 9_000_000 } }),
    job(4, {
      status: "failed",
      output: null,
      error: { code: "corrupt_image", message: "The image is damaged and could not be read." },
    }),
    job(200, { output: { ...output, expired: true, url: null } }),
  ],
};

for (const [name, width, height] of [
  ["small phone", 320, 568],
  ["phone", 390, 844],
  ["tablet", 768, 1024],
  ["small laptop", 1024, 768],
  ["common laptop", 1366, 657],
  ["desktop", 1920, 1080],
] as const) {
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    let account: object | null = null;
    await page.route("**/api/dashboard", (route) =>
      account
        ? route.fulfill({ json: account })
        : route.fulfill({ status: 401, json: { error: { code: "not_signed_in", message: "" } } }),
    );
    const expectToFit = async () => {
      const { extra, small } = await page.evaluate(() => ({
        extra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        small: [...document.querySelectorAll("main button, main input, main a")]
          .filter((element) => element.getBoundingClientRect().height < 44)
          .map((element) => element.outerHTML),
      }));
      expect(extra).toBe(0);
      expect(small).toEqual([]);
    };
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
    await expectToFit();
    account = { ...FULL, keys: [], jobs: [] };
    await page.reload();
    await expect(page.getByRole("button", { name: "Create key" })).toBeVisible();
    await expectToFit();
    account = FULL;
    await page.reload();
    await expect(page.getByText("Being converted")).toBeVisible();
    await expect(page.getByText("You have 5 keys, which is the most allowed.")).toBeVisible();
    await expect(page.getByText("The file was deleted after 7 days.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toBeVisible();
    await expectToFit();
    account = { ...FULL, credits: 10_000, plan: PRO_PLAN };
    await page.reload();
    await expect(page.getByRole("button", { name: "Manage plan" })).toBeVisible();
    await expectToFit();
  });
}

test("keeps showing the page when an update fails, and explains a failed action", async ({
  page,
}) => {
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({ json: { ...FULL, keys: [], jobs: [] } }),
  );
  await page.route("**/api/dashboard/keys", (route) =>
    route.fulfill({ status: 500, json: { error: { code: "internal_error", message: "secret" } } }),
  );
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Something went wrong on our side. Try again.",
  );
  await page.unroute("**/api/dashboard");
  await page.route("**/api/dashboard", (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("button", { name: "Create key" })).toBeEnabled();
  await expect(page.getByLabel("Credits", { exact: true })).toContainText("1,000");
});

test("upgrades to Pro on Stripe's page, and shows the new plan afterwards", async ({ page }) => {
  let account: object = { ...FULL, credits: 40 };
  await page.route("**/api/dashboard", (route) => route.fulfill({ json: account }));
  await page.route("https://checkout.stripe.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Stripe" }),
  );
  await page.route("**/api/billing/checkout", (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: "already_pro", message: "You already have Pro." } },
    }),
  );
  await page.goto("/dashboard");
  await expect(page.getByLabel("Credits", { exact: true })).toContainText(
    "Free plan: back to 100 on 1 January.",
  );
  await expect(page.getByText("no real money is taken")).toBeVisible();
  const upgrade = page.getByRole("button", { name: "Upgrade to Pro" });
  await upgrade.click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("You already have Pro.");

  await page.unroute("**/api/billing/checkout");
  await page.route("**/api/billing/checkout", (route) =>
    route.fulfill({ json: { url: "https://checkout.stripe.test/pay" } }),
  );
  await upgrade.click();
  await expect(page).toHaveURL("https://checkout.stripe.test/pay");

  account = { ...FULL, credits: 10_000, plan: PRO_PLAN };
  await page.goto("/dashboard");
  await expect(page.getByLabel("Credits", { exact: true })).toContainText("10,000");
  await expect(page.getByLabel("Credits", { exact: true })).toContainText(
    "back to 10,000 on 30 January.",
  );
  await expect(upgrade).toBeHidden();
});

test("manages the plan on Stripe's page, and says when a cancelled one ends", async ({ page }) => {
  await page.route("**/api/dashboard", (route) =>
    route.fulfill({ json: { ...FULL, plan: { ...PRO_PLAN, isEnding: true } } }),
  );
  await page.route("**/api/billing/portal", (route) =>
    route.fulfill({ json: { url: "https://billing.stripe.test/plan" } }),
  );
  await page.route("https://billing.stripe.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Stripe" }),
  );
  await page.goto("/dashboard");
  await expect(page.getByLabel("Credits", { exact: true })).toContainText(
    "Pro ends on 30 January.",
  );
  await page.getByRole("button", { name: "Manage plan" }).click();
  await expect(page).toHaveURL("https://billing.stripe.test/plan");
});

test("works without plans, while the API is older or payments are not set up", async ({ page }) => {
  let account: object = { ...FULL, plan: undefined };
  await page.route("**/api/dashboard", (route) => route.fulfill({ json: account }));
  await page.goto("/dashboard");
  await expect(page.getByLabel("Credits", { exact: true })).toContainText("1,000");
  account = { ...FULL, plan: { ...FREE_PLAN, canUpgrade: false } };
  await page.reload();
  await expect(page.getByLabel("Credits", { exact: true })).toContainText("Free plan");
  await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toBeHidden();
});
