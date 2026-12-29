import { findApiKeyAccount, type Database } from "@image-api/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "../errors.ts";

/** Lets only requests with a working API key through, and notes whose they are. */
export function requireApiKey(db: Database) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    const accountId = key ? await findApiKeyAccount(db, key) : null;
    if (!accountId) {
      reply.header("WWW-Authenticate", "Bearer");
      throw key
        ? new ApiError(401, "invalid_api_key", "This API key does not exist or was cancelled.")
        : new ApiError(401, "missing_api_key", "Send your API key as: Authorization: Bearer <key>");
    }
    request.accountId = accountId;
  };
}
