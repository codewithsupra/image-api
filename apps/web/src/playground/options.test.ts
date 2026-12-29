import { expect, test } from "vitest";
import { DEFAULT_OPTIONS, describeChange, formatBytes, toCurl } from "./options.ts";

const url = "https://api.test";

test("the curl command matches the chosen options", () => {
  expect(toCurl(url, "photo.jpg", DEFAULT_OPTIONS)).toBe(
    "curl -F file=@photo.jpg -F width=1200 -F format=webp -F quality=80 https://api.test/playground/jobs",
  );
  expect(toCurl(url, "photo.jpg", { format: "png", width: 800, quality: 80 })).toBe(
    "curl -F file=@photo.jpg -F width=800 -F format=png https://api.test/playground/jobs",
  );
});

test("the curl command is safe to paste whatever the file is called", () => {
  expect(toCurl(url, "it's $(rm x).jpg", DEFAULT_OPTIONS)).toContain(
    `-F file=@'it'\\''s $(rm x).jpg' `,
  );
});

test.each([
  [950, "950 B"],
  [180_400, "180 KB"],
  [999_700, "1.0 MB"],
  [2_440_000, "2.4 MB"],
])("formats %i bytes as %s", (bytes, text) => expect(formatBytes(bytes)).toBe(text));

test("describes the change honestly, including when the file grew", () => {
  expect(describeChange(1000, 70)).toBe("93% smaller");
  expect(describeChange(1000, 1200)).toBe("20% larger");
  expect(describeChange(1000, 3_880)).toBe("3.9 times the size");
  expect(describeChange(1000, 1001)).toBe("About the same size");
});
