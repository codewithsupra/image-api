"use client";

import { useState, type RefObject } from "react";
import { Inks } from "./inks.tsx";
import type { Size } from "./scale.ts";

interface PictureProps {
  ref: RefObject<HTMLDivElement | null>;
  original: string;
  /** The converted image, once its stamp has landed. */
  result: string | null;
  size: Size | null;
  onSize: (size: Size) => void;
  /** How many inks to show, or null when no conversion is running. */
  inks: number | null;
  isWaiting: boolean;
}

/** The big picture: printed ink by ink, then compared with the result. */
export function Picture(props: PictureProps) {
  const { ref, original, result, size, onSize, inks, isWaiting } = props;
  const [position, setPosition] = useState(50);
  const ratio = size ? size.width / size.height : 3 / 2;

  return (
    <div className="stage flex size-full items-center justify-center">
      <div
        ref={ref}
        data-testid="picture"
        className="relative overflow-hidden bg-white select-none"
        style={{
          aspectRatio: ratio,
          // The largest frame of this shape that fits, so nothing is cropped.
          width: `min(100cqw, calc(var(--stage-height) * ${ratio}))`,
        }}
      >
        <img
          src={original}
          alt="Your original"
          draggable={false}
          onLoad={({ currentTarget: image }) =>
            onSize({ width: image.naturalWidth, height: image.naturalHeight })
          }
          className={`absolute inset-0 size-full ${isWaiting ? "opacity-20" : ""}`}
        />
        {inks !== null && <Inks url={original} count={inks} />}
        {result && (
          <>
            <img
              src={result}
              alt="The converted result"
              draggable={false}
              className="absolute inset-0 size-full"
              style={{ clipPath: `inset(0 0 0 ${position}%)` }}
            />
            <input
              type="range"
              min={0}
              max={100}
              value={position}
              onChange={(event) => setPosition(Number(event.target.value))}
              aria-label="Compare original and result"
              aria-valuetext={`${position}% original, ${100 - position}% result`}
              className="compare-input absolute inset-0 z-10 size-full cursor-ew-resize opacity-0"
            />
            <Tag className="left-0 bg-ink text-white" isHidden={position < 15}>
              Original
            </Tag>
            <Tag className="right-0 bg-white" isHidden={position > 85}>
              Result
            </Tag>
            <div
              className="compare-seam pointer-events-none absolute inset-y-0 w-[3px] -translate-x-1/2 bg-white"
              style={{ left: `${position}%` }}
            >
              <div className="compare-handle absolute top-1/2 left-1/2 flex size-11.5 -translate-1/2 items-center justify-center bg-white">
                <svg viewBox="0 0 24 16" className="w-6" fill="none" aria-hidden="true">
                  <path d="M8 2 2 8l6 6M16 2l6 6-6 6" stroke="currentColor" strokeWidth="2.4" />
                </svg>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Tag(props: { className: string; isHidden: boolean; children: string }) {
  return (
    <span
      className={`pointer-events-none absolute bottom-0 px-3 py-1.5 text-[15px] leading-5 ${props.className} ${props.isHidden ? "opacity-0" : ""}`}
    >
      {props.children}
    </span>
  );
}
