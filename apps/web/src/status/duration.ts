/** For example "85 ms", "1.2 s", "42 s" or "3 min 5 s". */
export function formatDuration(ms: number): string {
  if (ms < 995) return `${Math.round(ms)}\u00a0ms`;
  if (ms < 9_950) return `${(ms / 1_000).toFixed(1)}\u00a0s`;
  const seconds = Math.round(ms / 1_000);
  if (seconds < 60) return `${seconds}\u00a0s`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)}\u00a0min${rest ? ` ${rest}\u00a0s` : ""}`;
}
