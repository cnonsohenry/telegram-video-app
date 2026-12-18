import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, Pencil, Camera, MoreHorizontal } from "lucide-react";
import { useActiveStories } from "../context/StoryContext";
import { promptLogin, showToast, showConfirm } from "../utils/toast";
import { getNextOverlayZIndex } from "../utils/zIndex";
import useModalHistory from "../hooks/useModalHistory";
import { APP_CONFIG } from "../config";
import StoryArchiveModal from "./StoryArchiveModal";

export default function StoryHighlightsTray({
  highlights = [],
  creator,
  isOwner = false,
  canCreateHighlights = isOwner,
  targetUserId = null,
  onPostStory = null,
  onHighlightCreated,
  onHighlightUpdated,
  onHighlightDeleted,
  style = {}
}) {
  const { openCustomStories } = useActiveStories() || {};
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [editingHighlight, setEditingHighlight] = useState(null);
  const [menuHighlight, setMenuHighlight] = useState(null);
  const [menuZIndex, setMenuZIndex] = useState(1000240);
  const handleCloseMenu = useModalHistory(Boolean(menuHighlight), () => setMenuHighlight(null), "highlightMenu");
  const [deletingId, setDeletingId] = useState(null);
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );

  React.useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const showOwnerCreation = Boolean(isOwner && canCreateHighlights);

  // If there are no highlights and user cannot create highlights, do not show empty tray
  if (!showOwnerCreation && (!highlights || highlights.length === 0)) {
    return null;
  }

  // Instagram-proportioned dimensions with Atelier calm obsidian circles
  const circleSize = isDesktop ? 82 : 72;
  const plusSize = isDesktop ? 28 : 24;
  const titleMaxWidth = isDesktop ? 88 : 78;
  const titleFontSize = isDesktop ? "12.5px" : "11.5px";
  const trayGap = isDesktop ? "18px" : "15px";

  const handleHighlightClick = (h) => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("view highlights");
      return;
    }

    if (!h.stories || h.stories.length === 0) {
      showToast("No stories in this highlight", "info");
      return;
    }

    if (openCustomStories) {
      openCustomStories(h.stories, creator || {
        username: h.username,
        display_name: creator?.display_name || h.username,
        avatar_url: creator?.avatar_url || h.cover_url
      });
    } else {
      window.dispatchEvent(
        new CustomEvent("openStoryPlayer", {
          detail: {
            stories: h.stories,
            creator: creator || {
              username: h.username,
              display_name: creator?.display_name || h.username,
              avatar_url: creator?.avatar_url || h.cover_url
            }
          }
        })
      );
    }
  };

  const handleDeleteHighlight = async (h) => {
    if (!h || !isOwner || h.is_auto) return;
    handleCloseMenu();

    const confirmed = await showConfirm({
      title: "Delete highlight?",
      message: `Remove "${h.title}" from your profile highlights?`,
      confirmText: "Delete",
      destructive: true
    });
    if (!confirmed) return;

    const token = localStorage.getItem("token");
    if (!token) return;

    setDeletingId(h.id);
    try {
      const uname = creator?.username || h.username;
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(uname)}/highlights/${h.id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        }
      );
      if (res.ok) {
        showToast("Highlight removed", "info");
        onHighlightDeleted?.(h.id);
        window.dispatchEvent(
          new CustomEvent("highlightsUpdated", {
            detail: { action: "deleted", deletedId: h.id, username: uname }
          })
        );
      } else {
        showToast("Failed to delete highlight", "error");
      }
    } catch (err) {
      console.error("[DELETE HIGHLIGHT ERROR]", err);
    } finally {
      setDeletingId(null);
    }
  };

  const handleEditHighlight = (h) => {
    if (!h || !isOwner || h.is_auto) return;
    handleCloseMenu.transition("storyArchive");
    setMenuHighlight(null);
    setEditingHighlight(h);
    setShowArchiveModal(true);
  };

  const ownerDiscStyle = {
    width: `${circleSize}px`,
    height: `${circleSize}px`,
    borderRadius: "50%",
    backgroundColor: "#14161b",
    border: "1px solid rgba(255, 255, 255, 0.08)",
    boxShadow: "inset 0 0 14px rgba(9, 9, 11, 0.3)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#e5e7eb",
    transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease, border-color 0.2s ease",
    boxSizing: "border-box"
  };

  return (
    <div
      data-swipe-tabs-ignore="true"
      style={{
        display: "flex",
        alignItems: "center",
        gap: trayGap,
        overflowX: "auto",
        scrollbarWidth: "none",
        msOverflowStyle: "none",
        WebkitOverflowScrolling: "touch",
        padding: "4px 16px 8px 16px",
        boxSizing: "border-box",
        ...style
      }}
    >
      {/* Calm Obsidian "+ Story" button for Creator Owner */}
      {showOwnerCreation && onPostStory && (
        <div
          className="nhm-tactile"
          onClick={onPostStory}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "6px",
            cursor: "pointer",
            flexShrink: 0
          }}
          title="Share 24h Story"
        >
          <div
            style={ownerDiscStyle}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = "scale(1.04)";
              e.currentTarget.style.backgroundColor = "#17191d";
              e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.18)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "scale(1)";
              e.currentTarget.style.backgroundColor = "#14161b";
              e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.08)";
            }}
          >
            <Camera size={Math.max(20, plusSize - 3)} strokeWidth={1.7} />
          </div>
          <span
            style={{
              fontSize: titleFontSize,
              fontWeight: "500",
              color: "#9ca3af",
              maxWidth: `${titleMaxWidth}px`,
              textAlign: "center",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              lineHeight: "1.2"
            }}
          >
            Story
          </span>
        </div>
      )}

      {/* Calm Obsidian "+ New" Highlight button for Creator Owner */}
      {showOwnerCreation && (
        <div
          className="nhm-tactile"
          onClick={() => {
            setEditingHighlight(null);
            setShowArchiveModal(true);
          }}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "6px",
            cursor: "pointer",
            flexShrink: 0
          }}
          title="New Highlight"
        >
          <div
            style={ownerDiscStyle}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = "scale(1.04)";
              e.currentTarget.style.backgroundColor = "#17191d";
              e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.18)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = "scale(1)";
              e.currentTarget.style.backgroundColor = "#14161b";
              e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.08)";
            }}
          >
            <Plus size={plusSize} strokeWidth={1.85} />
          </div>
          <span
            style={{
              fontSize: titleFontSize,
              fontWeight: "500",
              color: "#9ca3af",
              maxWidth: `${titleMaxWidth}px`,
              textAlign: "center",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              lineHeight: "1.2"
            }}
          >
            New
          </span>
        </div>
      )}

      {/* HIGHLIGHT ITEMS */}
      {highlights.map((h) => {
        const cover = h.cover_url || (h.stories && h.stories[0]?.thumbnail_url) || "/assets/default-avatar.png";

        return (
          <div
            key={h.id}
            className="nhm-highlight-item nhm-tactile"
            onClick={() => handleHighlightClick(h)}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "6px",
              cursor: "pointer",
              flexShrink: 0,
              position: "relative"
            }}
            title={h.title || "Highlights"}
          >
            {/* Highlight Circular Cover - Calm Blended Ring & Vignette Disc */}
            <div
              style={{
                width: `${circleSize}px`,
                height: `${circleSize}px`,
                borderRadius: "50%",
                padding: "3px",
                border: "1px solid rgba(255, 255, 255, 0.12)",
                boxSizing: "border-box",
                transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = "scale(1.04)";
                e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.28)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = "scale(1)";
                e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.12)";
              }}
            >
              <div className="nhm-highlight-avatar-disc">
                <img
                  src={cover}
                  alt={h.title}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: "50%",
                    objectFit: "cover",
                    display: "block",
                    backgroundColor: "#14161b"
                  }}
                />
              </div>
            </div>

            {/* Title */}
            <span
              style={{
                fontSize: titleFontSize,
                fontWeight: "500",
                color: "#d4d4d8",
                maxWidth: `${titleMaxWidth}px`,
                textAlign: "center",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                lineHeight: "1.2"
              }}
            >
              {h.title || "Highlights"}
            </span>

            {/* Single quiet owner action menu dot */}
            {showOwnerCreation && !h.is_auto && (
              <button
                type="button"
                className="nhm-tactile"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuZIndex(getNextOverlayZIndex());
                  setMenuHighlight(h);
                }}
                disabled={deletingId === h.id}
                title="Manage highlight"
                aria-label={`Manage ${h.title}`}
                style={{
                  position: "absolute",
                  top: "0px",
                  right: "0px",
                  width: "22px",
                  height: "22px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(14, 15, 19, 0.84)",
                  backdropFilter: "blur(6px)",
                  WebkitBackdropFilter: "blur(6px)",
                  border: "1.5px solid #0a0b0d",
                  color: "#d4d4d8",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  padding: 0,
                  boxShadow: "0 2px 6px rgba(0, 0, 0, 0.45)"
                }}
              >
                <MoreHorizontal size={12} />
              </button>
            )}
          </div>
        );
      })}

      {/* CALM OBSIDIAN HIGHLIGHT MANAGEMENT SHEET */}
      {menuHighlight &&
        createPortal(
          <div
            onClick={handleCloseMenu}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: menuZIndex,
              backgroundColor: "rgba(0, 0, 0, 0.46)",
              display: "flex",
              alignItems: isDesktop ? "center" : "flex-end",
              justifyContent: "center"
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: isDesktop ? "380px" : "520px",
                backgroundColor: "#0e0f13",
                border: isDesktop ? "1px solid rgba(255, 255, 255, 0.07)" : "none",
                borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.07)" : undefined,
                borderRadius: isDesktop ? "22px" : "22px 22px 0 0",
                padding: isDesktop ? "20px" : "10px 16px calc(22px + env(safe-area-inset-bottom)) 16px",
                boxShadow: "0 16px 40px rgba(0, 0, 0, 0.55)",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                boxSizing: "border-box",
                animation: isDesktop
                  ? "nhmAuthFadeUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
                  : "nhmSheetSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              {!isDesktop && (
                <div style={{ display: "flex", justifyContent: "center", paddingBottom: "6px" }}>
                  <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.18)" }} />
                </div>
              )}
              <div style={{ fontSize: "14px", fontWeight: "700", color: "#f3f4f6", padding: "2px 6px 6px 6px" }}>
                {menuHighlight.title || "Highlight"}
              </div>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => handleEditHighlight(menuHighlight)}
                style={{
                  width: "100%",
                  padding: "13px 16px",
                  borderRadius: "14px",
                  border: "none",
                  backgroundColor: "#16181e",
                  color: "#f3f4f6",
                  fontSize: "14px",
                  fontWeight: "600",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  cursor: "pointer"
                }}
              >
                <Pencil size={16} color="#9ca3af" />
                <span>Edit highlight</span>
              </button>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => handleDeleteHighlight(menuHighlight)}
                style={{
                  width: "100%",
                  padding: "13px 16px",
                  borderRadius: "14px",
                  border: "none",
                  backgroundColor: "rgba(239, 68, 68, 0.12)",
                  color: "#fca5a5",
                  fontSize: "14px",
                  fontWeight: "600",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  cursor: "pointer"
                }}
              >
                <Trash2 size={16} color="#fca5a5" />
                <span>Delete highlight</span>
              </button>
              <button
                type="button"
                className="nhm-tactile"
                onClick={handleCloseMenu}
                style={{
                  width: "100%",
                  padding: "12px 16px",
                  borderRadius: "14px",
                  border: "none",
                  backgroundColor: "transparent",
                  color: "#9ca3af",
                  fontSize: "13.5px",
                  fontWeight: "600",
                  cursor: "pointer",
                  marginTop: "2px"
                }}
              >
                Cancel
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* STORY ARCHIVE / HIGHLIGHT BUILDER MODAL */}
      {showArchiveModal && (
        <StoryArchiveModal
          isOpen={showArchiveModal}
          onClose={() => {
            setShowArchiveModal(false);
            setEditingHighlight(null);
          }}
          username={creator?.username}
          user={creator}
          targetUserId={targetUserId}
          editingHighlight={editingHighlight}
          onPostStory={onPostStory}
          onHighlightCreated={(newHl) => {
            onHighlightCreated?.(newHl);
          }}
          onHighlightUpdated={(updatedHl) => {
            onHighlightUpdated?.(updatedHl);
          }}
        />
      )}
    </div>
  );
}
