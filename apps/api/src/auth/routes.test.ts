import { createHash, randomInt } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { accounts, sessions, FREE_CREDITS, signInWithGitHub } from "@image-api/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connectServices } from "../../../../tests/services.ts";
import { createGitHub } from "./github.ts";

const WEB = "http://web.test";
const services = await connectServices();

/** Stands in for GitHub: hands out codes, and checks them as GitHub does. */
const codes = new Map<string, { challenge: string; user: { id: number; login: string } }>();
const gitHubServer = createServer(async (request, response) => {
  const answer = (body: unknown, status = 200) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (request.url === "/user") {
    const code = request.headers.authorization?.replace("Bearer token-", "") ?? "";
    const { user } = codes.get(code) ?? {};
    return user ? answer({ ...user, email: "private@example.com" }) : answer({}, 401);
  }
  let body = "";
  for await (const chunk of request) body += chunk;
  const form = new URLSearchParams(body);
  const found = codes.get(form.get("code") ?? "");
  const challenge = createHash("sha256")
    .update(form.get("code_verifier") ?? "")
    .digest("base64url");
  const isValid = form.get("client_secret") === "secret" && found?.challenge === challenge;
  // The real GitHub also answers 200 when it refuses.
  answer(isValid ? { access_token: `token-${form.get("code")}` } : { error: "bad_code" });
});

let app: Awaited<ReturnType<typeof services.buildApp>>;
let github: ReturnType<typeof createGitHub>;
beforeAll(async () => {
  await new Promise<void>((resolve) => gitHubServer.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(gitHubServer.address() as AddressInfo).port}`;
  github = createGitHub({
    clientId: "client",
    clientSecret: "secret",
    redirectUri: `${WEB}/api/auth/github/callback`,
    siteUrl: url,
    apiUrl: url,
  });
  app = await services.buildApp({ as: null, github, webOrigin: WEB });
});
afterAll(async () => {
  gitHubServer.close();
  await services.close();
});

const newUser = () => ({ id: randomInt(1, 2 ** 40), login: `user-${randomInt(1e9)}` });

/** Starts a sign-in and agrees to it on "GitHub". */
async function start(user = newUser()) {
  const response = await app.inject("/auth/github");
  const { searchParams } = new URL(response.headers.location!);
  const code = `code-${randomInt(1e12)}`;
  codes.set(code, { challenge: searchParams.get("code_challenge")!, user });
  return {
    code,
    state: searchParams.get("state")!,
    params: searchParams,
    cookies: { "sign-in": response.cookies[0]!.value },
    cookie: response.cookies[0]!,
  };
}
const finish = (code: string, state: string, cookies: Record<string, string>) =>
  app.inject({ url: "/auth/github/callback", query: { code, state }, cookies });

async function signIn(user = newUser()) {
  const { code, state, cookies } = await start(user);
  const response = await finish(code, state, cookies);
  return { response, session: response.cookies.find(({ name }) => name === "session") };
}
const dashboard = (session?: string) =>
  app.inject({ url: "/dashboard", cookies: session ? { session } : {} });

test("a first sign-in creates an account with starting credits", async () => {
  const user = newUser();
  const { response, session } = await signIn(user);
  expect(response.headers.location).toBe(`${WEB}/dashboard`);
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  expect((await dashboard(session!.value)).json()).toEqual({
    name: user.login,
    credits: FREE_CREDITS,
    plan: expect.objectContaining({ name: "free", monthlyCredits: FREE_CREDITS }),
    keys: [],
    jobs: [],
  });
});

test("signing in again keeps the account, even after a change of username", async () => {
  const user = newUser();
  await signIn(user);
  const { session } = await signIn({ ...user, login: "new-name" });
  expect((await dashboard(session!.value)).json()).toMatchObject({
    name: "new-name",
    credits: FREE_CREDITS,
  });
  expect(await services.db.$count(accounts, eq(accounts.githubId, user.id))).toBe(1);
});

test("10 first sign-ins at once give one account its credits once", async () => {
  const user = newUser();
  const ids = await Promise.all(
    Array.from({ length: 10 }, () => signInWithGitHub(services.db, user)),
  );
  expect(new Set(ids).size).toBe(1);
  expect(await services.getBalance(ids[0])).toBe(FREE_CREDITS);
});

test("asks GitHub for no permissions", async () => {
  const { params } = await start();
  expect(params.get("scope")).toBeNull();
  expect(params.get("code_challenge_method")).toBe("S256");
  expect(params.get("redirect_uri")).toBe(`${WEB}/api/auth/github/callback`);
});

test("refuses answers that don't belong to this browser's sign-in", async () => {
  const mine = await start();
  const theirs = await start();
  const attempts = [
    finish(mine.code, "wrong-state", mine.cookies),
    finish(mine.code, mine.state, {}), // No sign-in was started here.
    finish(mine.code, theirs.state, theirs.cookies), // A stolen code: PKCE stops it.
    app.inject({ url: "/auth/github/callback?error=access_denied", cookies: mine.cookies }),
  ];
  for (const response of await Promise.all(attempts)) {
    expect(response.headers.location).toBe(`${WEB}/dashboard?sign-in=failed`);
    expect(response.cookies.some(({ name }) => name === "session")).toBe(false);
  }
});

test("signing out ends the session on the server too", async () => {
  const { session } = await signIn();
  const response = await app.inject({
    method: "POST",
    url: "/auth/sign-out",
    headers: { origin: WEB },
    cookies: { session: session!.value },
  });
  expect(response.statusCode).toBe(204);
  expect(response.cookies[0]).toMatchObject({ name: "session", value: "" });
  expect((await dashboard(session!.value)).statusCode).toBe(401);
});

test("sessions expire, and their tokens are not stored", async () => {
  const { session } = await signIn();
  const tokenHash = createHash("sha256").update(session!.value).digest("hex");
  const row = eq(sessions.tokenHash, tokenHash);
  expect(await services.db.$count(sessions, row)).toBe(1);
  expect(await services.db.$count(sessions, eq(sessions.tokenHash, session!.value))).toBe(0);

  await services.db
    .update(sessions)
    .set({ expiresAt: new Date(Date.now() - 1_000) })
    .where(row);
  expect((await dashboard(session!.value)).statusCode).toBe(401);
  await signIn(); // The next sign-in clears expired sessions.
  expect(await services.db.$count(sessions, row)).toBe(0);
});

test("on https, cookies are locked to the exact website", async () => {
  const live = await services.buildApp({ as: null, github, webOrigin: "https://web.test" });
  const [cookie] = (await live.inject("/auth/github")).cookies;
  expect(cookie).toMatchObject({ name: "__Host-sign-in", secure: true, httpOnly: true, path: "/" });
  expect(cookie!.domain).toBeUndefined();
});

test("says so when sign-in is not set up", async () => {
  const response = await (await services.buildApp({ as: null })).inject("/auth/github");
  expect(response.headers.location).toBe(`${WEB}/dashboard?sign-in=unavailable`);
});
