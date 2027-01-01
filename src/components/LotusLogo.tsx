import React from "react";

export function LotusLogo({
  className = "w-8 h-8",
  strokeColor = "currentColor",
}: {
  className?: string;
  strokeColor?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M32 10C27 18 24 27 24 35C24 41 27.5 46 32 48C36.5 46 40 41 40 35C40 27 37 18 32 10Z"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M24.5 38C18.5 36.5 14 31.5 12 24C18 24.5 23 27.5 26 32.5"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M39.5 38C45.5 36.5 50 31.5 52 24C46 24.5 41 27.5 38 32.5"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M22 44C15.5 44 10 40.5 7 35C12.5 34.5 18 36 22.5 39.5"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M42 44C48.5 44 54 40.5 57 35C51.5 34.5 46 36 41.5 39.5"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 51.5C22 49.5 27 49.5 32 51.5C37 49.5 42 49.5 48 51.5"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
