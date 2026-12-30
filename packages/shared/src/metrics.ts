/** Milliseconds. "Slow" is the time that 95 of 100 images beat. */
export interface Timing {
  typical: number;
  slow: number;
}

export interface Metrics {
  /** Right now. */
  queue: { waiting: number; converting: number };
  /** Images sent in the last 24 hours that are finished. */
  lastDay: {
    converted: number;
    failed: number;
    /** How many of the failures were our fault, not the image's. */
    failedByUs: number;
    /** Null when nothing was converted. */
    times: { waiting: Timing; converting: Timing; total: Timing } | null;
  };
}
