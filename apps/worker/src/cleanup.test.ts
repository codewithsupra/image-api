import { jobs } from "@image-api/db";
import { makeTestImage } from "@image-api/images/testing";
import { INPUT_RETENTION_MS, OUTPUT_RETENTION_MS } from "@image-api/shared";
import { afterAll, expect, test } from "vitest";
import { connectServices } from "../../../tests/services.ts";
import { deleteExpiredFiles } from "./cleanup.ts";
import { processJob } from "./process-job.ts";

const services = await connectServices();
const app = await services.buildApp();
afterAll(() => services.close());

const inFuture = (ms: number) => new Date(Date.now() + ms + 1_000);

test("deletes originals after a day and results after a week, but keeps the job", async () => {
  const image = await makeTestImage(50, 50);
  const { id, inputKey } = await services.submitJob(image);
  const unfinished = await services.submitJob(image);
  await processJob(services, { jobId: id, attempt: 1 });
  const outputKey = (await services.getJob(id)).outputKey!;

  expect(await deleteExpiredFiles(services)).toEqual({ inputs: 0, outputs: 0 });

  const dayLater = inFuture(INPUT_RETENTION_MS);
  expect(await deleteExpiredFiles(services, dayLater)).toEqual({ inputs: 1, outputs: 0 });
  await expect(services.storage.get(inputKey)).rejects.toThrow();
  await services.storage.get(outputKey);

  const weekLater = inFuture(OUTPUT_RETENTION_MS);
  expect(await deleteExpiredFiles(services, weekLater)).toEqual({ inputs: 0, outputs: 1 });
  await expect(services.storage.get(outputKey)).rejects.toThrow();
  await services.storage.get(unfinished.inputKey); // Still needed.

  const response = (await app.inject(`/v1/jobs/${id}`)).json();
  expect(response).toMatchObject({ status: "completed", output: { expired: true, url: null } });
});

test("works through more files than fit in one batch", async () => {
  await services.db.insert(jobs).values(
    Array.from({ length: 150 }, (_, i) => ({
      accountId: services.accountId,
      inputKey: `cleanup-test/${i}`,
      options: { fit: "inside" as const },
      inputFormat: "jpeg" as const,
      inputBytes: 1,
      inputWidth: 1,
      inputHeight: 1,
      status: "failed" as const,
      finishedAt: new Date(),
    })),
  );
  const result = await deleteExpiredFiles(services, inFuture(INPUT_RETENTION_MS));
  expect(result).toEqual({ inputs: 150, outputs: 0 });
});
