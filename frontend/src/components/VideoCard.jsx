import React, { useEffect, useRef, useState, useMemo } from "react";
import { Play, Layers, Lock } from 'lucide-react';

import { APP_CONFIG } from "../config";
import { renderClickableCaption } from "./ClickableCaption";
import { formatTwitterDate, getPostDisplayName } from "../utils/date";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { AtelierStarUnlockTag } from "./AtelierIdentity";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getPlaybackPrefs, getSavedResumePosition, pauseMediaElement } from "../utils/viewer";
import { cacheVideoDimensions } from "../utils/videoDimensions";
import { isUserSubscribedToCreator } from "../utils/subscription";
import { getPremiumVideoUnlockStars } from "../utils/stars";
import {
  recoverMediaElementWithR2Fallback,
  clearElementFallbackState,
  buildRepairThumbnailUrl,
  safePlay
} from "../utils/mediaFallback";
import { decodedThumbnailsCache, markThumbnailDecoded } from "../utils/galleryPrefetch";
import { recordCardImpression } from "../utils/behaviorTracker";

// Shared decoded image cache across prefetcher & cards for 0ms instant display without blink
export const loadedThumbnailsCache = decodedThumbnailsCache;

const SPOTLIGHT_LOOP_SECONDS = 5;
const spotlightPreviewUrlCache = new Map();
const failedPreviewKeys = new Set();
const spotlightCandidates = new Map();
let nextSpotlightSeq = 0;
let currentSpotlightId = null;
let spotlightThrottleTimer = null;
let spotlightFollowupTimer = null;
let spotlightRafId = null;
let isTouchGestureActive = false;
let globalSpotlightListenersBound = false;

function rememberBounded(mapOrSet, key, value) {
  if (mapOrSet.size >= 60) {
    const oldest = mapOrSet.keys().next().value;
    if (oldest !== undefined) mapOrSet.delete(oldest);
  }
  if (mapOrSet instanceof Map) {
    mapOrSet.set(key, value);
  } else {
    mapOrSet.add(key);
  }
}

function getCumulativeScrollTop(el) {
  let total = window.scrollY || window.pageYOffset || 0;
  let node = el ? el.parentElement : null;
  let depth = 0;
  while (node && node !== document.body && depth < 8) {
    if (node.scrollTop) total += node.scrollTop;
    node = node.parentElement;
    depth += 1;
  }
  return total;
}

function broadcastSpotlightState() {
  for (const cand of spotlightCandidates.values()) {
    cand.onSpotlightChange(currentSpotlightId);
  }
}

function evaluateSpotlightCandidates() {
  const prefs = getPlaybackPrefs();
  if (!prefs.autoplayVideos || prefs.dataSaver || document.hidden || isTouchGestureActive) {
    if (currentSpotlightId !== null) {
      currentSpotlightId = null;
      broadcastSpotlightState();
    }
    return;
  }

  const vw = window.innerWidth || 390;
  const vh = window.innerHeight || 844;
  const topBound = Math.min(vh * 0.18, 68);
  const bottomBound = vh - Math.min(vh * 0.14, 56);
  const usableH = Math.max(120, bottomBound - topBound);
  const focalY = topBound + usableH * 0.34;

  let hoveredWinnerId = null;
  let bestId = null;
  let bestScore = Infinity;

  for (const cand of spotlightCandidates.values()) {
    // Skip offscreen cards before forcing layout reads
    if (!cand.isInViewport() || !cand.isEligible()) continue;
    const frameEl = cand.getFrameEl();
    const cardEl = cand.getCardEl();
    if (!frameEl || !cardEl) continue;

    const rect = frameEl.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) continue;
    if (rect.right <= 20 || rect.left >= vw - 20) continue;

    const visTop = Math.max(rect.top, topBound);
    const visBottom = Math.min(rect.bottom, bottomBound);
    const visibleH = visBottom - visTop;
    if (visibleH <= 24) continue;

    const visibleRatio = Math.min(1, visibleH / rect.height);
    const cx = Math.min(vw - 4, Math.max(4, rect.left + rect.width * 0.5));
    const cy = Math.min(vh - 4, Math.max(4, (visTop + visBottom) * 0.5));
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || (!cardEl.contains(hit) && hit !== cardEl)) continue;

    if (cand.isHovered()) {
      hoveredWinnerId = cand.id;
      break;
    }

    const frameCenterY = rect.top + rect.height * 0.5;
    let score = Math.abs(frameCenterY - focalY);
    if (visibleRatio < 0.72) {
      score += (0.72 - visibleRatio) * 520;
    }

    // Subtle row-alternating horizontal focus so scrolling advances spotlight naturally across columns
    const absY = rect.top + getCumulativeScrollTop(frameEl);
    const rowIdx = Math.max(0, Math.round(absY / Math.max(120, rect.height * 0.88)));
    const focusFrac = vw >= 768
      ? (rowIdx % 3 === 0 ? 0.3 : rowIdx % 3 === 1 ? 0.52 : 0.7)
      : (rowIdx % 2 === 0 ? 0.28 : 0.72);
    const targetX = vw * focusFrac;
    score += Math.abs(cx - targetX) * 0.34;

    if (cand.id === currentSpotlightId && visibleRatio >= 0.72) {
      score -= 36;
    }

    if (score < bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }

  const nextId = hoveredWinnerId || bestId;

  if (nextId !== currentSpotlightId) {
    currentSpotlightId = nextId;
    broadcastSpotlightState();
  }
}

