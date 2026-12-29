import { expect, test } from "vitest";
import { layoutStamp, type Size } from "./scale.ts";

const picture = { width: 900, height: 600 };
const limit = { width: 215, height: 143 };
const area = ({ width, height }: Size) => width * height;

test("a much smaller result is drawn at the same scale as the big picture", () => {
  const { stamp, outline } = layoutStamp(picture, limit, 1_000_000, 50_000);
  expect(area(stamp) / area(picture)).toBeCloseTo(0.05);
  expect(outline).toBeNull();
});

test("a result too big for the space is drawn inside the original's outline", () => {
  const { stamp, box, outline } = layoutStamp(picture, limit, 1_000_000, 400_000);
  expect(outline).toEqual(box);
  expect(area(stamp) / area(outline!)).toBeCloseTo(0.4);
});

test("a larger result fills the space, with the original's outline inside it", () => {
  const { stamp, box, outline } = layoutStamp(picture, limit, 500_000, 2_000_000);
  expect(stamp).toEqual(box);
  expect(area(stamp) / area(outline!)).toBeCloseTo(4);
});

test.each([
  ["upright", { width: 400, height: 600 }],
  ["very wide", { width: 900, height: 200 }],
])("an %s image keeps its shape and stays inside the space", (_, shape) => {
  for (const resultBytes of [30_000, 700_000, 3_000_000]) {
    const { stamp, box } = layoutStamp(shape, limit, 1_000_000, resultBytes);
    expect(stamp.width / stamp.height).toBeCloseTo(shape.width / shape.height);
    expect(box.width).toBeLessThanOrEqual(limit.width + 0.001);
    expect(box.height).toBeLessThanOrEqual(limit.height + 0.001);
  }
});
