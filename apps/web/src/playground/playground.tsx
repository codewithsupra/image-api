"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { fetchJob } from "./api.ts";
import { Alert, Arrival } from "./arrival.tsx";
import { Controls } from "./controls.tsx";
import { CurlCommand } from "../curl-command.tsx";
import { FEEDBACK_URL, GITHUB_URL } from "../links.ts";
import {
  DEFAULT_OPTIONS,
  describeChange,
  FORMAT_NAMES,
  formatBytes,
  isSame,
  nameType,
  toCurl,
  type Options,
} from "./options.ts";
import { Picture } from "./picture.tsx";
import { currentStep, Progress, Waking } from "./progress.tsx";
import { SAMPLES } from "./samples.ts";
import type { Size } from "./scale.ts";
import { Stamp } from "./stamp.tsx";
import { usePlayground, type Result, type Run } from "./use-playground.ts";

const LINK_FRESH_MS = 10 * 60_000;

export function Playground({ apiUrl }: { apiUrl: string }) {
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS);
  const [isDragging, setIsDragging] = useState(false);
  const [size, setSize] = useState<Size | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const playground = usePlayground(apiUrl);
  const { source, run, result, wakingSince } = playground;

  const isBusy = run.phase === "uploading" || run.phase === "working";
  const isWaiting = isBusy && wakingSince !== null;
  const error = run.phase === "error" ? run : null;
  const hasLanded = !isBusy && result !== null && landedId === result.job.id;
  // The last ink stays under the final picture while it lands, then goes.
  const inks = isBusy ? (isWaiting ? 0 : currentStep(run) + 1) : result && !hasLanded ? 0 : null;

  const pickFile = () => fileInput.current?.click();

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // So choosing the same file again still counts.
    if (file) playground.chooseFile(file, options);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) playground.chooseFile(file, options);
  }

  function convertAgain() {
    const unloaded = !source?.file && SAMPLES.find((sample) => sample.file === source?.name);
    if (unloaded) playground.chooseSample(unloaded, options);
    else playground.convert(options);
  }

  return (
    <div
      className="flex min-h-dvh flex-col side:min-h-[max(100dvh,41rem)]"
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
      }}
      onDrop={onDrop}
    >
      <main className="flex flex-1 flex-col side:grid side:grid-cols-[minmax(0,1fr)_var(--column)] side:grid-rows-[auto_minmax(0,1fr)]">
        <header className="flex h-13 shrink-0 items-center justify-between px-4 text-[17px] mid:h-15 mid:px-6 side:col-start-2 side:h-auto side:px-6 side:pt-3">
          <span className="font-bold">Image API</span>
          <nav className="flex gap-4">
            <Link href="/dashboard" className="py-2.5 underline hover:decoration-2">
              <span className="sr-only mid:not-sr-only side:not-sr-only">Get an </span>API key
            </Link>
            <Link href="/docs" className="py-2.5 underline hover:decoration-2">
              Guide
            </Link>
            {/* The narrowest phones have no room for it. */}
            <Link href="/status" className="py-2.5 underline hover:decoration-2 max-[359px]:hidden">
              Status
            </Link>
            <a href={GITHUB_URL} className="py-2.5 underline hover:decoration-2">
              <span className="sr-only mid:not-sr-only">Code on </span>GitHub
            </a>
          </nav>
        </header>

        {/* Above the pictures on phones, and beside them on laptops. */}
        {!source && (
          <div className="px-4 pt-2 pb-4.5 mid:px-6 side:hidden">
            <Introduction isWaking={wakingSince !== null} />
          </div>
        )}

        <section
          aria-label="Image"
          className="min-w-0 side:col-start-1 side:row-span-2 side:row-start-1"
        >
          {source ? (
            <Picture
              ref={picture}
              original={source.previewUrl}
              result={hasLanded ? (result.job.output?.url ?? null) : null}
              size={size}
              onSize={setSize}
              inks={inks}
              isWaiting={isWaiting}
            />
          ) : (
            <Arrival
              error={error?.message ?? null}
              onSample={(sample) => {
                setSize({ width: sample.width, height: sample.height });
                playground.chooseSample(sample, options);
              }}
            />
          )}
        </section>

        <div className="flex flex-1 flex-col gap-3 px-4 pt-3.5 pb-3 mid:grid mid:flex-none mid:grid-cols-[minmax(0,1fr)_18.75rem] mid:gap-7 mid:px-6 mid:pb-6 side:col-start-2 side:px-6 side:pt-2 side:pb-5">
          {source ? (
            <div className="flex min-w-0 flex-col side:pt-1">
              <h1 className="sr-only text-[28px] leading-8 font-semibold tracking-[-0.01em] text-balance side:not-sr-only side:mb-4.5">
                The same picture in a smaller file, with one API call
              </h1>
              <Original
                bytes={source.bytes}
                type={nameType(source.mime)}
                size={result?.job.input ?? size}
              />
              <div className="mt-2.5 min-h-24 mid:min-h-37.5 side:mt-3.5 side:min-h-[143px]">
                {isWaiting ? (
                  <Waking since={wakingSince} />
                ) : isBusy ? (
                  <Progress run={run} options={options} />
                ) : error && !(error.isLimit && result) ? (
                  <Alert message={error.message} />
                ) : (
                  result && (
                    <Stamp
                      result={result}
                      picture={picture}
                      hasLanded={hasLanded}
                      onLanded={() => setLandedId(result.job.id)}
                    />
                  )
                )}
              </div>
            </div>
          ) : (
            <div className="hidden side:block side:pt-3">
              <Introduction isWaking={wakingSince !== null} />
            </div>
          )}

          <div
            className={`mt-auto flex flex-col gap-3 mid:mt-0 side:mt-auto side:gap-3.5 ${source ? "" : "mid:col-span-2"}`}
          >
            {error && !source && (
              <div className="side:hidden">
                <Alert message={error.message} />
              </div>
            )}
            {error?.isLimit && result ? (
              <p
                role="alert"
                className="flex min-h-24.5 items-center border-2 border-ink bg-white px-4.5 text-lg leading-6 font-semibold"
              >
                {error.message}
              </p>
            ) : (
              <Controls options={options} isLocked={isBusy} onChange={setOptions} />
            )}
            <Actions
              hasSource={source !== null}
              isBusy={isBusy}
              isWaiting={isWaiting}
              result={isBusy ? null : result}
              isChanged={result !== null && !isSame(result.options, options)}
              apiUrl={apiUrl}
              onPick={pickFile}
              onConvert={convertAgain}
              onReset={playground.reset}
            />
          </div>
        </div>
      </main>

      <CurlCommand command={toCurl(apiUrl, source?.name ?? "photo.jpg", options)} />

      <p className="sr-only" aria-live="polite">
        {announce(run, result)}
      </p>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        onChange={onFileChange}
        aria-label="Image file"
        tabIndex={-1}
        className="sr-only"
      />
      {isDragging && <DropHere options={options} />}
    </div>
  );
}

