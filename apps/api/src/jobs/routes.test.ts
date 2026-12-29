import { randomUUID } from "node:crypto";
import { makeTestImage } from "@image-api/images/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connectServices, uploadForm } from "../../../../tests/services.ts";

const services = await connectServices();
const app = await services.buildApp();
let photo: Buffer;

beforeAll(async () => {
  photo = await makeTestImage(200, 100);
});
afterAll(() => services.close());

const submit = (form: FormData) => app.inject({ method: "POST", url: "/v1/jobs", payload: form });

test("accepts an image and queues a job for it", async () => {
  const response = await submit(uploadForm(photo, { width: "100", format: "webp" }));
  expect(response.statusCode).toBe(202);

  const job = response.json();
  expect(job).toEqual({
    id: expect.any(String),
    status: "queued",
    options: { width: 100, fit: "inside", format: "webp" },
    input: { format: "jpeg", bytes: photo.length, width: 200, height: 100 },
    output: null,
    error: null,
    createdAt: expect.any(String),
  });
  expect((await services.queue.getJob(job.id))?.data).toEqual({ jobId: job.id });
  expect((await app.inject(`/v1/jobs/${job.id}`)).json()).toEqual(job);
});

test.each([
  ["a width of zero", { width: "0" }, "width"],
  ["a width over the limit", { width: "4097" }, "width"],
  ["a width that is not a number", { width: "wide" }, "width"],
  ["an unknown format", { format: "gif" }, "format"],
  ["a quality over 100", { quality: "101" }, "quality"],
  ["cover without a height", { width: "50", fit: "cover" }, "fit"],
  ["a misspelled option", { widht: "50" }, "widht"],
])("rejects %s and names it", async (_name, fields, mention) => {
  const response = await submit(uploadForm(photo, fields));
  expect(response.statusCode).toBe(400);
  expect(response.json().error).toMatchObject({
    code: "invalid_options",
    message: expect.stringContaining(mention),
  });
});

test("rejects a request without a file", async () => {
  const noFile = await submit(uploadForm(null, { width: "50" }));
  expect(noFile.statusCode).toBe(400);
  expect(noFile.json().error.code).toBe("missing_file");

  const json = await app.inject({ method: "POST", url: "/v1/jobs", payload: { width: 50 } });
  expect(json.statusCode).toBe(400);
  expect(json.json().error.code).toBe("missing_file");
});

test("rejects a text file named photo.jpg", async () => {
  const response = await submit(uploadForm(Buffer.from("just text")));
  expect(response.statusCode).toBe(415);
  expect(response.json().error.code).toBe("unsupported_type");
});

test("rejects files over 10 MB", async () => {
  const response = await submit(uploadForm(Buffer.alloc(10 * 1024 * 1024 + 1)));
  expect(response.statusCode).toBe(413);
  expect(response.json().error.code).toBe("file_too_large");
});

test("returns 404 for unknown and malformed job IDs", async () => {
  for (const id of [randomUUID(), "not-an-id"]) {
    const response = await app.inject(`/v1/jobs/${id}`);
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("job_not_found");
  }
});

test("hides internal details when something breaks", async () => {
  const broken = await services.buildApp({
    storage: {
      ...services.storage,
      put: () => Promise.reject(new Error("secret storage address")),
    },
  });
  const response = await broken.inject({
    method: "POST",
    url: "/v1/jobs",
    payload: uploadForm(photo),
  });
  expect(response.statusCode).toBe(500);
  expect(response.json().error.code).toBe("internal_error");
  expect(response.body).not.toContain("secret");
});
