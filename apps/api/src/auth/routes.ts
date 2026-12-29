import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createSession,
  deleteSession,
  SESSION_DAYS,
  signInWithGitHub,
  type Database,
} from "@image-api/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { GitHub } from "./github.ts";
import { forbidCaching, requireOwnWebsite, SESSION_COOKIE, type Cookies } from "./session.ts";

const SIGN_IN_COOKIE = "sign-in";
const SIGN_IN_SECONDS = 10 * 60;

const callbackSchema = z.object({ code: z.string().min(1), state: z.string().min(1) });

export interface AuthDependencies {
  db: Database;
  /** Missing until the GitHub settings are filled in. */
  github?: GitHub;
  webOrigin: string;
}

export async function registerAuth(
  app: FastifyInstance,
  { db, github, webOrigin, cookies }: AuthDependencies & { cookies: Cookies },
) {
  app.addHook("onRequest", forbidCaching);
  app.addHook("onRequest", requireOwnWebsite(webOrigin));

  // The state proves that the answer belongs to a sign-in this browser started. The
  // verifier (PKCE) makes a stolen code useless to anyone else.
  app.get("/github", async (_request, reply) => {
    if (!github) throw new ApiError(503, "sign_in_unavailable", "Sign-in is not set up yet.");
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    cookies.set(reply, SIGN_IN_COOKIE, `${state}.${verifier}`, SIGN_IN_SECONDS);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    return reply.redirect(github.signInUrl(state, challenge));
  });

  // Not logged as usual, because the address contains the code.
  app.get("/github/callback", { logLevel: "warn" }, async (request, reply) => {
    const [state, verifier] = cookies.get(request, SIGN_IN_COOKIE)?.split(".") ?? [];
    cookies.clear(reply, SIGN_IN_COOKIE);

    const query = callbackSchema.safeParse(request.query);
    // This also covers people who press Cancel on GitHub.
    if (!github || !query.success || !state || !verifier || !isSame(query.data.state, state)) {
      return reply.redirect(`${webOrigin}/?sign-in=failed`);
    }
    try {
      const user = await github.fetchUser(query.data.code, verifier);
      const token = await createSession(db, await signInWithGitHub(db, user));
      cookies.set(reply, SESSION_COOKIE, token, SESSION_DAYS * 24 * 60 * 60);
    } catch (error) {
      request.log.error({ err: error }, "sign-in failed");
      return reply.redirect(`${webOrigin}/?sign-in=failed`);
    }
    return reply.redirect(`${webOrigin}/dashboard`);
  });

  app.post("/sign-out", async (request, reply) => {
    const token = cookies.get(request, SESSION_COOKIE);
    if (token) await deleteSession(db, token);
    cookies.clear(reply, SESSION_COOKIE);
    return reply.code(204).send();
  });
}

function isSame(a: string, b: string): boolean {
  const [first, second] = [Buffer.from(a), Buffer.from(b)];
  return first.length === second.length && timingSafeEqual(first, second);
}
