"use client";

import { useState } from "react";

interface CompareProps {
  before: string;
  after: string | null;
  ratio: number | null;
  isBusy: boolean;
}

/** Shows the original and, once ready, the result on the other side of a seam. */
export function Compare({ before, after, ratio, isBusy }: CompareProps) {
  const [position, setPosition] = useState(50);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [previewRatio, setPreviewRatio] = useState(4 / 3);
  const isReady = after !== null && loaded === after;
  const frameRatio = ratio ?? previewRatio;

  return (
    <div className="@container-size flex size-full items-center justify-center">
      <div
        className="relative overflow-hidden rounded-sm select-none"
        style={{
          aspectRatio: frameRatio,
          // The largest frame of this shape that fits, so the seam runs edge to edge.
          width: `min(100cqw, calc(100cqh * ${frameRatio}))`,
        }}
      >
        <img
          src={before}
          alt="Your original"
          draggable={false}
          onLoad={({ currentTarget: image }) =>
            setPreviewRatio(image.naturalWidth / image.naturalHeight)
          }
          className={`absolute inset-0 size-full transition-opacity duration-300 ${isBusy ? "opacity-60" : ""}`}
        />
        {after && (
          <img
            src={after}
            alt="The converted result"
            draggable={false}
            onLoad={() => setLoaded(after)}
            className={`absolute inset-0 size-full ${isReady ? "" : "invisible"}`}
            style={{ clipPath: `inset(0 0 0 ${position}%)` }}
          />
        )}
        {isReady && (
          <>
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
            <Tag side="left" isHidden={position < 18}>
              Original
            </Tag>
            <Tag side="right" isHidden={position > 82}>
              Result
            </Tag>
            <div
              className="compare-seam pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-wheat"
              style={{ left: `${position}%` }}
            >
              <div className="compare-handle absolute top-1/2 left-1/2 flex size-11 -translate-1/2 items-center justify-center rounded-full bg-wheat text-ink">
                <svg viewBox="0 0 24 24" className="size-6" fill="none" aria-hidden="true">
                  <path
                    d="M9 7l-5 5 5 5M15 7l5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Tag(props: { side: "left" | "right"; isHidden: boolean; children: string }) {
  return (
    <span
      className={`pointer-events-none absolute top-3 rounded-sm bg-ink px-2 py-0.5 text-sm text-white transition-opacity ${props.side === "left" ? "left-3" : "right-3"} ${props.isHidden ? "opacity-0" : ""}`}
    >
      {props.children}
    </span>
  );
}
