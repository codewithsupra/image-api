import type { Job } from "@image-api/db";
import { OUTPUT_RETENTION_MS } from "@image-api/shared";
import type { Storage } from "@image-api/storage";

/** The public shape of a job. Internal details such as storage keys stay out. */
export async function presentJob(job: Job, storage: Storage) {
  return {
    id: job.id,
    status: job.status,
    options: job.options,
    input: {
      format: job.inputFormat,
      bytes: job.inputBytes,
      width: job.inputWidth,
      height: job.inputHeight,
    },
    output: await presentOutput(job, storage),
    error: job.errorCode ? { code: job.errorCode, message: job.errorMessage } : null,
    createdAt: job.createdAt,
  };
}

async function presentOutput(job: Job, storage: Storage) {
  if (!job.outputKey || !job.finishedAt) return null;
  const expiresAt = new Date(job.finishedAt.getTime() + OUTPUT_RETENTION_MS);
  const expired = job.outputDeletedAt !== null || expiresAt <= new Date();
  return {
    format: job.outputFormat,
    bytes: job.outputBytes,
    width: job.outputWidth,
    height: job.outputHeight,
    expired,
    expiresAt,
    url: expired ? null : await storage.downloadUrl(job.outputKey, `${job.id}.${job.outputFormat}`),
  };
}
