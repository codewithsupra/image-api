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

/** Counts bytes about to be held in memory. Throws if there is no room for them. */
type Hold = (bytes: number) => void;

// The server also needs memory to process images. Counting what has arrived, rather
// than the number of uploads, means people on slow connections don't block others.
const MAX_HELD_BYTES = 30 * 1024 * 1024;
let heldBytes = 0;

/** Reads an upload and passes it on, counting its memory until `use` is done with it. */
export async function withUpload<Result>(
  request: FastifyRequest,
  rules: UploadRules,
  use: (upload: Upload) => Promise<Result>,
): Promise<Result> {
  let held = 0;
  try {
    const upload = await readUpload(request, rules, (bytes) => {
      if (heldBytes + bytes > MAX_HELD_BYTES) throw busy();
      heldBytes += bytes;
      held += bytes;
    });
    return await use(upload);
  } finally {
    heldBytes -= held;
  }
}

/** Reads an uploaded file from a form, or an image address from JSON. */
async function readUpload(
  request: FastifyRequest,
  { acceptUrls = true, maxFileBytes = MAX_FILE_BYTES }: UploadRules,
  hold: Hold,
): Promise<Upload> {
  if (request.isMultipart()) {
    const { file, fields } = await readForm(request, maxFileBytes, hold);
    return { source: { file }, options: parseOptions(fields) };
  }
  const body = z.looseObject({ url: z.string() }).safeParse(request.body);
  if (!acceptUrls || !body.success) throw missingFile();
  const { url, ...fields } = body.data;
  return { source: { url }, options: parseOptions(fields) };
}

async function readForm(request: FastifyRequest, maxFileBytes: number, hold: Hold) {
  let file: Buffer | undefined;
  const fields: Record<string, unknown> = {};
  try {
    for await (const part of request.parts({ limits: { fileSize: maxFileBytes } })) {
      if (part.type === "field") {
        fields[part.fieldname] = part.value;
      } else {
        const chunks: Buffer[] = [];
        for await (const chunk of part.file as AsyncIterable<Buffer>) {
          hold(chunk.length);
          chunks.push(chunk);
        }
        if (part.file.truncated) throw fileTooLarge(maxFileBytes);
        if (part.fieldname === "file") file = Buffer.concat(chunks);
      }
    }
  } catch (error) {
    if ((error as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
      throw fileTooLarge(maxFileBytes);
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

const busy = () =>
  new ApiError(503, "server_busy", "The server is busy. Try again in a few seconds.");

const fileTooLarge = (maxBytes: number) =>
  new ApiError(413, "file_too_large", `The file is over the ${maxBytes / 1024 / 1024} MB limit.`);

const missingFile = () =>
  new ApiError(
    400,
    "missing_file",
    'Send an image in a form field named "file", or its address as JSON: { "url": "https://..." }.',
  );
