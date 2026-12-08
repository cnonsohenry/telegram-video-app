import React from "react";

/**
 * Shared Fluid/Flow Calm Enterprise Admin Design System.
 * Harmonized with the consumer app: Obsidian surfaces (#0a0b0d / #111215 / #17191d),
 * soft translucent hairlines, Calm Flow Blue (#78b2e0) accent, Atelier Ivory pills,
 * frosted blur overlays, and smooth cubic-bezier(0.22, 1, 0.36, 1) motion.
 */

export const CF = {
  bgCanvas: "#0a0b0d",
  bgSurface: "#111215",
  bgElevated: "#17191d",
  bgHover: "rgba(255, 255, 255, 0.045)",
  bgGlass: "rgba(10, 11, 13, 0.84)",
  borderSubtle: "rgba(255, 255, 255, 0.065)",
  borderStrong: "rgba(255, 255, 255, 0.11)",
  borderFocus: "rgba(120, 178, 224, 0.55)",

  textPrimary: "#f3f4f6",
  textSecondary: "#9ca3af",
  textMuted: "#6b7280",

  accent: "#78b2e0",
  accentHover: "#93c5fd",
  accentBg: "rgba(120, 178, 224, 0.12)",
  accentBorder: "rgba(120, 178, 224, 0.28)",
  accentTextOnFill: "#0a0b0d",

  ivory: "#f3f4f6",
  ivoryHover: "#e5e7eb",
  ivoryInk: "#0a0b0d",

  // Calm semantic indicator tones (status dots, critical alerts, telemetry health)
  success: "#4ade80",
  successBg: "rgba(74, 222, 128, 0.10)",
  successBorder: "rgba(74, 222, 128, 0.24)",

  warning: "#fbbf24",
  warningBg: "rgba(251, 191, 36, 0.10)",
  warningBorder: "rgba(251, 191, 36, 0.24)",

  danger: "#fb7185",
  dangerBg: "rgba(244, 63, 94, 0.11)",
  dangerBorder: "rgba(244, 63, 94, 0.26)",

  ease: "cubic-bezier(0.22, 1, 0.36, 1)",
  mono: "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace",
  sans: "var(--font-sans, 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif)",
  display: "var(--font-editorial, 'Space Grotesk', 'Plus Jakarta Sans', 'Inter', sans-serif)"
};

