// Dynamic typography styles for creator display names so every creator
// feels distinct and human rather than rendering in one uniform font.

const CREATOR_FONT_PRESETS = [
  {
    // 0: Clean native TikTok Sans / Plus Jakarta Sans
    fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    fontWeight: "800"
  },
  {
    // 1: Smooth rounded modern geometric
    fontFamily: "'Outfit', 'Plus Jakarta Sans', -apple-system, sans-serif",
    fontWeight: "800",
    letterSpacing: "-0.2px"
  },
  {
    // 2: Editorial Serif
    fontFamily: "'Playfair Display', Georgia, 'Times New Roman', serif",
    fontWeight: "700",
    letterSpacing: "-0.1px"
  },
  {
    // 3: Chic Italic Editorial Serif
    fontFamily: "'Playfair Display', Georgia, 'Times New Roman', serif",
    fontWeight: "700",
    fontStyle: "italic",
    letterSpacing: "0px"
  },
  {
    // 4: Bold expressive Street Display
    fontFamily: "'Syne', 'Plus Jakarta Sans', sans-serif",
    fontWeight: "800",
    letterSpacing: "-0.3px"
  },
  {
    // 5: Warm expressive Grotesque
    fontFamily: "'Bricolage Grotesque', 'Plus Jakarta Sans', sans-serif",
    fontWeight: "800",
    letterSpacing: "-0.25px"
  },
  {
    // 6: Sleek high-contrast Display Serif
    fontFamily: "'DM Serif Display', Georgia, serif",
    fontWeight: "400",
    letterSpacing: "0.2px"
  },
  {
    // 7: Crisp minimalist Space Grotesk
    fontFamily: "'Space Grotesk', 'Inter', sans-serif",
    fontWeight: "700",
    letterSpacing: "-0.3px"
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

export function getCreatorDisplayNameStyle(username, displayName = "", baseStyle = {}) {
  const cleanUsername = String(username || "").replace(/^@/, "").trim().toLowerCase();
  if (cleanUsername === "naijahomemade") {
    return {
      ...baseStyle,
      fontFamily: "'Montserrat', 'Plus Jakarta Sans', 'Inter', sans-serif",
      fontWeight: "800",
      letterSpacing: "0.02em"
    };
  }

  const text = String(displayName || "");
  if (hasStylizedUnicodeLetters(text)) {
    return {
      ...baseStyle,
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', sans-serif",
      fontWeight: baseStyle.fontWeight || "600"
    };
  }

  const presetIndex = hashUsername(username || text) % CREATOR_FONT_PRESETS.length;
  const preset = CREATOR_FONT_PRESETS[presetIndex];

  return {
    ...baseStyle,
    fontFamily: preset.fontFamily,
    fontWeight: preset.fontWeight,
    ...(preset.fontStyle ? { fontStyle: preset.fontStyle } : {}),
    ...(preset.letterSpacing !== undefined ? { letterSpacing: preset.letterSpacing } : {})
  };
}
