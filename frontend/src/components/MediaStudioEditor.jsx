/* =======================================================
   Frontend Component: Instagram-Grade Media Studio Editor
   Features: Live Preview, Edit (Trim/Speed/Crop/Rotate/Flip/
   Filters/Adjust/Cover), Afrobeat Audio Mixer, Draggable Text,
   Timed Captions + AI Assist, Interactive Stickers, Save/Drafts
   File: frontend/src/components/MediaStudioEditor.jsx
======================================================= */
import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Scissors,
  Music,
  Type,
  Captions,
  Smile,
  Bookmark,
  Download,
  RotateCw,
  FlipHorizontal2,
  Sliders,
  Sparkles,
  Undo2,
  Redo2,
  RotateCcw,
  Trash2,
  Plus,
  Search,
  Check,
  Eye,
  Image as ImageIcon,
  Loader2,
  Copy,
  Wand2
} from "lucide-react";
import { APP_CONFIG } from "../config";
import {
  STUDIO_FILTERS,
  TEXT_FONTS,
  TEXT_BG_MODES,
  TEXT_COLORS,
  CAPTION_STYLES,
  ASPECT_OPTIONS,
  SPEED_OPTIONS,
  QUICK_EMOJIS,
  createDefaultStudioState,
  buildCssFilterString,
  getEffectiveVignette,
  hasActiveStudioEdits,
  bakeEditedPhotoToFile,
  captureEditedVideoFrameBlob,
  triggerBlobDownload
} from "../utils/mediaStudioCanvas";

