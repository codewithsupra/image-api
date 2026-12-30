interface ErrorHelp {
  status: number;
  code: string;
  fix: string;
}

/** Every error an API key holder can get. tests/guide.test.ts checks that none is missing. */
export const REQUEST_ERRORS: ErrorHelp[] = [
  { status: 400, code: "missing_file", fix: "Send an image in a field named file, or a url." },
  { status: 400, code: "invalid_options", fix: "Fix the option named in the message." },
  { status: 400, code: "invalid_url", fix: "Use a public http or https address, without a port." },
  {
    status: 400,
    code: "invalid_idempotency_key",
    fix: "Use 1 to 255 characters, without spaces.",
  },
  { status: 400, code: "bad_request", fix: "The request is malformed. The message says how." },
  { status: 401, code: "missing_api_key", fix: "Add the Authorization header." },
  { status: 401, code: "invalid_api_key", fix: "Check the key, or create a new one." },
  { status: 402, code: "insufficient_credits", fix: "Wait for next month’s credits, or upgrade." },
  { status: 404, code: "job_not_found", fix: "Check the job’s id. You only see your own jobs." },
  { status: 404, code: "not_found", fix: "Check the address and the method." },
  { status: 409, code: "idempotency_key_reused", fix: "Use a new key for a different request." },
  { status: 413, code: "file_too_large", fix: "Send a file of up to 10 MB." },
  { status: 413, code: "image_too_large", fix: "Send an image with fewer pixels." },
  { status: 415, code: "unsupported_type", fix: "Send a JPEG, PNG, WebP or AVIF." },
  { status: 422, code: "download_failed", fix: "Check that the url opens the image itself." },
  { status: 422, code: "url_unreachable", fix: "Check that the url works for everyone." },
  { status: 429, code: "rate_limited", fix: "Wait for the seconds given in Retry-After." },
  { status: 429, code: "daily_limit", fix: "Try again after midnight UTC." },
  { status: 500, code: "internal_error", fix: "Our fault. Try again in a moment." },
  { status: 503, code: "server_busy", fix: "Try again in a few seconds." },
  { status: 503, code: "too_busy", fix: "Try again in a few seconds." },
];

/** These appear in a failed job's error, because they are found while converting. */
export const JOB_ERRORS: Omit<ErrorHelp, "status">[] = [
  { code: "corrupt_image", fix: "The image is damaged. Save it again and resend it." },
  { code: "timed_out", fix: "The image took too long. Send a smaller one." },
  { code: "image_too_large", fix: "An AVIF result is too big. Ask for a smaller size." },
  { code: "internal_error", fix: "Our fault, after 3 attempts. Send it again." },
];
