export const SAMPLES = [
  {
    name: "The Great Wave",
    type: "PNG",
    file: "great-wave.png",
    mime: "image/png",
    thumb: "/samples/great-wave-thumb.webp",
  },
  {
    name: "Wheat Field with Cypresses",
    type: "JPEG",
    file: "wheat-field.jpg",
    mime: "image/jpeg",
    thumb: "/samples/wheat-field-thumb.webp",
  },
  {
    name: "Space station window",
    type: "JPEG",
    file: "space-station.jpg",
    mime: "image/jpeg",
    thumb: "/samples/space-station-thumb.webp",
  },
] as const;

export type Sample = (typeof SAMPLES)[number];

export async function loadSample({ file, mime }: Sample): Promise<File> {
  const response = await fetch(`/samples/${file}`);
  if (!response.ok) throw new Error(`Sample ${file} returned ${response.status}`);
  return new File([await response.blob()], file, { type: mime });
}
