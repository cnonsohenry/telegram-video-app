import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Film,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Music,
  Sparkles,
  Plus,
  ShieldCheck
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast, promptEmailVerification, openFeedbackSheet } from "../utils/toast";
import { reportClientIssue } from "../utils/behaviorTracker";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { getNextOverlayZIndex } from "../utils/zIndex";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import MediaPickerSheet from "./MediaPickerSheet";
import { captureVideoThumbnail } from "../utils/videoThumbnail";

const ALLOWED_VIDEO_EXTS = [".mp4", ".mov", ".webm", ".m4v", ".mkv"];
const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

export default function StoryComposerModal({
  isOpen,
  onClose,
  user,
  onSuccess,
  initialHighlightId = null
}) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "storyComposer");
  const [modalZIndex, setModalZIndex] = useState(1000240);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const scrollAreaRef = useRef(null);
  useSmoothWheelScroll(scrollAreaRef, { enabled: Boolean(isOpen && isDesktop) });

  const [mediaFile, setMediaFile] = useState(null);
  const [mediaType, setMediaType] = useState("video"); // "video" | "image"
  const [previewUrl, setPreviewUrl] = useState(null);
  const [thumbBlob, setThumbBlob] = useState(null);
  const [durationSec, setDurationSec] = useState(6);

  const [caption, setCaption] = useState("");
  const [soundTitle, setSoundTitle] = useState("");
  const [highlightsList, setHighlightsList] = useState([]);
  const [pinMode, setPinMode] = useState("none"); // "none" | "existing" | "new"
  const [selectedHighlightId, setSelectedHighlightId] = useState(null);
  const [newHighlightTitle, setNewHighlightTitle] = useState("");

  const [pickerMediaType, setPickerMediaType] = useState(null); // null | "video" | "image"
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("idle"); // "idle" | "uploading" | "processing" | "success" | "error"
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");

  const activeXhrRef = useRef(null);
  const previewUrlRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isCreatorAllowed = Boolean(
    user?.role === "admin" ||
    user?.is_managed ||
    user?.is_creator ||
    user?.role === "creator"
  );

  useEffect(() => {
    if (isOpen) {
      setModalZIndex(getNextOverlayZIndex());
      setErrorMessage("");
      setUploadStatus("idle");
      setUploadProgress(0);
      if (initialHighlightId) {
        setPinMode("existing");
        setSelectedHighlightId(Number(initialHighlightId));
      } else {
        setPinMode("none");
        setSelectedHighlightId(null);
      }
      setNewHighlightTitle("");

      // Fetch creator's existing manual highlights for one-tap pinning
      if (user?.username && isCreatorAllowed) {
        const token = localStorage.getItem("token");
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
    } else {
      if (activeXhrRef.current) {
        activeXhrRef.current.abort();
        activeXhrRef.current = null;
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      setMediaFile(null);
      setPreviewUrl(null);
      setThumbBlob(null);
      setCaption("");
      setSoundTitle("");
      setUploadProgress(0);
      setUploadStatus("idle");
      setErrorMessage("");
      setPickerMediaType(null);
    }
  }, [isOpen, initialHighlightId, user?.username, isCreatorAllowed]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const setNewPreviewUrl = (url) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = url;
    setPreviewUrl(url);
  };

  const handleFileSelect = (file) => {
    if (!file) return;
    setErrorMessage("");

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
      if (file.size > 15 * 1024 * 1024) {
        setErrorMessage("Story photos must be 15MB or smaller.");
        return;
      }
      setMediaType("image");
      setDurationSec(6);
      setThumbBlob(null);
      setMediaFile(file);
      if (!soundTitle) setSoundTitle("Photo Story");
      setNewPreviewUrl(URL.createObjectURL(file));
      return;
    }

    // Video story checks
    if (ext && !ALLOWED_VIDEO_EXTS.includes(ext)) {
      setErrorMessage("Unsupported video format. Use MP4, MOV, WebM, M4V, or MKV.");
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
      URL.revokeObjectURL(probeUrl);
    }, 5000);

    tempVideo.onloadedmetadata = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(probeUrl);

      const dur = tempVideo.duration;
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
      if (!soundTitle || soundTitle === "Photo Story") setSoundTitle("Original Sound");
      captureVideoThumbnail(file, { maxDimension: 540 }).then((blob) => {
        if (blob) setThumbBlob(blob);
      });
      setNewPreviewUrl(URL.createObjectURL(file));
    };

    tempVideo.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(probeUrl);
      setErrorMessage("Could not read video file. Please pick another clip.");
    };
  };

  const handlePublish = async () => {
    if (!mediaFile || uploadStatus === "uploading" || uploadStatus === "processing") return;
    if (pinMode === "new" && !newHighlightTitle.trim()) {
      setErrorMessage("Enter a name for the new Highlight or choose 24h Story Only.");
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) {
      setErrorMessage("Please sign in to post a Story.");
      return;
    }

    if (user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "story", email: user.email || "" });
      return;
    }

    setErrorMessage("");
    setUploadStatus("uploading");
    setUploadProgress(0);

    try {
      const preRes = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories/presigned-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          filename: mediaFile.name,
          filetype: mediaFile.type || (mediaType === "image" ? "image/jpeg" : "video/mp4"),
          media_type: mediaType
        })
      });

      const preData = await preRes.json().catch(() => ({}));
      if (!preRes.ok) {
        if (preData.requires_email_verification) {
          promptEmailVerification({ reason: "story", email: preData.email || user?.email || "" });
        }
        const preErr = new Error(preData.error || "Failed to initialize story upload.");
        if (preRes.status >= 400 && preRes.status < 500) preErr.isUserValidation = true;
        throw preErr;
      }

      const { internalId, r2Key, thumbKey, mediaUploadUrl, thumbUploadUrl, mimeType } = preData;

      const xhr = new XMLHttpRequest();
      activeXhrRef.current = xhr;

      xhr.upload.addEventListener("progress", (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.round((ev.loaded / ev.total) * 90);
          setUploadProgress(pct);
          if (pct >= 88) setUploadStatus("processing");
        }
      });

      await new Promise((resolve, reject) => {
        xhr.onload = () => {
          activeXhrRef.current = null;
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Cloud upload failed (HTTP ${xhr.status}).`));
        };
        xhr.onerror = () => {
          activeXhrRef.current = null;
          reject(new Error("Network error uploading story media."));
        };
        xhr.onabort = () => {
          activeXhrRef.current = null;
          const abortErr = new Error("Upload cancelled.");
          abortErr.isUserValidation = true;
          reject(abortErr);
        };
        xhr.open("PUT", mediaUploadUrl);
        xhr.setRequestHeader("Content-Type", mimeType || mediaFile.type || "application/octet-stream");
        xhr.send(mediaFile);
      });

      if (mediaType === "video" && thumbBlob && thumbUploadUrl) {
        await fetch(thumbUploadUrl, {
          method: "PUT",
          headers: { "Content-Type": "image/jpeg" },
          body: thumbBlob
        }).catch(() => {});
      }

      setUploadProgress(96);
      setUploadStatus("processing");

      const completeRes = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          internalId,
          r2Key,
          thumbKey,
          media_type: mediaType,
          duration: durationSec,
          sound_title: soundTitle.trim(),
          caption: caption.trim(),
          ...(pinMode === "existing" && selectedHighlightId ? { highlight_id: selectedHighlightId } : {}),
          ...(pinMode === "new" && newHighlightTitle.trim() ? { new_highlight_title: newHighlightTitle.trim() } : {})
        })
      });

      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok) {
        const compErr = new Error(completeData.error || "Could not publish story.");
        if (completeRes.status >= 400 && completeRes.status < 500) compErr.isUserValidation = true;
        throw compErr;
      }

      setUploadProgress(100);
      setUploadStatus("success");

      showToast(
        completeData.highlight
          ? `Story live & pinned to "${completeData.highlight.title}"!`
          : "24h Story published!",
        "success"
      );

      window.dispatchEvent(
        new CustomEvent("storiesUpdated", {
          detail: {
            action: "created",
            story: completeData.story,
            username: user?.username
          }
        })
      );
      if (completeData.highlight) {
        window.dispatchEvent(
          new CustomEvent("highlightsUpdated", {
            detail: {
              action: "updated",
              highlight: completeData.highlight,
              username: user?.username
            }
          })
        );
      }

      onSuccess?.(completeData);
      setTimeout(() => {
        handleSafeClose();
      }, 950);
    } catch (err) {
      const errMsg = err.message || "Failed to publish story.";
      if (!err?.isUserValidation) {
        reportClientIssue("upload_error", {
          component: "StoryComposerModal",
          target_type: "story_upload",
          message: errMsg,
          dedupMs: 8000,
          immediate: true
        });
      }
      setErrorMessage(errMsg);
      setUploadStatus("error");
    }
  };

  if (!isOpen) return null;

  const isBusy = uploadStatus === "uploading" || uploadStatus === "processing";
  const canPublish = Boolean(mediaFile && isCreatorAllowed && !isBusy);

  return createPortal(
    <div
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
        if (e.target === e.currentTarget && !isBusy) handleSafeClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: isDesktop ? "490px" : "580px",
          maxHeight: isDesktop ? "90dvh" : "92dvh",
          backgroundColor: "#0e0f13",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
          borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.07)" : undefined,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          color: "#e5e7eb",
          boxShadow: isDesktop ? "0 18px 44px rgba(0, 0, 0, 0.48)" : "0 -8px 28px rgba(0, 0, 0, 0.38)",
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

        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "14px 18px" : "10px 16px 12px 16px"
          }}
        >
          <button
            type="button"
            className="nhm-tactile"
            disabled={isBusy}
            onClick={handleSafeClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#9ca3af",
              minWidth: "48px",
              minHeight: "48px",
              margin: "-8px 0 -8px -10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: isBusy ? "default" : "pointer"
            }}
            aria-label="Close story composer"
          >
            <X size={21} strokeWidth={2} />
          </button>

          <div style={{ fontSize: "15.5px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f3f4f6" }}>
            {isBusy ? `Sharing (${uploadProgress}%)...` : "Share to Story"}
          </div>

          <button
            type="button"
            className="nhm-tactile"
            disabled={!canPublish}
            onClick={handlePublish}
            style={{
              backgroundColor: canPublish ? "#f3f4f6" : "#16181e",
              color: canPublish ? "#0a0b0d" : "#6b7280",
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
            {isBusy ? (
              <>
                <Loader2 size={14} className="nhm-spin" />
                <span>Sharing</span>
              </>
            ) : (
              <span>Share</span>
            )}
          </button>
        </div>

        {isBusy && (
          <div style={{ width: "100%", height: "2.5px", backgroundColor: "#16181e" }}>
            <div
              style={{
                width: `${uploadProgress}%`,
                height: "100%",
                backgroundColor: "#f3f4f6",
                transition: "width 0.22s ease"
              }}
            />
          </div>
        )}

        <div
          ref={scrollAreaRef}
          className="custom-scrollbar"
          style={{
            flex: 1,
            overflowY: "auto",
            padding: isDesktop ? "6px 20px 22px 20px" : "4px 16px calc(22px + env(safe-area-inset-bottom)) 16px"
          }}
        >
          {errorMessage && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                backgroundColor: "rgba(239, 68, 68, 0.1)",
                borderRadius: "14px",
                padding: "11px 14px",
                fontSize: "12.5px",
                color: "#fca5a5",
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
                  color: "#f3f4f6",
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
                backgroundColor: "#111215",
                borderRadius: "20px",
                padding: "28px 20px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "12px",
                animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  backgroundColor: "#16181e",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                <ShieldCheck size={23} color="#e5e7eb" strokeWidth={1.8} />
              </div>
              <div style={{ fontSize: "16px", fontWeight: "700", color: "#f3f4f6" }}>
                Creator Verification Required
              </div>
              <p style={{ margin: 0, fontSize: "13px", color: "#9ca3af", lineHeight: "1.5", maxWidth: "320px" }}>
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
                  backgroundColor: "#f3f4f6",
                  color: "#0a0b0d",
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
          ) : uploadStatus === "success" ? (
            <div
              style={{
                padding: "46px 16px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                textAlign: "center",
                gap: "10px",
                animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              <div
                style={{
                  width: "58px",
                  height: "58px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(16, 185, 129, 0.14)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                <CheckCircle2 size={32} color="#34d399" />
              </div>
              <div style={{ fontSize: "17.5px", fontWeight: "700", color: "#f3f4f6", marginTop: "4px" }}>
                Your story is live
              </div>
              <p style={{ margin: 0, fontSize: "13px", color: "#9ca3af", maxWidth: "280px", lineHeight: "1.45" }}>
                Visible for 24 hours on your profile ring and the Explore stories bar.
              </p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Creator identity row */}
              <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "2px 2px 4px 2px" }}>
                <img
                  src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)}
                  onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
                  alt=""
                  style={{ width: "36px", height: "36px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#16181e" }}
                />
                <div>
                  <div style={{ fontSize: "14px", fontWeight: "700", color: "#f3f4f6" }}>
                    {user?.display_name || user?.username}
                  </div>
                  <div style={{ fontSize: "12px", color: "#9ca3af" }}>
                    @{user?.username} · Live for 24h &amp; auto-archived
                  </div>
                </div>
              </div>

              {/* Layered Obsidian Media Card OR 9:16 Live Preview */}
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
                    backgroundColor: isDragOver ? "#17191d" : "#111215",
                    borderRadius: "20px",
                    padding: "28px 20px",
                    textAlign: "center",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "12px",
                    transition: "background-color 0.2s ease, transform 0.2s ease"
                  }}
                >
                  <div style={{ fontSize: "15px", fontWeight: "700", color: "#f3f4f6" }}>
                    Choose a clip or photo
                  </div>
                  <div style={{ fontSize: "12.5px", color: "#9ca3af", maxWidth: "290px", lineHeight: "1.48" }}>
                    Videos up to 90s or crisp photos. Vertical 9:16 fills the frame cleanly.
                  </div>
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center", marginTop: "4px" }}>
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => setPickerMediaType("video")}
                      style={{
                        backgroundColor: "#f3f4f6",
                        color: "#0a0b0d",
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
                      onClick={() => setPickerMediaType("image")}
                      style={{
                        backgroundColor: "#1b1e26",
                        color: "#f3f4f6",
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
                    backgroundColor: "#111215",
                    borderRadius: "20px",
                    padding: "14px",
                    display: "flex",
                    gap: "14px",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    animation: "nhmAuthFadeUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
                  }}
                >
                  {/* 9:16 Preview Frame */}
                  <div
                    style={{
                      position: "relative",
                      width: "148px",
                      aspectRatio: "9/16",
                      borderRadius: "16px",
                      overflow: "hidden",
                      backgroundColor: "#0a0b0d",
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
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
                        src={previewUrl}
                        autoPlay
                        loop
                        muted
                        playsInline
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    )}
                    {caption.trim() && (
                      <div
                        style={{
                          position: "absolute",
                          bottom: "10px",
                          left: "8px",
                          right: "8px",
                          backgroundColor: "rgba(10, 11, 13, 0.68)",
                          backdropFilter: "blur(8px)",
                          WebkitBackdropFilter: "blur(8px)",
                          borderRadius: "10px",
                          padding: "5px 8px",
                          fontSize: "11px",
                          color: "#f3f4f6",
                          textAlign: "center",
                          lineHeight: "1.35",
                          wordBreak: "break-word"
                        }}
                      >
                        {caption.trim()}
                      </div>
                    )}
                    {!isBusy && (
                      <button
                        type="button"
                        className="nhm-tactile"
                        onClick={() => {
                          setMediaFile(null);
                          setNewPreviewUrl(null);
                          setThumbBlob(null);
                        }}
                        title="Change media"
                        style={{
                          position: "absolute",
                          top: "6px",
                          right: "6px",
                          width: "28px",
                          height: "28px",
                          borderRadius: "50%",
                          backgroundColor: "rgba(10, 11, 13, 0.72)",
                          backdropFilter: "blur(6px)",
                          border: "none",
                          color: "#f3f4f6",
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
                  <div style={{ flex: 1, minWidth: "196px", display: "flex", flexDirection: "column", gap: "12px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "12px", fontWeight: "600", color: "#9ca3af", marginBottom: "6px" }}>
                        Caption (optional)
                      </label>
                      <textarea
                        rows={3}
                        maxLength={220}
                        disabled={isBusy}
                        value={caption}
                        onChange={(e) => setCaption(e.target.value)}
                        placeholder="Add a quiet note or tease..."
                        style={{
                          width: "100%",
                          backgroundColor: "#16181e",
                          border: "none",
                          borderRadius: "14px",
                          padding: "10px 12px",
                          color: "#f3f4f6",
                          fontSize: "13.5px",
                          outline: "none",
                          resize: "none",
                          fontFamily: "inherit",
                          boxSizing: "border-box"
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: "600", color: "#9ca3af", marginBottom: "6px" }}>
                        <Music size={12} />
                        <span>Audio / Vibe label</span>
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        disabled={isBusy}
                        value={soundTitle}
                        onChange={(e) => setSoundTitle(e.target.value)}
                        placeholder={mediaType === "image" ? "Photo Story" : "Original Sound"}
                        style={{
                          width: "100%",
                          backgroundColor: "#16181e",
                          border: "none",
                          borderRadius: "14px",
                          padding: "10px 12px",
                          color: "#f3f4f6",
                          fontSize: "13.5px",
                          outline: "none",
                          boxSizing: "border-box"
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Pin directly to a Profile Highlight Reel */}
              <div
                style={{
                  backgroundColor: "#111215",
                  borderRadius: "18px",
                  padding: "14px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: "600", color: "#e5e7eb" }}>
                  <Sparkles size={14} color="#9ca3af" />
                  <span>Pin to Profile Highlight</span>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={isBusy}
                    onClick={() => {
                      setPinMode("none");
                      setSelectedHighlightId(null);
                    }}
                    style={{
                      padding: "7px 13px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: pinMode === "none" ? "#f3f4f6" : "#16181e",
                      color: pinMode === "none" ? "#0a0b0d" : "#d4d4d8",
                      fontSize: "12px",
                      fontWeight: "600",
                      cursor: "pointer",
                      transition: "all 0.18s ease"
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
                        disabled={isBusy}
                        onClick={() => {
                          setPinMode("existing");
                          setSelectedHighlightId(Number(hl.id));
                        }}
                        style={{
                          padding: "7px 13px",
                          borderRadius: "9999px",
                          border: "none",
                          backgroundColor: active ? "#f3f4f6" : "#16181e",
                          color: active ? "#0a0b0d" : "#d4d4d8",
                          fontSize: "12px",
                          fontWeight: "600",
                          cursor: "pointer",
                          transition: "all 0.18s ease"
                        }}
                      >
                        {hl.title}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={isBusy}
                    onClick={() => {
                      setPinMode("new");
                      setSelectedHighlightId(null);
                    }}
                    style={{
                      padding: "7px 13px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: pinMode === "new" ? "#f3f4f6" : "#1b1e26",
                      color: pinMode === "new" ? "#0a0b0d" : "#d4d4d8",
                      fontSize: "12px",
                      fontWeight: "600",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                      transition: "all 0.18s ease"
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
                    disabled={isBusy}
                    value={newHighlightTitle}
                    onChange={(e) => setNewHighlightTitle(e.target.value)}
                    placeholder="Highlight title (e.g. Behind the scenes, VIP)..."
                    style={{
                      width: "100%",
                      backgroundColor: "#16181e",
                      border: "none",
                      borderRadius: "12px",
                      padding: "10px 13px",
                      color: "#f3f4f6",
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
