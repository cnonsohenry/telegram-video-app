import React, { useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import StoryAvatar from "./StoryAvatar";
import { useActiveStories } from "../context/StoryContext";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";

export default function ActiveStoriesBar({ isDesktop = false }) {
  const { storiesMap, isStoryViewed, openStory } = useActiveStories();
  const trackRef = useRef(null);

  const orderedCreators = useMemo(() => {
    const entries = Object.values(storiesMap || {});
    if (entries.length === 0) return [];

    // Respect backend personalized priority (followed/subscribed + category affinity + recency),
    // while keeping any freshly-viewed creators ordered behind unviewed stories client-side.
    const unviewed = [];
    const viewed = [];
    entries.forEach((c) => {
      if (!c?.username) return;
      if (isStoryViewed(c.username)) {
        viewed.push(c);
      } else {
        unviewed.push(c);
      }
    });
    return [...unviewed, ...viewed];
  }, [storiesMap, isStoryViewed]);

  if (orderedCreators.length === 0) return null;

  // Match Highlight circle & spacing proportions in CreatorProfileModal (72px mobile / 82px desktop)
  const circleSize = isDesktop ? 82 : 72;
  const titleMaxWidth = isDesktop ? 88 : 78;
  const titleFontSize = isDesktop ? "13px" : "12px";
  const trayGap = isDesktop ? "18px" : "15px";

  const scrollByAmount = (dir) => {
    if (!trackRef.current) return;
    trackRef.current.scrollBy({ left: dir * 240, behavior: "smooth" });
  };

  return (
    <div
      style={{
        position: "relative",
        borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        background: "var(--bg-color, #09090b)",
        padding: isDesktop ? "12px 0 10px 0" : "10px 0 8px 0"
      }}
    >
      {isDesktop && orderedCreators.length > 5 && (
        <>
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label="Scroll stories left"
            style={{
              position: "absolute",
              left: "8px",
              top: "40%",
              transform: "translateY(-50%)",
              zIndex: 5,
              width: "28px",
              height: "28px",
              borderRadius: "50%",
              background: "rgba(24, 24, 27, 0.88)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              color: "#f4f4f5",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label="Scroll stories right"
            style={{
              position: "absolute",
              right: "8px",
              top: "40%",
              transform: "translateY(-50%)",
              zIndex: 5,
              width: "28px",
              height: "28px",
              borderRadius: "50%",
              background: "rgba(24, 24, 27, 0.88)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              color: "#f4f4f5",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <ChevronRight size={16} />
          </button>
        </>
      )}

      <div
        ref={trackRef}
        className="hide-scrollbar"
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "flex-start",
          gap: trayGap,
          overflowX: "auto",
          padding: "0 16px",
          WebkitOverflowScrolling: "touch",
          scrollbarWidth: "none"
        }}
      >
        {orderedCreators.slice(0, 25).map((creator) => {
          const viewed = isStoryViewed(creator.username);
          const displayName = creator.display_name || creator.username || "Creator";
          return (
            <button
              key={`story-tray-${creator.username}`}
              type="button"
              onClick={() => openStory(creator.username, creator)}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "6px",
                width: `${titleMaxWidth}px`,
                flexShrink: 0
              }}
            >
              <StoryAvatar
                username={creator.username}
                avatarUrl={creator.avatar_url}
                displayName={displayName}
                userId={creator.creator_id || creator.username}
                size={circleSize}
                borderWidth={3}
              />
              <span
                style={{
                  ...getCreatorDisplayNameStyle(creator.username || displayName),
                  fontSize: titleFontSize,
                  fontWeight: viewed ? "500" : "600",
                  color: viewed ? "#71717a" : "#e4e4e7",
                  maxWidth: `${titleMaxWidth}px`,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  textAlign: "center"
                }}
              >
                {displayName}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
