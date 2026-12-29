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
export function hashUpload({ file, options }: Upload): string {
  return createHash("sha256")
    .update(JSON.stringify(options))
    .update("\n")
    .update(file)
    .digest("hex");
}
