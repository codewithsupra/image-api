import { randomUUID } from "node:crypto";
import { jobs, type Database } from "@image-api/db";
import { inspectImage } from "@image-api/images";
import type { Storage } from "@image-api/storage";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.ts";
import type { ImageQueue } from "../queue.ts";
import { presentJob } from "./present.ts";
import { readUpload } from "./upload.ts";

export interface JobDependencies {
  db: Database;
  queue: ImageQueue;
  storage: Storage;
}

export function registerJobRoutes(app: FastifyInstance, { db, queue, storage }: JobDependencies) {
  app.post("/v1/jobs", async (request, reply) => {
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

    // Known gap: a crash between the insert and this line leaves the job queued
    // forever. The outbox in the next stage closes it.
    await queue.add("process", { jobId: id }, { jobId: id });

    return reply.code(202).send(await presentJob(job, storage));
  });

  app.get<{ Params: { id: string } }>("/v1/jobs/:id", async (request) => {
    const id = z.uuid().safeParse(request.params.id);
    const [job] = id.success ? await db.select().from(jobs).where(eq(jobs.id, id.data)) : [];
    if (!job) throw new ApiError(404, "job_not_found", "There is no job with this ID.");
    return presentJob(job, storage);
  });
}
