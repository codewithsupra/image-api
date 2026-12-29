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
    <section aria-label="API command">
      <h2 className="mb-1.5 font-medium">Do the same from your code</h2>
      <div className="flex items-stretch overflow-hidden rounded-lg bg-ink text-white">
        <code
          tabIndex={0}
          className="min-w-0 flex-1 px-4 py-3 font-mono text-sm leading-relaxed wrap-break-word focus-visible:-outline-offset-4 focus-visible:outline-wheat"
        >
          {command}
        </code>
        <button
          type="button"
          onClick={copy}
          className="w-20 shrink-0 cursor-pointer border-l border-white/20 font-medium hover:bg-white/10 focus-visible:-outline-offset-4 focus-visible:outline-wheat"
        >
          {isCopied ? "Copied" : "Copy"}
        </button>
      </div>
    </section>
  );
}
