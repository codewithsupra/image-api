import type { ErrorEvent, Exception } from "@sentry/node";

const HIDDEN = "[hidden]";
const MAX_LENGTH = 500;

/** Removes anything from an error message that could be private or a secret. */
export function cleanText(text: string): string {
  return (
    text
      // A failed query lists its values, which can be anything a person sent.
      .replace(/\bparams:[\s\S]*/i, `params: ${HIDDEN}`)
      .replace(/\b(?:ik|sk|rk|pk|whsec|cs|gho|ghu)_[\w-]+/g, HIDDEN)
      .replace(/\bBearer\s+\S+/gi, `Bearer ${HIDDEN}`)
      // Addresses can contain a password, a signature or somebody's file name.
      .replace(/\b([a-z][a-z\d+.-]*:\/\/)[^\s"'<>]+/gi, `$1${HIDDEN}`)
      .replace(/[^\s@"'<>(]+@[^\s@"'<>)]+\.[a-z]{2,}/gi, HIDDEN)
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, HIDDEN)
      .replace(/\b[\w+/=-]{32,}/g, HIDDEN)
      .slice(0, MAX_LENGTH)
  );
}

/**
 * Builds the report from scratch with only what is listed here. Anything the
 * library adds now or in a later version stays behind unless we choose it.
 */
export function cleanEvent(event: ErrorEvent): ErrorEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    tags: { program: event.tags?.program, log: event.tags?.log },
    message: event.message && cleanText(event.message),
    exception: { values: event.exception?.values?.map(cleanException) },
  };
}

const cleanException = ({ type, value, mechanism, stacktrace }: Exception): Exception => ({
  type,
  value: value && cleanText(value),
  mechanism: mechanism && { type: mechanism.type, handled: mechanism.handled },
  stacktrace: {
    frames: stacktrace?.frames?.map(({ filename, function: name, lineno, colno, in_app }) => ({
      filename,
      function: name,
      lineno,
      colno,
      in_app,
    })),
  },
});
