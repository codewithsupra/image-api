import multipart from "@fastify/multipart";
import { MAX_FILE_BYTES, transformOptionsSchema, type TransformOptions } from "@image-api/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ApiError } from "../errors.ts";

export async function registerUploads(app: FastifyInstance) {
  await app.register(multipart, {
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 10, fieldSize: 100 },
  });
}

export interface Upload {
  file: Buffer;
  options: TransformOptions;
}

export async function readUpload(request: FastifyRequest): Promise<Upload> {
  if (!request.isMultipart()) throw missingFile();

  let file: Buffer | undefined;
  const fields: Record<string, unknown> = {};
  try {
    for await (const part of request.parts()) {
      if (part.type === "field") {
        fields[part.fieldname] = part.value;
      } else {
        const content = await part.toBuffer();
        if (part.fieldname === "file") file = content;
      }
    }
  } catch (error) {
    if ((error as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
      throw new ApiError(
        413,
        "file_too_large",
        `The file is over the ${MAX_FILE_BYTES / 1024 / 1024} MB limit.`,
      );
    }
    throw error;
  }
  if (!file) throw missingFile();

  const parsed = transformOptionsSchema.safeParse(fields);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) =>
      [issue.path.join("."), issue.message].filter(Boolean).join(": "),
    );
    throw new ApiError(400, "invalid_options", problems.join("; "));
  }
  return { file, options: parsed.data };
}

const missingFile = () =>
  new ApiError(
    400,
    "missing_file",
    'Send an image as multipart form data in a field named "file".',
  );
