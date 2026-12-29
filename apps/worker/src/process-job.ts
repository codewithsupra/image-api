import { jobs, type Database } from "@image-api/db";
import { ImageError, processImage } from "@image-api/images";
import type { Storage } from "@image-api/storage";
import { eq } from "drizzle-orm";

export interface ProcessDependencies {
  db: Database;
  storage: Storage;
}

export async function processJob({ db, storage }: ProcessDependencies, jobId: string) {
  const update = (values: Partial<typeof jobs.$inferInsert>) =>
    db.update(jobs).set(values).where(eq(jobs.id, jobId)).returning();

  const [job] = await update({ status: "processing" });
  if (!job) throw new Error(`Job ${jobId} does not exist`);

  try {
    const input = await storage.get(job.inputKey);
    const output = await processImage(input, job.options);

    const outputKey = `outputs/${jobId}.${output.format}`;
    await storage.put(outputKey, output.data, `image/${output.format}`);

    await update({
      status: "completed",
      outputKey,
      outputFormat: output.format,
      outputBytes: output.data.length,
      outputWidth: output.width,
      outputHeight: output.height,
    });
  } catch (error) {
    if (error instanceof ImageError) {
      // The image is at fault, so this is a normal outcome, not a worker failure.
      await update({ status: "failed", errorCode: error.code, errorMessage: error.message });
      return;
    }
    await update({
      status: "failed",
      errorCode: "internal_error",
      errorMessage: "Something went wrong on our side.",
    });
    throw error;
  }
}
