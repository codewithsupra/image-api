"use client";

import { PLAYGROUND_MAX_FILE_BYTES } from "@image-api/shared/limits";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  describeError,
  followJob,
  PlaygroundError,
  submitJob,
  submitShared,
  waitUntilAwake,
  type Job,
} from "./api.ts";
import { isSame, type Options } from "./options.ts";
import { loadSample, sampleKey, type Sample } from "./samples.ts";

export interface Source {
  name: string;
  mime: string;
  bytes: number;
  previewUrl: string;
  /** Missing while a sample is still being downloaded. */
  file: File | null;
  isSample: boolean;
}

export type Run =
  | { phase: "idle" }
  | { phase: "uploading"; startedAt: number }
  | { phase: "working"; job: Job; startedAt: number }
  | { phase: "done" }
  | { phase: "error"; message: string; isLimit: boolean };

export interface Result {
  job: Job;
  options: Options;
  /** Missing when the server reused an earlier result. */
  seconds: number | null;
  finishedAt: number;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const WAKING_AFTER_MS = 1_500;

export function usePlayground(apiUrl: string) {
  const [source, setSource] = useState<Source | null>(null);
  const [run, setRun] = useState<Run>({ phase: "idle" });
  /** The latest result for this source. It survives a later attempt that fails. */
  const [result, setResult] = useState<Result | null>(null);
  const [wakingSince, setWakingSince] = useState<number | null>(null);
  const awake = useRef<Promise<void> | null>(null);
  const currentRun = useRef<AbortController | null>(null);

  /** Starts waking the server, or joins the attempt already under way. */
  const wake = useCallback(() => {
    if (awake.current) return awake.current;
    const since = performance.now();
    const slow = setTimeout(() => setWakingSince(since), WAKING_AFTER_MS);
    const attempt = waitUntilAwake(apiUrl, new AbortController().signal).finally(() => {
      clearTimeout(slow);
      setWakingSince(null);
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

  // Free the memory of a preview once it is no longer shown.
  const previewUrl = source?.previewUrl;
  useEffect(() => {
    if (previewUrl?.startsWith("blob:")) return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  /** Runs one conversion from start to end. Starting another one cancels it. */
  const start = useCallback(
    async (
      getFile: (signal: AbortSignal) => File | Promise<File>,
      options: Options,
      /** Lets everyone who converts this sample share one result. */
      sharedKey?: string,
    ) => {
      currentRun.current?.abort();
      const { signal } = (currentRun.current = new AbortController());
      const update = (next: Run) => {
        if (!signal.aborted) setRun(next);
      };

      update({ phase: "uploading", startedAt: performance.now() });
      try {
        const file = await getFile(signal);
        await wake();
        signal.throwIfAborted();
        const startedAt = performance.now();
        update({ phase: "uploading", startedAt });
        const { job, isReused } = sharedKey
          ? await submitShared(apiUrl, file, options, signal, sharedKey)
          : { job: await submitJob(apiUrl, file, options, signal), isReused: false };
        await followJob(
          apiUrl,
          job,
          (latest) => {
            if (signal.aborted) return;
            if (latest.status === "completed") {
              const seconds = isReused ? null : (performance.now() - startedAt) / 1_000;
              setResult({ job: latest, options, seconds, finishedAt: Date.now() });
              update({ phase: "done" });
            } else if (latest.status === "failed") {
              update({ phase: "error", message: describeError(latest.error), isLimit: false });
            } else {
              update({ phase: "working", job: latest, startedAt });
            }
          },
          signal,
        );
      } catch (error) {
        const isKnown = error instanceof PlaygroundError;
        update({
          phase: "error",
          message: isKnown ? error.message : describeError(),
          isLimit: isKnown && error.isLimit,
        });
      }
    },
    [apiUrl, wake],
  );

  const chooseFile = useCallback(
    (file: File, options: Options) => {
      const problem = findProblem(file);
      if (problem) {
        currentRun.current?.abort();
        setRun({ phase: "error", message: problem, isLimit: false });
        return;
      }
      setResult(null);
      setSource(toSource(file, false));
      void start(() => file, options);
    },
    [start],
  );

  const chooseSample = useCallback(
    (sample: Sample, options: Options) => {
      setResult(null);
      // Show the picture at once. The real file can take a while on a phone.
      const { file: name, mime, bytes, preview } = sample;
      setSource({ name, mime, bytes, previewUrl: preview, file: null, isSample: true });
      const getFile = async (signal: AbortSignal) => {
        const file = await loadSample(sample, signal).catch(() => {
          signal.throwIfAborted();
          throw new PlaygroundError("The sample could not be loaded. Try another one.");
        });
        signal.throwIfAborted();
        setSource(toSource(file, true));
        return file;
      };
      void start(getFile, options, sampleKey(name, options));
    },
    [start],
  );

  const convert = useCallback(
    (options: Options) => {
      const file = source?.file;
      if (!file) return;
      // Asking for the same result again means the visitor wants to see it happen.
      const isRepeat = result !== null && isSame(result.options, options);
      const sharedKey = source.isSample && !isRepeat ? sampleKey(source.name, options) : undefined;
      void start(() => file, options, sharedKey);
    },
    [source, result, start],
  );

  const reset = useCallback(() => {
    currentRun.current?.abort();
    setSource(null);
    setResult(null);
    setRun({ phase: "idle" });
  }, []);

  return { source, run, result, wakingSince, chooseFile, chooseSample, convert, reset };
}

function toSource(file: File, isSample: boolean): Source {
  const { name, size, type } = file;
  return { name, mime: type, bytes: size, previewUrl: URL.createObjectURL(file), file, isSample };
}

/** Catches obvious problems before spending one of the visitor's images. */
function findProblem(file: File): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Choose a JPEG, PNG, WebP or AVIF image.";
  if (file.size > PLAYGROUND_MAX_FILE_BYTES)
    return "This image is over the 5 MB limit. Choose a smaller one.";
  return null;
}
