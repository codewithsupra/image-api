import { expect, test } from "vitest";
import { printInks } from "./print-inks.ts";

const print = (...rgb: number[]) =>
  printInks(new Uint8ClampedArray([...rgb, 255])).map((pixels) => [...pixels]);

test("white paper stays white under every ink", () => {
  expect(print(255, 255, 255)).toEqual(Array(3).fill([255, 255, 255, 255]));
});

test("each ink adds its own colour on top of the last", () => {
  const [cyan, withMagenta, withYellow] = print(0, 0, 255);
  expect(cyan).toEqual([0, 159, 227, 255]);
  expect(withMagenta).toEqual([0, 0, 112, 255]);
  expect(withYellow).toEqual(withMagenta); // Blue needs no yellow.
});

test("black does not divide by zero", () => {
  for (const pixel of print(0, 0, 0)) expect(pixel[3]).toBe(255);
});
