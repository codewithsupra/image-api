import { z } from "zod";

export const IMAGE_FORMATS = ["jpeg", "png", "webp", "avif"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 25_000_000;
export const MAX_OUTPUT_SIDE = 4096;

const side = z.coerce.number().int().min(1).max(MAX_OUTPUT_SIDE).optional();

/** Options arrive as form fields, so numbers are parsed from strings. */
export const transformOptionsSchema = z
  .strictObject({
    width: side,
    height: side,
    fit: z.enum(["cover", "contain", "inside"]).default("inside"),
    format: z.enum(IMAGE_FORMATS).optional(),
    quality: z.coerce.number().int().min(1).max(100).optional(),
  })
  .refine((o) => o.fit === "inside" || (o.width && o.height), {
    path: ["fit"],
    message: "cover and contain need both width and height",
  });

export type TransformOptions = z.output<typeof transformOptionsSchema>;
