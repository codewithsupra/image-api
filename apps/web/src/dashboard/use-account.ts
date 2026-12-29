"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { waitUntilAwake } from "../playground/api.ts";
import { DashboardError, fetchAccount, NotSignedInError, type Account } from "./api.ts";

export type View =
  | { state: "loading" }
  | { state: "signed-out" }
  | { state: "failed"; message: string }
  | { state: "ready"; account: Account; loadedAt: number };

const POLL_MS = 3_000;
/** A forgotten tab must not keep the free server awake for ever. */
const WATCH_FOR_MS = 5 * 60_000;

const describe = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : "Something went wrong on our side. Try again.";

export function useAccount(apiUrl: string) {
  const [view, setView] = useState<View>({ state: "loading" });
  const newest = useRef(0);

  /** Loads the account again. If answers arrive out of order, only the newest counts. */
  const refresh = useCallback(async (): Promise<Account | null> => {
    const order = ++newest.current;
    const show = (next: View) => {
      if (order === newest.current) setView(next);
    };
    try {
      const account = await fetchAccount();
      show({ state: "ready", account, loadedAt: Date.now() });
      return account;
    } catch (error) {
      if (error instanceof NotSignedInError) show({ state: "signed-out" });
      else {
        // Keep showing what we have: one missed update is harmless.
        setView((old) =>
          old.state === "ready" || order !== newest.current
            ? old
            : { state: "failed", message: describe(error) },
        );
      }
      return null;
    }
  }, []);

  const load = useCallback(
    async (signal: AbortSignal) => {
      setView({ state: "loading" });
      try {
        await waitUntilAwake(apiUrl, signal);
        signal.throwIfAborted();
        await refresh();
      } catch (error) {
        if (!signal.aborted) setView({ state: "failed", message: describe(error) });
      }
    },
    [apiUrl, refresh],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal));
    return () => controller.abort();
  }, [load]);

  // People run the command in a terminal, then come back to see the result.
  useEffect(() => {
    if (view.state !== "ready") return;
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [view.state, refresh]);

  // While something is expected to change, keep looking.
  const account = view.state === "ready" ? view.account : null;
  const isExpecting =
    account !== null &&
    (account.jobs.some(({ status }) => status === "queued" || status === "processing") ||
      (account.jobs.length === 0 && account.keys.length > 0));
  useEffect(() => {
    if (!isExpecting) return;
    const until = Date.now() + WATCH_FOR_MS;
    const timer = setInterval(() => {
      if (Date.now() > until) clearInterval(timer);
      else if (!document.hidden) void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [isExpecting, refresh]);

  const onError = useCallback((error: unknown): string | null => {
    if (error instanceof NotSignedInError) {
      setView({ state: "signed-out" });
      return null;
    }
    return error instanceof DashboardError ? error.message : describe(error);
  }, []);

  return {
    view,
    refresh,
    /** Tries again from the start, waking the server if needed. */
    retry: () => void load(new AbortController().signal),
    /** Returns the message to show, or null if the person has to sign in again. */
    onError,
    markSignedOut: () => setView({ state: "signed-out" }),
  };
}
