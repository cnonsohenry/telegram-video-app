import React, { useId } from "react";

/**
 * Architectural faceted champagne-gold Star mark.
 * Replaces system star emojis with consistent, crisp metallic SVG artwork.
 */
export function StarMark({ size = 14, tone = "gold", style = {} }) {
  const uid = useId().replace(/:/g, "");
  const gradA = `nhmStarTop_${uid}`;
  const gradB = `nhmStarBottom_${uid}`;

  if (tone === "mono") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        style={{ display: "inline-block", verticalAlign: "-0.12em", flexShrink: 0, ...style }}
      >
        <path
          d="M12 2.25L14.78 8.32L21.38 9.07L16.48 13.56L17.8 20.06L12 16.78L6.2 20.06L7.52 13.56L2.62 9.07L9.22 8.32L12 2.25Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  const isMuted = tone === "muted";
  const topStart = isMuted ? "#d4d4d8" : "#f7e7b4";
  const topEnd = isMuted ? "#a1a1aa" : "#d4af37";
  const bottomStart = isMuted ? "#71717a" : "#b8902e";
  const bottomEnd = isMuted ? "#52525b" : "#8c691c";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "inline-block", verticalAlign: "-0.12em", flexShrink: 0, ...style }}
    >
      <defs>
        <linearGradient id={gradA} x1="4" y1="2" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={topStart} />
          <stop offset="100%" stopColor={topEnd} />
        </linearGradient>
        <linearGradient id={gradB} x1="12" y1="9" x2="18" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={bottomStart} />
          <stop offset="100%" stopColor={bottomEnd} />
        </linearGradient>
      </defs>
      {/* Upper lit facet */}
      <path
        d="M12 2.2L14.85 8.28L21.5 9.08L16.58 13.6L17.88 20.15L12 16.86L6.12 20.15L7.42 13.6L2.5 9.08L9.15 8.28L12 2.2Z"
        fill={`url(#${gradA})`}
      />
      {/* Lower shaded bevel facet */}
      <path
        d="M12 12.15L21.5 9.08L16.58 13.6L17.88 20.15L12 16.86V12.15Z"
        fill={`url(#${gradB})`}
        opacity="0.55"
      />
      {/* Specular center ridge */}
      <path
        d="M12 2.2V12.15L9.15 8.28L12 2.2Z"
        fill="#ffffff"
        opacity={isMuted ? "0.22" : "0.38"}
      />
    </svg>
  );
}

/**
 * Tabular inline numeral + StarMark pair so prices & balances render uniformly.
 */
export function StarAmount({
  amount,
  size = 13,
  tone = "gold",
  suffix = "",
  prefix = "",
  gap = 4,
  style = {},
  iconFirst = true
}) {
  const num = Math.max(0, Math.round(Number(amount || 0)));
  const formatted = num.toLocaleString();
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: `${gap}px`,
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1,
        ...style
      }}
    >
      {iconFirst && <StarMark size={size} tone={tone} />}
      <span>
        {prefix}
        {formatted}
        {suffix}
      </span>
      {!iconFirst && <StarMark size={size} tone={tone} />}
    </span>
  );
}

/**
 * Luxury geometric SVG illustrations for Collectible Gifts.
 * Avoids platform emojis in favor of crisp precision vector craft.
 */
