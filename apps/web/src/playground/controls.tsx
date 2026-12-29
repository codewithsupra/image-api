"use client";

import { FORMAT_NAMES, WIDTHS, defaultQuality, type Options } from "./options.ts";
import type { ImageFormat } from "@image-api/shared/limits";

interface ControlsProps {
  options: Options;
  onChange: (options: Options) => void;
}

const FORMATS = Object.entries(FORMAT_NAMES) as [ImageFormat, string][];

export function Controls({ options, onChange }: ControlsProps) {
  const isLossless = options.format === "png";
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
      <fieldset className="sm:col-span-2 lg:col-span-1">
        <legend className="mb-1.5 font-medium">Format</legend>
        <div className="grid grid-cols-4 rounded-lg bg-mist p-1">
          {FORMATS.map(([format, name]) => (
            <label
              key={format}
              className="flex h-10 cursor-pointer items-center justify-center rounded-md has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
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
      </fieldset>

      <label className="block">
        <span className="mb-1.5 block font-medium">Width</span>
        <select
          value={options.width ?? ""}
          onChange={(event) => onChange({ ...options, width: Number(event.target.value) || null })}
          className="h-11 w-full rounded-lg border border-line bg-white px-3"
        >
          <option value="">Same as original</option>
          {WIDTHS.map((width) => (
            <option key={width} value={width}>
              {width} px
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="mb-1.5 flex justify-between">
          <span className="font-medium">Quality</span>
          <output className="text-muted tabular-nums">
            {isLossless ? "Lossless" : options.quality}
          </output>
        </span>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={options.quality}
          disabled={isLossless}
          onChange={(event) => onChange({ ...options, quality: Number(event.target.value) })}
          className="h-11 w-full accent-ink disabled:opacity-40"
        />
      </label>
    </div>
  );
}
