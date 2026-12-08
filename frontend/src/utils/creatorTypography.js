// Curated heavy display typography presets for creator display names:
// blends thick architectural sans with thick Royal, Crown, and Curly Swash faces (>= 700 weight).

const CREATOR_FONT_PRESETS = [
  {
    fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    fontWeight: "700",
    fontStyle: "normal",
    letterSpacing: "-0.015em"
  },
  {
    // Regal engraved imperial crown capitals
    fontFamily: "'Cinzel', Georgia, serif",
    fontWeight: "700",
    maxWeight: "800",
    fontStyle: "normal",
    letterSpacing: "0.025em"
  },
  {
    // Heavy plush curly swash-cap display
    fontFamily: "'Oleo Script Swash Caps', 'Playfair Display', Georgia, serif",
    fontWeight: "700",
    maxWeight: "700",
    fontStyle: "normal",
    letterSpacing: "0.01em"
  },
  {
    fontFamily: "'Space Grotesk', 'Inter', sans-serif",
    fontWeight: "700",
    fontStyle: "normal",
    letterSpacing: "-0.02em"
  },
  {
    // Ornamental royal crown swash serifs
    fontFamily: "'Cinzel Decorative', 'Cinzel', Georgia, serif",
    fontWeight: "700",
    maxWeight: "700",
    fontStyle: "normal",
    letterSpacing: "0.02em"
  },
  {
    // Heavy royal baroque italic
    fontFamily: "'Playfair Display', Georgia, serif",
    fontWeight: "800",
    maxWeight: "800",
    fontStyle: "italic",
    letterSpacing: "-0.005em"
  },
  {
    fontFamily: "'Outfit', 'Inter', sans-serif",
    fontWeight: "700",
    fontStyle: "normal",
    letterSpacing: "-0.01em"
  },
  {
    // Chunky bold-italic curly brush script (matches @xxxbootilixious & official brand wordmark)
    fontFamily: "'Lobster Two', 'Playfair Display', Georgia, serif",
    fontWeight: "700",
    maxWeight: "700",
    fontStyle: "italic",
    letterSpacing: "0.01em"
  },
  {
    // Thick soft-curly display serif
    fontFamily: "'Fraunces', Georgia, serif",
    fontWeight: "800",
    maxWeight: "800",
    fontStyle: "normal",
    letterSpacing: "-0.01em"
  },
  {
    fontFamily: "'Bricolage Grotesque', 'Inter', sans-serif",
    fontWeight: "700",
    fontStyle: "normal",
    letterSpacing: "-0.015em"
  },
  {
    // Sovereign upright royal serif
    fontFamily: "'Playfair Display', Georgia, serif",
    fontWeight: "800",
    maxWeight: "800",
    fontStyle: "normal",
    letterSpacing: "-0.005em"
  },
  {
    fontFamily: "'Sora', 'Inter', sans-serif",
    fontWeight: "700",
    fontStyle: "normal",
    letterSpacing: "-0.015em"
  }
];

function hasStylizedUnicodeLetters(text) {
  if (!text || typeof text !== "string") return false;
  // Mathematical Alphanumeric Symbols (Bold, Italic, Script, Monospace, etc.) + Small Caps
  return /[\u{1D400}-\u{1D7FF}\u{1D00}-\u{1D2B}]/u.test(text);
}

function hashUsername(username) {
  const key = String(username || "").replace(/^@/, "").trim().toLowerCase();
  if (!key) return 0;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export const BRAND_DISPLAY_FONT_STYLE = {
  fontFamily: CREATOR_FONT_PRESETS[7].fontFamily,
  fontWeight: CREATOR_FONT_PRESETS[7].fontWeight,
  fontStyle: CREATOR_FONT_PRESETS[7].fontStyle,
  letterSpacing: CREATOR_FONT_PRESETS[7].letterSpacing
};

export function getCreatorDisplayNameStyle(username, displayName = "", baseStyle = {}) {
  const cleanUsername = String(username || "").replace(/^@/, "").trim().toLowerCase();
  if (cleanUsername === "naijahomemade") {
    return {
      ...baseStyle,
      ...BRAND_DISPLAY_FONT_STYLE
    };
  }

  const resolvedWeight = baseStyle.fontWeight && Number(baseStyle.fontWeight) >= 700
    ? String(baseStyle.fontWeight)
    : "700";

  const text = String(displayName || "");
  if (hasStylizedUnicodeLetters(text)) {
    return {
      ...baseStyle,
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      fontWeight: resolvedWeight,
      fontStyle: "normal"
    };
  }

  const presetIndex = hashUsername(username || text) % CREATOR_FONT_PRESETS.length;
  const preset = CREATOR_FONT_PRESETS[presetIndex];
  const minPresetWeight = Number(preset.fontWeight || 700);
  const requestedWeight = Number(resolvedWeight || 700);
  const clampedWeight = preset.maxWeight
    ? String(Math.min(Number(preset.maxWeight), Math.max(minPresetWeight, requestedWeight)))
    : String(Math.max(minPresetWeight, requestedWeight));

  return {
    ...baseStyle,
    fontFamily: preset.fontFamily,
    fontWeight: clampedWeight,
    fontStyle: preset.fontStyle || "normal",
    ...(preset.letterSpacing !== undefined ? { letterSpacing: preset.letterSpacing } : {})
  };
}
