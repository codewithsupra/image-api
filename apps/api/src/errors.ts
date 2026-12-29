import { ImageError, type ImageErrorCode } from "@image-api/images";
import type { FastifyInstance } from "fastify";

/** An error whose message is meant for the person calling the API. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const IMAGE_ERROR_STATUS: Record<ImageErrorCode, number> = {
  unsupported_type: 415,
  image_too_large: 413,
  corrupt_image: 422,
  timed_out: 422,
};

/** Every error leaves the API as { error: { code, message } }. */
export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      // The caller gets a general message, so keep the real reason in the logs.
      if (error.cause) request.log.warn({ err: error }, "request refused");
      return reply.code(error.statusCode).send(body(error.code, error.message));
    }
    if (error instanceof ImageError) {
      return reply.code(IMAGE_ERROR_STATUS[error.code]).send(body(error.code, error.message));
    }
    // Fastify's own errors, such as a malformed request body.
    const { statusCode, message } = error as { statusCode?: number; message: string };
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send(body("bad_request", message));
    }
    request.log.error({ err: error }, "request failed");
    return reply.code(500).send(body("internal_error", "Something went wrong on our side."));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(body("not_found", "There is nothing at this address.")),
  );
}

const body = (code: string, message: string) => ({ error: { code, message } });
