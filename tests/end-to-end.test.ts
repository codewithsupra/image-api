import { inspectImage } from "@image-api/images";
import { makeTestImage } from "@image-api/images/testing";
import { IMAGE_FORMATS } from "@image-api/shared";
import { afterAll, expect, test } from "vitest";
import { createImageWorker } from "../apps/worker/src/worker.ts";
import { connectServices, isFinished, uploadForm } from "./services.ts";

const services = await connectServices();
const app = await services.buildApp();
const worker = createImageWorker(services, services.redis, services.prefix);

afterAll(async () => {
  await worker.close();
  await services.close();
});

const submit = (file: Buffer, fields: Record<string, string>, url = "/v1/jobs") =>
  app.inject({ method: "POST", url, payload: uploadForm(file, fields) });

async function submitAndPoll(file: Buffer, fields: Record<string, string>) {
  const submitted = await submit(file, fields);
  expect(submitted.statusCode).toBe(202);
  const { id } = submitted.json();
  await services.waitFor(id, isFinished);
  return (await app.inject(`/v1/jobs/${id}`)).json();
}

test.each(IMAGE_FORMATS)("an uploaded photo can be downloaded as %s", async (format) => {
  const job = await submitAndPoll(await makeTestImage(400, 200), { width: "100", format });
  expect(job).toMatchObject({
    status: "completed",
    output: { format, width: 100, height: 50, expired: false },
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
  const job = await submitAndPoll(photo.subarray(0, photo.length / 2), { format: "webp" });
  expect(job).toMatchObject({
    status: "failed",
    output: null,
    error: { code: "corrupt_image", message: "The image is damaged and could not be read." },
  });
});

test("?wait=true returns the finished job in one request", async () => {
  const response = await submit(
    await makeTestImage(200, 100),
    { width: "50" },
    "/v1/jobs?wait=true",
  );
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ status: "completed", output: { width: 50 } });
});
