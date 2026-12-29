import { expect, test } from "vitest";
import { timeAgo } from "./time.ts";

const now = Date.parse("2027-01-10T12:00:00Z");

test.each([
  ["2027-01-10T11:59:30Z", "just now"],
  ["2027-01-10T12:00:05Z", "just now"], // The two clocks may differ a little.
  ["2027-01-10T11:59:00Z", "1 minute ago"],
  ["2027-01-10T09:10:00Z", "2 hours ago"],
  ["2027-01-09T11:00:00Z", "yesterday"],
  ["2027-01-03T12:00:00Z", "7 days ago"],
])("%s was %s", (date, words) => {
  expect(timeAgo(date, now)).toBe(words);
});
