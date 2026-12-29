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
  await expect(page.getByLabel("Credits")).toContainText("99");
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
const FULL = {
  name: "a-person-with-quite-a-long-github-name",
  credits: 1_000,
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
  await expect(page.getByLabel("Credits")).toContainText("1000");
});
