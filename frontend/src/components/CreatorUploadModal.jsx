import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Film,
  Lock,
  Globe,
  Sparkles,
  AlertCircle,
  Loader2,
  Video,
  ChevronDown,
  Check,
  Volume2,
  VolumeOff,
  Play,
  Clock,
  ShieldCheck,
  Image as ImageIcon,
  Bookmark,
  RefreshCw,
  ChevronRight,
  MessageSquareText
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { StarMark } from "./StarEmblems";
import { showToast, openFeedbackSheet, promptEmailVerification } from "../utils/toast";
import { trackEvent } from "../utils/behaviorTracker";
import useModalHistory from "../hooks/useModalHistory";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import MediaPickerSheet from "./MediaPickerSheet";
import StoryComposerModal from "./StoryComposerModal";
import MediaStudioEditor from "./MediaStudioEditor";
import StudioDraftsSheet from "./StudioDraftsSheet";
import { captureVideoThumbnail, extractVideoCoverFrames } from "../utils/videoThumbnail";
import { startPostUpload } from "../utils/uploadManager";
import { pickVideoFileDirectly, pickStoryMediaDirectly } from "../utils/directMediaPicker";
import {
  createDefaultStudioState,
  hasActiveStudioEdits,
  hasStaticOverlayLayers,
  serializeStudioEditsForServer,
  renderOverlaysToPngBlob,
  getOverlayDimensionsForMedia
} from "../utils/mediaStudioCanvas";
import {
  saveStudioDraft,
  listStudioDrafts,
  getStudioDraft,
  deleteStudioDraft
} from "../utils/studioDrafts";

