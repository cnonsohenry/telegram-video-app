/* =======================================================
   Frontend Component: Fullscreen Instagram-Style Media Studio
   Features: Edge-to-Edge Live Preview, Vertical Top-Right Tool
   Rail (Music, Text, Stickers, Captions, Filters, Edit, Save),
   Slide-Up Glass Sub-Modals, Direct Drag Overlays & Live Audio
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
  Wand2,
  X,
  ArrowLeft,
  ChevronDown,
  Sliders
} from "lucide-react";
import { APP_CONFIG } from "../config";
import StudioDraftsSheet from "./StudioDraftsSheet";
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
  draftsList = [],
  onSelectDraft,
  onDeleteDraft,
  onDurationReady,
  onClose,
  onReplaceMedia,
  topCenterSlot = null,
  bottomBarSlot = null,
  externalSheetOpen = false,
  creatorUsername = "",
  category = "community",
  maxDuration = 3600,
  showToast
}) {
  // Active Instagram-style sub-modal: null | "audio" | "text" | "stickers" | "captions" | "filters" | "edit" | "save"
  const [activeSheet, setActiveSheet] = useState(null);
  const [railExpanded, setRailExpanded] = useState(false);
  const [filterSubMode, setFilterSubMode] = useState("presets"); // "presets" | "adjust"
  const [isPlaying, setIsPlaying] = useState(mediaType === "video");
  const [currentTime, setCurrentTime] = useState(0);
  const [naturalDims, setNaturalDims] = useState({ width: 1080, height: 1920 });
  const [compareOriginal, setCompareOriginal] = useState(false);

  // Selection & Drag state on fullscreen stage
  const [selectedOverlay, setSelectedOverlay] = useState(null); // { type: 'text'|'sticker', id }
  const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const dragRef = useRef(null);

  // Undo / Redo history
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  // Audio library state
  const [audioSearch, setAudioSearch] = useState("");
  const [audioTracks, setAudioTracks] = useState([]);
  const [audioTotal, setAudioTotal] = useState(0);
  const [audioLoading, setAudioLoading] = useState(false);
  const [previewingTrackId, setPreviewingTrackId] = useState("");

  // Text / Sticker / AI / Save state
  const [newTextInput, setNewTextInput] = useState("");
  const [stickerTextInput, setStickerTextInput] = useState("");
  const [aiLoadingMode, setAiLoadingMode] = useState("");
  const [savingToDevice, setSavingToDevice] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : false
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
  const anySubModalOpen = Boolean(activeSheet || externalSheetOpen);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Auto-play muted/loop preview smoothly on load like Instagram Reels/Stories
  useEffect(() => {
    if (!isVideo || !previewUrl) return;
    const vid = videoRef.current;
    if (!vid) return;
    vid.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  }, [isVideo, previewUrl]);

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
    showToast?.("All edits cleared", "info");
  };

  // Load Afrobeat audio catalog when Audio sub-modal opens
  useEffect(() => {
    if (activeSheet !== "audio") return;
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
  }, [activeSheet, audioSearch]);

  useEffect(() => {
    return () => {
      try {
        musicAudioRef.current?.pause();
        previewTrackAudioRef.current?.pause();
      } catch (_) {}
      if (photoTimerRef.current) clearInterval(photoTimerRef.current);
    };
  }, []);

  // Sync video speed & volume settings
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

  const closeSheet = useCallback(() => {
    stopTrackCatalogPreview();
    setActiveSheet(null);
  }, [stopTrackCatalogPreview]);

  // Desktop Escape key gently collapses sheet, rail, or exits studio
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (activeSheet) {
        closeSheet();
      } else if (railExpanded) {
        setRailExpanded(false);
      } else if (onClose) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSheet, railExpanded, closeSheet, onClose]);

  const openSheet = useCallback((sheetId) => {
    stopTrackCatalogPreview();
    setRailExpanded(false);
    setActiveSheet((prev) => (prev === sheetId ? null : sheetId));
  }, [stopTrackCatalogPreview]);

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
    } else if (hasMusic) {
      if (isPlaying) {
        musicAudioRef.current?.pause();
        setIsPlaying(false);
      } else {
        if (musicAudioRef.current) {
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

  // Dragging Text & Sticker overlays smoothly across fullscreen preview
  const startOverlayDrag = (e, type, item) => {
    e.stopPropagation();
    setSelectedOverlay({ type, id: item.id });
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
      rectH: rect.height
    };
  };

  const moveOverlayDrag = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dxPct = ((e.clientX - drag.startClientX) / drag.rectW) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / drag.rectH) * 100;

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
    const text = (initialText || newTextInput || "Tap to edit").trim();
    const id = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextLayer = {
      id,
      text,
      x: 50,
      y: Math.min(72, 34 + (state.textLayers?.length || 0) * 10),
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
      x: Math.min(84, Number(cur.x || 50) + 4),
      y: Math.min(82, Number(cur.y || 50) + 6)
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
      text = state.audio?.title ? `🎵 ${state.audio.title}` : "🎵 Afrobeat Vibes";
    }

    const nextSticker = {
      id,
      kind,
      text,
      emoji: kind === "emoji" ? emoji : "",
      x: 50,
      y: Math.min(72, 30 + ((state.stickers?.length || 0) % 5) * 9),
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

  // Audio catalog preview & select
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
    showToast?.(`Added: ${track.title}`, "success");
    // Auto-start music preview for photo stories so creator immediately hears the vibe
    if (!isVideo) {
      setTimeout(() => {
        if (musicAudioRef.current) {
          musicAudioRef.current.currentTime = 0;
          musicAudioRef.current.play().catch(() => {});
          setIsPlaying(true);
        }
      }, 80);
    }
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
      text: "Type caption..."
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
    showToast?.(`Created ${cues.length} timed captions`, "success");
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
        showToast?.("Caption polished with AI ✨", "success");
      } else {
        showToast?.(data.error || "Could not polish caption right now.", "error");
      }
    } catch {
      showToast?.("Network error contacting AI caption helper.", "error");
    } finally {
      setAiLoadingMode("");
    }
  };

  // Capture Cover Frame
  const handleCaptureCoverFrame = async () => {
    if (!isVideo || !videoRef.current) return;
    const blob = await captureEditedVideoFrameBlob({
      videoEl: videoRef.current,
      studioState: state,
      maxWidth: 720,
      maxHeight: 1280
    });
    if (!blob) {
      showToast?.("Scrub video first to capture a cover frame.", "info");
      return;
    }
    const coverTimeRel = Math.max(0, currentTime - Number(state.trimStart || 0));
    commitState({ ...state, coverTime: Number(coverTimeRel.toFixed(2)) }, { recordHistory: false });
    onCoverCaptured?.(blob, URL.createObjectURL(blob));
    showToast?.(`Cover frame set (${formatClock(currentTime)})`, "success");
  };

  // Save Draft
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
    closeSheet();
  };

  // Save to Device
  const handleSaveToDevice = async (variant = "baked") => {
    if (!file) return;
    setSavingToDevice(true);
    try {
      const base = (file.name || "media").replace(/\.[^.]+$/, "");
      if (!isVideo) {
        const baked = await bakeEditedPhotoToFile({ imageFile: file, studioState: state });
        triggerBlobDownload(baked, `${base}_studio.jpg`);
        showToast?.("Edited photo saved to device!", "success");
      } else if (variant === "snapshot" && videoRef.current) {
        const snap = await captureEditedVideoFrameBlob({
          videoEl: videoRef.current,
          studioState: state,
          maxWidth: 1080,
          maxHeight: 1920,
          quality: 0.92
        });
        if (!snap) throw new Error("Frame not ready.");
        triggerBlobDownload(snap, `${base}_frame.jpg`);
        showToast?.("Edited frame saved to device!", "success");
      } else {
        triggerBlobDownload(file, file.name || `${base}.mp4`);
        showToast?.("Video saved to device!", "success");
      }
    } catch (err) {
      showToast?.(err?.message || "Could not save media.", "error");
    } finally {
      setSavingToDevice(false);
    }
  };

  // Derived visual preview styles
  const liveCssFilter = compareOriginal
    ? "none"
    : buildCssFilterString(state.filterPreset, state.adjustments);
  const liveVignette = compareOriginal
    ? 0
    : getEffectiveVignette(state.filterPreset, state.adjustments);
  const liveTransform = compareOriginal
    ? "none"
    : `rotate(${Number(state.rotate || 0)}deg) scaleX(${state.flipH ? -1 : 1})`;

  const isPortraitMedia = (naturalDims.height || 1920) >= (naturalDims.width || 1080);

  // Compute exact fullscreen media frame box so overlays align 1:1 with exported PNG
  const stageBoxStyle = useMemo(() => {
    const aspectChoice = state.aspect || "original";
    if (aspectChoice === "9:16") {
      return { aspectRatio: "9 / 16", height: "100%", maxWidth: "100%", width: !isDesktop ? "100%" : "auto" };
    }
    if (aspectChoice === "4:5") {
      return { aspectRatio: "4 / 5", maxHeight: "100%", maxWidth: "100%", width: !isDesktop ? "100%" : "auto", height: isDesktop ? "94%" : "auto" };
    }
    if (aspectChoice === "1:1") {
      return { aspectRatio: "1 / 1", maxHeight: "94%", maxWidth: "100%", width: !isDesktop ? "100%" : "auto", height: isDesktop ? "88%" : "auto" };
    }
    if (aspectChoice === "16:9") {
      return { aspectRatio: "16 / 9", width: "100%", maxHeight: "100%" };
    }
    // Original aspect: edge-to-edge full height on mobile for portrait media, crisp centered full-height on desktop
    if (!isDesktop && isPortraitMedia) {
      return { width: "100%", height: "100%" };
    }
    const ratio = (naturalDims.width || 9) / (naturalDims.height || 16);
    if (ratio >= 1) {
      return { aspectRatio: `${ratio.toFixed(4)}`, width: "100%", maxHeight: "100%" };
    }
    return { aspectRatio: `${ratio.toFixed(4)}`, height: "100%", maxWidth: "100%" };
  }, [state.aspect, isDesktop, isPortraitMedia, naturalDims]);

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

  const srcDur = Number(state.sourceDuration || 0);
  const trimStart = Number(state.trimStart || 0);
  const trimEnd = Number(state.trimEnd || srcDur || 0);

  const filterActive =
    (state.filterPreset && state.filterPreset !== "none") ||
    Math.abs(Number(state.adjustments?.brightness || 0)) >= 2 ||
    Math.abs(Number(state.adjustments?.contrast || 0)) >= 2 ||
    Math.abs(Number(state.adjustments?.saturation || 0)) >= 2 ||
    Math.abs(Number(state.adjustments?.warmth || 0)) >= 2 ||
    Math.abs(Number(state.adjustments?.vignette || 0)) >= 2;

  const editActive =
    state.rotate !== 0 ||
    state.flipH ||
    (state.aspect && state.aspect !== "original") ||
    (isVideo && (Math.abs(Number(state.speed || 1) - 1) >= 0.04 || trimStart > 0.15 || (srcDur > 0 && trimEnd < srcDur - 0.2)));

  // Vertical Top-Right Instagram Tool Rail items (first 5 icon-only by default, expand down for rest + left labels)
  const railTools = [
    { id: "audio", label: "Music", icon: Music, active: hasMusic || Boolean(state.audio?.muteOriginal) },
    { id: "text", label: "Text", icon: Type, active: (state.textLayers?.length || 0) > 0 },
    { id: "stickers", label: "Stickers", icon: Smile, active: (state.stickers?.length || 0) > 0 },
    { id: "captions", label: "Captions", icon: Captions, active: (state.captions?.length || 0) > 0 },
    { id: "filters", label: "Filters", icon: Sparkles, active: filterActive },
    { id: "edit", label: "Edit", icon: Scissors, active: editActive },
    { id: "save", label: "Save", icon: Download, active: false }
  ];
  const visibleRailTools = railExpanded ? railTools : railTools.slice(0, 5);
  const hasCollapsedActiveTool = !railExpanded && railTools.slice(5).some((t) => t.active);
  const handleBackToGallery = onReplaceMedia || onClose;

  const sheetTitleMap = {
    audio: { title: "Music & Audio", icon: Music },
    text: { title: "Text Overlay", icon: Type },
    stickers: { title: "Stickers & Emojis", icon: Smile },
    captions: { title: "Captions & AI Assist", icon: Captions },
    filters: { title: "Filters & Color", icon: Sparkles },
    edit: { title: isVideo ? "Trim, Speed & Frame" : "Crop & Frame", icon: Scissors },
    save: { title: "Save & Drafts", icon: Bookmark }
  };

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        backgroundColor: "#09090b",
        overflow: "hidden",
        userSelect: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
      }}
      onClick={() => {
        if (activeSheet) {
          closeSheet();
        } else if (railExpanded) {
          setRailExpanded(false);
        } else {
          setSelectedOverlay(null);
        }
      }}
    >
      {/* Hidden synced Afrobeat audio players */}
      <audio
        ref={musicAudioRef}
        src={hasMusic ? `${APP_CONFIG.apiUrl}/api/creator/studio/audio/${encodeURIComponent(state.audio.trackId)}/stream` : undefined}
        loop
        preload="auto"
        style={{ display: "none" }}
      />
      <audio ref={previewTrackAudioRef} onEnded={() => setPreviewingTrackId("")} style={{ display: "none" }} />

      {/* ===================================================
          1. FULLSCREEN EDGE-TO-EDGE MEDIA PREVIEW CANVAS
      =================================================== */}
      <div
        ref={stageFrameRef}
        onPointerMove={moveOverlayDrag}
        onPointerUp={endOverlayDrag}
        onPointerCancel={endOverlayDrag}
        style={{
          position: "relative",
          ...stageBoxStyle,
          overflow: "hidden",
          backgroundColor: "#000000",
          touchAction: "none",
          transition: "transform 0.22s ease"
        }}
      >
        {isVideo ? (
          <video
            ref={videoRef}
            src={previewUrl}
            playsInline
            loop
            onLoadedMetadata={handleVideoLoadedMetadata}
            onTimeUpdate={handleVideoTimeUpdate}
            onClick={(e) => {
              e.stopPropagation();
              if (activeSheet) {
                closeSheet();
                return;
              }
              if (railExpanded) {
                setRailExpanded(false);
                return;
              }
              setSelectedOverlay(null);
              togglePlayPause();
            }}
            style={{
              width: "100%",
              height: "100%",
              objectFit: state.aspect !== "original" || (!isDesktop && isPortraitMedia) ? "cover" : "contain",
              display: "block",
              filter: liveCssFilter,
              transform: liveTransform,
              transition: "filter 0.14s ease"
            }}
          />
        ) : (
          <img
            src={previewUrl}
            alt="Fullscreen studio preview"
            onLoad={handleImageLoad}
            draggable={false}
            onClick={(e) => {
              e.stopPropagation();
              if (activeSheet) {
                closeSheet();
              } else if (railExpanded) {
                setRailExpanded(false);
              } else {
                setSelectedOverlay(null);
                if (hasMusic) togglePlayPause();
              }
            }}
            style={{
              width: "100%",
              height: "100%",
              objectFit: state.aspect !== "original" || (!isDesktop && isPortraitMedia) ? "cover" : "contain",
              display: "block",
              filter: liveCssFilter,
              transform: liveTransform,
              transition: "filter 0.14s ease"
            }}
          />
        )}

        {/* Live Vignette */}
        {liveVignette > 0.02 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              background: `radial-gradient(circle, rgba(0,0,0,0) 36%, rgba(0,0,0,${liveVignette.toFixed(2)}) 100%)`
            }}
          />
        )}

        {/* Center Paused Play Indicator */}
        {isVideo && !isPlaying && !anySubModalOpen && (
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              width: "64px",
              height: "64px",
              borderRadius: "50%",
              background: "rgba(9,9,11,0.56)",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
              border: "1px solid rgba(255,255,255,0.2)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              zIndex: 15
            }}
          >
            <Play size={28} fill="#ffffff" color="#ffffff" style={{ marginLeft: "3px" }} />
          </div>
        )}

        {/* Center Snap Crosshair Guides */}
        {snapGuides.x && (
          <div style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: "1.5px", background: "rgba(56,189,248,0.9)", pointerEvents: "none", zIndex: 34 }} />
        )}
        {snapGuides.y && (
          <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: "1.5px", background: "rgba(56,189,248,0.9)", pointerEvents: "none", zIndex: 34 }} />
        )}

        {/* Draggable Sticker Layers */}
        {!compareOriginal &&
          (state.stickers || []).map((st) => {
            const isSel = selectedOverlay?.type === "sticker" && selectedOverlay.id === st.id;
            return (
              <div
                key={st.id}
                onPointerDown={(e) => startOverlayDrag(e, "sticker", st)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setSelectedOverlay({ type: "sticker", id: st.id });
                  openSheet("stickers");
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: "absolute",
                  left: `${st.x ?? 50}%`,
                  top: `${st.y ?? 45}%`,
                  transform: `translate(-50%, -50%) rotate(${st.rotation || 0}deg) scale(${st.scale || 1})`,
                  cursor: "grab",
                  touchAction: "none",
                  zIndex: isSel ? 28 : 20,
                  borderRadius: "999px",
                  outline: isSel ? "1.5px dashed rgba(255,255,255,0.9)" : "none",
                  outlineOffset: "5px"
                }}
              >
                {st.kind === "emoji" ? (
                  <span style={{ fontSize: "48px", lineHeight: 1, filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.45))" }}>
                    {st.emoji || "🔥"}
                  </span>
                ) : (
                  <span
                    style={{
                      ...getStickerDisplayStyle(st.kind),
                      display: "inline-flex",
                      alignItems: "center",
                      padding: "7px 15px",
                      borderRadius: "999px",
                      fontSize: "14px",
                      fontWeight: 800,
                      whiteSpace: "nowrap",
                      boxShadow: "0 6px 18px rgba(0,0,0,0.4)"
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
            let boxStyle = { color: col, background: "transparent", padding: "4px 10px" };
            if (bgMode === "solid") {
              boxStyle = {
                background: col.toLowerCase() === "#ffffff" ? "rgba(9,9,11,0.88)" : col,
                color: col.toLowerCase() === "#ffffff" || col.toLowerCase() === "#111111" ? "#ffffff" : "#09090b",
                padding: "7px 14px",
                borderRadius: "10px"
              };
            } else if (bgMode === "frosted") {
              boxStyle = {
                background: "rgba(24,24,27,0.62)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "1px solid rgba(255,255,255,0.22)",
                color: col,
                padding: "7px 14px",
                borderRadius: "10px"
              };
            } else if (bgMode === "outline") {
              boxStyle = {
                color: col,
                textShadow: "-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000",
                padding: "4px 10px"
              };
            } else {
              boxStyle = {
                color: col,
                textShadow: layer.font === "neon" ? `0 0 14px ${col}, 0 0 28px ${col}` : "0 2px 10px rgba(0,0,0,0.9)",
                padding: "4px 10px"
              };
            }

            return (
              <div
                key={layer.id}
                onPointerDown={(e) => startOverlayDrag(e, "text", layer)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setSelectedOverlay({ type: "text", id: layer.id });
                  openSheet("text");
                  setTimeout(() => textEditorInputRef.current?.focus(), 60);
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
                  zIndex: isSel ? 29 : 22,
                  outline: isSel ? "1.5px dashed rgba(255,255,255,0.9)" : "none",
                  outlineOffset: "5px",
                  borderRadius: "10px"
                }}
              >
                <div
                  style={{
                    ...boxStyle,
                    fontFamily: fontMeta.family,
                    fontWeight: fontMeta.weight,
                    fontSize: "20px",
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
              top: state.captionPosition === "top" ? "15%" : state.captionPosition === "center" ? "50%" : "auto",
              bottom: state.captionPosition === "bottom" ? "18%" : "auto",
              transform: state.captionPosition === "center" ? "translateY(-50%)" : "none",
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none",
              zIndex: 25
            }}
          >
            <span
              style={{
                fontSize: "15px",
                fontWeight: 800,
                textAlign: "center",
                lineHeight: 1.3,
                padding: state.captionStyle === "classic" || state.captionStyle === "pop" ? "6px 13px" : "2px 6px",
                borderRadius: "9px",
                background:
                  state.captionStyle === "pop"
                    ? "#facc15"
                    : state.captionStyle === "classic"
                      ? "rgba(0,0,0,0.74)"
                      : "transparent",
                color:
                  state.captionStyle === "pop"
                    ? "#111111"
                    : state.captionStyle === "cinema"
                      ? "#fef08a"
                      : "#ffffff",
                textShadow:
                  state.captionStyle === "cinema" || state.captionStyle === "minimal"
                    ? "0 2px 8px rgba(0,0,0,0.95)"
                    : "none"
              }}
            >
              {activeCaptionCue.text}
            </span>
          </div>
        )}
      </div>

      {/* ===================================================
          2. TOP FLOATING CALM HEADER (BACK TO GALLERY)
      =================================================== */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          padding: "calc(10px + env(safe-area-inset-top)) 14px 28px 12px",
          background: "linear-gradient(180deg, rgba(9,9,11,0.56) 0%, rgba(9,9,11,0.16) 62%, transparent 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          zIndex: 36,
          pointerEvents: "none"
        }}
      >
        {/* Left: Calm Back Arrow to Gallery (48x48 touch target) + Quiet Undo/Redo */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px", pointerEvents: "auto" }}>
          {handleBackToGallery && (
            <button
              type="button"
              className="nhm-tactile"
              onClick={() => {
                setRailExpanded(false);
                handleBackToGallery();
              }}
              title={onReplaceMedia ? "Back to gallery" : "Back"}
              aria-label={onReplaceMedia ? "Back to gallery" : "Back"}
              style={{
                width: "48px",
                height: "48px",
                minWidth: "48px",
                minHeight: "48px",
                borderRadius: "999px",
                border: "1px solid rgba(255,255,255,0.09)",
                background: "rgba(15,16,20,0.36)",
                backdropFilter: "blur(14px)",
                WebkitBackdropFilter: "blur(14px)",
                color: "var(--atelier-ivory, #f3f4f6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                boxShadow: "0 4px 16px rgba(0,0,0,0.22)",
                WebkitTapHighlightColor: "transparent",
                transition: "background 0.2s ease, transform 0.16s cubic-bezier(0.22, 1, 0.36, 1)"
              }}
            >
              <ArrowLeft size={22} strokeWidth={1.85} />
            </button>
          )}

          {undoStack.length > 0 && (
            <button type="button" className="nhm-tactile" onClick={handleUndo} title="Undo" aria-label="Undo" style={topGlassIconBtnStyle(false)}>
              <Undo2 size={16} strokeWidth={1.8} />
            </button>
          )}
          {redoStack.length > 0 && (
            <button type="button" className="nhm-tactile" onClick={handleRedo} title="Redo" aria-label="Redo" style={topGlassIconBtnStyle(false)}>
              <Redo2 size={16} strokeWidth={1.8} />
            </button>
          )}
        </div>

        {/* Center: Active Music Pill OR Custom Slot */}
        <div style={{ pointerEvents: "auto", minWidth: 0, display: "flex", justifyContent: "center", flex: 1 }}>
          {hasMusic ? (
            <button
              type="button"
              className="nhm-tactile"
              onClick={() => openSheet("audio")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 14px",
                borderRadius: "999px",
                border: "1px solid rgba(255,255,255,0.09)",
                background: "rgba(15,16,20,0.44)",
                backdropFilter: "blur(16px)",
                WebkitBackdropFilter: "blur(16px)",
                color: "var(--atelier-ivory, #f3f4f6)",
                fontSize: "12px",
                fontWeight: 600,
                maxWidth: "230px",
                cursor: "pointer",
                boxShadow: "0 4px 16px rgba(0,0,0,0.22)"
              }}
            >
              <Music size={12} color="#f43f5e" style={{ flexShrink: 0 }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {state.audio.title}
              </span>
            </button>
          ) : (
            topCenterSlot
          )}
        </div>

        {/* Right: Compare Original & Mute Audio (aligned with right tool rail) */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px", pointerEvents: "auto" }}>
          {hasEdits && (
            <button
              type="button"
              className="nhm-tactile"
              onPointerDown={() => setCompareOriginal(true)}
              onPointerUp={() => setCompareOriginal(false)}
              onPointerLeave={() => setCompareOriginal(false)}
              title="Hold to compare original"
              aria-label="Hold to compare original"
              style={{
                ...topGlassIconBtnStyle(false),
                background: compareOriginal ? "#e4e4e7" : "rgba(15,16,20,0.4)",
                color: compareOriginal ? "#09090b" : "var(--atelier-ivory, #f3f4f6)"
              }}
            >
              <Eye size={17} strokeWidth={1.8} />
            </button>
          )}
          {isVideo && (
            <button
              type="button"
              className="nhm-tactile"
              onClick={() =>
                commitState({
                  ...state,
                  audio: { ...state.audio, muteOriginal: !state.audio?.muteOriginal }
                })
              }
              title={state.audio?.muteOriginal ? "Unmute original audio" : "Mute original audio"}
              aria-label={state.audio?.muteOriginal ? "Unmute" : "Mute"}
              style={topGlassIconBtnStyle(Boolean(state.audio?.muteOriginal))}
            >
              {state.audio?.muteOriginal ? (
                <VolumeX size={17} strokeWidth={1.8} color="#f43f5e" />
              ) : (
                <Volume2 size={17} strokeWidth={1.8} />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Subtle right-edge atmospheric vignette when edit rail expands so left labels stay effortlessly legible */}
      <div
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          width: "215px",
          background: "linear-gradient(270deg, rgba(9, 9, 11, 0.62) 0%, rgba(9, 9, 11, 0.24) 52%, rgba(9, 9, 11, 0) 100%)",
          opacity: railExpanded && !anySubModalOpen ? 1 : 0,
          pointerEvents: "none",
          zIndex: 33,
          transition: "opacity 0.26s cubic-bezier(0.22, 1, 0.36, 1)"
        }}
      />

      {/* ===================================================
          3. CALM COLLAPSIBLE RIGHT-SIDE VERTICAL TOOL RAIL
             (5 icon-only tools + down arrow -> expands all with left labels)
      =================================================== */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute",
          top: "calc(74px + env(safe-area-inset-top))",
          right: "14px",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: "12px",
          zIndex: 35,
          opacity: anySubModalOpen ? 0 : 1,
          transform: anySubModalOpen ? "translateX(14px)" : "translateX(0)",
          pointerEvents: anySubModalOpen ? "none" : "auto",
          transition: "opacity 0.2s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)"
        }}
      >
        {visibleRailTools.map((tool, idx) => {
          const Icon = tool.icon;
          const isOpen = activeSheet === tool.id;
          const isExtraTool = idx >= 5;
          return (
            <button
              key={tool.id}
              type="button"
              className="nhm-tactile"
              onClick={() => openSheet(tool.id)}
              aria-label={tool.label}
              title={tool.label}
              style={{
                background: "transparent",
                border: "none",
                padding: 0,
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: railExpanded ? "12px" : "0px",
                cursor: "pointer",
                WebkitTapHighlightColor: "transparent",
                animation: isExtraTool
                  ? `nhmRailItemIn 0.24s cubic-bezier(0.22, 1, 0.36, 1) ${(idx - 5) * 35}ms both`
                  : undefined
              }}
            >
              {railExpanded && (
                <span
                  style={{
                    fontSize: "13px",
                    fontWeight: 500,
                    color: tool.active ? "#fecdd3" : "var(--atelier-ivory, #f3f4f6)",
                    textShadow: "0 1px 10px rgba(0, 0, 0, 0.78)",
                    letterSpacing: "0.01em",
                    whiteSpace: "nowrap",
                    animation: `nhmRailLabelIn 0.22s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 20}ms both`
                  }}
                >
                  {tool.label}
                </span>
              )}

              <div
                style={{
                  position: "relative",
                  width: "42px",
                  height: "42px",
                  borderRadius: "999px",
                  background: isOpen ? "#e4e4e7" : "rgba(15, 16, 20, 0.42)",
                  backdropFilter: "blur(16px)",
                  WebkitBackdropFilter: "blur(16px)",
                  border: tool.active
                    ? "1px solid rgba(244, 63, 94, 0.58)"
                    : "1px solid rgba(255, 255, 255, 0.09)",
                  color: isOpen ? "#09090b" : "var(--atelier-ivory, #f3f4f6)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.24)",
                  transition: "transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background 0.18s ease, border-color 0.18s ease"
                }}
              >
                <Icon size={19} strokeWidth={1.8} />
                {tool.active && !isOpen && (
                  <span
                    style={{
                      position: "absolute",
                      top: "3px",
                      right: "3px",
                      width: "6px",
                      height: "6px",
                      borderRadius: "999px",
                      background: "#f43f5e",
                      boxShadow: "0 0 8px rgba(244, 63, 94, 0.7)"
                    }}
                  />
                )}
              </div>
            </button>
          );
        })}

        {/* Expand / Collapse Chevron */}
        <button
          type="button"
          className="nhm-tactile"
          onClick={() => setRailExpanded((prev) => !prev)}
          aria-label={railExpanded ? "Show fewer tools" : "Show more tools"}
          title={railExpanded ? "Show fewer tools" : "More tools"}
          style={{
            position: "relative",
            width: "42px",
            height: "42px",
            borderRadius: "999px",
            border: hasCollapsedActiveTool
              ? "1px solid rgba(244, 63, 94, 0.52)"
              : "1px solid rgba(255, 255, 255, 0.08)",
            background: railExpanded ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 16, 20, 0.34)",
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            color: "var(--atelier-ivory, #f3f4f6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            boxShadow: "0 4px 14px rgba(0, 0, 0, 0.2)",
            WebkitTapHighlightColor: "transparent",
            transition: "background 0.2s ease, border-color 0.2s ease"
          }}
        >
          <ChevronDown
            size={18}
            strokeWidth={1.9}
            style={{
              transform: railExpanded ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)"
            }}
          />
          {hasCollapsedActiveTool && (
            <span
              style={{
                position: "absolute",
                top: "3px",
                right: "3px",
                width: "6px",
                height: "6px",
                borderRadius: "999px",
                background: "#f43f5e",
                boxShadow: "0 0 8px rgba(244, 63, 94, 0.7)"
              }}
            />
          )}
        </button>
      </div>

      {/* ===================================================
          4. FLOATING QUICK BAR FOR SELECTED OVERLAY
      =================================================== */}
      {selectedOverlay && !anySubModalOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "absolute",
            bottom: "calc(112px + env(safe-area-inset-bottom))",
            left: "50%",
            transform: "translateX(-50%)",
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "6px 10px",
            borderRadius: "999px",
            background: "rgba(15,16,20,0.72)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            border: "1px solid rgba(255,255,255,0.09)",
            boxShadow: "0 6px 20px rgba(0,0,0,0.32)",
            zIndex: 35
          }}
        >
          <button
            type="button"
            onClick={() => openSheet(selectedOverlay.type === "text" ? "text" : "stickers")}
            style={quickPillStyle}
          >
            <Sliders size={12} /> Style
          </button>
          {selectedOverlay.type === "text" && (
            <button type="button" onClick={duplicateSelectedText} style={quickPillStyle}>
              <Copy size={12} /> Copy
            </button>
          )}
          <button
            type="button"
            onClick={() => deleteOverlay(selectedOverlay.type, selectedOverlay.id)}
            style={{ ...quickPillStyle, color: "#fda4af" }}
          >
            <Trash2 size={12} /> Delete
          </button>
        </div>
      )}

      {/* ===================================================
          5. BOTTOM SCRUBBER & ACTION DOCK
      =================================================== */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          padding: "28px 14px calc(14px + env(safe-area-inset-bottom)) 14px",
          background: "linear-gradient(0deg, rgba(9,9,11,0.74) 0%, rgba(9,9,11,0.34) 62%, transparent 100%)",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          zIndex: 35,
          opacity: anySubModalOpen ? 0 : 1,
          pointerEvents: anySubModalOpen ? "none" : "auto",
          transition: "opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1)"
        }}
      >
        {/* Slim Scrubber for Video or Photo+Music */}
        {(isVideo || hasMusic) && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", maxWidth: "560px", width: "100%", margin: "0 auto" }}>
            <button
              type="button"
              className="nhm-tactile"
              onClick={togglePlayPause}
              style={{
                width: "30px",
                height: "30px",
                borderRadius: "999px",
                border: "1px solid rgba(255,255,255,0.09)",
                background: "rgba(15,16,20,0.44)",
                backdropFilter: "blur(12px)",
                WebkitBackdropFilter: "blur(12px)",
                color: "var(--atelier-ivory, #f3f4f6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0
              }}
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? <Pause size={12} fill="#f3f4f6" /> : <Play size={12} fill="#f3f4f6" style={{ marginLeft: "2px" }} />}
            </button>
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
              style={{ flex: 1, accentColor: "#e4e4e7", height: "3px", cursor: "pointer" }}
            />
            <span style={{ fontSize: "11px", fontWeight: 500, color: "#d4d4d8", fontVariantNumeric: "tabular-nums", minWidth: "66px", textAlign: "right" }}>
              {formatClock(currentTime)} / {formatClock(effectiveClipDuration)}
            </span>
          </div>
        )}

        {/* Modal-specific Bottom Action Bar (Share / Next / Audience / Caption) */}
        {bottomBarSlot && (
          <div style={{ maxWidth: "620px", width: "100%", margin: "0 auto" }}>
            {bottomBarSlot}
          </div>
        )}
      </div>

      {/* ===================================================
          6. INSTAGRAM-STYLE SLIDE-UP SUB-MODAL SHEET
      =================================================== */}
      {activeSheet && (
        <div
          onClick={closeSheet}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 50,
            background: "rgba(9, 9, 11, 0.36)",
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
              maxHeight: "64dvh",
              background: "rgba(17, 18, 22, 0.95)",
              backdropFilter: "blur(24px)",
              WebkitBackdropFilter: "blur(24px)",
              borderTop: "1px solid rgba(255,255,255,0.08)",
              borderLeft: isDesktop ? "1px solid rgba(255,255,255,0.07)" : "none",
              borderRight: isDesktop ? "1px solid rgba(255,255,255,0.07)" : "none",
              borderRadius: "24px 24px 0 0",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 -14px 44px rgba(0, 0, 0, 0.55)",
              animation: "nhmStudioSheetUp 0.24s cubic-bezier(0.22, 1, 0.36, 1)"
            }}
          >
            {/* Drag Handle */}
            <div style={{ display: "flex", justifyContent: "center", paddingTop: "9px", paddingBottom: "2px" }}>
              <div style={{ width: "36px", height: "4px", borderRadius: "999px", background: "rgba(255,255,255,0.2)" }} />
            </div>

            {/* Sub-Modal Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "8px 16px 12px 16px",
                borderBottom: "1px solid rgba(255,255,255,0.07)"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "14.5px", fontWeight: 700, color: "#fafafa" }}>
                {sheetTitleMap[activeSheet]?.icon &&
                  React.createElement(sheetTitleMap[activeSheet].icon, { size: 16, color: "#f43f5e" })}
                <span>{sheetTitleMap[activeSheet]?.title}</span>
              </div>
              <button
                type="button"
                onClick={closeSheet}
                style={{
                  padding: "6px 15px",
                  borderRadius: "999px",
                  border: "none",
                  background: "#e4e4e7",
                  color: "#09090b",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                Done
              </button>
            </div>

            {/* Sub-Modal Body */}
            <div
              className="custom-scrollbar"
              style={{
                flex: 1,
                overflowY: "auto",
                padding: "14px 16px calc(18px + env(safe-area-inset-bottom)) 16px",
                display: "flex",
                flexDirection: "column",
                gap: "12px"
              }}
            >
              {/* -------- SUB-MODAL: MUSIC & AUDIO -------- */}
              {activeSheet === "audio" && (
                <>
                  {hasMusic && (
                    <div
                      style={{
                        ...panelCardStyle,
                        borderColor: "rgba(244,63,94,0.45)",
                        background: "rgba(244,63,94,0.08)",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "13px", fontWeight: 700, color: "#fafafa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            🎵 {state.audio.title}
                          </div>
                          <div style={{ fontSize: "11px", color: "#a1a1aa" }}>
                            {state.audio.artist || "Afrobeat"} · Drop at {formatClock(state.audio.startSec || 0)}
                          </div>
                        </div>
                        <button type="button" onClick={clearMusicTrack} style={{ ...chipBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.4)" }}>
                          Remove
                        </button>
                      </div>

                      <label style={sliderLabelStyle}>
                        <div style={sliderHeadStyle}>
                          <span>Start Point (Pick Chorus / Drop)</span>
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
                            commitState({ ...state, audio: { ...state.audio, musicVolume: Number(e.target.value) } }, { recordHistory: false })
                          }
                          style={{ width: "100%", accentColor: "#f43f5e" }}
                        />
                      </label>

                      {!isVideo && (
                        <label style={sliderLabelStyle}>
                          <div style={sliderHeadStyle}>
                            <span>Photo Music Story Duration</span>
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
                        </label>
                      )}
                    </div>
                  )}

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
                              commitState({ ...state, audio: { ...state.audio, originalVolume: Number(e.target.value) } }, { recordHistory: false })
                            }
                            style={{ width: "100%", accentColor: "#e4e4e7" }}
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {/* Search Afrobeat Library */}
                  <div style={{ position: "relative" }}>
                    <Search size={14} color="#71717a" style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)" }} />
                    <input
                      type="text"
                      value={audioSearch}
                      onChange={(e) => setAudioSearch(e.target.value)}
                      placeholder={`Search ${audioTotal > 0 ? `${audioTotal} ` : ""}Afrobeat songs & artists…`}
                      style={{ ...studioInputStyle, paddingLeft: "34px" }}
                    />
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                    {audioLoading ? (
                      <div style={{ padding: "22px", textAlign: "center", color: "#a1a1aa", fontSize: "12.5px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                        <Loader2 size={15} className="spin" /> Loading Afrobeat library…
                      </div>
                    ) : audioTracks.length === 0 ? (
                      <div style={{ padding: "20px", textAlign: "center", color: "#71717a", fontSize: "12.5px" }}>
                        No tracks found for "{audioSearch}".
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
                              gap: "10px",
                              padding: "9px 11px",
                              borderRadius: "12px",
                              background: isSelected ? "rgba(244,63,94,0.12)" : "#18181b",
                              border: `1px solid ${isSelected ? "rgba(244,63,94,0.45)" : "#27272a"}`
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => togglePreviewCatalogTrack(tr)}
                              style={{
                                width: "34px",
                                height: "34px",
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
                              aria-label={isPreview ? "Pause track" : "Preview track"}
                            >
                              {isPreview ? <Pause size={13} fill="#fff" /> : <Play size={13} fill="#fff" style={{ marginLeft: "1px" }} />}
                            </button>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: "13px", fontWeight: 600, color: "#fafafa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {tr.title}
                              </div>
                              <div style={{ fontSize: "11.5px", color: "#a1a1aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {tr.artist || "Afrobeat"}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => (isSelected ? clearMusicTrack() : selectMusicTrack(tr))}
                              style={{
                                padding: "6px 12px",
                                borderRadius: "999px",
                                border: "none",
                                background: isSelected ? "#e4e4e7" : "#27272a",
                                color: isSelected ? "#09090b" : "#fafafa",
                                fontSize: "11.5px",
                                fontWeight: 700,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                flexShrink: 0
                              }}
                            >
                              {isSelected ? <><Check size={12} /> Used</> : "Use"}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {/* -------- SUB-MODAL: TEXT OVERLAYS -------- */}
              {activeSheet === "text" && (
                <>
                  <div style={{ display: "flex", gap: "8px" }}>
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
                      placeholder="Type bold text to drop on screen…"
                      style={{ ...studioInputStyle, flex: 1 }}
                    />
                    <button type="button" onClick={() => addTextLayer()} style={primarySmallBtnStyle}>
                      <Plus size={14} /> Add
                    </button>
                  </div>

                  {(state.textLayers || []).length > 0 && (
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {(state.textLayers || []).map((t, i) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedOverlay({ type: "text", id: t.id })}
                          style={subPillStyle(selectedOverlay?.type === "text" && selectedOverlay.id === t.id)}
                        >
                          Aa {i + 1}: {t.text.slice(0, 14)}{t.text.length > 14 ? "…" : ""}
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedTextLayer ? (
                    <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "10px" }}>
                      <textarea
                        ref={textEditorInputRef}
                        rows={2}
                        value={selectedTextLayer.text}
                        onChange={(e) => updateSelectedText({ text: e.target.value })}
                        style={{ ...studioInputStyle, resize: "none", fontFamily: "inherit" }}
                      />
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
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
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
                        {TEXT_BG_MODES.map((m) => (
                          <button key={m.id} type="button" onClick={() => updateSelectedText({ bgMode: m.id }, true)} style={gridOptionBtnStyle(selectedTextLayer.bgMode === m.id)}>
                            {m.label}
                          </button>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {TEXT_COLORS.map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => updateSelectedText({ color: col }, true)}
                            style={{
                              width: "26px",
                              height: "26px",
                              borderRadius: "999px",
                              background: col,
                              border: selectedTextLayer.color === col ? "2.5px solid #f43f5e" : "1.5px solid rgba(255,255,255,0.28)",
                              cursor: "pointer"
                            }}
                            aria-label={`Color ${col}`}
                          />
                        ))}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                        <label style={sliderLabelStyle}>
                          <div style={sliderHeadStyle}><span>Size</span><span>{Math.round((selectedTextLayer.scale || 1) * 100)}%</span></div>
                          <input type="range" min={0.5} max={2.4} step={0.05} value={selectedTextLayer.scale || 1} onChange={(e) => updateSelectedText({ scale: Number(e.target.value) })} style={{ width: "100%", accentColor: "#f43f5e" }} />
                        </label>
                        <label style={sliderLabelStyle}>
                          <div style={sliderHeadStyle}><span>Rotate</span><span>{selectedTextLayer.rotation || 0}°</span></div>
                          <input type="range" min={-45} max={45} step={1} value={selectedTextLayer.rotation || 0} onChange={(e) => updateSelectedText({ rotation: Number(e.target.value) })} style={{ width: "100%", accentColor: "#f43f5e" }} />
                        </label>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                        <button type="button" onClick={duplicateSelectedText} style={chipBtnStyle}><Copy size={12} /> Duplicate</button>
                        <button type="button" onClick={() => deleteOverlay("text", selectedTextLayer.id)} style={{ ...chipBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.35)" }}>
                          <Trash2 size={12} /> Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: "12.5px", color: "#a1a1aa", padding: "6px 2px" }}>
                      Add text above, then tap <strong>Done</strong> to drag it freely anywhere on your fullscreen video or photo.
                    </div>
                  )}
                </>
              )}

              {/* -------- SUB-MODAL: STICKERS & EMOJIS -------- */}
              {activeSheet === "stickers" && (
                <>
                  <input
                    type="text"
                    value={stickerTextInput}
                    onChange={(e) => setStickerTextInput(e.target.value)}
                    placeholder="Optional handle, city, or hashtag…"
                    style={studioInputStyle}
                  />
                  <div style={{ display: "flex", gap: "7px", flexWrap: "wrap" }}>
                    <button type="button" onClick={() => addSticker("mention")} style={stickerPresetBtnStyle("linear-gradient(90deg, #f97316, #ec4899)")}>@ Mention</button>
                    <button type="button" onClick={() => addSticker("location")} style={stickerPresetBtnStyle("#f4f4f5", "#09090b")}>📍 Location</button>
                    <button type="button" onClick={() => addSticker("hashtag")} style={stickerPresetBtnStyle("#0f172a", "#38bdf8")}># Hashtag</button>
                    <button type="button" onClick={() => addSticker("vip")} style={stickerPresetBtnStyle("linear-gradient(90deg, #e11d48, #f43f5e)")}>💎 VIP Drop</button>
                    <button type="button" onClick={() => addSticker("exclusive")} style={stickerPresetBtnStyle("#27272a")}>🔥 New Drop</button>
                    <button type="button" onClick={() => addSticker("time")} style={stickerPresetBtnStyle("#27272a")}>🕒 Time</button>
                    <button type="button" onClick={() => addSticker("music")} style={stickerPresetBtnStyle("#18181b", "#fda4af")}>🎵 Music</button>
                  </div>

                  <div style={panelCardStyle}>
                    <div style={{ ...sectionTitleStyle, marginBottom: "8px" }}>Tap Emoji to Place</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: "5px" }}>
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => addSticker("emoji", "", em)}
                          style={{
                            height: "38px",
                            borderRadius: "9px",
                            border: "1px solid #27272a",
                            background: "#09090b",
                            fontSize: "21px",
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

                  {selectedStickerItem && (
                    <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={sectionTitleStyle}>Selected Sticker</span>
                        <button type="button" onClick={() => deleteOverlay("sticker", selectedStickerItem.id)} style={{ ...chipBtnStyle, color: "#fca5a5", borderColor: "rgba(244,63,94,0.35)" }}>
                          <Trash2 size={12} /> Remove
                        </button>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                        <label style={sliderLabelStyle}>
                          <div style={sliderHeadStyle}><span>Scale</span><span>{Math.round((selectedStickerItem.scale || 1) * 100)}%</span></div>
                          <input type="range" min={0.5} max={2.4} step={0.05} value={selectedStickerItem.scale || 1} onChange={(e) => updateSelectedSticker({ scale: Number(e.target.value) })} style={{ width: "100%", accentColor: "#f43f5e" }} />
                        </label>
                        <label style={sliderLabelStyle}>
                          <div style={sliderHeadStyle}><span>Rotate</span><span>{selectedStickerItem.rotation || 0}°</span></div>
                          <input type="range" min={-45} max={45} step={1} value={selectedStickerItem.rotation || 0} onChange={(e) => updateSelectedSticker({ rotation: Number(e.target.value) })} style={{ width: "100%", accentColor: "#f43f5e" }} />
                        </label>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* -------- SUB-MODAL: TIMED CAPTIONS + AI ASSIST -------- */}
              {activeSheet === "captions" && (
                <>
                  {onCaptionChange && (
                    <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={sectionTitleStyle}><Wand2 size={13} color="#f43f5e" /> AI Caption Assist</div>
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
                            style={{ ...gridOptionBtnStyle(aiLoadingMode === m.id), padding: "8px 4px" }}
                          >
                            {aiLoadingMode === m.id ? <Loader2 size={13} className="spin" /> : m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                      <span style={sectionTitleStyle}><Captions size={13} color="#f43f5e" /> On-Video Subtitles</span>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <button type="button" onClick={autoSplitCaptionToCues} style={chipBtnStyle}><Sparkles size={11} /> Auto-Split</button>
                        <button type="button" onClick={addCaptionCue} style={primarySmallBtnStyle}><Plus size={12} /> Add Cue</button>
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
                      {CAPTION_STYLES.map((st) => (
                        <button key={st.id} type="button" onClick={() => commitState({ ...state, captionStyle: st.id })} style={gridOptionBtnStyle((state.captionStyle || "classic") === st.id)}>
                          {st.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px" }}>
                      {["top", "center", "bottom"].map((pos) => (
                        <button key={pos} type="button" onClick={() => commitState({ ...state, captionPosition: pos })} style={gridOptionBtnStyle((state.captionPosition || "bottom") === pos)}>
                          {pos.charAt(0).toUpperCase() + pos.slice(1)}
                        </button>
                      ))}
                    </div>

                    {(state.captions || []).length === 0 ? (
                      <div style={{ fontSize: "12px", color: "#a1a1aa" }}>
                        Tap <strong>Add Cue</strong> to drop a timed subtitle at {formatClock(relPlayhead)}, or <strong>Auto-Split</strong> your post caption.
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                        {(state.captions || []).map((cue) => (
                          <div key={cue.id} style={{ display: "flex", flexDirection: "column", gap: "5px", padding: "8px", borderRadius: "10px", background: "#09090b", border: "1px solid #27272a" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <input
                                type="number"
                                min={0}
                                step={0.5}
                                value={cue.start}
                                onChange={(e) => commitState({ ...state, captions: state.captions.map((c) => (c.id === cue.id ? { ...c, start: Math.max(0, Number(e.target.value) || 0) } : c)) }, { recordHistory: false })}
                                style={{ ...studioInputStyle, width: "64px", padding: "4px 6px", fontSize: "11px" }}
                              />
                              <span style={{ fontSize: "11px", color: "#71717a" }}>→</span>
                              <input
                                type="number"
                                min={0.5}
                                step={0.5}
                                value={cue.end}
                                onChange={(e) => commitState({ ...state, captions: state.captions.map((c) => (c.id === cue.id ? { ...c, end: Math.max(Number(c.start || 0) + 0.3, Number(e.target.value) || 1) } : c)) }, { recordHistory: false })}
                                style={{ ...studioInputStyle, width: "64px", padding: "4px 6px", fontSize: "11px" }}
                              />
                              <span style={{ fontSize: "11px", color: "#71717a", flex: 1 }}>sec</span>
                              <button type="button" onClick={() => commitState({ ...state, captions: state.captions.filter((c) => c.id !== cue.id) })} style={{ ...chipBtnStyle, color: "#fca5a5", padding: "4px 7px" }}>
                                <Trash2 size={12} />
                              </button>
                            </div>
                            <input
                              type="text"
                              value={cue.text}
                              onChange={(e) => commitState({ ...state, captions: state.captions.map((c) => (c.id === cue.id ? { ...c, text: e.target.value } : c)) }, { recordHistory: false })}
                              style={{ ...studioInputStyle, padding: "6px 10px", fontSize: "12.5px" }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* -------- SUB-MODAL: FILTERS & COLOR ADJUST -------- */}
              {activeSheet === "filters" && (
                <>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button type="button" onClick={() => setFilterSubMode("presets")} style={subPillStyle(filterSubMode === "presets")}>Filters</button>
                    <button type="button" onClick={() => setFilterSubMode("adjust")} style={subPillStyle(filterSubMode === "adjust")}>Fine Adjust</button>
                  </div>

                  {filterSubMode === "presets" ? (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
                      {STUDIO_FILTERS.map((f) => {
                        const active = (state.filterPreset || "none") === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => commitState({ ...state, filterPreset: f.id })}
                            style={{
                              padding: "7px",
                              borderRadius: "12px",
                              border: active ? "1.5px solid #f43f5e" : "1px solid #27272a",
                              background: active ? "rgba(244,63,94,0.14)" : "#18181b",
                              cursor: "pointer",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              gap: "6px"
                            }}
                          >
                            <div style={{ width: "100%", height: "38px", borderRadius: "8px", background: f.previewTint, filter: f.css || "none" }} />
                            <span style={{ fontSize: "11.5px", fontWeight: active ? 700 : 600, color: active ? "#fff" : "#a1a1aa" }}>{f.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "11px" }}>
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
                              <span style={{ color: val !== 0 ? "#f43f5e" : "#71717a", fontWeight: 700 }}>{val > 0 ? `+${val}` : val}</span>
                            </div>
                            <input
                              type="range"
                              min={s.min}
                              max={s.max}
                              value={val}
                              onChange={(e) =>
                                commitState({ ...state, adjustments: { ...state.adjustments, [s.key]: Number(e.target.value) } }, { recordHistory: false })
                              }
                              style={{ width: "100%", accentColor: "#f43f5e" }}
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* -------- SUB-MODAL: EDIT (TRIM, SPEED, CROP, ROTATE, COVER) -------- */}
              {activeSheet === "edit" && (
                <>
                  {isVideo && (
                    <div style={{ ...panelCardStyle, display: "flex", flexDirection: "column", gap: "10px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={sectionTitleStyle}><Scissors size={13} color="#f43f5e" /> Trim Clip</span>
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "#fafafa", fontVariantNumeric: "tabular-nums" }}>
                          {formatClock(trimStart)} → {formatClock(trimEnd)} ({formatClock(effectiveClipDuration)})
                        </span>
                      </div>

                      {srcDur > 0 && (
                        <>
                          <div style={{ position: "relative", height: "8px", background: "#27272a", borderRadius: "999px", overflow: "hidden" }}>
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
                                onChange={(e) => commitState({ ...state, trimEnd: Number(e.target.value) }, { recordHistory: false })}
                                style={{ width: "100%", accentColor: "#f43f5e" }}
                              />
                            </label>
                          </div>

                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {[15, 30, 60, 90]
                              .filter((sec) => sec < srcDur && sec <= maxDuration)
                              .map((sec) => (
                                <button
                                  key={sec}
                                  type="button"
                                  onClick={() => commitState({ ...state, trimEnd: Number(Math.min(srcDur, trimStart + sec).toFixed(1)) })}
                                  style={chipBtnStyle}
                                >
                                  {sec}s
                                </button>
                              ))}
                            <button
                              type="button"
                              onClick={() => commitState({ ...state, trimStart: 0, trimEnd: Math.min(srcDur, maxDuration || srcDur) })}
                              style={chipBtnStyle}
                            >
                              Full
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {isVideo && (
                    <div style={panelCardStyle}>
                      <div style={{ ...sectionTitleStyle, marginBottom: "8px" }}>Playback Speed</div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: "6px" }}>
                        {SPEED_OPTIONS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => commitState({ ...state, speed: sp })}
                            style={gridOptionBtnStyle(Math.abs(Number(state.speed || 1) - sp) < 0.01)}
                          >
                            {sp}×
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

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
                      <span>Rotate {state.rotate ? `${state.rotate}°` : "90°"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => commitState({ ...state, flipH: !state.flipH })}
                      style={actionCardBtnStyle(Boolean(state.flipH))}
                    >
                      <FlipHorizontal2 size={15} />
                      <span>{state.flipH ? "Flipped" : "Flip"}</span>
                    </button>
                  </div>

                  {isVideo && onCoverCaptured && (
                    <button
                      type="button"
                      onClick={handleCaptureCoverFrame}
                      style={{ ...actionCardBtnStyle(false), width: "100%" }}
                    >
                      <ImageIcon size={15} color="#f43f5e" />
                      <span>Set Current Frame ({formatClock(currentTime)}) as Cover</span>
                    </button>
                  )}
                </>
              )}

              {/* -------- SUB-MODAL: SAVE & DRAFTS -------- */}
              {activeSheet === "save" && (
                <>
                  {onSaveDraft && (
                    <button
                      type="button"
                      disabled={savingDraft}
                      onClick={handleTriggerSaveDraft}
                      style={{
                        width: "100%",
                        padding: "13px 16px",
                        borderRadius: "14px",
                        border: "none",
                        background: "#e4e4e7",
                        color: "#09090b",
                        fontSize: "13.5px",
                        fontWeight: 700,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        cursor: savingDraft ? "not-allowed" : "pointer"
                      }}
                    >
                      {savingDraft ? <Loader2 size={15} className="spin" /> : <Bookmark size={15} />}
                      <span>{savingDraft ? "Saving Draft…" : "Save to Drafts"}</span>
                    </button>
                  )}

                  {!isVideo ? (
                    <button type="button" disabled={savingToDevice} onClick={() => handleSaveToDevice("baked")} style={actionCardBtnStyle(false)}>
                      {savingToDevice ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                      <span>Download Edited Photo (.jpg)</span>
                    </button>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                      <button type="button" disabled={savingToDevice} onClick={() => handleSaveToDevice("snapshot")} style={actionCardBtnStyle(false)}>
                        <ImageIcon size={15} />
                        <span>Save Edited Frame</span>
                      </button>
                      <button type="button" disabled={savingToDevice} onClick={() => handleSaveToDevice("video")} style={actionCardBtnStyle(false)}>
                        <Download size={15} />
                        <span>Save Video Copy</span>
                      </button>
                    </div>
                  )}

                  {hasEdits && (
                    <button
                      type="button"
                      onClick={() => {
                        handleResetAll();
                        closeSheet();
                      }}
                      style={{ ...actionCardBtnStyle(false), color: "#fda4af", borderColor: "rgba(244,63,94,0.35)" }}
                    >
                      <RotateCcw size={15} />
                      <span>Reset All Studio Edits</span>
                    </button>
                  )}

                  {Array.isArray(draftsList) && draftsList.length > 0 && onSelectDraft && (
                    <StudioDraftsSheet
                      title="Saved Drafts"
                      drafts={draftsList}
                      onSelectDraft={(id) => {
                        closeSheet();
                        onSelectDraft(id);
                      }}
                      onDeleteDraft={onDeleteDraft}
                    />
                  )}

                  {onClose && (
                    <button
                      type="button"
                      onClick={() => {
                        closeSheet();
                        onClose();
                      }}
                      style={{
                        ...actionCardBtnStyle(false),
                        background: "transparent",
                        borderColor: "rgba(255,255,255,0.08)",
                        color: "#a1a1aa"
                      }}
                    >
                      <Trash2 size={14} />
                      <span>Discard & Exit</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes nhmStudioSheetUp {
          from { opacity: 0; transform: translateY(36px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes nhmRailLabelIn {
          from { opacity: 0; transform: translateX(8px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes nhmRailItemIn {
          from { opacity: 0; transform: translateY(-6px) scale(0.94); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </div>
  );
}

const topGlassIconBtnStyle = (highlighted = false) => ({
  width: "42px",
  height: "42px",
  borderRadius: "999px",
  border: `1px solid ${highlighted ? "rgba(244,63,94,0.52)" : "rgba(255,255,255,0.09)"}`,
  background: highlighted ? "rgba(244,63,94,0.16)" : "rgba(15,16,20,0.4)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  color: "var(--atelier-ivory, #f3f4f6)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  boxShadow: "0 4px 16px rgba(0,0,0,0.22)",
  WebkitTapHighlightColor: "transparent",
  transition: "background 0.2s ease, border-color 0.2s ease, transform 0.16s cubic-bezier(0.22, 1, 0.36, 1)"
});

const quickPillStyle = {
  background: "transparent",
  border: "none",
  color: "#f4f4f5",
  fontSize: "12px",
  fontWeight: 600,
  padding: "4px 8px",
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  cursor: "pointer"
};

const overlayDeleteDotStyle = {
  position: "absolute",
  top: "-10px",
  right: "-10px",
  width: "22px",
  height: "22px",
  borderRadius: "999px",
  border: "1.5px solid #09090b",
  background: "#f43f5e",
  color: "#fff",
  fontSize: "14px",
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
  borderRadius: "14px",
  padding: "11px 12px"
};

const sectionTitleStyle = {
  fontSize: "12px",
  fontWeight: 700,
  color: "#e4e4e7",
  display: "inline-flex",
  alignItems: "center",
  gap: "5px"
};

const subPillStyle = (active) => ({
  padding: "6px 13px",
  borderRadius: "999px",
  border: `1px solid ${active ? "#f43f5e" : "#27272a"}`,
  background: active ? "rgba(244,63,94,0.16)" : "#18181b",
  color: active ? "#fafafa" : "#a1a1aa",
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer"
});

const gridOptionBtnStyle = (active) => ({
  padding: "8px 5px",
  borderRadius: "9px",
  border: `1px solid ${active ? "#f43f5e" : "#27272a"}`,
  background: active ? "rgba(244,63,94,0.16)" : "#09090b",
  color: active ? "#fafafa" : "#a1a1aa",
  fontSize: "12px",
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "4px"
});

const chipBtnStyle = {
  padding: "5px 10px",
  borderRadius: "999px",
  border: "1px solid #3f3f46",
  background: "#09090b",
  color: "#d4d4d8",
  fontSize: "11.5px",
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  cursor: "pointer"
};

const primarySmallBtnStyle = {
  padding: "7px 13px",
  borderRadius: "10px",
  border: "none",
  background: "#e4e4e7",
  color: "#09090b",
  fontSize: "12px",
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  cursor: "pointer",
  flexShrink: 0
};

const actionCardBtnStyle = (active) => ({
  padding: "11px 12px",
  borderRadius: "12px",
  border: `1px solid ${active ? "#f43f5e" : "#3f3f46"}`,
  background: active ? "rgba(244,63,94,0.16)" : "#18181b",
  color: "#fafafa",
  fontSize: "12.5px",
  fontWeight: 600,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "7px",
  cursor: "pointer"
});

const studioInputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: "12px",
  border: "1px solid #3f3f46",
  background: "#09090b",
  color: "#fafafa",
  fontSize: "13px",
  outline: "none"
};

const sliderLabelStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  fontSize: "12px",
  color: "#d4d4d8"
};

const sliderHeadStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: "12px",
  color: "#a1a1aa"
};

const stickerPresetBtnStyle = (bg, color = "#ffffff") => ({
  padding: "7px 12px",
  borderRadius: "999px",
  border: "1px solid rgba(255,255,255,0.18)",
  background: bg,
  color,
  fontSize: "12px",
  fontWeight: 700,
  cursor: "pointer"
});
