import { transformOptionsSchema } from "@image-api/shared";
import { expect, test } from "vitest";
import { checkAvifSize, resultPixels } from "./avif.ts";
import { processImage } from "./process.ts";
import { makeTestImage } from "./testing.ts";

const options = (values: object) => transformOptionsSchema.parse(values);
const large = { width: 5_000, height: 5_000 };

test.each([
  {},
  { width: 50 },
  { height: 30 },
  { width: 50, height: 50 },
  { width: 900 },
  { width: 60, height: 60, fit: "cover" },
  { width: 300, height: 40, fit: "cover" },
  { width: 60, height: 90, fit: "contain" },
  { width: 300, height: 300, fit: "contain" },
])("predicts the size of the result for %o", async (values) => {
  const result = await processImage(await makeTestImage(200, 100), options(values));
  expect(resultPixels({ width: 200, height: 100 }, options(values))).toBe(
    result.width * result.height,
  );
});

test("refuses AVIF over 6 megapixels, coming in or going out", () => {
  const check = (format: "avif" | "jpeg", values: object) => () =>
    checkAvifSize({ format, ...large }, options(values));
  expect(check("avif", { width: 100, format: "webp" })).toThrow("AVIF images can be up to 6");
  expect(check("jpeg", { format: "avif" })).toThrow("AVIF results can be up to 6");
  expect(check("jpeg", { width: 2_450, format: "avif" })).toThrow("AVIF results");
  expect(check("jpeg", { width: 2_449, format: "avif" })).not.toThrow();
  expect(check("jpeg", { format: "webp" })).not.toThrow();
  // Without a format, the result keeps the original's.
  expect(() =>
    checkAvifSize(
      { format: "avif", width: 100, height: 100 },
      options({ width: 4_000, height: 4_000, fit: "contain" }),
    ),
  ).toThrow("AVIF results");
});