function scheduleSpotlightEval(immediate = false) {
  if (spotlightThrottleTimer) {
    clearTimeout(spotlightThrottleTimer);
    spotlightThrottleTimer = null;
  }

  if (immediate && !isTouchGestureActive) {
    if (spotlightRafId) cancelAnimationFrame(spotlightRafId);
    spotlightRafId = requestAnimationFrame(() => {
      spotlightRafId = null;
      evaluateSpotlightCandidates();
    });
    return;
  }

  // Defer hit-testing & preview video activation until touch & scroll momentum settle
  spotlightThrottleTimer = setTimeout(() => {
    spotlightThrottleTimer = null;
    if (isTouchGestureActive) {
      scheduleSpotlightEval(false);
      return;
    }
    if (spotlightRafId) cancelAnimationFrame(spotlightRafId);
    spotlightRafId = requestAnimationFrame(() => {
      spotlightRafId = null;
      evaluateSpotlightCandidates();
    });
  }, 240);
}

function handleGlobalSpotlightTouchStart() {
  isTouchGestureActive = true;
}

function handleGlobalSpotlightTouchEnd() {
  isTouchGestureActive = false;
  scheduleSpotlightEval(false);
}

function handleGlobalSpotlightScrollOrResize() {
  scheduleSpotlightEval(false);
}

function stopAllSpotlightPreviews() {
  if (spotlightThrottleTimer) {
    clearTimeout(spotlightThrottleTimer);
    spotlightThrottleTimer = null;
  }
  if (spotlightFollowupTimer) {
    clearTimeout(spotlightFollowupTimer);
    spotlightFollowupTimer = null;
  }
  if (spotlightRafId) {
    cancelAnimationFrame(spotlightRafId);
    spotlightRafId = null;
  }
  if (currentSpotlightId !== null) {
    currentSpotlightId = null;
    broadcastSpotlightState();
  }
}

function handleGlobalSpotlightImmediate() {
  if (typeof document !== "undefined" && document.hidden) {
    stopAllSpotlightPreviews();
    return;
  }
  scheduleSpotlightEval(true);
}

function handleGlobalSpotlightPauseMedia(e) {
  if (e?.detail?.except === "spotlight") return;
  stopAllSpotlightPreviews();
}

function ensureGlobalSpotlightListeners() {
  if (globalSpotlightListenersBound) return;
  globalSpotlightListenersBound = true;
  window.addEventListener("scroll", handleGlobalSpotlightScrollOrResize, { capture: true, passive: true });
  window.addEventListener("resize", handleGlobalSpotlightScrollOrResize, { passive: true });
  window.addEventListener("touchstart", handleGlobalSpotlightTouchStart, { capture: true, passive: true });
  window.addEventListener("touchend", handleGlobalSpotlightTouchEnd, { capture: true, passive: true });
  window.addEventListener("touchcancel", handleGlobalSpotlightTouchEnd, { capture: true, passive: true });
  document.addEventListener("visibilitychange", handleGlobalSpotlightImmediate);
  window.addEventListener("playbackSettingsChanged", handleGlobalSpotlightImmediate);
  window.addEventListener("pauseAllMedia", handleGlobalSpotlightPauseMedia);
}

