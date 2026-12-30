"use client";

import type { Metrics, Timing } from "@image-api/shared";
import Link from "next/link";
import { GITHUB_URL } from "../links.ts";
import { Loading } from "../loading.tsx";
import { formatDuration } from "./duration.ts";
import { useMetrics } from "./use-metrics.ts";

const BUTTON =
  "h-11.5 cursor-pointer border-2 border-ink px-4 text-[17px] font-semibold hover:bg-white";
const TITLE = "text-[22px] leading-7 font-semibold";
const NOTE = "text-[17px] leading-[23px]";

const count = (value: number) => value.toLocaleString("en");
const images = (value: number) => `${count(value)} ${value === 1 ? "image" : "images"}`;

export function Status({ apiUrl }: { apiUrl: string }) {
  const { view, restart } = useMetrics(apiUrl);
  const link = "py-2.5 underline hover:decoration-2";
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex min-h-13 flex-wrap items-center justify-between gap-x-5 px-4 text-[17px] mid:min-h-15 mid:px-6 side:px-6 side:pt-1">
        <Link href="/" className="py-2.5 font-bold hover:underline">
          Image API
        </Link>
        <nav className="flex gap-x-4 mid:gap-x-5">
          <Link href="/" className={link}>
            Playground
          </Link>
          <Link href="/docs" className={link}>
            Guide
          </Link>
          <a href={GITHUB_URL} className={link}>
            <span className="sr-only mid:not-sr-only side:not-sr-only">Code on </span>GitHub
          </a>
        </nav>
      </header>
      <main className="flex w-full max-w-[72rem] flex-1 flex-col gap-8 px-4 pt-2 pb-10 mid:px-6 side:px-6 side:pt-3">
        <h1 className="text-4xl leading-[1.06] font-semibold tracking-[-0.025em] text-balance side:text-[46px]">
          How the server is doing
        </h1>
        {view.state === "loading" && <Loading />}
        {view.state === "failed" && (
          <div role="alert">
            <p className={TITLE}>The numbers didn’t load</p>
            <p className={`mt-1.5 mb-4 ${NOTE}`}>The server is not answering right now.</p>
            <button type="button" onClick={restart} className={BUTTON}>
              Try again
            </button>
          </div>
        )}
        {view.state === "ready" && (
          <>
            <Numbers metrics={view.metrics} />
            <div className="text-[15px] leading-5 text-soft">
              {view.isWatching ? (
                <p>Updates every 5 seconds. These are totals for everyone using the API.</p>
              ) : (
                <>
                  <p className="mb-3">Updates have stopped, so that the free server can sleep.</p>
                  <button type="button" onClick={restart} className={`${BUTTON} text-ink`}>
                    Update again
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Numbers({ metrics: { queue, lastDay } }: { metrics: Metrics }) {
  return (
    <>
      <div className="grid gap-8 mid:grid-cols-2 side:grid-cols-2">
        <section aria-labelledby="now-title">
          <h2 id="now-title" className={TITLE}>
            Waiting now
          </h2>
          <Figure>{count(queue.waiting)}</Figure>
          <p className={NOTE}>
            {queue.converting
              ? `${images(queue.converting)} being converted.`
              : "Nothing is being converted."}
          </p>
        </section>
        <section aria-labelledby="day-title">
          <h2 id="day-title" className={TITLE}>
            Converted in 24 hours
          </h2>
          <Figure>{count(lastDay.converted)}</Figure>
          <p className={NOTE}>{describeFailures(lastDay)}</p>
        </section>
      </div>
      <section aria-labelledby="time-title">
        <h2 id="time-title" className={TITLE}>
          Time per image
        </h2>
        {lastDay.times ? (
          <Times times={lastDay.times} />
        ) : (
          <p className={`mt-1.5 ${NOTE}`}>
            No image was converted in the last 24 hours.{" "}
            <Link href="/" className="font-semibold underline hover:decoration-2">
              Convert one
            </Link>{" "}
            and its time appears here.
          </p>
        )}
      </section>
    </>
  );
}

function Figure({ children }: { children: string }) {
  return (
    <p className="mt-4 mb-3.5 text-(length:--figure) leading-[0.83] font-semibold tracking-[-0.045em]">
      {children}
    </p>
  );
}

function describeFailures({ failed, failedByUs }: Metrics["lastDay"]): string {
  if (!failed) return "None failed.";
  const theirs = failed - failedByUs;
  if (!failedByUs) return `${images(theirs)} had a problem in the file.`;
  const ours = `${images(failedByUs)} failed because of us.`;
  return theirs ? `${ours} ${count(theirs)} had a problem in the file.` : ours;
}

const ROWS = [
  ["waiting", "Waiting", "bg-yellow"],
  ["converting", "Converting", "bg-magenta"],
  ["total", "In total", "bg-ink"],
] as const;

function Times({ times }: { times: NonNullable<Metrics["lastDay"]["times"]> }) {
  const longest = Math.max(...ROWS.map(([name]) => times[name].slow), 1);
  return (
    <>
      <table className="mt-3 w-full border-separate border-spacing-y-2 text-left text-[17px] leading-6">
        <thead>
          <tr className="text-[15px] leading-5 text-soft">
            <th scope="col" className="font-normal">
              <span className="sr-only">Step</span>
            </th>
            <th scope="col" className="w-22 pr-3.5 text-right align-bottom font-normal side:w-36">
              Typical
            </th>
            <th scope="col" className="w-26 pr-3.5 text-right align-bottom font-normal side:w-36">
              95 of 100 beat
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([name, label, colour]) => (
            <tr key={name} className="bg-white">
              <th scope="row" className="px-3.5 py-3 font-semibold">
                {label}
                <Bar timing={times[name]} longest={longest} colour={colour} />
              </th>
              <td className="pr-3.5 text-right align-top pt-3">
                {formatDuration(times[name].typical)}
              </td>
              <td className="pr-3.5 text-right align-top pt-3">
                {formatDuration(times[name].slow)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[15px] leading-5 text-soft">
        Drawn to scale: the solid part is a typical image, the outline is the time that 95 of 100
        images beat. The steps are measured separately, so they don’t add up exactly.
      </p>
    </>
  );
}

function Bar({ timing, longest, colour }: { timing: Timing; longest: number; colour: string }) {
  const width = (ms: number) => `${(ms / longest) * 100}%`;
  return (
    <span aria-hidden className="relative mt-2 block h-4">
      <span
        className="absolute inset-y-0 left-0 min-w-1 border-2 border-dashed border-dash"
        style={{ width: width(timing.slow) }}
      />
      <span
        className={`absolute inset-y-0 left-0 min-w-1 ${colour}`}
        style={{ width: width(timing.typical) }}
      />
    </span>
  );
}
