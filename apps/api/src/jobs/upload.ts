import multipart from "@fastify/multipart";
import { MAX_FILE_BYTES, transformOptionsSchema, type TransformOptions } from "@image-api/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.ts";

export async function registerUploads(app: FastifyInstance) {
  await app.register(multipart, {
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 10, fieldSize: 100 },
  });
}

export type ImageSource = { file: Buffer } | { url: string };

export interface Upload {
  source: ImageSource;
  options: TransformOptions;
}

export interface UploadRules {
  acceptUrls?: boolean;
  maxFileBytes?: number;
}

/** Reads an uploaded file from a form, or an image address from JSON. */
export async function readUpload(
  request: FastifyRequest,
  { acceptUrls = true, maxFileBytes = MAX_FILE_BYTES }: UploadRules = {},
): Promise<Upload> {
  if (request.isMultipart()) {
    const { file, fields } = await readForm(request, maxFileBytes);
    return { source: { file }, options: parseOptions(fields) };
  }
  const body = z.looseObject({ url: z.string() }).safeParse(request.body);
  if (!acceptUrls || !body.success) throw missingFile();
  const { url, ...fields } = body.data;
  return { source: { url }, options: parseOptions(fields) };
}

async function readForm(request: FastifyRequest, maxFileBytes: number) {
  let file: Buffer | undefined;
  const fields: Record<string, unknown> = {};
  try {
    for await (const part of request.parts({ limits: { fileSize: maxFileBytes } })) {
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
        `The file is over the ${maxFileBytes / 1024 / 1024} MB limit.`,
      );
    }
    throw error;
  }
  if (!file) throw missingFile();

  return { file, fields };
}

function parseOptions(fields: Record<string, unknown>): TransformOptions {
  const parsed = transformOptionsSchema.safeParse(fields);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) =>
      [issue.path.join("."), issue.message].filter(Boolean).join(": "),
    );
    throw new ApiError(400, "invalid_options", problems.join("; "));
  }
  return parsed.data;
}

const missingFile = () =>
  new ApiError(
    400,
    "missing_file",
    'Send an image in a form field named "file", or its address as JSON: { "url": "https://..." }.',
  );
