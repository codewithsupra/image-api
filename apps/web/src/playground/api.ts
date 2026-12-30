import type { ImageFormat } from "@image-api/shared/limits";
import { toFields, type Options } from "./options.ts";

interface ImageDetails {
  format: ImageFormat;
  bytes: number;
  width: number;
  height: number;
}

export interface Job {
  id: string;
  status: "queued" | "processing" | "completed" | "failed";
  input: ImageDetails;
  output: (ImageDetails & { url: string | null }) | null;
  error: { code: string; message: string } | null;
}

/** A problem with a message written for the visitor. */
export class PlaygroundError extends Error {
  /** True when trying again won't help until the allowance refills. */
  readonly isLimit: boolean;
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
    this.isLimit = code === "rate_limited" || code === "insufficient_credits";
  }
}

/** Checks often at first, then less, to go easy on a small server. */
const FIRST_POLL_MS = 300;
const SLOWEST_POLL_MS = 2_000;
const GIVE_UP_AFTER_MS = 3 * 60_000;

/** Resolves once the server answers. Free hosting can take a minute to wake. */
export async function waitUntilAwake(apiUrl: string, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + GIVE_UP_AFTER_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${apiUrl}/playground/status`, { signal, cache: "no-store" });
      if (response.ok) return;
    } catch {
      signal.throwIfAborted();
    }
    await pause(2_000, signal);
  }
  throw new PlaygroundError("The server is not answering. Try again in a few minutes.");
}

interface Submitted {
  job: Job;
  /** True when the server already had this result, so nothing was converted now. */
  isReused: boolean;
}

/** Uses the result of an earlier job with the same key, or converts the file if there is none. */
export async function submitShared(
  apiUrl: string,
  file: File,
  options: Options,
  signal: AbortSignal,
  key: string,
): Promise<Submitted> {
  try {
    const job = await submitJob(apiUrl, file, options, signal, key);
    if (job.status !== "failed") return { job, isReused: job.status === "completed" };
  } catch (error) {
    // Anyone can guess a shared key and use it for another image.
    const isTaken = error instanceof PlaygroundError && error.code === "idempotency_key_reused";
    if (!isTaken) throw error;
  }
  return { job: await submitJob(apiUrl, file, options, signal), isReused: false };
}

export async function submitJob(
  apiUrl: string,
  file: File,
  options: Options,
  signal: AbortSignal,
  // With the same key, resending after a lost connection cannot create two jobs.
  key: string = crypto.randomUUID(),
): Promise<Job> {
  const send = () => {
    const form = new FormData();
    for (const [name, value] of toFields(options)) form.append(name, value);
    form.append("file", file);
    return fetch(`${apiUrl}/playground/jobs`, {
      method: "POST",
      body: form,
      headers: { "Idempotency-Key": key },
      signal,
    });
  };
  let response: Response;
  try {
    response = await send();
  } catch {
    await pause(1_000, signal);
    response = await send().catch(() => {
      signal.throwIfAborted();
      throw new PlaygroundError("The connection was lost. Check your internet and try again.");
    });
  }
  return readJob(response);
}

export async function fetchJob(apiUrl: string, id: string, signal?: AbortSignal): Promise<Job> {
  return readJob(await fetch(`${apiUrl}/playground/jobs/${id}`, { signal, cache: "no-store" }));
}

/** Follows a job until it ends, reporting every step on the way. */
export async function followJob(
  apiUrl: string,
  job: Job,
  onUpdate: (job: Job) => void,
  signal: AbortSignal,
): Promise<void> {
  const deadline = Date.now() + GIVE_UP_AFTER_MS;
  let current = job;
  let failures = 0;
  let pollMs = FIRST_POLL_MS;
  onUpdate(current);
  while (current.status === "queued" || current.status === "processing") {
    if (Date.now() > deadline) {
      throw new PlaygroundError("This is taking too long. Try again with a smaller image.");
    }
    await pause(pollMs, signal);
    pollMs = Math.min(pollMs * 1.3, SLOWEST_POLL_MS);
    try {
      current = await fetchJob(apiUrl, job.id, signal);
      failures = 0;
      onUpdate(current);
    } catch (error) {
      signal.throwIfAborted();
      if (++failures >= 5) throw error; // A single missed check is harmless.
    }
  }
}

async function readJob(response: Response): Promise<Job> {
  const body = await response.json().catch(() => null);
  if (response.ok && body) return body as Job;
  throw new PlaygroundError(describeError(body?.error), body?.error?.code);
}

export function describeError(error?: { code: string; message: string } | null): string {
  switch (error?.code) {
    case "server_busy":
    case "rate_limited":
    case "file_too_large":
    case "image_too_large":
    case "unsupported_type":
    case "corrupt_image":
    case "timed_out":
      return error.message; // Already written for people.
    case "insufficient_credits":
      return "The playground has used all of today's images. It refills at midnight UTC.";
    default:
      return "The image could not be converted. Try again.";
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}
