export type ImageErrorCode = "unsupported_type" | "image_too_large" | "corrupt_image" | "timed_out";

/** A problem with the image itself. Its message is safe to show to users. */
export class ImageError extends Error {
  readonly code: ImageErrorCode;

  constructor(code: ImageErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ImageError";
    this.code = code;
  }
}
