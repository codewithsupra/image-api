import { z } from "zod";

const TIMEOUT_MS = 10_000;

const tokenSchema = z.object({ access_token: z.string() });
const userSchema = z.object({ id: z.number().int(), login: z.string() });

export type GitHubUser = z.output<typeof userSchema>;

export interface GitHub {
  /** The page on GitHub where the person agrees to sign in. */
  signInUrl(state: string, codeChallenge: string): string;
  /** Exchanges the code GitHub sent back for the person's ID and username. */
  fetchUser(code: string, codeVerifier: string): Promise<GitHubUser>;
}

interface GitHubOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Tests point these at a stand-in for GitHub. */
  siteUrl?: string;
  apiUrl?: string;
}

export function createGitHub({
  clientId,
  clientSecret,
  redirectUri,
  siteUrl = "https://github.com",
  apiUrl = "https://api.github.com",
}: GitHubOptions): GitHub {
  return {
    // Asks for no scope, so GitHub shares only public profile information.
    signInUrl: (state, codeChallenge) =>
      `${siteUrl}/login/oauth/authorize?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      })}`,

    async fetchUser(code, codeVerifier) {
      // GitHub answers 200 even when it refuses a code, so the check is on the content.
      const { access_token } = await fetchJson(tokenSchema, `${siteUrl}/login/oauth/access_token`, {
        method: "POST",
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          code,
          code_verifier: codeVerifier,
        }),
      });
      // Used once and then forgotten: nothing else is needed from GitHub.
      return fetchJson(userSchema, `${apiUrl}/user`, {
        headers: { authorization: `Bearer ${access_token}` },
      });
    },
  };
}

async function fetchJson<Schema extends z.ZodType>(
  schema: Schema,
  url: string,
  init: RequestInit,
): Promise<z.output<Schema>> {
  const response = await fetch(url, {
    ...init,
    headers: { accept: "application/json", "user-agent": "image-api", ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const result = schema.safeParse(await response.json().catch(() => null));
  if (!response.ok || !result.success) {
    // Leaves out the content, which could include a token.
    throw new Error(`Unexpected answer from ${new URL(url).pathname} (${response.status})`);
  }
  return result.data;
}
