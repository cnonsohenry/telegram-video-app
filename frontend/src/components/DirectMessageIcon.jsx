import React from "react";

/**
 * Instagram-style Direct Message paper-plane icon.
 */
export default function DirectMessageIcon({
  size = 20,
  color = "currentColor",
  strokeWidth = 2,
  filled = false,
  style = {}
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? color : "none"}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block", flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      <path
        d="M22 3 15.2 21.2 10.1 13.9 2.8 8.8 22 3Z"
        fill={filled ? color : "none"}
        stroke={color}
      />
      <path d="M22 3 10.1 13.9" stroke={filled ? "#09090b" : color} strokeWidth={filled ? strokeWidth * 0.95 : strokeWidth} />
    </svg>
  );
}
