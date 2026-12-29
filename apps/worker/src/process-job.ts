import type { Database, Job } from "@image-api/db";
import { ImageError, processImage } from "@image-api/images";
import { enqueueJob, type ImageQueue } from "@image-api/queue";
import { MAX_ATTEMPTS, RETRY_DELAYS_MS, type ImageJobPayload } from "@image-api/shared";
import type { Storage } from "@image-api/storage";
import type { Logger } from "pino";
import { claimAttempt, endAttempt, INTERNAL_ERROR } from "./attempts.ts";

export interface WorkerServices {
  db: Database;
  queue: ImageQueue;
  storage: Storage;
  log: Logger;
}

export async function processJob(services: WorkerServices, payload: ImageJobPayload) {
  const { db, queue } = services;
  const log = services.log.child({ ...payload });

  const job = await claimAttempt(db, payload);
  if (!job) {
    log.info("skipped: this attempt was already handled");
    return;
  }

  try {
    const result = await transform(services.storage, job);
    const saved = await endAttempt(db, payload, {
      status: "completed",
      finishedAt: new Date(),
      ...result,
    });
    if (saved) log.info("job completed");
    else log.warn("result ignored: a newer attempt has taken over");
  } catch (error) {
    if (error instanceof ImageError) {
      // The image is at fault, so trying again would not help.
      await endAttempt(db, payload, {
        status: "failed",
        finishedAt: new Date(),
        errorCode: error.code,
        errorMessage: error.message,
      });
      log.info({ code: error.code }, "job failed: problem with the image");
      return;
    }

    if (payload.attempt >= MAX_ATTEMPTS) {
      await endAttempt(db, payload, {
        status: "failed",
        finishedAt: new Date(),
        ...INTERNAL_ERROR,
      });
      log.error({ err: error }, "job failed: out of attempts");
      return;
    }

    log.warn({ err: error }, "attempt failed, will retry");
    if (await endAttempt(db, payload, { status: "queued", queuedAt: null })) {
      await enqueueJob(db, queue, job, RETRY_DELAYS_MS[payload.attempt - 1]);
    }
  }
}

async function transform(storage: Storage, job: Job) {
  const input = await storage.get(job.inputKey);
  const output = await processImage(input, job.options);

  // Every attempt writes the same file, so repeating one is harmless.
  const outputKey = `outputs/${job.id}.${output.format}`;
  await storage.put(outputKey, output.data, `image/${output.format}`);

  return {
    outputKey,
    outputFormat: output.format,
    outputBytes: output.data.length,
    outputWidth: output.width,
    outputHeight: output.height,
  };
}
