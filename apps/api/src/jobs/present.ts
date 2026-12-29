import type { Job } from "@image-api/db";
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
    output: job.outputKey
      ? {
          format: job.outputFormat,
          bytes: job.outputBytes,
          width: job.outputWidth,
          height: job.outputHeight,
          url: await storage.downloadUrl(job.outputKey, `${job.id}.${job.outputFormat}`),
        }
      : null,
    error: job.errorCode ? { code: job.errorCode, message: job.errorMessage } : null,
    createdAt: job.createdAt,
  };
}
