import * as Sentry from "@sentry/node";
import type { LoggerOptions } from "pino";
import { cleanEvent } from "./clean.ts";

const ERROR_LEVEL = 50;
const HOUR_MS = 60 * 60_000;
/** The free plan allows 5,000 errors a month, and one outage can cause thousands. */
const MAX_PER_HOUR = 6;

interface ReportOptions {
  /** Where to send reports. Without it, errors only go to the logs. */
  dsn?: string;
  program: "api" | "worker";
  release?: string;
}

/**
 * Sends serious errors to Sentry. Returns hooks for the logger: whatever is logged
 * as an error is reported, so there is one place to look and nothing to remember.
 */
export function startReporting({
  dsn,
  program,
  release,
}: ReportOptions): NonNullable<LoggerOptions["hooks"]> {
  if (!dsn) return {};
  Sentry.init({
    dsn,
    release,
    // Only the live server knows its release.
    environment: release ? "production" : "development",
    // Only errors. The defaults also watch requests, which costs memory and
    // collects details about people that we don't want to send.
    defaultIntegrations: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
      // "strict" still stops the program, as Node does by itself.
      Sentry.onUnhandledRejectionIntegration({ mode: "strict" }),
    ],
    initialScope: { tags: { program } },
    beforeSend: cleanEvent,
  });

  const isNew = createLimit();
  return {
    logMethod(args, method, level) {
      if (level >= ERROR_LEVEL) report(args as unknown[], isNew);
      method.apply(this, args);
    },
  };
}

/** Sends what is still on its way. Call it before the program stops. */
export const finishReporting = () => Sentry.close(2_000);

function report([details, text]: unknown[], isNew: (kind: string) => boolean) {
  const error = (details as { err?: unknown } | undefined)?.err;
  const log = typeof details === "string" ? details : String(text ?? "error");
  if (!isNew(`${log}: ${error instanceof Error ? error.message : ""}`)) return;
  Sentry.captureException(error ?? new Error(log), { tags: { log } });
}

/** The same problem counts once an hour, and different ones share a small allowance. */
export function createLimit(max = MAX_PER_HOUR) {
  const seen = new Map<string, number>();
  return (kind: string, now = Date.now()): boolean => {
    for (const [key, at] of seen) if (now - at >= HOUR_MS) seen.delete(key);
    if (seen.has(kind) || seen.size >= max) return false;
    seen.set(kind, now);
    return true;
  };
}
