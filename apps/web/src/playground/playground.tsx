"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Compare } from "./compare.tsx";
import { Controls } from "./controls.tsx";
import { CurlCommand } from "./curl-command.tsx";
import { DEFAULT_OPTIONS, describeChange, toCurl, type Options } from "./options.ts";
import { Sizes, Steps } from "./results.tsx";
import { loadSample, SAMPLES, type Sample } from "./samples.ts";
import { usePlayground, type Run } from "./use-playground.ts";

const GITHUB_URL = "https://github.com/codewithsupra/image-api";

export function Playground({ apiUrl }: { apiUrl: string }) {
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS);
  const [isDragging, setIsDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { source, run, isWaking, choose, convert, setRun } = usePlayground(apiUrl);

  const isBusy = run.phase === "uploading" || run.phase === "working";
  const pickFile = () => fileInput.current?.click();

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // So choosing the same file again still counts.
    if (file) choose(file, options);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) choose(file, options);
  }

  async function chooseSample(sample: Sample) {
    try {
      choose(await loadSample(sample), options);
    } catch {
      setRun({ phase: "error", message: "The sample could not be loaded. Try another one." });
    }
  }

  return (
    <div
      className="mx-auto flex min-h-dvh max-w-[110rem] flex-col px-4 sm:px-6 lg:h-dvh lg:min-h-[41rem] lg:px-8"
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="flex h-14 shrink-0 items-center justify-between">
        <span className="text-lg font-semibold">Image API</span>
        <a href={GITHUB_URL} className="py-2 underline underline-offset-4 hover:decoration-2">
          Code on GitHub
        </a>
      </header>

      <main className="grid flex-1 gap-6 pb-6 lg:min-h-0 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[23rem_minmax(0,1fr)] xl:gap-10">
        {/* On phones this column splits, so the image comes before the settings. */}
        <div className="contents lg:flex lg:min-h-0 lg:flex-col lg:gap-6">
          <div className="order-1">
            <h1 className="max-w-[22ch] text-3xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-4xl lg:text-[2rem] xl:text-4xl">
              Resize, compress and convert images with one API call
            </h1>
            <p className="mt-3 text-muted">
              Try it with your own image or a sample. No account needed.
            </p>
          </div>

          <form
            className="order-3 flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (source) void convert(source.file, options);
              else pickFile();
            }}
          >
            <Controls options={options} onChange={setOptions} />
            <button
              type="submit"
              disabled={isBusy}
              className="h-12 cursor-pointer rounded-lg bg-wheat text-lg font-semibold hover:bg-wheat-deep disabled:cursor-default disabled:bg-mist disabled:text-muted"
            >
              {isBusy ? "Converting" : source ? "Convert again" : "Choose an image"}
            </button>
          </form>
        </div>

        <div className="order-2 flex min-w-0 flex-col gap-4 lg:min-h-0">
          <section
            aria-label="Image"
            className={`relative flex flex-1 flex-col rounded-xl bg-mist outline-offset-[-3px] lg:min-h-0 ${isDragging ? "outline-3 outline-wheat-deep outline-dashed" : ""}`}
          >
            {source ? (
              <div className="flex flex-col gap-3 p-3 sm:p-4 lg:min-h-0 lg:flex-1 lg:flex-row">
                <div className="h-[62vw] max-h-[60vh] lg:h-auto lg:max-h-none lg:min-w-0 lg:flex-1">
                  <Compare
                    before={source.previewUrl}
                    after={run.phase === "done" ? (run.job.output?.url ?? null) : null}
                    ratio={run.phase === "done" ? run.job.input.width / run.job.input.height : null}
                    isBusy={isBusy}
                  />
                </div>
                {/* Beside the image on laptops, where height is scarce. */}
                <div className="grid grid-cols-4 gap-2 sm:flex lg:flex-col">
                  {SAMPLES.map((sample) => (
                    <button
                      key={sample.file}
                      type="button"
                      onClick={() => chooseSample(sample)}
                      aria-label={`Try the sample ${sample.name}`}
                      title={sample.name}
                      className="h-11 cursor-pointer overflow-hidden rounded-sm hover:opacity-80 sm:w-16"
                    >
                      <img src={sample.thumb} alt="" className="size-full object-cover" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={pickFile}
                    title="Choose another image"
                    aria-label="Choose another image"
                    className="flex h-11 cursor-pointer items-center justify-center rounded-sm border-2 border-ink hover:bg-white sm:w-16"
                  >
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.25" />
                    </svg>
                  </button>
                </div>
              </div>
            ) : (
              <EmptyStage onPick={pickFile} onSample={chooseSample} />
            )}
          </section>

          <Status run={run} isWaking={isWaking} />
          {run.phase === "done" && (
            <Sizes key={run.job.id} job={run.job} apiUrl={apiUrl} finishedAt={run.finishedAt} />
          )}
          <CurlCommand command={toCurl(apiUrl, source?.file.name ?? "photo.jpg", options)} />
        </div>
      </main>

      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        onChange={onFileChange}
        aria-label="Image file"
        tabIndex={-1}
        className="sr-only"
      />
    </div>
  );
}

function EmptyStage(props: { onPick: () => void; onSample: (sample: Sample) => void }) {
  return (
    <div className="flex flex-1 flex-col justify-center gap-6 p-4 sm:p-6 lg:p-8">
      <p className="text-center text-xl">
        <span className="hidden lg:inline">Drop an image anywhere, or </span>
        <button
          type="button"
          onClick={props.onPick}
          className="cursor-pointer font-semibold underline underline-offset-4 hover:decoration-2"
        >
          <span className="lg:hidden">Choose an image</span>
          <span className="hidden lg:inline">choose one</span>
        </button>
        <span className="lg:hidden"> or try a sample</span>
      </p>
      <ul className="mx-auto grid w-full max-w-4xl grid-cols-3 gap-3 sm:gap-4">
        {SAMPLES.map((sample) => (
          <li key={sample.file}>
            <button
              type="button"
              onClick={() => props.onSample(sample)}
              className="group block w-full cursor-pointer text-left"
            >
              <img
                src={sample.thumb}
                alt=""
                className="aspect-4/3 w-full rounded-sm object-cover transition-transform duration-200 group-hover:-translate-y-1"
              />
              <span className="mt-2 block text-sm leading-snug sm:text-base">{sample.name}</span>
              <span className="block text-sm text-muted">{sample.type}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Status({ run, isWaking }: { run: Run; isWaking: boolean }) {
  return (
    <div>
      {isWaking && (
        <p role="status" className="mb-3 rounded-lg bg-mist px-4 py-3">
          <strong className="font-semibold">Waking up the server.</strong> It sleeps when nobody is
          using it, and takes about a minute to start.{" "}
          {run.phase === "uploading" && "Your image will be converted as soon as it is ready."}
        </p>
      )}
      {run.phase === "error" ? (
        <p role="alert" className="rounded-lg border-2 border-alarm px-4 py-3 text-alarm">
          {run.message}
        </p>
      ) : (
        <Steps run={run} />
      )}
      <p className="sr-only" aria-live="polite">
        {announce(run)}
      </p>
    </div>
  );
}

function announce(run: Run): string {
  if (run.phase === "uploading") return "Uploading";
  if (run.phase === "working") {
    return run.job.status === "queued" ? "Waiting in the queue" : "Processing";
  }
  if (run.phase === "done" && run.job.output) {
    return `Done. ${describeChange(run.job.input.bytes, run.job.output.bytes)}.`;
  }
  return "";
}
