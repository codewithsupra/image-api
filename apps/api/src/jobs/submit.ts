import { randomUUID } from "node:crypto";
import {
  createJob,
  findJobByKey,
  getAccount,
  InsufficientCreditsError,
  type Database,
  type Job,
} from "@image-api/db";
import { inspectImage, type ImageInfo } from "@image-api/images";
import type { Storage } from "@image-api/storage";
import type { FastifyBaseLogger } from "fastify";
import { ApiError } from "../errors.ts";
import type { Download } from "../remote/download.ts";
import { hashUpload } from "./idempotency.ts";
import type { Upload } from "./upload.ts";

interface SubmitServices {
  db: Database;
  storage: Storage;
  download: Download;
  log: FastifyBaseLogger;
}

interface Submission {
  accountId: string;
  upload: Upload;
  idempotencyKey: string | null;
  /** Throws if this image is not acceptable, before anything is stored. */
  checkImage?: (image: ImageInfo) => void;
}

/** Fetches the image if needed, stores it, then saves and charges for its job. */
export async function submitJob(
  { db, storage, download, log }: SubmitServices,
  { accountId, upload, idempotencyKey, checkImage }: Submission,
): Promise<{ job: Job; created: boolean }> {
  const requestHash = idempotencyKey ? hashUpload(upload) : null;

  // These two checks avoid downloading and storing files we don't need. createJob repeats both
  // safely, because another request may change the answer in the meantime.
  if (idempotencyKey) {
    const existing = await findJobByKey(db, accountId, idempotencyKey);
    if (existing) return { job: sameRequest(existing, requestHash), created: false };
  }
  if ((await getAccount(db, accountId)).balance <= 0) throw outOfCredits();

  const { source } = upload;
  const file = "url" in source ? await download(source.url) : source.file;
  const image = await inspectImage(file);
  checkImage?.(image);

  const id = randomUUID();
  const inputKey = `inputs/${id}.${image.format}`;
  await storage.put(inputKey, file, `image/${image.format}`);

  let kept = false;
  try {
    const { job, created } = await createJob(db, {
      id,
      accountId,
      idempotencyKey,
      requestHash,
      options: upload.options,
      inputKey,
      inputFormat: image.format,
      inputBytes: file.length,
      inputWidth: image.width,
      inputHeight: image.height,
    });
    kept = created;
    return { job: created ? job : sameRequest(job, requestHash), created };
  } catch (error) {
    if (error instanceof InsufficientCreditsError) throw outOfCredits();
    // The job may have been saved even though the reply was lost, so keep its file.
    kept = !(error instanceof ApiError);
    throw error;
  } finally {
    if (!kept) {
      await storage
        .delete(inputKey)
        .catch((err) => log.warn({ err, inputKey }, "could not delete an unused upload"));
    }
  }
}

function sameRequest(job: Job, requestHash: string | null): Job {
  if (job.requestHash === requestHash) return job;
  throw new ApiError(
    409,
    "idempotency_key_reused",
    "This Idempotency-Key was already used for a different image or options.",
  );
}

const outOfCredits = () => new ApiError(402, "insufficient_credits", "You have no credits left.");
