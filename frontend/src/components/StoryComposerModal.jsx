import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Film,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  Music,
  Sparkles,
  Plus,
  ShieldCheck,
  Volume2,
  VolumeOff,
  Clock
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { promptEmailVerification, openFeedbackSheet } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSheetDragDismiss } from "../hooks/useSwipeGestures";
import { getNextOverlayZIndex } from "../utils/zIndex";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import MediaPickerSheet from "./MediaPickerSheet";
import { captureVideoThumbnail, compressStoryImage } from "../utils/videoThumbnail";
import { startStoryUpload } from "../utils/uploadManager";

const ALLOWED_VIDEO_EXTS = [".mp4", ".mov", ".webm", ".m4v", ".mkv"];
const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

function formatSizeShort(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function StoryComposerModal({
  isOpen,
  onClose,
  user,
  onSuccess,
  initialHighlightId = null,
  targetUserId = null
}) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "storyComposer");
  const [modalZIndex, setModalZIndex] = useState(1000240);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const scrollAreaRef = useRef(null);
  const sheetRef = useRef(null);
  const backdropRef = useRef(null);
  useSmoothWheelScroll(scrollAreaRef, { enabled: Boolean(isOpen && isDesktop) });

  const [mediaFile, setMediaFile] = useState(null);
  const [mediaType, setMediaType] = useState("video"); // "video" | "image"
  const [previewUrl, setPreviewUrl] = useState(null);
  const [thumbBlob, setThumbBlob] = useState(null);
  const [durationSec, setDurationSec] = useState(6);
  const [wasPhotoCompressed, setWasPhotoCompressed] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);

  const [caption, setCaption] = useState("");
  const [soundTitle, setSoundTitle] = useState("");
  const [highlightsList, setHighlightsList] = useState([]);
  const [pinMode, setPinMode] = useState("none"); // "none" | "existing" | "new"
  const [selectedHighlightId, setSelectedHighlightId] = useState(null);
  const [newHighlightTitle, setNewHighlightTitle] = useState("");

  const [pickerMediaType, setPickerMediaType] = useState(null); // null | "video" | "image"
  const [isDragOver, setIsDragOver] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const [quotaInfo, setQuotaInfo] = useState(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  const previewUrlRef = useRef(null);
  const previewVideoRef = useRef(null);
  const thumbCapturePromiseRef = useRef(null);
  const desktopVideoInputRef = useRef(null);
  const desktopImageInputRef = useRef(null);

  useSheetDragDismiss({
    sheetRef,
    backdropRef,
    scrollRef: scrollAreaRef,
    enabled: Boolean(!isDesktop && isOpen && !isPreparing && !pickerMediaType),
    onDismiss: handleSafeClose
  });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec > 0]);

  const isAdminTargetMode = Boolean(targetUserId);
  const isCreatorAllowed = Boolean(
    isAdminTargetMode ||
    user?.role === "admin" ||
    user?.is_managed ||
    user?.is_creator ||
    user?.role === "creator"
  );

  useEffect(() => {
    if (isOpen) {
      setModalZIndex(getNextOverlayZIndex());
      setErrorMessage("");
      setIsPreparing(false);
      if (initialHighlightId) {
        setPinMode("existing");
        setSelectedHighlightId(Number(initialHighlightId));
      } else {
        setPinMode("none");
        setSelectedHighlightId(null);
      }
      setNewHighlightTitle("");

      const token = localStorage.getItem("token");
      if (user?.username && isCreatorAllowed) {
        fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(user.username)}/highlights`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (Array.isArray(data?.highlights)) {
              setHighlightsList(data.highlights.filter((h) => !h.is_auto));
            }
          })
          .catch(() => {});
      }
      if (token) {
        const quotaUrl = targetUserId
          ? `${APP_CONFIG.apiUrl}/api/creator/upload-quota?target_user_id=${encodeURIComponent(targetUserId)}`
          : `${APP_CONFIG.apiUrl}/api/creator/upload-quota`;
        fetch(quotaUrl, {
          headers: { Authorization: `Bearer ${token}` }
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.success) {
              setQuotaInfo(data);
              setCooldownSec(Number(data.story?.cooldown_remaining_sec || 0));
            }
          })
          .catch(() => {});
      }
    } else {
      if (previewUrlRef.current) {
        try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
        previewUrlRef.current = null;
      }
      thumbCapturePromiseRef.current = null;
      setMediaFile(null);
      setPreviewUrl(null);
      setThumbBlob(null);
      setWasPhotoCompressed(false);
      setPreviewMuted(true);
      setCaption("");
      setSoundTitle("");
      setIsPreparing(false);
      setErrorMessage("");
      setPickerMediaType(null);
    }
  }, [isOpen, initialHighlightId, user?.username, isCreatorAllowed, targetUserId]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
      }
    };
  }, []);

  const setNewPreviewUrl = (url) => {
    if (previewUrlRef.current) {
      try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
    }
    previewUrlRef.current = url;
    setPreviewUrl(url);
  };

  const handleFileSelect = async (file) => {
    if (!file) return;
    setErrorMessage("");
    setWasPhotoCompressed(false);

    const ext = file.name && file.name.includes(".")
      ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase()
      : "";
    const mime = String(file.type || "").toLowerCase();
    const isImg = mime.startsWith("image/") || ALLOWED_IMAGE_EXTS.includes(ext);
    const isVid = mime.startsWith("video/") || ALLOWED_VIDEO_EXTS.includes(ext);

    if (!isImg && !isVid) {
      setErrorMessage("Please select an MP4/MOV/WebM video or a JPG/PNG/WebP photo.");
      return;
    }

    if (isImg) {
      if (ext && !ALLOWED_IMAGE_EXTS.includes(ext)) {
        setErrorMessage("Unsupported photo format. Use JPG, PNG, or WebP.");
        return;
      }
      if (file.size < 512) {
        setErrorMessage("This photo appears empty or corrupted.");
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setErrorMessage("Story photos must be 15MB or smaller.");
        return;
      }
      // Show preview immediately, then transparently optimize oversized phone photos to crisp 1080x1920 JPEG
      setMediaType("image");
      setDurationSec(6);
      setThumbBlob(null);
      thumbCapturePromiseRef.current = null;
      setMediaFile(file);
      if (!soundTitle) setSoundTitle("Photo Story");
      setNewPreviewUrl(URL.createObjectURL(file));

      const optimized = await compressStoryImage(file, { maxWidth: 1080, maxHeight: 1920, quality: 0.86 });
      if (optimized && optimized !== file && optimized.size < file.size) {
        setMediaFile(optimized);
        setWasPhotoCompressed(true);
      }
      return;
    }

    // Video story checks
    if (ext && !ALLOWED_VIDEO_EXTS.includes(ext)) {
      setErrorMessage("Unsupported video format. Use MP4, MOV, WebM, M4V, or MKV.");
      return;
    }
    if (file.size < 1024) {
      setErrorMessage("This video file appears empty or corrupted.");
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setErrorMessage("Story videos must be 100MB or smaller (max 90 seconds).");
      return;
    }

    const tempVideo = document.createElement("video");
    tempVideo.preload = "metadata";
    tempVideo.playsInline = true;
    tempVideo.muted = true;
    const probeUrl = URL.createObjectURL(file);
    tempVideo.src = probeUrl;

    const timer = setTimeout(() => {
      try { URL.revokeObjectURL(probeUrl); } catch (_) {}
    }, 5500);

    tempVideo.onloadedmetadata = () => {
      clearTimeout(timer);
      const dur = tempVideo.duration;
      try { URL.revokeObjectURL(probeUrl); } catch (_) {}

      if (!dur || Number.isNaN(dur) || dur < 1) {
        setErrorMessage("Story video must be at least 1 second long.");
        return;
      }
      if (dur > 90) {
        setErrorMessage("Story videos can be up to 90 seconds. Trim your clip or post it to your main feed.");
        return;
      }

      setMediaType("video");
      setDurationSec(Math.round(dur * 10) / 10);
      setMediaFile(file);
      setThumbBlob(null);
      setPreviewMuted(true);
      if (!soundTitle || soundTitle === "Photo Story") setSoundTitle("Original Sound");

      thumbCapturePromiseRef.current = captureVideoThumbnail(file, { maxDimension: 540 })
        .then((blob) => {
          if (blob) setThumbBlob(blob);
          return blob || null;
        })
        .catch(() => null);

      setNewPreviewUrl(URL.createObjectURL(file));
    };

    tempVideo.onerror = () => {
      clearTimeout(timer);
      try { URL.revokeObjectURL(probeUrl); } catch (_) {}
      setErrorMessage("Could not read video file. Please pick another clip.");
    };
  };

  const handlePublish = async () => {
    if (!mediaFile || isPreparing) return;
    if (pinMode === "new" && !newHighlightTitle.trim()) {
      setErrorMessage("Enter a name for the new Highlight or choose 24h Story Only.");
      return;
    }

    if (!isAdminTargetMode && user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "story", email: user.email || "" });
      return;
    }

    if (cooldownSec > 0) {
      setErrorMessage(`Please wait ${cooldownSec}s before sharing another story.`);
      return;
    }

    setErrorMessage("");
    setIsPreparing(true);

    try {
      await startStoryUpload({
        file: mediaFile,
        mediaType,
        thumbBlob,
        thumbCapturePromise: thumbCapturePromiseRef.current,
        duration: durationSec,
        soundTitle: soundTitle.trim(),
        caption: caption.trim(),
        pinMode,
        selectedHighlightId,
        newHighlightTitle: newHighlightTitle.trim(),
        user,
        targetUserId,
        onSuccess
      });

      // Smooth Instagram handoff: close composer immediately while GlobalUploadBanner finishes sharing
      setIsPreparing(false);
      handleSafeClose();
    } catch (err) {
      setIsPreparing(false);
      if (err?.requiresEmailVerification) return;
      setErrorMessage(err?.message || "Failed to share story.");
    }
  };

  const triggerPick = (kind) => {
    if (isPreparing) return;
    if (isDesktop) {
      if (kind === "video" && desktopVideoInputRef.current) {
        desktopVideoInputRef.current.click();
        return;
      }
      if (kind === "image" && desktopImageInputRef.current) {
        desktopImageInputRef.current.click();
        return;
      }
    }
    setPickerMediaType(kind);
  };

  if (!isOpen) return null;

  const emailUnverified = Boolean(!isAdminTargetMode && user && !user.email_verified && user.role !== "admin");
  const quotaRemaining = quotaInfo?.story ? Number(quotaInfo.story.remaining) : null;
  const quotaExhausted = quotaRemaining !== null && quotaRemaining <= 0;
  const canPublish = Boolean(
    mediaFile &&
    isCreatorAllowed &&
    !isPreparing &&
    !emailUnverified &&
    cooldownSec <= 0 &&
    !quotaExhausted
  );

  return createPortal(
    <div
      ref={backdropRef}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: modalZIndex,
        backgroundColor: "rgba(0, 0, 0, 0.56)",
        display: "flex",
        alignItems: isDesktop ? "center" : "flex-end",
        justifyContent: "center",
        padding: isDesktop ? "18px" : "0",
        boxSizing: "border-box"
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPreparing) handleSafeClose();
      }}
    >
      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: isDesktop ? "510px" : "580px",
          maxHeight: isDesktop ? "90dvh" : "92dvh",
          backgroundColor: "#09090b",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
          borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : undefined,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          color: "#e4e4e7",
          boxShadow: isDesktop ? "0 18px 44px rgba(0, 0, 0, 0.52)" : "0 -8px 28px rgba(0, 0, 0, 0.4)",
          animation: isDesktop
            ? "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
            : "nhmSheetSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
        }}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: "10px", paddingBottom: "2px" }}>
            <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.16)" }} />
          </div>
        )}

        {isAdminTargetMode && user?.username && (
          <div style={{
            padding: "8px 16px",
            backgroundColor: "#14161b",
            borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
            fontSize: "12px",
            fontWeight: "600",
            color: "#d4d4d8",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px"
          }}>
            <ShieldCheck size={14} color="#a1a1aa" />
            <span>Admin story · Posting as @{user.username}</span>
          </div>
        )}

        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "14px 18px" : "10px 16px 12px 16px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.06)"
          }}
        >
          <button
            type="button"
            className="nhm-tactile"
            disabled={isPreparing}
            onClick={handleSafeClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#a1a1aa",
              minWidth: "48px",
              minHeight: "48px",
              margin: "-8px 0 -8px -10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: isPreparing ? "default" : "pointer"
            }}
            aria-label="Close story composer"
          >
            <X size={21} strokeWidth={2} />
          </button>

          <div style={{ fontSize: "15.5px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f4f4f5" }}>
            Share to Story
          </div>

          <button
            type="button"
            className="nhm-tactile"
            disabled={!canPublish}
            onClick={handlePublish}
            style={{
              backgroundColor: canPublish ? "#e4e4e7" : "#27272a",
              color: canPublish ? "#09090b" : "#71717a",
              border: "none",
              borderRadius: "9999px",
              padding: "8px 18px",
              fontSize: "13px",
              fontWeight: "700",
              cursor: canPublish ? "pointer" : "not-allowed",
              display: "flex",
              alignItems: "center",
              gap: "6px",
              transition: "background-color 0.18s ease, color 0.18s ease"
            }}
          >
            {isPreparing ? (
              <>
                <Loader2 size={14} className="spin-animation" />
                <span>Sharing</span>
              </>
            ) : (
              <span>Share</span>
            )}
          </button>
        </div>

        {/* Hidden desktop native pickers for zero extra modal friction */}
        <input
          ref={desktopVideoInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,.mp4,.mov,.webm,.m4v,.mkv"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) handleFileSelect(f);
          }}
        />
        <input
          ref={desktopImageInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) handleFileSelect(f);
          }}
        />

        <div
          ref={scrollAreaRef}
          className="custom-scrollbar"
          style={{
            flex: 1,
            overflowY: "auto",
            padding: isDesktop ? "14px 20px 22px 20px" : "12px 16px calc(22px + env(safe-area-inset-bottom)) 16px"
          }}
        >
          {emailUnverified && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: "#18181b",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: "14px",
                padding: "10px 14px",
                marginBottom: "12px"
              }}
            >
              <ShieldCheck size={16} color="#e4e4e7" style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, fontSize: "12.5px", color: "#d4d4d8" }}>
                Verify your email once before sharing 24h Stories.
              </span>
              <button
                type="button"
                onClick={() => promptEmailVerification({ reason: "story", email: user?.email || "" })}
                style={{
                  backgroundColor: "#e4e4e7",
                  color: "#09090b",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "6px 12px",
                  fontSize: "12px",
                  fontWeight: "700",
                  cursor: "pointer"
                }}
              >
                Verify
              </button>
            </div>
          )}

          {!emailUnverified && (cooldownSec > 0 || quotaExhausted) && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: "#18181b",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: "14px",
                padding: "10px 14px",
                marginBottom: "12px",
                fontSize: "12.5px",
                color: "#e4e4e7"
              }}
            >
              <Clock size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
              <span>
                {cooldownSec > 0
                  ? `Ready to share next story in ${cooldownSec}s.`
                  : `Daily story limit reached (${quotaInfo?.story?.daily_used}/${quotaInfo?.story?.daily_limit} in 24h).`}
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: "rgba(244, 63, 94, 0.12)",
                border: "1px solid rgba(244, 63, 94, 0.28)",
                borderRadius: "14px",
                padding: "11px 14px",
                fontSize: "12.5px",
                color: "#fda4af",
                marginBottom: "14px"
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, lineHeight: "1.4" }}>{errorMessage}</span>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => openFeedbackSheet({ category: "upload", summary: errorMessage })}
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                  color: "#f4f4f5",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "5px 11px",
                  fontSize: "11.5px",
                  fontWeight: "600",
                  cursor: "pointer",
                  flexShrink: 0
                }}
              >
                Report
              </button>
            </div>
          )}

          {!isCreatorAllowed ? (
            <div
              style={{
                backgroundColor: "#18181b",
                borderRadius: "20px",
                padding: "28px 20px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "12px"
              }}
            >
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  backgroundColor: "#27272a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                <ShieldCheck size={23} color="#e4e4e7" strokeWidth={1.8} />
              </div>
              <div style={{ fontSize: "16px", fontWeight: "700", color: "#f4f4f5" }}>
                Creator Verification Required
              </div>
              <p style={{ margin: 0, fontSize: "13px", color: "#a1a1aa", lineHeight: "1.5", maxWidth: "320px" }}>
                Verified creators can post 24-hour status stories to the Explore bar and curate permanent Profile Highlights.
              </p>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => {
                  handleSafeClose();
                  window.dispatchEvent(new CustomEvent("openCreatorSetup"));
                }}
                style={{
                  marginTop: "6px",
                  backgroundColor: "#e4e4e7",
                  color: "#09090b",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "11px 22px",
                  fontSize: "13.5px",
                  fontWeight: "700",
                  cursor: "pointer"
                }}
              >
                Complete Creator Setup
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Creator identity row */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <img
                    src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)}
                    onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
                    alt=""
                    style={{ width: "36px", height: "36px", flexShrink: 0, borderRadius: "50%", objectFit: "cover", backgroundColor: "#18181b" }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {user?.display_name || user?.username}
                    </div>
                    <div style={{ fontSize: "12px", color: "#a1a1aa" }}>
                      @{user?.username} · Live 24h &amp; auto-archived
                    </div>
                  </div>
                </div>
                {quotaRemaining !== null && quotaInfo?.story?.daily_limit < 999 && (
                  <span style={{ fontSize: "11.5px", color: "#71717a", fontWeight: "600", flexShrink: 0 }}>
                    {quotaRemaining} left today
                  </span>
                )}
              </div>

              {/* Media Picker OR Full Instagram 9:16 Live Preview */}
              {!previewUrl ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
                  }}
                  style={{
                    backgroundColor: isDragOver ? "#27272a" : "#18181b",
                    border: isDragOver ? "1.5px dashed #e4e4e7" : "1.5px dashed rgba(255,255,255,0.1)",
                    borderRadius: "20px",
                    padding: "30px 20px",
                    textAlign: "center",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "12px",
                    transition: "background-color 0.2s ease, border-color 0.2s ease"
                  }}
                >
                  <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5" }}>
                    Choose a clip or photo
                  </div>
                  <div style={{ fontSize: "12.5px", color: "#a1a1aa", maxWidth: "290px", lineHeight: "1.48" }}>
                    Videos up to 90s or crisp photos. Vertical 9:16 fills the screen cleanly.
                  </div>
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center", marginTop: "4px" }}>
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => triggerPick("video")}
                      style={{
                        backgroundColor: "#e4e4e7",
                        color: "#09090b",
                        border: "none",
                        borderRadius: "9999px",
                        padding: "10px 18px",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "7px"
                      }}
                    >
                      <Film size={15} />
                      <span>Video Clip</span>
                    </button>
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => triggerPick("image")}
                      style={{
                        backgroundColor: "#27272a",
                        color: "#f4f4f5",
                        border: "none",
                        borderRadius: "9999px",
                        padding: "10px 18px",
                        fontSize: "13px",
                        fontWeight: "600",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "7px"
                      }}
                    >
                      <ImageIcon size={15} />
                      <span>Photo</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    backgroundColor: "#18181b",
                    borderRadius: "20px",
                    padding: "14px",
                    display: "flex",
                    gap: "14px",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    animation: "nhmAuthFadeUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
                  }}
                >
                  {/* Live Instagram-style 9:16 Story Stage */}
                  <div
                    style={{
                      position: "relative",
                      width: "168px",
                      aspectRatio: "9 / 16",
                      borderRadius: "16px",
                      overflow: "hidden",
                      backgroundColor: "#09090b",
                      boxShadow: "0 10px 28px rgba(0, 0, 0, 0.5)",
                      flexShrink: 0,
                      margin: "0 auto"
                    }}
                  >
                    {mediaType === "image" ? (
                      <img
                        src={previewUrl}
                        alt="Story preview"
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    ) : (
                      <video
                        ref={previewVideoRef}
                        src={previewUrl}
                        autoPlay
                        loop
                        muted={previewMuted}
                        playsInline
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    )}

                    {/* Top progress bar mock + creator pill */}
                    <div
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                        padding: "8px 8px 18px 8px",
                        background: "linear-gradient(180deg, rgba(9,9,11,0.65) 0%, transparent 100%)",
                        pointerEvents: "none"
                      }}
                    >
                      <div style={{ height: "2px", borderRadius: "9999px", backgroundColor: "rgba(255,255,255,0.65)", marginBottom: "6px" }} />
                      <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                        <img
                          src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)}
                          alt=""
                          style={{ width: "18px", height: "18px", borderRadius: "50%", objectFit: "cover" }}
                        />
                        <span style={{ fontSize: "10px", fontWeight: "700", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "96px" }}>
                          {user?.username || "story"}
                        </span>
                      </div>
                    </div>

                    {/* Bottom caption & audio preview */}
                    <div
                      style={{
                        position: "absolute",
                        bottom: "8px",
                        left: "8px",
                        right: "8px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "5px",
                        pointerEvents: "none"
                      }}
                    >
                      {caption.trim() && (
                        <div
                          style={{
                            backgroundColor: "rgba(9, 9, 11, 0.72)",
                            backdropFilter: "blur(8px)",
                            WebkitBackdropFilter: "blur(8px)",
                            borderRadius: "10px",
                            padding: "5px 8px",
                            fontSize: "11px",
                            color: "#f4f4f5",
                            textAlign: "center",
                            lineHeight: "1.35",
                            wordBreak: "break-word"
                          }}
                        >
                          {caption.trim()}
                        </div>
                      )}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                        <span
                          style={{
                            backgroundColor: "rgba(9, 9, 11, 0.68)",
                            color: "#d4d4d8",
                            borderRadius: "9999px",
                            padding: "2px 7px",
                            fontSize: "9.5px",
                            fontWeight: "600",
                            fontVariantNumeric: "tabular-nums"
                          }}
                        >
                          {mediaType === "video"
                            ? `${Math.round(durationSec)}s · ${formatSizeShort(mediaFile?.size)}`
                            : `${wasPhotoCompressed ? "HD · " : ""}${formatSizeShort(mediaFile?.size)}`}
                        </span>
                      </div>
                    </div>

                    {/* Video preview mute button */}
                    {mediaType === "video" && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = !previewMuted;
                          setPreviewMuted(next);
                          if (previewVideoRef.current) previewVideoRef.current.muted = next;
                        }}
                        aria-label={previewMuted ? "Unmute story preview" : "Mute story preview"}
                        style={{
                          position: "absolute",
                          bottom: "8px",
                          right: "8px",
                          width: "28px",
                          height: "28px",
                          borderRadius: "50%",
                          backgroundColor: "rgba(9, 9, 11, 0.55)",
                          border: "1px solid rgba(255,255,255,0.18)",
                          color: "#f4f4f5",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer"
                        }}
                      >
                        {previewMuted ? <VolumeOff size={13} /> : <Volume2 size={13} />}
                      </button>
                    )}

                    {/* Remove / change button */}
                    {!isPreparing && (
                      <button
                        type="button"
                        className="nhm-tactile"
                        onClick={() => {
                          setMediaFile(null);
                          setNewPreviewUrl(null);
                          setThumbBlob(null);
                          setWasPhotoCompressed(false);
                        }}
                        title="Change media"
                        aria-label="Change media"
                        style={{
                          position: "absolute",
                          top: "14px",
                          right: "8px",
                          width: "28px",
                          height: "28px",
                          borderRadius: "50%",
                          backgroundColor: "rgba(9, 9, 11, 0.72)",
                          backdropFilter: "blur(6px)",
                          border: "none",
                          color: "#f4f4f5",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer"
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Caption + Sound controls */}
                  <div style={{ flex: 1, minWidth: "190px", display: "flex", flexDirection: "column", gap: "12px" }}>
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                        <label style={{ fontSize: "12px", fontWeight: "600", color: "#a1a1aa" }}>
                          Caption (optional)
                        </label>
                        {caption.length > 0 && (
                          <span style={{ fontSize: "11px", color: "#71717a", fontVariantNumeric: "tabular-nums" }}>
                            {220 - caption.length}
                          </span>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        maxLength={220}
                        disabled={isPreparing}
                        value={caption}
                        onChange={(e) => setCaption(e.target.value)}
                        placeholder="Add a note or tease..."
                        style={{
                          width: "100%",
                          backgroundColor: "#27272a",
                          border: "none",
                          borderRadius: "14px",
                          padding: "10px 12px",
                          color: "#f4f4f5",
                          fontSize: "13.5px",
                          outline: "none",
                          resize: "none",
                          fontFamily: "inherit",
                          boxSizing: "border-box"
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: "600", color: "#a1a1aa", marginBottom: "6px" }}>
                        <Music size={12} />
                        <span>Audio / Vibe label</span>
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        disabled={isPreparing}
                        value={soundTitle}
                        onChange={(e) => setSoundTitle(e.target.value)}
                        placeholder={mediaType === "image" ? "Photo Story" : "Original Sound"}
                        style={{
                          width: "100%",
                          backgroundColor: "#27272a",
                          border: "none",
                          borderRadius: "14px",
                          padding: "10px 12px",
                          color: "#f4f4f5",
                          fontSize: "13.5px",
                          outline: "none",
                          boxSizing: "border-box"
                        }}
                      />
                    </div>

                    <div style={{ fontSize: "11.5px", color: "#71717a", lineHeight: "1.4" }}>
                      Shares in the background so you can keep browsing immediately.
                    </div>
                  </div>
                </div>
              )}

              {/* Pin directly to a Profile Highlight Reel */}
              <div
                style={{
                  backgroundColor: "#18181b",
                  borderRadius: "18px",
                  padding: "14px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: "600", color: "#e4e4e7" }}>
                  <Sparkles size={14} color="#a1a1aa" />
                  <span>Pin to Profile Highlight</span>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={isPreparing}
                    onClick={() => {
                      setPinMode("none");
                      setSelectedHighlightId(null);
                    }}
                    style={{
                      padding: "7px 13px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: pinMode === "none" ? "#e4e4e7" : "#27272a",
                      color: pinMode === "none" ? "#09090b" : "#d4d4d8",
                      fontSize: "12px",
                      fontWeight: "600",
                      cursor: "pointer"
                    }}
                  >
                    24h Story Only
                  </button>

                  {highlightsList.map((hl) => {
                    const active = pinMode === "existing" && Number(selectedHighlightId) === Number(hl.id);
                    return (
                      <button
                        key={hl.id}
                        type="button"
                        className="nhm-tactile"
                        disabled={isPreparing}
                        onClick={() => {
                          setPinMode("existing");
                          setSelectedHighlightId(Number(hl.id));
                        }}
                        style={{
                          padding: "7px 13px",
                          borderRadius: "9999px",
                          border: "none",
                          backgroundColor: active ? "#e4e4e7" : "#27272a",
                          color: active ? "#09090b" : "#d4d4d8",
                          fontSize: "12px",
                          fontWeight: "600",
                          cursor: "pointer"
                        }}
                      >
                        {hl.title}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={isPreparing}
                    onClick={() => {
                      setPinMode("new");
                      setSelectedHighlightId(null);
                    }}
                    style={{
                      padding: "7px 13px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: pinMode === "new" ? "#e4e4e7" : "#27272a",
                      color: pinMode === "new" ? "#09090b" : "#d4d4d8",
                      fontSize: "12px",
                      fontWeight: "600",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "4px"
                    }}
                  >
                    <Plus size={13} />
                    <span>New Highlight</span>
                  </button>
                </div>

                {pinMode === "new" && (
                  <input
                    type="text"
                    maxLength={40}
                    disabled={isPreparing}
                    value={newHighlightTitle}
                    onChange={(e) => setNewHighlightTitle(e.target.value)}
                    placeholder="Highlight title (e.g. Behind the scenes, VIP)..."
                    style={{
                      width: "100%",
                      backgroundColor: "#27272a",
                      border: "none",
                      borderRadius: "12px",
                      padding: "10px 13px",
                      color: "#f4f4f5",
                      fontSize: "13px",
                      outline: "none",
                      boxSizing: "border-box"
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {pickerMediaType && (
        <MediaPickerSheet
          isOpen={Boolean(pickerMediaType)}
          onClose={() => setPickerMediaType(null)}
          onSelectFile={handleFileSelect}
          mediaType={pickerMediaType}
          title={pickerMediaType === "video" ? "Choose Story Video" : "Choose Story Photo"}
          subtitle={pickerMediaType === "video" ? "Clips up to 90s work best for 24h Stories" : "Select a photo for your 24h Story"}
        />
      )}
    </div>,
    document.body
  );
}
