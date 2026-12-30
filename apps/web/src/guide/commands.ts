import { SAMPLE_URL } from "../dashboard/command.ts";

export const SAVE_KEY = "KEY=YOUR_API_KEY";

/** Waits for the result, so the very first command ends with a finished image. */
export const convertSample = (apiUrl: string) =>
  `curl "${apiUrl}/v1/jobs?wait=true" \\
  -H "Authorization: Bearer $KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify({ url: SAMPLE_URL, width: 1200, format: "webp" })}'`;

export const sendFile = (apiUrl: string) =>
  `curl ${apiUrl}/v1/jobs \\
  -H "Authorization: Bearer $KEY" \\
  -F file=@photo.jpg -F width=800 -F format=webp`;

export const checkJob = (apiUrl: string) =>
  `curl ${apiUrl}/v1/jobs/JOB_ID \\
  -H "Authorization: Bearer $KEY"`;

export const checkCredits = (apiUrl: string) =>
  `curl ${apiUrl}/v1/account \\
  -H "Authorization: Bearer $KEY"`;

export const sendSafely = (apiUrl: string) =>
  `curl ${apiUrl}/v1/jobs \\
  -H "Authorization: Bearer $KEY" \\
  -H "Idempotency-Key: order-1042" \\
  -F file=@photo.jpg -F width=800`;

export const fromNode = (apiUrl: string) => `import { openAsBlob } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const headers = { Authorization: \`Bearer \${process.env.KEY}\` };

async function call(path, options) {
  const response = await fetch("${apiUrl}" + path, { headers, ...options });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error.message);
  return body;
}

const body = new FormData();
body.append("file", await openAsBlob("photo.jpg"), "photo.jpg");
body.append("width", "800");
body.append("format", "webp");

let job = await call("/v1/jobs", { method: "POST", body });
while (job.status === "queued" || job.status === "processing") {
  await sleep(1000);
  job = await call("/v1/jobs/" + job.id);
}
console.log(job.output?.url ?? job.error.message);`;
