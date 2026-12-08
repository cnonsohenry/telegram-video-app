import React from "react";
import { StarMark } from "./StarEmblems";
import { BRAND_DISPLAY_FONT_STYLE } from "../utils/creatorTypography";

/**
 * Enterprise Obsidian visual identity aligned with AdminDashboard (Cloudflare CF system).
 * Precision rounded emblem, crisp geometric wordmark, structural hairlines, and orange (#f6821f) focal accents.
 */

export function AtelierCrest({ size = 22, style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <rect
        x="3.25"
        y="4.25"
        width="17.5"
        height="15.5"
        rx="3.2"
        stroke="rgba(243, 244, 246, 0.8)"
        strokeWidth="1.35"
      />
      <path
        d="M7.2 8.2H8.9M15.1 15.8H16.8"
        stroke="rgba(209, 213, 219, 0.65)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="3.3" stroke="rgba(209, 213, 219, 0.9)" strokeWidth="1.3" />
      <circle cx="12" cy="12" r="1.15" fill="#d1d5db" />
    </svg>
  );
}

export function AtelierWordmark({ variant = "mobile", showCrest = false, style = {} }) {
  const isMobile = variant === "mobile";
  const isRail = variant === "rail";

  const fontSize = isMobile ? "21px" : isRail ? "22px" : "24px";
  const crestSize = isMobile ? 19 : isRail ? 20 : 21;

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: isMobile ? "7px" : "8px",
        userSelect: "none",
        lineHeight: 1,
        ...style
      }}
    >
      {showCrest && <AtelierCrest size={crestSize} />}
      <span
        style={{
          display: "inline-flex",
          alignItems: "baseline",
          gap: "1px",
          fontSize,
          ...BRAND_DISPLAY_FONT_STYLE
        }}
      >
        <span style={{ color: "#ffffff" }}>Naija</span>
        <span style={{ color: "#d1d5db" }}>homemade</span>
      </span>
    </span>
  );
}

export function AtelierHomeGlyph({ size = 21, active = false, solid = false, color = "currentColor", accentColor = "#d1d5db", style = {} }) {
  const isSolidActive = active && solid;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      {/* Architectural pitched pavilion silhouette */}
      <path
        d="M3.75 10.6L12 3.75L20.25 10.6V18.75C20.25 19.58 19.58 20.25 18.75 20.25H5.25C4.42 20.25 3.75 19.58 3.75 18.75V10.6Z"
        stroke={color}
        strokeWidth={solid ? "2.15" : (active ? "2" : "1.55")}
        strokeLinejoin="round"
        fill={active ? (solid ? color : "currentColor") : "none"}
        fillOpacity={active ? (solid ? "1" : "0.14") : "0"}
      />
      {/* Recessed gallery portal threshold */}
      <path
        d="M9.75 20.25V14.4C9.75 13.71 10.31 13.15 11 13.15H13C13.69 13.15 14.25 13.71 14.25 14.4V20.25Z"
        stroke={isSolidActive ? "#0a0b0d" : (active ? accentColor : color)}
        fill={isSolidActive ? "#0a0b0d" : "none"}
        strokeWidth={solid ? "2.05" : (active ? "2" : "1.5")}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AtelierExploreGlyph({ size = 21, active = false, solid = false, color = "currentColor", accentColor = "#d1d5db", style = {} }) {
  const isSolidActive = active && solid;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <circle
        cx="12"
        cy="12"
        r="8.75"
        stroke={color}
        strokeWidth={solid ? "2.15" : (active ? "2" : "1.55")}
        fill={active ? (solid ? color : "currentColor") : "none"}
        fillOpacity={active ? (solid ? "1" : "0.12") : "0"}
      />
      {/* Architectural compass needle */}
      <path
        d="M15.4 8.6L13.3 13.3L8.6 15.4L10.7 10.7L15.4 8.6Z"
        stroke={isSolidActive ? "#0a0b0d" : (active ? accentColor : color)}
        strokeWidth={solid ? "1.9" : (active ? "1.8" : "1.45")}
        strokeLinejoin="round"
        fill={isSolidActive ? "#0a0b0d" : (active ? accentColor : "none")}
        fillOpacity={isSolidActive ? "1" : (active ? "0.28" : "0")}
      />
      <circle cx="12" cy="12" r="1.15" fill={isSolidActive ? color : (active ? accentColor : color)} />
    </svg>
  );
}

