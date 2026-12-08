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