function Introduction({ isWaking }: { isWaking: boolean }) {
  return (
    <>
      <h1 className="text-4xl leading-[1.06] font-semibold tracking-[-0.025em] text-balance side:text-[46px]">
        The same picture in a smaller file, with one API call
      </h1>
      <p className="mt-3 text-[17px] leading-[23px] side:mt-4.5 side:text-lg side:leading-[25px]">
        Tap a sample to convert it. No account needed. The bigger the picture, the bigger its file.{" "}
        <a href={FEEDBACK_URL} className="underline hover:decoration-2">
          Send feedback
        </a>
      </p>
      {isWaking && (
        <p role="status" className="mt-3 font-semibold">
          The server is waking up, which takes about a minute. You can already choose an image.
        </p>
      )}
    </>
  );
}

function Original(props: { bytes: number; type: string; size: Size | null }) {
  return (
    <div className="flex items-end justify-between gap-2">
      <p className="text-(length:--figure) leading-[0.83] font-semibold tracking-[-0.045em] whitespace-nowrap">
        {formatBytes(props.bytes)}
      </p>
      <p className="text-right text-[15px] leading-5 whitespace-nowrap">
        Original
        <br />
        {props.size && `${props.size.width} × ${props.size.height}`}
        <br />
        {props.type}
      </p>
    </div>
  );
}

interface ActionsProps {
  hasSource: boolean;
  isBusy: boolean;
  isWaiting: boolean;
  result: Result | null;
  isChanged: boolean;
  apiUrl: string;
  onPick: () => void;
  onConvert: () => void;
  onReset: () => void;
}

const MAIN = "bg-red text-white hover:bg-red-deep";
const SECOND = "border-2 border-ink hover:bg-white";

function Actions(props: ActionsProps) {
  const { hasSource, isBusy, isWaiting, result, isChanged } = props;
  const button = "h-11.5 flex-1 cursor-pointer px-2";
  if (!hasSource) {
    return (
      <button
        type="button"
        onClick={props.onPick}
        className={`h-11.5 w-full cursor-pointer text-[17px] font-semibold ${MAIN}`}
      >
        Choose an image
      </button>
    );
  }

  /** Links last 15 minutes, so a page left open needs a new one. */
  async function download({ job, finishedAt }: Result) {
    let url = job.output?.url;
    if (Date.now() - finishedAt > LINK_FRESH_MS) {
      url = (await fetchJob(props.apiUrl, job.id).catch(() => null))?.output?.url ?? url;
    }
    if (url) window.location.assign(url);
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 font-semibold side:flex-nowrap whitespace-nowrap">
      {isBusy ? (
        <button type="button" disabled className="h-11.5 flex-1 bg-white px-2 text-soft">
          {isWaiting ? "Waiting for the server" : "Converting"}
        </button>
      ) : (
        <>
          {result && (
            <button
              type="button"
              onClick={() => download(result)}
              className={`${button} ${isChanged ? SECOND : MAIN}`}
            >
              Download
            </button>
          )}
          {/* Once the settings change, converting is the next thing to do. */}
          <button
            type="button"
            onClick={props.onConvert}
            className={`${button} ${isChanged || !result ? MAIN : SECOND}`}
          >
            {isChanged ? "Convert" : result?.seconds === null ? "Convert it live" : "Convert again"}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={props.onReset}
        className="h-11 basis-full cursor-pointer underline underline-offset-3 hover:decoration-2 side:basis-auto side:pl-1 side:text-[15px]"
      >
        Choose another image
      </button>
    </div>
  );
}

function DropHere({ options }: { options: Options }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-30 bg-white p-4">
      <div className="flex h-full flex-col items-center justify-center gap-3.5 border-5 border-dashed border-ink p-5 text-center text-xl leading-7">
        <p className="text-[42px] leading-none font-semibold tracking-[-0.03em] side:text-[84px]">
          Drop to convert
        </p>
        <p>
          It becomes a {FORMAT_NAMES[options.format]}, up to {options.width} px wide.
          <br />
          JPEG, PNG, WebP or AVIF, up to 5&nbsp;MB.
        </p>
      </div>
    </div>
  );
}

function announce(run: Run, result: Result | null): string {
  if (run.phase === "uploading") return "Uploading";
  if (run.phase === "working") {
    return run.job.status === "queued" ? "Waiting in the queue" : "Processing";
  }
  if (run.phase === "done" && result?.job.output) {
    return `Done. ${describeChange(result.job.input.bytes, result.job.output.bytes)}.`;
  }
  return "";
}
