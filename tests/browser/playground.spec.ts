import { expect, test, type Locator, type Page } from "@playwright/test";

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

const stamp = (page: Page) => page.getByAltText("The result, drawn to scale");

const input = { format: "png", bytes: 3_650_757, width: 1500, height: 1008 };
const job = (status: string, bytes = 207_002, format = "webp") => ({
  status: status === "queued" ? 202 : 200,
  json: {
    id: "00000000-0000-4000-8000-00000000000a",
    status,
    input,
    output:
      status === "completed"
        ? {
            format,
            bytes,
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
    await expect(page.getByText(/Result, 400 × \d+ AVIF/)).toBeVisible();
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
  ["short laptop", 1280, 657],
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
  await expect(announcement).toHaveText("Done. 94% smaller.");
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
  await expect(page.getByText("Waking up the server")).toBeVisible();
  await expect(slider(page)).toBeHidden();
  isAsleep = false;
  await expect(slider(page)).toBeVisible();
  await expect(page.getByText("Waking up the server")).toBeHidden();
});

const areaOf = async (locator: Locator) => {
  const { width, height } = (await locator.boundingBox())!;
  return width * height;
};

test("shrinks the finished picture to a stamp that matches its file size", async ({ page }) => {
  await fakeApi(page, [job("completed")]);
  await page.setViewportSize({ width: 1366, height: 657 });
  await page.goto("/");
  await sample(page).click();
  const picture = page.getByTestId("picture");
  await expect(stamp(page)).toBeVisible();
  expect((await areaOf(stamp(page))) / (await areaOf(picture))).toBeGreaterThan(0.9);
  await expect(slider(page)).toBeHidden();

  await expect(slider(page)).toBeVisible();
  const share = (await areaOf(stamp(page))) / (await areaOf(picture));
  expect(share).toBeCloseTo(207_002 / 3_650_757, 2);
});

test("skips the shrinking when the visitor prefers less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakeApi(page, [job("completed")]);
  await page.goto("/");
  await sample(page).click();
  await expect(slider(page)).toBeVisible();
  expect(await areaOf(stamp(page))).toBeLessThan((await areaOf(page.getByTestId("picture"))) * 0.1);
});

test("prints one more ink at each step", async ({ page }) => {
  await fakeApi(page, [job("queued"), job("queued"), job("queued"), job("processing")]);
  await page.goto("/");
  await sample(page).click();
  const ink = (name: string) => page.locator(`[data-ink=${name}]`);
  await expect(ink("magenta")).toHaveCSS("opacity", "1");
  await expect(ink("yellow")).toHaveCSS("opacity", "0");
  await expect(ink("yellow")).toHaveCSS("opacity", "1");
  const colours = await ink("cyan").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    return new Set(data).size;
  });
  expect(colours).toBeGreaterThan(50); // The picture, not an empty canvas.
});

test("says so when the result is larger", async ({ page }) => {
  await fakeApi(page, [job("completed", 9_000_000, "png")]);
  await page.goto("/");
  await sample(page).click();
  await expect(page.getByText("2.5 times the size", { exact: true })).toBeVisible();
  await expect(page.getByText("Photos grow as PNG. Try WebP or AVIF.")).toBeVisible();
});

test("keeps the last result when the hourly limit is reached", async ({ page }) => {
  const limit = "You have used your 10 images for this hour. Try again in 12 minutes.";
  await fakeApi(page, [job("completed"), failure(429, "rate_limited", limit)]);
  await page.goto("/");
  await sample(page).click();
  await expect(slider(page)).toBeVisible();
  await page.getByText("JPEG", { exact: true }).click();
  await page.getByRole("button", { name: "Convert", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(limit);
  await expect(slider(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
});

test("goes back to the samples", async ({ page }) => {
  await fakeApi(page, [job("processing")]);
  await page.goto("/");
  await sample(page).click();
  await page.getByRole("button", { name: "Choose another image" }).click();
  await expect(sample(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose an image" })).toBeVisible();
});

test("reuses today's result for a sample, and can still convert it live", async ({ page }) => {
  const keys: (string | undefined)[] = [];
  await fakeApi(page, [job("completed"), job("queued"), job("completed")]);
  page.on("request", (request) => {
    if (request.method() === "POST") keys.push(request.headers()["idempotency-key"]);
  });
  await page.goto("/");
  await sample(page).click();
  await expect(page.getByText("94% smaller, saved earlier")).toBeVisible();
  await page.getByRole("button", { name: "Convert it live" }).click();
  await expect(page.getByText(/94% smaller, in \d+\.\d s/)).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toMatch(/^sample_great-wave\.png_1200_webp_80_\d{4}-\d\d-\d\d$/);
  expect(keys[1]).not.toMatch(/^sample/);
});

for (const [problem, answer] of [
  ["someone used its key for another image", failure(409, "idempotency_key_reused")],
  [
    "the earlier attempt failed",
    { status: 200, json: { ...job("queued").json, status: "failed" } },
  ],
] as const) {
  test(`converts a sample itself when ${problem}`, async ({ page }) => {
    await fakeApi(page, [answer, job("queued"), job("completed")]);
    await page.goto("/");
    await sample(page).click();
    await expect(page.getByText(/94% smaller, in \d+\.\d s/)).toBeVisible();
  });
}
