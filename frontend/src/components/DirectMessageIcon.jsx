import React from "react";

/**
 * Instagram-style chunky Messenger Direct Message speech bubble with lightning bolt.
 */
export default function DirectMessageIcon({
  size = 20,
  color = "currentColor",
  accentColor = "#0a0b0d",
  strokeWidth = 2.25,
  filled = false,
  solid = false,
  style = {}
}) {
  const isSolidFilled = filled || solid;
  const bubbleStroke = Math.max(Number(strokeWidth) || 2.25, 2.25);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      style={{ display: "block", flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      {/* Rounded fat speech bubble silhouette */}
      <path
        d="M12 2.6C6.75 2.6 2.65 6.48 2.65 11.3C2.65 14.08 3.98 16.56 6.08 18.15L5.72 21.35L8.92 19.6C9.9 19.86 10.94 20 12 20C17.25 20 21.35 16.12 21.35 11.3C21.35 6.48 17.25 2.6 12 2.6Z"
        fill={isSolidFilled ? color : "none"}
        stroke={color}
        strokeWidth={bubbleStroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Signature Instagram DM diagonal lightning pulse */}
      <path
        d="M6.6 13.45L10.8 8.75L13.2 11.15L17.4 9.05L13.2 13.75L10.8 11.35L6.6 13.45Z"
        fill={isSolidFilled ? accentColor : color}
        stroke={isSolidFilled ? accentColor : color}
        strokeWidth="0.65"
        strokeLinejoin="round"
      />
    </svg>
  );
}
