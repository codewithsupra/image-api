import { z } from "zod";

import { IMAGE_FORMATS, MAX_OUTPUT_SIDE } from "./limits.ts";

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
