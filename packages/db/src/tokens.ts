import { createHash, randomBytes } from "node:crypto";

/** 256 random bits: far too many to guess. */
export const createToken = (prefix = "") => prefix + randomBytes(32).toString("base64url");

/**
 * Tokens are stored as hashes. Unlike passwords they are random, so nobody can
 * try likely values and a fast hash is enough.
 */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
