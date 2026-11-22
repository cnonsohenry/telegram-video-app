import React from "react";

/**
 * Shared Cloudflare-inspired Enterprise Admin Design System.
 * Monochrome obsidian surfaces (#0a0b0d / #111215 / #17191d), hairline borders (#22252c),
 * Cloudflare Orange (#f6821f) focal accent, and dot-based semantic status pills.
 */

export const CF = {
  bgCanvas: "#0a0b0d",
  bgSurface: "#111215",
  bgElevated: "#17191d",
  bgHover: "#1b1e24",
  borderSubtle: "#22252c",
  borderStrong: "#2e323b",
  borderFocus: "rgba(246, 130, 31, 0.55)",

  textPrimary: "#f3f4f6",
  textSecondary: "#9ca3af",
  textMuted: "#6b7280",

  accent: "#f6821f",
  accentHover: "#fb923c",
  accentBg: "rgba(246, 130, 31, 0.10)",
  accentBorder: "rgba(246, 130, 31, 0.35)",
  accentTextOnFill: "#0a0b0d",

  // Strictly semantic indicator tones (status dots, critical alerts, telemetry health)
  success: "#22c55e",
  successBg: "rgba(34, 197, 94, 0.10)",
  successBorder: "rgba(34, 197, 94, 0.25)",

  warning: "#eab308",
  warningBg: "rgba(234, 179, 8, 0.10)",
  warningBorder: "rgba(234, 179, 8, 0.25)",

  danger: "#ef4444",
  dangerBg: "rgba(239, 68, 68, 0.10)",
  dangerBorder: "rgba(239, 68, 68, 0.25)",

  mono: "'JetBrains Mono', 'SFMono-Regular', Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
  sans: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
};

export const cfStyles = {
  card: {
    background: CF.bgSurface,
    border: `1px solid ${CF.borderSubtle}`,
    borderRadius: "6px",
    padding: "18px 20px"
  },
  panelHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "12px",
    padding: "14px 18px",
    borderBottom: `1px solid ${CF.borderSubtle}`,
    background: CF.bgSurface
  },
  tableContainer: {
    background: CF.bgSurface,
    border: `1px solid ${CF.borderSubtle}`,
    borderRadius: "6px",
    overflow: "hidden"
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontVariantNumeric: "tabular-nums"
  },
  th: {
    textAlign: "left",
    padding: "10px 16px",
    fontSize: "11px",
    fontWeight: "600",
    color: CF.textSecondary,
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    background: CF.bgElevated,
    borderBottom: `1px solid ${CF.borderSubtle}`,
    whiteSpace: "nowrap",
    userSelect: "none"
  },
  tr: {
    borderBottom: `1px solid ${CF.borderSubtle}`,
    transition: "background 0.12s ease"
  },
  td: {
    padding: "12px 16px",
    fontSize: "13px",
    color: CF.textPrimary,
    verticalAlign: "middle"
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: CF.bgElevated,
    border: `1px solid ${CF.borderStrong}`,
    borderRadius: "6px",
    padding: "8px 12px",
    color: CF.textPrimary,
    fontSize: "13px",
    outline: "none"
  },
  select: {
    background: CF.bgElevated,
    border: `1px solid ${CF.borderStrong}`,
    color: CF.textPrimary,
    padding: "7px 10px",
    borderRadius: "6px",
    fontSize: "12px",
    fontWeight: "500",
    outline: "none",
    cursor: "pointer"
  },
  btnSecondary: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "7px 12px",
    background: CF.bgElevated,
    border: `1px solid ${CF.borderStrong}`,
    borderRadius: "6px",
    color: CF.textPrimary,
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
    transition: "background 0.12s ease, border-color 0.12s ease",
    whiteSpace: "nowrap"
  },
  btnPrimary: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "7px 14px",
    background: CF.accent,
    border: `1px solid ${CF.accent}`,
    borderRadius: "6px",
    color: CF.accentTextOnFill,
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
    transition: "background 0.12s ease",
    whiteSpace: "nowrap"
  },
  btnDanger: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "7px 12px",
    background: CF.dangerBg,
    border: `1px solid ${CF.dangerBorder}`,
    borderRadius: "6px",
    color: CF.danger,
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
    whiteSpace: "nowrap"
  },
  iconBtn: {
    background: CF.bgElevated,
    border: `1px solid ${CF.borderStrong}`,
    color: CF.textSecondary,
    width: "30px",
    height: "30px",
    borderRadius: "6px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    transition: "background 0.12s ease, color 0.12s ease"
  },
  pillBase: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "2px 8px",
    borderRadius: "4px",
    fontSize: "11px",
    fontWeight: "600",
    border: `1px solid ${CF.borderStrong}`,
    background: CF.bgElevated,
    color: CF.textSecondary,
    whiteSpace: "nowrap",
    lineHeight: 1.4
  },
  modalOverlay: {
    position: "fixed",
    inset: 0,
    backgroundColor: "rgba(4, 5, 7, 0.80)",
    backdropFilter: "blur(6px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 99999,
    padding: "16px"
  },
  modalBox: {
    background: CF.bgSurface,
    border: `1px solid ${CF.borderStrong}`,
    borderRadius: "8px",
    padding: "22px",
    width: "100%",
    maxWidth: "460px",
    boxShadow: "0 20px 50px rgba(0, 0, 0, 0.75)"
  },
  modalHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: "14px",
    marginBottom: "18px",
    borderBottom: `1px solid ${CF.borderSubtle}`
  },
  paginationBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "10px 16px",
    borderTop: `1px solid ${CF.borderSubtle}`,
    background: CF.bgSurface,
    flexWrap: "wrap",
    gap: "12px"
  },
  pageBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    background: CF.bgElevated,
    border: `1px solid ${CF.borderStrong}`,
    color: CF.textPrimary,
    padding: "5px 10px",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "12px",
    fontWeight: "500"
  },
  pageBtnDisabled: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    background: CF.bgSurface,
    border: `1px solid ${CF.borderSubtle}`,
    color: CF.textMuted,
    padding: "5px 10px",
    borderRadius: "6px",
    cursor: "not-allowed",
    fontSize: "12px",
    fontWeight: "500"
  }
};

