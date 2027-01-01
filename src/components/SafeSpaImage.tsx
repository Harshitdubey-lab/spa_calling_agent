"use client";

import React, { useState } from "react";
import { LotusLogo } from "./LotusLogo";

export function SafeSpaImage({
  src,
  alt,
  className = "",
  fallbackLabel,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#E6D4B6] via-[#F5F1E8] to-[#D8C5A3] text-[#454D29] ${className}`}
        role="img"
        aria-label={alt}
      >
        <LotusLogo className="w-10 h-10 opacity-70" />
        {fallbackLabel && (
          <span className="mt-2 text-xs font-serif tracking-wide text-[#78634D]">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
}
