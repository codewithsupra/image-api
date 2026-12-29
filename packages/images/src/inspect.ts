import { MAX_INPUT_PIXELS, type ImageFormat } from "@image-api/shared";
import type { Metadata } from "sharp";
import { ImageError } from "./errors.ts";
import { sharp } from "./sharp.ts";

export interface ImageInfo {
  format: ImageFormat;
  width: number;
  height: number;
}

/** Reads the file's header to find its real type and size, without decoding it. */
export async function inspectImage(input: Buffer): Promise<ImageInfo> {
  let metadata: Metadata;
  try {
    // The pixel limit is checked below, so it can have its own error.
    metadata = await sharp(input, { limitInputPixels: false }).metadata();
  } catch (cause) {
    throw unsupported(cause);
  }

  const format = toImageFormat(metadata);
  if (!format) throw unsupported();

  if (metadata.width * metadata.height > MAX_INPUT_PIXELS) {
    throw new ImageError(
      "image_too_large",
      `The image is ${metadata.width}x${metadata.height}. The limit is ${MAX_INPUT_PIXELS / 1_000_000} megapixels.`,
    );
  }

  // Report the size as people see it, after any camera rotation is applied.
  return { format, width: metadata.autoOrient.width, height: metadata.autoOrient.height };
}

function toImageFormat({ format, compression }: Metadata): ImageFormat | null {
  if (format === "jpeg" || format === "png" || format === "webp") return format;
  if (format === "heif" && compression === "av1") return "avif";
  return null;
}

function unsupported(cause?: unknown) {
  return new ImageError("unsupported_type", "The file is not a JPEG, PNG, WebP or AVIF image.", {
    cause,
  });
}
