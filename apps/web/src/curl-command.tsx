"use client";

import { useEffect, useState } from "react";

interface CurlCommandProps {
  command: string;
  /** What the command is for, for people using a screen reader. */
  label?: string;
  /** Keeps the line breaks. Long lines scroll sideways, and phones get the button below. */
  hasLines?: boolean;
}

export function CurlCommand({
  command,
  label = "Do the same from your code",
  hasLines = false,
}: CurlCommandProps) {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [isCopied]);

  async function copy() {
    await navigator.clipboard.writeText(command);
    setIsCopied(true);
  }

  return (
    <section
      aria-label={label}
      className={`flex min-h-15 justify-between gap-3.5 bg-ink px-4 py-3 text-white side:gap-5 side:px-5 ${hasLines ? "flex-col mid:flex-row side:flex-row" : "items-center side:py-2"}`}
    >
      <code
        tabIndex={0}
        className={`min-w-0 text-[12.5px] focus-visible:outline-white mid:text-sm side:text-[13.5px] ${hasLines ? "self-stretch overflow-x-auto py-1 leading-5 whitespace-pre" : "leading-[17px] wrap-anywhere"}`}
      >
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        className="h-11 w-19 shrink-0 cursor-pointer bg-white font-semibold text-ink hover:bg-mount focus-visible:outline-white side:w-23"
      >
        {isCopied ? "Copied" : "Copy"}
      </button>
    </section>
  );
}