/**
 * Monochrome enterprise badge with an optional semantic status dot.
 * Replaces multi-colored rainbow pills across all tables and cards.
 */
export function cfBadgeStyle(variant = "neutral") {
  if (variant === "accent") {
    return {
      ...cfStyles.pillBase,
      background: CF.accentBg,
      border: `1px solid ${CF.accentBorder}`,
      color: CF.accent
    };
  }
  if (variant === "success") {
    return {
      ...cfStyles.pillBase,
      background: CF.successBg,
      border: `1px solid ${CF.successBorder}`,
      color: CF.textPrimary
    };
  }
  if (variant === "warning") {
    return {
      ...cfStyles.pillBase,
      background: CF.warningBg,
      border: `1px solid ${CF.warningBorder}`,
      color: CF.textPrimary
    };
  }
  if (variant === "danger") {
    return {
      ...cfStyles.pillBase,
      background: CF.dangerBg,
      border: `1px solid ${CF.dangerBorder}`,
      color: CF.textPrimary
    };
  }
  return { ...cfStyles.pillBase };
}

export function getStatusDotColor(variant) {
  switch (variant) {
    case "success":
      return CF.success;
    case "warning":
      return CF.warning;
    case "danger":
      return CF.danger;
    case "accent":
      return CF.accent;
    default:
      return CF.textMuted;
  }
}

export function CfStatusPill({ tone = "neutral", label, mono = false, style = {} }) {
  return React.createElement(
    "span",
    { style: { ...cfBadgeStyle(tone), ...(mono ? { fontFamily: CF.mono } : {}), ...style } },
    React.createElement("span", {
      style: {
        width: "6px",
        height: "6px",
        borderRadius: "50%",
        background: getStatusDotColor(tone),
        flexShrink: 0
      }
    }),
    React.createElement("span", null, label)
  );
}

/**
 * Restrained monochrome / slate + single-orange category palette for bar segments & badges.
 */
export const CF_CATEGORY_COLORS = {
  premium: CF.accent,
  vip: CF.accent,
  baddies: "#e5e7eb",
  knacks: "#9ca3af",
  hotties: "#6b7280",
  amateurs: "#4b5563",
  college: "#d1d5db",
  shorts: "#52525b"
};

export function cfCategoryBadgeStyle(category) {
  const key = String(category || "").toLowerCase();
  const isVip = key === "premium" || key === "vip";
  return {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 7px",
    borderRadius: "4px",
    fontSize: "10px",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    background: isVip ? CF.accentBg : CF.bgElevated,
    border: `1px solid ${isVip ? CF.accentBorder : CF.borderStrong}`,
    color: isVip ? CF.accent : CF.textSecondary,
    whiteSpace: "nowrap"
  };
}

/**
 * Cloudflare-style filter segmented tab button styling.
 */
export function cfSegmentBtnStyle(active) {
  return {
    padding: "6px 12px",
    borderRadius: "6px",
    fontSize: "12px",
    fontWeight: active ? "600" : "500",
    cursor: "pointer",
    border: "1px solid",
    borderColor: active ? CF.accentBorder : CF.borderStrong,
    background: active ? CF.accentBg : CF.bgElevated,
    color: active ? CF.accent : CF.textSecondary,
    transition: "all 0.12s ease",
    whiteSpace: "nowrap"
  };
}
