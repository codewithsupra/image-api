"use client";

import { describeChange, FORMAT_NAMES, formatBytes } from "../playground/options.ts";
import { layoutStamp } from "../playground/scale.ts";
import type { AccountJob } from "./api.ts";
import { timeAgo } from "./time.ts";

const BOX = { width: 72, height: 54 };

interface ImageListProps {
  jobs: AccountJob[];
  onDownload: (job: AccountJob) => void;
}

/** Recent images. The shapes are drawn to scale: their area is the file size. */
export function ImageList({ jobs, onDownload }: ImageListProps) {
  return (
    <ul aria-label="Recent images" className="flex flex-col gap-2">
      {jobs.map((job) => (
        <li
          key={job.id}
          className="flex flex-wrap items-center gap-x-3.5 bg-white p-3.5 mid:flex-nowrap mid:gap-5 side:flex-nowrap side:gap-5"
        >
          <Shape job={job} />
          <div className="min-w-0 flex-1 basis-40 text-[15px] leading-5">
            <Summary job={job} />
            <p className="text-soft">{timeAgo(job.createdAt)}</p>
          </div>
          {job.output?.url && (
            <button
              type="button"
              onClick={() => onDownload(job)}
              aria-label={`Download, ${describeSizes(job)}`}
              className="-mb-2 ml-21.5 h-11 shrink-0 cursor-pointer font-semibold underline underline-offset-3 hover:bg-mount mid:m-0 mid:border-2 mid:border-ink mid:px-3 mid:no-underline side:m-0 side:border-2 side:border-ink side:px-3 side:no-underline"
            >
              Download
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function describeSizes({ input, output }: AccountJob): string {
  const original = `${formatBytes(input.bytes)} ${FORMAT_NAMES[input.format]}`;
  const text = output
    ? `${original} to ${formatBytes(output.bytes)} ${FORMAT_NAMES[output.format]}, ${output.width} × ${output.height}`
    : `${original}, ${input.width} × ${input.height}`;
  // Keeps each number with its unit when the line wraps.
  return text.replace(/(\d) /g, "$1\u00a0").replace("× ", "×\u00a0");
}

function Summary({ job }: { job: AccountJob }) {
  const { status, input, output, error } = job;
  const titles = {
    queued: "Waiting for its turn",
    processing: "Being converted",
    completed: output && describeChange(input.bytes, output.bytes),
    failed: "Not converted",
  };
  return (
    <>
      <p className={`text-lg leading-6 font-semibold ${status === "failed" ? "text-red" : ""}`}>
        {titles[status]}
      </p>
      <p>{describeSizes(job)}</p>
      {status === "failed" && <p>{error?.message} You got the credit back.</p>}
      {output?.expired && <p>The file was deleted after 7 days.</p>}
    </>
  );
}

/** The original as an outline and the result as a solid shape inside it. */
function Shape({ job: { status, input, output } }: { job: AccountJob }) {
  const { box, stamp, outline } = layoutStamp(
    // Far too large for the box on purpose, so that both are always drawn to fit it.
    { width: input.width * 100, height: input.height * 100 },
    BOX,
    input.bytes,
    output?.bytes ?? input.bytes,
  );
  const fill = { queued: "bg-magenta", processing: "bg-yellow", completed: "bg-ink", failed: "" };
  return (
    <div aria-hidden="true" className="flex w-18 shrink-0 items-center justify-center">
      <div className="relative" style={box}>
        <div
          className={`absolute bottom-0 left-0 ${fill[status]}`}
          style={{ width: Math.max(3, stamp.width), height: Math.max(3, stamp.height) }}
        />
        <div
          className={`absolute bottom-0 left-0 border-2 border-dashed ${outline && outline.width < stamp.width ? "border-white" : "border-dash"}`}
          style={outline ?? box}
        />
      </div>
    </div>
  );
}