export function AtelierFollowingGlyph({ size = 20, active = false, color = "currentColor", accentColor = "#d1d5db", style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <circle
        cx="10"
        cy="8.25"
        r="3.25"
        stroke={color}
        strokeWidth={active ? "1.9" : "1.5"}
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? "0.14" : "0"}
      />
      <path
        d="M4.25 19.25C4.25 16.05 6.82 13.75 10 13.75C12.2 13.75 14.12 14.88 15.05 16.6"
        stroke={color}
        strokeWidth={active ? "1.9" : "1.5"}
        strokeLinecap="round"
      />
      <path
        d="M15.8 11.75L17.4 13.35L20.5 10.1"
        stroke={active ? accentColor : color}
        strokeWidth={active ? "2" : "1.55"}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AtelierCommunityGlyph({ size = 20, active = false, color = "currentColor", accentColor = "#d1d5db", style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <circle
        cx="9.2"
        cy="9"
        r="2.9"
        stroke={color}
        strokeWidth={active ? "1.85" : "1.5"}
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? "0.14" : "0"}
      />
      <circle
        cx="16"
        cy="10"
        r="2.25"
        stroke={active ? accentColor : color}
        strokeWidth={active ? "1.75" : "1.45"}
      />
      <path
        d="M3.75 19C3.75 16.15 6.18 14.1 9.2 14.1C12.22 14.1 14.65 16.15 14.65 19"
        stroke={color}
        strokeWidth={active ? "1.85" : "1.5"}
        strokeLinecap="round"
      />
      <path
        d="M15.7 14.6C17.85 14.85 19.65 16.45 19.85 18.85"
        stroke={active ? accentColor : color}
        strokeWidth={active ? "1.75" : "1.45"}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AtelierCreatorsGlyph({ size = 20, active = false, color = "currentColor", accentColor = "#d1d5db", style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      {/* Bespoke four-point gallery star + satellite diamond */}
      <path
        d="M11 3.5L12.85 9.15L18.5 11L12.85 12.85L11 18.5L9.15 12.85L3.5 11L9.15 9.15L11 3.5Z"
        stroke={color}
        strokeWidth={active ? "1.85" : "1.5"}
        strokeLinejoin="round"
        fill={active ? accentColor : "none"}
        fillOpacity={active ? "0.22" : "0"}
      />
      <path
        d="M18.2 15.2L18.9 17.3L21 18L18.9 18.7L18.2 20.8L17.5 18.7L15.4 18L17.5 17.3L18.2 15.2Z"
        stroke={active ? accentColor : color}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AtelierProfileGlyph({ size = 21, active = false, solid = false, color = "currentColor", accentColor = "#d1d5db", style = {} }) {
  const isSolidActive = active && solid;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <circle
        cx="12"
        cy="8.5"
        r="3.4"
        stroke={color}
        strokeWidth={solid ? "2.15" : (active ? "1.95" : "1.55")}
        fill={active ? (solid ? color : "currentColor") : "none"}
        fillOpacity={active ? (solid ? "1" : "0.14") : "0"}
      />
      {isSolidActive ? (
        <path
          d="M5 19.75C5.6 15.95 8.5 13.85 12 13.85C15.5 13.85 18.4 15.95 19 19.75Z"
          fill={color}
          stroke={color}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M5.25 19.5C5.65 15.95 8.5 13.85 12 13.85C15.5 13.85 18.35 15.95 18.75 19.5"
          stroke={active ? accentColor : color}
          strokeWidth={solid ? "2.15" : (active ? "1.95" : "1.55")}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function AtelierSearchGlyph({ size = 18, color = "currentColor", strokeWidth = 2.1, style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <circle cx="10.75" cy="10.75" r="6.75" stroke={color} strokeWidth={strokeWidth} />
      <path d="M15.75 15.75L20.5 20.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
}

export function AtelierBellGlyph({ size = 21, color = "currentColor", strokeWidth = 2.0, style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      <path
        d="M6.4 10.3C6.4 7.05 8.9 4.5 12 4.5C15.1 4.5 17.6 7.05 17.6 10.3V14.25L19.45 16.85C19.65 17.13 19.45 17.5 19.1 17.5H4.9C4.55 17.5 4.35 17.13 4.55 16.85L6.4 14.25V10.3Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M9.95 19.85C10.55 20.55 13.45 20.55 14.05 19.85" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
}

export function AtelierCategoryGlyph({ name = "knacks", size = 20 }) {
  const key = String(name || "").toLowerCase();
  if (key === "vip" || key === "premium") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 3.25L14.55 9.15L20.75 9.85L16.1 14.1L17.3 20.25L12 17.15L6.7 20.25L7.9 14.1L3.25 9.85L9.45 9.15L12 3.25Z"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (key === "trends") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 16.5L9.5 11L13.5 14.5L20 7.5M20 7.5H15.2M20 7.5V12.2"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (key === "hotties") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="6.75" height="6.75" rx="1.6" stroke="currentColor" strokeWidth="1.45" />
        <rect x="13.25" y="4" width="6.75" height="6.75" rx="1.6" stroke="currentColor" strokeWidth="1.45" />
        <rect x="4" y="13.25" width="6.75" height="6.75" rx="1.6" stroke="currentColor" strokeWidth="1.45" />
        <rect x="13.25" y="13.25" width="6.75" height="6.75" rx="1.6" stroke="currentColor" strokeWidth="1.45" />
      </svg>
    );
  }
  if (key === "baddies") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 4.25L19.25 9.65L12 19.75L4.75 9.65L12 4.25Z"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinejoin="round"
        />
        <path d="M5.2 9.65H18.8" stroke="currentColor" strokeWidth="1.25" />
      </svg>
    );
  }
  if (key === "amateurs") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.45" />
        <circle cx="12" cy="12" r="3.1" stroke="currentColor" strokeWidth="1.35" />
      </svg>
    );
  }
  // Default: Knacks — precision cinema play frame
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.45" />
      <path d="M10.2 8.95L15.6 12L10.2 15.05V8.95Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function AtelierShareGlyph({ size = 20, color = "currentColor", style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0, ...style }}
    >
      {/* TikTok-style fat dwarf head & short chunky curved share arrow */}
      <path
        d="M12.2 4.35C12.2 3.12 13.65 2.55 14.48 3.42C16.48 5.52 18.65 7.72 20.52 9.85C21.32 10.75 21.32 12.1 20.52 13.0C18.65 15.12 16.48 17.32 14.48 19.42C13.65 20.28 12.2 19.72 12.2 18.48V15.95C8.65 15.8 6.45 16.65 4.95 18.65C4.02 19.9 2.15 19.28 2.45 17.65C3.65 11.65 7.05 7.65 12.2 7.65V4.35Z"
        fill={color}
      />
    </svg>
  );
}

/**
 * Unboxed faceted gold Star emblem for Premium videos (clean contrast via drop shadow).
 */
export function AtelierVipSeal({ compact = false, style = {} }) {
  return (
    <span
      data-premium-star="true"
      aria-label="Premium video"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: "transparent",
        backgroundColor: "transparent",
        border: "none",
        padding: 0,
        lineHeight: 1,
        pointerEvents: "none",
        filter: "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.88))",
        ...style
      }}
    >
      <StarMark size={compact ? 15 : 19} tone="gold" />
    </span>
  );
}

