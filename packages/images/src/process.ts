import { MAX_INPUT_PIXELS, type ImageFormat, type TransformOptions } from "@image-api/shared";
import type { Sharp } from "sharp";
import { ImageError } from "./errors.ts";
import { inspectImage, type ImageInfo } from "./inspect.ts";
import { sharp } from "./sharp.ts";

const TIMEOUT_SECONDS = 60;

export interface ProcessedImage extends ImageInfo {
  data: Buffer;
}

export async function processImage(
  input: Buffer,
  options: TransformOptions,
): Promise<ProcessedImage> {
  const { format: inputFormat } = await inspectImage(input);
  const format = options.format ?? inputFormat;
  const isJpeg = format === "jpeg";

  // Metadata, including location, is dropped by default. autoOrient applies the
  // camera rotation first, so photos stay upright without it.
  let image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).autoOrient();

  if (options.width || options.height) {
    image = image.resize({
      width: options.width,
      height: options.height,
      fit: options.fit,
      withoutEnlargement: true,
      background: { r: 255, g: 255, b: 255, alpha: isJpeg ? 1 : 0 },
    });
  }
  // JPEG has no transparency; without this, clear areas turn black.
  if (isJpeg) image = image.flatten({ background: "white" });

  try {
    const { data, info } = await encode(image, format, options.quality)
      .timeout({ seconds: TIMEOUT_SECONDS })
      .toBuffer({ resolveWithObject: true });
    return { data, format, width: info.width, height: info.height };
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes("timeout")) {
      throw new ImageError("timed_out", "The image took too long to process.", { cause });
    }
    throw new ImageError("corrupt_image", "The image is damaged and could not be read.", { cause });
  }
}

function encode(image: Sharp, format: ImageFormat, quality?: number): Sharp {
  switch (format) {
    case "jpeg":
      return image.jpeg({ quality: quality ?? 80, mozjpeg: true });
    case "webp":
      // The default effort of 4 takes up to 1.8 times longer, to save 1 to 6% of the file.
      return image.webp({ quality: quality ?? 80, effort: 2 });
    case "avif":
      // The default effort of 4 takes about 20 times longer for the same file size.
      return image.avif({ quality: quality ?? 50, effort: 2 });
    case "png":
      // PNG is lossless unless a quality is given, which limits it to 256 colours.
      // The exact value matters little: most give the same result.
      return image.png(quality ? { quality, effort: 7 } : { compressionLevel: 9 });
  }
}