export function GiftEmblem({ giftId = "rose", size = 34, accent = "#e5c16c", style = {} }) {
  const uid = useId().replace(/:/g, "");
  const gradId = `nhmGift_${giftId}_${uid}`;
  const id = String(giftId || "rose").toLowerCase();

  const palette = {
    rose: ["#fda4af", "#e11d48"],
    flame: ["#fcd34d", "#d97706"],
    kiss: ["#fda4af", "#be123c"],
    champagne: ["#f7e7b4", "#b8902e"],
    perfume: ["#e9d5ff", "#9333ea"],
    bag: ["#f4f4f5", "#9ca3af"],
    diamond: ["#bae6fd", "#0284c7"],
    crown: ["#f7e7b4", "#b8902e"]
  }[id] || [accent || "#f7e7b4", "#b8902e"];

  const wrapStyle = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    ...style
  };

  return (
    <span style={wrapStyle} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id={gradId} x1="6" y1="4" x2="30" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette[0]} />
            <stop offset="100%" stopColor={palette[1]} />
          </linearGradient>
        </defs>

        {id === "rose" && (
          <>
            <path
              d="M18 19C13.8 19 10.5 15.8 10.5 11.7C10.5 8.8 12.6 6.5 15.3 6.5C16.6 6.5 17.5 7.2 18 8.1C18.5 7.2 19.4 6.5 20.7 6.5C23.4 6.5 25.5 8.8 25.5 11.7C25.5 15.8 22.2 19 18 19Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              fill={`url(#${gradId})`}
              fillOpacity="0.16"
            />
            <path
              d="M15.2 11.5C15.2 10 16.4 8.9 18 8.9C19.6 8.9 20.8 10 20.8 11.5C20.8 13.4 18 15.2 18 15.2C18 15.2 15.2 13.4 15.2 11.5Z"
              fill={`url(#${gradId})`}
              opacity="0.7"
            />
            <path d="M18 19V30.5" stroke={`url(#${gradId})`} strokeWidth="1.75" strokeLinecap="round" />
            <path
              d="M18 24.5C20.5 24.5 22.5 23 23.2 21C20.7 21 18.8 22.3 18 24.5Z"
              fill={`url(#${gradId})`}
              opacity="0.75"
            />
          </>
        )}

        {id === "flame" && (
          <>
            <path
              d="M18.6 5.2C19.8 9.2 25.2 12.1 25.2 18.6C25.2 23.8 21.9 28.5 17.8 28.5C13.6 28.5 10.8 24.7 10.8 20.2C10.8 16.5 12.9 13.9 14.3 12.5C14.1 14.7 15.1 16 15.9 16.3C15.2 12.7 16.6 8.2 18.6 5.2Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinejoin="round"
              fill={`url(#${gradId})`}
              fillOpacity="0.18"
            />
            <path
              d="M18 28.5C16.1 28.5 14.8 26.8 14.8 24.6C14.8 22.1 16.7 20.2 18 18.6C19.3 20.2 21.2 22.1 21.2 24.6C21.2 26.8 19.9 28.5 18 28.5Z"
              fill={`url(#${gradId})`}
              opacity="0.82"
            />
          </>
        )}

        {id === "kiss" && (
          <>
            <circle cx="18" cy="18" r="12.5" stroke={`url(#${gradId})`} strokeWidth="1.2" strokeOpacity="0.45" />
            <path
              d="M10.2 18C12.1 15.3 14.4 14.3 16.2 15.3C16.9 15.7 17.4 16.2 18 16.2C18.6 16.2 19.1 15.7 19.8 15.3C21.6 14.3 23.9 15.3 25.8 18C23.5 21.2 20.8 22.6 18 22.6C15.2 22.6 12.5 21.2 10.2 18Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinejoin="round"
              fill={`url(#${gradId})`}
              fillOpacity="0.22"
            />
            <path d="M11.8 18.1C14.5 19.1 21.5 19.1 24.2 18.1" stroke={palette[0]} strokeWidth="1.15" strokeLinecap="round" opacity="0.85" />
          </>
        )}

        {id === "champagne" && (
          <>
            <path
              d="M13.2 7H22.8L21.9 15.6C21.7 18.1 20 19.9 18 19.9C16 19.9 14.3 18.1 14.1 15.6L13.2 7Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinejoin="round"
              fill={`url(#${gradId})`}
              fillOpacity="0.16"
            />
            <path d="M18 19.9V29M13.5 29H22.5" stroke={`url(#${gradId})`} strokeWidth="1.75" strokeLinecap="round" />
            <path d="M14.1 12.2H21.9" stroke={palette[0]} strokeWidth="1.2" opacity="0.7" />
            <circle cx="17" cy="9.7" r="0.9" fill={palette[0]} />
            <circle cx="19.3" cy="11" r="0.7" fill={palette[0]} />
          </>
        )}

        {id === "perfume" && (
          <>
            <rect
              x="14.2"
              y="6.5"
              width="7.6"
              height="4.2"
              rx="1"
              stroke={`url(#${gradId})`}
              strokeWidth="1.6"
              fill={`url(#${gradId})`}
              fillOpacity="0.25"
            />
            <path d="M15.8 10.7H20.2V13.2H15.8V10.7Z" fill={`url(#${gradId})`} opacity="0.85" />
            <rect
              x="9.5"
              y="13.2"
              width="17"
              height="16.3"
              rx="4"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              fill={`url(#${gradId})`}
              fillOpacity="0.16"
            />
            <rect
              x="12.8"
              y="16.6"
              width="10.4"
              height="8.8"
              rx="1.5"
              stroke={palette[0]}
              strokeWidth="1.1"
              strokeOpacity="0.65"
            />
          </>
        )}

        {id === "bag" && (
          <>
            <path
              d="M13.6 13.5V11.2C13.6 8.8 15.6 6.8 18 6.8C20.4 6.8 22.4 8.8 22.4 11.2V13.5"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <path
              d="M8.5 13.5H27.5L26 28.5H10L8.5 13.5Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinejoin="round"
              fill={`url(#${gradId})`}
              fillOpacity="0.15"
            />
            <path d="M9.1 17.5L18 20.2L26.9 17.5" stroke="#e5c16c" strokeWidth="1.25" strokeLinecap="round" />
            <rect x="16.6" y="19" width="2.8" height="3.2" rx="0.8" fill="#e5c16c" />
          </>
        )}

        {id === "diamond" && (
          <>
            <path
              d="M11.2 8.2H24.8L30 14.8L18 29L6 14.8L11.2 8.2Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinejoin="round"
              fill={`url(#${gradId})`}
              fillOpacity="0.18"
            />
            <path
              d="M6 14.8H30M11.2 8.2L14 14.8L18 29L22 14.8L24.8 8.2"
              stroke={palette[0]}
              strokeWidth="1.15"
              strokeLinejoin="round"
              opacity="0.72"
            />
            <path d="M14 14.8L18 8.2L22 14.8" stroke="#ffffff" strokeWidth="1.1" strokeLinejoin="round" opacity="0.55" />
          </>
        )}

        {id === "crown" && (
          <>
            <path
              d="M7.5 24.5L6.2 12.2L12.6 16.8L18 8.5L23.4 16.8L29.8 12.2L28.5 24.5H7.5Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              strokeLinejoin="round"
              fill={`url(#${gradId})`}
              fillOpacity="0.18"
            />
            <path d="M8.5 28H27.5" stroke={`url(#${gradId})`} strokeWidth="2" strokeLinecap="round" />
            <circle cx="18" cy="18.2" r="1.5" fill="#ffffff" opacity="0.82" />
            <circle cx="6.2" cy="10.4" r="1.1" fill={palette[0]} />
            <circle cx="18" cy="6.6" r="1.2" fill={palette[0]} />
            <circle cx="29.8" cy="10.4" r="1.1" fill={palette[0]} />
          </>
        )}

        {![ "rose", "flame", "kiss", "champagne", "perfume", "bag", "diamond", "crown" ].includes(id) && (
          <>
            <rect
              x="8.5"
              y="14"
              width="19"
              height="14.5"
              rx="2.5"
              stroke={`url(#${gradId})`}
              strokeWidth="1.75"
              fill={`url(#${gradId})`}
              fillOpacity="0.16"
            />
            <path d="M7.5 14H28.5V10.5H7.5V14Z" stroke={`url(#${gradId})`} strokeWidth="1.65" strokeLinejoin="round" />
            <path d="M18 10.5V28.5" stroke={palette[0]} strokeWidth="1.35" />
            <path
              d="M18 10.5C16.2 7.2 12.6 6.8 12.6 9.2C12.6 10.5 15.2 10.5 18 10.5ZM18 10.5C19.8 7.2 23.4 6.8 23.4 9.2C23.4 10.5 20.8 10.5 18 10.5Z"
              stroke={`url(#${gradId})`}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
    </span>
  );
}
