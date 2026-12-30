"use client";

import { useEffect, useState } from "react";

const WAKING_AFTER_MS = 1_500;

export function Loading() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), WAKING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status">
      <p className="text-[22px] leading-7 font-semibold">
        {isSlow ? "Waking up the server" : "Loading"}
      </p>
      {isSlow && (
        <p className="mt-1.5 text-[17px] leading-[23px]">
          This takes about a minute on free hosting. The page continues by itself.
        </p>
      )}
    </div>
  );
}
