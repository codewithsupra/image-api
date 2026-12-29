import { inspectImage } from "@image-api/images";
import { makeTestImage } from "@image-api/images/testing";
import { IMAGE_FORMATS } from "@image-api/shared";
import { afterAll, expect, test } from "vitest";
import { createImageWorker } from "../apps/worker/src/worker.ts";
import { connectServices, uploadForm } from "./services.ts";

const services = await connectServices();
const app = await services.buildApp();
const worker = createImageWorker({ ...services, connection: services.redis });

afterAll(async () => {
  await worker.close();
  await services.close();
});

async function submitAndWait(file: Buffer, fields: Record<string, string>) {
  const submitted = await app.inject({
    method: "POST",
    url: "/v1/jobs",
    payload: uploadForm(file, fields),
  });
  expect(submitted.statusCode).toBe(202);
  return waitForJob(submitted.json().id);
}

async function waitForJob(id: string) {
  for (;;) {
    const job = (await app.inject(`/v1/jobs/${id}`)).json();
    if (job.status === "completed" || job.status === "failed") return job;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

test.each(IMAGE_FORMATS)("an uploaded photo can be downloaded as %s", async (format) => {
  const job = await submitAndWait(await makeTestImage(400, 200), { width: "100", format });
  expect(job).toMatchObject({
    status: "completed",
    output: { format, width: 100, height: 50 },
    error: null,
  });

  const download = await fetch(job.output.url);
  expect(download.headers.get("content-type")).toBe(`image/${format}`);
  const file = Buffer.from(await download.arrayBuffer());
  expect(file.length).toBe(job.output.bytes);
  expect(await inspectImage(file)).toEqual({ format, width: 100, height: 50 });
});

test("a damaged photo fails with a clear reason", async () => {
  const photo = await makeTestImage(400, 400);
  const job = await submitAndWait(photo.subarray(0, photo.length / 2), { format: "webp" });
  expect(job).toMatchObject({
    status: "failed",
    output: null,
    error: { code: "corrupt_image", message: "The image is damaged and could not be read." },
  });
});

test("a storage problem fails the job without exposing details", async () => {
  const submitted = await app.inject({
    method: "POST",
    url: "/v1/jobs",
    payload: uploadForm(await makeTestImage(20, 20)),
  });
  // Handled by the shared worker first; run it again with storage broken.
  const { id } = await waitForJob(submitted.json().id);
  const { processJob } = await import("../apps/worker/src/process-job.ts");
  const storage = { ...services.storage, get: () => Promise.reject(new Error("secret address")) };
  await expect(processJob({ db: services.db, storage }, id)).rejects.toThrow("secret address");

  const response = await app.inject(`/v1/jobs/${id}`);
  expect(response.json()).toMatchObject({ status: "failed", error: { code: "internal_error" } });
  expect(response.body).not.toContain("secret");
});
