export const IMAGE_JOBS_QUEUE = "image-jobs";

/** The queue only says which attempt to run. Postgres holds everything else. */
export interface ImageJobPayload {
  jobId: string;
  attempt: number;
}
