import { afterAll, expect, test } from "vitest";
import { createStorage, storageEnvSchema } from "./index.ts";

const storage = createStorage(
  storageEnvSchema.parse({ ...process.env, S3_BUCKET: process.env.TEST_S3_BUCKET }),
);
afterAll(() => storage.close());

const key = `storage-test/${crypto.randomUUID()}`;

test("stores a file and serves it through a signed link", async () => {
  await storage.put(key, Buffer.from("hello"), "image/png");
  expect((await storage.get(key)).toString()).toBe("hello");

  const response = await fetch(await storage.downloadUrl(key, "photo.png"));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("hello");
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("content-disposition")).toContain("photo.png");
});

test("rejects links that are unsigned, altered or expired", async () => {
  await storage.put(key, Buffer.from("hello"), "image/png");
  const url = new URL(await storage.downloadUrl(key, "photo.png"));
  expect((await fetch(url.origin + url.pathname)).status).toBe(403);

  const altered = new URL(url);
  altered.searchParams.set("X-Amz-Expires", "86400");
  expect((await fetch(altered)).status).toBe(403);

  const shortLived = await storage.downloadUrl(key, "photo.png", 1);
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  expect((await fetch(shortLived)).status).toBe(403);
});