function formatDurationShort(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export default function CreatorUploadModal({
  isOpen,
  onClose,
  onSuccess,
  defaultCategory = "community",
  user,
  targetUserId = null,
  onUpdateUser = null,
  zIndex = null,
  initialFile = null
}) {
  const [storyMode, setStoryMode] = useState(defaultCategory === "story");
  const handleSafeClose = useModalHistory(Boolean(isOpen && !storyMode), onClose, "creatorUpload");
  const isAdminTargetMode = Boolean(targetUserId);
  const isCreatorAccount = Boolean(
    isAdminTargetMode || user?.role === "admin" || user?.is_managed || user?.is_creator || user?.role === "creator"
  );
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );

  const [videoFile, setVideoFile] = useState(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState(null);
  const [videoDims, setVideoDims] = useState({ width: 0, height: 0 });
  const [videoDuration, setVideoDuration] = useState(0);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [previewPaused, setPreviewPaused] = useState(false);

  const [coverFrames, setCoverFrames] = useState([]); // [{ timeSec, previewUrl, blob }]
  const [selectedCoverIdx, setSelectedCoverIdx] = useState(0);
  const [thumbBlob, setThumbBlob] = useState(null);

  const [caption, setCaption] = useState("");
  const [isVip, setIsVip] = useState(defaultCategory === "premium");
  const [showAudienceMenu, setShowAudienceMenu] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);

  // Quota & cooldown awareness
  const [quotaInfo, setQuotaInfo] = useState(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  // VIP Subscription Price
  const [newPriceInput, setNewPriceInput] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);
  const [currentSubPrice, setCurrentSubPrice] = useState(Number(user?.subscription_price || 0));

  // Media Studio & Drafts Vault
  const [studioState, setStudioState] = useState(() => createDefaultStudioState());
  const [draftsList, setDraftsList] = useState([]);
  const [showDrafts, setShowDrafts] = useState(false);
  const [showDetailsSheet, setShowDetailsSheet] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [loadingInitialFile, setLoadingInitialFile] = useState(false);
  const [storyInitialFile, setStoryInitialFile] = useState(null);
  const consumedInitialFileRef = useRef(null);

  const fileInputRef = useRef(null);
  const previewVideoRef = useRef(null);
  const textareaRef = useRef(null);
  const audienceMenuRef = useRef(null);
  const thumbCapturePromiseRef = useRef(null);
  const coverFramesRef = useRef([]);
  const previewUrlRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    setCurrentSubPrice(Number(user?.subscription_price || 0));
  }, [user?.subscription_price]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec > 0]);

  useEffect(() => {
    if (isOpen) {
      setStoryMode(defaultCategory === "story");
      setIsVip(defaultCategory === "premium");
      setShowAudienceMenu(false);
      setErrorMessage("");
      setIsPreparing(false);
      setShowDrafts(false);
      listStudioDrafts("post").then((rows) => setDraftsList(rows)).catch(() => {});
      trackEvent("creator_upload_open", {
        event_category: "creator",
        target_type: "video_upload",
        target_id: defaultCategory || "community",
        dedupMs: 2500
      });

      const token = localStorage.getItem("token");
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
              setCooldownSec(Number(data.post?.cooldown_remaining_sec || 0));
              if (Number(data.subscription_price || 0) > 0) {
                setCurrentSubPrice(Number(data.subscription_price));
              }
            }
          })
          .catch(() => {});
      }
    } else {
      setStoryMode(false);
      handleReset();
    }
  }, [isOpen, defaultCategory, targetUserId]);

  const clearCoverFrames = () => {
    coverFramesRef.current.forEach((f) => {
      if (f?.previewUrl) {
        try { URL.revokeObjectURL(f.previewUrl); } catch (_) {}
      }
    });
    coverFramesRef.current = [];
    setCoverFrames([]);
    setSelectedCoverIdx(0);
  };

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
      }
      clearCoverFrames();
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (audienceMenuRef.current && !audienceMenuRef.current.contains(e.target)) {
        setShowAudienceMenu(false);
      }
    };
    if (showAudienceMenu) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showAudienceMenu]);

  const handleReset = () => {
    if (previewUrlRef.current) {
      try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
      previewUrlRef.current = null;
    }
    clearCoverFrames();
    setVideoFile(null);
    setVideoPreviewUrl(null);
    setVideoDims({ width: 0, height: 0 });
    setThumbBlob(null);
    thumbCapturePromiseRef.current = null;
    setVideoDuration(0);
    setPreviewMuted(true);
    setPreviewPaused(false);
    setCaption("");
    setStudioState(createDefaultStudioState());
    setActiveDraftId(null);
    setShowDrafts(false);
    setShowDetailsSheet(false);
    setLoadingInitialFile(false);
    setStoryInitialFile(null);
    consumedInitialFileRef.current = null;
    setIsPreparing(false);
    setErrorMessage("");
    setShowAudienceMenu(false);
  };

  const handleFileSelect = (file) => {
    if (!file) return;

    const allowedExtensions = [".mp4", ".mov", ".webm", ".m4v", ".mkv"];
    const ext = file.name && file.name.includes(".")
      ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase()
      : "";
    if (!file.type.startsWith("video/") && !allowedExtensions.includes(ext)) {
      setLoadingInitialFile(false);
      setErrorMessage("Please select a valid video file (MP4, MOV, WebM, M4V, MKV).");
      return;
    }
    if (ext && !allowedExtensions.includes(ext)) {
      setLoadingInitialFile(false);
      setErrorMessage("Unsupported format. Use MP4, MOV, WebM, M4V, or MKV.");
      return;
    }
    if (file.size < 1024) {
      setLoadingInitialFile(false);
      setErrorMessage("This video file appears empty or corrupted.");
      return;
    }
    if (file.size > 500 * 1024 * 1024) {
      setLoadingInitialFile(false);
      setErrorMessage("File exceeds the 500MB limit. Please choose a smaller clip.");
      return;
    }

    setErrorMessage("");

    const tempVideo = document.createElement("video");
    tempVideo.preload = "metadata";
    tempVideo.playsInline = true;
    tempVideo.muted = true;
    const testUrl = URL.createObjectURL(file);
    tempVideo.src = testUrl;

    const timer = setTimeout(() => {
      try { URL.revokeObjectURL(testUrl); } catch (_) {}
      setLoadingInitialFile(false);
      setErrorMessage("Video metadata took too long to load. Please try another video.");
    }, 6000);

    tempVideo.onloadedmetadata = () => {
      clearTimeout(timer);
      const duration = tempVideo.duration;
      const vw = tempVideo.videoWidth || 0;
      const vh = tempVideo.videoHeight || 0;
      try { URL.revokeObjectURL(testUrl); } catch (_) {}

      if (!duration || Number.isNaN(duration) || duration < 2) {
        setLoadingInitialFile(false);
        setErrorMessage("Video is too short or corrupted (minimum 2 seconds).");
        setVideoFile(null);
        return;
      }
      if (duration > 3600) {
        setLoadingInitialFile(false);
        setErrorMessage("Video exceeds maximum allowed duration of 60 minutes.");
        setVideoFile(null);
        return;
      }

      setVideoDuration(duration);
      setVideoDims({ width: vw, height: vh });
      setStudioState(createDefaultStudioState({ duration }));
      setActiveDraftId(null);
      setShowDrafts(false);
      setLoadingInitialFile(false);

      if (user?.is_managed && duration > 90) {
        setIsVip(true);
        showToast("Videos over 90s for managed creators default to VIP Exclusive", "info");
      }

      clearCoverFrames();
      setErrorMessage("");
      setVideoFile(file);
      setThumbBlob(null);
      setPreviewMuted(true);
      setPreviewPaused(false);

      trackEvent("creator_upload_file_selected", {
        event_category: "creator",
        target_type: "video_upload",
        value_num: Math.max(1, Math.round(file.size / 1048576)),
        duration_ms: Math.round(duration * 1000)
      });

      // Immediately capture default cover thumbnail + extract 6-frame cover scrubber strip
      thumbCapturePromiseRef.current = captureVideoThumbnail(file, { maxDimension: 720 })
        .then((blob) => {
          if (blob) setThumbBlob((prev) => prev || blob);
          return blob || null;
        })
        .catch(() => null);

      extractVideoCoverFrames(file, { count: 6, maxDimension: 360 })
        .then((frames) => {
          if (!frames || frames.length === 0) return;
          coverFramesRef.current = frames;
          setCoverFrames(frames);
          setSelectedCoverIdx(0);
          if (frames[0]?.blob) {
            setThumbBlob(frames[0].blob);
          }
        })
        .catch(() => {});

      if (previewUrlRef.current) {
        try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
      }
      const nextPreviewUrl = URL.createObjectURL(file);
      previewUrlRef.current = nextPreviewUrl;
      setVideoPreviewUrl(nextPreviewUrl);
    };

    tempVideo.onerror = () => {
      clearTimeout(timer);
      try { URL.revokeObjectURL(testUrl); } catch (_) {}
      setLoadingInitialFile(false);
      setErrorMessage("Could not read video metadata. The file may be corrupted or unplayable.");
      setVideoFile(null);
    };
  };

  const handleSelectCoverFrame = async (idx) => {
    const frame = coverFrames[idx];
    if (!frame) return;
    setSelectedCoverIdx(idx);
    if (frame.blob) {
      setThumbBlob(frame.blob);
    }
    // Capture a crisp 720px high-res cover at the selected timestamp in the background
    if (videoFile && Number.isFinite(frame.timeSec)) {
      thumbCapturePromiseRef.current = captureVideoThumbnail(videoFile, {
        timeSec: frame.timeSec,
        maxDimension: 720
      })
        .then((hiRes) => {
          if (hiRes) setThumbBlob(hiRes);
          return hiRes || frame.blob || null;
        })
        .catch(() => frame.blob || null);
    }
  };

  // Immediately ingest initialFile passed from 1-tap direct native video picker
  useEffect(() => {
    if (isOpen && !storyMode && initialFile && consumedInitialFileRef.current !== initialFile) {
      consumedInitialFileRef.current = initialFile;
      setLoadingInitialFile(true);
      handleFileSelect(initialFile);
    }
  }, [isOpen, storyMode, initialFile]);

  const handleTriggerFilePicker = () => {
    if (isPreparing) return;
    pickVideoFileDirectly(handleFileSelect);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleSavePrice = async () => {
    const val = Math.max(100, Number(newPriceInput) || 0);
    if (val <= 0) return;
    setSavingPrice(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...(targetUserId ? { target_user_id: targetUserId } : {}),
          subscription_price: val
        })
      });
      if (res.ok) {
        const updatedData = await res.json().catch(() => ({}));
        setCurrentSubPrice(val);
        if (updatedData?.user && onUpdateUser) {
          onUpdateUser(updatedData.user);
        }
        showToast(`Monthly VIP pass set to ${val.toLocaleString()} Stars.`, "success");
        if (!targetUserId) {
          window.dispatchEvent(new CustomEvent("refreshUser"));
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.error || "Failed to set subscription price", "error");
      }
    } catch {
      showToast("Network error setting price", "error");
    } finally {
      setSavingPrice(false);
    }
  };

  const handleCaptionChange = (e) => {
    const val = e.target.value.slice(0, 500);
    setCaption(val);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.max(68, textareaRef.current.scrollHeight)}px`;
    }
  };

  const handleSaveDraft = async (capturedThumbBlob = null) => {
    if (!videoFile || savingDraft) return;
    setSavingDraft(true);
    try {
      const savedId = await saveStudioDraft({
        id: activeDraftId,
        kind: "post",
        file: videoFile,
        mediaType: "video",
        studioState,
        caption,
        extraMeta: { isVip },
        thumbBlob: capturedThumbBlob || thumbBlob || null
      });
      setActiveDraftId(savedId);
      const updated = await listStudioDrafts("post");
      setDraftsList(updated);
      showToast("Post saved to Drafts!", "success");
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
        showToast("Draft video is no longer available.", "error");
        return;
      }
      clearCoverFrames();
      if (previewUrlRef.current) {
        try { URL.revokeObjectURL(previewUrlRef.current); } catch (_) {}
      }
      const nextUrl = URL.createObjectURL(draft.file);
      previewUrlRef.current = nextUrl;
      setVideoFile(draft.file);
      setVideoPreviewUrl(nextUrl);
      setStudioState(draft.studioState || createDefaultStudioState());
      setVideoDuration(Number(draft.studioState?.sourceDuration || 0));
      setCaption(draft.caption || "");
      if (typeof draft.extraMeta?.isVip === "boolean") setIsVip(draft.extraMeta.isVip);
      setThumbBlob(draft.thumbBlob || null);
      setActiveDraftId(draft.id);
      setShowDrafts(false);
      showToast("Draft restored!", "success");
    } catch {
      showToast("Failed to load draft.", "error");
    }
  };

  const handleDeleteDraft = async (draftId) => {
    await deleteStudioDraft(draftId);
    if (activeDraftId === draftId) setActiveDraftId(null);
    const updated = await listStudioDrafts("post");
    setDraftsList(updated);
    showToast("Draft deleted.", "info");
  };

  const handleUploadSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!videoFile || isPreparing) return;

    if (!isAdminTargetMode && user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "upload", email: user.email || "" });
      return;
    }

    if (cooldownSec > 0) {
      setErrorMessage(`Please wait ${cooldownSec}s before publishing another video.`);
      return;
    }

    if (isVip && currentSubPrice <= 0) {
      setErrorMessage("Set your monthly VIP pass price before posting VIP Exclusive drops.");
      return;
    }

    setErrorMessage("");
    setIsPreparing(true);

    try {
      const activeEdits = hasActiveStudioEdits(studioState, { mediaType: "video" });
      let serializedEdits = null;
      let overlayBlob = null;
      let finalDuration = videoDuration;

      if (activeEdits) {
        serializedEdits = serializeStudioEditsForServer(studioState);
        const tStart = Math.max(0, Number(studioState?.trimStart || 0));
        const tEnd = Number(studioState?.trimEnd || videoDuration || 0) > tStart
          ? Number(studioState.trimEnd)
          : videoDuration;
        const spd = Math.max(0.5, Math.min(2, Number(studioState?.speed || 1)));
        if (tEnd > tStart) {
          finalDuration = Math.max(2, Math.round(((tEnd - tStart) / spd) * 10) / 10);
        }
        if (hasStaticOverlayLayers(studioState)) {
          const ovDims = getOverlayDimensionsForMedia({
            naturalWidth: videoDims.width || 1080,
            naturalHeight: videoDims.height || 1920,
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

      await startPostUpload({
        file: videoFile,
        thumbBlob,
        thumbCapturePromise: thumbCapturePromiseRef.current,
        caption: caption.trim(),
        isVip,
        duration: finalDuration,
        user,
        targetUserId,
        studioEdits: serializedEdits,
        overlayBlob,
        onSuccess
      });

      if (activeDraftId) {
        deleteStudioDraft(activeDraftId).catch(() => {});
      }

      // Instagram/TikTok fluid handoff: close composer smoothly while GlobalUploadBanner streams live
      setIsPreparing(false);
      handleSafeClose();
      handleReset();
    } catch (err) {
      setIsPreparing(false);
      if (err?.requiresEmailVerification) return;
      setErrorMessage(err?.message || "Could not start upload. Please try again.");
    }
  };

  if (!isOpen) return null;

  if (storyMode) {
    return (
      <StoryComposerModal
        isOpen={true}
        onClose={() => {
          setStoryMode(false);
          setStoryInitialFile(null);
          onClose?.();
        }}
        user={user}
        targetUserId={targetUserId}
        initialFile={storyInitialFile}
      />
    );
  }

  const emailUnverified = Boolean(!isAdminTargetMode && user && !user.email_verified && user.role !== "admin");
  const quotaRemaining = quotaInfo?.post ? Number(quotaInfo.post.remaining) : null;
  const quotaLimit = quotaInfo?.post ? Number(quotaInfo.post.daily_limit) : null;
  const quotaExhausted = quotaRemaining !== null && quotaRemaining <= 0;
  const canPost = Boolean(
    videoFile &&
    !isPreparing &&
    !emailUnverified &&
    cooldownSec <= 0 &&
    !quotaExhausted &&
    !(isVip && currentSubPrice <= 0)
  );

  if (videoFile && videoPreviewUrl) {
    return createPortal(
      <div
        style={{
          position: "fixed",
          inset: 0,
          width: "100vw",
          height: "100dvh",
          zIndex: zIndex || 1000120,
          backgroundColor: "#000000",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          color: "#e4e4e7"
        }}
      >
        <input
          type="file"
          ref={fileInputRef}
          accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,.mp4,.mov,.webm,.m4v,.mkv"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) handleFileSelect(f);
          }}
        />

        <MediaStudioEditor
          file={videoFile}
          previewUrl={videoPreviewUrl}
          mediaType="video"
          mode="post"
          studioState={studioState}
          onChange={setStudioState}
          caption={caption}
          onCaptionChange={setCaption}
          onCoverCaptured={(blob) => {
            if (blob) {
              setThumbBlob(blob);
              setSelectedCoverIdx(-1);
            }
          }}
          onSaveDraft={handleSaveDraft}
          savingDraft={savingDraft}
          draftsList={draftsList}
          onSelectDraft={handleLoadDraft}
          onDeleteDraft={handleDeleteDraft}
          onClose={() => !isPreparing && handleSafeClose()}
          onReplaceMedia={() => !isPreparing && handleTriggerFilePicker()}
          onDurationReady={(dur, dims) => {
            if (dur > 0) setVideoDuration(dur);
            if (dims?.width && dims?.height) setVideoDims(dims);
          }}
          externalSheetOpen={showDetailsSheet}
          creatorUsername={user?.username || ""}
          category={isVip ? "premium" : "community"}
          maxDuration={3600}
          showToast={showToast}
          topCenterSlot={
            <button
              type="button"
              className="nhm-tactile"
              onClick={() => setShowDetailsSheet(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 13px",
                borderRadius: "999px",
                background: isVip ? "rgba(225,29,72,0.22)" : "rgba(15,16,20,0.42)",
                backdropFilter: "blur(16px)",
                WebkitBackdropFilter: "blur(16px)",
                border: `1px solid ${isVip ? "rgba(244,63,94,0.45)" : "rgba(255,255,255,0.09)"}`,
                color: isVip ? "#fecdd3" : "var(--atelier-ivory, #f3f4f6)",
                fontSize: "12px",
                fontWeight: 500,
                cursor: "pointer",
                boxShadow: "0 4px 16px rgba(0,0,0,0.2)"
              }}
            >
              {isVip ? <Lock size={12} strokeWidth={1.8} color="#fda4af" /> : <Globe size={12} strokeWidth={1.8} color="#d4d4d8" />}
              <span>
                {isAdminTargetMode && user?.username
                  ? `@${user.username} · ${isVip ? "VIP" : "Feed"}`
                  : isVip
                    ? "VIP Subscribers"
                    : "Everyone"}
              </span>
            </button>
          }
          bottomBarSlot={
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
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
                  {caption.trim() ? caption.trim() : "Write caption, cover & audience…"}
                </span>
              </button>

              <button
                type="button"
                className="nhm-tactile"
                disabled={isPreparing}
                onClick={() => setShowDetailsSheet(true)}
                style={{
                  padding: "11px 20px",
                  borderRadius: "999px",
                  border: "none",
                  background: "#e4e4e7",
                  color: "#09090b",
                  fontSize: "13.5px",
                  fontWeight: 600,
                  cursor: isPreparing ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  flexShrink: 0,
                  boxShadow: "0 6px 20px rgba(0,0,0,0.28)"
                }}
              >
                <span>Next</span>
                <ChevronRight size={16} strokeWidth={2.5} />
              </button>
            </div>
          }
        />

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
              {errorMessage || (emailUnverified ? "Verify your email to publish videos." : cooldownSec > 0 ? `Ready to post in ${cooldownSec}s.` : "Daily post limit reached.")}
            </span>
            {errorMessage && (
              <button type="button" onClick={() => setErrorMessage("")} style={{ background: "none", border: "none", color: "#fda4af", cursor: "pointer", padding: "2px" }}>
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {/* Post Details & Share Sub-Modal */}
        {showDetailsSheet && (
          <div
            onClick={() => setShowDetailsSheet(false)}
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 55,
              background: "rgba(0,0,0,0.46)",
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
                maxHeight: "82dvh",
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
                <span style={{ fontSize: "15px", fontWeight: 700, color: "#fafafa" }}>Post Details</span>
                <button
                  type="button"
                  onClick={() => setShowDetailsSheet(false)}
                  style={{ padding: "6px 14px", borderRadius: "999px", border: "1px solid #3f3f46", background: "#18181b", color: "#e4e4e7", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                >
                  Back to Edit
                </button>
              </div>

              <div className="custom-scrollbar" style={{ flex: 1, overflowY: "auto", padding: "14px 16px calc(22px + env(safe-area-inset-bottom)) 16px", display: "flex", flexDirection: "column", gap: "14px" }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 600, color: "#a1a1aa" }}>Caption</label>
                    {caption.length > 0 && (
                      <span style={{ fontSize: "11px", color: caption.length > 450 ? "#fb7185" : "#71717a", fontVariantNumeric: "tabular-nums" }}>
                        {500 - caption.length}
                      </span>
                    )}
                  </div>
                  <textarea
                    ref={textareaRef}
                    value={caption}
                    onChange={handleCaptionChange}
                    placeholder="Write a caption..."
                    disabled={isPreparing}
                    rows={3}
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

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setIsVip(false)}
                    style={{
                      padding: "11px 12px",
                      borderRadius: "14px",
                      border: !isVip ? "1.5px solid #e4e4e7" : "1px solid #27272a",
                      background: !isVip ? "rgba(255,255,255,0.08)" : "#18181b",
                      color: "#fafafa",
                      textAlign: "left",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "9px"
                    }}
                  >
                    <Globe size={17} color="#e4e4e7" />
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 700 }}>Everyone</div>
                      <div style={{ fontSize: "11px", color: "#a1a1aa" }}>Free public feed</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const isVerifiedCreator = Boolean(
                        user?.role === "admin" ||
                        quotaInfo?.can_publish_vip ||
                        (user?.is_creator && (user?.is_managed || (user?.kyc_status === "verified" && user?.is_verified)))
                      );
                      if (!isVerifiedCreator) {
                        showToast("Verify your email and Identity KYC to publish monetized VIP posts.", "info");
                        return;
                      }
                      setIsVip(true);
                    }}
                    style={{
                      padding: "11px 12px",
                      borderRadius: "14px",
                      border: isVip ? "1.5px solid #f43f5e" : "1px solid #27272a",
                      background: isVip ? "rgba(244,63,94,0.14)" : "#18181b",
                      color: "#fafafa",
                      textAlign: "left",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "9px"
                    }}
                  >
                    <Lock size={17} color="#f43f5e" />
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 700, display: "flex", alignItems: "center", gap: "5px" }}>
                        <span>VIP Only</span>
                        <span style={monetizedBadgeStyle}>VIP</span>
                      </div>
                      <div style={{ fontSize: "11px", color: "#a1a1aa" }}>Subscribers only</div>
                    </div>
                  </button>
                </div>

                {isVip && (
                  <div style={vipInlineCardStyle}>
                    {currentSubPrice > 0 ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <Sparkles size={14} color="#fda4af" style={{ flexShrink: 0 }} />
                        <span style={{ fontSize: "12.5px", color: "#e4e4e7", lineHeight: 1.4 }}>
                          Locked for VIP subscribers ({currentSubPrice.toLocaleString()} Stars/mo).
                        </span>
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <AlertCircle size={15} color="#fb7185" />
                          <span style={{ fontSize: "13px", fontWeight: 700, color: "#fb7185" }}>Subscription Price Required</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div style={currencyInputWrapperStyle}>
                            <StarMark size={14} />
                            <input type="number" min="100" max="100000" step="100" placeholder="1500" value={newPriceInput} onChange={(e) => setNewPriceInput(e.target.value)} style={priceInputStyle} />
                            <span style={{ color: "#71717a", fontSize: "12px" }}>/mo</span>
                          </div>
                          <button type="button" onClick={handleSavePrice} disabled={savingPrice || !newPriceInput || Number(newPriceInput) <= 0} style={savePriceBtnStyle}>
                            {savingPrice ? "Saving..." : "Set Price"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {coverFrames.length > 0 && (
                  <div style={{ background: "#18181b", border: "1px solid #27272a", borderRadius: "14px", padding: "10px 12px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: 600, color: "#a1a1aa" }}>
                        <ImageIcon size={13} /> Cover Frame
                      </span>
                      <span style={{ fontSize: "11px", color: "#71717a", fontVariantNumeric: "tabular-nums" }}>
                        {selectedCoverIdx >= 0 ? formatDurationShort(coverFrames[selectedCoverIdx]?.timeSec || 0) : "Custom studio frame"}
                      </span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: `repeat(${coverFrames.length}, minmax(0, 1fr))`, gap: "6px" }}>
                      {coverFrames.map((frame, idx) => {
                        const isSelected = idx === selectedCoverIdx;
                        return (
                          <button
                            key={`${frame.timeSec}-${idx}`}
                            type="button"
                            onClick={() => {
                              handleSelectCoverFrame(idx);
                              setStudioState((prev) => ({ ...prev, coverTime: Number(frame.timeSec || 0) }));
                            }}
                            style={{
                              position: "relative",
                              aspectRatio: "3 / 4",
                              padding: 0,
                              borderRadius: "8px",
                              overflow: "hidden",
                              border: isSelected ? "2px solid #e4e4e7" : "1px solid rgba(255,255,255,0.08)",
                              opacity: isSelected ? 1 : 0.68,
                              cursor: "pointer",
                              backgroundColor: "#09090b"
                            }}
                          >
                            <img src={frame.previewUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                            {isSelected && (
                              <span style={{ position: "absolute", top: "4px", right: "4px", width: "16px", height: "16px", borderRadius: "50%", backgroundColor: "#e4e4e7", color: "#09090b", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                <Check size={10} strokeWidth={3} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "11.5px", color: "#71717a" }}>
                  <span>{formatDurationShort(videoDuration)} · {(videoFile.size / (1024 * 1024)).toFixed(1)} MB</span>
                  <button
                    type="button"
                    onClick={() => { setShowDetailsSheet(false); handleReset(); }}
                    style={{ background: "none", border: "none", color: "#fda4af", fontSize: "11.5px", fontWeight: 600, cursor: "pointer" }}
                  >
                    Discard Video
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!canPost}
                  onClick={handleUploadSubmit}
                  style={{
                    width: "100%",
                    padding: "13px 18px",
                    borderRadius: "999px",
                    border: "none",
                    background: canPost ? (isVip ? "linear-gradient(90deg, #e11d48, #f43f5e)" : "#e4e4e7") : "#27272a",
                    color: canPost ? (isVip ? "#ffffff" : "#09090b") : "#71717a",
                    fontSize: "14px",
                    fontWeight: 700,
                    cursor: canPost ? "pointer" : "not-allowed",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "7px"
                  }}
                >
                  {isPreparing ? <><Loader2 size={15} className="spin-animation" /> Publishing…</> : (isVip ? "Share VIP Post" : "Share Post")}
                </button>
              </div>
            </div>
          </div>
        )}

        <MediaPickerSheet
          isOpen={showMediaPicker}
          onClose={() => setShowMediaPicker(false)}
          mediaType="video"
          title="Replace video"
          subtitle="Select a new video from your device"
          onSelectFile={(file) => handleFileSelect(file)}
        />
      </div>,
      document.body
    );
  }

  if (loadingInitialFile && !errorMessage) {
    return createPortal(
      <div
        style={{
          position: "fixed",
          inset: 0,
          width: "100vw",
          height: "100dvh",
          zIndex: zIndex || 1000120,
          backgroundColor: "#000000",
          display: "flex",
          alignItems: "center",
          justifyContent: "center"
        }}
      >
        <Loader2 size={28} color="#e4e4e7" className="spin-animation" />
      </div>,
      document.body
    );
  }

  return createPortal(
    <div style={{ ...backdropContainerStyle, ...(zIndex ? { zIndex } : {}) }}>
      <div
        style={{
          ...modalWindowStyle,
          maxWidth: "100%",
          width: "100%",
          height: "100dvh",
          minHeight: "100dvh"
        }}
      >
        {isAdminTargetMode && user?.username && (
          <div style={{
            padding: "8px 16px",
            backgroundColor: "#14161b",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
            fontSize: "12px",
            fontWeight: "600",
            color: "#d4d4d8",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px"
          }}>
            <ShieldCheck size={14} color="#a1a1aa" />
            <span>Admin publish · Posting as @{user.username}</span>
          </div>
        )}
        {/* Top Header Bar */}
        <div style={headerBarStyle}>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={isPreparing}
            style={closeIconButtonStyle}
            aria-label="Close"
          >
            <X size={21} color="#e4e4e7" />
          </button>

          <div style={headerCenterTitleStyle}>
            {isCreatorAccount ? (
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  backgroundColor: "#18181b",
                  borderRadius: "9999px",
                  padding: "3px",
                  gap: "2px"
                }}
              >
                <button
                  type="button"
                  className="nhm-tactile"
                  style={{
                    border: "none",
                    borderRadius: "9999px",
                    padding: "6px 13px",
                    fontSize: "12.5px",
                    fontWeight: "700",
                    backgroundColor: "#27272a",
                    color: "#f4f4f5",
                    cursor: "default"
                  }}
                >
                  Feed Post
                </button>
                <button
                  type="button"
                  className="nhm-tactile"
                  disabled={isPreparing}
                  onClick={() => {
                    pickStoryMediaDirectly((file) => {
                      setStoryInitialFile(file);
                      handleSafeClose.transition("storyComposer");
                      setStoryMode(true);
                    });
                  }}
                  style={{
                    border: "none",
                    borderRadius: "9999px",
                    padding: "6px 13px",
                    fontSize: "12.5px",
                    fontWeight: "600",
                    backgroundColor: "transparent",
                    color: "#a1a1aa",
                    cursor: "pointer"
                  }}
                >
                  24h Story
                </button>
              </div>
            ) : (
              <span style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5" }}>New Post</span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              onClick={() => setShowDrafts((v) => !v)}
              style={{
                backgroundColor: showDrafts ? "#27272a" : "#18181b",
                color: "#e4e4e7",
                border: "1px solid #27272a",
                borderRadius: "9999px",
                padding: "7px 12px",
                fontSize: "12px",
                fontWeight: "600",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px"
              }}
            >
              <Bookmark size={13} color={draftsList.length > 0 ? "#f43f5e" : "#a1a1aa"} />
              <span>Drafts{draftsList.length > 0 ? ` (${draftsList.length})` : ""}</span>
            </button>

            <button
              type="button"
              onClick={handleUploadSubmit}
              disabled={!canPost}
              style={{
                ...postPillButtonStyle,
                backgroundColor: canPost ? "#e4e4e7" : "#27272a",
                color: canPost ? "#09090b" : "#71717a",
                cursor: canPost ? "pointer" : "not-allowed"
              }}
            >
              {isPreparing ? (
                <>
                  <Loader2 size={14} className="spin-animation" color="#09090b" />
                  <span>Posting</span>
                </>
              ) : (
                <span>Post</span>
              )}
            </button>
          </div>
        </div>

        {/* Email verification pre-flight prompt */}
        {emailUnverified && (
          <div style={softNoticeBannerStyle}>
            <ShieldCheck size={16} color="#e4e4e7" style={{ flexShrink: 0 }} />
            <span style={{ flex: 1, fontSize: "12.5px", color: "#d4d4d8", lineHeight: "1.35" }}>
              Verify your email once to publish videos and keep the community spam-free.
            </span>
            <button
              type="button"
              onClick={() => promptEmailVerification({ reason: "upload", email: user?.email || "" })}
              style={{
                backgroundColor: "#e4e4e7",
                color: "#09090b",
                border: "none",
                borderRadius: "9999px",
                padding: "6px 12px",
                fontSize: "12px",
                fontWeight: "700",
                cursor: "pointer",
                flexShrink: 0
              }}
            >
              Verify
            </button>
          </div>
        )}

        {/* Cooldown / Daily Quota subtle indicator */}
        {!emailUnverified && (cooldownSec > 0 || quotaExhausted) && (
          <div style={softNoticeBannerStyle}>
            <Clock size={15} color="#fbbf24" style={{ flexShrink: 0 }} />
            <span style={{ flex: 1, fontSize: "12.5px", color: "#e4e4e7" }}>
              {cooldownSec > 0
                ? `Short pacing pause — ready to post again in ${cooldownSec}s.`
                : `Daily limit reached (${quotaInfo?.post?.daily_used}/${quotaLimit} posts in 24h).`}
            </span>
          </div>
        )}

        {/* Error Banner */}
        {errorMessage && (
          <div style={errorBannerStyle}>
            <AlertCircle size={16} color="#fb7185" style={{ flexShrink: 0 }} />
            <span style={{ flex: 1 }}>{errorMessage}</span>
            <button
              type="button"
              onClick={() => openFeedbackSheet({ category: "upload", summary: errorMessage })}
              style={{
                backgroundColor: "rgba(255, 255, 255, 0.08)",
                color: "#f4f4f5",
                border: "none",
                borderRadius: "9999px",
                padding: "4px 10px",
                fontSize: "11.5px",
                fontWeight: "600",
                cursor: "pointer",
                flexShrink: 0
              }}
            >
              Report
            </button>
            <button
              type="button"
              onClick={() => setErrorMessage("")}
              style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", padding: "2px" }}
              aria-label="Dismiss error"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Composer Body (Stage 0 Empty Picker) */}
        <div style={{ ...composerScrollAreaStyle, maxWidth: "580px", width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
          <div style={composerLayoutRowStyle}>
            <div style={avatarColumnStyle}>
              <div style={avatarCircleStyle}>
                <img
                  src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
                />
              </div>
            </div>

            <div style={composerMainColumnStyle}>
              {/* Audience Selector + Quota Pill */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "10px", flexWrap: "wrap" }}>
                <div style={{ position: "relative" }} ref={audienceMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPreparing) setShowAudienceMenu(!showAudienceMenu);
                    }}
                    style={{
                      ...audiencePillStyle,
                      borderColor: isVip ? "rgba(244, 63, 94, 0.45)" : "#27272a",
                      backgroundColor: isVip ? "rgba(244, 63, 94, 0.1)" : "#18181b",
                      color: isVip ? "#fda4af" : "#e4e4e7"
                    }}
                  >
                    {isVip ? (
                      <>
                        <Lock size={12} color="#f43f5e" />
                        <span>VIP Subscribers</span>
                      </>
                    ) : (
                      <>
                        <Globe size={12} color="#d4d4d8" />
                        <span>Everyone</span>
                      </>
                    )}
                    <ChevronDown size={12} color={isVip ? "#fda4af" : "#a1a1aa"} />
                  </button>

                  {showAudienceMenu && (
                    <div style={audienceDropdownStyle}>
                      <div style={dropdownTitleStyle}>Choose audience</div>

                      <div
                        style={{
                          ...dropdownOptionStyle,
                          backgroundColor: !isVip ? "rgba(255, 255, 255, 0.06)" : "transparent"
                        }}
                        onClick={() => {
                          setIsVip(false);
                          setShowAudienceMenu(false);
                        }}
                      >
                        <div style={dropdownOptionIconStyle}>
                          <Globe size={17} color="#e4e4e7" />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "13.5px", fontWeight: "700", color: "#f4f4f5" }}>Everyone</div>
                          <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "2px" }}>
                            Community feed · Free for all viewers
                          </div>
                        </div>
                        {!isVip && <Check size={16} color="#e4e4e7" />}
                      </div>

                      <div
                        style={{
                          ...dropdownOptionStyle,
                          backgroundColor: isVip ? "rgba(244, 63, 94, 0.1)" : "transparent"
                        }}
                        onClick={() => {
                          const isVerifiedCreator = Boolean(
                            user?.role === "admin" ||
                            quotaInfo?.can_publish_vip ||
                            (user?.is_creator && (user?.is_managed || (user?.kyc_status === "verified" && user?.is_verified)))
                          );
                          if (!isVerifiedCreator) {
                            setShowAudienceMenu(false);
                            showToast("Verify your email and Identity KYC to publish monetized VIP posts.", "info");
                            return;
                          }
                          setIsVip(true);
                          setShowAudienceMenu(false);
                        }}
                      >
                        <div style={{ ...dropdownOptionIconStyle, backgroundColor: "rgba(244, 63, 94, 0.16)" }}>
                          <Lock size={17} color="#f43f5e" />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <span style={{ fontSize: "13.5px", fontWeight: "700", color: "#f4f4f5" }}>
                              VIP Subscribers
                            </span>
                            <span style={monetizedBadgeStyle}>VIP</span>
                          </div>
                          <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "2px" }}>
                            {user?.is_creator ? "Locked for paying members & subscribers" : "Requires Creator Identity KYC"}
                          </div>
                        </div>
                        {isVip && <Check size={16} color="#f43f5e" />}
                      </div>
                    </div>
                  )}
                </div>

                {quotaRemaining !== null && quotaLimit !== null && quotaLimit < 999 && (
                  <span style={{ fontSize: "11.5px", color: "#71717a", fontWeight: "600", fontVariantNumeric: "tabular-nums" }}>
                    {quotaRemaining}/{quotaLimit} left today
                  </span>
                )}
              </div>

              {/* Borderless Caption Textarea */}
              <textarea
                ref={textareaRef}
                value={caption}
                onChange={handleCaptionChange}
                placeholder="Write a caption..."
                disabled={isPreparing}
                rows={2}
                style={seamlessTextareaStyle}
              />

              {/* VIP Price Requirement */}
              {isVip && (
                <div style={vipInlineCardStyle}>
                  {currentSubPrice > 0 ? (
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Sparkles size={14} color="#fda4af" style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: "12.5px", color: "#e4e4e7", lineHeight: "1.4" }}>
                        Locked for VIP subscribers ({currentSubPrice.toLocaleString()} Stars/mo). Non-subscribers see a preview gate.
                      </span>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <AlertCircle size={15} color="#fb7185" />
                        <span style={{ fontSize: "13px", fontWeight: "700", color: "#fb7185" }}>
                          Subscription Price Required
                        </span>
                      </div>
                      <p style={{ fontSize: "12px", color: "#a1a1aa", margin: 0 }}>
                        Set your monthly Star pass rate to publish VIP releases (100 Stars = $1).
                      </p>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px" }}>
                        <div style={currencyInputWrapperStyle}>
                          <StarMark size={14} />
                          <input
                            type="number"
                            min="100"
                            max="100000"
                            step="100"
                            placeholder="1500"
                            value={newPriceInput}
                            onChange={(e) => setNewPriceInput(e.target.value)}
                            style={priceInputStyle}
                          />
                          <span style={{ color: "#71717a", fontSize: "12px" }}>/mo</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleSavePrice}
                          disabled={savingPrice || !newPriceInput || Number(newPriceInput) <= 0}
                          style={savePriceBtnStyle}
                        >
                          {savingPrice ? "Saving..." : "Set Price"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Hidden native picker for instant desktop selection */}
              <input
                type="file"
                ref={fileInputRef}
                accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,.mp4,.mov,.webm,.m4v,.mkv"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) handleFileSelect(f);
                }}
              />

              {/* Saved Drafts Drawer */}
              {showDrafts && (
                <div style={{ marginBottom: "12px" }}>
                  <StudioDraftsSheet
                    title="Post Drafts"
                    drafts={draftsList}
                    onSelectDraft={handleLoadDraft}
                    onDeleteDraft={handleDeleteDraft}
                    onClose={() => setShowDrafts(false)}
                  />
                </div>
              )}

              {/* Media Dropzone OR Instagram-Grade Media Studio Editor */}
              {!videoFile ? (
                <div
                  style={{
                    ...videoDropzoneStyle,
                    borderColor: isDragOver ? "#e4e4e7" : "#27272a",
                    backgroundColor: isDragOver ? "rgba(255, 255, 255, 0.05)" : "#111215"
                  }}
                  onDrop={handleDrop}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                  }}
                  onClick={handleTriggerFilePicker}
                >
                  <div style={mediaUploadIconCircleStyle}>
                    <Video size={24} color="#e4e4e7" />
                  </div>
                  <div style={{ textAlign: "center", marginTop: "10px" }}>
                    <span style={{ fontSize: "14.5px", fontWeight: "700", color: "#f4f4f5" }}>
                      Select video
                    </span>
                    <p style={{ fontSize: "12px", color: "#a1a1aa", margin: "5px 0 0 0", lineHeight: "1.45" }}>
                      {isDesktop ? "Drag & drop or click to browse" : "Tap to choose from gallery or camera"} · MP4, MOV, WebM up to 500MB
                    </p>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {/* Full Interactive Media Studio (Preview, Trim/Speed/Crop/Filters/Adjust, Audio, Text, Captions, Stickers, Save) */}
                  <MediaStudioEditor
                    file={videoFile}
                    previewUrl={videoPreviewUrl}
                    mediaType="video"
                    mode="post"
                    studioState={studioState}
                    onChange={setStudioState}
                    caption={caption}
                    onCaptionChange={setCaption}
                    onCoverCaptured={(blob) => {
                      if (blob) {
                        setThumbBlob(blob);
                        setSelectedCoverIdx(-1);
                      }
                    }}
                    onSaveDraft={handleSaveDraft}
                    savingDraft={savingDraft}
                    onDurationReady={(dur, dims) => {
                      if (dur > 0) setVideoDuration(dur);
                      if (dims?.width && dims?.height) setVideoDims(dims);
                    }}
                    creatorUsername={user?.username || ""}
                    isVip={isVip}
                    category={isVip ? "premium" : "community"}
                    maxDuration={3600}
                    showToast={showToast}
                  />

                  {/* Cover Frame Scrubber + File Info Bar */}
                  <div style={videoPreviewCardStyle}>
                    {coverFrames.length > 0 && (
                      <div
                        style={{
                          padding: "10px 12px 12px 12px",
                          backgroundColor: "#141519"
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            marginBottom: "8px"
                          }}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", fontWeight: "600", color: "#a1a1aa" }}>
                            <ImageIcon size={12} />
                            <span>Quick cover frame</span>
                          </span>
                          <span style={{ fontSize: "11px", color: "#71717a", fontVariantNumeric: "tabular-nums" }}>
                            {selectedCoverIdx >= 0
                              ? formatDurationShort(coverFrames[selectedCoverIdx]?.timeSec || 0)
                              : "Custom studio frame"}
                          </span>
                        </div>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: `repeat(${coverFrames.length}, minmax(0, 1fr))`,
                            gap: "6px"
                          }}
                        >
                          {coverFrames.map((frame, idx) => {
                            const isSelected = idx === selectedCoverIdx;
                            return (
                              <button
                                key={`${frame.timeSec}-${idx}`}
                                type="button"
                                onClick={() => {
                                  handleSelectCoverFrame(idx);
                                  setStudioState((prev) => ({ ...prev, coverTime: Number(frame.timeSec || 0) }));
                                }}
                                style={{
                                  position: "relative",
                                  aspectRatio: "3 / 4",
                                  padding: 0,
                                  borderRadius: "8px",
                                  overflow: "hidden",
                                  border: isSelected ? "2px solid #e4e4e7" : "1px solid rgba(255,255,255,0.08)",
                                  opacity: isSelected ? 1 : 0.68,
                                  cursor: "pointer",
                                  backgroundColor: "#09090b",
                                  transition: "opacity 0.15s ease, transform 0.15s ease",
                                  transform: isSelected ? "scale(1.03)" : "scale(1)"
                                }}
                                aria-label={`Select cover at ${formatDurationShort(frame.timeSec)}`}
                              >
                                <img
                                  src={frame.previewUrl}
                                  alt=""
                                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                                />
                                {isSelected && (
                                  <span
                                    style={{
                                      position: "absolute",
                                      top: "4px",
                                      right: "4px",
                                      width: "16px",
                                      height: "16px",
                                      borderRadius: "50%",
                                      backgroundColor: "#e4e4e7",
                                      color: "#09090b",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center"
                                    }}
                                  >
                                    <Check size={10} strokeWidth={3} />
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* File info footer */}
                    <div style={videoMetaStripStyle}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                        <Film size={14} color="#a1a1aa" style={{ flexShrink: 0 }} />
                        <span style={videoFileNameStyle}>
                          {videoFile.name} · {formatDurationShort(videoDuration)}
                          {videoDims.width > 0 ? ` · ${videoDims.width}×${videoDims.height}` : ""}
                          {` · ${(videoFile.size / (1024 * 1024)).toFixed(1)} MB`}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
                        <button
                          type="button"
                          disabled={isPreparing}
                          onClick={handleTriggerFilePicker}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#d4d4d8",
                            fontSize: "12px",
                            fontWeight: "600",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "2px 4px"
                          }}
                        >
                          <RefreshCw size={12} />
                          <span>Replace</span>
                        </button>
                        <button
                          type="button"
                          disabled={isPreparing}
                          onClick={handleReset}
                          style={{
                            background: "none",
                            border: "none",
                            color: "#fda4af",
                            fontSize: "12px",
                            fontWeight: "600",
                            cursor: "pointer",
                            padding: "2px 4px"
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Toolbar & Character Count */}
              <div style={bottomToolbarStyle}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  {!videoFile && (
                    <button
                      type="button"
                      onClick={handleTriggerFilePicker}
                      disabled={isPreparing}
                      style={toolbarIconBtnStyle}
                      title="Add Video"
                      aria-label="Add Video"
                    >
                      <Video size={19} color="#e4e4e7" />
                    </button>
                  )}
                  <span style={{ fontSize: "11.5px", color: "#71717a" }}>
                    Uploads continue in background while you browse
                  </span>
                </div>

                {caption.length > 0 && (
                  <span
                    style={{
                      fontSize: "12px",
                      color: caption.length > 450 ? "#fb7185" : "#71717a",
                      fontWeight: "600",
                      fontVariantNumeric: "tabular-nums"
                    }}
                  >
                    {500 - caption.length}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <MediaPickerSheet
        isOpen={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        mediaType="video"
        title="Upload video"
        subtitle="Select a video source from your device"
        onSelectFile={(file) => handleFileSelect(file)}
      />
    </div>,
    document.body
  );
}

// ---------------- CALM 3-TIER DARK THEME ----------------
const backdropContainerStyle = {
  position: "fixed",
  inset: 0,
  height: "100dvh",
  minHeight: "100%",
  zIndex: 1000120,
  backgroundColor: "#09090b",
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "center",
  overflowY: "auto",
  overscrollBehavior: "contain",
  overscrollBehaviorY: "contain",
  touchAction: "pan-y"
};

const modalWindowStyle = {
  width: "100%",
  maxWidth: "600px",
  minHeight: "100dvh",
  backgroundColor: "#09090b",
  display: "flex",
  flexDirection: "column",
  position: "relative",
  boxSizing: "border-box"
};

const headerBarStyle = {
  height: "56px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "0 14px",
  borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
  backgroundColor: "#09090b",
  position: "sticky",
  top: 0,
  zIndex: 50,
  flexShrink: 0
};

const closeIconButtonStyle = {
  background: "none",
  border: "none",
  color: "#e4e4e7",
  cursor: "pointer",
  minWidth: "48px",
  minHeight: "48px",
  marginLeft: "-8px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const headerCenterTitleStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const postPillButtonStyle = {
  border: "none",
  borderRadius: "9999px",
  padding: "8px 18px",
  fontSize: "13.5px",
  fontWeight: "700",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  transition: "all 0.15s ease"
};

const softNoticeBannerStyle = {
  margin: "12px 16px 0 16px",
  padding: "10px 14px",
  backgroundColor: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "12px",
  display: "flex",
  alignItems: "center",
  gap: "10px"
};

const errorBannerStyle = {
  margin: "12px 16px 0 16px",
  padding: "10px 14px",
  backgroundColor: "rgba(244, 63, 94, 0.12)",
  border: "1px solid rgba(244, 63, 94, 0.28)",
  borderRadius: "12px",
  color: "#fda4af",
  fontSize: "13px",
  display: "flex",
  alignItems: "center",
  gap: "10px"
};

const composerScrollAreaStyle = {
  padding: "16px",
  flex: 1
};

const composerLayoutRowStyle = {
  display: "flex",
  gap: "12px",
  alignItems: "flex-start"
};

const avatarColumnStyle = {
  flexShrink: 0,
  paddingTop: "2px"
};

const avatarCircleStyle = {
  width: "40px",
  height: "40px",
  borderRadius: "50%",
  overflow: "hidden",
  backgroundColor: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.08)"
};

const composerMainColumnStyle = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column"
};

const audiencePillStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "5px 12px",
  borderRadius: "9999px",
  border: "1px solid #27272a",
  fontSize: "12.5px",
  fontWeight: "700",
  cursor: "pointer"
};

const audienceDropdownStyle = {
  position: "absolute",
  top: "calc(100% + 6px)",
  left: 0,
  width: "272px",
  backgroundColor: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  borderRadius: "16px",
  padding: "8px",
  boxShadow: "0 16px 40px rgba(0, 0, 0, 0.65)",
  zIndex: 80
};

const dropdownTitleStyle = {
  fontSize: "12px",
  fontWeight: "700",
  color: "#a1a1aa",
  padding: "6px 10px 8px 10px"
};

const dropdownOptionStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "10px",
  borderRadius: "12px",
  cursor: "pointer",
  transition: "background-color 0.15s ease"
};

const dropdownOptionIconStyle = {
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  backgroundColor: "#27272a",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const monetizedBadgeStyle = {
  fontSize: "10px",
  fontWeight: "800",
  padding: "2px 6px",
  borderRadius: "6px",
  backgroundColor: "rgba(244, 63, 94, 0.18)",
  color: "#fda4af",
  letterSpacing: "0.04em"
};

const seamlessTextareaStyle = {
  width: "100%",
  backgroundColor: "transparent",
  border: "none",
  outline: "none",
  color: "#f4f4f5",
  fontSize: "16px",
  lineHeight: "1.45",
  resize: "none",
  fontFamily: "inherit",
  padding: "4px 0 12px 0",
  boxSizing: "border-box"
};

const vipInlineCardStyle = {
  backgroundColor: "#18181b",
  border: "1px solid rgba(244, 63, 94, 0.25)",
  borderRadius: "14px",
  padding: "12px 14px",
  marginBottom: "14px"
};

const currencyInputWrapperStyle = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  gap: "6px",
  backgroundColor: "#27272a",
  borderRadius: "10px",
  padding: "8px 12px"
};

const priceInputStyle = {
  flex: 1,
  background: "none",
  border: "none",
  outline: "none",
  color: "#f4f4f5",
  fontSize: "14px",
  fontWeight: "700",
  minWidth: 0
};

const savePriceBtnStyle = {
  backgroundColor: "#e4e4e7",
  color: "#09090b",
  border: "none",
  borderRadius: "10px",
  padding: "9px 14px",
  fontSize: "12.5px",
  fontWeight: "700",
  cursor: "pointer"
};

const videoDropzoneStyle = {
  border: "1.5px dashed #27272a",
  borderRadius: "18px",
  padding: "36px 20px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "background-color 0.18s ease, border-color 0.18s ease"
};

const mediaUploadIconCircleStyle = {
  width: "52px",
  height: "52px",
  borderRadius: "50%",
  backgroundColor: "#18181b",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const videoPreviewCardStyle = {
  borderRadius: "16px",
  overflow: "hidden",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  backgroundColor: "#111215"
};

const videoPlayerWrapperStyle = {
  position: "relative",
  width: "100%",
  maxHeight: "380px",
  backgroundColor: "#09090b",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  overflow: "hidden"
};

const videoElementStyle = {
  width: "100%",
  maxHeight: "380px",
  objectFit: "contain",
  display: "block"
};

const floatingRemoveBtnStyle = {
  position: "absolute",
  top: "10px",
  right: "10px",
  width: "34px",
  height: "34px",
  borderRadius: "50%",
  backgroundColor: "rgba(9, 9, 11, 0.72)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  border: "1px solid rgba(255, 255, 255, 0.14)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const videoMetaStripStyle = {
  padding: "10px 12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
  borderTop: "1px solid rgba(255, 255, 255, 0.06)",
  backgroundColor: "#18181b"
};

const videoFileNameStyle = {
  fontSize: "12px",
  color: "#a1a1aa",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

const bottomToolbarStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginTop: "14px",
  paddingTop: "12px",
  borderTop: "1px solid rgba(255, 255, 255, 0.06)"
};

const toolbarIconBtnStyle = {
  background: "#18181b",
  border: "none",
  width: "38px",
  height: "38px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};
