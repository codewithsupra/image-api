const UNITS = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
] as const;

const words = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** For example "3 minutes ago" or "yesterday". */
export function timeAgo(date: string, now = Date.now()): string {
  const seconds = (now - new Date(date).getTime()) / 1_000;
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return words.format(-Math.floor(seconds / size), unit);
  }
  return "just now";
}
