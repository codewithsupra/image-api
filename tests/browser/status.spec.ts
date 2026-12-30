import { expect, test } from "@playwright/test";

const BUSY = {
  queue: { waiting: 1_284, converting: 1 },
  lastDay: {
    converted: 12_345,
    failed: 5,
    failedByUs: 2,
    times: {
      waiting: { typical: 40, slow: 185_000 },
      converting: { typical: 900, slow: 4_200 },
      total: { typical: 1_100, slow: 187_000 },
    },
  },
};
const QUIET = {
  queue: { waiting: 0, converting: 0 },
  lastDay: { converted: 0, failed: 0, failedByUs: 0, times: null },
};

test("is linked from the playground and shows the server's real numbers", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Status" }).click();
  await expect(page).toHaveURL("/status");
  await expect(page.getByRole("region", { name: "Waiting now" })).toContainText(/\d/);
  await expect(page.getByRole("region", { name: "Converted in 24 hours" })).toContainText(/\d/);
});

test("updates by itself, and keeps the last numbers when an update fails", async ({ page }) => {
  await page.clock.install();
  let answer: object | null = QUIET;
  await page.route("**/metrics", (route) =>
    answer ? route.fulfill({ json: answer }) : route.abort(),
  );
  await page.goto("/status");
  await expect(page.getByText("No image was converted in the last 24 hours.")).toBeVisible();
  await expect(page.getByText("None failed.")).toBeVisible();

  answer = BUSY;
  await page.clock.runFor(5_500);
  await expect(page.getByText("1,284")).toBeVisible();
  await expect(page.getByText("2 images failed because of us. 3 had a problem")).toBeVisible();
  await expect(page.getByRole("row", { name: /^In total/ })).toContainText("3 min 7 s");

  answer = null;
  await page.clock.runFor(5_500);
  await expect(page.getByText("1,284")).toBeVisible();

  answer = QUIET;
  const updated = page.waitForResponse("**/metrics");
  await page.clock.fastForward(5 * 60_000);
  await updated;
  await page.clock.runFor(5_500);
  await expect(page.getByText("Updates have stopped")).toBeVisible();
  answer = BUSY;
  await page.getByRole("button", { name: "Update again" }).click();
  await expect(page.getByText("1,284")).toBeVisible();
  await expect(page.getByText("Updates every 5 seconds.")).toBeVisible();
});

test("explains when the numbers don't load, and tries again", async ({ page }) => {
  await page.route("**/metrics", (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto("/status");
  await expect(page.getByText("The numbers didn’t load")).toBeVisible();
  await page.unroute("**/metrics");
  await page.route("**/metrics", (route) => route.fulfill({ json: BUSY }));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("1,284")).toBeVisible();
});

for (const [name, width, height] of [
  ["small phone", 320, 568],
  ["phone", 390, 844],
  ["tablet", 768, 1024],
  ["common laptop", 1366, 657],
  ["desktop", 1920, 1080],
] as const) {
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/metrics", (route) => route.fulfill({ json: BUSY }));
    for (const path of ["/", "/status", "/docs"]) {
      await page.goto(path);
      if (path === "/status") await expect(page.getByText("1,284")).toBeVisible();
      const extra = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(extra, path).toBe(0);
    }
  });
}
