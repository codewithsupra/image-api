"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Job } from "./api.ts";
import { describeChange, FORMAT_NAMES, formatBytes } from "./options.ts";
import { layoutStamp, scaleFor, type Size, type StampLayout } from "./scale.ts";
import type { Result } from "./use-playground.ts";
import { useSize } from "./use-size.ts";

const HOLD_MS = 550;
const SHRINK_MS = 850;

interface StampProps {
  result: Result;
  picture: RefObject<HTMLElement | null>;
  hasLanded: boolean;
  onLanded: () => void;
}

/** The result, drawn so its area matches its file size, with the figures beside it. */
export function Stamp({ result, picture, hasLanded, onLanded }: StampProps) {
  const { input, output } = result.job;
  const limitRef = useRef<HTMLDivElement>(null);
  const limit = useSize(limitRef);
  const pictureSize = useSize(picture);
  if (!output) return null;

  const layout =
    limit && pictureSize && pictureSize.height > 0
      ? layoutStamp(pictureSize, limit, input.bytes, output.bytes)
      : null;
  const scale = scaleFor(output.bytes, input.bytes);

  return (
    <div className="relative flex gap-3.5 side:gap-4.5 tall:flex-col tall:gap-3.5">
      <div
        ref={limitRef}
        className="invisible absolute h-24 w-35.5 mid:h-37.5 mid:w-47.5 side:h-[143px] side:w-[215px] tall:h-67.5 tall:w-full min-[1800px]:tall:h-100"
      />
      {layout && output.url && (
        <Drawing
          key={result.job.id}
          url={output.url}
          layout={layout}
          picture={picture}
          hasLanded={hasLanded}
          onLanded={onLanded}
        />
      )}
      <div className="min-w-0 text-[15px] leading-[19px]">
        <p
          className="leading-none font-semibold tracking-[-0.03em] whitespace-nowrap"
          style={{
            // The type shrinks with the picture, as far as it stays readable.
            fontSize: `clamp(1.65rem, calc(var(--figure) * ${scale}), var(--figure-result))`,
          }}
        >
          {formatBytes(output.bytes)}
        </p>
        <p className="mt-1.5">
          Result, {output.width} × {output.height} {FORMAT_NAMES[output.format]}
          <br />
          <strong className="font-semibold">
            {describeChange(input.bytes, output.bytes)}
          </strong>,{" "}
          {result.seconds === null ? "saved earlier" : `in ${result.seconds.toFixed(1)} s`}
        </p>
        <p className="mt-1.5 text-soft">{explain(result.job, layout)}</p>
      </div>
    </div>
  );
}

function explain({ input, output }: Job, layout: StampLayout | null): string {
  if (output!.bytes > input.bytes) {
    return output!.format === "png"
      ? "Photos grow as PNG. Try WebP or AVIF."
      : "Try a lower quality or width.";
  }
  return layout?.outline
    ? "To scale: the outline is the original’s file size."
    : "Drawn to scale: each picture’s area is its file size.";
}

interface DrawingProps extends Pick<StampProps, "picture" | "hasLanded" | "onLanded"> {
  url: string;
  layout: StampLayout;
}

function Drawing({ url, layout, picture, hasLanded, onLanded }: DrawingProps) {
  const { stamp, box, outline } = layout;
  const image = useRef<HTMLImageElement>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const latest = useRef({ hasLanded, onLanded });
  useLayoutEffect(() => {
    latest.current = { hasLanded, onLanded };
  });

  // The one big moment: the finished picture lets go of the page and shrinks to its real weight.
  useLayoutEffect(() => {
    const element = image.current;
    if (!isLoaded || !element || latest.current.hasLanded) return;
    const from = picture.current?.getBoundingClientRect();
    const to = element.getBoundingClientRect();
    if (!from || !to.width || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      latest.current.onLanded();
      return;
    }
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
    const flight = element.animate(
      [
        { transform: start },
        {
          transform: start,
          offset: HOLD_MS / (HOLD_MS + SHRINK_MS),
          easing: "cubic-bezier(0.7, 0, 0.2, 1)",
        },
        { transform: "none" },
      ],
      HOLD_MS + SHRINK_MS,
    );
    flight.onfinish = () => latest.current.onLanded();
    return () => flight.cancel();
  }, [isLoaded, picture]);

  const isLarger = stamp.width > (outline?.width ?? Infinity);
  return (
    <div className="relative z-20 shrink-0" style={box}>
      {outline && !isLarger && (
        <div className="absolute inset-0 border-2 border-dashed border-dash bg-white/60" />
      )}
      <img
        ref={image}
        src={url}
        alt="The result, drawn to scale"
        draggable={false}
        onLoad={() => setIsLoaded(true)}
        onError={onLanded}
        className={`pointer-events-none absolute bottom-0 left-0 max-w-none origin-top-left ${isLoaded ? "" : "invisible"}`}
        style={stamp}
      />
      {outline && isLarger && hasLanded && (
        <div
          className="absolute bottom-0 left-0 border-3 border-white outline-2 outline-ink"
          style={outline satisfies Size}
        />
      )}
    </div>
  );
}
