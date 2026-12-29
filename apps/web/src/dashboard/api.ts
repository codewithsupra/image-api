import type { Job } from "../playground/api.ts";

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AccountJob extends Job {
  createdAt: string;
  output: (NonNullable<Job["output"]> & { expired: boolean }) | null;
}

export interface Account {
  name: string;
  credits: number;
  keys: ApiKey[];
  jobs: AccountJob[];
}

export class NotSignedInError extends Error {}

/** A problem with a message written for people. */
export class DashboardError extends Error {}

// These go through the website's own address, so the browser sends the session cookie.
export const fetchAccount = (signal?: AbortSignal) => call<Account>("/dashboard", { signal });

export const createKey = (name: string) =>
  call<ApiKey & { key: string }>("/dashboard/keys", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });

export const deleteKey = (id: string) => call<void>(`/dashboard/keys/${id}`, { method: "DELETE" });

export const signOut = () => call<void>("/auth/sign-out", { method: "POST" });

async function call<Result>(path: string, init: RequestInit): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { cache: "no-store", ...init });
  } catch (error) {
    init.signal?.throwIfAborted();
    throw new DashboardError("The connection was lost. Check your internet and try again.", {
      cause: error,
    });
  }
  if (response.status === 204) return undefined as Result;
  const body = await response.json().catch(() => null);
  if (response.ok && body) return body as Result;
  if (response.status === 401) throw new NotSignedInError();
  // Below 500, the server's messages are written for people.
  const message = response.status < 500 && body?.error?.message;
  throw new DashboardError(message || "Something went wrong on our side. Try again.");
}
