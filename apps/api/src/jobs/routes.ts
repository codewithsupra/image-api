import { jobs, type Database } from "@image-api/db";
import type { ImageInfo } from "@image-api/images";
import { enqueueJob, type ImageQueue } from "@image-api/queue";
import { withTimeout, type TransformOptions } from "@image-api/shared";
import type { Storage } from "@image-api/storage";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { Download } from "../remote/download.ts";
import { readIdempotencyKey } from "./idempotency.ts";
import { presentJob } from "./present.ts";
import { submitJob } from "./submit.ts";
import { readUpload, type UploadRules } from "./upload.ts";
import { isFinished, waitUntilFinished } from "./wait.ts";

const ENQUEUE_TIMEOUT_MS = 2_000;
const DEFAULT_WAIT_MS = 10_000;

const submitQuerySchema = z.object({ wait: z.enum(["true", "false"]).default("false") });

export interface JobDependencies {
  db: Database;
  queue: ImageQueue;
  storage: Storage;
  download: Download;
  maxWaitMs?: number;
}

export interface JobRouteOptions extends UploadRules {
  /** Adjusts the requested options, for example to keep results small. */
  limitOptions?: (options: TransformOptions) => TransformOptions;
  checkImage?: (image: ImageInfo) => void;
  /** Runs before the upload is read, so refused requests cost very little. */
  beforeSubmit?: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

/** Needs a hook that sets `request.accountId`, which decides who pays and who sees what. */
export function registerJobRoutes(
  app: FastifyInstance,
  { db, queue, storage, download, maxWaitMs = DEFAULT_WAIT_MS }: JobDependencies,
  { beforeSubmit, limitOptions, checkImage, ...uploadRules }: JobRouteOptions = {},
) {
  app.post("/jobs", async (request, reply) => {
    const query = submitQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new ApiError(400, "invalid_options", "wait: must be true or false");
    }
    const idempotencyKey = readIdempotencyKey(request);
    await beforeSubmit?.(request, reply);
    const upload = await readUpload(request, uploadRules);
    if (limitOptions) upload.options = limitOptions(upload.options);
    const { job, created } = await submitJob(
      { db, storage, download, log: request.log },
      { accountId: request.accountId, upload, idempotencyKey, checkImage },
    );
    if (!created) reply.header("Idempotent-Replayed", "true");

    // The job is safely stored, so a queue problem must not fail the request.
    // The worker's recovery check queues anything missed here.
    if (created) {
      try {
        await withTimeout(enqueueJob(db, queue, job), ENQUEUE_TIMEOUT_MS);
      } catch (error) {
        request.log.warn({ err: error, jobId: job.id }, "job saved but not queued yet");
      }
    }
    if (isFinished(job)) return reply.code(200).send(await presentJob(job, storage));

    if (query.data.wait === "true") {
      const finished = await waitUntilFinished(db, job.id, maxWaitMs, request.raw.socket);
      if (finished) return reply.code(200).send(await presentJob(finished, storage));
    }
    return reply.code(202).send(await presentJob(job, storage));
  });

  app.get<{ Params: { id: string } }>("/jobs/:id", async (request) => {
    const id = z.uuid().safeParse(request.params.id);
    const [job] = id.success
      ? await db
          .select()
          .from(jobs)
          .where(and(eq(jobs.id, id.data), eq(jobs.accountId, request.accountId)))
      : [];
    if (!job) throw new ApiError(404, "job_not_found", "There is no job with this ID.");
    return presentJob(job, storage);
  });
}
