import { expect, test } from "@playwright/test";

test("leads from the playground to a command that can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("link", { name: "Guide" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Convert images from your own code",
  );
  const sample = page.getByRole("region", { name: "Convert a sample image" });
  await sample.getByRole("button", { name: "Copy" }).click();
  await expect(sample.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^curl "http.+\/v1\/jobs\?wait=true" \\\n/);
});

test("jumps to every section", async ({ page }) => {
  await page.goto("/docs");
  const links = page.getByRole("navigation", { name: "On this page" }).getByRole("link");
  await expect(links).toHaveCount(8);
  for (const link of await links.all()) {
    await link.click();
    const title = await link.innerText();
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeInViewport();
  }
});
