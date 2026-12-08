import React from "react";
import { useActiveStories } from "../context/StoryContext";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { resolveAvatar, handleAvatarError, normalizeAvatarUrl } from "../utils/avatar";

export default function StoryAvatar({
  username,
  avatarUrl = "",
  displayName = "",
  size = 40,
  borderWidth = 2.5,
  onClick,
  showVerifiedBadge = false,
  badgeSize = 14,
  calmBlend = false,
  style = {},
  imgStyle = {},
  className = ""
}) {
  const { hasActiveStory, isStoryViewed, openStory } = useActiveStories();

  const cleanUsername = String(username || "").replace(/^@/, "").trim();
  const active = hasActiveStory(cleanUsername);
  const viewed = isStoryViewed(cleanUsername);

  // Normalize avatar URL to /avatar.jpg or fallback to dynamic Telegram/TikTok initial avatar
  const safeAvatarUrl = React.useMemo(() => {
    if (cleanUsername && cleanUsername.toLowerCase() === "naijaxxx") {
      return "/avatar.jpg?user_id=-1004344719694&v=canonical_v1";
    }
    let url = normalizeAvatarUrl(avatarUrl);
    if (!url && cleanUsername) {
      url = `/avatar.jpg?username=${encodeURIComponent(cleanUsername)}&v=2`;
    } else if (url && typeof url === "string") {
      // 🟢 Fix: Only rewrite legacy endpoint paths like /api/avatar or /avatar? - NEVER touch /avatars/ storage paths!
      if (!url.includes("/avatars/")) {
        url = url.replace(/(?:\/api)?\/avatar(?:\.jpg)?(?=\?|$)/, "/avatar.jpg");
      }
    }
    return resolveAvatar(url, displayName || cleanUsername, cleanUsername);
  }, [avatarUrl, displayName, cleanUsername]);

  const handleClick = (e) => {
    if (active) {
      e.stopPropagation();
      openStory(cleanUsername, {
        username: cleanUsername,
        display_name: displayName || cleanUsername,
        avatar_url: safeAvatarUrl
      });
    } else if (onClick) {
      e.stopPropagation();
      onClick(e);
    }
  };

  const ringThickness = size >= 120
    ? Math.max(borderWidth, 3.5)
    : size >= 70
      ? Math.max(borderWidth, 2.75)
      : Math.max(borderWidth, 2);
  const innerGap = size >= 120 ? 3.5 : (size >= 70 ? 2.25 : 1.75);
  const useVignetteBlend = calmBlend || size >= 64;

  const ringStyle = {
    position: "relative",
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    padding: active ? `${ringThickness}px` : "0px",
    background: active
      ? (viewed
          ? (useVignetteBlend ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.2)")
          : (useVignetteBlend
              ? "linear-gradient(45deg, #e0a448 0%, #e47d4a 24%, #df4262 50%, #c81e56 76%, #9b30c8 100%)"
              : "linear-gradient(45deg, #fbbf24 0%, #fb923c 22%, #f43f5e 48%, #e11d48 74%, #c026d3 100%)"))
      : "transparent",
    boxShadow: active && !viewed
      ? (useVignetteBlend ? "0 0 10px rgba(225, 29, 72, 0.15)" : "0 0 14px rgba(244, 63, 94, 0.24)")
      : "none",
    boxSizing: "border-box",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: active || onClick ? "pointer" : "default",
    flexShrink: 0,
    transition: "background 0.2s ease, box-shadow 0.2s ease, transform 0.18s ease",
    userSelect: "none",
    WebkitUserSelect: "none",
    WebkitTouchCallout: "none",
    ...style
  };

  const finalImgStyle = {
    width: "100%",
    height: "100%",
    borderRadius: "50%",
    objectFit: "cover",
    backgroundColor: "#14161b",
    border: !useVignetteBlend && active ? `${innerGap}px solid #0a0b0d` : "none",
    display: "block",
    boxSizing: "border-box",
    pointerEvents: "none",
    userSelect: "none",
    WebkitUserSelect: "none",
    WebkitTouchCallout: "none",
    WebkitUserDrag: "none",
    ...imgStyle
  };

  return (
    <div 
      className={`nhm-story-avatar-wrap ${className}`.trim()}
      style={ringStyle} 
      onClick={handleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        return false;
      }}
      onDragStart={(e) => e.preventDefault()}
      title={active ? (viewed ? `Viewed Story by @${cleanUsername}` : `New Story by @${cleanUsername}`) : displayName || cleanUsername}
    >
      {useVignetteBlend ? (
        <div
          className="nhm-story-avatar-disc"
          style={{
            border: active ? `${innerGap}px solid #09090b` : "1.5px solid rgba(255, 255, 255, 0.14)"
          }}
        >
          <img
            key={safeAvatarUrl}
            src={safeAvatarUrl}
            alt={displayName || cleanUsername}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => {
              e.preventDefault();
              return false;
            }}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer-when-downgrade"
            onError={(e) => handleAvatarError(e, displayName || cleanUsername, cleanUsername)}
            style={finalImgStyle}
          />
        </div>
      ) : (
        <img
          key={safeAvatarUrl}
          src={safeAvatarUrl}
          alt={displayName || cleanUsername}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onContextMenu={(e) => {
            e.preventDefault();
            return false;
          }}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer-when-downgrade"
          onError={(e) => handleAvatarError(e, displayName || cleanUsername, cleanUsername)}
          style={finalImgStyle}
        />
      )}
      {showVerifiedBadge && (
        <div style={{ position: "absolute", bottom: "-2px", right: "-2px", zIndex: 1 }}>
          <TwitterVerifiedBadge size={badgeSize} />
        </div>
      )}
    </div>
  );
}