function cleanupGlobalSpotlightListenersIfEmpty() {
  if (!globalSpotlightListenersBound || spotlightCandidates.size > 0) return;
  globalSpotlightListenersBound = false;
  if (spotlightThrottleTimer) {
    clearTimeout(spotlightThrottleTimer);
    spotlightThrottleTimer = null;
  }
  if (spotlightFollowupTimer) {
    clearTimeout(spotlightFollowupTimer);
    spotlightFollowupTimer = null;
  }
  if (spotlightRafId) {
    cancelAnimationFrame(spotlightRafId);
    spotlightRafId = null;
  }
  window.removeEventListener("scroll", handleGlobalSpotlightScrollOrResize, { capture: true });
  window.removeEventListener("resize", handleGlobalSpotlightScrollOrResize);
  window.removeEventListener("touchstart", handleGlobalSpotlightTouchStart, { capture: true });
  window.removeEventListener("touchend", handleGlobalSpotlightTouchEnd, { capture: true });
  window.removeEventListener("touchcancel", handleGlobalSpotlightTouchEnd, { capture: true });
  document.removeEventListener("visibilitychange", handleGlobalSpotlightImmediate);
  window.removeEventListener("playbackSettingsChanged", handleGlobalSpotlightImmediate);
  window.removeEventListener("pauseAllMedia", handleGlobalSpotlightPauseMedia);
}

