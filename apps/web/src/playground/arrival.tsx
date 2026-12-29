"use client";

import { formatBytes, nameType } from "./options.ts";
import { SAMPLES, type Sample } from "./samples.ts";
import { scaleFor } from "./scale.ts";

interface ArrivalProps {
  error: string | null;
  onSample: (sample: Sample) => void;
}

const [wave, wheat, station] = SAMPLES;

/** The samples, each drawn so its area matches its file size, and a place to drop a file. */
export function Arrival({ error, onSample }: ArrivalProps) {
  return (
    <div className="stage size-full">
      <div className="samples flex h-full gap-3 p-(--gutter) pt-0 side:pt-(--gutter)">
        <div className="flex w-(--sample) shrink-0 flex-col gap-4">
          <SampleButton sample={wave} onPick={onSample} />
          <div
            className={`hidden flex-1 flex-col items-center justify-center gap-2 bg-white p-3 text-center side:flex ${error ? "border-4 border-red" : "border-3 border-dashed border-ink"}`}
          >
            <p className="text-2xl leading-8 font-semibold text-balance">
              Or drop your own image here
            </p>
            {error ? <Alert message={error} /> : <p>JPEG, PNG, WebP or AVIF, up to 5&nbsp;MB</p>}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-3 side:gap-4.5">
          <SampleButton sample={wheat} onPick={onSample} />
          <SampleButton sample={station} onPick={onSample} />
        </div>
      </div>
    </div>
  );
}

function SampleButton({ sample, onPick }: { sample: Sample; onPick: (sample: Sample) => void }) {
  const aspect = sample.width / sample.height;
  // Area stands for bytes, so a width also depends on the picture's shape.
  const width = scaleFor(sample.bytes, wave.bytes) * Math.sqrt(aspect / (wave.width / wave.height));
  return (
    <button
      type="button"
      onClick={() => onPick(sample)}
      className="group cursor-pointer text-left text-[15px] leading-[19px] side:text-base side:leading-5"
    >
      <img
        src={sample.preview}
        alt=""
        className="mb-1 max-w-none group-hover:outline-4 group-hover:outline-ink"
        style={{ width: `calc(var(--sample) * ${width})`, aspectRatio: aspect }}
      />
      <span className="side:hidden">{sample.shortName}</span>
      <span className="hidden side:inline">{sample.name}</span>,{" "}
      <span className="whitespace-nowrap">
        {formatBytes(sample.bytes)} {nameType(sample.mime)}
      </span>
    </button>
  );
}

export function Alert({ message }: { message: string }) {
  return (
    <div role="alert" className="flex gap-2.5 text-left text-lg leading-6 font-semibold text-red">
      <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden="true">
        <path d="M12 1 23 22H1Z" fill="currentColor" />
        <path d="M12 9v6M12 17.5v2" stroke="white" strokeWidth="2.4" />
      </svg>
      <p>{message}</p>
    </div>
  );
}
