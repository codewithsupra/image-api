import { MAX_AVIF_PIXELS, type TransformOptions } from "@image-api/shared";
import { ImageError } from "./errors.ts";
import type { ImageInfo } from "./inspect.ts";

const LIMIT = MAX_AVIF_PIXELS / 1_000_000;

/**
 * Opening or saving a large AVIF takes so much memory that it could stop a small
 * server, so this is checked before a job is created.
 */
export function checkAvifSize(image: ImageInfo, options: TransformOptions) {
  if (image.format === "avif" && image.width * image.height > MAX_AVIF_PIXELS) {
    throw new ImageError(
      "image_too_large",
      `AVIF images can be up to ${LIMIT} megapixels. Try a JPEG, PNG or WebP.`,
    );
  }
  if (
    (options.format ?? image.format) === "avif" &&
    resultPixels(image, options) > MAX_AVIF_PIXELS
  ) {
    throw new ImageError(
      "image_too_large",
      `AVIF results can be up to ${LIMIT} megapixels. Choose a smaller width or height, or WebP.`,
    );
  }
}

/** How large the result will be. Images are never enlarged, but "contain" pads to the full size. */
export function resultPixels(
  image: Pick<ImageInfo, "width" | "height">,
  { width = Infinity, height = Infinity, fit }: TransformOptions,
): number {
  if (fit === "contain") return width * height;
  if (fit === "cover") return Math.min(width, image.width) * Math.min(height, image.height);
  const scale = Math.min(1, width / image.width, height / image.height);
  return Math.round(image.width * scale) * Math.round(image.height * scale);
}
