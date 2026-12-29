// Kept free of dependencies, so the website can import it cheaply.
export const IMAGE_FORMATS = ["jpeg", "png", "webp", "avif"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 25_000_000;
export const MAX_OUTPUT_SIDE = 4096;

// The playground runs on a small free server with a monthly download allowance.
export const PLAYGROUND_MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Opening an AVIF takes far more memory than the other formats. */
export const PLAYGROUND_MAX_AVIF_PIXELS = 6_000_000;
export const PLAYGROUND_MAX_WIDTH = 1600;
export const PLAYGROUND_MAX_HEIGHT = 2400;
