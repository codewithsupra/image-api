/** How many times a job may start before we give up on it. */
export const MAX_ATTEMPTS = 3;

/** Pauses before the second and third attempts. */
export const RETRY_DELAYS_MS = [2_000, 10_000];

/** A job still processing after this long is assumed to have lost its worker. */
export const LEASE_MS = 90_000;

const HOUR_MS = 60 * 60 * 1_000;
export const INPUT_RETENTION_MS = 24 * HOUR_MS;
export const OUTPUT_RETENTION_MS = 7 * 24 * HOUR_MS;
/** Past every other limit, so any file this old was left behind by mistake. */
export const STRAY_FILE_AGE_MS = 8 * 24 * HOUR_MS;
