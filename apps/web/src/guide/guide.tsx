import {
  IMAGE_FORMATS,
  MAX_AVIF_PIXELS,
  MAX_FILE_BYTES,
  MAX_INPUT_PIXELS,
  MAX_OUTPUT_SIDE,
} from "@image-api/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { CurlCommand } from "../curl-command.tsx";
import { FEEDBACK_URL, GITHUB_URL } from "../links.ts";
import {
  checkCredits,
  checkJob,
  convertSample,
  fromNode,
  SAVE_KEY,
  sendFile,
  sendSafely,
} from "./commands.ts";
import { JOB_ERRORS, REQUEST_ERRORS } from "./errors.ts";

const LINK = "underline hover:decoration-2";
const SECTIONS = [
  ["start", "Your first image"],
  ["send", "Send your own image"],
  ["result", "Get the result"],
  ["code", "From Node.js"],
  ["options", "Options"],
  ["limits", "Limits and credits"],
  ["repeat", "Resend safely"],
  ["errors", "Errors"],
] as const;
type SectionId = (typeof SECTIONS)[number][0];

const RESULT = `{
  "id": "3b77ecac-9997-4fe5-b882-c03f13e850a5",
  "status": "completed",
  "options": { "width": 1200, "fit": "inside", "format": "webp" },
  "input": { "format": "png", "bytes": 3650757, "width": 1500, "height": 1008 },
  "output": {
    "format": "webp",
    "bytes": 210162,
    "width": 1200,
    "height": 806,
    "expired": false,
    "expiresAt": "2027-01-06T07:40:05.500Z",
    "url": "https://..."
  },
  "error": null,
  "createdAt": "2026-12-30T07:40:03.900Z"
}`;

const megabytes = MAX_FILE_BYTES / 1024 / 1024;
const megapixels = (pixels: number) => pixels / 1_000_000;

