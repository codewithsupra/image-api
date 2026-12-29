"use client";

import { useEffect, useState } from "react";

export function CurlCommand({ command }: { command: string }) {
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
      aria-label="Do the same from your code"
      className="flex min-h-15 items-center justify-between gap-3.5 bg-ink px-4 py-3 text-white side:gap-5 side:px-5 side:py-2"
    >
      <code
        tabIndex={0}
        className="min-w-0 text-[12.5px] leading-[17px] wrap-anywhere focus-visible:outline-white mid:text-sm side:text-[13.5px]"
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
