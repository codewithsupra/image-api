import type { ImageFormat } from "@image-api/shared";
import { sharp } from "./sharp.ts";

/** Makes a noisy image, so compression behaves as it would with a real photo. */
export function makeTestImage(width: number, height: number, format: ImageFormat = "jpeg") {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: "teal",
      noise: { type: "gaussian", mean: 128, sigma: 30 },
    },
  })
    .toFormat(format, format === "avif" ? { effort: 0 } : {}) // AVIF is slow otherwise.
    .toBuffer();
}
