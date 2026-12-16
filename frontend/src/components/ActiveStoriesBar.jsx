import React, { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import StoryAvatar from "./StoryAvatar";
import StoryComposerModal from "./StoryComposerModal";
import { useActiveStories } from "../context/StoryContext";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { pickStoryMediaDirectly } from "../utils/directMediaPicker";
import { promptEmailVerification } from "../utils/toast";

export default function ActiveStoriesBar({ user = null, isDesktop = false }) {
  const { storiesMap, hasActiveStory, isStoryViewed, openStory } = useActiveStories();
  const trackRef = useRef(null);
  const [showComposer, setShowComposer] = useState(false);
  const [pendingStoryFile, setPendingStoryFile] = useState(null);

  const launchDirectStoryPicker = () => {
    if (user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification("post a 24h story");
      return;
    }
    const opened = pickStoryMediaDirectly((file) => {
      setPendingStoryFile(file);
      setShowComposer(true);
    });
    if (!opened) setShowComposer(true);
  };

  const isCreatorAccount = Boolean(
    user?.username && (user?.role === "admin" || user?.is_managed || user?.is_creator || user?.role === "creator")
  );
  const myUsernameLower = isCreatorAccount ? String(user.username).toLowerCase().trim() : "";

  const orderedCreators = useMemo(() => {
    const entries = Object.values(storiesMap || {});
    if (entries.length === 0) return [];

    // Respect backend personalized priority while placing user's own tile first when creator
    const unviewed = [];
    const viewed = [];
    entries.forEach((c) => {
      if (!c?.username) return;
      if (myUsernameLower && String(c.username).toLowerCase().trim() === myUsernameLower) return;
      if (isStoryViewed(c.username)) {
        viewed.push(c);
      } else {
        unviewed.push(c);
      }
    });
    return [...unviewed, ...viewed];
  }, [storiesMap, isStoryViewed, myUsernameLower]);

  if (orderedCreators.length === 0 && !isCreatorAccount) return null;

  // Bigger, closely spaced Instagram Stories proportions with calm tonal vignette
  const circleSize = isDesktop ? 88 : 80;
  const titleMaxWidth = circleSize + 4;
  const titleFontSize = isDesktop ? "12.5px" : "11.5px";
  const trayGap = isDesktop ? "12px" : "10px";
  const totalItems = orderedCreators.length + (isCreatorAccount ? 1 : 0);
  const hasOwnActive = isCreatorAccount && hasActiveStory(user.username);

  const scrollByAmount = (dir) => {
    if (!trackRef.current) return;
    trackRef.current.scrollBy({ left: dir * 240, behavior: "smooth" });
  };

  return (
    <div
      data-swipe-tabs-ignore="true"
      style={{
        position: "relative",
        borderBottom: "none",
        background: "var(--bg-color, #09090b)",
        padding: isDesktop ? "10px 0 8px 0" : "8px 0 6px 0"
      }}
    >
      {isDesktop && totalItems > 5 && (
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
          padding: "4px 12px",
          overscrollBehaviorX: "contain",
          touchAction: "pan-x pan-y",
          WebkitOverflowScrolling: "touch",
          scrollbarWidth: "none"
        }}
      >
        {/* Creator's own Story slot */}
        {isCreatorAccount && (
          <div
            className="nhm-story-tray-item nhm-tactile"
            style={{
              position: "relative",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "5px",
              width: `${circleSize}px`,
              flexShrink: 0,
              cursor: "pointer"
            }}
            onClick={() => {
              if (hasOwnActive) {
                openStory(user.username, user);
              } else {
                launchDirectStoryPicker();
              }
            }}
          >
            <div style={{ position: "relative", width: `${circleSize}px`, height: `${circleSize}px` }}>
              <StoryAvatar
                username={user.username}
                avatarUrl={user.avatar_url}
                displayName={user.display_name || user.username}
                size={circleSize}
                borderWidth={2.75}
                calmBlend
              />
              <button
                type="button"
                className="nhm-tactile"
                onClick={(e) => {
                  e.stopPropagation();
                  launchDirectStoryPicker();
                }}
                title="Add to your 24h Story"
                aria-label="Add to your story"
                style={{
                  position: "absolute",
                  bottom: "0px",
                  right: "0px",
                  width: isDesktop ? "24px" : "22px",
                  height: isDesktop ? "24px" : "22px",
                  borderRadius: "50%",
                  backgroundColor: "#f3f4f6",
                  border: "2.5px solid #0a0b0d",
                  color: "#0a0b0d",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  padding: 0,
                  boxShadow: "0 2px 8px rgba(0, 0, 0, 0.45)",
                  zIndex: 3
                }}
              >
                <Plus size={13} strokeWidth={2.7} />
              </button>
            </div>
            <span
              style={{
                fontSize: titleFontSize,
                fontWeight: "500",
                color: hasOwnActive ? "#f3f4f6" : "#9ca3af",
                maxWidth: `${titleMaxWidth}px`,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                textAlign: "center"
              }}
            >
              Your story
            </span>
          </div>
        )}

        {orderedCreators.slice(0, 25).map((creator) => {
          const viewed = isStoryViewed(creator.username);
          const displayName = creator.display_name || creator.username || "Creator";
          return (
            <button
              key={`story-tray-${creator.username}`}
              type="button"
              className="nhm-story-tray-item"
              onClick={() => openStory(creator.username, creator)}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "5px",
                width: `${circleSize}px`,
                flexShrink: 0
              }}
            >
              <StoryAvatar
                username={creator.username}
                avatarUrl={creator.avatar_url}
                displayName={displayName}
                userId={creator.creator_id || creator.username}
                size={circleSize}
                borderWidth={2.75}
                calmBlend
              />
              <span
                style={getCreatorDisplayNameStyle(creator.username || displayName, displayName, {
                  fontSize: titleFontSize,
                  fontWeight: viewed ? "500" : "600",
                  color: viewed ? "#71767b" : "#e4e4e7",
                  maxWidth: `${titleMaxWidth}px`,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  textAlign: "center"
                })}
              >
                {displayName}
              </span>
            </button>
          );
        })}
      </div>

      {showComposer && (
        <StoryComposerModal
          isOpen={showComposer}
          onClose={() => {
            setShowComposer(false);
            setPendingStoryFile(null);
          }}
          user={user}
          initialFile={pendingStoryFile}
        />
      )}
    </div>
  );
}
