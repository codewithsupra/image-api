import { expect, test, type Page } from "@playwright/test";

const slider = (page: Page) => page.getByRole("slider", { name: "Compare original and result" });
const sample = (page: Page) => page.getByRole("button", { name: "The Great Wave" });
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

/** Answers for the API, so a test can choose what happens without using credits. */
async function fakeApi(page: Page, jobs: { status: number; json: object }[]) {
  await page.route("**/playground/status", (route) =>
    route.fulfill({ json: { ready: true }, headers: cors }),
  );
  await page.route("**/playground/jobs**", (route) =>
    route.fulfill({ ...(jobs.length > 1 ? jobs.shift()! : jobs[0]!), headers: cors }),
  );
}

const input = { format: "png", bytes: 3_800_000, width: 1500, height: 1008 };
const job = (status: string) => ({
  status: status === "queued" ? 202 : 200,
  json: {
    id: "00000000-0000-4000-8000-00000000000a",
    status,
    input,
    output:
      status === "completed"
        ? {
            format: "webp",
            bytes: 207_000,
            width: 1200,
            height: 806,
            url: "http://localhost:3000/samples/great-wave.png",
          }
        : null,
    error: null,
  },
});
const failure = (status: number, code: string, message = "Internal detail") => ({
  status,
  json: { error: { code, message } },
});

test.describe("with the real API", () => {
  test("converts a sample, then downloads it", async ({ page }) => {
    await page.goto("/");
    await sample(page).click();
    await expect(slider(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/^\d+% smaller$/)).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.webp$/);
  });

  test("converts a chosen file with the chosen options", async ({ page }) => {
    await page.goto("/");
    await page.getByText("AVIF", { exact: true }).click();
    await page.getByLabel("Width").selectOption("400");
    await page.getByLabel("Image file").setInputFiles("apps/web/public/samples/space-station.jpg");
    await expect(slider(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/^400 × \d+$/)).toBeVisible();
    await expect(page.getByText(/KB AVIF$/)).toBeVisible();
    await expect(page.locator("code")).toContainText(
      "-F file=@space-station.jpg -F width=400 -F format=avif -F quality=50",
    );
  });
});

for (const [name, width, height] of [
  ["small phone", 320, 568],
  ["phone", 390, 844],
  ["tablet", 768, 1024],
  ["small laptop", 1024, 768],
  ["common laptop", 1366, 657],
  ["large laptop", 1440, 900],
  ["desktop", 1920, 1080],
] as const) {
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await fakeApi(page, [job("completed")]);
    await page.goto("/");
    await expectToFit(page, width >= 1024);
    await sample(page).click();
    await expect(slider(page)).toBeVisible();
    await expectToFit(page, width >= 1024);
    // The image must stay big enough to be worth comparing.
    expect((await slider(page).boundingBox())!.height).toBeGreaterThan(150);
  });
}

async function expectToFit(page: Page, isLaptop: boolean) {
  const extra = await page.evaluate(() => {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
    return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
  });
  expect(extra.x).toBe(0);
  if (isLaptop) expect(extra.y).toBe(0);
}

test("the slider works with the keyboard", async ({ page }) => {
  await fakeApi(page, [job("completed")]);
  await page.goto("/");
  await sample(page).click();
  await slider(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider(page)).toHaveValue("51");
  await page.keyboard.press("Home");
  await expect(slider(page)).toHaveValue("0");
});

test("shows each step as the API reports it", async ({ page }) => {
  await fakeApi(page, [job("queued"), job("queued"), job("processing"), job("completed")]);
  await page.goto("/");
  await sample(page).click();
  const announcement = page.locator("[aria-live=polite]");
  await expect(announcement).toHaveText("Waiting in the queue");
  await expect(announcement).toHaveText("Processing");
  await expect(announcement).toHaveText("Done. 95% smaller.");
});

test("explains the hourly limit and the daily limit", async ({ page }) => {
  const limit = "You have used your 10 images for this hour. Try again in 12 minutes.";
  await fakeApi(page, [
    failure(429, "rate_limited", limit),
    failure(402, "insufficient_credits"),
    failure(500, "internal_error"),
  ]);
  await page.goto("/");
  const alert = page.locator("main").getByRole("alert");
  await sample(page).click();
  await expect(alert).toHaveText(limit);
  await page.getByRole("button", { name: "Convert again" }).click();
  await expect(alert).toContainText("refills at midnight UTC");
  await page.getByRole("button", { name: "Convert again" }).click();
  await expect(alert).toHaveText("The image could not be converted. Try again.");
});

test("refuses other files before uploading them", async ({ page }) => {
  await fakeApi(page, [job("completed")]);
  await page.goto("/");
  await page
    .getByLabel("Image file")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Choose a JPEG, PNG, WebP or AVIF image.",
  );
});

test("waits for a sleeping server, then carries on by itself", async ({ page }) => {
  await fakeApi(page, [job("completed")]);
  let isAsleep = true;
  await page.route("**/playground/status", (route) =>
    isAsleep ? route.abort() : route.fulfill({ json: { ready: true }, headers: cors }),
  );
  await page.goto("/");
  await sample(page).click();
  await expect(page.getByText("Waking up the server.")).toBeVisible();
  await expect(slider(page)).toBeHidden();
  isAsleep = false;
  await expect(slider(page)).toBeVisible();
  await expect(page.getByText("Waking up the server.")).toBeHidden();
});
