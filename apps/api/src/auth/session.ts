import { findSessionAccount, type Database } from "@image-api/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "../errors.ts";

/**
 * Cookies that scripts can't read and other websites can't make use of. On https
 * the __Host- prefix also stops other subdomains from planting their own.
 */
export function createCookies(webOrigin: string) {
  const secure = webOrigin.startsWith("https:");
  const options = { path: "/", httpOnly: true, sameSite: "lax", secure } as const;
  const fullName = (name: string) => (secure ? `__Host-${name}` : name);
  return {
    get: (request: FastifyRequest, name: string) => request.cookies[fullName(name)],
    set: (reply: FastifyReply, name: string, value: string, maxAge: number) =>
      reply.setCookie(fullName(name), value, { ...options, maxAge }),
    clear: (reply: FastifyReply, name: string) => reply.clearCookie(fullName(name), options),
  };
}

export type Cookies = ReturnType<typeof createCookies>;

export const SESSION_COOKIE = "session";

/** Lets only signed-in people through, and notes whose request it is. */
export function requireSession(db: Database, cookies: Cookies) {
  return async (request: FastifyRequest) => {
    const token = cookies.get(request, SESSION_COOKIE);
    const accountId = token ? await findSessionAccount(db, token) : null;
    if (!accountId) throw new ApiError(401, "not_signed_in", "Sign in to continue.");
    request.accountId = accountId;
  };
}

/** Browsers name the page behind each change. Refusing others stops forged requests. */
export function requireOwnWebsite(webOrigin: string) {
  return async (request: FastifyRequest) => {
    if (request.method === "GET" || request.method === "HEAD") return;
    if (request.headers.origin !== webOrigin) {
      throw new ApiError(403, "wrong_origin", "This request must come from the website.");
    }
  };
}

/** Personal answers must never be kept by a cache between us and the browser. */
export async function forbidCaching(_request: FastifyRequest, reply: FastifyReply) {
  reply.header("Cache-Control", "no-store");
}
