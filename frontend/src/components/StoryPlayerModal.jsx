import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { Eye, Sparkles, Trash2, Loader2, Check, Plus, X } from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";
import { APP_CONFIG } from "../config";
import { dispatchPauseAllMedia, pauseMediaElement } from "../utils/viewer";
import { promptLogin, promptEmailVerification, showToast } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { isSessionAdExempt } from "../utils/subscription";
import { trackEvent, reportPlaybackError } from "../utils/behaviorTracker";
import {
  recoverMediaElementWithR2Fallback,
  clearElementFallbackState,
  isSignedR2Url,
  stripMediaQuery,
  safePlay
} from "../utils/mediaFallback";
import { triggerHaptic } from "../utils/haptics";

function getStoryMediaUrl(item) {
  return item?.video_url || item?.raw_video_url || "";
}

function isStoryImageItem(item) {
  if (!item) return false;
  if (item.media_type === "image") return true;
  const clean = String(getStoryMediaUrl(item)).split("?")[0].toLowerCase();
  return /\.(jpe?g|png|webp)$/.test(clean);
}

function formatStoryTimeAgo(story) {
  if (!story) return "";
  let ts = null;
  if (story.created_at) {
    ts = new Date(story.created_at).getTime();
  } else if (story.expires_at) {
    ts = new Date(story.expires_at).getTime() - 24 * 60 * 60 * 1000;
  }
  if (!ts || isNaN(ts)) return "";

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function StoryPlayerModal({ isOpen, onClose, story, stories, creator, zIndex = 1000220 }) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const handleSafeClose = useModalHistory(isOpen, onClose, "storyPlayer", { lockScroll: isDesktop });

  // 🟢 DUAL-PLAYER PING-PONG SLOTS (0ms Instant Transitions, No DOM Re-mounts)
  const videoRef0 = useRef(null);
  const videoRef1 = useRef(null);
  const containerRef = useRef(null);

  const [activeSlot, setActiveSlot] = useState(0); // 0 or 1
  const [currentIndex, setCurrentIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isAdShowing, setIsAdShowing] = useState(false);
  const activeSlotRef = useRef(0);
  const isPausedRef = useRef(false);
  activeSlotRef.current = activeSlot;
  isPausedRef.current = isPaused;

  // Owner action sheets & image-slide timer state
  const [removedStoryIds, setRemovedStoryIds] = useState(() => new Set());
  const [ownerSheet, setOwnerSheet] = useState(null); // null | "viewers" | "highlight" | "delete"
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewersMap, setViewersMap] = useState({});
  const [highlightsList, setHighlightsList] = useState([]);
  const [highlightsLoading, setHighlightsLoading] = useState(false);
  const [newHighlightTitle, setNewHighlightTitle] = useState("");
  const [savingHighlight, setSavingHighlight] = useState(false);
  const [deletingStory, setDeletingStory] = useState(false);
  const imageElapsedMsRef = useRef(0);

  useEffect(() => {
    const handleResize = () => {
      setIsDesktop(window.innerWidth > 768);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const zoneId = APP_CONFIG.ads?.storyInterstitialZoneId || "5968872";

  // Check if current user is exempt from ads (VIP subscriber, creator, admin, email-verified)
  const isAdExempt = isOpen ? isSessionAdExempt(null) : false;

  const pauseTimeoutRef = useRef(null);
  const pointerStartRef = useRef({ time: 0, x: 0, y: 0, isHolding: false });
  const lastNavTimeRef = useRef(0);
  const stallTimerRef = useRef(null);
  const waitingSpinnerTimerRef = useRef(null);
  const slotResumeTimeRef = useRef({ 0: 0, 1: 0 });
  const slotRetryCountRef = useRef({ 0: 0, 1: 0 });

  const clearStoryStallTimers = useCallback(() => {
    if (waitingSpinnerTimerRef.current) {
      clearTimeout(waitingSpinnerTimerRef.current);
      waitingSpinnerTimerRef.current = null;
    }
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  // Normalize list of active stories (excluding any deleted during this session)
  const storyList = useMemo(() => {
    const raw = Array.isArray(stories) && stories.length > 0 ? stories : (story ? [story] : []);
    return raw.filter((s) => s && !removedStoryIds.has(s.id));
  }, [stories, story, removedStoryIds]);

  const safeIndex = Math.min(currentIndex, Math.max(0, storyList.length - 1));
  const currentStory = storyList[safeIndex] || null;
  const isImageStory = isStoryImageItem(currentStory);

  const isOwner = useMemo(() => {
    if (!isOpen || !currentStory) return false;
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null");
      if (!u) return false;
      if (u.role === "admin") return true;
      if (u.id && currentStory.creator_id && Number(u.id) === Number(currentStory.creator_id)) return true;
      const targetUname = String(creator?.username || currentStory.username || "").replace(/^@/, "").toLowerCase();
      if (u.username && targetUname && String(u.username).toLowerCase() === targetUname) return true;
    } catch (_) {}
    return false;
  }, [isOpen, currentStory, creator?.username]);

  // Helper to retrieve the currently active video DOM element
  const getActiveVideo = useCallback(() => {
    return activeSlot === 0 ? videoRef0.current : videoRef1.current;
  }, [activeSlot]);

  useEffect(() => {
    if (!isOpen) {
      clearStoryStallTimers();
      setRemovedStoryIds(new Set());
      setOwnerSheet(null);
      setNewHighlightTitle("");
      setIsPaused(false);
    }
  }, [isOpen, clearStoryStallTimers]);

  // Enforce authentication & email verification: Only verified users can view stories
  useEffect(() => {
    if (isOpen) {
      const token = localStorage.getItem("token");
      if (!token) {
        promptLogin("view story");
        handleSafeClose();
        return;
      }
      const userStr = localStorage.getItem("user");
      try {
        const u = userStr ? JSON.parse(userStr) : null;
        if (u && !u.email_verified && u.role !== "admin") {
          promptEmailVerification({ reason: "story", email: u.email || "" });
          handleSafeClose();
          return;
        }
      } catch (_) {}
    }
  }, [isOpen, handleSafeClose]);

  // 🟢 Pause background feed videos when story modal is open, resume when closed
  useEffect(() => {
    if (isOpen) {
      dispatchPauseAllMedia({
        except: "story",
        exceptElements: [videoRef0.current, videoRef1.current]
      });
      window.dispatchEvent(new CustomEvent("pauseMainVideo"));
    }

    const handleGlobalPause = (e) => {
      if (e?.detail?.except === "story") return;
      pauseMediaElement(videoRef0.current);
      pauseMediaElement(videoRef1.current);
    };
    window.addEventListener("pauseAllMedia", handleGlobalPause);

    return () => {
      window.removeEventListener("pauseAllMedia", handleGlobalPause);
      pauseMediaElement(videoRef0.current, { detach: true, resetTime: true });
      pauseMediaElement(videoRef1.current, { detach: true, resetTime: true });
      window.dispatchEvent(new CustomEvent("resumeMainVideo"));
    };
  }, [isOpen]);

  // 🟢 Mobile Fullpage Interstitial Ad (ExoClick Zone 5968872) for Non-Exempt Users
  useEffect(() => {
    if (!isOpen || isAdExempt) return;

    // 1. Ensure ad-provider script exists in document
    if (!document.querySelector('script[src*="ad-provider.js"]')) {
      const s = document.createElement("script");
      s.async = true;
      s.type = "application/javascript";
      s.src = "https://a.pemsrv.com/ad-provider.js";
      document.head.appendChild(s);
    }

    // 2. Request ad serving via AdProvider queue
    try {
      (window.AdProvider = window.AdProvider || []).push({ serve: {} });
    } catch (err) {
      console.warn("[EXOCLICK STORY AD] Push error:", err);
    }

    // 3. Monitor ad appearance / visibility
    const checkAdVisibility = () => {
      const adEl = document.getElementById(`ad_${zoneId}`) || document.querySelector(".ex-over-top");
      if (!adEl) return false;
      try {
        const style = window.getComputedStyle(adEl);
        return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
      } catch (_) {
        return adEl.style.display !== "none";
      }
    };

    let adOpenedAt = 0;
    const handleAdOpened = () => {
      adOpenedAt = Date.now();
      setIsAdShowing(true);
      const activeVid = getActiveVideo();
      if (activeVid && !activeVid.paused) {
        try { activeVid.pause(); } catch (_) {}
      }
      localStorage.setItem("last_ad_timestamp", Date.now().toString());
      trackEvent("ad_trigger", {
        event_category: "ads",
        target_type: "story_interstitial",
        target_id: String(zoneId),
        dedupMs: 1500,
      });
    };

    const handleAdClosed = () => {
      setIsAdShowing(false);
      if (adOpenedAt > 0) {
        trackEvent("ad_close", {
          event_category: "ads",
          target_type: "story_interstitial",
          target_id: String(zoneId),
          duration_ms: Math.max(0, Date.now() - adOpenedAt),
        });
        adOpenedAt = 0;
      }
      const activeVid = getActiveVideo();
      if (activeVid) {
        safePlay(activeVid);
      }
    };

    // MutationObserver to detect when ad element is created, becomes visible, or removed
    let lastKnownVisible = false;
    const observer = new MutationObserver(() => {
      const isVisible = checkAdVisibility();
      if (isVisible && !lastKnownVisible) {
        lastKnownVisible = true;
        handleAdOpened();
      } else if (!isVisible && lastKnownVisible) {
        lastKnownVisible = false;
        handleAdClosed();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"]
    });

    // Custom event listeners dispatched by ExoClick ad-provider
    const onCreativeDisplayed = (e) => {
      if (!e?.detail?.id || e.detail.id === `ad_${zoneId}`) {
        if (!lastKnownVisible) {
          lastKnownVisible = true;
          handleAdOpened();
        }
      }
    };

    window.addEventListener(`creativeDisplayed-${zoneId}`, onCreativeDisplayed);
    window.addEventListener("creativeDisplayed", onCreativeDisplayed);

    // Capture clicks on the close button for zero-delay playback resume
    const onDocClick = (e) => {
      if (e.target && e.target.closest && (e.target.closest(".ex-over-btn") || e.target.closest(".ex-over-btn-container"))) {
        setTimeout(() => {
          if (lastKnownVisible) {
            lastKnownVisible = false;
            handleAdClosed();
          }
        }, 60);
      }
    };
    document.addEventListener("click", onDocClick, true);

    // Initial check in case ad loaded synchronously
    if (checkAdVisibility()) {
      lastKnownVisible = true;
      handleAdOpened();
    }

    // Cleanup on unmount or story close
    return () => {
      observer.disconnect();
      window.removeEventListener(`creativeDisplayed-${zoneId}`, onCreativeDisplayed);
      window.removeEventListener("creativeDisplayed", onCreativeDisplayed);
      document.removeEventListener("click", onDocClick, true);

      // Clean up any open ad overlays
      const adEl = document.getElementById(`ad_${zoneId}`);
      if (adEl) {
        try { adEl.remove(); } catch (_) {}
      }
      document.querySelectorAll(".ex-over-top").forEach((el) => {
        try { el.remove(); } catch (_) {}
      });
      // Restore body styles in case ExoClick modified them
      if (document.body && document.body.style && document.body.style.overflow === "hidden") {
        document.body.style.overflow = "";
      }
    };
  }, [isOpen, isAdExempt, zoneId, getActiveVideo]);

  const loadSlotMedia = useCallback((videoEl, storyObj, autoPlay = false, slotIdx = null) => {
    if (!videoEl) return;
    if (slotIdx === 0 || slotIdx === 1) {
      slotResumeTimeRef.current[slotIdx] = 0;
      slotRetryCountRef.current[slotIdx] = 0;
    }
    const url = getStoryMediaUrl(storyObj);
    if (!url || isStoryImageItem(storyObj)) {
      try {
        videoEl.pause();
        videoEl.removeAttribute("src");
        clearElementFallbackState(videoEl);
        videoEl.load();
      } catch (_) {}
      return;
    }
    if (videoEl.src !== url && !videoEl.src.endsWith(url)) {
      clearElementFallbackState(videoEl);
      videoEl.src = url;
    }
    videoEl.currentTime = 0;
    if (autoPlay) {
      safePlay(videoEl);
    } else {
      videoEl.preload = "auto";
      videoEl.load();
    }
  }, []);

  const handleStoryVideoError = useCallback(async (slotIdx, e) => {
    clearStoryStallTimers();
    const videoEl = e.currentTarget;
    const errCode = videoEl?.error?.code;
    const currentSrc = videoEl?.currentSrc || videoEl?.getAttribute?.("src") || "";
    if (!currentSrc || Number(errCode) === 1) return;

    const curPos = Number(videoEl.currentTime || 0);
    const storySnapId = activeSlotRef.current === slotIdx ? currentStory?.id : null;
    const recovered = await recoverMediaElementWithR2Fallback({
      element: videoEl,
      currentUrl: currentSrc,
      errCode,
      reason: "error",
      onRecovered: (signedUrl, cleanFailed) => {
        const liveSrc = stripMediaQuery(videoEl.currentSrc || videoEl.getAttribute?.("src") || "");
        if (liveSrc && liveSrc !== cleanFailed) return;
        if (curPos > 0.25) slotResumeTimeRef.current[slotIdx] = curPos;
        videoEl.src = signedUrl;
        videoEl.load();
        if (activeSlotRef.current === slotIdx && !isPausedRef.current) {
          safePlay(videoEl);
        }
      },
    });
    if (recovered) return;

    if (activeSlotRef.current === slotIdx) {
      setIsVideoReady(true);
      reportPlaybackError({
        component: "StoryPlayerModal",
        targetType: "story",
        targetId: storySnapId || currentStory?.id,
        videoEl,
      });
    }
  }, [currentStory?.id, clearStoryStallTimers]);

  const handleStoryVideoWaiting = useCallback((slotIdx, e) => {
    const videoEl = e.currentTarget;
    if (
      !videoEl ||
      slotIdx !== activeSlotRef.current ||
      videoEl.paused ||
      videoEl.ended ||
      isPausedRef.current ||
      isAdShowing ||
      ownerSheet
    ) {
      return;
    }
    clearStoryStallTimers();
    waitingSpinnerTimerRef.current = setTimeout(() => {
      if (slotIdx === activeSlotRef.current && !isPausedRef.current) {
        setIsVideoReady(false);
      }
    }, 280);
    stallTimerRef.current = setTimeout(async () => {
      const activeEl = slotIdx === 0 ? videoRef0.current : videoRef1.current;
      if (
        !activeEl ||
        slotIdx !== activeSlotRef.current ||
        activeEl.paused ||
        activeEl.ended ||
        activeEl.readyState >= 3 ||
        isPausedRef.current ||
        isAdShowing ||
        ownerSheet
      ) {
        return;
      }
      const curSrc = activeEl.currentSrc || activeEl.getAttribute?.("src") || "";
      const curPos = Number(activeEl.currentTime || 0);
      const recovered = await recoverMediaElementWithR2Fallback({
        element: activeEl,
        currentUrl: curSrc,
        forceRefresh: slotRetryCountRef.current[slotIdx] > 0,
        reason: "stall",
        onRecovered: (signedUrl, cleanFailed) => {
          const liveSrc = stripMediaQuery(activeEl.currentSrc || activeEl.getAttribute?.("src") || "");
          if (liveSrc && liveSrc !== cleanFailed) return;
          if (curPos > 0.25) slotResumeTimeRef.current[slotIdx] = curPos;
          activeEl.src = signedUrl;
          activeEl.load();
          if (activeSlotRef.current === slotIdx && !isPausedRef.current) {
            safePlay(activeEl);
          }
        },
      });
      if (recovered) return;
      if (slotRetryCountRef.current[slotIdx] < 1 && curSrc && !isSignedR2Url(curSrc)) {
        slotRetryCountRef.current[slotIdx] += 1;
        if (curPos > 0.25) slotResumeTimeRef.current[slotIdx] = curPos;
        try {
          const cleanUrl = curSrc.replace(/([?&])_retry=\d+/g, "");
          const retrySep = cleanUrl.includes("?") ? "&" : "?";
          activeEl.src = `${cleanUrl}${retrySep}_retry=${Date.now()}`;
          activeEl.load();
          if (activeSlotRef.current === slotIdx && !isPausedRef.current) {
            safePlay(activeEl);
          }
        } catch (_) {}
      }
    }, 5500);
  }, [clearStoryStallTimers, isAdShowing, ownerSheet]);

  // Initialize Dual-Player on open: Slot 0 plays current, Slot 1 pre-buffers next
  const initListRef = useRef(null);
  useEffect(() => {
    if (!isOpen) {
      initListRef.current = null;
      return;
    }
    if (storyList.length === 0) return;
    // Only re-initialize slide index on open or when incoming props change (not on local slide removal)
    const propKey = `${story?.id || ""}:${stories?.length || 0}`;
    if (initListRef.current === propKey) return;
    initListRef.current = propKey;

    let initIdx = 0;
    if (story?.id) {
      const found = storyList.findIndex((s) => s.id === story.id);
      if (found !== -1) initIdx = found;
    } else {
      const unviewedIdx = storyList.findIndex((s) => !s.has_viewed);
      if (unviewedIdx !== -1) initIdx = unviewedIdx;
    }

    setCurrentIndex(initIdx);
    setActiveSlot(0);
    setProgress(0);
    imageElapsedMsRef.current = 0;
    setIsPaused(false);
    setIsVideoReady(false);

    const currentStoryObj = storyList[initIdx];
    const nextStoryObj = storyList[initIdx + 1];
    loadSlotMedia(videoRef0.current, currentStoryObj, true, 0);
    loadSlotMedia(videoRef1.current, nextStoryObj, false, 1);
  }, [isOpen, story?.id, stories?.length, storyList, loadSlotMedia]);

  // Record story view when player is open and currentStory is loaded
  useEffect(() => {
    if (!isOpen || !currentStory) return;
    const uname = creator?.username || currentStory?.username;
    if (uname && currentStory.id) {
      trackEvent("story_slide_view", {
        target_type: "story",
        target_id: String(currentStory.id),
        category: uname,
        metadata: { story_index: currentIndex, creator_username: uname },
        dedupMs: 1200
      });
    }
    const token = localStorage.getItem("token");
    if (!token) return;

    const recordStoryView = async () => {
      try {
        const uname = creator?.username || currentStory?.username;
        if (!uname || !currentStory.id) return;

        // Optimistically record in local storage for instant responsiveness
        try {
          const tokenPayload = JSON.parse(atob(token.split(".")[1]));
          const userId = tokenPayload?.id;
          if (userId && currentStory.id) {
            const storageKey = `viewed_stories_${userId}`;
            const currentViews = JSON.parse(localStorage.getItem(storageKey) || "[]");
            if (!currentViews.includes(currentStory.id)) {
              currentViews.push(currentStory.id);
              localStorage.setItem(storageKey, JSON.stringify(currentViews));
            }
          }
        } catch (e) {}

        // Dispatch event so avatar rings in explore/profile immediately update
        window.dispatchEvent(
          new CustomEvent("storyViewed", {
            detail: {
              storyId: currentStory.id,
              username: uname
            }
          })
        );

        trackEvent("story_slide_view", {
          target_type: "story",
          target_id: String(currentStory.id),
          category: uname,
          metadata: { story_index: currentIndex, creator_username: uname },
          dedupMs: 1200
        });

        // Send view record to backend
        await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(uname)}/story/view`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ story_id: currentStory.id })
        });
      } catch (err) {
        console.warn("[STORY VIEW RECORD NOTICE]", err);
      }
    };

    recordStoryView();
  }, [isOpen, currentStory?.id, creator?.username, currentStory?.username]);

  // Video time tracking (filtered strictly to the active slot)
  const handleTimeUpdate = (e, slotId) => {
    if (isImageStory) return;
    if (isAdShowing || ownerSheet) {
      const v = e.currentTarget;
      if (v && !v.paused) {
        try { v.pause(); } catch (_) {}
      }
      return;
    }
    if (slotId !== activeSlot) return;
    const v = e.currentTarget;
    const duration = v.duration || (currentStory?.duration ? parseFloat(currentStory.duration) : 15);
    const current = v.currentTime;
    const pct = Math.min(100, (current / duration) * 100);
    setProgress(pct);
  };

  // Jump directly to an arbitrary story segment
  const jumpToStory = useCallback(
    (targetIdx) => {
      if (isAdShowing || ownerSheet) return;
      if (targetIdx === safeIndex) {
        imageElapsedMsRef.current = 0;
        if (!isStoryImageItem(storyList[targetIdx])) {
          const activeVid = getActiveVideo();
          if (activeVid) {
            activeVid.currentTime = 0;
            safePlay(activeVid);
          }
        }
        setProgress(0);
        return;
      }

      const targetStory = storyList[targetIdx];
      if (!targetStory) return;
      const newSlot = activeSlot === 0 ? 1 : 0;

      const currentVid = activeSlot === 0 ? videoRef0.current : videoRef1.current;
      const targetVid = newSlot === 0 ? videoRef0.current : videoRef1.current;

      if (currentVid) {
        try {
          currentVid.pause();
          currentVid.currentTime = 0;
        } catch (_) {}
      }

      loadSlotMedia(targetVid, targetStory, true, newSlot);
      loadSlotMedia(currentVid, storyList[targetIdx + 1], false, activeSlot);

      clearStoryStallTimers();
      imageElapsedMsRef.current = 0;
      setActiveSlot(newSlot);
      setCurrentIndex(targetIdx);
      setProgress(0);
      setIsPaused(false);
      setIsVideoReady(Boolean(isStoryImageItem(targetStory) || (targetVid && targetVid.readyState >= 3)));
    },
    [safeIndex, storyList, activeSlot, getActiveVideo, isAdShowing, ownerSheet, loadSlotMedia, clearStoryStallTimers]
  );

  // Debounced, 0ms latency navigation handlers
  const navigateWithDebounce = useCallback(
    (direction) => {
      const now = Date.now();
      if (now - lastNavTimeRef.current < 250) return;
      lastNavTimeRef.current = now;

      if (direction === "next") {
        if (safeIndex < storyList.length - 1) {
          const nextIdx = safeIndex + 1;
          const nextStoryObj = storyList[nextIdx];
          const newSlot = activeSlot === 0 ? 1 : 0;

          const currentVideo = activeSlot === 0 ? videoRef0.current : videoRef1.current;
          const upcomingVideo = newSlot === 0 ? videoRef0.current : videoRef1.current;

          if (currentVideo) {
            try {
              currentVideo.pause();
              currentVideo.currentTime = 0;
            } catch (_) {}
          }

          loadSlotMedia(upcomingVideo, nextStoryObj, true, newSlot);
          loadSlotMedia(currentVideo, storyList[nextIdx + 1], false, activeSlot);

          clearStoryStallTimers();
          imageElapsedMsRef.current = 0;
          setActiveSlot(newSlot);
          setCurrentIndex(nextIdx);
          setProgress(0);
          setIsPaused(false);
          setIsVideoReady(Boolean(isStoryImageItem(nextStoryObj) || (upcomingVideo && upcomingVideo.readyState >= 3)));
        } else {
          handleSafeClose();
        }
      } else if (direction === "prev") {
        const currentVideo = getActiveVideo();
        if (!isImageStory && currentVideo && currentVideo.currentTime > 2) {
          currentVideo.currentTime = 0;
          setProgress(0);
          safePlay(currentVideo);
          return;
        }

        if (safeIndex > 0) {
          const prevIdx = safeIndex - 1;
          const prevStoryObj = storyList[prevIdx];
          const newSlot = activeSlot === 0 ? 1 : 0;

          const activeVid = activeSlot === 0 ? videoRef0.current : videoRef1.current;
          const targetVid = newSlot === 0 ? videoRef0.current : videoRef1.current;

          if (activeVid) {
            try {
              activeVid.pause();
              activeVid.currentTime = 0;
            } catch (_) {}
          }

          loadSlotMedia(targetVid, prevStoryObj, true, newSlot);
          loadSlotMedia(activeVid, storyList[prevIdx + 1], false, activeSlot);

          clearStoryStallTimers();
          imageElapsedMsRef.current = 0;
          setActiveSlot(newSlot);
          setCurrentIndex(prevIdx);
          setProgress(0);
          setIsPaused(false);
          setIsVideoReady(Boolean(isStoryImageItem(prevStoryObj) || (targetVid && targetVid.readyState >= 3)));
        } else {
          imageElapsedMsRef.current = 0;
          if (!isImageStory && currentVideo) {
            currentVideo.currentTime = 0;
            safePlay(currentVideo);
          }
          setProgress(0);
        }
      }
    },
    [safeIndex, storyList, activeSlot, getActiveVideo, handleSafeClose, isImageStory, loadSlotMedia, clearStoryStallTimers]
  );

  const goToNext = useCallback(() => navigateWithDebounce("next"), [navigateWithDebounce]);
  const goToPrev = useCallback(() => navigateWithDebounce("prev"), [navigateWithDebounce]);

  const handleVideoEnded = () => {
    if (isAdShowing || ownerSheet || isImageStory) return;
    goToNext();
  };

  // Smooth timer progression for image stories
  useEffect(() => {
    imageElapsedMsRef.current = 0;
  }, [currentStory?.id, safeIndex]);

  useEffect(() => {
    if (!isOpen || !isImageStory || !currentStory || isPaused || isAdShowing || ownerSheet) return;
    const rawDur = Number(currentStory.duration || 6);
    const totalMs = Math.max(3, Math.min(15, Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 6)) * 1000;
    const tick = setInterval(() => {
      imageElapsedMsRef.current += 50;
      const pct = Math.min(100, (imageElapsedMsRef.current / totalMs) * 100);
      setProgress(pct);
      if (imageElapsedMsRef.current >= totalMs) {
        clearInterval(tick);
        goToNext();
      }
    }, 50);
    return () => clearInterval(tick);
  }, [isOpen, isImageStory, currentStory, isPaused, isAdShowing, ownerSheet, goToNext]);

  // Owner Viewers, Highlight & Delete Helpers
  const fetchStoryViewers = useCallback(async (storyId, force = false) => {
    if (!storyId || Number.isNaN(Number(storyId))) return;
    if (!force && viewersMap[storyId]) return;
    const token = localStorage.getItem("token");
    if (!token) return;
    setViewersLoading(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories/${storyId}/viewers`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setViewersMap((prev) => ({ ...prev, [storyId]: data }));
      }
    } catch (_) {}
    finally {
      setViewersLoading(false);
    }
  }, [viewersMap]);

  useEffect(() => {
    if (isOpen && isOwner && currentStory?.id && !Number.isNaN(Number(currentStory.id))) {
      fetchStoryViewers(currentStory.id);
    }
  }, [isOpen, isOwner, currentStory?.id, fetchStoryViewers]);

  const ownerUname = String(creator?.username || currentStory?.username || "").replace(/^@/, "").trim();

  const openOwnerSheet = useCallback(async (sheetName) => {
    setOwnerSheet(sheetName);
    setIsPaused(true);
    const activeVid = getActiveVideo();
    if (activeVid && !activeVid.paused) {
      try { activeVid.pause(); } catch (_) {}
    }

    if (sheetName === "viewers" && currentStory?.id) {
      fetchStoryViewers(currentStory.id, true);
    } else if (sheetName === "highlight" && ownerUname) {
      setHighlightsLoading(true);
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(ownerUname)}/highlights`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (res.ok) {
          const data = await res.json();
          setHighlightsList((data.highlights || []).filter((h) => !h.is_auto));
        }
      } catch (_) {}
      finally {
        setHighlightsLoading(false);
      }
    }
  }, [getActiveVideo, currentStory?.id, fetchStoryViewers, ownerUname]);

  const closeOwnerSheet = useCallback(() => {
    setOwnerSheet(null);
    setNewHighlightTitle("");
    setIsPaused(false);
    if (!isImageStory) {
      const activeVid = getActiveVideo();
      if (activeVid) safePlay(activeVid);
    }
  }, [getActiveVideo, isImageStory]);

  const handleAddToExistingHighlight = async (hl) => {
    if (!hl?.id || !currentStory?.id || !ownerUname || savingHighlight) return;
    setSavingHighlight(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(ownerUname)}/highlights/${hl.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ story_id: currentStory.id })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not update highlight");
      showToast(`Added to "${hl.title}"`, "success");
      window.dispatchEvent(new CustomEvent("highlightsUpdated", { detail: { highlight: data.highlight, username: ownerUname } }));
      closeOwnerSheet();
    } catch (err) {
      showToast(err.message || "Failed to add to highlight", "error");
    } finally {
      setSavingHighlight(false);
    }
  };

  const handleCreateHighlightFromStory = async () => {
    const cleanTitle = newHighlightTitle.trim();
    if (!cleanTitle || !currentStory?.id || !ownerUname || savingHighlight) return;
    setSavingHighlight(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(ownerUname)}/highlights`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            title: cleanTitle,
            cover_url: currentStory.thumbnail_url || creator?.avatar_url,
            story_ids: [currentStory.id]
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not create highlight");
      showToast(`Highlight "${cleanTitle}" created!`, "success");
      window.dispatchEvent(new CustomEvent("highlightsUpdated", { detail: { highlight: data.highlight, username: ownerUname } }));
      closeOwnerSheet();
    } catch (err) {
      showToast(err.message || "Failed to create highlight", "error");
    } finally {
      setSavingHighlight(false);
    }
  };

  const handleConfirmDeleteStory = async () => {
    if (!currentStory?.id || deletingStory) return;
    setDeletingStory(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories/${currentStory.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to delete story");

      const deletedId = currentStory.id;
      const remaining = storyList.filter((s) => s.id !== deletedId);
      showToast("Story deleted", "info");
      window.dispatchEvent(new CustomEvent("storiesUpdated", { detail: { action: "deleted", deletedId, username: ownerUname } }));
      window.dispatchEvent(new CustomEvent("highlightsUpdated", { detail: { action: "storyDeleted", deletedId, username: ownerUname } }));

      setOwnerSheet(null);
      setIsPaused(false);
      if (remaining.length === 0) {
        setRemovedStoryIds((prev) => new Set([...prev, deletedId]));
        handleSafeClose();
      } else {
        const nextIdx = Math.min(safeIndex, remaining.length - 1);
        setRemovedStoryIds((prev) => new Set([...prev, deletedId]));
        setCurrentIndex(nextIdx);
        imageElapsedMsRef.current = 0;
        setProgress(0);
        const targetVid = activeSlot === 0 ? videoRef0.current : videoRef1.current;
        const standbyVid = activeSlot === 0 ? videoRef1.current : videoRef0.current;
        loadSlotMedia(targetVid, remaining[nextIdx], true);
        loadSlotMedia(standbyVid, remaining[nextIdx + 1], false);
      }
    } catch (err) {
      showToast(err.message || "Failed to delete story", "error");
    } finally {
      setDeletingStory(false);
    }
  };

  // Suppress native context menus (long-press on mobile / right-click on desktop)
  const handleContextMenu = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    return false;
  }, []);

  // Pointer Down / Move / Up tap, hold, swipe-left/right (prev/next story) & swipe-down (dismiss)
  const storySwipeRef = useRef({
    active: false,
    mode: null, // "horizontal" | "down"
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTs: 0,
    lastTs: 0,
    vx: 0,
    vy: 0,
    hapticFired: false
  });

  const resetStoryDragStyles = useCallback((animate = true) => {
    const el = containerRef.current;
    if (!el) return;
    if (animate) {
      el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 220ms ease-out";
      el.style.transform = "translate3d(0, 0, 0) scale(1)";
      el.style.borderRadius = isDesktop ? "16px" : "0";
      setTimeout(() => {
        if (el) {
          el.style.transition = "";
          el.style.transform = "";
          el.style.willChange = "";
        }
      }, 230);
    } else {
      el.style.transition = "";
      el.style.transform = "";
      el.style.willChange = "";
    }
  }, [isDesktop]);

  const handlePointerDown = (e) => {
    if (isAdShowing || ownerSheet) return;
    if (e.button && e.button !== 0) return;
    const now = performance.now();
    pointerStartRef.current = {
      time: Date.now(),
      x: e.clientX,
      y: e.clientY,
      isHolding: false
    };
    storySwipeRef.current = {
      active: true,
      mode: null,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      startTs: now,
      lastTs: now,
      vx: 0,
      vy: 0,
      hapticFired: false
    };

    if (pauseTimeoutRef.current) clearTimeout(pauseTimeoutRef.current);
    pauseTimeoutRef.current = setTimeout(() => {
      if (storySwipeRef.current.mode) return;
      pointerStartRef.current.isHolding = true;
      if (!isImageStory) {
        const activeVid = getActiveVideo();
        if (activeVid && !activeVid.paused) {
          activeVid.pause();
        }
      }
      setIsPaused(true);
    }, 200);
  };

  const handlePointerMove = (e) => {
    const s = storySwipeRef.current;
    if (!s.active || isAdShowing || ownerSheet) return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    const dist = Math.hypot(dx, dy);

    if (dist > 10 && pauseTimeoutRef.current) {
      clearTimeout(pauseTimeoutRef.current);
      pauseTimeoutRef.current = null;
    }
    if (pointerStartRef.current.isHolding) return;

    if (!s.mode) {
      if (dist < 14) return;
      if (dy > 14 && dy > Math.abs(dx) * 1.15) {
        s.mode = "down";
      } else if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        s.mode = "horizontal";
      } else {
        return;
      }
    }

    const now = performance.now();
    const dt = Math.max(1, now - s.lastTs);
    s.vx = (e.clientX - s.lastX) / dt;
    s.vy = (e.clientY - s.lastY) / dt;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    s.lastTs = now;

    const el = containerRef.current;
    if (!el) return;

    if (s.mode === "down") {
      const clampedY = Math.max(0, dy);
      const progress = Math.min(1, clampedY / ((window.innerHeight || 844) * 0.34));
      const scale = 1 - progress * 0.15;
      const radius = isDesktop ? 16 : Math.round(progress * 22);
      if (progress >= 0.62 && !s.hapticFired) {
        s.hapticFired = true;
        triggerHaptic("light");
      }
      el.style.transition = "none";
      el.style.willChange = "transform";
      el.style.borderRadius = `${radius}px`;
      el.style.transform = `translate3d(${(dx * 0.25).toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
    } else if (s.mode === "horizontal") {
      const shiftX = Math.max(-140, Math.min(140, dx * 0.45));
      const scale = 1 - Math.min(0.05, Math.abs(shiftX) / 2800);
      if (Math.abs(dx) >= 64 && !s.hapticFired) {
        s.hapticFired = true;
        triggerHaptic("soft");
      }
      el.style.transition = "none";
      el.style.willChange = "transform";
      el.style.transform = `translate3d(${shiftX.toFixed(1)}px, 0, 0) scale(${scale.toFixed(4)})`;
    }
  };

  const handlePointerUp = (e) => {
    if (isAdShowing || ownerSheet) return;
    if (pauseTimeoutRef.current) {
      clearTimeout(pauseTimeoutRef.current);
      pauseTimeoutRef.current = null;
    }

    const s = storySwipeRef.current;
    const activeMode = s.mode;
    s.active = false;
    s.mode = null;

    if (activeMode) {
      const dx = s.lastX - s.startX;
      const dy = s.lastY - s.startY;
      const totalDt = Math.max(1, performance.now() - s.startTs);
      if (activeMode === "down") {
        const vh = window.innerHeight || 844;
        const commit = dy >= Math.max(88, vh * 0.16) || (dy >= 48 && (s.vy > 0.42 || dy / totalDt > 0.45));
        if (commit) {
          resetStoryDragStyles(false);
          handleSafeClose();
        } else {
          resetStoryDragStyles(true);
        }
        return;
      }
      if (activeMode === "horizontal") {
        const commit = Math.abs(dx) >= 58 || (Math.abs(dx) >= 34 && (Math.abs(s.vx) > 0.35 || Math.abs(dx) / totalDt > 0.38));
        resetStoryDragStyles(true);
        if (commit) {
          if (dx < 0) goToNext();
          else goToPrev();
        }
        return;
      }
    }

    const activeVid = getActiveVideo();

    if (pointerStartRef.current.isHolding) {
      pointerStartRef.current.isHolding = false;
      if (isPaused) {
        if (!isImageStory && activeVid) safePlay(activeVid);
        setIsPaused(false);
      }
      return;
    }

    const elapsed = Date.now() - pointerStartRef.current.time;
    // Fast tap (< 250ms): navigate left 35% prev, right 65% next
    if (elapsed < 250 && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      if (clickX < rect.width * 0.35) {
        goToPrev();
      } else {
        goToNext();
      }
    }
  };

  const handlePointerCancel = useCallback(() => {
    if (pauseTimeoutRef.current) {
      clearTimeout(pauseTimeoutRef.current);
      pauseTimeoutRef.current = null;
    }
    if (storySwipeRef.current.mode) {
      storySwipeRef.current.active = false;
      storySwipeRef.current.mode = null;
      resetStoryDragStyles(true);
    } else {
      storySwipeRef.current.active = false;
    }
    if (pointerStartRef.current.isHolding) {
      pointerStartRef.current.isHolding = false;
      if (isPaused) {
        if (!isImageStory) {
          const activeVid = getActiveVideo();
          if (activeVid) safePlay(activeVid);
        }
        setIsPaused(false);
      }
    }
  }, [getActiveVideo, isPaused, isImageStory, resetStoryDragStyles]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (isAdShowing) return;
      if (e.key === "Escape") {
        if (ownerSheet) closeOwnerSheet();
        else handleSafeClose();
      } else if (ownerSheet) {
        return;
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goToNext();
      } else if (e.key === " ") {
        e.preventDefault();
        if (isImageStory) {
          setIsPaused((prev) => !prev);
        } else {
          const activeVid = getActiveVideo();
          if (activeVid) {
            if (activeVid.paused) {
              safePlay(activeVid);
              setIsPaused(false);
            } else {
              activeVid.pause();
              setIsPaused(true);
            }
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleSafeClose, goToPrev, goToNext, getActiveVideo, isAdShowing, isImageStory, ownerSheet, closeOwnerSheet]);

  // Volume / Mute Toggle (applies to both players simultaneously)
  const toggleMute = (e) => {
    e.stopPropagation();
    setIsMuted((prev) => {
      const next = !prev;
      if (videoRef0.current) videoRef0.current.muted = next;
      if (videoRef1.current) videoRef1.current.muted = next;
      trackEvent("video_audio_toggle", {
        target_type: "story",
        target_id: String(currentStory?.id || ""),
        value_num: next ? 0 : 1
      });
      return next;
    });
  };

  if (!isOpen || !currentStory) return null;

  const displayName =
    creator?.display_name ||
    currentStory.display_name ||
    creator?.username ||
    currentStory.username;
  const avatarUrl = resolveAvatar(
    creator?.avatar_url || currentStory.avatar_url,
    displayName,
    creator?.id || currentStory.creator_id || currentStory.username
  );
  const soundTitle = currentStory.sound_title || "Trending Afrobeat Track";
  const storyTimeAgo = formatStoryTimeAgo(currentStory);

  const modalContent = (
    <div
      onContextMenu={handleContextMenu}
      style={{
        position: "fixed",
        inset: 0,
        zIndex,
        backgroundColor: isDesktop ? "rgba(0, 0, 0, 0.95)" : "#000",
        backdropFilter: isDesktop ? "blur(20px)" : "none",
        WebkitBackdropFilter: isDesktop ? "blur(20px)" : "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        touchAction: "none",
        overscrollBehavior: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none"
      }}
    >
      {/* 🟢 ExoClick Mobile Fullpage Interstitial Ad (Zone 5968872) */}
      {!isAdExempt && (
        <div
          id="story-interstitial-zone"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: 0,
            overflow: "visible",
            zIndex: 999999
          }}
        >
          <ins
            className="eas6a97888e33"
            data-zoneid={zoneId}
            style={{ display: "block", width: "100%" }}
          />
        </div>
      )}

      {/* Desktop Prev Button (Outside Frame) */}
      {isDesktop && storyList.length > 1 && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!isAdShowing) goToPrev();
          }}
          style={{
            position: "absolute",
            left: "calc(50% - 280px)",
            top: "50%",
            transform: "translateY(-50%)",
            background: "rgba(255, 255, 255, 0.2)",
            border: "1px solid rgba(255, 255, 255, 0.3)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            borderRadius: "50%",
            width: "48px",
            height: "48px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#d4d4d8",
            cursor: isAdShowing ? "default" : "pointer",
            zIndex: 100,
            transition: "all 0.2s"
          }}
          title="Previous Story"
        >
          <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
      )}

      {/* Desktop Next Button (Outside Frame) */}
      {isDesktop && storyList.length > 1 && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!isAdShowing) goToNext();
          }}
          style={{
            position: "absolute",
            right: "calc(50% - 280px)",
            top: "50%",
            transform: "translateY(-50%)",
            background: "rgba(255, 255, 255, 0.2)",
            border: "1px solid rgba(255, 255, 255, 0.3)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            borderRadius: "50%",
            width: "48px",
            height: "48px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#d4d4d8",
            cursor: isAdShowing ? "default" : "pointer",
            zIndex: 100,
            transition: "all 0.2s"
          }}
          title={safeIndex < storyList.length - 1 ? "Next Story" : "Close Story"}
        >
          <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>
      )}

      {/* Story Container (Vertical 9:16 mobile frame on desktop, full screen on mobile) */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerCancel}
        onContextMenu={handleContextMenu}
        style={{
          position: "relative",
          width: "100%",
          maxWidth: isDesktop ? "460px" : "100%",
          height: "100%",
          maxHeight: isDesktop ? "920px" : "100%",
          backgroundColor: "#000",
          borderRadius: isDesktop ? "16px" : "0",
          overflow: "hidden",
          boxShadow: isDesktop ? "0 24px 60px rgba(0, 0, 0, 0.8)" : "none",
          display: "flex",
          flexDirection: "column",
          userSelect: "none",
          WebkitUserSelect: "none",
          WebkitTouchCallout: "none",
          touchAction: "manipulation"
        }}
      >
        {/* 🟢 Image Story Layer */}
        {isImageStory && getStoryMediaUrl(currentStory) && (
          <img
            src={getStoryMediaUrl(currentStory)}
            alt={displayName}
            referrerPolicy="no-referrer-when-downgrade"
            draggable={false}
            onContextMenu={handleContextMenu}
            onError={(e) => {
              recoverMediaElementWithR2Fallback({
                element: e.currentTarget,
                currentUrl: getStoryMediaUrl(currentStory),
                onRecovered: (signedUrl) => {
                  e.currentTarget.src = signedUrl;
                },
              });
            }}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              backgroundColor: "#09090b",
              zIndex: 3,
              pointerEvents: "none",
              userSelect: "none",
              WebkitUserSelect: "none",
              WebkitTouchCallout: "none"
            }}
          />
        )}

        {/* 🟢 Dual-Player Ping-Pong Slots (0 & 1) */}
        {[0, 1].map((slotIdx) => (
          <video
            key={`story-slot-${slotIdx}`}
            ref={slotIdx === 0 ? videoRef0 : videoRef1}
            referrerPolicy="no-referrer-when-downgrade"
            preload="auto"
            playsInline
            muted={isMuted}
            controlsList="nodownload noplaybackrate nofullscreen"
            disablePictureInPicture
            disableRemotePlayback
            onContextMenu={handleContextMenu}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const resumeAt = Number(slotResumeTimeRef.current[slotIdx] || 0);
              if (resumeAt > 0.25 && Number.isFinite(v.duration) && resumeAt < Math.max(0.5, v.duration - 0.35)) {
                slotResumeTimeRef.current[slotIdx] = 0;
                try { v.currentTime = resumeAt; } catch (_) {}
              }
            }}
            onTimeUpdate={(e) => {
              if (activeSlot === slotIdx) {
                clearStoryStallTimers();
                setIsVideoReady(true);
              }
              handleTimeUpdate(e, slotIdx);
            }}
            onWaiting={(e) => handleStoryVideoWaiting(slotIdx, e)}
            onEnded={() => {
              if (activeSlot === slotIdx) {
                clearStoryStallTimers();
                handleVideoEnded();
              }
            }}
            onCanPlay={() => {
              if (activeSlot === slotIdx) {
                clearStoryStallTimers();
                setIsVideoReady(true);
              }
            }}
            onPlaying={() => {
              if (activeSlot === slotIdx) {
                clearStoryStallTimers();
                setIsVideoReady(true);
              }
            }}
            onError={(e) => handleStoryVideoError(slotIdx, e)}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              backgroundColor: "#09090b",
              opacity: !isImageStory && activeSlot === slotIdx ? 1 : 0,
              zIndex: !isImageStory && activeSlot === slotIdx ? 2 : 1,
              pointerEvents: "none",
              WebkitTouchCallout: "none",
              WebkitUserSelect: "none",
              userSelect: "none",
              transition: "opacity 0.12s ease-out"
            }}
          />
        ))}

        {!isImageStory && !isVideoReady && !isPaused && !isAdShowing && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              zIndex: 8
            }}
          >
            <Loader2 className="animate-spin" size={32} color="#f4f4f5" />
          </div>
        )}

        {/* Top Gradient Shadow */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "150px",
            background: "linear-gradient(to bottom, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0) 100%)",
            pointerEvents: "none",
            zIndex: 10
          }}
        />

        {/* Bottom Gradient Shadow */}
        <div
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            right: 0,
            height: "100px",
            background: "linear-gradient(to top, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 100%)",
            pointerEvents: "none",
            zIndex: 10
          }}
        />

        {/* Subtle in-frame Chevrons for visual affordance (Desktop only) */}
        {isDesktop && storyList.length > 1 && (
          <>
            {currentIndex > 0 && (
              <div
                style={{
                  position: "absolute",
                  left: "12px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  zIndex: 12,
                  pointerEvents: "none",
                  opacity: 0.75,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "28px",
                  height: "28px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(0, 0, 0, 0.4)",
                  backdropFilter: "blur(4px)"
                }}
              >
                <svg width="18" height="18" fill="none" stroke="#d4d4d8" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
              </div>
            )}
            <div
              style={{
                position: "absolute",
                right: "12px",
                top: "50%",
                transform: "translateY(-50%)",
                zIndex: 12,
                pointerEvents: "none",
                opacity: 0.75,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "28px",
                height: "28px",
                borderRadius: "50%",
                backgroundColor: "rgba(0, 0, 0, 0.4)",
                backdropFilter: "blur(4px)"
              }}
            >
              <svg width="18" height="18" fill="none" stroke="#d4d4d8" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </div>
          </>
        )}

        {/* Top Controls Overlay */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 20,
            padding: isDesktop ? "16px 16px 8px 16px" : "max(16px, calc(env(safe-area-inset-top) + 8px)) 16px 8px 16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}
        >
          {/* Sleek Instagram-Style Segmented Story Progress Bar */}
          <div style={{ display: "flex", gap: "3.5px", width: "100%" }}>
            {storyList.map((item, idx) => {
              let fill = 0;
              if (idx < safeIndex) {
                fill = 100;
              } else if (idx === safeIndex) {
                fill = progress;
              } else {
                fill = 0;
              }
              return (
                <div
                  key={item.id || idx}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isAdShowing) jumpToStory(idx);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    flex: 1,
                    height: "2px",
                    backgroundColor: "rgba(255, 255, 255, 0.35)",
                    borderRadius: "2px",
                    overflow: "hidden",
                    cursor: isAdShowing ? "default" : "pointer"
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${fill}%`,
                      backgroundColor: "#d4d4d8",
                      transition: idx === safeIndex && !isPaused && !isAdShowing && !ownerSheet ? "width 0.1s linear" : "none"
                    }}
                  />
                </div>
              );
            })}
          </div>

          {/* Creator Profile Header */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "50%",
                  padding: "2px",
                  background: "rgba(255, 255, 255, 0.35)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0
                }}
              >
                <img
                  src={avatarUrl}
                  alt={displayName}
                  draggable={false}
                  onContextMenu={handleContextMenu}
                  onError={(e) => handleAvatarError(e, displayName, creator?.id || currentStory.creator_id || currentStory.username)}
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    objectFit: "cover",
                    backgroundColor: "#18181b"
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                {/* Creator Display Name & Checkmark */}
                <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: 0 }}>
                  <span
                    style={getCreatorDisplayNameStyle(creator?.username || currentStory.username, displayName, {
                      color: "#d4d4d8",
                      fontSize: "14px",
                      fontWeight: "700",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      textShadow: "0 1px 3px rgba(0, 0, 0, 0.8)"
                    })}
                  >
                    {displayName}
                  </span>
                  <svg width="14" height="14" fill="#1d9bf0" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
                  </svg>
                </div>

                {/* Song / Audio Details & Time Ago */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    marginTop: "2px",
                    minWidth: 0
                  }}
                >
                  {/original\s*(audio|sound)/i.test(soundTitle || "") ? (
                    <svg width="12" height="12" fill="#38bdf8" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                      <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
                    </svg>
                  ) : (
                    <svg width="12" height="12" fill="#ff007f" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  )}
                  <span
                    style={{
                      color: "rgba(255, 255, 255, 0.88)",
                      fontSize: "12px",
                      fontWeight: "500",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      maxWidth: "180px"
                    }}
                    title={soundTitle}
                  >
                    {soundTitle}
                  </span>
                  {storyTimeAgo && (
                    <span
                      style={{
                        color: "rgba(255, 255, 255, 0.65)",
                        fontSize: "11px",
                        fontWeight: "500",
                        flexShrink: 0
                      }}
                    >
                      • {storyTimeAgo}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Top Right Close Button */}
            <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSafeClose();
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  minWidth: "48px",
                  minHeight: "48px",
                  width: "48px",
                  height: "48px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  color: "#f4f4f5",
                  padding: 0,
                  margin: "0 -6px 0 0",
                  filter: "drop-shadow(0 2px 4px rgba(0, 0, 0, 0.6))",
                  touchAction: "manipulation",
                  WebkitTapHighlightColor: "transparent"
                }}
                title="Close Story"
              >
                <svg width="27" height="27" fill="none" stroke="currentColor" strokeWidth="2.6" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Center Pause Indicator */}
        {isPaused && !isAdShowing && (
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              backgroundColor: "rgba(0, 0, 0, 0.6)",
              borderRadius: "50%",
              width: "64px",
              height: "64px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 30,
              pointerEvents: "none"
            }}
          >
            <svg width="28" height="28" fill="#d4d4d8" viewBox="0 0 24 24">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          </div>
        )}

        {/* Story Caption Overlay */}
        {currentStory.caption && !ownerSheet && (
          <div
            style={{
              position: "absolute",
              left: "16px",
              right: "16px",
              bottom: isOwner ? "76px" : "70px",
              zIndex: 25,
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none"
            }}
          >
            <div
              style={{
                maxWidth: "360px",
                backgroundColor: "rgba(10, 11, 13, 0.72)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "none",
                borderRadius: "14px",
                padding: "9px 15px",
                color: "#f3f4f6",
                fontSize: "13px",
                fontWeight: "500",
                lineHeight: "1.45",
                textAlign: "center",
                wordBreak: "break-word",
                boxShadow: "0 6px 20px rgba(0, 0, 0, 0.34)"
              }}
            >
              {currentStory.caption}
            </div>
          </div>
        )}

        {/* Lower Left Corner Volume / Mute Button (Video stories only) */}
        {!isImageStory && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              if (!isAdShowing) toggleMute(e);
            }}
            style={{
              position: "absolute",
              bottom: "14px",
              left: "12px",
              zIndex: 35,
              background: "transparent",
              border: "none",
              minWidth: "48px",
              minHeight: "48px",
              width: "48px",
              height: "48px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              color: "#d4d4d8",
              padding: 0,
              touchAction: "manipulation",
              filter: "drop-shadow(0 2px 6px rgba(0, 0, 0, 0.7))"
            }}
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? (
              <svg width="26" height="26" fill="currentColor" viewBox="0 0 24 24">
                <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
              </svg>
            ) : (
              <svg width="26" height="26" fill="currentColor" viewBox="0 0 24 24">
                <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
              </svg>
            )}
          </button>
        )}

        {/* Owner Story Controls Bar (Viewers, Pin Highlight, Delete) */}
        {isOwner && currentStory?.id && !Number.isNaN(Number(currentStory.id)) && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              bottom: "16px",
              right: "14px",
              zIndex: 35,
              display: "flex",
              alignItems: "center",
              gap: "8px"
            }}
          >
            <button
              type="button"
              className="nhm-tactile"
              onClick={() => openOwnerSheet("viewers")}
              style={{
                height: "36px",
                padding: "0 13px",
                borderRadius: "9999px",
                backgroundColor: "rgba(14, 15, 19, 0.78)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "none",
                color: "#f3f4f6",
                fontSize: "12.5px",
                fontWeight: "600",
                display: "flex",
                alignItems: "center",
                gap: "6px",
                cursor: "pointer",
                boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)"
              }}
              title="Viewers"
            >
              <Eye size={14} />
              <span>{viewersMap[currentStory.id]?.views_count ?? currentStory.views_count ?? 0}</span>
            </button>

            <button
              type="button"
              className="nhm-tactile"
              onClick={() => openOwnerSheet("highlight")}
              style={{
                height: "36px",
                padding: "0 13px",
                borderRadius: "9999px",
                backgroundColor: "rgba(14, 15, 19, 0.78)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "none",
                color: "#f3f4f6",
                fontSize: "12.5px",
                fontWeight: "600",
                display: "flex",
                alignItems: "center",
                gap: "6px",
                cursor: "pointer",
                boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)"
              }}
              title="Add to Highlight"
            >
              <Sparkles size={14} />
              <span>Highlight</span>
            </button>

            <button
              type="button"
              className="nhm-tactile"
              onClick={() => openOwnerSheet("delete")}
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "9999px",
                backgroundColor: "rgba(14, 15, 19, 0.78)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "none",
                color: "#fca5a5",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)"
              }}
              title="Delete story"
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}

        {/* Owner Slide-up Bottom Sheet (Viewers / Highlight Picker / Delete Confirm) */}
        {ownerSheet && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              closeOwnerSheet();
            }}
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 60,
              backgroundColor: "rgba(0, 0, 0, 0.54)",
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center"
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxHeight: "68%",
                backgroundColor: "#0e0f13",
                borderTop: "1px solid rgba(255, 255, 255, 0.07)",
                borderRadius: "24px 24px 0 0",
                padding: "10px 18px max(22px, env(safe-area-inset-bottom)) 18px",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                color: "#e5e7eb",
                overflowY: "auto",
                boxShadow: "0 -10px 32px rgba(0, 0, 0, 0.45)",
                animation: "nhmSheetSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              <div style={{ display: "flex", justifyContent: "center", paddingBottom: "2px", flexShrink: 0 }}>
                <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.16)" }} />
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ fontSize: "15.5px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f3f4f6" }}>
                  {ownerSheet === "viewers"
                    ? `Seen by ${viewersMap[currentStory.id]?.views_count ?? 0}`
                    : ownerSheet === "highlight"
                      ? "Add to Profile Highlight"
                      : "Delete this Story?"}
                </div>
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={closeOwnerSheet}
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    backgroundColor: "#16181e",
                    border: "none",
                    color: "#9ca3af",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer"
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {ownerSheet === "viewers" && (
                viewersLoading && !viewersMap[currentStory.id] ? (
                  <div style={{ padding: "28px 0", textAlign: "center", color: "#9ca3af", fontSize: "13px" }}>
                    <Loader2 size={20} className="nhm-spin" style={{ margin: "0 auto 8px auto", display: "block" }} />
                    Loading viewers...
                  </div>
                ) : (viewersMap[currentStory.id]?.viewers || []).length === 0 ? (
                  <div
                    style={{
                      backgroundColor: "#111215",
                      borderRadius: "16px",
                      padding: "24px 16px",
                      textAlign: "center",
                      color: "#9ca3af",
                      fontSize: "13px",
                      lineHeight: "1.45"
                    }}
                  >
                    No viewers yet. Anyone who watches this slide will appear here.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {(viewersMap[currentStory.id]?.viewers || []).map((v) => (
                      <div
                        key={v.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          backgroundColor: "#111215",
                          borderRadius: "14px",
                          padding: "10px 12px"
                        }}
                      >
                        <img
                          src={resolveAvatar(v.avatar_url, v.display_name || v.username, v.id || v.username)}
                          onError={(e) => handleAvatarError(e, v.display_name || v.username, v.id || v.username)}
                          alt=""
                          style={{ width: "36px", height: "36px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#16181e" }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "13.5px", fontWeight: "700", color: "#f3f4f6" }}>
                            {v.display_name || v.username}
                          </div>
                          <div style={{ fontSize: "12px", color: "#9ca3af" }}>
                            @{v.username}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {ownerSheet === "highlight" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {highlightsLoading ? (
                    <div style={{ padding: "20px 0", textAlign: "center", color: "#9ca3af", fontSize: "13px" }}>
                      <Loader2 size={18} className="nhm-spin" style={{ margin: "0 auto 6px auto", display: "block" }} />
                      Loading highlights...
                    </div>
                  ) : highlightsList.length > 0 ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {highlightsList.map((hl) => {
                        const alreadyIn = (hl.story_ids || []).includes(currentStory.id);
                        return (
                          <button
                            key={hl.id}
                            type="button"
                            className="nhm-tactile"
                            disabled={savingHighlight || alreadyIn}
                            onClick={() => handleAddToExistingHighlight(hl)}
                            style={{
                              padding: "9px 14px",
                              borderRadius: "9999px",
                              border: "none",
                              backgroundColor: alreadyIn ? "#111215" : "#16181e",
                              color: alreadyIn ? "#9ca3af" : "#f3f4f6",
                              fontSize: "12.5px",
                              fontWeight: "600",
                              cursor: alreadyIn ? "default" : "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: "6px"
                            }}
                          >
                            {alreadyIn ? <Check size={13} /> : <Plus size={13} />}
                            <span>{hl.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ fontSize: "12.5px", color: "#9ca3af" }}>
                      Create your first permanent Highlight reel below:
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      marginTop: "2px",
                      backgroundColor: "#111215",
                      borderRadius: "16px",
                      padding: "10px"
                    }}
                  >
                    <input
                      type="text"
                      maxLength={40}
                      value={newHighlightTitle}
                      onChange={(e) => setNewHighlightTitle(e.target.value)}
                      placeholder="New Highlight title..."
                      style={{
                        flex: 1,
                        backgroundColor: "#16181e",
                        border: "none",
                        borderRadius: "12px",
                        padding: "10px 13px",
                        color: "#f3f4f6",
                        fontSize: "13px",
                        outline: "none"
                      }}
                    />
                    <button
                      type="button"
                      className="nhm-tactile"
                      disabled={savingHighlight || !newHighlightTitle.trim()}
                      onClick={handleCreateHighlightFromStory}
                      style={{
                        backgroundColor: newHighlightTitle.trim() ? "#f3f4f6" : "#16181e",
                        color: newHighlightTitle.trim() ? "#0a0b0d" : "#6b7280",
                        border: "none",
                        borderRadius: "9999px",
                        padding: "0 18px",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: newHighlightTitle.trim() ? "pointer" : "default",
                        transition: "background-color 0.18s ease, color 0.18s ease"
                      }}
                    >
                      {savingHighlight ? "..." : "Create"}
                    </button>
                  </div>
                </div>
              )}

              {ownerSheet === "delete" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <p style={{ margin: 0, fontSize: "13px", color: "#9ca3af", lineHeight: "1.48" }}>
                    This story slide will be permanently removed from your active story and any Highlights referencing it.
                  </p>
                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={deletingStory}
                    onClick={handleConfirmDeleteStory}
                    style={{
                      width: "100%",
                      padding: "13px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: "rgba(239, 68, 68, 0.14)",
                      color: "#fca5a5",
                      fontSize: "13.5px",
                      fontWeight: "700",
                      cursor: "pointer"
                    }}
                  >
                    {deletingStory ? "Deleting..." : "Delete Story Slide"}
                  </button>
                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={deletingStory}
                    onClick={closeOwnerSheet}
                    style={{
                      width: "100%",
                      padding: "13px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: "#16181e",
                      color: "#e5e7eb",
                      fontSize: "13.5px",
                      fontWeight: "600",
                      cursor: "pointer"
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}

export default StoryPlayerModal;
