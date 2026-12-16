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
  Clock,
  Bookmark,
  RefreshCw,
  ChevronRight,
  MessageSquareText
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { promptEmailVerification, openFeedbackSheet, showToast } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSheetDragDismiss } from "../hooks/useSwipeGestures";
import { getNextOverlayZIndex } from "../utils/zIndex";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import MediaPickerSheet from "./MediaPickerSheet";
import MediaStudioEditor from "./MediaStudioEditor";
import StudioDraftsSheet from "./StudioDraftsSheet";
import { captureVideoThumbnail, compressStoryImage } from "../utils/videoThumbnail";
import { startStoryUpload } from "../utils/uploadManager";
import { pickStoryMediaDirectly, openDirectMediaPicker, VIDEO_ACCEPT } from "../utils/directMediaPicker";
import {
  createDefaultStudioState,
  hasActiveStudioEdits,
  hasStaticOverlayLayers,
  serializeStudioEditsForServer,
  renderOverlaysToPngBlob,
  bakeEditedPhotoToFile,
  getOverlayDimensionsForMedia
} from "../utils/mediaStudioCanvas";
import {
  saveStudioDraft,
  listStudioDrafts,
  getStudioDraft,
  deleteStudioDraft
} from "../utils/studioDrafts";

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
  targetUserId = null,
  initialFile = null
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

  // Instagram-style Media Studio & Drafts state
  const [studioState, setStudioState] = useState(() => createDefaultStudioState());
  const [mediaDims, setMediaDims] = useState({ width: 1080, height: 1920 });
  const [draftsList, setDraftsList] = useState([]);
  const [showDrafts, setShowDrafts] = useState(false);
  const [showDetailsSheet, setShowDetailsSheet] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [loadingInitialFile, setLoadingInitialFile] = useState(false);
  const consumedInitialFileRef = useRef(null);

  const previewUrlRef = useRef(null);
  const previewVideoRef = useRef(null);
  const thumbCapturePromiseRef = useRef(null);
  const desktopVideoInputRef = useRef(null);
  const desktopImageInputRef = useRef(null);

  useSheetDragDismiss({
    sheetRef,
    backdropRef,
    scrollRef: scrollAreaRef,
    enabled: Boolean(!isDesktop && isOpen && !isPreparing && !pickerMediaType && !previewUrl),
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
      setShowDrafts(false);
      listStudioDrafts("story").then((rows) => setDraftsList(rows)).catch(() => {});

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
      setStudioState(createDefaultStudioState());
      setActiveDraftId(null);
      setShowDrafts(false);
      setShowDetailsSheet(false);
      setLoadingInitialFile(false);
      consumedInitialFileRef.current = null;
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
      setStudioState(createDefaultStudioState({ duration: 0 }));
      setActiveDraftId(null);
      setShowDrafts(false);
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

      const initialTrimEnd = Math.min(dur, 90);
      setMediaType("video");
      setDurationSec(Math.round(initialTrimEnd * 10) / 10);
      setStudioState({
        ...createDefaultStudioState({ duration: dur }),
        trimStart: 0,
        trimEnd: initialTrimEnd
      });
      setActiveDraftId(null);
      setShowDrafts(false);
      setMediaFile(file);
      setThumbBlob(null);
      setPreviewMuted(true);
      if (!soundTitle || soundTitle === "Photo Story") setSoundTitle("Original Sound");
      if (dur > 90) {
        showToast("Video is over 90s — auto-trimmed to 90s. Adjust in Edit → Trim.", "info", 4200);
      }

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

  const handleSaveDraft = async (capturedThumbBlob = null) => {
    if (!mediaFile || savingDraft) return;
    setSavingDraft(true);
    try {
      const savedId = await saveStudioDraft({
        id: activeDraftId,
        kind: "story",
        file: mediaFile,
        mediaType,
        studioState,
        caption,
        soundTitle,
        extraMeta: { pinMode, selectedHighlightId, newHighlightTitle },
        thumbBlob: capturedThumbBlob || thumbBlob || null
      });
      setActiveDraftId(savedId);
      const updated = await listStudioDrafts("story");
      setDraftsList(updated);
      showToast("Story saved to Drafts!", "success");
    } catch (err) {
      showToast(err?.message || "Could not save draft.", "error");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleLoadDraft = async (draftId) => {
    try {
      const draft = await getStudioDraft(draftId);
      if (!draft?.file) {
        showToast("Draft media is no longer available.", "error");
        return;
      }
      setMediaFile(draft.file);
      setMediaType(draft.mediaType || "video");
      setStudioState(draft.studioState || createDefaultStudioState());
      setCaption(draft.caption || "");
      setSoundTitle(draft.soundTitle || "");
      if (draft.extraMeta?.pinMode) setPinMode(draft.extraMeta.pinMode);
      if (draft.extraMeta?.selectedHighlightId) setSelectedHighlightId(draft.extraMeta.selectedHighlightId);
      if (draft.extraMeta?.newHighlightTitle) setNewHighlightTitle(draft.extraMeta.newHighlightTitle);
      setThumbBlob(draft.thumbBlob || null);
      setActiveDraftId(draft.id);
      setShowDrafts(false);
      setNewPreviewUrl(URL.createObjectURL(draft.file));
      showToast("Draft restored!", "success");
    } catch {
      showToast("Failed to load draft.", "error");
    }
  };

  const handleDeleteDraft = async (draftId) => {
    await deleteStudioDraft(draftId);
    if (activeDraftId === draftId) setActiveDraftId(null);
    const updated = await listStudioDrafts("story");
    setDraftsList(updated);
    showToast("Draft deleted.", "info");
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

    const activeEdits = hasActiveStudioEdits(studioState, { mediaType });
    const hasPhotoMusic = mediaType === "image" && Boolean(studioState?.audio?.trackId);

    // Validate final trimmed duration for Video Stories (1s - 90s)
    let finalDuration = durationSec;
    if (mediaType === "video") {
      const srcDur = Number(studioState?.sourceDuration || durationSec || 0);
      const tStart = Math.max(0, Number(studioState?.trimStart || 0));
      const tEnd = Number(studioState?.trimEnd || srcDur || 0) > tStart
        ? Number(studioState.trimEnd)
        : srcDur;
      const spd = Math.max(0.5, Math.min(2, Number(studioState?.speed || 1)));
      finalDuration = Math.max(1, Math.round(((tEnd - tStart) / spd) * 10) / 10);
      if (finalDuration > 90.5) {
        setErrorMessage(`Trimmed story is ${Math.round(finalDuration)}s — Story videos must be 90 seconds or less. Adjust Trim or Speed.`);
        return;
      }
    } else if (hasPhotoMusic) {
      finalDuration = Math.max(3, Math.min(30, Number(studioState?.photoDuration || 10)));
    }

    setErrorMessage("");
    setIsPreparing(true);

    try {
      let uploadFile = mediaFile;
      let serializedEdits = null;
      let overlayBlob = null;
      let renderPhotoToVideo = false;

      if (mediaType === "image") {
        if (hasPhotoMusic) {
          // Bake photo visual edits (crop, rotate/flip, filters, text, stickers) into crisp JPEG, then render MP4 + Afrobeat music + timed captions on engine!
          uploadFile = await bakeEditedPhotoToFile({
            imageFile: mediaFile,
            studioState,
            includeCaptions: false
          });
          renderPhotoToVideo = true;
          serializedEdits = serializeStudioEditsForServer({
            ...studioState,
            filterPreset: "none",
            adjustments: { brightness: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 },
            rotate: 0,
            flipH: false,
            aspect: "original"
          });
        } else if (activeEdits) {
          // Instant client-side canvas bake (<60ms) for edited Photo Stories!
          uploadFile = await bakeEditedPhotoToFile({
            imageFile: mediaFile,
            studioState,
            includeCaptions: true
          });
        }
      } else if (activeEdits) {
        serializedEdits = serializeStudioEditsForServer(studioState);
        if (hasStaticOverlayLayers(studioState)) {
          const ovDims = getOverlayDimensionsForMedia({
            naturalWidth: mediaDims.width,
            naturalHeight: mediaDims.height,
            studioState
          });
          overlayBlob = await renderOverlaysToPngBlob({
            width: ovDims.width,
            height: ovDims.height,
            textLayers: studioState.textLayers || [],
            stickers: studioState.stickers || []
          });
        }
      }

      await startStoryUpload({
        file: uploadFile,
        mediaType,
        thumbBlob,
        thumbCapturePromise: mediaType === "video" ? thumbCapturePromiseRef.current : null,
        duration: finalDuration,
        soundTitle: soundTitle.trim(),
        caption: caption.trim(),
        pinMode,
        selectedHighlightId,
        newHighlightTitle: newHighlightTitle.trim(),
        user,
        targetUserId,
        studioEdits: serializedEdits,
        overlayBlob,
        renderPhotoToVideo,
        onSuccess
      });

      if (activeDraftId) {
        deleteStudioDraft(activeDraftId).catch(() => {});
      }

      // Smooth Instagram handoff: close composer immediately while GlobalUploadBanner finishes sharing
      setIsPreparing(false);
      handleSafeClose();
    } catch (err) {
      setIsPreparing(false);
      if (err?.requiresEmailVerification) return;
      setErrorMessage(err?.message || "Failed to share story.");
    }
  };

  // Immediately load initialFile when passed from 1-tap direct OS gallery picker
  useEffect(() => {
    if (isOpen && initialFile && consumedInitialFileRef.current !== initialFile) {
      consumedInitialFileRef.current = initialFile;
      setLoadingInitialFile(true);
      Promise.resolve(handleFileSelect(initialFile)).finally(() => {
        setLoadingInitialFile(false);
      });
    }
  }, [isOpen, initialFile]);

  const triggerPick = (kind) => {
    if (isPreparing) return;
    if (kind === "video") {
      openDirectMediaPicker({ accept: VIDEO_ACCEPT, onFileSelected: handleFileSelect });
      return;
    }
    if (kind === "image") {
      openDirectMediaPicker({
        accept: "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,image/*",
        onFileSelected: handleFileSelect
      });
      return;
    }
    pickStoryMediaDirectly(handleFileSelect);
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
        width: "100vw",
        height: "100dvh",
        zIndex: modalZIndex,
        backgroundColor: "#000000",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        color: "#e4e4e7"
      }}
    >
      {/* Hidden desktop native pickers */}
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

      {/* ===================================================
          STAGE 1: FULLSCREEN INSTAGRAM STORY PREVIEW & STUDIO
      =================================================== */}
      {previewUrl && isCreatorAllowed ? (
        <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", backgroundColor: "#000000" }}>
          <MediaStudioEditor
            file={mediaFile}
            previewUrl={previewUrl}
            mediaType={mediaType}
            mode="story"
            studioState={studioState}
            onChange={setStudioState}
            caption={caption}
            onCaptionChange={setCaption}
            onSoundTitleChange={(label) => setSoundTitle(label || (mediaType === "image" ? "Photo Story" : "Original Sound"))}
            onCoverCaptured={mediaType === "video" ? (blob) => setThumbBlob(blob) : undefined}
            onSaveDraft={handleSaveDraft}
            savingDraft={savingDraft}
            draftsList={draftsList}
            onSelectDraft={handleLoadDraft}
            onDeleteDraft={handleDeleteDraft}
            onClose={() => !isPreparing && handleSafeClose()}
            onReplaceMedia={() => {
              if (isPreparing) return;
              pickStoryMediaDirectly((nextFile) => {
                setShowDetailsSheet(false);
                handleFileSelect(nextFile);
              });
            }}
            onDurationReady={(dur, dims) => {
              if (dims?.width && dims?.height) setMediaDims(dims);
              if (dur > 0) setDurationSec(Math.min(90, Math.round(dur * 10) / 10));
            }}
            externalSheetOpen={showDetailsSheet}
            creatorUsername={user?.username || ""}
            category="story"
            maxDuration={90}
            showToast={showToast}
            topCenterSlot={
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 13px",
                  borderRadius: "999px",
                  background: "rgba(15,16,20,0.42)",
                  backdropFilter: "blur(16px)",
                  WebkitBackdropFilter: "blur(16px)",
                  border: "1px solid rgba(255,255,255,0.09)",
                  fontSize: "12px",
                  fontWeight: 500,
                  color: "var(--atelier-ivory, #f3f4f6)",
                  boxShadow: "0 4px 16px rgba(0,0,0,0.2)"
                }}
              >
                <img
                  src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)}
                  onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
                  alt=""
                  style={{ width: "18px", height: "18px", borderRadius: "50%", objectFit: "cover" }}
                />
                <span>{isAdminTargetMode ? `@${user?.username}` : "Your Story"}</span>
              </div>
            }
            bottomBarSlot={
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                {/* Caption + Highlight Sub-Modal Trigger */}
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => setShowDetailsSheet(true)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: "11px 15px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255,255,255,0.09)",
                    background: "rgba(15,16,20,0.46)",
                    backdropFilter: "blur(16px)",
                    WebkitBackdropFilter: "blur(16px)",
                    color: "var(--atelier-ivory, #f3f4f6)",
                    fontSize: "13px",
                    fontWeight: 500,
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    cursor: "pointer",
                    boxShadow: "0 4px 16px rgba(0,0,0,0.22)"
                  }}
                >
                  <MessageSquareText size={15} strokeWidth={1.8} color="#a1a1aa" style={{ flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "left", color: caption.trim() ? "#f3f4f6" : "#a1a1aa" }}>
                    {caption.trim()
                      ? caption.trim()
                      : pinMode !== "none"
                        ? `Pinned to ${pinMode === "new" ? (newHighlightTitle || "New Highlight") : (highlightsList.find((h) => Number(h.id) === Number(selectedHighlightId))?.title || "Highlight")}`
                        : "Add note or pin highlight…"}
                  </span>
                  {pinMode !== "none" && <Sparkles size={13} color="#f43f5e" style={{ flexShrink: 0 }} />}
                </button>

                {/* Primary Share Story Pill */}
                <button
                  type="button"
                  className="nhm-tactile"
                  disabled={!canPublish}
                  onClick={handlePublish}
                  style={{
                    padding: "11px 20px",
                    borderRadius: "999px",
                    border: "none",
                    background: canPublish ? "#e4e4e7" : "rgba(39,39,42,0.85)",
                    color: canPublish ? "#09090b" : "#71717a",
                    fontSize: "13.5px",
                    fontWeight: 600,
                    cursor: canPublish ? "pointer" : "not-allowed",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    flexShrink: 0,
                    boxShadow: "0 6px 20px rgba(0,0,0,0.28)"
                  }}
                >
                  {isPreparing ? (
                    <>
                      <Loader2 size={15} className="spin-animation" />
                      <span>Sharing</span>
                    </>
                  ) : (
                    <>
                      <span>Share</span>
                      <ChevronRight size={16} strokeWidth={2.5} />
                    </>
                  )}
                </button>
              </div>
            }
          />

          {/* Floating Error / Cooldown Toast Pill */}
          {(errorMessage || emailUnverified || cooldownSec > 0 || quotaExhausted) && (
            <div
              style={{
                position: "absolute",
                top: "calc(68px + env(safe-area-inset-top))",
                left: "14px",
                right: "68px",
                zIndex: 42,
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "9px 12px",
                borderRadius: "14px",
                background: errorMessage ? "rgba(136, 19, 55, 0.9)" : "rgba(24, 24, 27, 0.9)",
                backdropFilter: "blur(12px)",
                border: "1px solid rgba(255,255,255,0.16)",
                fontSize: "12px",
                color: "#fafafa"
              }}
            >
              <AlertCircle size={15} color="#fda4af" style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, lineHeight: 1.35 }}>
                {errorMessage || (emailUnverified ? "Verify your email to share Stories." : cooldownSec > 0 ? `Ready to share in ${cooldownSec}s.` : "Daily story limit reached.")}
              </span>
              {errorMessage && (
                <button
                  type="button"
                  onClick={() => setErrorMessage("")}
                  style={{ background: "none", border: "none", color: "#fda4af", cursor: "pointer", padding: "2px" }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}

          {/* Story Details Sub-Modal (Caption, Sound Label, Highlight Pin) */}
          {showDetailsSheet && (
            <div
              onClick={() => setShowDetailsSheet(false)}
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 55,
                background: "rgba(0,0,0,0.42)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
                alignItems: "center"
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: "100%",
                  maxWidth: "560px",
                  maxHeight: "74dvh",
                  background: "rgba(18, 18, 22, 0.97)",
                  backdropFilter: "blur(24px)",
                  WebkitBackdropFilter: "blur(24px)",
                  borderTop: "1px solid rgba(255,255,255,0.12)",
                  borderRadius: "24px 24px 0 0",
                  display: "flex",
                  flexDirection: "column",
                  overflow: "hidden",
                  animation: "nhmStudioSheetUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
                }}
              >
                <div style={{ display: "flex", justifyContent: "center", paddingTop: "9px", paddingBottom: "2px" }}>
                  <div style={{ width: "36px", height: "4px", borderRadius: "999px", background: "rgba(255,255,255,0.2)" }} />
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 16px 12px 16px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                  <span style={{ fontSize: "15px", fontWeight: 700, color: "#fafafa" }}>Story Details</span>
                  <button
                    type="button"
                    onClick={() => setShowDetailsSheet(false)}
                    style={{ padding: "6px 15px", borderRadius: "999px", border: "none", background: "#e4e4e7", color: "#09090b", fontSize: "12.5px", fontWeight: 700, cursor: "pointer" }}
                  >
                    Done
                  </button>
                </div>

                <div className="custom-scrollbar" style={{ flex: 1, overflowY: "auto", padding: "14px 16px calc(20px + env(safe-area-inset-bottom)) 16px", display: "flex", flexDirection: "column", gap: "14px" }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                      <label style={{ fontSize: "12px", fontWeight: 600, color: "#a1a1aa" }}>Story Note / Caption</label>
                      {caption.length > 0 && <span style={{ fontSize: "11px", color: "#71717a" }}>{220 - caption.length}</span>}
                    </div>
                    <textarea
                      rows={3}
                      maxLength={220}
                      disabled={isPreparing}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Add a caption or tease…"
                      style={{
                        width: "100%",
                        backgroundColor: "#27272a",
                        border: "none",
                        borderRadius: "14px",
                        padding: "11px 13px",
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
                    <label style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: 600, color: "#a1a1aa", marginBottom: "6px" }}>
                      <Music size={12} color={studioState?.audio?.trackId ? "#f43f5e" : "#a1a1aa"} />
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
                        padding: "10px 13px",
                        color: "#f4f4f5",
                        fontSize: "13.5px",
                        outline: "none",
                        boxSizing: "border-box"
                      }}
                    />
                  </div>

                  <div style={{ backgroundColor: "#18181b", border: "1px solid #27272a", borderRadius: "16px", padding: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: 600, color: "#e4e4e7" }}>
                      <Sparkles size={14} color="#f43f5e" />
                      <span>Pin to Profile Highlight</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      <button
                        type="button"
                        disabled={isPreparing}
                        onClick={() => { setPinMode("none"); setSelectedHighlightId(null); }}
                        style={{ padding: "7px 13px", borderRadius: "9999px", border: "none", backgroundColor: pinMode === "none" ? "#e4e4e7" : "#27272a", color: pinMode === "none" ? "#09090b" : "#d4d4d8", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                      >
                        24h Story Only
                      </button>
                      {highlightsList.map((hl) => {
                        const active = pinMode === "existing" && Number(selectedHighlightId) === Number(hl.id);
                        return (
                          <button
                            key={hl.id}
                            type="button"
                            disabled={isPreparing}
                            onClick={() => { setPinMode("existing"); setSelectedHighlightId(Number(hl.id)); }}
                            style={{ padding: "7px 13px", borderRadius: "9999px", border: "none", backgroundColor: active ? "#e4e4e7" : "#27272a", color: active ? "#09090b" : "#d4d4d8", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                          >
                            {hl.title}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        disabled={isPreparing}
                        onClick={() => { setPinMode("new"); setSelectedHighlightId(null); }}
                        style={{ padding: "7px 13px", borderRadius: "9999px", border: "none", backgroundColor: pinMode === "new" ? "#e4e4e7" : "#27272a", color: pinMode === "new" ? "#09090b" : "#d4d4d8", fontSize: "12px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}
                      >
                        <Plus size={13} /> New Highlight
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
                        style={{ width: "100%", backgroundColor: "#27272a", border: "none", borderRadius: "12px", padding: "10px 13px", color: "#f4f4f5", fontSize: "13px", outline: "none", boxSizing: "border-box" }}
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!canPublish}
                    onClick={() => {
                      setShowDetailsSheet(false);
                      handlePublish();
                    }}
                    style={{
                      width: "100%",
                      padding: "13px 18px",
                      borderRadius: "999px",
                      border: "none",
                      background: canPublish ? "#e4e4e7" : "#27272a",
                      color: canPublish ? "#09090b" : "#71717a",
                      fontSize: "14px",
                      fontWeight: 700,
                      cursor: canPublish ? "pointer" : "not-allowed",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px"
                    }}
                  >
                    {isPreparing ? <><Loader2 size={15} className="spin-animation" /> Sharing…</> : "Share to Story"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : loadingInitialFile && !errorMessage ? (
        <div style={{ width: "100%", height: "100%", backgroundColor: "#000000", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Loader2 size={28} color="#e4e4e7" className="spin-animation" />
        </div>
      ) : (
        /* ===================================================
           STAGE 0: FULLSCREEN MEDIA PICKER (FALLBACK / DRAFTS)
        =================================================== */
        <div
          ref={sheetRef}
          style={{
            width: "100%",
            height: "100%",
            backgroundColor: "#09090b",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden"
          }}
        >
          {isAdminTargetMode && user?.username && (
            <div style={{ padding: "8px 16px", backgroundColor: "#14161b", borderBottom: "1px solid rgba(255, 255, 255, 0.06)", fontSize: "12px", fontWeight: 600, color: "#d4d4d8", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
              <ShieldCheck size={14} color="#a1a1aa" />
              <span>Admin story · Posting as @{user.username}</span>
            </div>
          )}

          {/* Fullscreen Picker Header */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "calc(8px + env(safe-area-inset-top)) 16px 10px 16px", borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}>
            <button
              type="button"
              className="nhm-tactile"
              disabled={isPreparing}
              onClick={handleSafeClose}
              style={{ background: "transparent", border: "none", color: "#e4e4e7", minWidth: "48px", minHeight: "48px", margin: "-6px 0 -6px -10px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              aria-label="Close story composer"
            >
              <X size={22} strokeWidth={2} />
            </button>

            <div style={{ fontSize: "16px", fontWeight: 700, letterSpacing: "-0.015em", color: "#f4f4f5" }}>
              New Story
            </div>

            <button
              type="button"
              onClick={() => setShowDrafts((v) => !v)}
              style={{
                backgroundColor: showDrafts ? "#27272a" : "#18181b",
                color: "#e4e4e7",
                border: "1px solid #27272a",
                borderRadius: "9999px",
                padding: "7px 13px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px"
              }}
            >
              <Bookmark size={13} color={draftsList.length > 0 ? "#f43f5e" : "#a1a1aa"} />
              <span>Drafts{draftsList.length > 0 ? ` (${draftsList.length})` : ""}</span>
            </button>
          </div>

          <div
            ref={scrollAreaRef}
            className="custom-scrollbar"
            style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: isCreatorAllowed && !showDrafts ? "center" : "flex-start",
              padding: "20px 16px calc(28px + env(safe-area-inset-bottom)) 16px"
            }}
          >
            <div style={{ width: "100%", maxWidth: "520px", display: "flex", flexDirection: "column", gap: "14px" }}>
              {emailUnverified && (
                <div style={{ display: "flex", alignItems: "center", gap: "10px", backgroundColor: "#18181b", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "10px 14px" }}>
                  <ShieldCheck size={16} color="#e4e4e7" style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: "12.5px", color: "#d4d4d8" }}>Verify your email once before sharing 24h Stories.</span>
                  <button type="button" onClick={() => promptEmailVerification({ reason: "story", email: user?.email || "" })} style={{ backgroundColor: "#e4e4e7", color: "#09090b", border: "none", borderRadius: "9999px", padding: "6px 12px", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>
                    Verify
                  </button>
                </div>
              )}

              {!emailUnverified && (cooldownSec > 0 || quotaExhausted) && (
                <div style={{ display: "flex", alignItems: "center", gap: "10px", backgroundColor: "#18181b", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "10px 14px", fontSize: "12.5px", color: "#e4e4e7" }}>
                  <Clock size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
                  <span>{cooldownSec > 0 ? `Ready to share next story in ${cooldownSec}s.` : `Daily story limit reached (${quotaInfo?.story?.daily_used}/${quotaInfo?.story?.daily_limit} in 24h).`}</span>
                </div>
              )}

              {errorMessage && (
                <div style={{ display: "flex", alignItems: "center", gap: "10px", backgroundColor: "rgba(244, 63, 94, 0.12)", border: "1px solid rgba(244, 63, 94, 0.28)", borderRadius: "14px", padding: "11px 14px", fontSize: "12.5px", color: "#fda4af" }}>
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1 }}>{errorMessage}</span>
                  <button type="button" onClick={() => openFeedbackSheet({ category: "upload", summary: errorMessage })} style={{ backgroundColor: "rgba(255,255,255,0.08)", color: "#f4f4f5", border: "none", borderRadius: "9999px", padding: "5px 11px", fontSize: "11.5px", fontWeight: 600, cursor: "pointer" }}>
                    Report
                  </button>
                </div>
              )}

              {showDrafts && (
                <StudioDraftsSheet
                  title="Story Drafts"
                  drafts={draftsList}
                  onSelectDraft={handleLoadDraft}
                  onDeleteDraft={handleDeleteDraft}
                  onClose={() => setShowDrafts(false)}
                />
              )}

              {!isCreatorAllowed ? (
                <div style={{ backgroundColor: "#18181b", borderRadius: "22px", padding: "32px 22px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px" }}>
                  <div style={{ width: "56px", height: "56px", borderRadius: "50%", backgroundColor: "#27272a", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <ShieldCheck size={25} color="#e4e4e7" strokeWidth={1.8} />
                  </div>
                  <div style={{ fontSize: "17px", fontWeight: 700, color: "#f4f4f5" }}>Creator Verification Required</div>
                  <p style={{ margin: 0, fontSize: "13px", color: "#a1a1aa", lineHeight: 1.5, maxWidth: "320px" }}>
                    Verified creators can post 24-hour status stories and curate permanent Profile Highlights.
                  </p>
                  <button type="button" onClick={() => { handleSafeClose(); window.dispatchEvent(new CustomEvent("openCreatorSetup")); }} style={{ marginTop: "6px", backgroundColor: "#e4e4e7", color: "#09090b", border: "none", borderRadius: "9999px", padding: "12px 24px", fontSize: "13.5px", fontWeight: 700, cursor: "pointer" }}>
                    Complete Creator Setup
                  </button>
                </div>
              ) : (
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
                  }}
                  style={{
                    backgroundColor: isDragOver ? "#27272a" : "#18181b",
                    border: isDragOver ? "1.5px dashed #e4e4e7" : "1.5px dashed rgba(255,255,255,0.12)",
                    borderRadius: "24px",
                    padding: "40px 24px",
                    textAlign: "center",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "14px",
                    transition: "background-color 0.2s ease, border-color 0.2s ease"
                  }}
                >
                  <div style={{ width: "58px", height: "58px", borderRadius: "50%", backgroundColor: "#27272a", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Sparkles size={24} color="#f43f5e" />
                  </div>
                  <div style={{ fontSize: "18px", fontWeight: 700, color: "#fafafa", letterSpacing: "-0.02em" }}>
                    Create a 24h Story
                  </div>
                  <div style={{ fontSize: "13px", color: "#a1a1aa", maxWidth: "320px", lineHeight: 1.5 }}>
                    Pick a video or photo to open fullscreen preview with Music, Text, Stickers, Captions, Filters & Trim.
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", width: "100%", maxWidth: "320px", marginTop: "6px" }}>
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => triggerPick("video")}
                      style={{ backgroundColor: "#e4e4e7", color: "#09090b", border: "none", borderRadius: "9999px", padding: "12px 18px", fontSize: "13.5px", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "7px" }}
                    >
                      <Film size={16} />
                      <span>Video</span>
                    </button>
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => triggerPick("image")}
                      style={{ backgroundColor: "#27272a", color: "#f4f4f5", border: "none", borderRadius: "9999px", padding: "12px 18px", fontSize: "13.5px", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "7px" }}
                    >
                      <ImageIcon size={16} />
                      <span>Photo</span>
                    </button>
                  </div>
                  {quotaRemaining !== null && quotaInfo?.story?.daily_limit < 999 && (
                    <div style={{ fontSize: "11.5px", color: "#71717a", marginTop: "4px" }}>
                      {quotaRemaining} stories left today · Drag & drop supported
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {pickerMediaType && (
        <MediaPickerSheet
          isOpen={Boolean(pickerMediaType)}
          onClose={() => setPickerMediaType(null)}
          onSelectFile={handleFileSelect}
          mediaType={pickerMediaType}
          title={pickerMediaType === "video" ? "Choose Story Video" : "Choose Story Photo"}
          subtitle={pickerMediaType === "video" ? "Videos auto-trim cleanly up to 90s for Stories" : "Select a photo for your 24h Story"}
        />
      )}
    </div>,
    document.body
  );
}
