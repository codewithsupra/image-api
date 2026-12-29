import { randomUUID } from "node:crypto";
import { jobs, type Database } from "@image-api/db";
import { inspectImage } from "@image-api/images";
import { enqueueJob, type ImageQueue } from "@image-api/queue";
import { withTimeout } from "@image-api/shared";
import type { Storage } from "@image-api/storage";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import { presentJob } from "./present.ts";
import { readUpload } from "./upload.ts";
import { waitUntilFinished } from "./wait.ts";

const ENQUEUE_TIMEOUT_MS = 2_000;
const DEFAULT_WAIT_MS = 10_000;

const submitQuerySchema = z.object({ wait: z.enum(["true", "false"]).default("false") });

export interface JobDependencies {
  db: Database;
  queue: ImageQueue;
  storage: Storage;
  maxWaitMs?: number;
}

export function registerJobRoutes(
  app: FastifyInstance,
  { db, queue, storage, maxWaitMs = DEFAULT_WAIT_MS }: JobDependencies,
) {
  app.post("/v1/jobs", async (request, reply) => {
    const query = submitQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw new ApiError(400, "invalid_options", "wait: must be true or false");
    }
    const { file, options } = await readUpload(request);
    const image = await inspectImage(file);

    const id = randomUUID();
    const inputKey = `inputs/${id}.${image.format}`;
    await storage.put(inputKey, file, `image/${image.format}`);

    const [job] = await db
      .insert(jobs)
      .values({
        id,
        options,
        inputKey,
        inputFormat: image.format,
        inputBytes: file.length,
        inputWidth: image.width,
        inputHeight: image.height,
      })
      .returning();
    if (!job) throw new Error("The new job was not returned by the database");

    // The job is safely stored, so a queue problem must not fail the request.
    // The worker's recovery check queues anything missed here.
    try {
      await withTimeout(enqueueJob(db, queue, job), ENQUEUE_TIMEOUT_MS);
    } catch (error) {
      request.log.warn({ err: error, jobId: id }, "job saved but not queued yet");
    }

    if (query.data.wait === "true") {
      const finished = await waitUntilFinished(db, id, maxWaitMs, request.raw.socket);
      if (finished) return reply.code(200).send(await presentJob(finished, storage));
    }
    return reply.code(202).send(await presentJob(job, storage));
  });

  app.get<{ Params: { id: string } }>("/v1/jobs/:id", async (request) => {
    const id = z.uuid().safeParse(request.params.id);
    const [job] = id.success ? await db.select().from(jobs).where(eq(jobs.id, id.data)) : [];
    if (!job) throw new ApiError(404, "job_not_found", "There is no job with this ID.");
    return presentJob(job, storage);
  });
}