/**
 * Calm frosted obsidian top-left pill displaying Star unlock price (or unlocked state) on premium cards & feed posts.
 */
export function AtelierStarUnlockTag({
  stars = 3,
  unlocked = false,
  compact = false,
  showUsd = false,
  usdText = "",
  starsOnly = false,
  style = {}
}) {
  const starCount = Math.max(1, Math.round(Number(stars || 3)));
  const starUnit = starCount === 1 ? "Star" : "Stars";
  const label = unlocked
    ? (compact ? "Unlocked" : "VIP Unlocked")
    : starsOnly
      ? `${starCount}`
      : (compact ? `${starCount} ${starUnit}` : `Unlock · ${starCount} ${starUnit}`);

  return (
    <span
      data-atelier-star-unlock-tag="true"
      title={unlocked ? "VIP Unlocked" : `Watch with ${starCount} ${starUnit}${usdText ? ` (${usdText})` : ""}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: compact ? "4px" : "5px",
        padding: compact ? (starsOnly ? "2.5px 6px" : "3px 7.5px") : "4.5px 10px",
        borderRadius: "9999px",
        background: "rgba(10, 11, 13, 0.68)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        border: "none",
        boxShadow: "0 2px 10px rgba(0, 0, 0, 0.42)",
        color: "#f4f4f5",
        fontSize: compact ? "10.5px" : "11.5px",
        fontWeight: "600",
        fontVariantNumeric: "tabular-nums",
        letterSpacing: "0.01em",
        lineHeight: 1.15,
        whiteSpace: "nowrap",
        pointerEvents: "none",
        userSelect: "none",
        ...style
      }}
    >
      <StarMark size={compact ? 10 : 12} tone="gold" />
      <span>{label}</span>
      {!unlocked && showUsd && usdText && (
        <span style={{ color: "rgba(244, 244, 245, 0.68)", fontWeight: "500" }}>
          · {usdText}
        </span>
      )}
    </span>
  );
}
