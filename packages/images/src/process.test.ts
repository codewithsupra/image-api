import { IMAGE_FORMATS, transformOptionsSchema } from "@image-api/shared";
import { expect, test } from "vitest";
import { inspectImage, processImage } from "./index.ts";
import { sharp } from "./sharp.ts";
import { makeTestImage } from "./testing.ts";

const options = (values: Record<string, unknown> = {}) => transformOptionsSchema.parse(values);

for (const from of IMAGE_FORMATS) {
  for (const to of IMAGE_FORMATS) {
    test(`converts ${from} to ${to}`, async () => {
      const result = await processImage(await makeTestImage(60, 40, from), options({ format: to }));
      expect(result).toMatchObject({ format: to, width: 60, height: 40 });
      expect(await inspectImage(result.data)).toEqual({ format: to, width: 60, height: 40 });
    });
  }
}

test("keeps the original format when none is given", async () => {
  const result = await processImage(await makeTestImage(60, 40, "webp"), options());
  expect(result.format).toBe("webp");
});

test.each([
  ["width only keeps proportions", { width: 100 }, 100, 50],
  ["inside fits within the box", { width: 100, height: 100 }, 100, 50],
  ["cover fills the box", { width: 100, height: 100, fit: "cover" }, 100, 100],
  ["contain pads the box", { width: 100, height: 100, fit: "contain" }, 100, 100],
  ["small images are not enlarged", { width: 1000 }, 200, 100],
])("%s", async (_name, values, width, height) => {
  const result = await processImage(await makeTestImage(200, 100), options(values));
  expect(result).toMatchObject({ width, height });
});

test("lower quality makes smaller files", async () => {
  const input = await makeTestImage(400, 400, "png");
  for (const format of ["jpeg", "webp", "avif"]) {
    const low = await processImage(input, options({ format, quality: 20 }));
    const high = await processImage(input, options({ format, quality: 95 }));
    expect(low.data.length, format).toBeLessThan(high.data.length);
  }
});

test("giving PNG a quality makes it smaller than lossless", async () => {
  const input = await makeTestImage(400, 400, "png");
  const lossless = await processImage(input, options({ format: "png" }));
  const reduced = await processImage(input, options({ format: "png", quality: 80 }));
  expect(reduced.data.length).toBeLessThan(lossless.data.length / 2);
});

test("turns photos upright and removes metadata, including location", async () => {
  const photo = await sharp(await makeTestImage(200, 100))
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } })
    .withMetadata({ orientation: 6 })
    .toBuffer();
  expect((await sharp(photo).metadata()).exif).toBeDefined();
  expect(await inspectImage(photo)).toMatchObject({ width: 100, height: 200 });

  const result = await processImage(photo, options());
  const metadata = await sharp(result.data).metadata();
  expect(result).toMatchObject({ width: 100, height: 200 });
  expect(metadata.exif).toBeUndefined();
  expect(metadata.orientation).toBeUndefined();
});

test("transparent areas become white in JPEG", async () => {
  const clear = await sharp({
    create: { width: 10, height: 10, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
  const result = await processImage(clear, options({ format: "jpeg" }));
  expect((await sharp(result.data).raw().toBuffer())[0]).toBeGreaterThan(250);
});

test.each([
  ["text", Buffer.from("not an image")],
  ["an empty file", Buffer.alloc(0)],
  ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')],
  ["GIF", Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64")],
])("rejects %s", async (_name, input) => {
  await expect(inspectImage(input)).rejects.toMatchObject({ code: "unsupported_type" });
});

test("rejects images over the pixel limit", async () => {
  const huge = await sharp({
    create: { width: 5001, height: 5000, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await expect(inspectImage(huge)).rejects.toMatchObject({ code: "image_too_large" });
});

test("reports a cut-off file as damaged", async () => {
  const image = await makeTestImage(400, 400);
  const cutOff = image.subarray(0, image.length / 2);
  await expect(processImage(cutOff, options())).rejects.toMatchObject({ code: "corrupt_image" });
});
