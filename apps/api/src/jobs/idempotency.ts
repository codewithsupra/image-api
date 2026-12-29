import { createHash } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { ApiError } from "../errors.ts";
import type { Upload } from "./upload.ts";

/** Reads the optional Idempotency-Key header. */
export function readIdempotencyKey(request: FastifyRequest): string | null {
  const key = request.headers["idempotency-key"];
  if (key === undefined) return null;
  if (typeof key !== "string" || !/^[\x21-\x7e]{1,255}$/.test(key)) {
    throw new ApiError(
      400,
      "invalid_idempotency_key",
      "Idempotency-Key must be 1 to 255 characters, without spaces.",
    );
  }
  return key;
}

/** Identifies a request's content, to spot a key reused for something else. */
export function hashUpload({ source, options }: Upload): string {
  const hash = createHash("sha256").update(JSON.stringify(options)).update("\n");
  // A remote image is identified by its address, so a resend needs no download.
  return (
    "url" in source ? hash.update("url\n").update(source.url) : hash.update(source.file)
  ).digest("hex");
}
