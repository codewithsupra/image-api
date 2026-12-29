// Kept free of dependencies, so the website can import it cheaply.
export const IMAGE_FORMATS = ["jpeg", "png", "webp", "avif"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 25_000_000;
export const MAX_OUTPUT_SIDE = 4096;
