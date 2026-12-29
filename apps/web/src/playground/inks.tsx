"use client";

import { useEffect, useRef, useState } from "react";
import { printInks } from "./print-inks.ts";

/** Enough detail for a few seconds on screen, and quick to work out on a phone. */
const LONGEST_SIDE = 900;

/** Covers the picture with itself in one, two or three inks, one for each step so far. */
export function Inks({ url, count }: { url: string; count: number }) {
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    const image = new Image();
    image.onload = () => {
      if (!isCurrent) return;
      const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const [first] = canvases.current;
      const context = first?.getContext("2d", { willReadFrequently: true });
      if (!first || !context) return;
      first.width = width;
      first.height = height;
      context.fillStyle = "white"; // Clear areas of a PNG are bare paper.
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const prints = printInks(context.getImageData(0, 0, width, height).data);
      prints.forEach((print, index) => {
        const canvas = canvases.current[index];
        if (!canvas) return;
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")?.putImageData(new ImageData(print, width, height), 0, 0);
      });
      setIsReady(true);
    };
    image.src = url; // If it can't be shown, the steps still are.
    return () => {
      isCurrent = false;
    };
  }, [url]);

  return ["cyan", "magenta", "yellow"].map((ink, index) => (
    <canvas
      key={ink}
      ref={(canvas) => {
        canvases.current[index] = canvas;
      }}
      data-ink={ink}
      aria-hidden="true"
      className={`absolute inset-0 size-full transition-opacity duration-300 ease-linear ${isReady && index < count ? "" : "opacity-0"}`}
    />
  ));
}