function VideoCard({ video, onOpen, showDetails = true, priority = false, isAnyModalOpen = false, onCreatorClick, surface = "home" }) {
  const cardRef = useRef(null);
  const frameRef = useRef(null);
  const thumbImgRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const lastLoopSeekRef = useRef(0);
  const hasRecordedImpressionRef = useRef(false);
  const instanceIdRef = useRef(`vc_${++nextSpotlightSeq}`);
  const [isHovered, setIsHovered] = useState(false);
  const isHoveredRef = useRef(false);
  const isInViewportRef = useRef(false);
  const [isVisible, setIsVisible] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isSpotlight, setIsSpotlight] = useState(false);
  const [playbackPrefs, setPlaybackPrefs] = useState(() => getPlaybackPrefs());

  const videoKey = `${video.chat_id || ""}:${video.message_id || video.id || ""}`;
  const isPremiumCard = Boolean(video.category === "premium" || video.is_premium);
  const albumClipCount = Math.max(
    1,
    Number(video.group_count || (Array.isArray(video.group_videos) ? video.group_videos.length : 1) || 1)
  );
  const isAlbumCard = Boolean(video.is_group && albumClipCount > 1);
  const [unlockTick, setUnlockTick] = useState(0);
  const isPremiumUnlocked = !isPremiumCard || Boolean(unlockTick >= 0 && isUserSubscribedToCreator(null, video));
  const unlockStars = isPremiumCard && !isPremiumUnlocked ? getPremiumVideoUnlockStars(video) : 0;

  useEffect(() => {
    if (!isPremiumCard) return;
    const onUnlockOrRefresh = (e) => {
      const d = e?.detail;
      if (e.type === "refreshUser" || !d?.message_id || String(d.message_id) === String(video.message_id) || (video.media_group_id && d.media_group_id === video.media_group_id)) {
        setUnlockTick((t) => t + 1);
      }
    };
    window.addEventListener("videoUnlocked", onUnlockOrRefresh);
    window.addEventListener("refreshUser", onUnlockOrRefresh);
    return () => {
      window.removeEventListener("videoUnlocked", onUnlockOrRefresh);
      window.removeEventListener("refreshUser", onUnlockOrRefresh);
    };
  }, [isPremiumCard, video.message_id, video.media_group_id]);

  const [resolvedVideoUrl, setResolvedVideoUrl] = useState(() => (
    video.video_url || spotlightPreviewUrlCache.get(videoKey) || null
  ));

  useEffect(() => {
    setResolvedVideoUrl(video.video_url || spotlightPreviewUrlCache.get(videoKey) || null);
  }, [video.video_url, videoKey]);

  useEffect(() => {
    const onPrefChange = () => setPlaybackPrefs(getPlaybackPrefs());
    window.addEventListener("playbackSettingsChanged", onPrefChange);
    return () => window.removeEventListener("playbackSettingsChanged", onPrefChange);
  }, []);

  const resumeRatio = useMemo(() => {
    const dur = Number(video.duration || 0);
    if (dur < 10) return 0;
    const savedPos = getSavedResumePosition(video.message_id, video.last_position_seconds);
    if (savedPos < 3) return 0;
    const ratio = savedPos / dur;
    if (ratio >= 0.92) return 0;
    return Math.min(0.95, Math.max(0.04, ratio));
  }, [video.duration, video.message_id, video.last_position_seconds]);

  const thumbSrc = useMemo(() => {
    let url = video.thumbnail_url;
    if (!url && video.chat_id && video.message_id) {
      if (video.chat_id === "internal") {
        url = `https://bucket.naijahomemade.com/thumbs/internal_${video.message_id}.jpg`;
      } else {
        url = `/api/thumbnail?chat_id=${video.chat_id}&message_id=${video.message_id}`;
      }
    }
    if (!url) return '';
    // Canonicalize internal URLs directly to CDN (bypasses 301 redirects completely)
    if (url.includes('chat_id=internal') && url.includes('message_id=')) {
      const match = url.match(/message_id=([^&]+)/);
      if (match && match[1]) {
        return `https://bucket.naijahomemade.com/thumbs/internal_${match[1]}.jpg`;
      }
    }
    if (url.includes('/api/thumb?')) {
      url = url.replace('/api/thumb?', '/api/thumbnail?');
    }
    if (url.startsWith('/')) {
      url = `${APP_CONFIG.apiUrl}${url}`;
    }
    return url;
  }, [video.thumbnail_url, video.chat_id, video.message_id]);

  const [thumbOverrideSrc, setThumbOverrideSrc] = useState(null);
  const activeThumbSrc = thumbOverrideSrc || thumbSrc;

  const [isImgLoaded, setIsImgLoaded] = useState(() => {
    if (!activeThumbSrc) return false;
    return loadedThumbnailsCache.has(activeThumbSrc);
  });

  useEffect(() => {
    setThumbOverrideSrc(null);
    setHasError(false);
    setIsImgLoaded(Boolean(thumbSrc && loadedThumbnailsCache.has(thumbSrc)));
  }, [thumbSrc]);

  useEffect(() => {
    const imgEl = thumbImgRef.current;
    if (!imgEl || !imgEl.complete) return;
    if (imgEl.naturalWidth > 0) {
      if (activeThumbSrc) loadedThumbnailsCache.add(activeThumbSrc);
      setIsImgLoaded(true);
    } else if (activeThumbSrc && !hasError) {
      const repairUrl = buildRepairThumbnailUrl(video, activeThumbSrc);
      if (repairUrl && !thumbOverrideSrc) {
        setThumbOverrideSrc(repairUrl);
      } else {
        setIsImgLoaded(true);
        setHasError(true);
      }
    }
  }, [activeThumbSrc, hasError, thumbOverrideSrc, video]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const nextVis = Boolean(entry.isIntersecting);
        isInViewportRef.current = nextVis;
        if (nextVis && !hasRecordedImpressionRef.current && video?.message_id) {
          hasRecordedImpressionRef.current = true;
          recordCardImpression(video.message_id, surface, video.category || "general");
        }
        setIsVisible((prev) => (prev === nextVis ? prev : nextVis));
      },
      { threshold: 0, rootMargin: "120px 0px" }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [surface, video?.message_id, video?.category]);

  const isEligibleForSpotlight = (showDetails || isHovered) && !isAnyModalOpen && (!isPremiumCard || isPremiumUnlocked) && !hasError && !failedPreviewKeys.has(videoKey) && Boolean(video.chat_id && video.message_id);
  const isEligibleRef = useRef(isEligibleForSpotlight);
  useEffect(() => {
    isEligibleRef.current = isEligibleForSpotlight;
    if (!isEligibleForSpotlight) {
      if (currentSpotlightId === instanceIdRef.current) {
        currentSpotlightId = null;
      }
      setIsSpotlight(false);
      pauseMediaElement(videoRef.current);
    }
    scheduleSpotlightEval(true);
  }, [isEligibleForSpotlight]);

  useEffect(() => {
    const id = instanceIdRef.current;
    ensureGlobalSpotlightListeners();
    spotlightCandidates.set(id, {
      id,
      getCardEl: () => cardRef.current,
      getFrameEl: () => frameRef.current,
      isInViewport: () => isInViewportRef.current,
      isEligible: () => isEligibleRef.current,
      isHovered: () => isHoveredRef.current,
      onSpotlightChange: (activeId) => {
        const nextIsSpot = activeId === id;
        setIsSpotlight((prev) => (prev === nextIsSpot ? prev : nextIsSpot));
      },
    });
    scheduleSpotlightEval(false);

    const currentVideoEl = videoRef.current;
    return () => {
      spotlightCandidates.delete(id);
      if (currentSpotlightId === id) {
        currentSpotlightId = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      clearElementFallbackState(currentVideoEl);
      pauseMediaElement(currentVideoEl, { detach: true, resetTime: true });
      cleanupGlobalSpotlightListenersIfEmpty();
    };
  }, []);

  useEffect(() => {
    isHoveredRef.current = isHovered;
    scheduleSpotlightEval(true);
  }, [isHovered]);

  const canAutoplay = playbackPrefs.autoplayVideos && !playbackPrefs.dataSaver;
  const shouldPlaySpotlight = Boolean(!isAnyModalOpen && isSpotlight && isVisible && canAutoplay && (!isPremiumCard || isPremiumUnlocked));

  // Resolve video_url on demand strictly for the active spotlight card (never fetches offscreen or non-spotlight cards)
  useEffect(() => {
    if (!shouldPlaySpotlight) return;
    if (resolvedVideoUrl) return;
    if (!video.chat_id || !video.message_id) return;

    const controller = new AbortController();
    let cancelled = false;
    const settleDelay = isHoveredRef.current ? 0 : 150;

    const timer = setTimeout(() => {
      const token = localStorage.getItem("token");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      fetch(
        `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&noview=1`,
        { headers, signal: controller.signal }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled) return;
          if (data?.video_url) {
            rememberBounded(spotlightPreviewUrlCache, videoKey, data.video_url);
            setResolvedVideoUrl(data.video_url);
          } else {
            rememberBounded(failedPreviewKeys, videoKey);
            scheduleSpotlightEval(true);
          }
        })
        .catch((err) => {
          if (err?.name !== "AbortError" && !cancelled) {
            rememberBounded(failedPreviewKeys, videoKey);
            scheduleSpotlightEval(true);
          }
        });
    }, settleDelay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [shouldPlaySpotlight, resolvedVideoUrl, video.chat_id, video.message_id, videoKey]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    if (shouldPlaySpotlight && resolvedVideoUrl) {
      lastLoopSeekRef.current = 0;
      if (resolvedVideoUrl.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
        const hls = new window.Hls({ startLevel: 0, capLevelToPlayerSize: true });
        hlsRef.current = hls;
        hls.loadSource(resolvedVideoUrl);
        hls.attachMedia(el);
        hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
          try { el.currentTime = 0; } catch (_) {}
          el.muted = true;
          safePlay(el);
        });
        hls.on(window.Hls.Events.ERROR, (_ev, data) => {
          if (data?.fatal) {
            hls.destroy();
            hlsRef.current = null;
            rememberBounded(failedPreviewKeys, videoKey);
            scheduleSpotlightEval(true);
          }
        });
      } else {
        if (el.src !== resolvedVideoUrl) el.src = resolvedVideoUrl;
        try { el.currentTime = 0; } catch (_) {}
        el.muted = true;
        safePlay(el);
      }
    } else {
      el.pause();
      setIsVideoReady(false);
      try {
        el.currentTime = 0;
        if (el.getAttribute("src")) {
          el.removeAttribute("src");
          el.load();
        }
      } catch (_) {}
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    }

    const currentEl = el;
    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      pauseMediaElement(currentEl, { detach: true });
    };
  }, [shouldPlaySpotlight, resolvedVideoUrl, videoKey]);

  return (
    <a
      ref={cardRef}
      href={`${APP_CONFIG.apiUrl}/v/${video.message_id}`}
      className={`${isSpotlight ? "nhm-atelier-card nhm-spotlight-active" : "nhm-atelier-card"}${!showDetails ? " nhm-gallery-tile" : ""}`}
      data-spotlight-active={isSpotlight ? "true" : "false"}
      onClick={(e) => {
        e.preventDefault(); 
        onOpen(video, e);   
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        display: "flex", 
        flexDirection: "column",
        background: "transparent", 
        borderRadius: showDetails ? "10px" : "2px",
        width: "100%", 
        cursor: "pointer", 
        position: "relative",
        outline: "none",
        textDecoration: "none", 
        color: "inherit"        
      }}
    >
      {isAlbumCard && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "-4px",
            left: "8px",
            right: "8px",
            height: "4px",
            borderRadius: "6px 6px 0 0",
            background: "rgba(255, 255, 255, 0.16)",
            pointerEvents: "none",
            zIndex: 1
          }}
        />
      )}
      <div
        ref={frameRef}
        className="nhm-atelier-frame"
        style={{ 
          position: "relative", 
          width: "100%", 
          aspectRatio: "9/16",
          background: "#16181d", 
          overflow: "hidden",
          contain: "layout style",
          boxSizing: "border-box",
          borderRadius: showDetails ? "10px" : "2px",
          border: "none",
          outline: "none",
          flexShrink: 0
        }}
      >
        
        {!isImgLoaded && !hasError && (
          <div className="nhm-card-skeleton" />
        )}

        {(!activeThumbSrc || hasError) && (
          <div style={{
            position: "absolute",
            inset: 0,
            zIndex: 2,
            backgroundColor: "#16161a",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}>
            <Play size={24} color="rgba(255,255,255,0.22)" fill="rgba(255,255,255,0.08)" />
          </div>
        )}

        {activeThumbSrc && !hasError && (
          <img 
            ref={thumbImgRef}
            src={activeThumbSrc} 
            alt={video.caption ? `${video.caption} - Naija video thumbnail` : "Naija video thumbnail"}
            aria-label="Thumbnail"
            referrerPolicy="no-referrer-when-downgrade"
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            fetchPriority={priority ? "high" : "auto"}
            onLoad={(e) => {
              markThumbnailDecoded(activeThumbSrc);
              setIsImgLoaded(true);
              const w = e.currentTarget.naturalWidth;
              const h = e.currentTarget.naturalHeight;
              if (w > 0 && h > 0) {
                cacheVideoDimensions(video, w, h);
                if (activeThumbSrc) cacheVideoDimensions(activeThumbSrc, w, h);
              }
            }}
            onError={(e) => {
              const failedUrl = e.currentTarget.currentSrc || e.currentTarget.getAttribute("src") || "";
              const repairUrl = buildRepairThumbnailUrl(video, failedUrl);
              if (repairUrl && !thumbOverrideSrc) {
                setThumbOverrideSrc(repairUrl);
                return;
              }
              setIsImgLoaded(true); 
              setHasError(true);
            }}
            style={{
              width: "100%", height: "100%", 
              objectFit: "cover", 
              borderRadius: "inherit",
              position: "absolute", inset: 0, zIndex: 2,
              opacity: isImgLoaded ? 1 : 0,
              transition: loadedThumbnailsCache.has(activeThumbSrc) ? "none" : "opacity 0.18s ease-out"
            }}
          />
        )}

        {(shouldPlaySpotlight && resolvedVideoUrl) && (
          <video
            ref={videoRef}
            referrerPolicy="no-referrer-when-downgrade"
            preload="none" 
            muted loop playsInline
            controlsList="nodownload noplaybackrate noremoteplayback"
            disablePictureInPicture
            disableRemotePlayback
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDragStart={(e) => e.preventDefault()}
            onLoadedMetadata={(e) => {
              const w = e.currentTarget.videoWidth;
              const h = e.currentTarget.videoHeight;
              if (w > 0 && h > 0) {
                cacheVideoDimensions(video, w, h);
              }
            }}
            onPlaying={() => setIsVideoReady(true)}
            onError={async (e) => {
              const el = e.currentTarget;
              const errCode = el?.error?.code;
              const currentSrc = el?.currentSrc || el?.getAttribute?.("src") || resolvedVideoUrl || "";
              if (!currentSrc || Number(errCode) === 1) return;
              const recovered = await recoverMediaElementWithR2Fallback({
                element: el,
                currentUrl: currentSrc,
                chatId: video?.chat_id,
                messageId: video?.message_id,
                errCode,
                reason: "spotlight_error",
                onRecovered: (signedUrl) => {
                  rememberBounded(spotlightPreviewUrlCache, videoKey, signedUrl);
                  setResolvedVideoUrl(signedUrl);
                },
              });
              if (!recovered) {
                rememberBounded(failedPreviewKeys, videoKey);
                scheduleSpotlightEval(true);
              }
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (!shouldPlaySpotlight || el.paused) return;
              if (el.currentTime >= SPOTLIGHT_LOOP_SECONDS) {
                const now = Date.now();
                if (now - lastLoopSeekRef.current > 350) {
                  lastLoopSeekRef.current = now;
                  try {
                    el.currentTime = 0;
                    if (el.paused) safePlay(el);
                  } catch (_) {}
                }
              }
            }}
            style={{ 
              width: "100%", height: "100%", objectFit: "cover", 
              borderRadius: "inherit",
              position: "absolute", inset: 0, zIndex: 3,
              opacity: isVideoReady ? 1 : 0, 
              transition: "opacity 0.24s ease",
              userSelect: "none",
              WebkitUserSelect: "none",
              WebkitTouchCallout: "none"
            }}
          />
        )}

        {/* Subtle lower-edge legibility gradient keeping center subject vibrant */}
        <div style={{
          position: "absolute", 
          inset: 0, 
          zIndex: 4, 
          borderRadius: "inherit", 
          pointerEvents: "none", 
          background: "linear-gradient(180deg, transparent 62%, rgba(9, 9, 11, 0.52) 100%)"
        }} />
        
        {isAlbumCard && (
          <div
            data-videocard-album-badge="true"
            style={{
              position: "absolute",
              top: "8px",
              right: "8px",
              background: "rgba(9, 9, 11, 0.78)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              padding: "4px 8px",
              borderRadius: "9999px",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              color: "#f4f4f5",
              fontSize: "10.5px",
              fontWeight: "700",
              fontVariantNumeric: "tabular-nums",
              lineHeight: 1,
              zIndex: 11,
              pointerEvents: "none",
              boxShadow: "0 2px 8px rgba(0, 0, 0, 0.35)"
            }}
          >
            <Layers size={11} strokeWidth={2.2} color="#f4f4f5" />
            <span>{albumClipCount}</span>
          </div>
        )}

        {isPremiumCard && (
          <AtelierStarUnlockTag
            stars={unlockStars}
            unlocked={isPremiumUnlocked}
            compact
            style={{
              position: "absolute",
              top: "9px",
              left: "9px",
              zIndex: 11
            }}
          />
        )}

        {!isPremiumCard && (
          <div
            data-videocard-views="true"
            style={{
              position: "absolute",
              bottom: 8,
              left: 9,
              zIndex: 10,
              display: "flex",
              alignItems: "center",
              gap: 4,
              pointerEvents: "none"
            }}
          >
            <Play size={9} fill="#f2efe9" strokeWidth={0} />
            <span
              className="nhm-tabular"
              style={{
                color: "#f2efe9",
                fontSize: "10.5px",
                fontWeight: "600",
                letterSpacing: "0.01em",
                textShadow: "0 1px 3px rgba(0, 0, 0, 0.9)"
              }}
            >
              {Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(video.views || 0))}
            </span>
          </div>
        )}

        {resumeRatio > 0 && (
          <div style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: "2px",
            background: "rgba(255, 255, 255, 0.14)",
            zIndex: 12,
            pointerEvents: "none"
          }}>
            <div style={{
              height: "100%",
              width: `${Math.round(resumeRatio * 100)}%`,
              background: "#4b5563"
            }} />
          </div>
        )}
      </div>

      {showDetails && (
        <div
          style={{
            padding: "12px 4px",
            display: "flex",
            flexDirection: "column",
            flexShrink: 0
          }}
        >
          <p style={captionTextStyle}>
            {renderClickableCaption(video.caption || APP_CONFIG.defaultCaption, onCreatorClick)}
          </p>
          
          <div 
            style={{ ...userInfoRowStyle, cursor: (video.uploader_handle || video.uploader_name) ? "pointer" : "default" }}
            onClick={(e) => {
              const handle = video.uploader_handle || video.uploader_name;
              if (handle) {
                e.preventDefault();
                e.stopPropagation();
                if (onCreatorClick) {
                  onCreatorClick(handle);
                } else {
                  window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: handle }));
                }
              }
            }}
            title={video.uploader_handle ? `View @${video.uploader_handle}'s profile` : (video.uploader_name ? `View ${video.uploader_name}'s profile` : "")}
          >
            <div style={avatarWrapperStyle}>
               <img 
                 src={resolveAvatar(video.avatar_url || (video.uploader_id ? `${APP_CONFIG.apiUrl}/avatar.jpg?user_id=${video.uploader_id}&v=2` : (video.uploader_handle ? `${APP_CONFIG.apiUrl}/avatar.jpg?username=${encodeURIComponent(video.uploader_handle)}&v=2` : "")), getPostDisplayName(video), video.uploader_id || video.uploader_handle)}
                 alt={getPostDisplayName(video)}
                 loading="lazy"
                 decoding="async"
                 onError={(e) => handleAvatarError(e, getPostDisplayName(video), video.uploader_id || video.uploader_handle)}
                 style={{ width: "100%", height: "100%", objectFit: "cover" }}
               />
            </div>
            <span style={getCreatorDisplayNameStyle(video.uploader_handle || video.creator_username || video.creator?.username || getPostDisplayName(video), getPostDisplayName(video), uploaderNameStyle)}>
              {getPostDisplayName(video)}
            </span>
            {Boolean(video?.is_verified) && (
              <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />
            )}
            {(video.uploader_handle || video.creator_username || video.creator?.username) && (
              <span style={{ fontSize: "11px", color: "#9ca3af", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flexShrink: 1, minWidth: 0 }}>
                @{String(video.uploader_handle || video.creator_username || video.creator?.username).replace(/^@/, '')}
              </span>
            )}
            {video.created_at && (
              <span style={postDateStyle}>
                &middot; {formatTwitterDate(video.created_at)}
              </span>
            )}
          </div>
        </div>
      )}

    </a>
  );
}

