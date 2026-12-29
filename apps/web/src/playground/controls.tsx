"use client";

import { FORMAT_NAMES, WIDTHS, defaultQuality, type Options } from "./options.ts";
import type { ImageFormat } from "@image-api/shared/limits";

interface ControlsProps {
  options: Options;
  isLocked: boolean;
  onChange: (options: Options) => void;
}

const FORMATS = Object.entries(FORMAT_NAMES) as [ImageFormat, string][];

export function Controls({ options, isLocked, onChange }: ControlsProps) {
  const isLossless = options.format === "png";
  return (
    <fieldset disabled={isLocked} className="min-w-0 disabled:opacity-50">
      <div role="radiogroup" aria-label="Format" className="grid grid-cols-4 bg-white">
        {FORMATS.map(([format, name]) => (
          <label
            key={format}
            className="flex h-11 cursor-pointer items-center justify-center font-semibold has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name="format"
              value={format}
              checked={options.format === format}
              onChange={() => onChange({ ...options, format, quality: defaultQuality(format) })}
              className="sr-only"
            />
            {name}
          </label>
        ))}
      </div>

      <div className="mt-2.5 flex items-center gap-3 side:gap-5">
        <label className="flex items-center gap-2">
          Width
          <select
            value={options.width}
            onChange={(event) => onChange({ ...options, width: Number(event.target.value) })}
            className="h-11 bg-white px-1.5"
          >
            {WIDTHS.map((width) => (
              <option key={width} value={width}>
                {width} px
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-1 items-center gap-2">
          Quality
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={options.quality}
            disabled={isLossless}
            onChange={(event) => onChange({ ...options, quality: Number(event.target.value) })}
            className="h-11 w-0 min-w-0 flex-1 accent-ink disabled:opacity-40"
          />
          <output className="min-w-7 text-right tabular-nums">
            {isLossless ? "Lossless" : options.quality}
          </output>
        </label>
      </div>
    </fieldset>
  );
}
