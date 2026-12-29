"use client";

import { fetchJob, type Job } from "./api.ts";
import { describeChange, FORMAT_NAMES, formatBytes } from "./options.ts";
import type { Run } from "./use-playground.ts";

const STEPS = ["Upload", "Queue", "Process", "Done"];
const LINK_FRESH_MS = 10 * 60_000;

/** The real state of the job, as the API reports it. */
export function Steps({ run }: { run: Run }) {
  if (run.phase === "idle" || run.phase === "error") return null;
  const current =
    run.phase === "uploading"
      ? 0
      : run.phase === "done"
        ? STEPS.length
        : run.job.status === "queued"
          ? 1
          : 2;
  return (
    <ol className="flex items-center gap-1.5 text-sm sm:gap-3 sm:text-base" aria-hidden="true">
      {STEPS.map((step, index) => (
        <li
          key={step}
          className={`flex items-center gap-1.5 sm:gap-3 ${index > current ? "text-muted" : ""}`}
        >
          {index > 0 && (
            <span className="hidden h-px bg-line min-[25rem]:block min-[25rem]:w-2 sm:w-6" />
          )}
          <span className="flex items-center gap-1 sm:gap-1.5">
            <Marker state={index < current ? "done" : index === current ? "active" : "next"} />
            {step}
          </span>
        </li>
      ))}
      {run.phase === "done" && (
        <li className="ml-auto whitespace-nowrap text-muted tabular-nums">
          {run.seconds.toFixed(1)} s
        </li>
      )}
    </ol>
  );
}

function Marker({ state }: { state: "done" | "active" | "next" }) {
  if (state === "done") {
    return (
      <svg viewBox="0 0 16 16" className="size-4 rounded-full bg-ink text-white">
        <path d="M4.5 8.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.75" />
      </svg>
    );
  }
  return (
    <span
      className={`size-4 rounded-full border-2 ${state === "active" ? "animate-pulse border-wheat-deep bg-wheat" : "border-line"}`}
    />
  );
}

export function Sizes({ job, apiUrl, finishedAt }: SizesProps) {
  const { input, output } = job;
  if (!output) return null;
  const largest = Math.max(input.bytes, output.bytes);

  /** Links last 15 minutes, so a page left open needs a new one. */
  async function download() {
    let url = output!.url;
    if (Date.now() - finishedAt > LINK_FRESH_MS) {
      url = (await fetchJob(apiUrl, job.id).catch(() => null))?.output?.url ?? url;
    }
    if (url) window.location.assign(url);
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
      <dl className="grid flex-1 grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
        {[
          { label: "Original", image: input, color: "bg-ink" },
          { label: "Result", image: output, color: "bg-wheat" },
        ].map(({ label, image, color }) => (
          <div key={label} className="contents">
            <dt>
              {label}
              <span className="block text-sm text-muted tabular-nums">
                {image.width} × {image.height}
              </span>
            </dt>
            <dd className="flex items-center gap-3">
              <span
                className={`h-6 min-w-1 origin-left rounded-r-sm ${color}`}
                style={{ width: `calc((100% - 7.5rem) * ${image.bytes / largest})` }}
              />
              <span className="whitespace-nowrap tabular-nums">
                {formatBytes(image.bytes)} {FORMAT_NAMES[image.format]}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center justify-between gap-5 sm:flex-col sm:items-stretch sm:gap-2 sm:text-center">
        <p className="text-xl font-semibold tabular-nums">
          {describeChange(input.bytes, output.bytes)}
        </p>
        <button
          type="button"
          onClick={download}
          className="h-11 cursor-pointer rounded-lg border-2 border-ink px-5 font-medium hover:bg-mist"
        >
          Download
        </button>
      </div>
    </div>
  );
}

interface SizesProps {
  job: Job;
  apiUrl: string;
  finishedAt: number;
}
