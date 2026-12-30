import type { ImageFormat } from "@image-api/shared/limits";

export interface Options {
  format: ImageFormat;
  width: number;
  quality: number;
}

export const FORMAT_NAMES: Record<ImageFormat, string> = {
  webp: "WebP",
  avif: "AVIF",
  jpeg: "JPEG",
  png: "PNG",
};
/** The short name of a file's type, such as "PNG" for "image/png". */
export const nameType = (mime: string) =>
  FORMAT_NAMES[mime.replace("image/", "") as ImageFormat] ?? "";
export const WIDTHS = [1600, 1200, 800, 400];

/** AVIF looks as good as the others at a lower number. */
export const defaultQuality = (format: ImageFormat) => (format === "avif" ? 50 : 80);
export const DEFAULT_OPTIONS: Options = { format: "webp", width: 1200, quality: 80 };

export function isSame(a: Options, b: Options): boolean {
  return (
    a.format === b.format && a.width === b.width && (a.format === "png" || a.quality === b.quality)
  );
}

/** The form fields to send. PNG has no quality, because it stays lossless. */
export function toFields({ format, width, quality }: Options): [string, string][] {
  const fields: [string, string][] = [
    ["width", String(width)],
    ["format", format],
  ];
  if (format !== "png") fields.push(["quality", String(quality)]);
  return fields;
}

export function toCurl(apiUrl: string, fileName: string, options: Options): string {
  const quoted = /^[\w.-]+$/.test(fileName) ? fileName : `'${fileName.replaceAll("'", `'\\''`)}'`;
  const fields = toFields(options).map(([name, value]) => `-F ${name}=${value}`);
  return ["curl", `-F file=@${quoted}`, ...fields, `${apiUrl}/playground/jobs`].join(" ");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 999_500) return `${Math.round(bytes / 1_000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function describeChange(before: number, after: number): string {
  if (after >= before * 2) return `${(after / before).toFixed(1)} times the size`;
  const percent = Math.round((Math.abs(before - after) / before) * 100);
  if (percent === 0) return "About the same size";
  return `${percent}% ${after < before ? "smaller" : "larger"}`;
}
