import { expect, test } from "vitest";
import { DEFAULT_OPTIONS } from "./options.ts";
import { sampleKey } from "./samples.ts";

const morning = new Date("2027-01-05T01:00:00Z");
const key = (options = {}, now = morning) =>
  sampleKey("great-wave.png", { ...DEFAULT_OPTIONS, ...options }, now);

test("visitors share a key only for the same settings on the same day", () => {
  expect(key()).toBe("sample_great-wave.png_1200_webp_80_2027-01-05");
  expect(key({}, new Date("2027-01-05T23:00:00Z"))).toBe(key());
  expect(key({}, new Date("2027-01-06T00:00:00Z"))).not.toBe(key());
  expect(key({ quality: 70 })).not.toBe(key());
});

test("quality makes no difference for PNG", () => {
  expect(key({ format: "png", quality: 70 })).toBe(key({ format: "png" }));
});
