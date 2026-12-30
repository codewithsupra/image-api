import { toFields, type Options } from "./options.ts";

/** The previews are small copies, so a phone does not download the real files on arrival. */
export const SAMPLES = [
  {
    name: "The Great Wave",
    shortName: "The Great Wave",
    file: "great-wave.png",
    mime: "image/png",
    preview: "/samples/great-wave-preview.webp",
    bytes: 3_650_757,
    width: 1500,
    height: 1008,
  },
  {
    name: "Wheat Field with Cypresses",
    shortName: "Wheat Field",
    file: "wheat-field.jpg",
    mime: "image/jpeg",
    preview: "/samples/wheat-field-preview.webp",
    bytes: 1_267_689,
    width: 2000,
    height: 1558,
  },
  {
    name: "Space station window",
    shortName: "Space station",
    file: "space-station.jpg",
    mime: "image/jpeg",
    preview: "/samples/space-station-preview.webp",
    bytes: 557_496,
    width: 1920,
    height: 1275,
  },
] as const;

export type Sample = (typeof SAMPLES)[number];

/**
 * Everyone who picks the same sample and settings on the same day sends the same
 * Idempotency-Key, so the server converts it once and then answers with that job.
 * Results are kept for 7 days, so one from today is always still there.
 */
export function sampleKey(fileName: string, options: Options, now = new Date()): string {
  const values = toFields(options).map(([, value]) => value);
  return ["sample", fileName, ...values, now.toISOString().slice(0, 10)].join("_");
}

export async function loadSample({ file, mime }: Sample, signal: AbortSignal): Promise<File> {
  const response = await fetch(`/samples/${file}`, { signal });
  if (!response.ok) throw new Error(`Sample ${file} returned ${response.status}`);
  return new File([await response.blob()], file, { type: mime });
}
