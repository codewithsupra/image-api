export const IMAGE_JOBS_QUEUE = "image-jobs";

/** The queue carries only the ID. Postgres holds everything else about a job. */
export interface ImageJobPayload {
  jobId: string;
}