function formatClock(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

function getStickerDisplayStyle(kind) {
  if (kind === "vip") {
    return {
      background: "linear-gradient(90deg, #e11d48, #f43f5e)",
      color: "#ffffff",
      border: "1px solid rgba(255,255,255,0.35)"
    };
  }
  if (kind === "mention") {
    return {
      background: "linear-gradient(90deg, #f97316, #ec4899)",
      color: "#ffffff",
      border: "1px solid rgba(255,255,255,0.3)"
    };
  }
  if (kind === "location") {
    return {
      background: "rgba(255,255,255,0.94)",
      color: "#09090b",
      border: "1px solid rgba(0,0,0,0.12)"
    };
  }
  if (kind === "hashtag") {
    return {
      background: "rgba(15,23,42,0.88)",
      color: "#38bdf8",
      border: "1px solid rgba(56,189,248,0.45)"
    };
  }
  if (kind === "music") {
    return {
      background: "rgba(9,9,11,0.86)",
      color: "#f4f4f5",
      border: "1px solid rgba(244,63,94,0.55)"
    };
  }
  return {
    background: "rgba(24,24,27,0.82)",
    color: "#fafafa",
    border: "1px solid rgba(255,255,255,0.24)"
  };
}

export default function MediaStudioEditor({
  file,
  previewUrl,
  mediaType = "video",
  mode = "post", // "story" | "post" | "admin"
  studioState,
  onChange,
  caption = "",
  onCaptionChange,
  onSoundTitleChange,
  onCoverCaptured,
  onSaveDraft,
  savingDraft = false,
  onDurationReady,
  creatorUsername = "",
  isVip = false,
  category = "community",
  maxDuration = 3600,
  showToast
}) {
  const [activeTab, setActiveTab] = useState("edit");
  const [editSubTab, setEditSubTab] = useState(mediaType === "video" ? "trim" : "filters");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [naturalDims, setNaturalDims] = useState({ width: 1080, height: 1920 });
  const [compareOriginal, setCompareOriginal] = useState(false);

  // Selection & Drag state on preview stage
  const [selectedOverlay, setSelectedOverlay] = useState(null); // { type: 'text'|'sticker', id }
  const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const dragRef = useRef(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  // Audio library state
  const [audioSearch, setAudioSearch] = useState("");
  const [audioTracks, setAudioTracks] = useState([]);
  const [audioTotal, setAudioTotal] = useState(0);
  const [audioLoading, setAudioLoading] = useState(false);
  const [previewingTrackId, setPreviewingTrackId] = useState("");

  // Text / Sticker quick inputs
  const [newTextInput, setNewTextInput] = useState("");
  const [stickerTextInput, setStickerTextInput] = useState("");
  const [aiLoadingMode, setAiLoadingMode] = useState("");
  const [savingToDevice, setSavingToDevice] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 820 : false
  );

  const videoRef = useRef(null);
  const musicAudioRef = useRef(null);
  const previewTrackAudioRef = useRef(null);
  const stageFrameRef = useRef(null);
  const textEditorInputRef = useRef(null);
  const photoTimerRef = useRef(null);

  const state = studioState || createDefaultStudioState();
  const isVideo = mediaType === "video";
  const hasMusic = Boolean(state.audio?.trackId);
  const hasEdits = useMemo(() => hasActiveStudioEdits(state, { mediaType }), [state, mediaType]);

  // Responsive check
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 820);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Reset edit subtab when switching mediaType
  useEffect(() => {
    if (!isVideo && editSubTab === "trim") {
      setEditSubTab("filters");
    }
  }, [isVideo, editSubTab]);

  // Helper to commit a state change with undo history
  const commitState = useCallback(
    (updater, { recordHistory = true } = {}) => {
      const next = typeof updater === "function" ? updater(state) : updater;
      if (recordHistory) {
        setUndoStack((prev) => [...prev.slice(-24), state]);
        setRedoStack([]);
      }
      onChange?.(next);
    },
    [state, onChange]
  );

  const handleUndo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-24), state]);
    onChange?.(prev);
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-24), state]);
    onChange?.(next);
  };

  const handleResetAll = () => {
    const fresh = createDefaultStudioState({ duration: state.sourceDuration || 0 });
    commitState(fresh);
    setSelectedOverlay(null);
    onSoundTitleChange?.("");
    showToast?.("Studio edits reset to original.", "info");
  };

  // Fetch Afrobeat audio catalog when Audio tab opens or search changes
  useEffect(() => {
    if (activeTab !== "audio") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setAudioLoading(true);
      try {
        const params = new URLSearchParams({ limit: "60" });
        if (audioSearch.trim()) params.set("q", audioSearch.trim());
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/studio/audio?${params.toString()}`);
        const data = await res.json();
        if (!cancelled && res.ok && Array.isArray(data.tracks)) {
          setAudioTracks(data.tracks);
          setAudioTotal(Number(data.total || data.tracks.length));
        }
      } catch (err) {
        console.warn("[MEDIA STUDIO] Audio catalog load error:", err);
      } finally {
        if (!cancelled) setAudioLoading(false);
      }
    }, audioSearch.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, audioSearch]);

  // Cleanup audio previews on unmount
  useEffect(() => {
    return () => {
      try {
        musicAudioRef.current?.pause();
        previewTrackAudioRef.current?.pause();
      } catch (_) {}
      if (photoTimerRef.current) clearInterval(photoTimerRef.current);
    };
  }, []);

  // Sync video playback rate & volume settings
  useEffect(() => {
    const vid = videoRef.current;
    if (vid && isVideo) {
      vid.playbackRate = Math.max(0.5, Math.min(2, Number(state.speed || 1)));
      vid.muted = Boolean(state.audio?.muteOriginal);
      vid.volume = Math.max(0, Math.min(1, Number(state.audio?.originalVolume ?? 1)));
    }
    const mus = musicAudioRef.current;
    if (mus) {
      mus.volume = Math.max(0, Math.min(1, Number(state.audio?.musicVolume ?? 0.72)));
    }
  }, [isVideo, state.speed, state.audio?.muteOriginal, state.audio?.originalVolume, state.audio?.musicVolume]);

  // Photo + Music simulated playhead loop
  useEffect(() => {
    if (photoTimerRef.current) {
      clearInterval(photoTimerRef.current);
      photoTimerRef.current = null;
    }
    if (isVideo || !isPlaying) return;
    const dur = Math.max(3, Number(state.photoDuration || 10));
    photoTimerRef.current = setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.1;
        if (next >= dur) {
          if (musicAudioRef.current && hasMusic) {
            musicAudioRef.current.currentTime = Number(state.audio?.startSec || 0);
          }
          return 0;
        }
        return next;
      });
    }, 100);
    return () => {
      if (photoTimerRef.current) clearInterval(photoTimerRef.current);
    };
  }, [isVideo, isPlaying, state.photoDuration, hasMusic, state.audio?.startSec]);

  const stopTrackCatalogPreview = useCallback(() => {
    try {
      previewTrackAudioRef.current?.pause();
    } catch (_) {}
    setPreviewingTrackId("");
  }, []);

  const togglePlayPause = useCallback(() => {
    stopTrackCatalogPreview();
    if (isVideo) {
      const vid = videoRef.current;
      if (!vid) return;
      if (isPlaying) {
        vid.pause();
        musicAudioRef.current?.pause();
        setIsPlaying(false);
      } else {
        const tStart = Math.max(0, Number(state.trimStart || 0));
        const tEnd = Number(state.trimEnd || 0) > tStart + 0.2 ? Number(state.trimEnd) : (vid.duration || 0);
        if (vid.currentTime < tStart || (tEnd > 0 && vid.currentTime >= tEnd - 0.1)) {
          vid.currentTime = tStart;
        }
        vid.play().catch(() => {});
        if (hasMusic && musicAudioRef.current) {
          const elapsed = Math.max(0, vid.currentTime - tStart);
          musicAudioRef.current.currentTime = Number(state.audio?.startSec || 0) + elapsed;
          musicAudioRef.current.play().catch(() => {});
        }
        setIsPlaying(true);
      }
    } else {
      if (isPlaying) {
        musicAudioRef.current?.pause();
        setIsPlaying(false);
      } else {
        if (hasMusic && musicAudioRef.current) {
          musicAudioRef.current.currentTime = Number(state.audio?.startSec || 0) + currentTime;
          musicAudioRef.current.play().catch(() => {});
        }
        setIsPlaying(true);
      }
    }
  }, [isVideo, isPlaying, state.trimStart, state.trimEnd, state.audio?.startSec, hasMusic, currentTime, stopTrackCatalogPreview]);

  const handleVideoLoadedMetadata = (e) => {
    const vid = e.currentTarget;
    const dur = Number(vid.duration || 0);
    const dims = { width: vid.videoWidth || 1080, height: vid.videoHeight || 1920 };
    setNaturalDims(dims);
    onDurationReady?.(dur, dims);
    if (dur > 0 && (!state.sourceDuration || Math.abs(state.sourceDuration - dur) > 0.5)) {
      const defaultEnd = maxDuration > 0 ? Math.min(dur, maxDuration) : dur;
      onChange?.({
        ...state,
        sourceDuration: dur,
        trimStart: Math.min(Number(state.trimStart || 0), Math.max(0, dur - 1)),
        trimEnd: Number(state.trimEnd || 0) > 0 ? Math.min(Number(state.trimEnd), dur) : defaultEnd
      });
    }
  };

  const handleImageLoad = (e) => {
    const img = e.currentTarget;
    const dims = { width: img.naturalWidth || 1080, height: img.naturalHeight || 1920 };
    setNaturalDims(dims);
    onDurationReady?.(0, dims);
  };

  const handleVideoTimeUpdate = (e) => {
    const vid = e.currentTarget;
    const t = Number(vid.currentTime || 0);
    const tStart = Math.max(0, Number(state.trimStart || 0));
    const tEnd = Number(state.trimEnd || 0) > tStart + 0.2 ? Number(state.trimEnd) : (vid.duration || 0);
    if (isPlaying && tEnd > 0 && t >= tEnd) {
      vid.currentTime = tStart;
      if (hasMusic && musicAudioRef.current) {
        musicAudioRef.current.currentTime = Number(state.audio?.startSec || 0);
      }
      setCurrentTime(tStart);
      return;
    }
    setCurrentTime(t);
  };

  const handleScrub = (nextSec) => {
    const val = Math.max(0, Number(nextSec) || 0);
    setCurrentTime(val);
    if (isVideo && videoRef.current) {
      videoRef.current.currentTime = val;
    }
    if (hasMusic && musicAudioRef.current) {
      const offset = Math.max(0, val - Number(state.trimStart || 0));
      musicAudioRef.current.currentTime = Number(state.audio?.startSec || 0) + offset;
    }
  };

  // Dragging Text & Sticker overlays smoothly on the stage
  const startOverlayDrag = (e, type, item) => {
    e.stopPropagation();
    setSelectedOverlay({ type, id: item.id });
    if (type === "text" && activeTab !== "text") setActiveTab("text");
    if (type === "sticker" && activeTab !== "stickers") setActiveTab("stickers");

    const rect = stageFrameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      type,
      id: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: Number(item.x ?? 50),
      origY: Number(item.y ?? 50),
      rectW: rect.width,
      rectH: rect.height,
      moved: false
    };
  };

  const moveOverlayDrag = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dxPct = ((e.clientX - drag.startClientX) / drag.rectW) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / drag.rectH) * 100;
    if (Math.abs(dxPct) > 0.4 || Math.abs(dyPct) > 0.4) drag.moved = true;

    let nx = Math.max(8, Math.min(92, drag.origX + dxPct));
    let ny = Math.max(8, Math.min(92, drag.origY + dyPct));
    const snapX = Math.abs(nx - 50) < 2.2;
    const snapY = Math.abs(ny - 50) < 2.2;
    if (snapX) nx = 50;
    if (snapY) ny = 50;
    setSnapGuides({ x: snapX, y: snapY });

    const key = drag.type === "text" ? "textLayers" : "stickers";
    const updatedList = (state[key] || []).map((it) =>
      it.id === drag.id ? { ...it, x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) } : it
    );
    onChange?.({ ...state, [key]: updatedList });
  };

  const endOverlayDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setSnapGuides({ x: false, y: false });
  };

  // Text layer actions
  const addTextLayer = (initialText = "") => {
    const text = (initialText || newTextInput || "Your text here").trim();
    const id = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextLayer = {
      id,
      text,
      x: 50,
      y: Math.min(76, 36 + (state.textLayers?.length || 0) * 10),
      scale: 1,
      rotation: 0,
      color: "#ffffff",
      bgMode: "solid",
      font: "modern"
    };
    commitState({ ...state, textLayers: [...(state.textLayers || []), nextLayer] });
    setSelectedOverlay({ type: "text", id });
    setNewTextInput("");
    setTimeout(() => textEditorInputRef.current?.focus(), 40);
  };

  const updateSelectedText = (patch, recordHistory = false) => {
    if (selectedOverlay?.type !== "text") return;
    const nextList = (state.textLayers || []).map((t) =>
      t.id === selectedOverlay.id ? { ...t, ...patch } : t
    );
    commitState({ ...state, textLayers: nextList }, { recordHistory });
  };

  const duplicateSelectedText = () => {
    const cur = (state.textLayers || []).find((t) => t.id === selectedOverlay?.id);
    if (!cur) return;
    const copy = {
      ...cur,
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      x: Math.min(85, Number(cur.x || 50) + 4),
      y: Math.min(85, Number(cur.y || 50) + 6)
    };
    commitState({ ...state, textLayers: [...(state.textLayers || []), copy] });
    setSelectedOverlay({ type: "text", id: copy.id });
  };

  const deleteOverlay = (type, id) => {
    const key = type === "text" ? "textLayers" : "stickers";
    commitState({ ...state, [key]: (state[key] || []).filter((it) => it.id !== id) });
    if (selectedOverlay?.id === id) setSelectedOverlay(null);
  };

  // Sticker actions
  const addSticker = (kind, customText = "", emoji = "") => {
    const id = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let text = customText;
    if (kind === "mention") {
      const clean = (customText || stickerTextInput || creatorUsername || "naijahomemade").replace(/^@/, "").trim();
      text = `@${clean || "creator"}`;
    } else if (kind === "location") {
      text = `📍 ${(customText || stickerTextInput || "Lagos, Nigeria").trim()}`;
    } else if (kind === "hashtag") {
      const clean = (customText || stickerTextInput || "NaijaVibes").replace(/^#/, "").trim();
      text = `#${clean || "NaijaVibes"}`;
    } else if (kind === "vip") {
      text = "💎 VIP EXCLUSIVE";
    } else if (kind === "exclusive") {
      text = "🔥 NEW DROP";
    } else if (kind === "time") {
      const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      text = `🕒 ${nowStr}`;
    } else if (kind === "music") {
      text = state.audio?.title
        ? `🎵 ${state.audio.title}`
        : "🎵 Afrobeat Vibes";
    }

    const nextSticker = {
      id,
      kind,
      text,
      emoji: kind === "emoji" ? emoji : "",
      x: 50,
      y: Math.min(78, 32 + ((state.stickers?.length || 0) % 5) * 10),
      scale: 1,
      rotation: 0
    };
    commitState({ ...state, stickers: [...(state.stickers || []), nextSticker] });
    setSelectedOverlay({ type: "sticker", id });
    if (kind === "mention" || kind === "location" || kind === "hashtag") {
      setStickerTextInput("");
    }
  };

  const updateSelectedSticker = (patch, recordHistory = false) => {
    if (selectedOverlay?.type !== "sticker") return;
    const nextList = (state.stickers || []).map((s) =>
      s.id === selectedOverlay.id ? { ...s, ...patch } : s
    );
    commitState({ ...state, stickers: nextList }, { recordHistory });
  };

  // Audio selection & preview
  const togglePreviewCatalogTrack = (track) => {
    const el = previewTrackAudioRef.current;
    if (!el) return;
    if (previewingTrackId === track.id) {
      el.pause();
      setPreviewingTrackId("");
      return;
    }
    if (isPlaying) {
      videoRef.current?.pause();
      musicAudioRef.current?.pause();
      setIsPlaying(false);
    }
    el.src = `${APP_CONFIG.apiUrl}/api/creator/studio/audio/${encodeURIComponent(track.id)}/stream`;
    el.currentTime = 0;
    el.volume = 0.85;
    el.play().catch(() => {});
    setPreviewingTrackId(track.id);
  };

  const selectMusicTrack = (track) => {
    stopTrackCatalogPreview();
    const label = track.artist && track.artist !== "Afrobeat"
      ? `${track.title} — ${track.artist}`
      : track.title;
    commitState({
      ...state,
      audio: {
        ...state.audio,
        trackId: track.id,
        title: track.title,
        artist: track.artist || "",
        startSec: 0
      }
    });
    onSoundTitleChange?.(label);
    showToast?.(`Added track: ${track.title}`, "success");
  };

  const clearMusicTrack = () => {
    musicAudioRef.current?.pause();
    commitState({
      ...state,
      audio: {
        ...state.audio,
        trackId: "",
        title: "",
        artist: "",
        startSec: 0
      }
    });
    onSoundTitleChange?.("");
  };

  // Timed Captions helpers
  const effectiveClipDuration = isVideo
    ? Math.max(1, (Number(state.trimEnd || state.sourceDuration || 10) - Number(state.trimStart || 0)) / Number(state.speed || 1))
    : Math.max(3, Number(state.photoDuration || 10));

  const addCaptionCue = () => {
    const relTime = isVideo ? Math.max(0, currentTime - Number(state.trimStart || 0)) : currentTime;
    const start = Number(relTime.toFixed(1));
    const end = Number(Math.min(effectiveClipDuration, start + 2.5).toFixed(1));
    const cue = {
      id: `cap_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      start,
      end: Math.max(start + 0.5, end),
      text: "Type caption here..."
    };
    commitState({ ...state, captions: [...(state.captions || []), cue] });
  };

  const autoSplitCaptionToCues = () => {
    const clean = String(caption || "").trim();
    if (!clean) {
      showToast?.("Write a post caption first to auto-split into timed captions.", "info");
      return;
    }
    const words = clean.split(/\s+/).filter(Boolean);
    const chunks = [];
    for (let i = 0; i < words.length; i += 5) {
      chunks.push(words.slice(i, i + 5).join(" "));
    }
    const sliceDur = Math.max(1.2, effectiveClipDuration / Math.max(1, chunks.length));
    const cues = chunks.map((text, idx) => ({
      id: `cap_${Date.now()}_${idx}`,
      start: Number((idx * sliceDur).toFixed(1)),
      end: Number(Math.min(effectiveClipDuration, (idx + 1) * sliceDur).toFixed(1)),
      text
    }));
    commitState({ ...state, captions: cues });
    showToast?.(`Generated ${cues.length} timed caption cues!`, "success");
  };

  const handleAiCaption = async (aiMode) => {
    if (!onCaptionChange) return;
    const token = localStorage.getItem("token");
    if (!token) {
      showToast?.("Sign in required for AI caption assist.", "error");
      return;
    }
    setAiLoadingMode(aiMode);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/studio/ai-caption`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          caption: caption || "",
          category,
          media_type: mediaType,
          mode: aiMode
        })
      });
      const data = await res.json();
      if (res.ok && data.caption) {
        onCaptionChange(data.caption);
        showToast?.("Caption updated with AI ✨", "success");
      } else {
        showToast?.(data.error || "Could not polish caption right now.", "error");
      }
    } catch {
      showToast?.("Network error contacting AI caption helper.", "error");
    } finally {
      setAiLoadingMode("");
    }
  };

  // Capture Cover Frame from current video playhead
  const handleCaptureCoverFrame = async () => {
    if (!isVideo || !videoRef.current) return;
    const blob = await captureEditedVideoFrameBlob({
      videoEl: videoRef.current,
      studioState: state,
      maxWidth: 720,
      maxHeight: 1280
    });
    if (!blob) {
      showToast?.("Play or scrub the video first to capture a cover frame.", "info");
      return;
    }
    const coverTimeRel = Math.max(0, currentTime - Number(state.trimStart || 0));
    commitState({ ...state, coverTime: Number(coverTimeRel.toFixed(2)) }, { recordHistory: false });
    onCoverCaptured?.(blob, URL.createObjectURL(blob));
    showToast?.(`Cover frame set at ${formatClock(currentTime)}`, "success");
  };

  // Save Draft (captures fresh thumbnail for draft preview card)
  const handleTriggerSaveDraft = async () => {
    if (!onSaveDraft) return;
    let thumbBlob = null;
    try {
      if (isVideo && videoRef.current) {
        thumbBlob = await captureEditedVideoFrameBlob({
          videoEl: videoRef.current,
          studioState: state,
          maxWidth: 360,
          maxHeight: 640,
          quality: 0.78
        });
      } else if (!isVideo && file) {
        thumbBlob = await bakeEditedPhotoToFile({
          imageFile: file,
          studioState: state,
          maxWidth: 360,
          maxHeight: 640,
          quality: 0.78
        });
      }
    } catch (_) {}
    await onSaveDraft(thumbBlob);
  };

  // Save Edited Media to Device
  const handleSaveToDevice = async (variant = "baked") => {
    if (!file) return;
    setSavingToDevice(true);
    try {
      const base = (file.name || "media").replace(/\.[^.]+$/, "");
      if (!isVideo) {
        const baked = await bakeEditedPhotoToFile({ imageFile: file, studioState: state });
        triggerBlobDownload(baked, `${base}_studio.jpg`);
        showToast?.("Edited photo saved to your device!", "success");
      } else if (variant === "snapshot" && videoRef.current) {
        const snap = await captureEditedVideoFrameBlob({
          videoEl: videoRef.current,
          studioState: state,
          maxWidth: 1080,
          maxHeight: 1920,
          quality: 0.92
        });
        if (!snap) throw new Error("Video frame not ready.");
        triggerBlobDownload(snap, `${base}_frame.jpg`);
        showToast?.("Edited frame saved to your device!", "success");
      } else {
        triggerBlobDownload(file, file.name || `${base}.mp4`);
        showToast?.("Video saved to your device!", "success");
      }
    } catch (err) {
      showToast?.(err?.message || "Could not save file.", "error");
    } finally {
      setSavingToDevice(false);
    }
  };

  // Derived preview styles
  const liveCssFilter = compareOriginal
    ? "none"
    : buildCssFilterString(state.filterPreset, state.adjustments);
  const liveVignette = compareOriginal
    ? 0
    : getEffectiveVignette(state.filterPreset, state.adjustments);
  const liveTransform = compareOriginal
    ? "none"
    : `rotate(${Number(state.rotate || 0)}deg) scaleX(${state.flipH ? -1 : 1})`;

  const stageAspectStyle = useMemo(() => {
    const aspectChoice = state.aspect || "original";
    if (aspectChoice === "9:16") return { aspectRatio: "9 / 16" };
    if (aspectChoice === "4:5") return { aspectRatio: "4 / 5" };
    if (aspectChoice === "1:1") return { aspectRatio: "1 / 1" };
    if (aspectChoice === "16:9") return { aspectRatio: "16 / 9" };
    if (mode === "story") return { aspectRatio: "9 / 16" };
    const w = naturalDims.width || 9;
    const h = naturalDims.height || 16;
    const clampedRatio = Math.max(9 / 16, Math.min(16 / 9, w / h));
    return { aspectRatio: `${clampedRatio.toFixed(3)}` };
  }, [state.aspect, mode, naturalDims]);

  // Active timed caption cue for current playhead
  const relPlayhead = isVideo ? Math.max(0, currentTime - Number(state.trimStart || 0)) : currentTime;
  const activeCaptionCue = useMemo(() => {
    if (compareOriginal || !Array.isArray(state.captions)) return null;
    return state.captions.find(
      (c) => String(c?.text || "").trim() && relPlayhead >= Number(c.start || 0) && relPlayhead <= Number(c.end || 999)
    ) || null;
  }, [compareOriginal, state.captions, relPlayhead]);

  const selectedTextLayer = useMemo(
    () => (selectedOverlay?.type === "text" ? (state.textLayers || []).find((t) => t.id === selectedOverlay.id) : null),
    [selectedOverlay, state.textLayers]
  );
  const selectedStickerItem = useMemo(
    () => (selectedOverlay?.type === "sticker" ? (state.stickers || []).find((s) => s.id === selectedOverlay.id) : null),
    [selectedOverlay, state.stickers]
  );

  const tabs = [
    { id: "edit", label: "Edit", icon: Sliders, dot: state.filterPreset !== "none" || state.rotate !== 0 || state.flipH || state.aspect !== "original" || state.speed !== 1 || Number(state.trimStart || 0) > 0.15 },
    { id: "audio", label: "Audio", icon: Music, dot: hasMusic || Boolean(state.audio?.muteOriginal) },
    { id: "text", label: "Text", icon: Type, dot: (state.textLayers?.length || 0) > 0 },
    { id: "captions", label: "Captions", icon: Captions, dot: (state.captions?.length || 0) > 0 },
    { id: "stickers", label: "Stickers", icon: Smile, dot: (state.stickers?.length || 0) > 0 },
    { id: "save", label: "Save", icon: Bookmark, dot: false }
  ];

  const srcDur = Number(state.sourceDuration || 0);
  const trimStart = Number(state.trimStart || 0);
  const trimEnd = Number(state.trimEnd || srcDur || 0);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: isDesktop ? "minmax(280px, 340px) minmax(0, 1fr)" : "1fr",
        gap: "14px",
        alignItems: "start"
      }}
    >
      {/* Hidden synced Afrobeat audio elements */}
      <audio
        ref={musicAudioRef}
        src={hasMusic ? `${APP_CONFIG.apiUrl}/api/creator/studio/audio/${encodeURIComponent(state.audio.trackId)}/stream` : undefined}
        loop
        preload="auto"
        style={{ display: "none" }}
      />
      <audio ref={previewTrackAudioRef} onEnded={() => setPreviewingTrackId("")} style={{ display: "none" }} />

      {/* ===================================================
          LEFT / TOP: INTERACTIVE LIVE PREVIEW STAGE
      =================================================== */}
      <div
        style={{
          background: "#09090b",
          border: "1px solid #27272a",
          borderRadius: "16px",
          padding: "10px",
          display: "flex",
          flexDirection: "column",
          gap: "10px"
        }}
      >
        {/* Top Stage Bar: Undo/Redo, Compare Original, Reset */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
            <button
              type="button"
              onClick={handleUndo}
              disabled={!undoStack.length}
              title="Undo"
              style={miniIconBtnStyle(!undoStack.length)}
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!redoStack.length}
              title="Redo"
              style={miniIconBtnStyle(!redoStack.length)}
            >
              <Redo2 size={14} />
            </button>
            {hasEdits && (
              <button
                type="button"
                onPointerDown={() => setCompareOriginal(true)}
                onPointerUp={() => setCompareOriginal(false)}
                onPointerLeave={() => setCompareOriginal(false)}
                style={{
                  ...miniPillBtnStyle,
                  background: compareOriginal ? "#e4e4e7" : "#18181b",
                  color: compareOriginal ? "#09090b" : "#d4d4d8"
                }}
              >
                <Eye size={12} />
                <span>{compareOriginal ? "Original" : "Compare"}</span>
              </button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            {hasEdits && (
              <button
                type="button"
                onClick={handleResetAll}
                title="Reset all studio edits"
                style={{ ...miniPillBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.35)" }}
              >
                <RotateCcw size={11} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Aspect-Locked Live Preview Canvas */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            background: "#000000",
            borderRadius: "12px",
            overflow: "hidden",
            minHeight: isDesktop ? "390px" : "300px",
            maxHeight: isDesktop ? "480px" : "390px",
            position: "relative"
          }}
          onClick={() => setSelectedOverlay(null)}
        >
          <div
            ref={stageFrameRef}
            onPointerMove={moveOverlayDrag}
            onPointerUp={endOverlayDrag}
            onPointerCancel={endOverlayDrag}
            style={{
              position: "relative",
              ...stageAspectStyle,
              maxWidth: "100%",
              maxHeight: isDesktop ? "470px" : "380px",
              height: mode === "story" || state.aspect === "9:16" ? (isDesktop ? "460px" : "370px") : "auto",
              width: state.aspect === "16:9" ? "100%" : "auto",
              overflow: "hidden",
              borderRadius: "8px",
              background: "#000",
              userSelect: "none",
              touchAction: "none"
            }}
          >
            {isVideo ? (
              <video
                ref={videoRef}
                src={previewUrl}
                playsInline
                onLoadedMetadata={handleVideoLoadedMetadata}
                onTimeUpdate={handleVideoTimeUpdate}
                onEnded={() => setIsPlaying(false)}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedOverlay(null);
                  togglePlayPause();
                }}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: state.aspect && state.aspect !== "original" ? "cover" : "contain",
                  display: "block",
                  filter: liveCssFilter,
                  transform: liveTransform,
                  transition: "filter 0.12s ease"
                }}
              />
            ) : (
              <img
                src={previewUrl}
                alt="Studio preview"
                onLoad={handleImageLoad}
                draggable={false}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: state.aspect && state.aspect !== "original" ? "cover" : "contain",
                  display: "block",
                  filter: liveCssFilter,
                  transform: liveTransform,
                  transition: "filter 0.12s ease"
                }}
              />
            )}

            {/* Live Vignette Overlay */}
            {liveVignette > 0.02 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  pointerEvents: "none",
                  background: `radial-gradient(circle, rgba(0,0,0,0) 38%, rgba(0,0,0,${liveVignette.toFixed(2)}) 100%)`
                }}
              />
            )}

            {/* Center Snap Guides during drag */}
            {snapGuides.x && (
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: "50%",
                  width: "1px",
                  background: "rgba(56,189,248,0.85)",
                  pointerEvents: "none",
                  zIndex: 40
                }}
              />
            )}
            {snapGuides.y && (
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: "50%",
                  height: "1px",
                  background: "rgba(56,189,248,0.85)",
                  pointerEvents: "none",
                  zIndex: 40
                }}
              />
            )}

            {/* Draggable Sticker Layers */}
            {!compareOriginal &&
              (state.stickers || []).map((st) => {
                const isSel = selectedOverlay?.type === "sticker" && selectedOverlay.id === st.id;
                return (
                  <div
                    key={st.id}
                    onPointerDown={(e) => startOverlayDrag(e, "sticker", st)}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: "absolute",
                      left: `${st.x ?? 50}%`,
                      top: `${st.y ?? 45}%`,
                      transform: `translate(-50%, -50%) rotate(${st.rotation || 0}deg) scale(${st.scale || 1})`,
                      cursor: "grab",
                      touchAction: "none",
                      zIndex: isSel ? 30 : 20,
                      padding: isSel ? "3px" : "0",
                      borderRadius: "999px",
                      outline: isSel ? "1.5px dashed rgba(255,255,255,0.85)" : "none",
                      outlineOffset: "3px"
                    }}
                  >
                    {st.kind === "emoji" ? (
                      <span style={{ fontSize: "38px", lineHeight: 1, filter: "drop-shadow(0 3px 6px rgba(0,0,0,0.45))" }}>
                        {st.emoji || "🔥"}
                      </span>
                    ) : (
                      <span
                        style={{
                          ...getStickerDisplayStyle(st.kind),
                          display: "inline-flex",
                          alignItems: "center",
                          padding: "5px 12px",
                          borderRadius: "999px",
                          fontSize: "12px",
                          fontWeight: 800,
                          whiteSpace: "nowrap",
                          boxShadow: "0 4px 14px rgba(0,0,0,0.35)"
                        }}
                      >
                        {st.text}
                      </span>
                    )}
                    {isSel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteOverlay("sticker", st.id);
                        }}
                        style={overlayDeleteDotStyle}
                        aria-label="Delete sticker"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}

            {/* Draggable Text Layers */}
            {!compareOriginal &&
              (state.textLayers || []).map((layer) => {
                const isSel = selectedOverlay?.type === "text" && selectedOverlay.id === layer.id;
                const fontMeta = TEXT_FONTS.find((f) => f.id === layer.font) || TEXT_FONTS[0];
                const col = layer.color || "#ffffff";
                const bgMode = layer.bgMode || "solid";
                let boxStyle = { color: col, background: "transparent", padding: "3px 8px" };
                if (bgMode === "solid") {
                  boxStyle = {
                    background: col.toLowerCase() === "#ffffff" ? "rgba(9,9,11,0.86)" : col,
                    color: col.toLowerCase() === "#ffffff" || col.toLowerCase() === "#111111" ? "#ffffff" : "#09090b",
                    padding: "5px 11px",
                    borderRadius: "8px"
                  };
                } else if (bgMode === "frosted") {
                  boxStyle = {
                    background: "rgba(24,24,27,0.62)",
                    backdropFilter: "blur(8px)",
                    border: "1px solid rgba(255,255,255,0.2)",
                    color: col,
                    padding: "5px 11px",
                    borderRadius: "8px"
                  };
                } else if (bgMode === "outline") {
                  boxStyle = {
                    color: col,
                    textShadow: "-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000",
                    padding: "3px 8px"
                  };
                } else {
                  boxStyle = {
                    color: col,
                    textShadow: layer.font === "neon" ? `0 0 12px ${col}, 0 0 24px ${col}` : "0 2px 8px rgba(0,0,0,0.85)",
                    padding: "3px 8px"
                  };
                }

                return (
                  <div
                    key={layer.id}
                    onPointerDown={(e) => startOverlayDrag(e, "text", layer)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setSelectedOverlay({ type: "text", id: layer.id });
                      setActiveTab("text");
                      setTimeout(() => textEditorInputRef.current?.focus(), 40);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: "absolute",
                      left: `${layer.x ?? 50}%`,
                      top: `${layer.y ?? 50}%`,
                      transform: `translate(-50%, -50%) rotate(${layer.rotation || 0}deg) scale(${layer.scale || 1})`,
                      maxWidth: "84%",
                      cursor: "grab",
                      touchAction: "none",
                      zIndex: isSel ? 32 : 22,
                      outline: isSel ? "1.5px dashed rgba(255,255,255,0.9)" : "none",
                      outlineOffset: "4px",
                      borderRadius: "8px"
                    }}
                  >
                    <div
                      style={{
                        ...boxStyle,
                        fontFamily: fontMeta.family,
                        fontWeight: fontMeta.weight,
                        fontSize: "16px",
                        lineHeight: 1.24,
                        textAlign: "center",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word"
                      }}
                    >
                      {layer.text}
                    </div>
                    {isSel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteOverlay("text", layer.id);
                        }}
                        style={overlayDeleteDotStyle}
                        aria-label="Delete text"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}

            {/* Live Timed Captions Overlay */}
            {activeCaptionCue && (
              <div
                style={{
                  position: "absolute",
                  left: "8%",
                  right: "8%",
                  top: state.captionPosition === "top" ? "12%" : state.captionPosition === "center" ? "50%" : "auto",
                  bottom: state.captionPosition === "bottom" ? "10%" : "auto",
                  transform: state.captionPosition === "center" ? "translateY(-50%)" : "none",
                  display: "flex",
                  justifyContent: "center",
                  pointerEvents: "none",
                  zIndex: 25
                }}
              >
                <span
                  style={{
                    fontSize: "13px",
                    fontWeight: 800,
                    textAlign: "center",
                    lineHeight: 1.28,
                    padding: state.captionStyle === "classic" || state.captionStyle === "pop" ? "5px 11px" : "2px 6px",
                    borderRadius: "8px",
                    background:
                      state.captionStyle === "pop"
                        ? "#facc15"
                        : state.captionStyle === "classic"
                          ? "rgba(0,0,0,0.72)"
                          : "transparent",
                    color:
                      state.captionStyle === "pop"
                        ? "#111111"
                        : state.captionStyle === "cinema"
                          ? "#fef08a"
                          : "#ffffff",
                    textShadow:
                      state.captionStyle === "cinema" || state.captionStyle === "minimal"
                        ? "0 2px 6px rgba(0,0,0,0.95)"
                        : "none"
                  }}
                >
                  {activeCaptionCue.text}
                </span>
              </div>
            )}

            {/* Selected Music Pill Badge */}
            {hasMusic && !compareOriginal && (
              <div
                style={{
                  position: "absolute",
                  top: "10px",
                  left: "10px",
                  right: "10px",
                  display: "flex",
                  justifyContent: "center",
                  pointerEvents: "none",
                  zIndex: 18
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 10px",
                    borderRadius: "999px",
                    background: "rgba(9,9,11,0.72)",
                    border: "1px solid rgba(255,255,255,0.16)",
                    color: "#fafafa",
                    fontSize: "11px",
                    fontWeight: 600,
                    maxWidth: "90%"
                  }}
                >
                  <Music size={11} color="#f43f5e" style={{ flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {state.audio.title}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Transport Controls: Play/Pause, Scrubber, Mute */}
        {(isVideo || hasMusic) && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              onClick={togglePlayPause}
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "999px",
                border: "none",
                background: "#e4e4e7",
                color: "#09090b",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0
              }}
              aria-label={isPlaying ? "Pause preview" : "Play preview"}
            >
              {isPlaying ? <Pause size={15} fill="#09090b" /> : <Play size={15} fill="#09090b" style={{ marginLeft: "2px" }} />}
            </button>

            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "3px" }}>
              <input
                type="range"
                min={isVideo ? trimStart : 0}
                max={isVideo ? Math.max(trimStart + 0.5, trimEnd || srcDur || 1) : Number(state.photoDuration || 10)}
                step={0.1}
                value={Math.min(
                  isVideo ? Math.max(trimStart + 0.5, trimEnd || srcDur || 1) : Number(state.photoDuration || 10),
                  Math.max(isVideo ? trimStart : 0, currentTime)
                )}
                onChange={(e) => handleScrub(e.target.value)}
                style={{ width: "100%", accentColor: "#f43f5e", height: "4px", cursor: "pointer" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10.5px", color: "#a1a1aa", fontVariantNumeric: "tabular-nums" }}>
                <span>{formatClock(currentTime)}</span>
                <span>
                  {isVideo
                    ? `${formatClock(effectiveClipDuration)} clip${state.speed !== 1 ? ` · ${state.speed}×` : ""}`
                    : `${state.photoDuration}s photo reel`}
                </span>
              </div>
            </div>

            {isVideo && (
              <button
                type="button"
                onClick={() =>
                  commitState({
                    ...state,
                    audio: { ...state.audio, muteOriginal: !state.audio?.muteOriginal }
                  })
                }
                title={state.audio?.muteOriginal ? "Unmute video audio" : "Mute video audio"}
                style={miniIconBtnStyle(false, state.audio?.muteOriginal)}
              >
                {state.audio?.muteOriginal ? <VolumeX size={14} color="#f43f5e" /> : <Volume2 size={14} />}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ===================================================
          RIGHT / BOTTOM: INSTAGRAM STUDIO TOOL WORKSPACE
      =================================================== */}
      <div
        style={{
          background: "#111114",
          border: "1px solid #27272a",
          borderRadius: "16px",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden"
        }}
      >
        {/* 6-Tab Studio Dock */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(6, 1fr)",
            borderBottom: "1px solid #27272a",
            background: "#18181b"
          }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  stopTrackCatalogPreview();
                  setActiveTab(tab.id);
                }}
                style={{
                  position: "relative",
                  padding: "10px 4px",
                  border: "none",
                  borderBottom: active ? "2px solid #f43f5e" : "2px solid transparent",
                  background: active ? "rgba(244,63,94,0.08)" : "transparent",
                  color: active ? "#fafafa" : "#a1a1aa",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "4px",
                  fontSize: "10.5px",
                  fontWeight: active ? 700 : 600,
                  cursor: "pointer"
                }}
              >
                <Icon size={16} color={active ? "#f43f5e" : "#a1a1aa"} />
                <span>{tab.label}</span>
                {tab.dot && (
                  <span
                    style={{
                      position: "absolute",
                      top: "6px",
                      right: "18%",
                      width: "6px",
                      height: "6px",
                      borderRadius: "999px",
                      background: "#f43f5e"
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Active Tool Panel Body */}
        <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "12px", maxHeight: isDesktop ? "445px" : "none", overflowY: isDesktop ? "auto" : "visible" }}>
          {/* ---------- TAB 1: EDIT ---------- */}
          {activeTab === "edit" && (
            <>
              {/* Edit sub-tabs */}
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {[
                  ...(isVideo ? [{ id: "trim", label: "Trim & Speed" }] : []),
                  { id: "filters", label: "Filters" },
                  { id: "adjust", label: "Adjust" },
                  { id: "frame", label: "Crop & Rotate" }
                ].map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setEditSubTab(sub.id)}
                    style={subPillStyle(editSubTab === sub.id)}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {/* Sub-tab: Trim & Speed (Video) */}
              {editSubTab === "trim" && isVideo && (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={panelCardStyle}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                      <span style={sectionTitleStyle}><Scissors size={13} color="#f43f5e" /> Trim Video</span>
                      <span style={{ fontSize: "11.5px", color: "#e4e4e7", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                        {formatClock(trimStart)} → {formatClock(trimEnd)} ({formatClock(effectiveClipDuration)})
                      </span>
                    </div>

                    {srcDur > 0 ? (
                      <>
                        {/* Visual Trim Track */}
                        <div style={{ position: "relative", height: "10px", background: "#27272a", borderRadius: "999px", overflow: "hidden", marginBottom: "10px" }}>
                          <div
                            style={{
                              position: "absolute",
                              left: `${(trimStart / srcDur) * 100}%`,
                              width: `${Math.max(2, ((trimEnd - trimStart) / srcDur) * 100)}%`,
                              top: 0,
                              bottom: 0,
                              background: "linear-gradient(90deg, #e11d48, #fb7185)",
                              borderRadius: "999px"
                            }}
                          />
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                          <label style={sliderLabelStyle}>
                            <div style={sliderHeadStyle}><span>Start</span><span>{formatClock(trimStart)}</span></div>
                            <input
                              type="range"
                              min={0}
                              max={Math.max(0, trimEnd - 1)}
                              step={0.1}
                              value={trimStart}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                commitState({ ...state, trimStart: val }, { recordHistory: false });
                                handleScrub(val);
                              }}
                              style={{ width: "100%", accentColor: "#f43f5e" }}
                            />
                          </label>
                          <label style={sliderLabelStyle}>
                            <div style={sliderHeadStyle}><span>End</span><span>{formatClock(trimEnd)}</span></div>
                            <input
                              type="range"
                              min={Math.min(srcDur, trimStart + 1)}
                              max={srcDur}
                              step={0.1}
                              value={trimEnd}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                commitState({ ...state, trimEnd: val }, { recordHistory: false });
                              }}
                              style={{ width: "100%", accentColor: "#f43f5e" }}
                            />
                          </label>
                        </div>

                        {/* Quick Duration Clips */}
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                          {[15, 30, 60, 90]
                            .filter((sec) => sec < srcDur && sec <= maxDuration)
                            .map((sec) => (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => {
                                  const nextEnd = Math.min(srcDur, trimStart + sec);
                                  commitState({ ...state, trimEnd: Number(nextEnd.toFixed(1)) });
                                }}
                                style={chipBtnStyle}
                              >
                                {sec}s clip
                              </button>
                            ))}
                          <button
                            type="button"
                            onClick={() =>
                              commitState({
                                ...state,
                                trimStart: 0,
                                trimEnd: Math.min(srcDur, maxDuration || srcDur)
                              })
                            }
                            style={chipBtnStyle}
                          >
                            Full
                          </button>
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: "12px", color: "#71717a" }}>Loading video timeline…</div>
                    )}
                  </div>

                  {/* Playback Speed */}
                  <div style={panelCardStyle}>
                    <div style={{ ...sectionTitleStyle, marginBottom: "8px" }}>Playback Speed</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: "6px" }}>
                      {SPEED_OPTIONS.map((sp) => {
                        const active = Math.abs(Number(state.speed || 1) - sp) < 0.01;
                        return (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => commitState({ ...state, speed: sp })}
                            style={gridOptionBtnStyle(active)}
                          >
                            {sp}×
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cover Frame Selector (Posts & Admin) */}
                  {onCoverCaptured && (
                    <button
                      type="button"
                      onClick={handleCaptureCoverFrame}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: "10px",
                        border: "1px solid #3f3f46",
                        background: "#18181b",
                        color: "#fafafa",
                        fontSize: "12.5px",
                        fontWeight: 600,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "7px",
                        cursor: "pointer"
                      }}
                    >
                      <ImageIcon size={15} color="#f43f5e" />
                      <span>Use Current Frame ({formatClock(currentTime)}) as Cover</span>
                    </button>
                  )}
                </div>
              )}

              {/* Sub-tab: Filters */}
              {editSubTab === "filters" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
                    {STUDIO_FILTERS.map((f) => {
                      const active = (state.filterPreset || "none") === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => commitState({ ...state, filterPreset: f.id })}
                          style={{
                            padding: "6px",
                            borderRadius: "11px",
                            border: active ? "1.5px solid #f43f5e" : "1px solid #27272a",
                            background: active ? "rgba(244,63,94,0.12)" : "#18181b",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            gap: "5px"
                          }}
                        >
                          <div
                            style={{
                              width: "100%",
                              height: "36px",
                              borderRadius: "7px",
                              background: f.previewTint,
                              filter: f.css || "none",
                              border: "1px solid rgba(255,255,255,0.08)"
                            }}
                          />
                          <span style={{ fontSize: "11px", fontWeight: active ? 700 : 600, color: active ? "#fafafa" : "#a1a1aa" }}>
                            {f.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Photo Story Duration when music is selected */}
                  {!isVideo && hasMusic && (
                    <div style={panelCardStyle}>
                      <div style={{ ...sliderHeadStyle, marginBottom: "6px" }}>
                        <span style={sectionTitleStyle}>Photo Music Story Length</span>
                        <span style={{ color: "#f43f5e", fontWeight: 700 }}>{state.photoDuration || 10}s</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={20}
                        step={1}
                        value={state.photoDuration || 10}
                        onChange={(e) => commitState({ ...state, photoDuration: Number(e.target.value) }, { recordHistory: false })}
                        style={{ width: "100%", accentColor: "#f43f5e" }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tab: Fine Color Adjustments */}
              {editSubTab === "adjust" && (
                <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "10px" }}>
                  {[
                    { key: "brightness", label: "Brightness", min: -50, max: 50 },
                    { key: "contrast", label: "Contrast", min: -50, max: 50 },
                    { key: "saturation", label: "Saturation", min: -100, max: 100 },
                    { key: "warmth", label: "Warmth", min: -50, max: 50 },
                    { key: "vignette", label: "Vignette", min: 0, max: 100 }
                  ].map((s) => {
                    const val = Number(state.adjustments?.[s.key] || 0);
                    return (
                      <label key={s.key} style={sliderLabelStyle}>
                        <div style={sliderHeadStyle}>
                          <span>{s.label}</span>
                          <span style={{ color: val !== 0 ? "#f43f5e" : "#71717a", fontWeight: 700 }}>
                            {val > 0 ? `+${val}` : val}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          value={val}
                          onChange={(e) =>
                            commitState(
                              {
                                ...state,
                                adjustments: { ...state.adjustments, [s.key]: Number(e.target.value) }
                              },
                              { recordHistory: false }
                            )
                          }
                          style={{ width: "100%", accentColor: "#f43f5e" }}
                        />
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Sub-tab: Crop & Transform */}
              {editSubTab === "frame" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={panelCardStyle}>
                    <div style={{ ...sectionTitleStyle, marginBottom: "8px" }}>Aspect Ratio Crop</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "6px" }}>
                      {ASPECT_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => commitState({ ...state, aspect: opt.id })}
                          style={gridOptionBtnStyle((state.aspect || "original") === opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <button
                      type="button"
                      onClick={() => commitState({ ...state, rotate: (Number(state.rotate || 0) + 90) % 360 })}
                      style={actionCardBtnStyle(Number(state.rotate || 0) !== 0)}
                    >
                      <RotateCw size={15} />
                      <span>Rotate 90° {state.rotate ? `(${state.rotate}°)` : ""}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => commitState({ ...state, flipH: !state.flipH })}
                      style={actionCardBtnStyle(Boolean(state.flipH))}
                    >
                      <FlipHorizontal2 size={15} />
                      <span>{state.flipH ? "Flipped" : "Flip Horizontal"}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ---------- TAB 2: AUDIO (485+ Afrobeat Library + Mixer) ---------- */}
          {activeTab === "audio" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {/* Active Track Mixer */}
              {hasMusic && (
                <div
                  style={{
                    ...panelCardStyle,
                    borderColor: "rgba(244,63,94,0.45)",
                    background: "rgba(244,63,94,0.06)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "9px"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#fafafa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        🎵 {state.audio.title}
                      </div>
                      <div style={{ fontSize: "11px", color: "#a1a1aa" }}>
                        {state.audio.artist || "Afrobeat"} · Starts at {formatClock(state.audio.startSec || 0)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearMusicTrack}
                      style={{ ...miniPillBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.35)" }}
                    >
                      Remove
                    </button>
                  </div>

                  {/* Pick chorus / start offset */}
                  <label style={sliderLabelStyle}>
                    <div style={sliderHeadStyle}>
                      <span>Track Start Point (Chorus / Drop)</span>
                      <span style={{ color: "#f43f5e", fontWeight: 700 }}>{formatClock(state.audio.startSec || 0)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      step={1}
                      value={Number(state.audio.startSec || 0)}
                      onChange={(e) => {
                        const sec = Number(e.target.value);
                        commitState({ ...state, audio: { ...state.audio, startSec: sec } }, { recordHistory: false });
                        if (musicAudioRef.current) musicAudioRef.current.currentTime = sec;
                      }}
                      style={{ width: "100%", accentColor: "#f43f5e" }}
                    />
                  </label>

                  <label style={sliderLabelStyle}>
                    <div style={sliderHeadStyle}>
                      <span>Music Volume</span>
                      <span>{Math.round(Number(state.audio.musicVolume ?? 0.72) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1.2}
                      step={0.05}
                      value={Number(state.audio.musicVolume ?? 0.72)}
                      onChange={(e) =>
                        commitState(
                          { ...state, audio: { ...state.audio, musicVolume: Number(e.target.value) } },
                          { recordHistory: false }
                        )
                      }
                      style={{ width: "100%", accentColor: "#f43f5e" }}
                    />
                  </label>
                </div>
              )}

              {/* Original Video Volume Controls */}
              {isVideo && (
                <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={sectionTitleStyle}>Original Video Audio</span>
                    <button
                      type="button"
                      onClick={() =>
                        commitState({
                          ...state,
                          audio: { ...state.audio, muteOriginal: !state.audio?.muteOriginal }
                        })
                      }
                      style={subPillStyle(Boolean(state.audio?.muteOriginal))}
                    >
                      {state.audio?.muteOriginal ? "Muted" : "Mute Original"}
                    </button>
                  </div>
                  {!state.audio?.muteOriginal && (
                    <label style={sliderLabelStyle}>
                      <div style={sliderHeadStyle}>
                        <span>Original Volume</span>
                        <span>{Math.round(Number(state.audio?.originalVolume ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.3}
                        step={0.05}
                        value={Number(state.audio?.originalVolume ?? 1)}
                        onChange={(e) =>
                          commitState(
                            { ...state, audio: { ...state.audio, originalVolume: Number(e.target.value) } },
                            { recordHistory: false }
                          )
                        }
                        style={{ width: "100%", accentColor: "#e4e4e7" }}
                      />
                    </label>
                  )}
                </div>
              )}

              {/* Afrobeat Catalog Search */}
              <div style={{ position: "relative" }}>
                <Search size={14} color="#71717a" style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)" }} />
                <input
                  type="text"
                  value={audioSearch}
                  onChange={(e) => setAudioSearch(e.target.value)}
                  placeholder={`Search ${audioTotal > 0 ? `${audioTotal} ` : ""}Afrobeat tracks & artists…`}
                  style={{ ...studioInputStyle, paddingLeft: "32px" }}
                />
              </div>

              {/* Track List */}
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "230px", overflowY: "auto" }}>
                {audioLoading ? (
                  <div style={{ padding: "20px", textAlign: "center", color: "#a1a1aa", fontSize: "12px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                    <Loader2 size={14} className="spin" /> Loading Afrobeat library…
                  </div>
                ) : audioTracks.length === 0 ? (
                  <div style={{ padding: "18px", textAlign: "center", color: "#71717a", fontSize: "12px" }}>
                    No tracks matched "{audioSearch}".
                  </div>
                ) : (
                  audioTracks.map((tr) => {
                    const isSelected = state.audio?.trackId === tr.id;
                    const isPreview = previewingTrackId === tr.id;
                    return (
                      <div
                        key={tr.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "9px",
                          padding: "8px 10px",
                          borderRadius: "10px",
                          background: isSelected ? "rgba(244,63,94,0.12)" : "#18181b",
                          border: `1px solid ${isSelected ? "rgba(244,63,94,0.45)" : "#27272a"}`
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => togglePreviewCatalogTrack(tr)}
                          style={{
                            width: "30px",
                            height: "30px",
                            borderRadius: "999px",
                            border: "1px solid #3f3f46",
                            background: isPreview ? "#f43f5e" : "#27272a",
                            color: "#fff",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            flexShrink: 0
                          }}
                          aria-label={isPreview ? "Stop preview" : "Preview track"}
                        >
                          {isPreview ? <Pause size={12} fill="#fff" /> : <Play size={12} fill="#fff" style={{ marginLeft: "1px" }} />}
                        </button>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "12.5px", fontWeight: 600, color: "#fafafa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {tr.title}
                          </div>
                          <div style={{ fontSize: "11px", color: "#a1a1aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {tr.artist || "Afrobeat"}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => (isSelected ? clearMusicTrack() : selectMusicTrack(tr))}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "999px",
                            border: "none",
                            background: isSelected ? "#e4e4e7" : "#27272a",
                            color: isSelected ? "#09090b" : "#fafafa",
                            fontSize: "11px",
                            fontWeight: 700,
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            flexShrink: 0
                          }}
                        >
                          {isSelected ? <><Check size={11} /> Used</> : "Use"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ---------- TAB 3: TEXT OVERLAYS ---------- */}
          {activeTab === "text" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {/* Quick Add Text */}
              <div style={{ display: "flex", gap: "6px" }}>
                <input
                  type="text"
                  value={newTextInput}
                  onChange={(e) => setNewTextInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTextLayer();
                    }
                  }}
                  placeholder="Add bold text onto preview…"
                  style={{ ...studioInputStyle, flex: 1 }}
                />
                <button
                  type="button"
                  onClick={() => addTextLayer()}
                  style={primarySmallBtnStyle}
                >
                  <Plus size={14} /> Add
                </button>
              </div>

              {/* Layer Pills */}
              {(state.textLayers || []).length > 0 && (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {(state.textLayers || []).map((t, i) => {
                    const active = selectedOverlay?.type === "text" && selectedOverlay.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedOverlay({ type: "text", id: t.id })}
                        style={subPillStyle(active)}
                      >
                        Aa {i + 1}: {t.text.slice(0, 14)}{t.text.length > 14 ? "…" : ""}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Selected Text Inspector */}
              {selectedTextLayer ? (
                <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "10px" }}>
                  <textarea
                    ref={textEditorInputRef}
                    rows={2}
                    value={selectedTextLayer.text}
                    onChange={(e) => updateSelectedText({ text: e.target.value })}
                    placeholder="Edit text…"
                    style={{ ...studioInputStyle, resize: "none", fontFamily: "inherit" }}
                  />

                  {/* Fonts */}
                  <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
                    {TEXT_FONTS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => updateSelectedText({ font: f.id }, true)}
                        style={{ ...chipBtnStyle, fontFamily: f.family, borderColor: selectedTextLayer.font === f.id ? "#f43f5e" : "#3f3f46", color: selectedTextLayer.font === f.id ? "#fff" : "#a1a1aa" }}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {/* Backdrop Style */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "5px" }}>
                    {TEXT_BG_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSelectedText({ bgMode: m.id }, true)}
                        style={gridOptionBtnStyle(selectedTextLayer.bgMode === m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Color Swatches */}
                  <div style={{ display: "flex", gap: "7px", flexWrap: "wrap" }}>
                    {TEXT_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => updateSelectedText({ color: col }, true)}
                        style={{
                          width: "24px",
                          height: "24px",
                          borderRadius: "999px",
                          background: col,
                          border: selectedTextLayer.color === col ? "2.5px solid #f43f5e" : "1.5px solid rgba(255,255,255,0.28)",
                          cursor: "pointer"
                        }}
                        aria-label={`Color ${col}`}
                      />
                    ))}
                  </div>

                  {/* Size & Rotation */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <label style={sliderLabelStyle}>
                      <div style={sliderHeadStyle}><span>Size</span><span>{Math.round((selectedTextLayer.scale || 1) * 100)}%</span></div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.4}
                        step={0.05}
                        value={selectedTextLayer.scale || 1}
                        onChange={(e) => updateSelectedText({ scale: Number(e.target.value) })}
                        style={{ width: "100%", accentColor: "#f43f5e" }}
                      />
                    </label>
                    <label style={sliderLabelStyle}>
                      <div style={sliderHeadStyle}><span>Rotate</span><span>{selectedTextLayer.rotation || 0}°</span></div>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={selectedTextLayer.rotation || 0}
                        onChange={(e) => updateSelectedText({ rotation: Number(e.target.value) })}
                        style={{ width: "100%", accentColor: "#f43f5e" }}
                      />
                    </label>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                    <button type="button" onClick={duplicateSelectedText} style={chipBtnStyle}>
                      <Copy size={12} /> Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteOverlay("text", selectedTextLayer.id)}
                      style={{ ...chipBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.35)" }}
                    >
                      <Trash2 size={12} /> Remove Text
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: "12px", color: "#71717a", padding: "8px 4px" }}>
                  Tip: Add text above, then drag it anywhere on the preview stage. Center guides snap automatically.
                </div>
              )}
            </div>
          )}

          {/* ---------- TAB 4: TIMED CAPTIONS + AI CAPTION ASSIST ---------- */}
          {activeTab === "captions" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {/* AI Caption Assist for Post/Story Caption */}
              {onCaptionChange && (
                <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={sectionTitleStyle}>
                    <Wand2 size={13} color="#f43f5e" /> AI Caption Assist
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
                    {[
                      { id: "polish", label: "✨ Polish" },
                      { id: "hype", label: "🔥 Hype" },
                      { id: "short", label: "⚡ Short" },
                      { id: "flirty", label: "😉 Playful" }
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        disabled={Boolean(aiLoadingMode)}
                        onClick={() => handleAiCaption(m.id)}
                        style={{
                          ...gridOptionBtnStyle(aiLoadingMode === m.id),
                          padding: "7px 4px"
                        }}
                      >
                        {aiLoadingMode === m.id ? <Loader2 size={12} className="spin" /> : m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Timed On-Video Subtitles */}
              <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "9px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                  <span style={sectionTitleStyle}><Captions size={13} color="#f43f5e" /> On-Video Timed Captions</span>
                  <div style={{ display: "flex", gap: "5px" }}>
                    <button type="button" onClick={autoSplitCaptionToCues} style={chipBtnStyle}>
                      <Sparkles size={11} /> Auto-Split Caption
                    </button>
                    <button type="button" onClick={addCaptionCue} style={primarySmallBtnStyle}>
                      <Plus size={12} /> Add Cue
                    </button>
                  </div>
                </div>

                {/* Style & Position */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "5px" }}>
                  {CAPTION_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => commitState({ ...state, captionStyle: st.id })}
                      style={gridOptionBtnStyle((state.captionStyle || "classic") === st.id)}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "5px" }}>
                  {["top", "center", "bottom"].map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => commitState({ ...state, captionPosition: pos })}
                      style={gridOptionBtnStyle((state.captionPosition || "bottom") === pos)}
                    >
                      {pos.charAt(0).toUpperCase() + pos.slice(1)}
                    </button>
                  ))}
                </div>

                {/* Cue List */}
                {(state.captions || []).length === 0 ? (
                  <div style={{ fontSize: "12px", color: "#71717a", padding: "6px 2px" }}>
                    No timed captions yet. Tap <strong>Add Cue</strong> or <strong>Auto-Split Caption</strong> to burn crisp Instagram-style subtitles right onto your video.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "180px", overflowY: "auto" }}>
                    {(state.captions || []).map((cue) => (
                      <div
                        key={cue.id}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "5px",
                          padding: "8px",
                          borderRadius: "9px",
                          background: "#09090b",
                          border: "1px solid #27272a"
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            value={cue.start}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              commitState(
                                {
                                  ...state,
                                  captions: state.captions.map((c) => (c.id === cue.id ? { ...c, start: val } : c))
                                },
                                { recordHistory: false }
                              );
                            }}
                            style={{ ...studioInputStyle, width: "64px", padding: "4px 6px", fontSize: "11px" }}
                            title="Start seconds"
                          />
                          <span style={{ fontSize: "11px", color: "#71717a" }}>→</span>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={cue.end}
                            onChange={(e) => {
                              const val = Math.max(Number(cue.start || 0) + 0.3, Number(e.target.value) || 1);
                              commitState(
                                {
                                  ...state,
                                  captions: state.captions.map((c) => (c.id === cue.id ? { ...c, end: val } : c))
                                },
                                { recordHistory: false }
                              );
                            }}
                            style={{ ...studioInputStyle, width: "64px", padding: "4px 6px", fontSize: "11px" }}
                            title="End seconds"
                          />
                          <span style={{ fontSize: "10.5px", color: "#71717a", flex: 1 }}>sec</span>
                          <button
                            type="button"
                            onClick={() =>
                              commitState({
                                ...state,
                                captions: state.captions.filter((c) => c.id !== cue.id)
                              })
                            }
                            style={{ ...miniIconBtnStyle(false), width: "26px", height: "26px", color: "#fca5a5" }}
                            aria-label="Delete caption cue"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={cue.text}
                          onChange={(e) =>
                            commitState(
                              {
                                ...state,
                                captions: state.captions.map((c) => (c.id === cue.id ? { ...c, text: e.target.value } : c))
                              },
                              { recordHistory: false }
                            )
                          }
                          placeholder="Subtitle text…"
                          style={{ ...studioInputStyle, padding: "6px 9px", fontSize: "12px" }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---------- TAB 5: STICKERS ---------- */}
          {activeTab === "stickers" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {/* Custom text input for Mention / Location / Hashtag */}
              <input
                type="text"
                value={stickerTextInput}
                onChange={(e) => setStickerTextInput(e.target.value)}
                placeholder="Optional custom handle, city, or hashtag…"
                style={studioInputStyle}
              />

              {/* Interactive Social Stickers */}
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <button type="button" onClick={() => addSticker("mention")} style={stickerPresetBtnStyle("linear-gradient(90deg, #f97316, #ec4899)")}>
                  @ Mention
                </button>
                <button type="button" onClick={() => addSticker("location")} style={stickerPresetBtnStyle("#f4f4f5", "#09090b")}>
                  📍 Location
                </button>
                <button type="button" onClick={() => addSticker("hashtag")} style={stickerPresetBtnStyle("#0f172a", "#38bdf8")}>
                  # Hashtag
                </button>
                <button type="button" onClick={() => addSticker("vip")} style={stickerPresetBtnStyle("linear-gradient(90deg, #e11d48, #f43f5e)")}>
                  💎 VIP Drop
                </button>
                <button type="button" onClick={() => addSticker("exclusive")} style={stickerPresetBtnStyle("#27272a")}>
                  🔥 New Drop
                </button>
                <button type="button" onClick={() => addSticker("time")} style={stickerPresetBtnStyle("#27272a")}>
                  🕒 Time
                </button>
                <button type="button" onClick={() => addSticker("music")} style={stickerPresetBtnStyle("#18181b", "#fda4af")}>
                  🎵 Music
                </button>
              </div>

              {/* Emoji Grid */}
              <div style={panelCardStyle}>
                <div style={{ ...sectionTitleStyle, marginBottom: "8px" }}>Tap Emoji to Place</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: "4px" }}>
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => addSticker("emoji", "", em)}
                      style={{
                        height: "34px",
                        borderRadius: "8px",
                        border: "1px solid #27272a",
                        background: "#09090b",
                        fontSize: "19px",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              {/* Selected Sticker Scale / Rotate */}
              {selectedStickerItem && (
                <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={sectionTitleStyle}>Selected Sticker</span>
                    <button
                      type="button"
                      onClick={() => deleteOverlay("sticker", selectedStickerItem.id)}
                      style={{ ...chipBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.35)" }}
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <label style={sliderLabelStyle}>
                      <div style={sliderHeadStyle}><span>Scale</span><span>{Math.round((selectedStickerItem.scale || 1) * 100)}%</span></div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.4}
                        step={0.05}
                        value={selectedStickerItem.scale || 1}
                        onChange={(e) => updateSelectedSticker({ scale: Number(e.target.value) })}
                        style={{ width: "100%", accentColor: "#f43f5e" }}
                      />
                    </label>
                    <label style={sliderLabelStyle}>
                      <div style={sliderHeadStyle}><span>Rotate</span><span>{selectedStickerItem.rotation || 0}°</span></div>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={selectedStickerItem.rotation || 0}
                        onChange={(e) => updateSelectedSticker({ rotation: Number(e.target.value) })}
                        style={{ width: "100%", accentColor: "#f43f5e" }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------- TAB 6: SAVE (DRAFTS & DEVICE EXPORT) ---------- */}
          {activeTab === "save" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {onSaveDraft && (
                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={handleTriggerSaveDraft}
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    borderRadius: "12px",
                    border: "1px solid #3f3f46",
                    background: "#e4e4e7",
                    color: "#09090b",
                    fontSize: "13px",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    cursor: savingDraft ? "not-allowed" : "pointer"
                  }}
                >
                  {savingDraft ? <Loader2 size={15} className="spin" /> : <Bookmark size={15} />}
                  <span>{savingDraft ? "Saving Draft…" : "Save to Drafts (Resume Later)"}</span>
                </button>
              )}

              <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={sectionTitleStyle}>
                  <Download size={13} color="#f43f5e" /> Save to Device
                </div>
                {!isVideo ? (
                  <button
                    type="button"
                    disabled={savingToDevice}
                    onClick={() => handleSaveToDevice("baked")}
                    style={actionCardBtnStyle(false)}
                  >
                    {savingToDevice ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                    <span>Download Edited Photo (.jpg)</span>
                  </button>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <button
                      type="button"
                      disabled={savingToDevice}
                      onClick={() => handleSaveToDevice("snapshot")}
                      style={actionCardBtnStyle(false)}
                    >
                      <ImageIcon size={14} />
                      <span>Save Edited Frame</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingToDevice}
                      onClick={() => handleSaveToDevice("video")}
                      style={actionCardBtnStyle(false)}
                    >
                      <Download size={14} />
                      <span>Save Video Copy</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Active Edits Summary */}
              <div style={panelCardStyle}>
                <div style={{ ...sectionTitleStyle, marginBottom: "6px" }}>Active Studio Effects</div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontSize: "11px" }}>
                  {!hasEdits ? (
                    <span style={{ color: "#71717a" }}>Original media (zero re-encode fast upload!)</span>
                  ) : (
                    <>
                      {state.filterPreset !== "none" && <span style={summaryTagStyle}>Filter: {state.filterPreset}</span>}
                      {state.aspect !== "original" && <span style={summaryTagStyle}>Crop: {state.aspect}</span>}
                      {state.rotate !== 0 && <span style={summaryTagStyle}>Rotate: {state.rotate}°</span>}
                      {state.flipH && <span style={summaryTagStyle}>Flipped</span>}
                      {isVideo && state.speed !== 1 && <span style={summaryTagStyle}>Speed: {state.speed}×</span>}
                      {hasMusic && <span style={summaryTagStyle}>🎵 {state.audio.title}</span>}
                      {(state.textLayers?.length || 0) > 0 && <span style={summaryTagStyle}>{state.textLayers.length} Text</span>}
                      {(state.stickers?.length || 0) > 0 && <span style={summaryTagStyle}>{state.stickers.length} Stickers</span>}
                      {(state.captions?.length || 0) > 0 && <span style={summaryTagStyle}>{state.captions.length} Captions</span>}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const miniIconBtnStyle = (disabled = false, highlighted = false) => ({
  width: "30px",
  height: "30px",
  borderRadius: "8px",
  border: `1px solid ${highlighted ? "rgba(244,63,94,0.45)" : "#27272a"}`,
  background: highlighted ? "rgba(244,63,94,0.14)" : "#18181b",
  color: disabled ? "#52525b" : "#e4e4e7",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.5 : 1
});

const miniPillBtnStyle = {
  height: "28px",
  padding: "0 9px",
  borderRadius: "999px",
  border: "1px solid #27272a",
  background: "#18181b",
  color: "#d4d4d8",
  fontSize: "11px",
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  cursor: "pointer"
};

const overlayDeleteDotStyle = {
  position: "absolute",
  top: "-10px",
  right: "-10px",
  width: "20px",
  height: "20px",
  borderRadius: "999px",
  border: "1.5px solid #09090b",
  background: "#f43f5e",
  color: "#fff",
  fontSize: "13px",
  fontWeight: 800,
  lineHeight: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const panelCardStyle = {
  background: "#18181b",
  border: "1px solid #27272a",
  borderRadius: "12px",
  padding: "10px 11px"
};

const sectionTitleStyle = {
  fontSize: "11.5px",
  fontWeight: 700,
  color: "#e4e4e7",
  display: "inline-flex",
  alignItems: "center",
  gap: "5px"
};

const subPillStyle = (active) => ({
  padding: "5px 11px",
  borderRadius: "999px",
  border: `1px solid ${active ? "#f43f5e" : "#27272a"}`,
  background: active ? "rgba(244,63,94,0.14)" : "#18181b",
  color: active ? "#fafafa" : "#a1a1aa",
  fontSize: "11.5px",
  fontWeight: 600,
  cursor: "pointer"
});

const gridOptionBtnStyle = (active) => ({
  padding: "7px 5px",
  borderRadius: "8px",
  border: `1px solid ${active ? "#f43f5e" : "#27272a"}`,
  background: active ? "rgba(244,63,94,0.16)" : "#09090b",
  color: active ? "#fafafa" : "#a1a1aa",
  fontSize: "11.5px",
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "4px"
});

const chipBtnStyle = {
  padding: "5px 9px",
  borderRadius: "999px",
  border: "1px solid #3f3f46",
  background: "#09090b",
  color: "#d4d4d8",
  fontSize: "11px",
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  cursor: "pointer"
};

const primarySmallBtnStyle = {
  padding: "6px 11px",
  borderRadius: "9px",
  border: "none",
  background: "#e4e4e7",
  color: "#09090b",
  fontSize: "11.5px",
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  cursor: "pointer",
  flexShrink: 0
};

const actionCardBtnStyle = (active) => ({
  padding: "9px 10px",
  borderRadius: "10px",
  border: `1px solid ${active ? "#f43f5e" : "#3f3f46"}`,
  background: active ? "rgba(244,63,94,0.14)" : "#18181b",
  color: "#fafafa",
  fontSize: "12px",
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  cursor: "pointer"
});

const studioInputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "8px 11px",
  borderRadius: "10px",
  border: "1px solid #3f3f46",
  background: "#09090b",
  color: "#fafafa",
  fontSize: "12.5px",
  outline: "none"
};

const sliderLabelStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  fontSize: "11.5px",
  color: "#d4d4d8"
};

const sliderHeadStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: "11.5px",
  color: "#a1a1aa"
};

const stickerPresetBtnStyle = (bg, color = "#ffffff") => ({
  padding: "6px 11px",
  borderRadius: "999px",
  border: "1px solid rgba(255,255,255,0.16)",
  background: bg,
  color,
  fontSize: "11.5px",
  fontWeight: 700,
  cursor: "pointer"
});

const summaryTagStyle = {
  padding: "3px 8px",
  borderRadius: "999px",
  background: "#27272a",
  color: "#e4e4e7",
  fontWeight: 600
};
