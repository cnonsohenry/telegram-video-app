import React, { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { 
  Flag, Frown, UserPlus, UserMinus, Link2, Trash2, X, Download, Loader2, Edit2, ArrowLeft 
} from "lucide-react";
import { AtelierShareGlyph } from "./AtelierIdentity";
import { showToast, copyToClipboard, promptLogin, promptEmailVerification, openShareSheet } from "../utils/toast";
import { APP_CONFIG } from "../config";
import useModalHistory from "../hooks/useModalHistory";
import { triggerVideoDownload, downloadVideoWithProgress } from "../utils/downloadHelper";
import { submitNotInterested, undoNotInterested } from "../utils/viewer";
import { useDesktopMiddlePaneRect } from "../utils/desktopSheetAnchor";
import { useSheetDragDismiss } from "../hooks/useSwipeGestures";

export default function PostOptionsModal({
  isOpen,
  video,
  currentUser,
  isFollowing,
  onClose,
  onReport,
  onNotInterested,
  onFollowToggle,
  onDelete,
  onDownload
}) {
  const handleSafeClose = useModalHistory(isOpen && Boolean(video), onClose, "postOptions");
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDesktop, setIsDesktop] = useState(typeof window !== "undefined" ? window.innerWidth > 1024 : false);
  const middlePaneRect = useDesktopMiddlePaneRect(Boolean(isOpen && video), isDesktop);

  React.useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const sheetRef = useRef(null);
  const backdropRef = useRef(null);

  useSheetDragDismiss({
    sheetRef,
    backdropRef,
    enabled: Boolean(!isDesktop && isOpen && video),
    onDismiss: handleSafeClose
  });

  if (!isOpen || !video) return null;

  const creatorHandle = video.creator_username || video.creator?.username || video.uploader_name || "creator";
  const isAdmin = Boolean(
    currentUser?.role === 'admin' ||
    (() => {
      try {
        const t = localStorage.getItem("token");
        if (!t) return false;
        const payload = JSON.parse(atob(t.split('.')[1]));
        return payload?.role === 'admin';
      } catch (_) { return false; }
    })()
  );

  const isOwner = Boolean(
    isAdmin ||
    (currentUser && (
      (video.user_id && String(currentUser.id) === String(video.user_id)) ||
      (video.uploader_id && String(currentUser.id) === String(video.uploader_id)) ||
      (video.uploader_name && currentUser.username === video.uploader_name)
    ))
  );

  const [isEditingCaption, setIsEditingCaption] = useState(false);
  const [editCaptionText, setEditCaptionText] = useState(video.caption || "");
  const [isSavingCaption, setIsSavingCaption] = useState(false);

  const handleSaveCaption = async () => {
    setIsSavingCaption(true);
    try {
      const token = localStorage.getItem("token");
      const identifier = video.id || video.message_id;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/video/${encodeURIComponent(identifier)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ caption: editCaptionText })
      });

      if (res.ok) {
        const trimmed = editCaptionText.trim();
        video.caption = trimmed;
        window.dispatchEvent(new CustomEvent("videoUpdated", {
          detail: {
            id: video.id,
            message_id: video.message_id,
            caption: trimmed,
            category: video.category
          }
        }));
        showToast("Caption updated successfully!", "success");
        handleSafeClose();
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.error || "Failed to update caption", "error");
      }
    } catch (err) {
      console.error("Save caption error", err);
      showToast("Error updating caption", "error");
    } finally {
      setIsSavingCaption(false);
    }
  };

  const handleCopyLink = async () => {
    const videoId = video.message_id || video.id;
    const shareUrl = `${window.location.origin}/v/${videoId}`;
    await copyToClipboard(shareUrl, "Link copied to clipboard!");
    handleSafeClose();
  };

  const handleShare = () => {
    const videoId = video.message_id || video.id;
    const shareUrl = `${window.location.origin}/v/${videoId}`;
    handleSafeClose.transition("shareSheet");
    if (onClose) onClose();
    openShareSheet({
      url: shareUrl,
      title: video.caption || "Watch this on Naija Homemade",
      text: video.caption || "Watch this on Naija Homemade",
      thumbnailUrl: video.thumbnail_url,
      subtitle: creatorHandle ? `@${creatorHandle}` : undefined,
      messageId: videoId
    });
  };

  const handleNotInterested = () => {
    const vid = video;
    submitNotInterested(vid);
    if (onNotInterested) onNotInterested(vid);
    showToast("Got it. We'll show fewer posts like this.", "info", 4200, {
      actionLabel: "Undo",
      onAction: async () => {
        const messageId = vid?.message_id || vid?.id;
        await undoNotInterested(messageId);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("videoNotInterestedUndo", { detail: vid }));
        }
        showToast("Post restored", "info");
      }
    });
    handleSafeClose();
  };

  const handleFollow = () => {
    if (onFollowToggle) onFollowToggle(creatorHandle);
    handleSafeClose();
  };

  const handleReportClick = () => {
    handleSafeClose.transition("reportModal");
    if (onReport) onReport(video);
  };

  const handleDeleteClick = () => {
    if (onDelete) onDelete(video);
    handleSafeClose();
  };

  const handleDownloadClick = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }
    }
    if (onDownload) {
      onDownload(video);
      handleSafeClose();
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) {
      handleSafeClose();
      promptLogin("download");
      return;
    }

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      handleSafeClose();
      promptEmailVerification({
        reason: "download",
        email: currentUser.email,
        onVerified: () => handleDownloadClick(e)
      });
      return;
    }

    setIsDownloading(true);
    try {
      const identifier = video.id || video.message_id;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/videos/${encodeURIComponent(identifier)}/download`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();

      if (res.status === 401) {
        handleSafeClose();
        promptLogin("download");
        return;
      }
      if (res.status === 403 && data.requires_email_verification) {
        handleSafeClose();
        promptEmailVerification({
          reason: "download",
          email: data.email || currentUser?.email,
          onVerified: () => handleDownloadClick(e)
        });
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to download video");

      // 🛡️ Stream video with real-time TikTok-style progress tracking
      const downloadFilename = data.filename || `naijahomemade-${video.message_id || video.id}.mp4`;
      showToast("Download started", "success");
      handleSafeClose();

      await downloadVideoWithProgress(data.download_url, downloadFilename, null, identifier);
    } catch (err) {
      showToast(err.message || "Download failed. Please try again.", "error");
    } finally {
      setIsDownloading(false);
    }
  };

  const desktopSheetWidth = isDesktop
    ? (middlePaneRect ? `${middlePaneRect.width}px` : "620px")
    : undefined;

  const content = (
    <div 
      ref={backdropRef}
      data-bottom-sheet-overlay="true"
      style={{
        ...overlayStyle,
        alignItems: "flex-end",
        justifyContent: isDesktop && middlePaneRect ? "flex-start" : "center"
      }} 
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) handleSafeClose();
      }}
    >
      <div 
        ref={sheetRef}
        style={{
          ...sheetStyle,
          width: isDesktop && middlePaneRect ? desktopSheetWidth : "100%",
          maxWidth: isDesktop ? desktopSheetWidth : "560px",
          marginLeft: isDesktop && middlePaneRect ? `${middlePaneRect.left}px` : undefined,
          borderRadius: "24px 24px 0 0",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
          borderTop: "1px solid rgba(255, 255, 255, 0.08)",
          borderBottom: "none",
          boxShadow: "0 -8px 34px rgba(0, 0, 0, 0.36)",
          animation: "promptSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards"
        }} 
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drag Handle Indicator for Mobile */}
        {!isDesktop && (
          <div style={dragHandleWrapper}>
            <div style={dragHandlePill} />
          </div>
        )}

        {/* Options List / Inline Edit Caption */}
        {isEditingCaption ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "6px 0 10px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setIsEditingCaption(false)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#a1a1aa",
                    cursor: "pointer",
                    width: "38px",
                    height: "38px",
                    padding: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center"
                  }}
                  aria-label="Back"
                >
                  <ArrowLeft size={22} />
                </button>
                <span style={{
                  fontFamily: "inherit",
                  fontSize: "17px",
                  fontWeight: "700",
                  letterSpacing: "-0.02em",
                  color: "#f4f4f5"
                }}>
                  Edit Post Caption
                </span>
              </div>
              <button
                type="button"
                onClick={handleSaveCaption}
                disabled={isSavingCaption}
                style={{
                  background: "#f3f4f6",
                  border: "none",
                  borderRadius: "9999px",
                  color: "#0a0b0d",
                  fontSize: "13px",
                  fontWeight: "700",
                  padding: "7px 16px",
                  cursor: isSavingCaption ? "not-allowed" : "pointer",
                  opacity: isSavingCaption ? 0.6 : 1,
                  transition: "opacity 0.15s ease"
                }}
              >
                {isSavingCaption ? "Saving..." : "Save"}
              </button>
            </div>

            <textarea
              rows={4}
              value={editCaptionText}
              onChange={(e) => setEditCaptionText(e.target.value)}
              placeholder="Enter post caption, hashtags, and mentions..."
              style={{
                width: "100%",
                boxSizing: "border-box",
                background: "#16181e",
                border: "none",
                borderRadius: "16px",
                color: "#f4f4f5",
                fontSize: "14px",
                padding: "12px 14px",
                lineHeight: "1.5",
                outline: "none",
                fontFamily: "inherit",
                resize: "vertical",
                minHeight: "95px"
              }}
            />
          </div>
        ) : (
          <div style={optionsListStyle}>
          {/* Not Interested */}
          <button 
            type="button" 
            style={optionItemStyle} 
            onClick={handleNotInterested}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            <div style={iconBoxStyle}>
              <Frown size={21} strokeWidth={1.7} color="#c7c3ba" />
            </div>
            <div style={textWrapperStyle}>
              <span style={itemTitleStyle}>Not interested in this post</span>
            </div>
          </button>

          {/* Follow / Unfollow */}
          {currentUser?.username !== creatorHandle && (
            <button 
              type="button" 
              style={optionItemStyle} 
              onClick={handleFollow}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
            >
              <div style={iconBoxStyle}>
                {isFollowing ? (
                  <UserMinus size={21} strokeWidth={1.7} color="#d1d5db" />
                ) : (
                  <UserPlus size={21} strokeWidth={1.7} color="#f3f4f6" />
                )}
              </div>
              <div style={textWrapperStyle}>
                <span style={itemTitleStyle}>
                  {isFollowing ? `Unfollow @${creatorHandle}` : `Follow @${creatorHandle}`}
                </span>
              </div>
            </button>
          )}

          {/* Copy Link */}
          <button 
            type="button" 
            style={optionItemStyle} 
            onClick={handleCopyLink}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            <div style={iconBoxStyle}>
              <Link2 size={21} strokeWidth={1.7} color="#c7c3ba" />
            </div>
            <div style={textWrapperStyle}>
              <span style={itemTitleStyle}>Copy link to post</span>
            </div>
          </button>

          {/* Share Via */}
          <button 
            type="button" 
            style={optionItemStyle} 
            onClick={handleShare}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            <div style={iconBoxStyle}>
              <AtelierShareGlyph size={21} color="#d4d4d8" />
            </div>
            <div style={textWrapperStyle}>
              <span style={itemTitleStyle}>Share post via...</span>
            </div>
          </button>

          {/* Download Video (Non-premium or permitted) */}
          {(!video.category || video.category !== "premium" || isOwner) && (
            <button 
              type="button" 
              className="no-pop no-ad"
              data-no-pop="true"
              data-no-ad="true"
              style={optionItemStyle} 
              onClick={(e) => handleDownloadClick(e)}
              disabled={isDownloading}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
            >
              <div style={iconBoxStyle}>
                {isDownloading ? <Loader2 size={21} strokeWidth={1.7} className="spin-animation" color="#f3f4f6" /> : <Download size={21} strokeWidth={1.7} color="#d1d5db" />}
              </div>
              <div style={textWrapperStyle}>
                <span style={itemTitleStyle}>{isDownloading ? "Preparing download..." : "Download video"}</span>
              </div>
            </button>
          )}

          {/* Edit Caption (for owner or admin) */}
          {isOwner && (
            <button 
              type="button" 
              style={optionItemStyle} 
              onClick={() => {
                setEditCaptionText(video.caption || "");
                setIsEditingCaption(true);
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
            >
              <div style={iconBoxStyle}>
                <Edit2 size={21} strokeWidth={1.7} color="#c7c3ba" />
              </div>
              <div style={textWrapperStyle}>
                <span style={itemTitleStyle}>Edit caption</span>
              </div>
            </button>
          )}

          {/* Delete Option (for owner or admin) */}
          {isOwner && (
            <button 
              type="button" 
              style={optionItemStyle} 
              onClick={handleDeleteClick}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(244, 33, 46, 0.08)"}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
            >
              <div style={iconBoxStyle}>
                <Trash2 size={21} strokeWidth={1.7} color="#fb7185" />
              </div>
              <div style={textWrapperStyle}>
                <span style={{ ...itemTitleStyle, color: "#fb7185" }}>Delete post</span>
              </div>
            </button>
          )}

          {/* Report Post */}
          <button 
            type="button" 
            style={optionItemStyle} 
            onClick={handleReportClick}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(244, 33, 46, 0.08)"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            <div style={iconBoxStyle}>
              <Flag size={21} strokeWidth={1.7} color="#fb7185" />
            </div>
            <div style={textWrapperStyle}>
              <span style={{ ...itemTitleStyle, color: "#fb7185" }}>Report post</span>
            </div>
          </button>
        </div>
        )}

        {/* Cancel Button */}
        {!isEditingCaption && (
        <div style={cancelWrapperStyle}>
          <button 
            type="button" 
            style={cancelBtnStyle} 
            onClick={handleSafeClose}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.06)";
              e.currentTarget.style.color = "var(--atelier-ivory, #f2efe9)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "#16161a";
              e.currentTarget.style.color = "var(--atelier-muted, #8a877f)";
            }}
          >
            Cancel
          </button>
        </div>
        )}
      </div>

      <style>{`
        @keyframes promptSlideUp {
          from { transform: translateY(100%); opacity: 0.9; }
          to { transform: translateY(0); opacity: 1; }
        }
        @keyframes promptFadeScale {
          from { transform: scale(0.96); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 2000140,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  justifyContent: "center",
  padding: "0"
};

const sheetStyle = {
  width: "100%",
  maxWidth: "400px",
  backgroundColor: "#0e0f13",
  padding: "14px 16px max(20px, env(safe-area-inset-bottom, 20px))",
  boxSizing: "border-box",
  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.32)",
  display: "flex",
  flexDirection: "column"
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingBottom: "12px",
  cursor: "grab"
};

const dragHandlePill = {
  width: "36px",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.18)"
};

const optionsListStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  marginBottom: "8px"
};

const optionItemStyle = {
  background: "none",
  border: "none",
  cursor: "pointer",
  width: "100%",
  minHeight: "48px",
  display: "flex",
  alignItems: "center",
  gap: "13px",
  padding: "12px 12px",
  borderRadius: "14px",
  transition: "all 0.15s ease",
  textAlign: "left"
};

const iconBoxStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "26px",
  flexShrink: 0
};

const textWrapperStyle = {
  display: "flex",
  flexDirection: "column",
  flex: 1
};

const itemTitleStyle = {
  fontSize: "14px",
  fontWeight: "600",
  color: "#f4f4f5",
  letterSpacing: "-0.01em"
};

const cancelWrapperStyle = {
  paddingTop: "4px"
};

const cancelBtnStyle = {
  width: "100%",
  padding: "12px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none",
  color: "#d1d5db",
  fontSize: "13.5px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "all 0.15s ease"
};
