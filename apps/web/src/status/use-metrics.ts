import type { Metrics } from "@image-api/shared";
import { useEffect, useState } from "react";
import { waitUntilAwake } from "../playground/api.ts";

const POLL_MS = 5_000;
/** A forgotten tab must not keep the free server awake for ever. */
const WATCH_FOR_MS = 5 * 60_000;

export type View =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; metrics: Metrics; isWatching: boolean };

async function fetchMetrics(apiUrl: string, signal: AbortSignal): Promise<Metrics> {
  const response = await fetch(`${apiUrl}/metrics`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error(`Unexpected answer: ${response.status}`);
  return (await response.json()) as Metrics;
}

/** Loads the numbers, then keeps them up to date for a few minutes. */
export function useMetrics(apiUrl: string) {
  const [view, setView] = useState<View>({ state: "loading" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + WATCH_FOR_MS;

    async function update() {
      const isWatching = Date.now() < until;
      try {
        if (!isWatching || !document.hidden) {
          const metrics = await fetchMetrics(apiUrl, signal);
          if (!signal.aborted) setView({ state: "ready", metrics, isWatching });
        }
      } catch {
        // One missed update is harmless, so keep showing the last numbers.
        if (!signal.aborted) {
          setView((old) => (old.state === "ready" ? { ...old, isWatching } : { state: "failed" }));
        }
      }
      if (isWatching && !signal.aborted) timer = setTimeout(update, POLL_MS);
    }

    waitUntilAwake(apiUrl, signal).then(update, () => {
      if (!signal.aborted) setView({ state: "failed" });
    });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [apiUrl, round]);

  return {
    view,
    restart: () => {
      setView((old) => (old.state === "ready" ? old : { state: "loading" }));
      setRound((count) => count + 1);
    },
  };
}
