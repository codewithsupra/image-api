"use client";

import { PLAYGROUND_MAX_FILE_BYTES } from "@image-api/shared/limits";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  describeError,
  followJob,
  PlaygroundError,
  submitJob,
  waitUntilAwake,
  type Job,
} from "./api.ts";
import type { Options } from "./options.ts";

export interface Source {
  file: File;
  previewUrl: string;
}

export type Run =
  | { phase: "idle" }
  | { phase: "uploading" }
  | { phase: "working"; job: Job }
  | { phase: "done"; job: Job; seconds: number; finishedAt: number }
  | { phase: "error"; message: string };

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const WAKING_AFTER_MS = 1_500;

export function usePlayground(apiUrl: string) {
  const [source, setSource] = useState<Source | null>(null);
  const [run, setRun] = useState<Run>({ phase: "idle" });
  const [isWaking, setIsWaking] = useState(false);
  const awake = useRef<Promise<void> | null>(null);
  const currentRun = useRef<AbortController | null>(null);

  /** Starts waking the server, or joins the attempt already under way. */
  const wake = useCallback(() => {
    if (awake.current) return awake.current;
    const slow = setTimeout(() => setIsWaking(true), WAKING_AFTER_MS);
    const attempt = waitUntilAwake(apiUrl, new AbortController().signal).finally(() => {
      clearTimeout(slow);
      setIsWaking(false);
    });
    awake.current = attempt;
    attempt.catch(() => (awake.current = null)); // Let the next try start again.
    return attempt;
  }, [apiUrl]);

  // Wake the server as soon as the page opens, before anyone needs it.
  useEffect(() => {
    void wake().catch(() => {});
    return () => currentRun.current?.abort();
  }, [wake]);

  const convert = useCallback(
    async (file: File, options: Options) => {
      currentRun.current?.abort();
      const { signal } = (currentRun.current = new AbortController());
      const update = (next: Run) => {
        if (!signal.aborted) setRun(next);
      };

      update({ phase: "uploading" });
      try {
        await wake();
        const startedAt = performance.now();
        const job = await submitJob(apiUrl, file, options, signal);
        await followJob(
          apiUrl,
          job,
          (latest) => {
            if (latest.status === "completed") {
              const seconds = (performance.now() - startedAt) / 1_000;
              update({ phase: "done", job: latest, seconds, finishedAt: Date.now() });
            } else if (latest.status === "failed") {
              update({ phase: "error", message: describeError(latest.error) });
            } else {
              update({ phase: "working", job: latest });
            }
          },
          signal,
        );
      } catch (error) {
        update({
          phase: "error",
          message: error instanceof PlaygroundError ? error.message : describeError(),
        });
      }
    },
    [apiUrl, wake],
  );

  const choose = useCallback(
    (file: File, options: Options) => {
      currentRun.current?.abort();
      const problem = findProblem(file);
      if (problem) {
        setRun({ phase: "error", message: problem });
        return;
      }
      setSource((previous) => {
        if (previous) URL.revokeObjectURL(previous.previewUrl);
        return { file, previewUrl: URL.createObjectURL(file) };
      });
      void convert(file, options);
    },
    [convert],
  );

  return { source, run, isWaking, choose, convert, setRun };
}

/** Catches obvious problems before spending one of the visitor's images. */
function findProblem(file: File): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Choose a JPEG, PNG, WebP or AVIF image.";
  if (file.size > PLAYGROUND_MAX_FILE_BYTES)
    return "This image is over the 5 MB limit. Choose a smaller one.";
  return null;
}
