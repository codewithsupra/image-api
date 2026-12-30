/** A picture anyone can fetch, so the first command works without a file of your own. */
export const SAMPLE_URL = "https://image-api-playground.vercel.app/samples/great-wave.png";

export const KEY_PLACEHOLDER = "YOUR_API_KEY";

export function firstCommand(apiUrl: string, key = KEY_PLACEHOLDER): string {
  const body = JSON.stringify({ url: SAMPLE_URL, width: 1200, format: "webp" });
  return `curl ${apiUrl}/v1/jobs -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" -d '${body}'`;
}
