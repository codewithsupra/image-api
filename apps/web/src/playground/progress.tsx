"use client";

import { useEffect, useState } from "react";
import { FORMAT_NAMES, type Options } from "./options.ts";
import type { Run } from "./use-playground.ts";

const STEPS = [
  { name: "Upload", ink: "bg-cyan" },
  { name: "Queue", ink: "bg-magenta" },
  { name: "Process", ink: "bg-yellow" },
  { name: "Done", ink: "bg-ink" },
];

type ActiveRun = Extract<Run, { startedAt: number }>;

/** Which step the API says the job is on, counting from 0. */
export function currentStep(run: ActiveRun): number {
  if (run.phase === "uploading") return 0;
  return run.job.status === "queued" ? 1 : 2;
}

/** The real state of the job, with one ink for each step. */
export function Progress({ run, options }: { run: ActiveRun; options: Options }) {
  const current = currentStep(run);
  const details = [
    "Sending your image to the server.",
    "Waiting for its turn.",
    `Resizing it and saving it as ${FORMAT_NAMES[options.format]}.`,
  ];
  return (
    <div className="text-lg leading-6" aria-hidden="true">
      <ol className="grid grid-cols-4 gap-1.5 text-base leading-[22px]">
        {STEPS.map(({ name, ink }, index) => (
          <li key={name} className={index === current ? "font-bold" : ""}>
            <span
              className={`mb-1.5 block h-3.5 border border-ink ${index <= current ? ink : ""}`}
            />
            {name}
            {index < current && " ✓"}
          </li>
        ))}
      </ol>
      <p className="mt-2.5">{details[current]}</p>
      <Elapsed since={run.startedAt} digits={1} />
    </div>
  );
}

export function Waking({ since }: { since: number }) {
  return (
    <div role="status" className="text-[17px] leading-[22px]">
      <p className="text-[22px] leading-7 font-semibold">Waking up the server</p>
      <p className="mt-1.5">
        This takes about a minute on free hosting. Your image converts by itself once it is ready.
      </p>
      <Elapsed since={since} digits={0} />
    </div>
  );
}

function Elapsed({ since, digits }: { since: number; digits: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), digits ? 100 : 1_000);
    return () => clearInterval(timer);
  }, [digits]);
  const seconds = Math.max(0, now - since) / 1_000;
  return (
    // Hidden from screen readers, which would read out every change.
    <p aria-hidden="true" className="mt-0.5 tabular-nums">
      {seconds.toFixed(digits)} s so far
    </p>
  );
}