export function Guide({ apiUrl }: { apiUrl: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex min-h-13 flex-wrap items-center justify-between gap-x-5 px-4 text-[17px] mid:min-h-15 mid:px-6 side:px-6 side:pt-1">
        <Link href="/" className="py-2.5 font-bold hover:underline">
          Image API
        </Link>
        <nav aria-label="Website" className="flex gap-x-4 mid:gap-x-5">
          <Link href="/" className={`py-2.5 ${LINK}`}>
            Playground
          </Link>
          <Link href="/dashboard" className={`py-2.5 ${LINK}`}>
            <span className="sr-only mid:not-sr-only side:not-sr-only">Get an </span>API key
          </Link>
          <a href={GITHUB_URL} className={`py-2.5 ${LINK}`}>
            <span className="sr-only mid:not-sr-only side:not-sr-only">Code on </span>GitHub
          </a>
        </nav>
      </header>
      <div className="px-4 pt-2 pb-16 mid:px-6 side:grid side:grid-cols-[13rem_minmax(0,48rem)] side:gap-x-14 side:px-6 side:pt-3">
        <h1 className="text-4xl leading-[1.06] font-semibold tracking-[-0.025em] text-balance side:col-span-2 side:text-[46px]">
          Convert images from your own code
        </h1>
        <nav
          aria-label="On this page"
          className="mt-5 side:sticky side:top-6 side:mt-9 side:self-start"
        >
          <ul className="flex flex-wrap gap-x-5 text-[17px] leading-6 side:flex-col">
            {SECTIONS.map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`} className={`block py-2.5 side:py-1.5 ${LINK}`}>
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main className="mt-7 flex min-w-0 flex-col gap-14 text-[17px] leading-[25px] side:mt-9">
          <Section id="start">
            <ol className="flex list-decimal flex-col gap-6 pl-5.5 marker:font-semibold">
              <li>
                <p>
                  Sign in to the{" "}
                  <Link href="/dashboard" className={LINK}>
                    dashboard
                  </Link>{" "}
                  with GitHub and create an API key. It’s free.
                </p>
              </li>
              <li>
                <p className="mb-3">Save the key in your terminal:</p>
                <CurlCommand hasLines command={SAVE_KEY} label="Save your key" />
              </li>
              <li>
                <p className="mb-3">
                  Convert The Great Wave. You don’t need a picture of your own.
                </p>
                <CurlCommand
                  hasLines
                  command={convertSample(apiUrl)}
                  label="Convert a sample image"
                />
              </li>
            </ol>
            <p>
              Open the <Code>url</Code> inside <Code>output</Code> to see your image. The free
              server sleeps when nobody is using it, so the first request can take about a minute.
            </p>
          </Section>

          <Section id="send">
            <p>Send a file from your computer:</p>
            <CurlCommand hasLines command={sendFile(apiUrl)} label="Send a file" />
            <p>
              Or send a public web address as JSON, like the first example. Both answer straight
              away with a job, and the work happens in the background.
            </p>
          </Section>

          <Section id="result">
            <p>
              Ask for the job with the <Code>id</Code> you got, about once a second:
            </p>
            <CurlCommand hasLines command={checkJob(apiUrl)} label="Check a job" />
            <Rows
              rows={[
                ["queued", "Waiting for its turn, or for another attempt."],
                ["processing", "Being converted."],
                ["completed", "Done. The image is in output."],
                ["failed", "It didn’t work. The reason is in error, and your credit is back."],
              ]}
            />
            <p>A finished job looks like this:</p>
            <pre
              tabIndex={0}
              aria-label="Example of a finished job"
              className="overflow-x-auto bg-white p-4 font-mono text-[13px] leading-5"
            >
              {RESULT}
            </pre>
            <p>
              The download link works for 15 minutes. Ask for the job again to get a new one. To
              skip checking, add{" "}
              <span className="whitespace-nowrap">
                <Code>?wait=true</Code>
              </span>{" "}
              when you send the image. If it isn’t finished within 10 seconds, you get the
              unfinished job and can check back.
            </p>
          </Section>

          <Section id="code">
            <p>
              Save this as <Code>convert.mjs</Code> next to a <Code>photo.jpg</Code>, then run{" "}
              <Code>KEY=YOUR_API_KEY node convert.mjs</Code>. It needs no packages.
            </p>
            <CurlCommand hasLines command={fromNode(apiUrl)} label="Convert a file with Node.js" />
          </Section>

          <Section id="options">
            <p>All of them are optional. Send them as form fields, or in the JSON.</p>
            <Rows
              rows={[
                [
                  "width, height",
                  `1 to ${MAX_OUTPUT_SIDE} pixels. Left out, the image keeps its size. Images are never enlarged.`,
                ],
                [
                  "fit",
                  "inside keeps the whole image and its proportions, and is the default. cover crops to fill the size. contain adds padding. The last two need both width and height.",
                ],
                ["format", `${IMAGE_FORMATS.join(", ")}. Left out, it stays the same.`],
                [
                  "quality",
                  "1 to 100. Left out, it is 80, or 50 for AVIF. A PNG stays lossless unless you set it, which reduces it to 256 colours.",
                ],
              ]}
            />
            <p>
              Hidden details such as the camera and location are removed. Animated images keep only
              their first frame.
            </p>
          </Section>

          <Section id="limits">
            <Rows
              rows={[
                ["File", `Up to ${megabytes} MB and ${megapixels(MAX_INPUT_PIXELS)} megapixels.`],
                [
                  "AVIF",
                  `Up to ${megapixels(MAX_AVIF_PIXELS)} megapixels, both in and out, because it needs far more memory.`,
                ],
                ["Speed", "60 images a minute for each account."],
                ["Each day", "1,000 images for all accounts together, as this is a free demo."],
                ["Storage", "Originals are deleted after 24 hours and results after 7 days."],
              ]}
            />
            <p>
              A free account gets 100 credits a month. Each image costs one, and you get it back if
              the job fails. See what you have left:
            </p>
            <CurlCommand hasLines command={checkCredits(apiUrl)} label="Check your credits" />
          </Section>

          <Section id="repeat">
            <p>
              If your connection drops, you can’t tell whether the image arrived. Give the request
              an <Code>Idempotency-Key</Code> of your own. Sending it again with the same key
              returns the same job, and never charges twice.
            </p>
            <CurlCommand
              hasLines
              command={sendSafely(apiUrl)}
              label="Send a request that is safe to repeat"
            />
            <p>If that job failed, use a new key to try again.</p>
          </Section>

          <Section id="errors">
            <p>
              Every error looks like{" "}
              <Code>{'{ "error": { "code": "...", "message": "..." } }'}</Code>. Use the{" "}
              <Code>code</Code> in your program, and read the <Code>message</Code> yourself.
            </p>
            <Rows
              rows={REQUEST_ERRORS.map(({ status, code, fix }) => [code, `${status}. ${fix}`])}
            />
            <h3 className="mt-3 text-xl leading-7 font-semibold">
              Problems found while converting
            </h3>
            <p>
              Here the request itself worked. The job ends as <Code>failed</Code>, with one of these
              in its <Code>error</Code>:
            </p>
            <Rows rows={JOB_ERRORS.map(({ code, fix }) => [code, fix])} />
            <p>
              Stuck, or found a problem?{" "}
              <a href={FEEDBACK_URL} className={LINK}>
                Tell me on GitHub
              </a>
              .
            </p>
          </Section>
        </main>
      </div>
    </div>
  );
}

function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const title = SECTIONS.find(([key]) => key === id)?.[1];
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="scroll-mt-6 text-[28px] leading-8 font-semibold tracking-[-0.015em]">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Code = ({ children }: { children: string }) => (
  <code className="bg-white px-1 py-0.5 font-mono text-[14px] [box-decoration-break:clone]">
    {children}
  </code>
);

/** Names on the left and what they mean on the right, or stacked on phones. */
function Rows({ rows }: { rows: [name: string, meaning: string][] }) {
  return (
    <dl className="border-t-2 border-ink">
      {rows.map(([name, meaning]) => (
        <div
          key={name}
          className="border-b border-dash/50 py-2.5 mid:grid mid:grid-cols-[14rem_1fr] mid:gap-x-5 side:grid side:grid-cols-[14rem_1fr] side:gap-x-5"
        >
          <dt className="font-mono text-[14px] leading-[25px]">{name}</dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
