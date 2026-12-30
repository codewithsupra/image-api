import { expect, it } from "vitest";
import { formatDuration } from "./duration.ts";

it.each([
  [0, "0 ms"],
  [84.6, "85 ms"],
  [994, "994 ms"],
  [995, "1.0 s"],
  [1_234, "1.2 s"],
  [9_949, "9.9 s"],
  [9_950, "10 s"],
  [59_600, "1 min"],
  [185_000, "3 min 5 s"],
])("writes %i ms as %s", (ms, text) =>
  expect(formatDuration(ms).replaceAll("\u00a0", " ")).toBe(text),
);
