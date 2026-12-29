import { makeTestImage } from "@image-api/images/testing";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { connectServices } from "../../../../tests/services.ts";
import { ApiError } from "../errors.ts";

const services = await connectServices();
const photo = await makeTestImage(200, 100);
const download = vi.fn<(url: string) => Promise<Buffer>>();
const app = await services.buildApp({ download });

beforeEach(() => download.mockReset().mockResolvedValue(photo));
afterAll(() => services.close());

const url = "https://example.com/photo.jpg";
const submit = (body: object, headers = {}) =>
  app.inject({ method: "POST", url: "/v1/jobs", payload: body, headers });

test("creates a job from an image address", async () => {
  const response = await submit({ url, width: 50, format: "webp" });
  expect(response.statusCode).toBe(202);
  expect(download).toHaveBeenCalledExactlyOnceWith(url);
  const job = response.json();
  expect(job).toMatchObject({
    options: { width: 50, format: "webp" },
    input: { format: "jpeg", bytes: photo.length, width: 200, height: 100 },
  });
  const { inputKey } = await services.getJob(job.id);
  expect(await services.storage.get(inputKey)).toEqual(photo);
});

test("a failed download or a page that is not an image costs nothing", async () => {
  const before = await services.getBalance();
  download.mockRejectedValueOnce(new ApiError(422, "url_unreachable", "Nope"));
  expect((await submit({ url })).json().error.code).toBe("url_unreachable");
  download.mockResolvedValueOnce(Buffer.from("<html>"));
  expect((await submit({ url })).json().error.code).toBe("unsupported_type");
  expect(await services.getBalance()).toBe(before);
});

test("checks options and credits before downloading anything", async () => {
  expect((await submit({ url, width: 0 })).statusCode).toBe(400);
  const broke = await services.buildApp({ download, accountId: await services.createAccount(0) });
  const response = await broke.inject({ method: "POST", url: "/v1/jobs", payload: { url } });
  expect(response.statusCode).toBe(402);
  expect(download).not.toHaveBeenCalled();
});

test("resending with the same key does not download again", async () => {
  const headers = { "idempotency-key": "remote-key" };
  const first = await submit({ url }, headers);
  const second = await submit({ url }, headers);
  expect(second.json().id).toBe(first.json().id);
  expect(download).toHaveBeenCalledTimes(1);

  const other = await submit({ url: `${url}?other` }, headers);
  expect(other.statusCode).toBe(409);
});

test("the real downloader is connected and blocks internal addresses", async () => {
  const real = await services.buildApp();
  const response = await real.inject({
    method: "POST",
    url: "/v1/jobs",
    payload: { url: "http://169.254.169.254/latest/meta-data/" },
  });
  expect(response.statusCode).toBe(422);
  expect(response.json().error.code).toBe("url_unreachable");
  expect(response.body).not.toContain("Blocked");
});