export default React.memo(VideoCard, (prevProps, nextProps) => {
  return (
    prevProps.video.id === nextProps.video.id &&
    prevProps.video.message_id === nextProps.video.message_id &&
    prevProps.video.media_group_id === nextProps.video.media_group_id &&
    prevProps.video.is_group === nextProps.video.is_group &&
    prevProps.video.group_count === nextProps.video.group_count &&
    prevProps.video.is_premium === nextProps.video.is_premium &&
    prevProps.video.category === nextProps.video.category &&
    prevProps.video.caption === nextProps.video.caption &&
    prevProps.video.views === nextProps.video.views &&
    prevProps.video.likes === nextProps.video.likes &&
    prevProps.priority === nextProps.priority &&
    prevProps.showDetails === nextProps.showDetails &&
    prevProps.video.thumbnail_url === nextProps.video.thumbnail_url &&
    prevProps.video.is_unlocked === nextProps.video.is_unlocked &&
    prevProps.video.subscription_price === nextProps.video.subscription_price
  );
});

const captionTextStyle = { margin: "0 0 7px 0", fontSize: "13px", color: "#e5e7eb", lineHeight: "1.42", display: "-webkit-box", WebkitLineClamp: "2", WebkitBoxOrient: "vertical", overflow: "hidden", fontWeight: "500", letterSpacing: "-0.005em" };
const userInfoRowStyle = { display: "flex", alignItems: "center", gap: "7px" };
const avatarWrapperStyle = { width: "18px", height: "18px", borderRadius: "50%", background: "#17191d", overflow: "hidden", flexShrink: 0, border: "1px solid #2e323b" };
const uploaderNameStyle = { fontSize: "12.5px", color: "#f3f4f6", fontWeight: "700", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "155px", letterSpacing: "-0.01em" };
const postDateStyle = { fontSize: "11px", color: "#9ca3af", whiteSpace: "nowrap", flexShrink: 0 };