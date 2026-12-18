import React from "react";

export const CALM_LINK_BLUE = "var(--atelier-calm-blue, #78b2e0)";

/**
 * Shared calm-blue link styling for User/Creator profiles and clickable bio URLs.
 */
export const PROFILE_LINK_STYLE = {
  color: CALM_LINK_BLUE,
  textDecoration: "underline",
  textDecorationColor: "rgba(120, 178, 224, 0.35)",
  textUnderlineOffset: "3px",
  fontWeight: "600"
};

/**
 * Splits a profile bio on URLs and renders clickable links in calm obsidian blue.
 */
export function renderBioWithLinks(bioText) {
  if (!bioText || typeof bioText !== "string") return null;
  const parts = bioText.split(/(https?:\/\/[^\s]+)/gi);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          style={{
            ...PROFILE_LINK_STYLE,
            wordBreak: "break-all"
          }}
        >
          {part}
        </a>
      );
    }
    return part;
  });
}

/**
 * Resolves a creator's public Telegram channel link for clean display inside Profile bios.
 * Prefers dedicated public_telegram_url/username (Account #2 pipeline) and falls back
 * to a valid public social_links.telegram handle/URL, while strictly ignoring numeric IDs.
 */
export function resolveCreatorTelegramLink(profile) {
  if (!profile || typeof profile !== "object") return null;

  const rawPublicUrl = String(profile.public_telegram_url || "").trim();
  const rawPublicUsername = String(profile.public_telegram_username || "").trim().replace(/^@+/, "");
  const rawSocialTg = String(profile.social_links?.telegram || "").trim();

  let href = "";
  let label = "";

  if (rawPublicUrl) {
    href = /^https?:\/\//i.test(rawPublicUrl)
      ? rawPublicUrl
      : `https://${rawPublicUrl.replace(/^\/+/, "")}`;
    if (rawPublicUsername) {
      label = `t.me/${rawPublicUsername}`;
    } else if (/t\.me\/\+/i.test(href) || /t\.me\/joinchat\//i.test(href)) {
      label = "Telegram Channel";
    } else {
      label = href.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    }
  } else if (rawPublicUsername) {
    href = `https://t.me/${rawPublicUsername}`;
    label = `t.me/${rawPublicUsername}`;
  } else if (rawSocialTg) {
    if (/^-?\d+$/.test(rawSocialTg)) return null;
    if (/^https?:\/\//i.test(rawSocialTg)) {
      href = rawSocialTg;
      label = /t\.me\/\+/i.test(href) || /t\.me\/joinchat\//i.test(href)
        ? "Telegram Channel"
        : href.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    } else if (/^(t\.me|telegram\.me)\//i.test(rawSocialTg)) {
      href = `https://${rawSocialTg}`;
      label = /t\.me\/\+/i.test(href) || /t\.me\/joinchat\//i.test(href)
        ? "Telegram Channel"
        : rawSocialTg.replace(/\/+$/, "");
    } else {
      const handle = rawSocialTg.replace(/^@+/, "");
      if (!/^[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(handle)) return null;
      href = `https://t.me/${handle}`;
      label = `t.me/${handle}`;
    }
  } else {
    return null;
  }

  // Deduplicate if the profile's website field already renders the exact same Telegram URL
  const normWebsite = String(profile.website || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  const normHref = href
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (normWebsite && normWebsite === normHref) {
    return null;
  }

  return { href, label };
}