export const cfStyles = {
  card: {
    background: CF.bgSurface,
    border: `1px solid ${CF.borderSubtle}`,
    borderRadius: "16px",
    padding: "20px 22px",
    transition: `border-color 0.22s ${CF.ease}, background 0.22s ${CF.ease}, box-shadow 0.24s ${CF.ease}`
  },
  panelHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "12px",
    padding: "16px 20px",
    borderBottom: `1px solid ${CF.borderSubtle}`,
    background: "transparent"
  },
  tableContainer: {
    background: CF.bgSurface,
    border: `1px solid ${CF.borderSubtle}`,
    borderRadius: "16px",
    overflow: "hidden"
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontVariantNumeric: "tabular-nums"
  },
  th: {
    textAlign: "left",
    padding: "12px 16px",
    fontSize: "11px",
    fontWeight: "600",
    color: CF.textSecondary,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    background: "rgba(255, 255, 255, 0.025)",
    borderBottom: `1px solid ${CF.borderSubtle}`,
    whiteSpace: "nowrap",
    userSelect: "none"
  },
  tr: {
    borderBottom: `1px solid ${CF.borderSubtle}`,
    transition: `background 0.18s ${CF.ease}`
  },
  td: {
    padding: "13px 16px",
    fontSize: "13px",
    color: CF.textPrimary,
    verticalAlign: "middle"
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: CF.bgElevated,
    border: `1px solid ${CF.borderSubtle}`,
    borderRadius: "12px",
    padding: "9px 14px",
    color: CF.textPrimary,
    fontSize: "13px",
    outline: "none",
    transition: `border-color 0.18s ${CF.ease}, box-shadow 0.18s ${CF.ease}, background 0.18s ${CF.ease}`
  },
  select: {
    background: CF.bgElevated,
    border: `1px solid ${CF.borderSubtle}`,
    color: CF.textPrimary,
    padding: "7px 14px",
    borderRadius: "9999px",
    fontSize: "12px",
    fontWeight: "500",
    outline: "none",
    cursor: "pointer",
    transition: `border-color 0.18s ${CF.ease}, background 0.18s ${CF.ease}`
  },
  btnSecondary: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "8px 15px",
    background: CF.bgElevated,
    border: `1px solid ${CF.borderSubtle}`,
    borderRadius: "9999px",
    color: CF.textPrimary,
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
    transition: `all 0.18s ${CF.ease}`,
    whiteSpace: "nowrap"
  },
  btnPrimary: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "8px 16px",
    background: CF.ivory,
    border: "1px solid transparent",
    borderRadius: "9999px",
    color: CF.ivoryInk,
    fontSize: "12px",
    fontWeight: "700",
    cursor: "pointer",
    transition: `all 0.18s ${CF.ease}`,
    whiteSpace: "nowrap"
  },
  btnDanger: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    padding: "8px 14px",
    background: CF.dangerBg,
    border: `1px solid ${CF.dangerBorder}`,
    borderRadius: "9999px",
    color: CF.danger,
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
    transition: `all 0.18s ${CF.ease}`,
    whiteSpace: "nowrap"
  },
  iconBtn: {
    background: CF.bgElevated,
    border: `1px solid ${CF.borderSubtle}`,
    color: CF.textSecondary,
    width: "34px",
    height: "34px",
    borderRadius: "50%",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    transition: `all 0.18s ${CF.ease}`
  },
  pillBase: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "3px 10px",
    borderRadius: "9999px",
    fontSize: "11px",
    fontWeight: "600",
    border: `1px solid ${CF.borderSubtle}`,
    background: CF.bgElevated,
    color: CF.textSecondary,
    whiteSpace: "nowrap",
    lineHeight: 1.4
  },
  modalOverlay: {
    position: "fixed",
    inset: 0,
    backgroundColor: "rgba(6, 8, 12, 0.62)",
    backdropFilter: "blur(18px)",
    WebkitBackdropFilter: "blur(18px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 99999,
    padding: "16px",
    animation: `adminFadeIn 0.18s ${CF.ease}`
  },
  modalBox: {
    background: "rgba(17, 18, 21, 0.96)",
    border: `1px solid ${CF.borderStrong}`,
    borderRadius: "20px",
    padding: "24px",
    width: "100%",
    maxWidth: "460px",
    boxShadow: "0 24px 64px rgba(0, 0, 0, 0.65)",
    animation: `adminModalIn 0.22s ${CF.ease}`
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
    padding: "12px 18px",
    borderTop: `1px solid ${CF.borderSubtle}`,
    background: "transparent",
    flexWrap: "wrap",
    gap: "12px"
  },
  pageBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    background: CF.bgElevated,
    border: `1px solid ${CF.borderSubtle}`,
    color: CF.textPrimary,
    padding: "6px 12px",
    borderRadius: "9999px",
    cursor: "pointer",
    fontSize: "12px",
    fontWeight: "500",
    transition: `all 0.16s ${CF.ease}`
  },
  pageBtnDisabled: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    background: "transparent",
    border: `1px solid ${CF.borderSubtle}`,
    color: CF.textMuted,
    padding: "6px 12px",
    borderRadius: "9999px",
    cursor: "not-allowed",
    fontSize: "12px",
    fontWeight: "500",
    opacity: 0.55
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
 * Restrained monochrome / slate + calm blue category palette for bar segments & badges.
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
    padding: "3px 9px",
    borderRadius: "9999px",
    fontSize: "10px",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    background: isVip ? CF.accentBg : CF.bgElevated,
    border: `1px solid ${isVip ? CF.accentBorder : CF.borderSubtle}`,
    color: isVip ? CF.accent : CF.textSecondary,
    whiteSpace: "nowrap"
  };
}

/**
 * Calm pill segmented tab button styling.
 */
export function cfSegmentBtnStyle(active) {
  return {
    padding: "7px 14px",
    borderRadius: "9999px",
    fontSize: "12px",
    fontWeight: active ? "600" : "500",
    cursor: "pointer",
    border: "1px solid",
    borderColor: active ? CF.accentBorder : "transparent",
    background: active ? CF.accentBg : "transparent",
    color: active ? CF.accent : CF.textSecondary,
    transition: `all 0.18s ${CF.ease}`,
    whiteSpace: "nowrap"
  };
}
