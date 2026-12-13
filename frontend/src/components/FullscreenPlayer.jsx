import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { 
  X, ArrowLeft, Play, Pause, Loader2, Maximize, Minimize, 
  Download, Check, Heart, MessageCircle, Bookmark, Repeat2,
  Volume2, VolumeX, MoreVertical, Edit2, Trash2, RotateCw,
  UserPlus, SkipForward, ExternalLink, Eye, Flag, Link2
} from "lucide-react";
import { AtelierShareGlyph } from "./AtelierIdentity";

// 🟢 IMPORT YOUR CENTRAL CONFIG & AD UTILITIES
import { APP_CONFIG } from "../config";
import { getVideoCreatorHandle, isUserFollowingCreator } from "../utils/subscription";
import { shouldPlayVastAd, recordVastAdPlayed, getVastConfig } from "../utils/adManager";
import { fetchVastAd, sendVastBeacons } from "../utils/vastParser";
import { renderClickableCaption } from "./ClickableCaption";
import { promptLogin, showToast, promptEmailVerification, showConfirm, openShareSheet, openFeedbackSheet } from "../utils/toast";
import { formatTwitterDate, getPostDisplayName } from "../utils/date";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import ReportModal from "./ReportModal";
import NativeSelectSheet from "./NativeSelectSheet";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useDesktopMiddlePaneRect } from "../utils/desktopSheetAnchor";
import { useScrollLock } from "../utils/scrollLock";
import {
  cacheVideoDimensions,
  getCachedVideoDimensions,
  shouldMaximizeVideoOnMobile
} from "../utils/videoDimensions";
import StoryAvatar from "./StoryAvatar";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { triggerVideoDownload, downloadVideoWithProgress } from "../utils/downloadHelper";
import {
  getPlaybackPrefs,
  reportWatchProgress,
  getSavedResumePosition,
  getAuthAndViewerHeaders,
  pauseMediaElement
} from "../utils/viewer";
import { trackEvent, reportClientIssue, reportPlaybackError, resolveStorageNode, getNetworkContext } from "../utils/behaviorTracker";
import {
  recoverMediaElementWithR2Fallback,
  clearElementFallbackState,
  invalidateMediaFallbackUrl,
  isSignedR2Url,
  safePlay
} from "../utils/mediaFallback";
import {
  adoptFeedMediaHandoff,
  peekFeedMediaHandoff,
  releaseFeedMediaHandoff,
  notifyFeedFullscreenReturning
} from "../utils/mediaHandoff";
import { triggerHaptic } from "../utils/haptics";

export default function FullscreenPlayer({ video, nextVideo = null, currentUser, onClose, isDesktop, isCoveredByOverlay = false, isActive = true, isExiting = false, onCommentClick, onCreatorClick, onSwitchVideo = null }) {
  const isCoveredByOverlayRef = useRef(isCoveredByOverlay);
  useEffect(() => {
    isCoveredByOverlayRef.current = isCoveredByOverlay;
  }, [isCoveredByOverlay]);
  const isActiveRef = useRef(isActive);
  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);
  const isExitingRef = useRef(isExiting);
  isExitingRef.current = isExiting;
  const wasPlayingOnExitRef = useRef(false);
  const didNotifyReturnRef = useRef(false);
  const videoRef = useRef(null);
  const adoptedSlotRef = useRef(null);
  const fallbackVideoRef = useRef(null);
  const adoptedRecordRef = useRef(null);
  const lastAdoptedElRef = useRef(null);
  const desktopTheaterStageRef = useRef(null);
  const desktopVideoPaneRef = useRef(null);
  const stageTransformRef = useRef(null);
  const containerRef = useRef(null);
  const sidePaneRef = useRef(null);
  const desktopContentScrollRef = useRef(null);
  const hlsRef = useRef(null);
  useSmoothWheelScroll(desktopContentScrollRef, { enabled: isDesktop });

  const initialHandoffPeek = peekFeedMediaHandoff(video?.handoff_id, video?.message_id);
  const initialWillPlayVast = shouldPlayVastAd(currentUser);
  if (initialHandoffPeek?.dims?.width > 0 && initialHandoffPeek?.dims?.height > 0) {
    cacheVideoDimensions(video, initialHandoffPeek.dims.width, initialHandoffPeek.dims.height);
  }
  const initialSeededDims = initialHandoffPeek?.dims || getCachedVideoDimensions(video);
  const initialResumeTarget = Number(video?.initial_playback_time || 0);

  // VAST Pre-roll States
  const [adState, setAdState] = useState(() => initialWillPlayVast ? "loading" : "finished");
  const [adData, setAdData] = useState(null);
  const [adCountdown, setAdCountdown] = useState(5);
  const [adCanSkip, setAdCanSkip] = useState(false);
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState(null);
  const [adoptedFallbackReleased, setAdoptedFallbackReleased] = useState(false);
  const [hasAdoptedVideo, setHasAdoptedVideo] = useState(() => Boolean(initialHandoffPeek));
  const [hasRevealedHandoff, setHasRevealedHandoff] = useState(() => !initialHandoffPeek?.sourceRect);
  const activeVideoMsgIdRef = useRef(video?.message_id);
  const effectiveVideoUrl = fallbackVideoUrl || video?.video_url || null;

  useEffect(() => {
    activeVideoMsgIdRef.current = video?.message_id;
    setFallbackVideoUrl(null);
    setAdoptedFallbackReleased(false);
    recoveryResumeTimeRef.current = 0;
    stallRecoveryAttemptRef.current = 0;
    clearElementFallbackState(videoRef.current);
    clearElementFallbackState(fallbackVideoRef.current);
  }, [video?.message_id, video?.video_url, video?.handoff_id]);
  const [isAdMuted, setIsAdMuted] = useState(false);
  const [adCurrentTime, setAdCurrentTime] = useState(0);
  const [adDuration, setAdDuration] = useState(0);
  const adVideoRef = useRef(null);
  const adTrackedRef = useRef({
    start: false,
    firstQuartile: false,
    midpoint: false,
    thirdQuartile: false,
    complete: false
  });

  // Video States
  const [isPlaying, setIsPlaying] = useState(() =>
    Boolean(initialHandoffPeek && !initialWillPlayVast && initialHandoffPeek.videoEl && !initialHandoffPeek.videoEl.paused)
  );
  const [isLoading, setIsLoading] = useState(() => !(initialHandoffPeek && !initialWillPlayVast));
  const [isAwaitingInitialSeek, setIsAwaitingInitialSeek] = useState(() =>
    Boolean(!initialHandoffPeek && initialResumeTarget > 0.25)
  );
  const [hasPlaybackError, setHasPlaybackError] = useState(false);
  const waitingTimerRef = useRef(null);
  const stallReportTimerRef = useRef(null);
  const recoveryResumeTimeRef = useRef(0);
  const stallRecoveryAttemptRef = useRef(0);
  const playbackLoadStartRef = useRef(0);
  const ttffReportedRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(() =>
    Number(initialHandoffPeek?.currentTime || (initialResumeTarget > 0.25 ? initialResumeTarget : 0))
  );
  const [duration, setDuration] = useState(() =>
    Number(initialHandoffPeek?.videoEl?.duration || video?.duration || 0)
  );
  const [isZoomed, setIsZoomed] = useState(() =>
    isDesktop ? true : shouldMaximizeVideoOnMobile(initialSeededDims, isDesktop)
  );
  const [isAspectReady, setIsAspectReady] = useState(() =>
    isDesktop || Boolean(initialSeededDims)
  );
  const [isRotated, setIsRotated] = useState(false);
  const hasManualZoomRef = useRef(false);
  const videoNaturalDimsRef = useRef(initialSeededDims || { width: 0, height: 0 });
  const [mediaDims, setMediaDims] = useState(() => initialSeededDims || { width: 0, height: 0 });
  const [viewportSize, setViewportSize] = useState(() =>
    typeof window !== "undefined"
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1440, height: 900 }
  );
  const [isDesktopControlsAwake, setIsDesktopControlsAwake] = useState(true);
  const [isDesktopControlsHovered, setIsDesktopControlsHovered] = useState(false);
  const desktopControlsTimerRef = useRef(null);

  const wakeDesktopVideoControls = () => {
    if (!isDesktop) return;
    setIsDesktopControlsAwake(true);
    if (desktopControlsTimerRef.current) clearTimeout(desktopControlsTimerRef.current);
    desktopControlsTimerRef.current = setTimeout(() => {
      setIsDesktopControlsAwake(false);
    }, 2400);
  };

  useEffect(() => {
    return () => {
      if (desktopControlsTimerRef.current) clearTimeout(desktopControlsTimerRef.current);
    };
  }, []);

  const syncAutoZoom = (vidWidth, vidHeight) => {
    const w = Number(vidWidth || 0);
    const h = Number(vidHeight || 0);
    if (w <= 0 || h <= 0) return;
    const dims = { width: w, height: h };
    videoNaturalDimsRef.current = dims;
    setMediaDims((prev) => (prev.width === w && prev.height === h ? prev : dims));
    cacheVideoDimensions(video, w, h);
    if (!hasManualZoomRef.current) {
      setIsZoomed(isDesktop ? true : shouldMaximizeVideoOnMobile(dims, isDesktop));
    }
    setIsAspectReady(true);
  };

  useEffect(() => {
    const handleViewportChange = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
      if (isDesktop) {
        if (!hasManualZoomRef.current) setIsZoomed(true);
        return;
      }
      const dims = videoNaturalDimsRef.current;
      if (dims.width > 0 && dims.height > 0 && !hasManualZoomRef.current) {
        setIsZoomed(shouldMaximizeVideoOnMobile(dims, isDesktop));
      }
    };
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("orientationchange", handleViewportChange);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("orientationchange", handleViewportChange);
    };
  }, [isDesktop]);
  const [showControls, setShowControls] = useState(true); 
  const [isDragging, setIsDragging] = useState(false); 
  const isDraggingRef = useRef(false);
  const progressBarRef = useRef(null);
  const [isMuted, setIsMuted] = useState(false);
  const isMutedRef = useRef(false);
  const manualMuteOverrideRef = useRef(false);
  const didAutoResumeRef = useRef(false);
  const didHandoffEnsureRef = useRef(false);
  const hasLoopedOrSeekedRef = useRef(false);
  const sessionWatchSecRef = useRef(0);
  const playStartTsRef = useRef(null);
  const lastWatchBeaconTsRef = useRef(0);
  const latestPosRef = useRef(Number(initialHandoffPeek?.currentTime || (initialResumeTarget > 0.25 ? initialResumeTarget : 0)));
  const latestDurRef = useRef(Number(initialHandoffPeek?.videoEl?.duration || video?.duration || 0)); 
  
  // Action States
  const [copied, setCopied] = useState(false); 
  const [isDownloading, setIsDownloading] = useState(false); 
  const [downloadState, setDownloadState] = useState({
    status: "idle", // 'idle' | 'preparing' | 'downloading' | 'completed' | 'error'
    percent: 0,
    loadedMB: "",
    totalMB: "",
    error: null
  });

  // Listen to global download progress events so downloads triggered from menus or modals update this player
  useEffect(() => {
    let timer = null;
    const handleProgress = (e) => {
      const detail = e.detail;
      if (!detail) return;
      const currentId = String(video?.id || video?.message_id || "");
      const incomingId = String(detail.identifier || "");
      if (!incomingId || incomingId === currentId || incomingId.includes(currentId)) {
        setDownloadState(detail);
        if (detail.status === "completed" || detail.status === "error") {
          clearTimeout(timer);
          timer = setTimeout(() => {
            setDownloadState({ status: "idle", percent: 0, loadedMB: "", totalMB: "", error: null });
          }, 3500);
        }
      }
    };

    window.addEventListener("videoDownloadProgress", handleProgress);
    return () => {
      window.removeEventListener("videoDownloadProgress", handleProgress);
      clearTimeout(timer);
    };
  }, [video?.id, video?.message_id]); 
  const [showMenu, setShowMenu] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [canModify, setCanModify] = useState(false); 
  const lastTapRef = useRef(0);
  const tapTimeoutRef = useRef(null);
  const videoWrapperRef = useRef(null);
  const [heartBursts, setHeartBursts] = useState([]);
  const [playbackFlash, setPlaybackFlash] = useState(null); // null | "play" | "pause"
  const [isSpeedBoosted, setIsSpeedBoosted] = useState(false);
  const [swipeUpHint, setSwipeUpHint] = useState("");
  const speedHoldTimerRef = useRef(null);
  const suppressNextStageClickRef = useRef(false);
  const stageGestureRef = useRef({
    active: false,
    mode: null, // "dismiss_down" | "dismiss_right" | "next_up"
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
  const [likePopping, setLikePopping] = useState(false);
  const [savePopping, setSavePopping] = useState(false);
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(false);
  const [activeCaption, setActiveCaption] = useState(video?.caption || "");

  useEffect(() => {
    setIsCaptionExpanded(false);
    setActiveCaption(video?.caption || "");
    setEditForm({ 
      caption: video?.caption || "", 
      category: video?.category || "hotties" 
    });
  }, [video?.id, video?.message_id, video?.caption, video?.category]);

  // Edit States
  const [isEditingMode, setIsEditingMode] = useState(false);
  const [editForm, setEditForm] = useState({ 
    caption: video?.caption || "", 
    category: video?.category || "hotties" 
  });

  // 🟢 Back Button integration for overlays
  const handleCloseMenu = useModalHistory(showMenu, () => setShowMenu(false), "playerMenu");
  const handleCloseEditMode = useModalHistory(isEditingMode, () => setIsEditingMode(false), "playerEdit");
  const menuAnchorRect = useDesktopMiddlePaneRect(Boolean(video && showMenu), isDesktop);
  const handleCloseRef = useRef(null);

  const [isLiked, setIsLiked] = useState(false);
  const isPremium = video?.category === "premium" || video?.is_premium === true;

  // 🟢 Anti-Copy / Anti-Save protection for premium content
  useEffect(() => {
    if (!isPremium) return;
    const handleKeyDown = (e) => {
      // Prevent Ctrl+S / Cmd+S (Save), Ctrl+C / Cmd+C (Copy), Ctrl+U / Cmd+U (View Source)
      if ((e.ctrlKey || e.metaKey) && ['s', 'S', 'c', 'C', 'u', 'U'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isPremium]);
  const [likesCount, setLikesCount] = useState(Number(video.likes_count || 0));
  const [isSaved, setIsSaved] = useState(Boolean(video.is_saved));
  const [savesCount, setSavesCount] = useState(Number(video.saves_count || 0));
  const [isReposted, setIsReposted] = useState(Boolean(video.is_reposted));
  const [repostsCount, setRepostsCount] = useState(Number(video.reposts_count || 0));
  const [repostPopping, setRepostPopping] = useState(false);
  const [commentsCount, setCommentsCount] = useState(Number(video.comments_count || 0));
  const [sharesCount, setSharesCount] = useState(Number(video.shares_count || 0));

  useEffect(() => {
    setLikesCount(Number(video.likes_count || 0));
    setSavesCount(Number(video.saves_count || 0));
    setRepostsCount(Number(video.reposts_count || 0));
    setCommentsCount(Number(video.comments_count || 0));
    setSharesCount(Number(video.shares_count || 0));
    setIsLiked(Boolean(video.is_liked));
    setIsSaved(Boolean(video.is_saved));
    setIsReposted(Boolean(video.is_reposted));
  }, [video.message_id, video.likes_count, video.saves_count, video.reposts_count, video.comments_count, video.shares_count, video.is_liked, video.is_saved, video.is_reposted]);

  useEffect(() => {
    const handleRepostSync = (e) => {
      if (e.detail && String(e.detail.message_id) === String(video.message_id)) {
        setIsReposted(Boolean(e.detail.reposted));
        if (typeof e.detail.reposts_count === "number") {
          setRepostsCount(e.detail.reposts_count);
        }
      }
    };
    window.addEventListener("videoRepostChanged", handleRepostSync);
    return () => window.removeEventListener("videoRepostChanged", handleRepostSync);
  }, [video.message_id]);

  // 🟢 Update comment counter when a comment is added via CommentSectionModal
  useEffect(() => {
    const handleCommentAdded = (e) => {
      if (e.detail && String(e.detail.message_id) === String(video.message_id)) {
        setCommentsCount(prev => prev + 1);
      }
    };
    const handleCommentDeleted = (e) => {
      if (e.detail && String(e.detail.message_id) === String(video.message_id)) {
        setCommentsCount(prev =>
          typeof e.detail.comments_count === "number" ? e.detail.comments_count : Math.max(0, prev - 1)
        );
      }
    };
    window.addEventListener("commentAdded", handleCommentAdded);
    window.addEventListener("commentDeleted", handleCommentDeleted);
    return () => {
      window.removeEventListener("commentAdded", handleCommentAdded);
      window.removeEventListener("commentDeleted", handleCommentDeleted);
    };
  }, [video.message_id]);

  // 🟢 Keyboard controls: Space to toggle play, ArrowRight to fast-forward 5s, ArrowLeft to rewind 5s, Escape to close on desktop
  useEffect(() => {
    const handlePlayerKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || e.target?.isContentEditable || isEditingMode || showReport || showMenu) return;
      if (typeof document !== "undefined" && document.querySelector('[data-bottom-sheet-overlay="true"]')) return;
      if (e.key === "Escape" && isDesktop) {
        e.preventDefault();
        handleCloseRef.current?.();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (videoRef.current) {
          const maxDur = duration || videoRef.current.duration || 0;
          const next = Math.min((videoRef.current.currentTime || 0) + 5, maxDur);
          videoRef.current.currentTime = next;
          setCurrentTime(next);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (videoRef.current) {
          const prev = Math.max((videoRef.current.currentTime || 0) - 5, 0);
          videoRef.current.currentTime = prev;
          setCurrentTime(prev);
        }
      } else if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener("keydown", handlePlayerKeyDown);
    return () => window.removeEventListener("keydown", handlePlayerKeyDown);
  }, [duration, isEditingMode, isPlaying, isDesktop, showReport, showMenu]);

  // 🟢 Listen to pauseMainVideo and resumeMainVideo from modals (e.g. StoryPlayerModal)
  const wasPlayingBeforeStoryRef = useRef(false);

  useEffect(() => {
    const handlePauseForStory = () => {
      if (adVideoRef.current && !adVideoRef.current.paused) {
        wasPlayingBeforeStoryRef.current = "ad";
        try { adVideoRef.current.pause(); } catch (_) {}
      } else if (videoRef.current && !videoRef.current.paused) {
        wasPlayingBeforeStoryRef.current = "video";
        try { videoRef.current.pause(); } catch (_) {}
        setIsPlaying(false);
      } else {
        wasPlayingBeforeStoryRef.current = false;
      }
    };

    const handleResumeFromStory = () => {
      if (isCoveredByOverlayRef.current || (typeof document !== "undefined" && document.hidden)) {
        wasPlayingBeforeStoryRef.current = false;
        return;
      }
      if (wasPlayingBeforeStoryRef.current === "ad" && adVideoRef.current) {
        safePlay(adVideoRef.current);
        wasPlayingBeforeStoryRef.current = false;
      } else if (wasPlayingBeforeStoryRef.current === "video" && videoRef.current) {
        safePlay(videoRef.current);
        setIsPlaying(true);
        wasPlayingBeforeStoryRef.current = false;
      }
    };

    const handleGlobalPause = (e) => {
      if (e?.detail?.except === "fullscreen") return;
      pauseMediaElement(adVideoRef.current);
      if (e?.detail?.exceptElement && e.detail.exceptElement === videoRef.current) {
        return;
      }
      pauseMediaElement(videoRef.current);
      setIsPlaying(false);
    };

    window.addEventListener("pauseMainVideo", handlePauseForStory);
    window.addEventListener("resumeMainVideo", handleResumeFromStory);
    window.addEventListener("pauseAllMedia", handleGlobalPause);
    return () => {
      window.removeEventListener("pauseMainVideo", handlePauseForStory);
      window.removeEventListener("resumeMainVideo", handleResumeFromStory);
      window.removeEventListener("pauseAllMedia", handleGlobalPause);
    };
  }, []);

  // Creator & Follow States
  const creatorHandle = getVideoCreatorHandle(video);
  const uploaderId = video.uploader_id ? String(video.uploader_id) : null;
  const isCreatorVerified = Boolean(
    video?.is_verified === true || 
    video?.creator_verified === true || 
    video?.creator?.is_verified === true ||
    video?.uploader?.is_verified === true ||
    creatorHandle.toLowerCase() === "naijahomemade"
  );

  const isOwner = Boolean(currentUser && (
    (currentUser.username && currentUser.username.toLowerCase().replace(/^@/, "").trim() === creatorHandle.toLowerCase()) ||
    (uploaderId && (String(currentUser.id) === uploaderId || (currentUser.telegram_user_id && String(currentUser.telegram_user_id) === uploaderId)))
  ));

  const isUserFollowing = Boolean(
    isUserFollowingCreator(currentUser, video) ||
    (currentUser && Array.isArray(currentUser.follows) && currentUser.follows.some(sub => {
      if (sub.creator_username && sub.creator_username.toLowerCase().replace(/^@/, "").trim() === creatorHandle.toLowerCase()) return true;
      if (uploaderId && (String(sub.creator_id) === uploaderId || (sub.telegram_user_id && String(sub.telegram_user_id) === uploaderId))) return true;
      return false;
    }))
  );

  const [isFollowing, setIsFollowing] = useState(isUserFollowing);
  const [isFollowLoading, setIsFollowLoading] = useState(false);

  useEffect(() => {
    setIsFollowing(isUserFollowing);
  }, [isUserFollowing, video.message_id]);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;

    fetch(`${APP_CONFIG.apiUrl}/api/interactions/state/${video.message_id}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    .then(res => res.ok ? res.json() : {})
    .then(data => {
      if (data.isLiked !== undefined) setIsLiked(Boolean(data.isLiked));
      if (data.isSaved !== undefined) setIsSaved(Boolean(data.isSaved));
      if (data.isReposted !== undefined) setIsReposted(Boolean(data.isReposted));
      if (data.isFollowing) setIsFollowing(true);
    })
    .catch(err => console.error("Failed to fetch interaction state", err));

    const isAdminUser = Boolean(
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

    if (isAdminUser || isOwner || (video?.uploader_id && String(currentUser?.id) === String(video.uploader_id))) {
      setCanModify(true);
    } else {
      setCanModify(false);
    }
  }, [video.message_id, video.uploader_id, currentUser, isOwner]);

  const handleFollowClick = async (e) => {
    e?.stopPropagation?.();
    const token = localStorage.getItem("token");
    if (!token || !currentUser) {
      promptLogin("follow");
      return;
    }

    if (!currentUser.email_verified && currentUser.role !== "admin") {
      return promptEmailVerification({ reason: "follow", email: currentUser.email });
    }

    setIsFollowLoading(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(creatorHandle)}/follow`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });

      const data = await res.json();

      if (res.status === 403 && data.requires_email_verification) {
        return promptEmailVerification({ reason: "follow", email: data.email || currentUser?.email });
      }

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to follow creator");
      }

      setIsFollowing(Boolean(data.following));
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (err) {
      console.error("Follow error:", err);
      showToast(err.message || "Failed to follow creator", "error");
    } finally {
      setIsFollowLoading(false);
    }
  };

  const clearStallTimers = () => {
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    if (stallReportTimerRef.current) {
      clearTimeout(stallReportTimerRef.current);
      stallReportTimerRef.current = null;
    }
  };

  const attemptStreamRecovery = async ({ videoEl, reason = "stall", errCode = null, forceRefresh = false } = {}) => {
    const el = videoEl || videoRef.current;
    const activeMsgId = video?.message_id;
    if (!el || activeVideoMsgIdRef.current !== activeMsgId) return false;

    const currentSrc = el.currentSrc || el.getAttribute?.("src") || effectiveVideoUrl || "";
    if (!currentSrc) return false;

    const curPos = Number(el.currentTime || latestPosRef.current || 0);
    const preserveRecoveryPos = () => {
      if (curPos > 0.25) {
        recoveryResumeTimeRef.current = curPos;
        didAutoResumeRef.current = false;
        didHandoffEnsureRef.current = false;
      }
    };

    const recovered = await recoverMediaElementWithR2Fallback({
      element: el,
      currentUrl: currentSrc,
      chatId: video?.chat_id,
      messageId: activeMsgId,
      forceRefresh,
      errCode,
      reason,
      onRecovered: (signedUrl) => {
        if (activeVideoMsgIdRef.current !== activeMsgId) return;
        preserveRecoveryPos();
        setAdoptedFallbackReleased(true);
        setIsLoading(true);
        setHasPlaybackError(false);
        setFallbackVideoUrl(signedUrl);
      },
    });
    if (recovered) return true;

    const allowSocketRetry = reason !== "error" || Number(errCode) === 2;
    if (!allowSocketRetry) return false;

    if (reason === "manual_retry" || stallRecoveryAttemptRef.current < 1) {
      stallRecoveryAttemptRef.current += 1;
      preserveRecoveryPos();
      if (hlsRef.current) {
        try {
          hlsRef.current.startLoad(curPos > 0.25 ? curPos : -1);
          return true;
        } catch (_) {}
      }
      if (!isSignedR2Url(currentSrc)) {
        try {
          const cleanUrl = currentSrc.replace(/([?&])_retry=\d+/g, "");
          const retrySep = cleanUrl.includes("?") ? "&" : "?";
          const freshRetryUrl = `${cleanUrl}${retrySep}_retry=${Date.now()}`;
          setIsLoading(true);
          setHasPlaybackError(false);
          el.src = freshRetryUrl;
          el.load();
          safePlay(el, () => {
            setIsLoading(false);
            setShowControls(true);
          });
          return true;
        } catch (_) {}
      }
    }
    return false;
  };
  const attemptStreamRecoveryRef = useRef(attemptStreamRecovery);
  attemptStreamRecoveryRef.current = attemptStreamRecovery;

  const pauseFullscreenMedia = ({ flush = false, keepalive = true, detach = false } = {}) => {
    clearStallTimers();
    if (flush) {
      flushWatchTelemetry(false, keepalive);
    }
    pauseMediaElement(adVideoRef.current, { detach });
    pauseMediaElement(videoRef.current, { detach });
    setIsPlaying(false);
  };
  const pauseFullscreenMediaRef = useRef(pauseFullscreenMedia);
  pauseFullscreenMediaRef.current = pauseFullscreenMedia;

  useEffect(() => {
    if (isCoveredByOverlay) {
      pauseFullscreenMediaRef.current({ flush: true, keepalive: false });
      return;
    }
    if (!isActive) {
      const adopted = adoptedRecordRef.current;
      const isLiveAdoptedExit = Boolean(
        isExiting &&
        adopted &&
        videoRef.current === adopted.videoEl &&
        !adoptedFallbackReleased &&
        adState === "finished"
      );
      if (isLiveAdoptedExit) {
        clearStallTimers();
        flushWatchTelemetry(false, true);
        pauseMediaElement(adVideoRef.current);
        return;
      }
      pauseFullscreenMediaRef.current({ flush: true, keepalive: false });
    }
  }, [isCoveredByOverlay, isActive, isExiting, adoptedFallbackReleased, adState]);

  const handleCreatorClick = (e, customHandle) => {
    e?.stopPropagation?.();
    pauseFullscreenMedia({ flush: true, keepalive: true });
    const targetHandle = customHandle || creatorHandle;
    if (onCreatorClick) {
      onCreatorClick(targetHandle);
    } else {
      window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: targetHandle }));
    }
  };

  useEffect(() => {
    const activeHandoffMatch = !adoptedFallbackReleased && Boolean(
      adoptedRecordRef.current || peekFeedMediaHandoff(video?.handoff_id, video?.message_id)
    );
    const willPlayVast = shouldPlayVastAd(currentUser);
    const recoveryTarget = Number(recoveryResumeTimeRef.current || 0);
    const resumeTarget = recoveryTarget > 0.25 ? recoveryTarget : Number(video?.initial_playback_time || 0);

    if (!activeHandoffMatch || willPlayVast) {
      setIsLoading(true);
      setCurrentTime(resumeTarget > 0.25 ? resumeTarget : 0);
      setDuration(Number(video?.duration || 0));
      setIsPlaying(false);
    }
    setIsAwaitingInitialSeek(!activeHandoffMatch && resumeTarget > 0.25);
    setShowMenu(false); 

    let isMounted = true;

    if (willPlayVast) {
      setAdState("loading");
      setAdData(null);
      adTrackedRef.current = {
        start: false,
        firstQuartile: false,
        midpoint: false,
        thirdQuartile: false,
        complete: false
      };

      const { vastTag, skipSeconds } = getVastConfig();
      fetchVastAd(vastTag)
        .then((parsedAd) => {
          if (!isMounted) return;
          if (parsedAd && parsedAd.mediaUrl) {
            setAdData(parsedAd);
            setAdCountdown(parsedAd.skipOffsetSeconds || skipSeconds || 5);
            setAdCanSkip(false);
            setAdCurrentTime(0);
            setAdDuration(parsedAd.durationSeconds || 30);
            setAdState("playing");
            recordVastAdPlayed();
          } else {
            setAdState("finished");
          }
        })
        .catch((err) => {
          console.warn("[VAST] Pre-roll fetch failed, skipping ad:", err);
          if (isMounted) setAdState("finished");
        });
    } else {
      setAdState("finished");
      setAdData(null);
    }

    return () => {
      isMounted = false;
    };
  }, [video.message_id, currentUser]);

  // Autoplay recovery for Ad Video
  useEffect(() => {
    if (adState === "playing" && adVideoRef.current && !isCoveredByOverlayRef.current && !(typeof document !== "undefined" && document.hidden)) {
      const playPromise = adVideoRef.current.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          if (adVideoRef.current && !isCoveredByOverlayRef.current) {
            adVideoRef.current.muted = true;
            setIsAdMuted(true);
            safePlay(adVideoRef.current);
          }
        });
      }
    }
  }, [adState, adData]);

  // VAST Ad Event Handlers
  const handleAdPlay = () => {
    if (!adTrackedRef.current.start && adData) {
      adTrackedRef.current.start = true;
      sendVastBeacons(adData.impressionUrls);
      sendVastBeacons(adData.trackingEvents.start);
    }
  };

  const handleAdTimeUpdate = () => {
    const el = adVideoRef.current;
    if (!el || !adData) return;

    const cur = el.currentTime;
    const dur = el.duration || adData.durationSeconds || 30;
    setAdCurrentTime(cur);
    setAdDuration(dur);

    const skipOffset = adData.skipOffsetSeconds || 5;
    const remaining = Math.max(0, Math.ceil(skipOffset - cur));
    setAdCountdown(remaining);
    if (remaining === 0 && !adCanSkip) {
      setAdCanSkip(true);
    }

    if (dur > 0) {
      const pct = (cur / dur) * 100;
      if (pct >= 25 && !adTrackedRef.current.firstQuartile) {
        adTrackedRef.current.firstQuartile = true;
        sendVastBeacons(adData.trackingEvents.firstQuartile);
      }
      if (pct >= 50 && !adTrackedRef.current.midpoint) {
        adTrackedRef.current.midpoint = true;
        sendVastBeacons(adData.trackingEvents.midpoint);
      }
      if (pct >= 75 && !adTrackedRef.current.thirdQuartile) {
        adTrackedRef.current.thirdQuartile = true;
        sendVastBeacons(adData.trackingEvents.thirdQuartile);
      }
    }
  };

  const handleAdEnded = () => {
    if (adData && !adTrackedRef.current.complete) {
      adTrackedRef.current.complete = true;
      sendVastBeacons(adData.trackingEvents.complete);
    }
    setAdState("finished");
  };

  const handleAdSkip = (e) => {
    e?.stopPropagation?.();
    if (!adCanSkip) return;
    if (adData) {
      sendVastBeacons(adData.trackingEvents.skip);
    }
    setAdState("finished");
  };

  const handleAdClick = (e) => {
    e?.stopPropagation?.();
    if (!adData || !adData.clickThroughUrl) return;

    sendVastBeacons(adData.clickTrackingUrls);

    const dest = adData.clickThroughUrl;
    if (window.Telegram?.WebApp?.openLink) {
      window.Telegram.WebApp.openLink(dest, { try_instant_view: false });
    } else {
      window.open(dest, "_blank", "noopener");
    }
  };

  const handleAdError = () => {
    if (adData) {
      sendVastBeacons(adData.errorUrls, { errorCode: 405 });
    }
    setAdState("finished");
  };

  const flushWatchTelemetry = (completed = false, keepalive = false) => {
    if (!video?.message_id) return;
    if (playStartTsRef.current) {
      sessionWatchSecRef.current += Math.max(0, (Date.now() - playStartTsRef.current) / 1000);
      playStartTsRef.current = isPlaying ? Date.now() : null;
    }
    const dur = Number(videoRef.current?.duration || latestDurRef.current || video.duration || 0);
    const pos = Number(videoRef.current?.currentTime ?? latestPosRef.current ?? 0);
    if (sessionWatchSecRef.current < 0.8 && !completed && pos < 3) return;
    reportWatchProgress({
      message_id: video.message_id,
      chat_id: video.chat_id,
      watch_seconds: sessionWatchSecRef.current,
      duration_seconds: dur,
      last_position_seconds: pos,
      completed,
      keepalive
    });
    if (completed) {
      trackEvent("video_complete", {
        target_type: "video",
        target_id: String(video.message_id),
        category: video.category || "general",
        duration_ms: Math.round(sessionWatchSecRef.current * 1000),
        metadata: { surface: "fullscreen" },
        dedupMs: 4000
      });
    } else if (keepalive && dur > 8 && sessionWatchSecRef.current < 4 && pos / dur < 0.2) {
      trackEvent("video_skip", {
        target_type: "video",
        target_id: String(video.message_id),
        category: video.category || "general",
        duration_ms: Math.round(sessionWatchSecRef.current * 1000),
        metadata: { surface: "fullscreen" }
      });
    }
  };

  const applyInitialResumeSeek = (videoEl, durSeconds = 0) => {
    if (!videoEl) return false;
    const recoveryTime = Number(recoveryResumeTimeRef.current || 0);
    const dur = Number(durSeconds || videoEl.duration || latestDurRef.current || 0);
    if (recoveryTime > 0.25 && (dur <= 0 || recoveryTime < Math.max(0.5, dur - 0.35))) {
      recoveryResumeTimeRef.current = 0;
      didAutoResumeRef.current = true;
      didHandoffEnsureRef.current = true;
      try {
        videoEl.currentTime = recoveryTime;
        setCurrentTime(recoveryTime);
        latestPosRef.current = recoveryTime;
        return true;
      } catch (_) {}
    }
    if (didAutoResumeRef.current || hasLoopedOrSeekedRef.current) return false;
    const handoffTime = Number(video?.initial_playback_time || 0);
    if (handoffTime > 0.25 && (dur <= 0 || handoffTime < Math.max(0.5, dur - 0.35))) {
      didAutoResumeRef.current = true;
      didHandoffEnsureRef.current = true;
      try {
        videoEl.currentTime = handoffTime;
        setCurrentTime(handoffTime);
        latestPosRef.current = handoffTime;
        return true;
      } catch (_) {}
    }
    if (dur >= 30) {
      didAutoResumeRef.current = true;
      didHandoffEnsureRef.current = true;
      const savedPos = getSavedResumePosition(video.message_id, video.last_position_seconds);
      if (savedPos >= 5 && savedPos < dur * 0.9) {
        try {
          videoEl.currentTime = savedPos;
          setCurrentTime(savedPos);
          latestPosRef.current = savedPos;
          return true;
        } catch (_) {}
      }
    }
    return false;
  };

  const quartilesFiredRef = useRef({ 25: false, 50: false, 75: false });

  useEffect(() => {
    quartilesFiredRef.current = { 25: false, 50: false, 75: false };
    hasManualZoomRef.current = false;
    sessionWatchSecRef.current = 0;
    playStartTsRef.current = null;
    lastWatchBeaconTsRef.current = 0;
    const handoffMatch = !adoptedFallbackReleased
      ? peekFeedMediaHandoff(video?.handoff_id, video?.message_id)
      : null;
    const preservedCurrent = handoffMatch
      ? Number(handoffMatch.currentTime || video?.initial_playback_time || 0)
      : (initialResumeTarget > 0.25 ? initialResumeTarget : 0);
    latestPosRef.current = preservedCurrent;
    latestDurRef.current = Number(handoffMatch?.videoEl?.duration || video?.duration || 0);
    if (!manualMuteOverrideRef.current) {
      isMutedRef.current = false;
      setIsMuted(false);
    }

    if (handoffMatch?.dims?.width > 0 && handoffMatch?.dims?.height > 0) {
      cacheVideoDimensions(video, handoffMatch.dims.width, handoffMatch.dims.height);
    }
    const knownDims = handoffMatch?.dims || getCachedVideoDimensions(video);
    if (knownDims) {
      videoNaturalDimsRef.current = knownDims;
      setMediaDims(knownDims);
      setIsZoomed(isDesktop ? true : shouldMaximizeVideoOnMobile(knownDims, isDesktop));
      setIsAspectReady(true);
      return;
    }

    videoNaturalDimsRef.current = { width: 0, height: 0 };
    setMediaDims({ width: 0, height: 0 });
    setIsZoomed(Boolean(isDesktop));

    setIsAspectReady(isDesktop);
    let cancelled = false;

    if (typeof Image !== "undefined" && video?.thumbnail_url) {
      const probe = new Image();
      probe.onload = () => {
        if (!cancelled && probe.naturalWidth > 0 && probe.naturalHeight > 0) {
          syncAutoZoom(probe.naturalWidth, probe.naturalHeight);
        }
      };
      probe.src = video.thumbnail_url;
    }

    const fallbackTimer = isDesktop
      ? null
      : setTimeout(() => {
          if (!cancelled) setIsAspectReady(true);
        }, 450);

    return () => {
      cancelled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [video?.message_id]);

  const handleClose = () => {
    const el = videoRef.current;
    wasPlayingOnExitRef.current = Boolean(el && !el.paused && !el.ended);
    const adopted = adoptedRecordRef.current;
    const isLiveAdoptedReturn = Boolean(
      adopted &&
      el &&
      el === adopted.videoEl &&
      !adoptedFallbackReleased &&
      adState === "finished"
    );
    if (isLiveAdoptedReturn) {
      clearStallTimers();
      flushWatchTelemetry(false, true);
      pauseMediaElement(adVideoRef.current);
    } else {
      pauseFullscreenMedia({ flush: true, keepalive: true });
    }
    onClose();
  };
  handleCloseRef.current = handleClose;

  useEffect(() => {
    const currentVideoEl = videoRef.current;
    const currentAdEl = adVideoRef.current;
    return () => {
      flushWatchTelemetry(false, true);
      pauseMediaElement(currentAdEl, { detach: true });
      if (currentVideoEl && currentVideoEl !== lastAdoptedElRef.current) {
        pauseMediaElement(currentVideoEl, { detach: true });
      }
    };
  }, [video?.message_id]);

  const videoDomHandlersRef = useRef({});
  videoDomHandlersRef.current = {
    onTimeUpdate: () => {
      clearStallTimers();
      handleTimeUpdate();
    },
    onLoadedMetadata: () => {
      const nw = videoRef.current?.videoWidth || 0;
      const nh = videoRef.current?.videoHeight || 0;
      if (nw > 0 && nh > 0) {
        syncAutoZoom(nw, nh);
      }
      if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
        const dur = videoRef.current.duration;
        setDuration(dur);
        latestDurRef.current = dur;
        applyInitialResumeSeek(videoRef.current, dur);
      }
    },
    onSeeked: () => {
      setIsAwaitingInitialSeek(false);
    },
    onWaiting: () => {
      const elAtWait = videoRef.current;
      if (
        !elAtWait ||
        elAtWait.paused ||
        elAtWait.ended ||
        !isActiveRef.current ||
        isCoveredByOverlayRef.current ||
        (typeof document !== "undefined" && document.hidden)
      ) {
        return;
      }
      clearStallTimers();
      waitingTimerRef.current = setTimeout(() => {
        setIsLoading(true);
      }, 240);
      stallReportTimerRef.current = setTimeout(async () => {
        const stallingEl = videoRef.current;
        const activeMsgId = video?.message_id;
        if (
          !stallingEl ||
          stallingEl.paused ||
          stallingEl.ended ||
          stallingEl.readyState >= 3 ||
          !isActiveRef.current ||
          isCoveredByOverlayRef.current ||
          (typeof document !== "undefined" && document.hidden)
        ) {
          return;
        }
        await attemptStreamRecoveryRef.current({ videoEl: stallingEl, reason: "stall" });
        if (activeVideoMsgIdRef.current !== activeMsgId) return;
        stallReportTimerRef.current = setTimeout(() => {
          const elNow = videoRef.current;
          if (
            !elNow ||
            elNow.paused ||
            elNow.ended ||
            elNow.readyState >= 3 ||
            !isActiveRef.current ||
            isCoveredByOverlayRef.current ||
            (typeof document !== "undefined" && document.hidden)
          ) {
            return;
          }
          if (activeVideoMsgIdRef.current !== activeMsgId) return;
          reportClientIssue("playback_stall", {
            event_category: "performance",
            target_type: "video",
            target_id: activeMsgId,
            category: video?.category,
            component: "FullscreenPlayer",
            duration_ms: 12000,
            value_num: 12000,
            message: "Video stream stalled >12s",
            dedupMs: 15000,
            metadata: {
              storage_node: resolveStorageNode(effectiveVideoUrl || video),
              is_hls: Boolean(effectiveVideoUrl?.includes(".m3u8")),
              ready_state: elNow.readyState,
              ...getNetworkContext(),
            }
          });
        }, 6500);
      }, 5500);
    },
    onLoadedData: () => {
      const nw = videoRef.current?.videoWidth || 0;
      const nh = videoRef.current?.videoHeight || 0;
      if (nw > 0 && nh > 0 && (videoNaturalDimsRef.current.width !== nw || videoNaturalDimsRef.current.height !== nh)) {
        syncAutoZoom(nw, nh);
      }
      clearStallTimers();
      if (!videoRef.current?.seeking) {
        setIsAwaitingInitialSeek(false);
      }
      setIsLoading(false);
      setHasPlaybackError(false);
    },
    onCanPlay: () => {
      clearStallTimers();
      const el = videoRef.current;
      const dur = Number(el?.duration || latestDurRef.current || 0);
      const recoveryTime = Number(recoveryResumeTimeRef.current || 0);
      if (recoveryTime > 0.25 && el && (dur <= 0 || recoveryTime < Math.max(0.5, dur - 0.35))) {
        recoveryResumeTimeRef.current = 0;
        didAutoResumeRef.current = true;
        didHandoffEnsureRef.current = true;
        if (Math.abs(el.currentTime - recoveryTime) > 1.2) {
          try {
            el.currentTime = recoveryTime;
            setCurrentTime(recoveryTime);
            latestPosRef.current = recoveryTime;
          } catch (_) {}
        }
      } else {
        const handoffTime = Number(video?.initial_playback_time || 0);
        if (
          !didHandoffEnsureRef.current &&
          !hasLoopedOrSeekedRef.current &&
          !adoptedRecordRef.current &&
          handoffTime > 0.25 &&
          el &&
          (dur <= 0 || handoffTime < Math.max(0.5, dur - 0.35))
        ) {
          didHandoffEnsureRef.current = true;
          if (Math.abs(el.currentTime - handoffTime) > 1.2) {
            try {
              el.currentTime = handoffTime;
              setCurrentTime(handoffTime);
              latestPosRef.current = handoffTime;
            } catch (_) {}
          }
        }
      }
      if (!el?.seeking) {
        setIsAwaitingInitialSeek(false);
      }
      setIsLoading(false);
      setHasPlaybackError(false);
    },
    onCanPlayThrough: () => {
      clearStallTimers();
      setIsLoading(false);
    },
    onPlaying: () => {
      clearStallTimers();
      setIsAwaitingInitialSeek(false);
      setIsLoading(false);
      setHasPlaybackError(false);
      setIsPlaying(true);
      if (!videoRef.current?.seeking) {
        const curT = Number(videoRef.current?.currentTime || 0);
        if (initialResumeTarget <= 0.25 || curT >= Math.max(0, initialResumeTarget - 1.2)) {
          didAutoResumeRef.current = true;
          didHandoffEnsureRef.current = true;
        }
      }
      if (!playStartTsRef.current) playStartTsRef.current = Date.now();
      if (!ttffReportedRef.current && playbackLoadStartRef.current > 0) {
        ttffReportedRef.current = true;
        const ttff = Math.min(30000, Math.max(0, Date.now() - playbackLoadStartRef.current));
        trackEvent("playback_ttff", {
          event_category: "performance",
          target_type: "video",
          target_id: video?.message_id,
          category: video?.category,
          duration_ms: ttff,
          value_num: ttff,
          dedupMs: 5000,
          metadata: {
            storage_node: resolveStorageNode(effectiveVideoUrl || video),
            is_hls: Boolean(effectiveVideoUrl?.includes(".m3u8")),
            ...getNetworkContext(),
          }
        });
      }
    },
    onPlay: () => {
      setIsPlaying(true);
      if (!playStartTsRef.current) playStartTsRef.current = Date.now();
    },
    onPause: () => {
      clearStallTimers();
      setIsPlaying(false);
      flushWatchTelemetry(false, false);
    },
    onEnded: () => {
      clearStallTimers();
      hasLoopedOrSeekedRef.current = true;
      didAutoResumeRef.current = true;
      didHandoffEnsureRef.current = true;
      flushWatchTelemetry(true, false);
      const el = videoRef.current;
      if (el && !isCoveredByOverlayRef.current && !(typeof document !== "undefined" && document.hidden)) {
        try {
          if (hlsRef.current) {
            hlsRef.current.startLoad(0);
          }
          el.currentTime = 0;
          setCurrentTime(0);
          latestPosRef.current = 0;
          safePlay(el);
        } catch (_) {}
      }
    },
    onError: async (e) => {
      const videoEl = e.currentTarget || videoRef.current;
      clearStallTimers();
      const errCode = videoEl?.error?.code;
      const activeMsgId = video?.message_id;
      const currentSrc = videoEl?.currentSrc || videoEl?.getAttribute?.("src") || effectiveVideoUrl;

      if (!currentSrc || Number(errCode) === 1) {
        setIsLoading(false);
        return;
      }

      const recovered = await attemptStreamRecoveryRef.current({
        videoEl,
        reason: "error",
        errCode,
      });
      if (recovered) return;

      console.warn("[Player] Video error event:", errCode, currentSrc);
      setIsLoading(false);
      if (activeVideoMsgIdRef.current === activeMsgId && errCode && Number(errCode) !== 1) {
        setHasPlaybackError(true);
      }
      reportPlaybackError({
        component: "FullscreenPlayer",
        targetType: "video",
        targetId: activeMsgId,
        category: video?.category,
        videoEl
      });
    },
  };

  useLayoutEffect(() => {
    didAutoResumeRef.current = false;
    didHandoffEnsureRef.current = false;
    hasLoopedOrSeekedRef.current = false;

    if (adoptedFallbackReleased) {
      setHasAdoptedVideo(false);
      return;
    }

    const slot = adoptedSlotRef.current;
    const handoff = adoptFeedMediaHandoff(video?.handoff_id, video?.message_id);
    if (!slot || !handoff?.videoEl) {
      setHasAdoptedVideo(false);
      setHasRevealedHandoff(true);
      return;
    }

    adoptedRecordRef.current = handoff;
    lastAdoptedElRef.current = handoff.videoEl;
    didAutoResumeRef.current = true;
    didHandoffEnsureRef.current = true;
    setHasAdoptedVideo(true);

    const el = handoff.videoEl;
    el.loop = true;
    videoRef.current = el;
    hlsRef.current = handoff.hlsInstance || null;

    el.style.width = "100%";
    el.style.height = "100%";
    el.style.maxHeight = "none";
    el.style.borderRadius = "0";
    el.style.objectFit = isZoomed ? "cover" : "contain";
    el.style.objectPosition = "center";
    el.style.transition = "transform 0.3s ease";
    el.style.transform = isRotated ? "rotate(90deg)" : "none";
    el.style.display = adState === "playing" ? "none" : "block";
    el.style.opacity = "1";
    el.style.pointerEvents = "none";
    el.style.userSelect = "none";
    el.style.webkitUserSelect = "none";
    el.style.webkitTouchCallout = "none";

    if (el.parentElement !== slot) {
      slot.appendChild(el);
    }

    const nw = el.videoWidth || handoff.dims?.width || 0;
    const nh = el.videoHeight || handoff.dims?.height || 0;
    if (nw > 0 && nh > 0) {
      syncAutoZoom(nw, nh);
    }
    const dur = Number(el.duration || video?.duration || 0);
    if (Number.isFinite(dur) && dur > 0) {
      setDuration(dur);
      latestDurRef.current = dur;
    }
    const cur = Number(el.currentTime || handoff.currentTime || 0);
    if (Number.isFinite(cur) && cur > 0) {
      setCurrentTime(cur);
      latestPosRef.current = cur;
    }

    const onTimeUpdate = (ev) => videoDomHandlersRef.current.onTimeUpdate?.(ev);
    const onLoadedMetadata = (ev) => videoDomHandlersRef.current.onLoadedMetadata?.(ev);
    const onSeeked = (ev) => videoDomHandlersRef.current.onSeeked?.(ev);
    const onWaiting = (ev) => videoDomHandlersRef.current.onWaiting?.(ev);
    const onLoadedData = (ev) => videoDomHandlersRef.current.onLoadedData?.(ev);
    const onCanPlay = (ev) => videoDomHandlersRef.current.onCanPlay?.(ev);
    const onCanPlayThrough = (ev) => videoDomHandlersRef.current.onCanPlayThrough?.(ev);
    const onPlaying = (ev) => videoDomHandlersRef.current.onPlaying?.(ev);
    const onPlay = (ev) => videoDomHandlersRef.current.onPlay?.(ev);
    const onPause = (ev) => videoDomHandlersRef.current.onPause?.(ev);
    const onEnded = (ev) => videoDomHandlersRef.current.onEnded?.(ev);
    const onError = (ev) => videoDomHandlersRef.current.onError?.(ev);

    el.addEventListener("timeupdate", onTimeUpdate);
    el.addEventListener("loadedmetadata", onLoadedMetadata);
    el.addEventListener("seeked", onSeeked);
    el.addEventListener("waiting", onWaiting);
    el.addEventListener("loadeddata", onLoadedData);
    el.addEventListener("canplay", onCanPlay);
    el.addEventListener("canplaythrough", onCanPlayThrough);
    el.addEventListener("playing", onPlaying);
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("ended", onEnded);
    el.addEventListener("error", onError);

    playbackLoadStartRef.current = Date.now();
    if (!initialWillPlayVast) {
      setIsLoading(false);
      setHasPlaybackError(false);
      setIsAspectReady(true);
      setIsAwaitingInitialSeek(false);
      el.muted = Boolean(isMutedRef.current);
      if (el.paused) {
        const p = el.play();
        if (p !== undefined) {
          p.then(() => {
            if (!isCoveredByOverlayRef.current && !document.hidden) {
              setIsPlaying(true);
              if (!playStartTsRef.current) playStartTsRef.current = Date.now();
            } else {
              pauseMediaElement(el);
              setIsPlaying(false);
            }
          }).catch((err) => {
            if (err?.name === "NotAllowedError" && !el.muted && !isCoveredByOverlayRef.current && !document.hidden) {
              el.muted = true;
              isMutedRef.current = true;
              setIsMuted(true);
              const mp = el.play();
              if (mp !== undefined) {
                mp.then(() => {
                  setIsPlaying(true);
                  if (!playStartTsRef.current) playStartTsRef.current = Date.now();
                }).catch(() => {
                  setIsPlaying(false);
                  setShowControls(true);
                });
              }
            }
          });
        }
      } else {
        setIsPlaying(true);
        if (!playStartTsRef.current) playStartTsRef.current = Date.now();
      }
      if (!ttffReportedRef.current) {
        ttffReportedRef.current = true;
        trackEvent("playback_ttff", {
          event_category: "performance",
          target_type: "video",
          target_id: video?.message_id,
          category: video?.category,
          duration_ms: 0,
          value_num: 0,
          dedupMs: 5000,
          metadata: {
            storage_node: resolveStorageNode(handoff.videoUrl || video),
            is_hls: Boolean(handoff.videoUrl?.includes(".m3u8")),
            is_adopted_handoff: true,
            ...getNetworkContext(),
          }
        });
      }
    } else {
      try { el.pause(); } catch (_) {}
      el.muted = true;
      setIsPlaying(false);
    }

    // Smooth GPU FLIP expand animation from inline FeedPost bounds -> Fullscreen target
    let flipCleanupTimer = null;
    let rafFlipId = null;
    const prefersReduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const src = handoff.sourceRect;
    const animTarget = isDesktop ? desktopTheaterStageRef.current : stageTransformRef.current;
    const measureTarget = isDesktop
      ? (desktopVideoPaneRef.current || desktopTheaterStageRef.current)
      : stageTransformRef.current;

    if (!prefersReduced && src && src.width > 24 && src.height > 24 && animTarget && measureTarget) {
      const dst = measureTarget.getBoundingClientRect();
      if (dst.width > 24 && dst.height > 24) {
        const rawScale = isDesktop
          ? Math.max(0.74, Math.min(0.96, src.width / dst.width))
          : Math.max(0.45, Math.min(1, src.width / dst.width));
        const dxRaw = (src.left + src.width / 2) - (dst.left + dst.width / 2);
        const dyRaw = (src.top + src.height / 2) - (dst.top + dst.height / 2);
        const dx = isDesktop ? dxRaw * 0.55 : dxRaw;
        const dy = isDesktop ? dyRaw * 0.55 : dyRaw;

        animTarget.style.transition = "none";
        animTarget.style.willChange = "transform";
        animTarget.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${rawScale.toFixed(4)})`;
        setHasRevealedHandoff(false);
        void animTarget.offsetWidth;

        rafFlipId = requestAnimationFrame(() => {
          setHasRevealedHandoff(true);
          animTarget.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
          animTarget.style.transform = "translate3d(0, 0, 0) scale(1)";
          flipCleanupTimer = setTimeout(() => {
            if (animTarget) {
              animTarget.style.transition = "";
              animTarget.style.transform = "";
              animTarget.style.willChange = "auto";
            }
          }, 240);
        });
      } else {
        setHasRevealedHandoff(true);
      }
    } else {
      setHasRevealedHandoff(true);
    }

    return () => {
      if (rafFlipId) cancelAnimationFrame(rafFlipId);
      if (flipCleanupTimer) clearTimeout(flipCleanupTimer);
      if (animTarget) {
        animTarget.style.transition = "";
        animTarget.style.transform = "";
        animTarget.style.willChange = "auto";
      }
      el.removeEventListener("timeupdate", onTimeUpdate);
      el.removeEventListener("loadedmetadata", onLoadedMetadata);
      el.removeEventListener("seeked", onSeeked);
      el.removeEventListener("waiting", onWaiting);
      el.removeEventListener("loadeddata", onLoadedData);
      el.removeEventListener("canplay", onCanPlay);
      el.removeEventListener("canplaythrough", onCanPlayThrough);
      el.removeEventListener("playing", onPlaying);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("error", onError);

      flushWatchTelemetry(false, true);
      const returningTime = Number(el.currentTime || latestPosRef.current || 0);
      const returningWasPlaying = Boolean(wasPlayingOnExitRef.current || (!el.paused && !el.ended));
      const returningUrl = el.currentSrc || el.getAttribute?.("src") || handoff.videoUrl || null;
      if (videoRef.current === el) videoRef.current = null;
      if (hlsRef.current === handoff.hlsInstance) hlsRef.current = null;
      adoptedRecordRef.current = null;
      releaseFeedMediaHandoff(handoff.handoffId, {
        returnToFeed: true,
        wasPlaying: returningWasPlaying,
        currentTime: returningTime,
        videoUrl: returningUrl,
        resumeInFeed: !isCoveredByOverlayRef.current,
      });
    };
  }, [video?.message_id, video?.handoff_id, adoptedFallbackReleased]);

  // Reverse GPU FLIP on close: smoothly glides live adopted <video> pixel-perfectly into
  // FeedPost's live bounding rect + corner radius, and broadcasts currentTime for non-adopted sync.
  useLayoutEffect(() => {
    if (!isExiting) {
      didNotifyReturnRef.current = false;
      const stageEl = stageTransformRef.current;
      if (stageEl) {
        stageEl.style.clipPath = "";
      }
      return;
    }

    const el = videoRef.current;
    if (!wasPlayingOnExitRef.current && el && !el.paused && !el.ended) {
      wasPlayingOnExitRef.current = true;
    }

    const adopted = adoptedRecordRef.current;
    const isLiveAdopted = Boolean(
      adopted &&
      el &&
      adopted.videoEl === el &&
      !adoptedFallbackReleased &&
      adState === "finished"
    );

    if (!didNotifyReturnRef.current && video?.message_id) {
      didNotifyReturnRef.current = true;
      notifyFeedFullscreenReturning({
        messageId: video.message_id,
        currentTime: Number(el?.currentTime || latestPosRef.current || 0),
        duration: Number(el?.duration || latestDurRef.current || video?.duration || 0),
        videoUrl: el?.currentSrc || el?.getAttribute?.("src") || effectiveVideoUrl || null,
        wasPlaying: Boolean(wasPlayingOnExitRef.current),
        isAdopted: isLiveAdopted,
      });
    }

    if (!isLiveAdopted) return;

    // Immediately match the FeedPost's mute state on exit so audio cuts cleanly if the feed post was muted
    // (or stays continuously on if the user had unmuted the feed post).
    if (typeof adopted.getReturnMuted === "function") {
      try {
        el.muted = Boolean(adopted.getReturnMuted());
      } catch (_) {}
    }

    const stageEl = stageTransformRef.current;
    if (!stageEl) return;

    // Clear any in-flight open FLIP transform before measuring live geometry for close FLIP
    if (desktopTheaterStageRef.current) {
      desktopTheaterStageRef.current.style.transition = "none";
      desktopTheaterStageRef.current.style.transform = "";
    }
    stageEl.style.transition = "none";
    stageEl.style.transform = "translate3d(0, 0, 0) scale(1)";
    stageEl.style.clipPath = "inset(0px 0px 0px 0px round 0px)";

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const targetRect =
      (typeof adopted.getReturnRect === "function" ? adopted.getReturnRect() : null) ||
      adopted.sourceRect;
    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;
    const hasVisibleTarget = Boolean(
      targetRect &&
      targetRect.width > 24 &&
      targetRect.height > 24 &&
      targetRect.bottom > 0 &&
      targetRect.top < vh &&
      targetRect.right > 0 &&
      targetRect.left < vw
    );
    const dst = stageEl.getBoundingClientRect();

    if (!prefersReduced && !isRotated && hasVisibleTarget && dst.width > 24 && dst.height > 24) {
      const nw = el.videoWidth || adopted.dims?.width || dst.width;
      const nh = el.videoHeight || adopted.dims?.height || dst.height;
      const ar = nw > 0 && nh > 0 ? nw / nh : dst.width / dst.height;
      let renderedW = dst.width;
      let renderedH = dst.height;
      if (isZoomed) {
        if (dst.width / dst.height > ar) {
          renderedW = dst.width;
          renderedH = dst.width / ar;
        } else {
          renderedH = dst.height;
          renderedW = dst.height * ar;
        }
      } else {
        if (dst.width / dst.height > ar) {
          renderedH = dst.height;
          renderedW = dst.height * ar;
        } else {
          renderedW = dst.width;
          renderedH = dst.width / ar;
        }
      }

      const minCoverScale = Math.max(targetRect.width / dst.width, targetRect.height / dst.height);
      const renderedScale = Math.max(targetRect.width / renderedW, targetRect.height / renderedH);
      const scale = Math.max(0.15, minCoverScale, renderedScale);
      const dx = (targetRect.left + targetRect.width / 2) - (dst.left + dst.width / 2);
      const dy = (targetRect.top + targetRect.height / 2) - (dst.top + dst.height / 2);
      const clipW = targetRect.width / scale;
      const clipH = targetRect.height / scale;
      const insetX = Math.max(0, (dst.width - clipW) / 2);
      const insetY = Math.max(0, (dst.height - clipH) / 2);
      const rawRadii =
        typeof adopted.getReturnRadii === "function" ? adopted.getReturnRadii() : [8, 8, 8, 8];
      const rCss = (Array.isArray(rawRadii) && rawRadii.length === 4 ? rawRadii : [8, 8, 8, 8])
        .map((r) => `${(Number(r || 0) / Math.max(scale, 0.05)).toFixed(1)}px`)
        .join(" ");

      stageEl.style.transition = "none";
      stageEl.style.willChange = "transform, clip-path";
      stageEl.style.transform = "translate3d(0, 0, 0) scale(1)";
      stageEl.style.clipPath = "inset(0px 0px 0px 0px round 0px)";
      void stageEl.offsetWidth;

      stageEl.style.transition =
        "transform 170ms cubic-bezier(0.22, 1, 0.36, 1), clip-path 170ms cubic-bezier(0.22, 1, 0.36, 1)";
      stageEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      stageEl.style.clipPath = `inset(${insetY.toFixed(1)}px ${insetX.toFixed(1)}px ${insetY.toFixed(1)}px ${insetX.toFixed(1)}px round ${rCss})`;
    } else if (!prefersReduced) {
      stageEl.style.transition =
        "transform 170ms cubic-bezier(0.32, 0.72, 0, 1), opacity 170ms ease-out";
      stageEl.style.transform = "scale(0.95) translate3d(0, 14px, 0)";
      stageEl.style.opacity = "0";
    }
  }, [isExiting, adoptedFallbackReleased, adState, isZoomed, isRotated, video?.message_id, video?.duration, effectiveVideoUrl]);

  // Keep adopted <video> element styles/mute in sync with interactive Fullscreen toggles
  useEffect(() => {
    const adopted = adoptedRecordRef.current;
    if (isExiting || !hasAdoptedVideo || !adopted?.videoEl || adoptedFallbackReleased) return;
    const el = adopted.videoEl;
    el.style.objectFit = isZoomed ? "cover" : "contain";
    el.style.transform = isRotated ? "rotate(90deg)" : "none";
    el.style.display = adState === "playing" ? "none" : "block";
    el.muted = Boolean(isMuted);
  }, [isExiting, hasAdoptedVideo, adoptedFallbackReleased, isZoomed, isRotated, adState, isMuted]);

  useEffect(() => {
    const adopted = adoptedRecordRef.current;
    const videoElement = videoRef.current;
    if (!videoElement) return;

    // When adopting the already-live FeedPost <video>, preserve its decoded pipeline & buffer cleanly
    if (hasAdoptedVideo && !adoptedFallbackReleased && adopted?.videoEl === videoElement) {
      if (adState !== "finished") {
        try { videoElement.pause(); } catch (_) {}
        return;
      }
      setHasPlaybackError(false);
      setIsLoading(false);
      videoElement.muted = Boolean(isMutedRef.current);
      if (videoElement.paused && !isCoveredByOverlayRef.current && !(typeof document !== "undefined" && document.hidden)) {
        const p = videoElement.play();
        if (p !== undefined) {
          p.then(() => {
            if (!isCoveredByOverlayRef.current && !document.hidden) {
              setIsPlaying(true);
              if (!playStartTsRef.current) playStartTsRef.current = Date.now();
            } else {
              pauseMediaElement(videoElement);
              setIsPlaying(false);
            }
          }).catch((err) => {
            if (err?.name === "NotAllowedError" && !videoElement.muted && !isCoveredByOverlayRef.current && !document.hidden) {
              videoElement.muted = true;
              isMutedRef.current = true;
              setIsMuted(true);
              safePlay(videoElement, () => setIsPlaying(true));
            }
          });
        }
      }
      return;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!effectiveVideoUrl) {
      setIsLoading(true);
      return;
    }

    // 🟢 Wait until VAST pre-roll is finished or skipped
    if (adState !== "finished") {
      return;
    }

    setHasPlaybackError(false);
    playbackLoadStartRef.current = Date.now();
    ttffReportedRef.current = false;

    const recoveryTarget = Number(recoveryResumeTimeRef.current || 0);
    const resumeTarget = recoveryTarget > 0.25 ? recoveryTarget : Number(video?.initial_playback_time || 0);
    let seekDoneTimer = null;
    let deferredPlayListener = null;
    let deferredSeekedListener = null;

    const playVideo = () => {
      if (isCoveredByOverlayRef.current || (typeof document !== "undefined" && document.hidden)) {
        setIsLoading(false);
        setIsPlaying(false);
        return;
      }
      if (videoElement.readyState >= 1) {
        applyInitialResumeSeek(videoElement);
      }
      videoElement.muted = Boolean(isMutedRef.current);
      const playPromise = videoElement.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            if (isCoveredByOverlayRef.current || (typeof document !== "undefined" && document.hidden)) {
              pauseMediaElement(videoElement);
              setIsPlaying(false);
            } else {
              setIsPlaying(true);
            }
            setIsLoading(false);
          })
          .catch((err) => {
            console.warn("[Player] Autoplay promise caught:", err);
            if (err?.name === "NotAllowedError" && !videoElement.muted && !isCoveredByOverlayRef.current && !(typeof document !== "undefined" && document.hidden)) {
              videoElement.muted = true;
              isMutedRef.current = true;
              setIsMuted(true);
              const mutedPromise = videoElement.play();
              if (mutedPromise !== undefined) {
                mutedPromise
                  .then(() => {
                    if (!isCoveredByOverlayRef.current && !(typeof document !== "undefined" && document.hidden)) {
                      setIsPlaying(true);
                    } else {
                      pauseMediaElement(videoElement);
                      setIsPlaying(false);
                    }
                    setIsLoading(false);
                  })
                  .catch(() => {
                    setIsLoading(false);
                    setIsPlaying(false);
                    setShowControls(true);
                  });
                return;
              }
            }
            setIsLoading(false);
            setIsPlaying(false);
            setShowControls(true);
          });
      }
    };

    const handoffPos = Number(video?.initial_playback_time || 0);
    if (effectiveVideoUrl.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        startLevel: -1,
        capLevelToPlayerSize: true,
        startPosition: handoffPos > 0.25 ? handoffPos : -1,
      });
      hls.loadSource(effectiveVideoUrl);
      hls.attachMedia(videoElement);
      hlsRef.current = hls;

      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        setIsAwaitingInitialSeek(false);
        setIsLoading(false);
        playVideo();
      });

      hls.on(window.Hls.Events.ERROR, (event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case window.Hls.ErrorTypes.NETWORK_ERROR:
              hls.startLoad();
              break;
            case window.Hls.ErrorTypes.MEDIA_ERROR:
              hls.recoverMediaError();
              break;
            default:
              hls.destroy();
              setIsLoading(false);
              setHasPlaybackError(true);
              reportPlaybackError({
                component: "FullscreenPlayerHLS",
                targetType: "video",
                targetId: video?.message_id,
                category: video?.category,
                message: `HLS fatal error: ${data.details || data.type}`
              });
              break;
          }
        }
      });
    } else {
      if (videoElement.src !== effectiveVideoUrl) {
        videoElement.src = effectiveVideoUrl;
      }
      if (videoElement.readyState >= 2 && (resumeTarget <= 0.25 || didAutoResumeRef.current)) {
        setIsAwaitingInitialSeek(false);
        setIsLoading(false);
      }

      // If starting mid-video without an adopted element, seek to handoff position BEFORE calling .play()
      // so the browser never decodes or flashes Frame 0 before seeking.
      if (resumeTarget > 0.25 && !didAutoResumeRef.current) {
        const completeDeferredStart = () => {
          if (seekDoneTimer) { clearTimeout(seekDoneTimer); seekDoneTimer = null; }
          setIsAwaitingInitialSeek(false);
          playVideo();
        };
        const beginSeekAndPlay = () => {
          const seekApplied = applyInitialResumeSeek(videoElement, videoElement.duration);
          if (seekApplied && videoElement.seeking) {
            deferredSeekedListener = completeDeferredStart;
            videoElement.addEventListener("seeked", deferredSeekedListener, { once: true });
            seekDoneTimer = setTimeout(completeDeferredStart, 450);
          } else {
            completeDeferredStart();
          }
        };
        if (videoElement.readyState >= 1) {
          beginSeekAndPlay();
        } else {
          deferredPlayListener = beginSeekAndPlay;
          videoElement.addEventListener("loadedmetadata", deferredPlayListener, { once: true });
          seekDoneTimer = setTimeout(completeDeferredStart, 1800);
        }
      } else {
        setIsAwaitingInitialSeek(false);
        playVideo();
      }
    }

    // Playback Watchdog: Detect and recover browser range request / cache socket / expired signed R2 stalls
    const watchdogTimer = setTimeout(() => {
      if (
        videoElement &&
        videoElement.readyState < 2 &&
        !videoElement.paused &&
        !videoElement.ended &&
        effectiveVideoUrl &&
        adState === "finished" &&
        isActiveRef.current &&
        !isCoveredByOverlayRef.current &&
        !(typeof document !== "undefined" && document.hidden)
      ) {
        console.warn("[Watchdog] Video stream stalled during startup. Attempting recovery...");
        attemptStreamRecoveryRef.current({
          videoEl: videoElement,
          reason: "watchdog",
          forceRefresh: true,
        });
      }
    }, 6000);

    return () => {
      clearTimeout(watchdogTimer);
      if (seekDoneTimer) clearTimeout(seekDoneTimer);
      if (deferredPlayListener) videoElement.removeEventListener("loadedmetadata", deferredPlayListener);
      if (deferredSeekedListener) videoElement.removeEventListener("seeked", deferredSeekedListener);
      clearStallTimers();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      pauseMediaElement(videoElement);
    };
  }, [effectiveVideoUrl, video.message_id, adState, hasAdoptedVideo, adoptedFallbackReleased]);

  const handleTimeUpdate = () => {
    if (videoRef.current && !isDraggingRef.current) {
      const curPos = Number(videoRef.current.currentTime || 0);
      const prevPos = Number(latestPosRef.current || 0);
      if (prevPos > 1.5 && curPos < 0.75) {
        hasLoopedOrSeekedRef.current = true;
        didAutoResumeRef.current = true;
        didHandoffEnsureRef.current = true;
      }
      if (isLoading && curPos > 0) {
        setIsLoading(false);
      }
      setCurrentTime(curPos);
      latestPosRef.current = curPos;
      if (videoRef.current.duration && Number.isFinite(videoRef.current.duration) && videoRef.current.duration !== duration) {
        setDuration(videoRef.current.duration);
        latestDurRef.current = videoRef.current.duration;
      }
      const now = Date.now();
      if (now - lastWatchBeaconTsRef.current >= 5000) {
        lastWatchBeaconTsRef.current = now;
        flushWatchTelemetry(false, false);
      }
      const d = videoRef.current.duration;
      if (d > 4 && Number.isFinite(d)) {
        const pct = (videoRef.current.currentTime / d) * 100;
        for (const q of [25, 50, 75]) {
          if (pct >= q && !quartilesFiredRef.current[q]) {
            quartilesFiredRef.current[q] = true;
            trackEvent("video_quartile", {
              target_type: "video",
              target_id: String(video.message_id),
              category: video.category || "general",
              value_num: q,
              metadata: { quartile: q }
            });
          }
        }
      }
    }
  };

  const handlePointerDown = (e) => {
    e.stopPropagation();
    if (!progressBarRef.current) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (err) {}

    isDraggingRef.current = true;
    setIsDragging(true);
    hasLoopedOrSeekedRef.current = true;
    didAutoResumeRef.current = true;
    didHandoffEnsureRef.current = true;

    const rect = progressBarRef.current.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const total = duration > 0 ? duration : (videoRef.current?.duration || 0);
    const newTime = pos * total;

    if (Number.isFinite(newTime)) {
      setCurrentTime(newTime);
      if (videoRef.current) {
        videoRef.current.currentTime = newTime;
      }
    }
  };

  const handlePointerMove = (e) => {
    if (!isDraggingRef.current || !progressBarRef.current) return;
    e.stopPropagation();

    const rect = progressBarRef.current.getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const total = duration > 0 ? duration : (videoRef.current?.duration || 0);
    const newTime = pos * total;

    if (Number.isFinite(newTime)) {
      setCurrentTime(newTime);
      if (videoRef.current) {
        videoRef.current.currentTime = newTime;
      }
    }
  };

  const handlePointerUp = (e) => {
    if (!isDraggingRef.current) return;
    e.stopPropagation();

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (err) {}

    isDraggingRef.current = false;
    setIsDragging(false);

    if (progressBarRef.current) {
      const rect = progressBarRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const total = duration > 0 ? duration : (videoRef.current?.duration || 0);
      const newTime = pos * total;
      if (Number.isFinite(newTime) && videoRef.current) {
        videoRef.current.currentTime = newTime;
      }
    }
  };

  const formatTime = (timeInSeconds) => {
    if (isNaN(timeInSeconds)) return "0:00";
    const m = Math.floor(timeInSeconds / 60);
    const s = Math.floor(timeInSeconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  useEffect(() => {
    return () => {
      if (tapTimeoutRef.current) clearTimeout(tapTimeoutRef.current);
    };
  }, []);

  const handleInteraction = (e) => {
    if (e) e.stopPropagation();
    setShowControls(prev => !prev);
    setShowMenu(false); 
  };

  const spawnHeartBurstAt = (e) => {
    const rect = videoWrapperRef.current?.getBoundingClientRect?.();
    const hasCoords = rect && e && typeof e.clientX === "number" && e.clientX > 0;
    const x = hasCoords ? `${Math.round(e.clientX - rect.left)}px` : "50%";
    const y = hasCoords ? `${Math.round(e.clientY - rect.top)}px` : "50%";
    const tilt = `${Math.round(Math.random() * 26 - 13)}deg`;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setHeartBursts((prev) => [...prev.slice(-4), { id, x, y, tilt }]);
    setTimeout(() => {
      setHeartBursts((prev) => prev.filter((b) => b.id !== id));
    }, 820);
  };

  const stopSpeedBoost = useCallback(() => {
    if (speedHoldTimerRef.current) {
      clearTimeout(speedHoldTimerRef.current);
      speedHoldTimerRef.current = null;
    }
    setIsSpeedBoosted((prev) => {
      if (prev && videoRef.current) {
        try { videoRef.current.playbackRate = 1.0; } catch (_) {}
      }
      return false;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (speedHoldTimerRef.current) clearTimeout(speedHoldTimerRef.current);
      if (videoRef.current) {
        try { videoRef.current.playbackRate = 1.0; } catch (_) {}
      }
    };
  }, [video?.message_id]);

  const handleStageTouchStart = (e) => {
    if (adState !== "finished" || isExiting || showMenu || showReport || isEditingMode) return;
    if (!e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const g = stageGestureRef.current;
    g.active = true;
    g.mode = null;
    g.startX = t.clientX;
    g.startY = t.clientY;
    g.lastX = t.clientX;
    g.lastY = t.clientY;
    g.startTs = performance.now();
    g.lastTs = g.startTs;
    g.vx = 0;
    g.vy = 0;
    g.hapticFired = false;

    // Hold (>340ms) anywhere on video stage engages 2x playback speed (TikTok / YouTube style)
    if (speedHoldTimerRef.current) clearTimeout(speedHoldTimerRef.current);
    speedHoldTimerRef.current = setTimeout(() => {
      speedHoldTimerRef.current = null;
      if (!stageGestureRef.current.active || stageGestureRef.current.mode) return;
      const el = videoRef.current;
      if (el && !el.paused && !el.ended) {
        try {
          el.playbackRate = 2.0;
          setIsSpeedBoosted(true);
          suppressNextStageClickRef.current = true;
          triggerHaptic("light");
        } catch (_) {}
      }
    }, 340);
  };

  const handleStageTouchMove = (e) => {
    const g = stageGestureRef.current;
    if (!g.active || !e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    const dist = Math.hypot(dx, dy);

    if (dist > 10 && speedHoldTimerRef.current) {
      clearTimeout(speedHoldTimerRef.current);
      speedHoldTimerRef.current = null;
    }
    if (isSpeedBoosted) return;

    if (!g.mode) {
      if (dist < 14) return;
      if (dy > 14 && dy > Math.abs(dx) * 1.15) {
        g.mode = "dismiss_down";
      } else if (dx > 14 && dx > Math.abs(dy) * 1.25) {
        g.mode = "dismiss_right";
      } else if (dy < -16 && Math.abs(dy) > Math.abs(dx) * 1.25) {
        g.mode = "next_up";
      } else {
        g.active = false;
        return;
      }
      suppressNextStageClickRef.current = true;
    }

    const now = performance.now();
    const dt = Math.max(1, now - g.lastTs);
    g.vx = (t.clientX - g.lastX) / dt;
    g.vy = (t.clientY - g.lastY) / dt;
    g.lastX = t.clientX;
    g.lastY = t.clientY;
    g.lastTs = now;

    const stageEl = isDesktop ? desktopTheaterStageRef.current : stageTransformRef.current;
    const overlayEl = containerRef.current;
    const vh = window.innerHeight || 844;
    const vw = window.innerWidth || 390;

    if (g.mode === "dismiss_down") {
      const clampedY = Math.max(0, dy);
      const clampedX = dx * 0.35;
      const progress = Math.min(1, clampedY / (vh * 0.36));
      const scale = 1 - progress * 0.16;
      const radius = Math.round(progress * 20);
      if (progress >= 0.65 && !g.hapticFired) {
        g.hapticFired = true;
        triggerHaptic("light");
      }
      if (stageEl) {
        stageEl.style.transition = "none";
        stageEl.style.willChange = "transform, border-radius";
        stageEl.style.borderRadius = `${radius}px`;
        stageEl.style.overflow = "hidden";
        stageEl.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      }
      if (overlayEl) {
        overlayEl.style.transition = "none";
        overlayEl.style.backgroundColor = `rgba(9, 9, 11, ${(Math.max(0.08, 0.96 - progress * 0.85)).toFixed(2)})`;
      }
    } else if (g.mode === "dismiss_right") {
      const clampedX = Math.max(0, dx);
      const progress = Math.min(1, clampedX / (vw * 0.42));
      const scale = 1 - progress * 0.1;
      const radius = Math.round(progress * 18);
      if (progress >= 0.62 && !g.hapticFired) {
        g.hapticFired = true;
        triggerHaptic("light");
      }
      if (stageEl) {
        stageEl.style.transition = "none";
        stageEl.style.willChange = "transform, border-radius";
        stageEl.style.borderRadius = `${radius}px`;
        stageEl.style.overflow = "hidden";
        stageEl.style.transform = `translate3d(${clampedX.toFixed(1)}px, 0, 0) scale(${scale.toFixed(4)})`;
      }
      if (overlayEl) {
        overlayEl.style.transition = "none";
        overlayEl.style.backgroundColor = `rgba(9, 9, 11, ${(Math.max(0.08, 0.96 - progress * 0.85)).toFixed(2)})`;
      }
    } else if (g.mode === "next_up") {
      const pull = Math.min(110, Math.abs(dy) * 0.45);
      if (pull > 24) {
        setSwipeUpHint(nextVideo && onSwitchVideo ? "Release for next video" : "Release to open comments");
      }
      if (pull >= 52 && !g.hapticFired) {
        g.hapticFired = true;
        triggerHaptic("soft");
      }
      if (stageEl) {
        stageEl.style.transition = "none";
        stageEl.style.willChange = "transform";
        stageEl.style.transform = `translate3d(0, ${(-pull).toFixed(1)}px, 0)`;
      }
    }
  };

  const handleStageTouchEnd = () => {
    const g = stageGestureRef.current;
    const wasSpeed = isSpeedBoosted;
    stopSpeedBoost();
    setSwipeUpHint("");

    if (!g.active) return;
    const mode = g.mode;
    g.active = false;
    g.mode = null;

    if (wasSpeed) {
      setTimeout(() => { suppressNextStageClickRef.current = false; }, 120);
      return;
    }
    if (!mode) return;

    const dx = g.lastX - g.startX;
    const dy = g.lastY - g.startY;
    const totalDt = Math.max(1, performance.now() - g.startTs);
    const stageEl = isDesktop ? desktopTheaterStageRef.current : stageTransformRef.current;
    const overlayEl = containerRef.current;
    const vh = window.innerHeight || 844;
    const vw = window.innerWidth || 390;

    const resetStage = () => {
      if (stageEl) {
        stageEl.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 220ms ease-out";
        stageEl.style.transform = "translate3d(0, 0, 0) scale(1)";
        stageEl.style.borderRadius = "";
        setTimeout(() => {
          if (stageEl) {
            stageEl.style.transition = "";
            stageEl.style.transform = "";
            stageEl.style.willChange = "";
            stageEl.style.overflow = "";
          }
        }, 230);
      }
      if (overlayEl) {
        overlayEl.style.transition = "background-color 200ms ease-out";
        overlayEl.style.backgroundColor = "";
      }
    };

    if (mode === "dismiss_down") {
      const commit = dy >= Math.max(92, vh * 0.16) || (dy >= 52 && (g.vy > 0.45 || dy / totalDt > 0.48));
      if (commit) {
        if (stageEl) {
          stageEl.style.transition = "";
          stageEl.style.borderRadius = "";
          stageEl.style.overflow = "";
        }
        handleClose();
      } else {
        resetStage();
      }
    } else if (mode === "dismiss_right") {
      const commit = dx >= Math.max(84, vw * 0.24) || (dx >= 48 && (g.vx > 0.4 || dx / totalDt > 0.45));
      if (commit) {
        if (stageEl) {
          stageEl.style.transition = "";
          stageEl.style.borderRadius = "";
          stageEl.style.overflow = "";
        }
        handleClose();
      } else {
        resetStage();
      }
    } else if (mode === "next_up") {
      const upDist = Math.abs(dy);
      const commit = upDist >= 78 || (upDist >= 48 && (Math.abs(g.vy) > 0.42 || upDist / totalDt > 0.45));
      resetStage();
      if (commit) {
        if (nextVideo && onSwitchVideo) {
          triggerHaptic("light");
          onSwitchVideo(nextVideo);
        } else if (onCommentClick) {
          triggerHaptic("soft");
          onCommentClick(video);
        }
      }
    }

    setTimeout(() => { suppressNextStageClickRef.current = false; }, 160);
  };

  const handleStageTap = (e) => {
    e.stopPropagation();
    if (suppressNextStageClickRef.current) {
      suppressNextStageClickRef.current = false;
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      if (tapTimeoutRef.current) clearTimeout(tapTimeoutRef.current);
      lastTapRef.current = 0;
      triggerHaptic("medium");
      if (!isLiked) {
        handleLike(e);
      } else {
        setLikePopping(true);
        setTimeout(() => setLikePopping(false), 380);
      }
      spawnHeartBurstAt(e);
    } else {
      lastTapRef.current = now;
      tapTimeoutRef.current = setTimeout(() => {
        if (isDesktop) {
          handleTogglePlay(e);
        } else {
          handleInteraction(e);
        }
      }, 260);
    }
  };

  const handleTogglePlay = (e) => {
    if (e?.stopPropagation) e.stopPropagation();
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
        setPlaybackFlash("pause");
      } else {
        safePlay(videoRef.current);
        setPlaybackFlash("play");
      }
      setTimeout(() => setPlaybackFlash(null), 520);
    }
  };

  // 🟢 FULLY RESTORED ENGAGEMENT HANDLERS
  const handleLike = async (e) => {
    e.stopPropagation();
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("like");

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      return promptEmailVerification({ reason: "like", email: currentUser.email });
    }

    const nextLiked = !isLiked;
    setIsLiked(nextLiked);
    setLikesCount(prev => isLiked ? Math.max(0, prev - 1) : prev + 1);

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/interactions/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message_id: video.message_id })
      });
      if (res.status === 403) {
        const data = await res.json();
        if (data.requires_email_verification) {
          setIsLiked(!nextLiked);
          setLikesCount(prev => nextLiked ? Math.max(0, prev - 1) : prev + 1);
          return promptEmailVerification({ reason: "like", email: data.email || currentUser?.email });
        }
      }
    } catch (err) {}
  };

  const handleSaveToProfile = async (e) => {
    e.stopPropagation();
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("save");

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      return promptEmailVerification({ reason: "save", email: currentUser.email });
    }

    const nextSaved = !isSaved;
    setIsSaved(nextSaved);
    setSavesCount(prev => isSaved ? Math.max(0, prev - 1) : prev + 1);

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/interactions/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message_id: video.message_id })
      });
      if (res.status === 403) {
        const data = await res.json();
        if (data.requires_email_verification) {
          setIsSaved(!nextSaved);
          setSavesCount(prev => nextSaved ? Math.max(0, prev - 1) : prev + 1);
          return promptEmailVerification({ reason: "save", email: data.email || currentUser?.email });
        }
      }
    } catch (err) {}
  };

  const handleRepost = async (e) => {
    e.stopPropagation();
    if (isPremium) return;
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("repost");

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      return promptEmailVerification({ reason: "repost", email: currentUser.email });
    }

    const prevReposted = isReposted;
    const prevCount = repostsCount;
    const nextReposted = !prevReposted;
    const nextCount = prevReposted ? Math.max(0, prevCount - 1) : prevCount + 1;

    setIsReposted(nextReposted);
    setRepostsCount(nextCount);
    if (nextReposted) {
      setRepostPopping(true);
      setTimeout(() => setRepostPopping(false), 380);
    }
    window.dispatchEvent(new CustomEvent("videoRepostChanged", {
      detail: { message_id: video.message_id, reposted: nextReposted, reposts_count: nextCount, video }
    }));

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/interactions/repost`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message_id: video.message_id })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const finalState = Boolean(data.reposted);
        const finalCount = typeof data.reposts_count === "number" ? data.reposts_count : nextCount;
        setIsReposted(finalState);
        setRepostsCount(finalCount);
        window.dispatchEvent(new CustomEvent("videoRepostChanged", {
          detail: { message_id: video.message_id, reposted: finalState, reposts_count: finalCount, video }
        }));
      } else {
        setIsReposted(prevReposted);
        setRepostsCount(prevCount);
        window.dispatchEvent(new CustomEvent("videoRepostChanged", {
          detail: { message_id: video.message_id, reposted: prevReposted, reposts_count: prevCount, video }
        }));
        if (res.status === 403 && data?.requires_email_verification) {
          return promptEmailVerification({ reason: "repost", email: data.email || currentUser?.email });
        }
        if (data?.error) showToast(data.error, "error");
      }
    } catch (err) {
      setIsReposted(prevReposted);
      setRepostsCount(prevCount);
      window.dispatchEvent(new CustomEvent("videoRepostChanged", {
        detail: { message_id: video.message_id, reposted: prevReposted, reposts_count: prevCount, video }
      }));
    }
  };

  const handleShare = (e) => {
    if (e) e.stopPropagation();
    handleCloseMenu.transition("shareSheet");
    setShowMenu(false);
    if (isPremium) return;
    const shareUrl = `${window.location.origin}/v/${video.message_id}`;
    const brandName = `${APP_CONFIG.appNamePrefix} ${APP_CONFIG.appNameSuffix}`;

    openShareSheet({
      url: shareUrl,
      title: video.caption || brandName,
      text: video.caption || `Watch this video on ${brandName}`,
      thumbnailUrl: video.thumbnail_url,
      subtitle: `@${getVideoCreatorHandle(video) || getPostDisplayName(video)}`,
      messageId: video.message_id,
      onShared: (channel) => {
        setSharesCount(prev => prev + 1);
        fetch(`${APP_CONFIG.apiUrl}/api/interactions/share`, {
          method: 'POST',
          headers: getAuthAndViewerHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            message_id: video.message_id,
            target_type: 'video',
            target_id: String(video.message_id),
            channel: channel || 'native'
          })
        }).catch(() => {});
      }
    });
  };

  const handleCommentClick = (e) => {
    e.stopPropagation();
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("comment");
    trackEvent("comment_open", { target_type: "video", target_id: String(video.message_id), category: video.category || "general" });
    
    if (onCommentClick) {
        onCommentClick(video);
    }
  };

  const handleDownload = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }
    }
    handleCloseMenu();
    if (isPremium || isDownloading) return;

    // 🛑 STRICT RULE: Only logged in and email verified users can download videos
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("download");
      return;
    }

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      promptEmailVerification({
        reason: "download",
        email: currentUser.email,
        onVerified: () => handleDownload(e)
      });
      return;
    }
    
    setIsDownloading(true);
    try {
      const identifier = video.id || video.message_id;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/videos/${encodeURIComponent(identifier)}/download`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json();

      if (res.status === 401) {
        promptLogin("download");
        return;
      }

      if (res.status === 403 && data.requires_email_verification) {
        promptEmailVerification({
          reason: "download",
          email: data.email || currentUser?.email,
          onVerified: () => handleDownload(e)
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || "Failed to download video");
      }

      if (!data.download_url) {
        throw new Error("No download URL returned");
      }

      const filename = data.filename || `${APP_CONFIG.appNamePrefix.toLowerCase()}-${video.message_id || video.id}.mp4`;

      // 🛡️ Stream video with real-time TikTok-style progress tracking
      await downloadVideoWithProgress(data.download_url, filename, (progress) => {
        setDownloadState(progress);
      }, identifier);

      showToast("Download started", "success");
    } catch (err) {
      console.error("Download error:", err);
      setDownloadState({ status: "error", error: err.message, percent: 0 });
      showToast(err.message || "Download failed. Please try again.", "error");
    } finally {
      setIsDownloading(false);
    }
  };

  // ADMIN / UPLOADER HANDLERS
  const handleEditCaption = (e) => {
    e?.stopPropagation();
    handleCloseMenu();
    setEditForm({
      caption: activeCaption || video.caption || "",
      category: video.category || "hotties"
    });
    setIsEditingMode(true);
  };

  const handleSaveEdit = async (e) => {
    e?.preventDefault();
    try {
      const token = localStorage.getItem("token");
      const identifier = video.id || video.message_id; 
      
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/video/${encodeURIComponent(identifier)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          caption: editForm.caption,
          category: editForm.category
        })
      });

      if (res.ok) {
        const newCaption = editForm.caption ? editForm.caption.trim() : "";
        setActiveCaption(newCaption);
        video.caption = newCaption;
        if (editForm.category) video.category = editForm.category;
        handleCloseEditMode();
        showToast("Caption updated successfully!", "success");

        // Dispatch global event for live update across all tabs and feeds
        window.dispatchEvent(new CustomEvent('videoUpdated', {
          detail: {
            id: video.id,
            message_id: video.message_id,
            caption: newCaption,
            category: editForm.category
          }
        }));
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.error || "Failed to save changes. Make sure you have the right permissions.", "error");
      }
    } catch (err) {
      console.error(err);
      showToast("Error updating video.", "error");
    }
  };

  const handleDeleteVideo = async (e) => {
    e?.stopPropagation();
    handleCloseMenu();

    const confirmed = await showConfirm({
      title: "Delete video?",
      message: "Are you sure you want to delete this video? This action cannot be undone.",
      confirmText: "Delete",
      destructive: true
    });
    if (confirmed) {
      try {
        const token = localStorage.getItem("token");
        const identifier = video.id || video.message_id;
        
        let res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/videos/${encodeURIComponent(identifier)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok) {
          res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/video/${encodeURIComponent(identifier)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` }
          });
        }
        
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          onClose(); 
          window.dispatchEvent(new CustomEvent('videoDeleted', { detail: identifier }));
          showToast(data.message || "Video deleted successfully", "success");
        } else {
          showToast(data.error || "Failed to delete video. Make sure you have the right permissions.", "error");
        }
      } catch (err) {
        console.error(err);
        showToast("Error deleting video.", "error");
      }
    }
  };

  useScrollLock(Boolean(video) && isDesktop && Boolean(isActive));

  // Prevent background feed scrolling on mobile without mutating html height/overflow
  // (which would force a collapsed mobile browser address bar back open).
  useEffect(() => {
    if (!video || isDesktop) return;
    const el = containerRef.current;
    if (!el) return;
    const preventBgScroll = (e) => {
      if (e.target instanceof Element && e.target.closest('[data-allow-scroll="true"]')) {
        return;
      }
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    el.addEventListener("touchmove", preventBgScroll, { passive: false });
    return () => {
      el.removeEventListener("touchmove", preventBgScroll);
    };
  }, [video, isDesktop]);

  useEffect(() => {
    // 🟢 Pause any background feed videos to release HTTP range-request socket locks
    try {
      document.querySelectorAll('video').forEach(el => {
        if (el !== videoRef.current && el !== adVideoRef.current) {
          el.pause();
        }
      });
    } catch (_) {}
  }, []);

  if (!video) return null;
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const fallbackCategories = ['hotties', 'knacks', 'baddies', 'trends', 'shots', 'premium'];
  const formattedViews = Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(video.views || 0));
  const creatorAvatarUrl = video.avatar_url || (video.uploader_id ? `${APP_CONFIG.apiUrl}/avatar.jpg?user_id=${video.uploader_id}&v=2` : (creatorHandle ? `${APP_CONFIG.apiUrl}/avatar.jpg?username=${encodeURIComponent(creatorHandle)}&v=2` : ""));
  const postDateLabel = formatTwitterDate(video.created_at);

  const desktopFrameMetrics = (() => {
    if (!isDesktop) return null;
    const vpW = Math.max(1025, Number(viewportSize.width || 1440));
    const vpH = Math.max(360, Number(viewportSize.height || 900));
    const sideWidth = Math.round(Math.min(400, Math.max(340, vpW * 0.265)));
    const maxFrameW = Math.max(720, vpW - 56);
    const vPad = vpH < 640 ? 20 : 44;
    const maxFrameH = Math.max(320, vpH - vPad);
    const maxVideoW = Math.max(320, maxFrameW - sideWidth);

    const nw = Number(mediaDims.width || 0);
    const nh = Number(mediaDims.height || 0);
    const rawAspect = nw > 0 && nh > 0 ? nw / nh : 0.625;
    const effectiveAspect = isRotated ? 1 / rawAspect : rawAspect;

    let videoWidth = Math.round(maxFrameH * effectiveAspect);
    let stageHeight = maxFrameH;
    if (videoWidth > maxVideoW) {
      videoWidth = maxVideoW;
      stageHeight = Math.round(videoWidth / effectiveAspect);
    }

    const minStageH = Math.min(maxFrameH, vpH < 640 ? 360 : 500);
    stageHeight = Math.max(minStageH, Math.min(maxFrameH, stageHeight));
    videoWidth = Math.max(340, Math.min(maxVideoW, videoWidth));

    return {
      videoWidth,
      sideWidth,
      stageWidth: videoWidth + sideWidth,
      stageHeight
    };
  })();

  const showDesktopVideoControls = Boolean(
    !isPlaying ||
    isDragging ||
    isDesktopControlsHovered ||
    isDesktopControlsAwake ||
    (downloadState && downloadState.status !== "idle")
  );

  const renderMoreMenuButton = (customStyle = {}, isInline = false) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (showMenu) handleCloseMenu();
        else setShowMenu(true);
      }}
      style={{
        ...menuButtonStyle,
        ...customStyle
      }}
      aria-label="More Options"
      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = isInline ? "rgba(255, 255, 255, 0.1)" : "rgba(255, 255, 255, 0.15)"}
      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = isInline ? "rgba(255, 255, 255, 0.05)" : "transparent"}
    >
      <MoreVertical size={isInline ? 20 : 25} strokeWidth={1.7} color="var(--atelier-ivory, #f2efe9)" />
    </button>
  );

  const renderCreatorHeader = ({ inlineRightSlot = null } = {}) => (
    <div style={creatorHeaderRowStyle}>
      <div style={creatorLeftGroupStyle}>
        <StoryAvatar
          username={creatorHandle}
          avatarUrl={creatorAvatarUrl}
          displayName={getPostDisplayName(video)}
          size={40}
          borderWidth={2}
          onClick={handleCreatorClick}
        />
        <div style={creatorNamesColStyle}>
          <div
            style={getCreatorDisplayNameStyle(creatorHandle, getPostDisplayName(video), {
              ...displayNameStyle,
              textShadow: isDesktop ? "none" : displayNameStyle.textShadow,
              cursor: onCreatorClick ? "pointer" : "default"
            })}
            onClick={handleCreatorClick}
            title={getPostDisplayName(video)}
          >
            {getPostDisplayName(video)}
          </div>
          <div
            style={{ ...handleRowStyle, cursor: onCreatorClick ? "pointer" : "default" }}
            onClick={handleCreatorClick}
            title={`@${creatorHandle}`}
          >
            <span style={{
              ...handleSubtextStyle,
              textShadow: isDesktop ? "none" : handleSubtextStyle.textShadow
            }}>
              @{creatorHandle}
            </span>
            {isCreatorVerified && <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
        {!isOwner && (
          <button
            onClick={handleFollowClick}
            disabled={isFollowLoading}
            style={isFollowing ? followingBtnStyle : followBtnStyle}
            title={isFollowing ? `Unfollow @${creatorHandle}` : `Follow @${creatorHandle}`}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = "0.9";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = "1";
            }}
          >
            <span>{isFollowLoading ? "..." : isFollowing ? "Following" : "Follow"}</span>
          </button>
        )}
        {inlineRightSlot}
      </div>
    </div>
  );

  const renderCaptionBlock = ({ desktopExpanded = false } = {}) => (
    <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", position: "relative" }}>
      <div
        data-allow-scroll={desktopExpanded || isCaptionExpanded ? "true" : undefined}
        style={{
          ...captionStyle,
          flex: 1,
          ...(desktopExpanded
            ? {
                display: "block",
                fontSize: "14.5px",
                lineHeight: "1.55",
                color: "#e4e4e7",
                textShadow: "none",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                cursor: "text",
                userSelect: "text",
                WebkitUserSelect: "text"
              }
            : {
                display: isCaptionExpanded ? "block" : "-webkit-box",
                WebkitLineClamp: isCaptionExpanded ? "unset" : 2,
                WebkitBoxOrient: "vertical",
                overflow: isCaptionExpanded ? "auto" : "hidden",
                maxHeight: isCaptionExpanded ? "40vh" : "none",
                touchAction: isCaptionExpanded ? "pan-y" : "none",
                textOverflow: "ellipsis",
                whiteSpace: isCaptionExpanded ? "pre-wrap" : "normal",
                wordBreak: "break-word",
                cursor: "pointer"
              })
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!desktopExpanded) setIsCaptionExpanded((prev) => !prev);
        }}
        title={desktopExpanded ? undefined : (isCaptionExpanded ? "Tap to show less" : "Tap to show full caption")}
      >
        {renderClickableCaption(activeCaption || APP_CONFIG.defaultCaption, (handle) => handleCreatorClick(null, handle))}
      </div>

      {canModify && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleEditCaption(e);
          }}
          style={{
            background: "rgba(255, 255, 255, 0.08)",
            border: "none",
            borderRadius: "6px",
            padding: "4px 8px",
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            cursor: "pointer",
            color: "#a1a1aa",
            fontSize: "11px",
            fontWeight: "600",
            flexShrink: 0,
            marginTop: "2px",
            transition: "background 0.15s ease, color 0.15s ease",
            WebkitTapHighlightColor: "transparent"
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.18)";
            e.currentTarget.style.color = "#f4f4f5";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
            e.currentTarget.style.color = "#a1a1aa";
          }}
          title="Edit Caption"
          aria-label="Edit Caption"
        >
          <Edit2 size={12} />
          <span>Edit</span>
        </button>
      )}
    </div>
  );

  const renderDesktopMetaRow = () => (
    <div style={desktopMetaRowStyle}>
      {!isPremium && (
        <span style={desktopMetaStatStyle}>
          <Eye size={14} strokeWidth={1.9} />
          <span className="nhm-tabular">{formattedViews}</span>
          <span>views</span>
        </span>
      )}
      {postDateLabel && (
        <>
          {!isPremium && <span style={desktopMetaDotStyle}>·</span>}
          <span>{postDateLabel}</span>
        </>
      )}
      {video.category && (
        <>
          {(!isPremium || postDateLabel) && <span style={desktopMetaDotStyle}>·</span>}
          <span style={desktopCategoryPillStyle}>
            {String(video.category).charAt(0).toUpperCase() + String(video.category).slice(1)}
          </span>
        </>
      )}
    </div>
  );

  const renderEngagementBar = ({ includeViews = true, compact = false } = {}) => (
    <div
      data-fullscreen-engagement-bar="true"
      style={compact ? desktopEngagementBarStyle : engagementBarStyle}
    >
      {includeViews && (
        <div style={{ ...engagementBtnStyle, justifyContent: "flex-start", padding: "2px 8px 2px 0", minWidth: "auto", cursor: "default" }}>
          <Eye size={19} strokeWidth={2.15} />
          <span className="nhm-tabular">{formattedViews}</span>
        </div>
      )}
      <button
        className="nhm-tactile nhm-heart-btn"
        style={{
          ...engagementBtnStyle,
          ...(compact ? { filter: "none", padding: "4px 6px" } : {}),
          color: isLiked ? "#f43f5e" : "#d4d4d8"
        }}
        onClick={(e) => {
          if (!isLiked) {
            setLikePopping(true);
            setTimeout(() => setLikePopping(false), 380);
          }
          handleLike(e);
        }}
        aria-label="Like video"
        onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.06)"}
        onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
      >
        <Heart
          size={19}
          strokeWidth={2.15}
          fill={isLiked ? "#f43f5e" : "none"}
          className={likePopping ? "nhm-icon-pop" : undefined}
        />
        {likesCount > 0 && <span className="nhm-tabular">{likesCount}</span>}
      </button>
      <button
        className="nhm-tactile"
        style={{
          ...engagementBtnStyle,
          ...(compact ? { filter: "none", padding: "4px 6px" } : {})
        }}
        onClick={handleCommentClick}
        aria-label="Comments"
        onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.06)"}
        onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
      >
        <MessageCircle size={19} strokeWidth={2.15} />
        {commentsCount > 0 && <span className="nhm-tabular">{commentsCount}</span>}
      </button>
      {!isPremium && (
        <button
          className="nhm-tactile"
          style={{
            ...engagementBtnStyle,
            ...(compact ? { filter: "none", padding: "4px 6px" } : {}),
            color: isReposted ? "#10b981" : "#d4d4d8"
          }}
          onClick={handleRepost}
          aria-label="Repost"
          onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.06)"}
          onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
        >
          <Repeat2
            size={19}
            strokeWidth={isReposted ? 2.4 : 2.15}
            className={repostPopping ? "nhm-icon-pop" : undefined}
          />
          {repostsCount > 0 && (
            <span className="nhm-tabular">{repostsCount}</span>
          )}
        </button>
      )}
      <button
        className="nhm-tactile"
        style={{
          ...engagementBtnStyle,
          ...(compact ? { filter: "none", padding: "4px 6px" } : {}),
          ...(isPremium && !compact ? { justifyContent: "flex-end", padding: "2px 0 2px 10px" } : {}),
          color: isSaved ? "#ffffff" : "#d4d4d8"
        }}
        onClick={(e) => {
          if (!isSaved) {
            setSavePopping(true);
            setTimeout(() => setSavePopping(false), 380);
          }
          handleSaveToProfile(e);
        }}
        aria-label="Save video"
        onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.06)"}
        onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
      >
        <Bookmark
          size={19}
          strokeWidth={2.15}
          fill={isSaved ? "#ffffff" : "none"}
          className={savePopping ? "nhm-icon-pop" : undefined}
        />
        {savesCount > 0 && <span className="nhm-tabular">{savesCount}</span>}
      </button>
      {!isPremium && (
        <button
          className="nhm-tactile"
          style={{
            ...engagementBtnStyle,
            ...(compact
              ? { filter: "none", padding: "4px 6px" }
              : { justifyContent: "flex-end", padding: "2px 0 2px 10px" }),
            color: copied ? "#ffffff" : "#d4d4d8"
          }}
          onClick={handleShare}
          aria-label="Share video"
          onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.06)"}
          onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
        >
          {copied ? (
            <Check size={19} strokeWidth={2.15} color="#ffffff" />
          ) : (
            <AtelierShareGlyph size={19} color="currentColor" />
          )}
          {sharesCount > 0 && <span className="nhm-tabular">{sharesCount}</span>}
        </button>
      )}
    </div>
  );

  const renderDownloadBanner = () => (
    downloadState && downloadState.status !== "idle" ? (
      <div
        style={{
          ...tiktokDownloadBannerStyle,
          ...(isDesktop ? { margin: 0 } : {})
        }}
        onClick={(e) => e.stopPropagation()}
        role="status"
        aria-live="polite"
      >
        <div style={tiktokDownloadRowStyle}>
          <div style={tiktokDownloadLeftStyle}>
            {downloadState.status === "preparing" && (
              <Loader2 size={13} className="spin-animation" color="#38bdf8" />
            )}
            {downloadState.status === "downloading" && (
              <Download size={13} className="pulse-animation" color="#f43f5e" />
            )}
            {downloadState.status === "completed" && (
              <Check size={14} color="#34d399" />
            )}
            {downloadState.status === "error" && (
              <X size={13} color="#fb7185" />
            )}
            <span style={tiktokDownloadTitleStyle}>
              {downloadState.status === "preparing" && "Preparing video..."}
              {downloadState.status === "downloading" && "Downloading video..."}
              {downloadState.status === "completed" && "Download complete! Saved to device"}
              {downloadState.status === "error" && (downloadState.error || "Download failed")}
            </span>
          </div>

          <div style={tiktokDownloadRightStyle}>
            {downloadState.status === "downloading" && downloadState.totalMB && (
              <span style={tiktokDownloadSizeStyle}>
                {downloadState.loadedMB} / {downloadState.totalMB}
              </span>
            )}
            {downloadState.status === "downloading" && (
              <span style={tiktokDownloadBadgeStyle}>
                {downloadState.percent}%
              </span>
            )}
            {downloadState.status === "completed" && (
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#34d399" }}>
                100%
              </span>
            )}
          </div>
        </div>

        <div style={tiktokDownloadTrackStyle}>
          <div
            style={{
              ...tiktokDownloadFillStyle,
              width: downloadState.status === "completed"
                ? "100%"
                : downloadState.status === "preparing"
                  ? "15%"
                  : `${downloadState.percent}%`,
              backgroundColor: downloadState.status === "completed"
                ? "#10b981"
                : downloadState.status === "error"
                  ? "#ef4444"
                  : "#f43f5e"
            }}
          />
        </div>
      </div>
    ) : null
  );

  const renderProgressBar = () => (
    <div
      ref={progressBarRef}
      style={isDesktop ? desktopProgressContainerStyle : progressContainerStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={(e) => e.stopPropagation()}
      role="slider"
      tabIndex={0}
      aria-label="Video progress slider"
      aria-valuemin={0}
      aria-valuemax={duration || 100}
      aria-valuenow={currentTime || 0}
    >
      <div style={isDesktop ? desktopVisualTrackStyle : visualTrackStyle}>
        <div style={{ ...progressFillStyle, width: `${progressPercent}%` }} />
      </div>
      <div
        style={{
          ...scrubberThumbStyle,
          ...(isDesktop
            ? {
                bottom: "auto",
                top: "50%",
                transform: `translate(-50%, -50%) scale(${isDragging ? 1.3 : 1})`
              }
            : {
                transform: `translate(-50%, 50%) scale(${isDragging ? 1.35 : 1})`
              }),
          left: `${progressPercent}%`
        }}
      />
    </div>
  );

  const renderMediaControlsRow = () => (
    <div style={isDesktop ? desktopPlayerControlsRowStyle : playerControlsRowStyle}>
      <div style={controlsLeftStyle}>
        <button
          onClick={handleTogglePlay}
          style={isDesktop ? desktopMediaControlBtnStyle : playPauseBtnStyle}
          aria-label={isPlaying ? "Pause video" : "Play video"}
          title={isPlaying ? "Pause" : "Play"}
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = isDesktop ? "rgba(255, 255, 255, 0.1)" : "transparent"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          {isPlaying ? (
            <Pause size={isDesktop ? 21 : 24} fill="#f3f4f6" color="#f3f4f6" strokeWidth={0} />
          ) : (
            <Play size={isDesktop ? 21 : 24} fill="#f3f4f6" color="#f3f4f6" strokeWidth={0} style={{ marginLeft: "2px" }} />
          )}
        </button>

        <div style={timeDisplayStyle}>
          <span>{formatTime(currentTime)}</span>
          <span style={{ opacity: 0.4, margin: "0 2.5px" }}>/</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      <div style={controlsRightStyle}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            const nextMuted = !isMutedRef.current;
            manualMuteOverrideRef.current = true;
            isMutedRef.current = nextMuted;
            setIsMuted(nextMuted);
            if (videoRef.current) {
              videoRef.current.muted = nextMuted;
            }
            trackEvent("video_audio_toggle", {
              event_category: "playback",
              target_type: "video",
              target_id: String(video?.message_id || ""),
              value_num: nextMuted ? 0 : 1,
              metadata: { surface: "fullscreen" }
            });
          }}
          style={isDesktop ? desktopMediaControlBtnStyle : mediaControlBtnStyle}
          title={isMuted ? "Unmute" : "Mute"}
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.12)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          {isMuted ? <VolumeX size={isDesktop ? 20 : 23} strokeWidth={1.65} color="var(--atelier-ivory, #f2efe9)" /> : <Volume2 size={isDesktop ? 20 : 23} strokeWidth={1.65} color="var(--atelier-ivory, #f2efe9)" />}
        </button>

        {!isPremium && (
          <button
            type="button"
            className="no-pop no-ad"
            data-no-pop="true"
            data-no-ad="true"
            onClick={(e) => handleDownload(e)}
            style={isDesktop ? desktopMediaControlBtnStyle : mediaControlBtnStyle}
            title="Download video"
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.12)"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            {isDownloading ? <Loader2 size={isDesktop ? 20 : 23} strokeWidth={1.65} className="spin-animation" color="#f3f4f6" /> : <Download size={isDesktop ? 20 : 23} strokeWidth={1.65} color="#f4f4f5" />}
          </button>
        )}

        <button
          onClick={(e) => { e.stopPropagation(); setIsRotated(!isRotated); }}
          style={isDesktop ? desktopMediaControlBtnStyle : mediaControlBtnStyle}
          title="Rotate video"
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.12)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          <RotateCw size={isDesktop ? 20 : 23} strokeWidth={1.65} color="var(--atelier-ivory, #f2efe9)" />
        </button>

        <button
          onClick={(e) => {
            e.stopPropagation();
            hasManualZoomRef.current = true;
            setIsZoomed((prev) => !prev);
          }}
          style={isDesktop ? desktopMediaControlBtnStyle : mediaControlBtnStyle}
          title={isZoomed ? "Fit to screen" : "Zoom to fill"}
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.12)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          {isZoomed ? <Minimize size={isDesktop ? 20 : 23} strokeWidth={1.65} color="var(--atelier-ivory, #f2efe9)" /> : <Maximize size={isDesktop ? 20 : 23} strokeWidth={1.65} color="var(--atelier-ivory, #f2efe9)" />}
        </button>
      </div>
    </div>
  );

  const isLiveAdoptedExit = Boolean(
    isExiting &&
    hasAdoptedVideo &&
    !adoptedFallbackReleased &&
    adState === "finished"
  );
  const chromeVisible = Boolean(hasRevealedHandoff && !isExiting);

  return (
    <div 
      ref={containerRef} 
      style={isDesktop ? {
        ...desktopOverlayStyle,
        pointerEvents: isExiting ? "none" : "auto",
        backgroundColor: (!hasRevealedHandoff || isExiting) ? "rgba(9, 9, 11, 0)" : desktopOverlayStyle.backgroundColor,
        transition: "background-color 165ms ease-out",
        padding: viewportSize.height < 640 ? "10px 20px" : desktopOverlayStyle.padding
      } : {
        ...overlayStyle,
        pointerEvents: isExiting ? "none" : "auto",
        backgroundColor: (!hasRevealedHandoff || isExiting) ? "rgba(9, 9, 11, 0)" : overlayStyle.backgroundColor,
        transition: "background-color 165ms ease-out"
      }} 
      onClick={handleClose}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      {isDesktop && video?.thumbnail_url && (
        <div
          aria-hidden="true"
          style={{
            ...desktopAmbientWrapStyle,
            opacity: chromeVisible ? 1 : 0,
            transition: isExiting ? "opacity 120ms ease-out" : "opacity 200ms ease-out"
          }}
        >
          <img
            src={video.thumbnail_url}
            alt=""
            referrerPolicy="origin"
            style={desktopAmbientImgStyle}
          />
          <div style={desktopAmbientVignetteStyle} />
        </div>
      )}

      {!isDesktop && (
        <>
          <div style={{ ...topGradientStyle, opacity: showControls && chromeVisible ? 1 : 0, transition: isExiting ? "opacity 110ms ease-out" : topGradientStyle.transition, pointerEvents: "none" }} />

          <button 
            onClick={(e) => { e.stopPropagation(); handleClose(); }} 
            style={{ 
              ...mobileBackButtonStyle, 
              opacity: ((showControls && chromeVisible) || (adState === "playing" && !isExiting)) ? 1 : 0, 
              transition: isExiting ? "opacity 110ms ease-out" : mobileBackButtonStyle.transition,
              pointerEvents: ((showControls || adState === "playing") && !isExiting) ? "auto" : "none", 
              zIndex: 10010 
            }}
            title="Back"
            aria-label="Back"
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            <ArrowLeft size={26} strokeWidth={1.75} color="var(--atelier-ivory, #f2efe9)" />
          </button>

          {adState === "finished" && renderMoreMenuButton({
            right: "16px",
            opacity: showControls && chromeVisible ? 1 : 0,
            transition: isExiting ? "opacity 110ms ease-out" : undefined,
            pointerEvents: (showControls && !isExiting) ? "auto" : "none",
            zIndex: 10006
          })}
        </>
      )}

      {/* 🌟 FULLSCREEN PLAYER ACTION SHEET (Slides up cleanly above player via document.body portal) */}
      {showMenu && (() => {
        const isSideMenu = Boolean(isDesktop && menuAnchorRect?.isPlayerSidePane);
        const menuSheetNode = (
          <div 
            style={{
              ...playerMenuSheet,
              width: "100%",
              maxWidth: isSideMenu ? "100%" : (isDesktop ? "620px" : "560px"),
              position: "relative",
              zIndex: 1,
              borderRadius: isSideMenu ? "20px 20px 0 0" : "24px 24px 0 0",
              border: isDesktop && !isSideMenu ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
              borderBottom: "none",
              backgroundColor: isSideMenu ? "rgba(20, 21, 26, 0.96)" : playerMenuSheet.backgroundColor,
              animation: "playerSheetSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards"
            }} 
            onClick={(e) => e.stopPropagation()}
          >
            {!isDesktop && (
              <div style={dragHandleWrapper}>
                <div style={dragHandlePill} />
              </div>
            )}

            <div style={playerMenuList}>
              {canModify && (
                <>
                  <button 
                    style={playerMenuItem} 
                    onClick={handleEditCaption}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                  >
                    <Edit2 size={20} strokeWidth={1.65} color="#c7c3ba" /> 
                    <span>Edit Caption</span>
                  </button>
                  <button 
                    style={{ ...playerMenuItem, color: '#fb7185' }} 
                    onClick={handleDeleteVideo}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(244, 33, 46, 0.08)"}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                  >
                    <Trash2 size={20} strokeWidth={1.65} color="#fb7185" /> 
                    <span>Delete Video</span>
                  </button>
                </>
              )}
              
              {!isPremium && (
                <>
                  <button 
                    style={playerMenuItem} 
                    onClick={handleShare}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                  >
                    {copied ? <Check size={20} strokeWidth={1.75} color="#34d399" /> : <AtelierShareGlyph size={20} color="#d4d4d8" />} 
                    <span>{copied ? "Copied Link!" : "Share / Copy Link"}</span>
                  </button>
                  <button 
                    type="button"
                    className="no-pop no-ad"
                    data-no-pop="true"
                    data-no-ad="true"
                    style={playerMenuItem} 
                    onClick={(e) => handleDownload(e)}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)"}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                  >
                    {isDownloading ? <Loader2 size={20} strokeWidth={1.65} className="spin-animation" color="#f3f4f6" /> : <Download size={20} strokeWidth={1.65} color="#d1d5db" />} 
                    <span>{isDownloading ? "Preparing download..." : "Download Video"}</span>
                  </button>
                </>
              )}

              {/* Report Video Option */}
              <button 
                style={{ ...playerMenuItem, color: '#fb7185' }} 
                onClick={(e) => {
                  e.stopPropagation();
                  if (!localStorage.getItem("token")) {
                    handleCloseMenu();
                    promptLogin("report");
                    return;
                  }
                  handleCloseMenu.transition("reportModal");
                  setShowMenu(false);
                  setShowReport(true);
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(244, 33, 46, 0.08)"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
              >
                <Flag size={20} strokeWidth={1.65} color="#fb7185" />
                <span>Report Video</span>
              </button>
            </div>

            <div style={{ paddingTop: "4px" }}>
              <button 
                type="button" 
                style={playerCancelBtn} 
                onClick={(e) => { e.stopPropagation(); handleCloseMenu(); }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
                  e.currentTarget.style.color = "#f4f4f5";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.04)";
                  e.currentTarget.style.color = "#a1a1aa";
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        );

        const menuNode = (
          <div 
            data-bottom-sheet-overlay="true"
            style={{
              ...playerMenuOverlay,
              backgroundColor: isSideMenu ? "transparent" : playerMenuOverlay.backgroundColor,
              justifyContent: "center",
              alignItems: "flex-end"
            }} 
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) handleCloseMenu();
            }}
          >
            {isSideMenu ? (
              <div
                style={{
                  position: "fixed",
                  top: `${menuAnchorRect.top ?? 0}px`,
                  left: `${menuAnchorRect.left}px`,
                  width: `${menuAnchorRect.width}px`,
                  height: `${menuAnchorRect.height ?? "100%"}px`,
                  borderRadius: "0 20px 20px 0",
                  overflow: "hidden",
                  backgroundColor: "rgba(9, 10, 14, 0.34)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-end",
                  pointerEvents: "auto"
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.target === e.currentTarget) handleCloseMenu();
                }}
              >
                {menuSheetNode}
              </div>
            ) : menuSheetNode}
          </div>
        );
        return typeof document !== "undefined" ? createPortal(menuNode, document.body) : menuNode;
      })()}

      {/* 🚩 REPORT MODAL */}
      {showReport && (
        <ReportModal 
          isOpen={showReport}
          video={video}
          onClose={() => setShowReport(false)}
        />
      )}

      <div
        ref={isDesktop ? desktopTheaterStageRef : undefined}
        style={isDesktop && desktopFrameMetrics ? {
          ...desktopTheaterStageStyle,
          width: `${desktopFrameMetrics.stageWidth}px`,
          height: `${desktopFrameMetrics.stageHeight}px`,
          opacity: hasRevealedHandoff ? 1 : 0.92,
          transition: "opacity 180ms ease-out",
          ...(isLiveAdoptedExit ? {
            backgroundColor: "transparent",
            boxShadow: "none",
            overflow: "visible"
          } : {}),
          ...(isExiting && !isLiveAdoptedExit ? { animation: "nhmPlayerExit 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards" } : {})
        } : {
          ...stageStyle,
          background: "transparent",
          flexDirection: "column",
          ...(isExiting && !isLiveAdoptedExit ? { animation: "nhmPlayerExit 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards" } : {})
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={isDesktop ? desktopVideoPaneRef : undefined}
          style={isDesktop && desktopFrameMetrics ? {
            ...desktopVideoPaneStyle,
            width: `${desktopFrameMetrics.videoWidth}px`,
            ...(isLiveAdoptedExit ? {
              backgroundColor: "transparent",
              overflow: "visible"
            } : {})
          } : { display: "flex", flex: 1, width: "100%", height: "100%", position: "relative" }}
          onMouseEnter={isDesktop ? wakeDesktopVideoControls : undefined}
          onMouseMove={isDesktop ? wakeDesktopVideoControls : undefined}
          onMouseLeave={isDesktop ? () => setIsDesktopControlsAwake(false) : undefined}
        >
          {isDesktop && (
            <>
              <div
                aria-hidden="true"
                style={{
                  ...desktopVideoTopVignetteStyle,
                  opacity: isExiting ? 0 : (showDesktopVideoControls ? 1 : 0.35),
                  transition: isExiting ? "opacity 110ms ease-out" : desktopVideoTopVignetteStyle.transition
                }}
              />
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); handleClose(); }}
                style={{
                  ...desktopStageCloseButtonStyle,
                  opacity: isExiting ? 0 : (showDesktopVideoControls ? 0.96 : 0.45),
                  transition: isExiting ? "opacity 110ms ease-out" : desktopStageCloseButtonStyle.transition,
                  pointerEvents: isExiting ? "none" : "auto",
                  zIndex: 10010
                }}
                aria-label="Close"
                title="Close (Esc)"
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(39, 39, 42, 0.9)"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "rgba(18, 19, 24, 0.65)"}
              >
                <X size={21} strokeWidth={1.85} color="var(--atelier-ivory, #f2efe9)" />
              </button>
            </>
          )}
          <div
            ref={videoWrapperRef}
            onClick={adState === "finished" ? handleStageTap : undefined}
            onTouchStart={handleStageTouchStart}
            onTouchMove={handleStageTouchMove}
            onTouchEnd={handleStageTouchEnd}
            onTouchCancel={handleStageTouchEnd}
            style={videoWrapperStyle}
          >
          {/* 2× Hold Speed Pill (TikTok / YouTube style) */}
          {isSpeedBoosted && (
            <div
              style={{
                position: "absolute",
                top: isDesktop ? "20px" : "max(62px, calc(env(safe-area-inset-top) + 46px))",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 10015,
                backgroundColor: "rgba(24, 24, 27, 0.86)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                borderRadius: "9999px",
                padding: "6px 14px",
                color: "#f4f4f5",
                fontSize: "12.5px",
                fontWeight: "700",
                letterSpacing: "0.02em",
                pointerEvents: "none",
                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)"
              }}
            >
              2× Speed &raquo;
            </div>
          )}

          {/* Swipe-Up Next Video / Comments Hint Pill */}
          {swipeUpHint && (
            <div
              style={{
                position: "absolute",
                bottom: isDesktop ? "90px" : "120px",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 10015,
                backgroundColor: "rgba(24, 24, 27, 0.88)",
                backdropFilter: "blur(10px)",
                WebkitBackdropFilter: "blur(10px)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                borderRadius: "9999px",
                padding: "6px 14px",
                color: "#f4f4f5",
                fontSize: "12px",
                fontWeight: "600",
                pointerEvents: "none"
              }}
            >
              {swipeUpHint}
            </div>
          )}
          {/* Coordinate-Exact Double-Tap Vanishing Heart Bursts */}
          {heartBursts.map((burst) => (
            <div
              key={burst.id}
              style={{
                position: "absolute",
                left: burst.x,
                top: burst.y,
                zIndex: 10010,
                pointerEvents: "none",
                "--tilt": burst.tilt,
                animation: "nhmHeartBurstAtTap 560ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
              }}
            >
              <Heart
                size={64}
                fill="#f43f5e"
                color="#f43f5e"
                style={{ filter: "drop-shadow(0 6px 16px rgba(244, 63, 94, 0.35))" }}
              />
            </div>
          ))}

          {/* Transient Play/Pause Vanishing Center Feedback */}
          {playbackFlash && (
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                backgroundColor: "rgba(10, 11, 13, 0.65)",
                backdropFilter: "blur(8px)",
                border: "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 10010,
                pointerEvents: "none",
                animation: "nhmControlFlash 360ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
              }}
            >
              {playbackFlash === "pause" ? (
                <Pause size={24} fill="#f3f4f6" color="#f3f4f6" strokeWidth={0} />
              ) : (
                <Play size={24} fill="#f3f4f6" color="#f3f4f6" strokeWidth={0} style={{ marginLeft: "2px" }} />
              )}
            </div>
          )}

          {(((isLoading || !isAspectReady) && !isDragging && adState === "finished" && !hasPlaybackError) || adState === "loading") && (
            <div style={loaderContainerStyle}>
              <Loader2 size={48} color="var(--primary-color)" className="spin-animation" />
            </div>
          )}

          {hasPlaybackError && adState === "finished" && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%, -50%)",
                zIndex: 28,
                backgroundColor: "rgba(14, 15, 19, 0.9)",
                backdropFilter: "blur(10px)",
                borderRadius: "18px",
                padding: "16px 20px",
                textAlign: "center",
                maxWidth: "260px",
                color: "#f3f4f6"
              }}
            >
              <div style={{ fontSize: "14px", fontWeight: "700", marginBottom: "6px" }}>Video could not load</div>
              <div style={{ fontSize: "12px", color: "#9ca3af", marginBottom: "12px", lineHeight: "1.4" }}>
                Your connection or browser blocked playback for this clip.
              </div>
              <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
                <button
                  type="button"
                  onClick={async () => {
                    setHasPlaybackError(false);
                    setIsLoading(true);
                    stallRecoveryAttemptRef.current = 0;
                    clearElementFallbackState(videoRef.current);
                    clearElementFallbackState(fallbackVideoRef.current);
                    invalidateMediaFallbackUrl({
                      currentUrl: effectiveVideoUrl,
                      chatId: video?.chat_id,
                      messageId: video?.message_id,
                    });
                    const handled = await attemptStreamRecoveryRef.current({
                      videoEl: videoRef.current,
                      reason: "manual_retry",
                      forceRefresh: true,
                    });
                    if (!handled) {
                      try {
                        videoRef.current?.load();
                        safePlay(videoRef.current, () => setIsLoading(false));
                      } catch {
                        setIsLoading(false);
                      }
                    }
                  }}
                  style={{
                    backgroundColor: "#f3f4f6",
                    color: "#0a0b0d",
                    border: "none",
                    borderRadius: "9999px",
                    padding: "7px 14px",
                    fontSize: "12px",
                    fontWeight: "700",
                    cursor: "pointer"
                  }}
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => openFeedbackSheet({
                    category: "playback",
                    summary: `Playback failed on video ${video?.message_id || ""}`,
                    context: { message_id: video?.message_id, category: video?.category }
                  })}
                  style={{
                    backgroundColor: "#16181e",
                    color: "#e5e7eb",
                    border: "none",
                    borderRadius: "9999px",
                    padding: "7px 14px",
                    fontSize: "12px",
                    fontWeight: "600",
                    cursor: "pointer"
                  }}
                >
                  Report
                </button>
              </div>
            </div>
          )}

          {/* 🟢 VAST Pre-roll Ad Layer */}
          {adState === "playing" && adData && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 10005,
                backgroundColor: "#000",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden"
              }}
              onClick={handleAdClick}
            >
              <video
                ref={adVideoRef}
                src={adData.mediaUrl}
                crossOrigin="anonymous"
                autoPlay
                playsInline
                muted={isAdMuted}
                onPlay={handleAdPlay}
                onTimeUpdate={handleAdTimeUpdate}
                onEnded={handleAdEnded}
                onError={handleAdError}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  cursor: "pointer"
                }}
              />

              {/* Top-Left: "AD · SPONSORED" Badge */}
              <div
                style={{
                  position: "absolute",
                  top: !isDesktop ? "max(24px, env(safe-area-inset-top))" : "22px",
                  left: "76px",
                  display: "flex",
                  alignItems: "center",
                  gap: "7px",
                  backgroundColor: "rgba(0,0,0,0.7)",
                  backdropFilter: "blur(10px)",
                  border: "1px solid rgba(255,255,255,0.18)",
                  borderRadius: "20px",
                  padding: "6px 14px",
                  color: "#d4d4d8",
                  fontSize: "12px",
                  fontWeight: "700",
                  letterSpacing: "0.5px",
                  pointerEvents: "none",
                  zIndex: 10007
                }}
              >
                <span
                  style={{
                    width: "8px",
                    height: "8px",
                    borderRadius: "50%",
                    backgroundColor: "#f59e0b",
                    boxShadow: "0 0 8px #f59e0b"
                  }}
                />
                AD · SPONSORED
              </div>

              {/* Top-Right: Countdown / Skip Ad Button */}
              <div
                style={{
                  position: "absolute",
                  top: !isDesktop ? "max(24px, env(safe-area-inset-top))" : "22px",
                  right: "20px",
                  zIndex: 10008
                }}
              >
                {adCanSkip ? (
                  <button
                    onClick={handleAdSkip}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      backgroundColor: "#d4d4d8",
                      color: "#000000",
                      border: "none",
                      borderRadius: "24px",
                      padding: "8px 18px",
                      fontSize: "13px",
                      fontWeight: "800",
                      cursor: "pointer",
                      boxShadow: "0 4px 16px rgba(0,0,0,0.5)",
                      transition: "transform 0.15s ease"
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.05)")}
                    onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
                  >
                    <span>Skip Ad</span>
                    <SkipForward size={16} fill="#000" />
                  </button>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      backgroundColor: "rgba(0,0,0,0.7)",
                      backdropFilter: "blur(10px)",
                      border: "1px solid rgba(255,255,255,0.18)",
                      borderRadius: "20px",
                      padding: "7px 16px",
                      color: "#e2e8f0",
                      fontSize: "13px",
                      fontWeight: "600"
                    }}
                  >
                    Skip in {adCountdown}s
                  </div>
                )}
              </div>

              {/* Bottom Row inside Ad: CTA Visit Sponsor & Mute Toggle */}
              <div
                style={{
                  position: "absolute",
                  bottom: "20px",
                  left: "20px",
                  right: "20px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  zIndex: 10008,
                  pointerEvents: "auto"
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {adData.clickThroughUrl ? (
                  <button
                    onClick={handleAdClick}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      backgroundColor: "var(--primary-color, #e11d48)",
                      color: "#d4d4d8",
                      border: "none",
                      borderRadius: "24px",
                      padding: "10px 20px",
                      fontSize: "13px",
                      fontWeight: "700",
                      cursor: "pointer",
                      boxShadow: "0 4px 16px rgba(0,0,0,0.4)"
                    }}
                  >
                    <span>Visit Sponsor</span>
                    <ExternalLink size={15} />
                  </button>
                ) : (
                  <div />
                )}

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !isAdMuted;
                    setIsAdMuted(next);
                    if (adVideoRef.current) {
                      adVideoRef.current.muted = next;
                    }
                  }}
                  style={{
                    width: "42px",
                    height: "42px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(0,0,0,0.7)",
                    backdropFilter: "blur(8px)",
                    border: "1px solid rgba(255,255,255,0.2)",
                    color: "#d4d4d8",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer"
                  }}
                  title={isAdMuted ? "Unmute Ad" : "Mute Ad"}
                >
                  {isAdMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                </button>
              </div>

              {/* Ad Progress Bar */}
              <div
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: "3px",
                  backgroundColor: "rgba(255,255,255,0.2)"
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${adDuration > 0 ? (adCurrentTime / adDuration) * 100 : 0}%`,
                    backgroundColor: "#f59e0b",
                    transition: "width 0.2s linear"
                  }}
                />
              </div>
            </div>
          )}

          {/* Main Video: Adopted live feed <video> (zero frame-switch/seek) or fallback <video> */}
          <div
            ref={stageTransformRef}
            style={{
              width: "100%",
              height: "100%",
              display: adState === "playing" ? "none" : "flex",
              alignItems: "center",
              justifyContent: "center",
              position: "relative",
              transformOrigin: "center center"
            }}
          >
            <div
              ref={adoptedSlotRef}
              style={{
                width: "100%",
                height: "100%",
                display: (hasAdoptedVideo && !adoptedFallbackReleased) ? "block" : "none"
              }}
            />
            {(!hasAdoptedVideo || adoptedFallbackReleased) && (
              <video
                ref={(node) => {
                  fallbackVideoRef.current = node;
                  if (!hasAdoptedVideo || adoptedFallbackReleased) {
                    videoRef.current = node;
                  }
                }}
                referrerPolicy="no-referrer-when-downgrade"
                poster={initialResumeTarget > 0.25 ? undefined : (video.thumbnail_url || undefined)}
                preload="auto"
                muted={isMuted}
                playsInline loop
                controlsList="nodownload noplaybackrate noremoteplayback"
                disablePictureInPicture
                disableRemotePlayback
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDragStart={(e) => e.preventDefault()}
                onTimeUpdate={(e) => videoDomHandlersRef.current.onTimeUpdate?.(e)}
                onLoadedMetadata={(e) => videoDomHandlersRef.current.onLoadedMetadata?.(e)}
                onSeeked={(e) => videoDomHandlersRef.current.onSeeked?.(e)}
                onWaiting={(e) => videoDomHandlersRef.current.onWaiting?.(e)}
                onLoadedData={(e) => videoDomHandlersRef.current.onLoadedData?.(e)}
                onCanPlay={(e) => videoDomHandlersRef.current.onCanPlay?.(e)}
                onCanPlayThrough={(e) => videoDomHandlersRef.current.onCanPlayThrough?.(e)}
                onPlaying={(e) => videoDomHandlersRef.current.onPlaying?.(e)}
                onPlay={(e) => videoDomHandlersRef.current.onPlay?.(e)}
                onPause={(e) => videoDomHandlersRef.current.onPause?.(e)}
                onEnded={(e) => videoDomHandlersRef.current.onEnded?.(e)}
                onError={(e) => videoDomHandlersRef.current.onError?.(e)}
                style={{
                    width: "100%", height: "100%",
                    objectFit: isZoomed ? "cover" : "contain",
                    objectPosition: "center",
                    transition: "transform 0.3s ease",
                    transform: isRotated ? "rotate(90deg)" : "none",
                    display: "block",
                    opacity: (isAspectReady && !isAwaitingInitialSeek) ? 1 : 0,
                    userSelect: "none",
                    WebkitUserSelect: "none",
                    WebkitTouchCallout: "none"
                }}
              />
            )}
          </div>

          {adState === "finished" &&
            !isLoading &&
            isPlaying &&
            nextVideo?.video_url &&
            !getPlaybackPrefs().dataSaver &&
            (typeof navigator === "undefined" ||
              !["2g", "slow-2g"].includes(navigator.connection?.effectiveType)) && (
              <video
                src={nextVideo.video_url}
                referrerPolicy="no-referrer-when-downgrade"
                preload="metadata"
                muted
                playsInline
                style={{ display: "none" }}
              />
          )}

          {!isDesktop && adState === "finished" && (
            <>
              <div style={{ ...bottomGradientStyle, opacity: showControls && chromeVisible ? 1 : 0, transition: isExiting ? "opacity 110ms ease-out" : bottomGradientStyle.transition }} />

              <div 
                style={{
                  ...bottomUIWrapper,
                  opacity: showControls && chromeVisible ? 1 : 0,
                  transform: showControls && chromeVisible ? "translateY(0)" : "translateY(8px)",
                  transition: isExiting ? "opacity 110ms ease-out, transform 110ms ease-out" : bottomUIWrapper.transition,
                  pointerEvents: (showControls && !isExiting) ? "auto" : "none"
                }}
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div style={postInfoStyle}>
                  {renderCreatorHeader()}
                  {renderCaptionBlock({ desktopExpanded: false })}
                </div>

                {renderEngagementBar({ includeViews: !isPremium, compact: false })}
                {renderProgressBar()}

                <div style={bottomControlsAreaStyle}>
                  {renderDownloadBanner()}
                  {renderMediaControlsRow()}
                </div>
              </div>
            </>
          )}

          {isDesktop && (
            <div aria-hidden="true" style={{ ...desktopVideoRightSeamFeatherStyle, opacity: isExiting ? 0 : 1, transition: "opacity 100ms ease-out" }} />
          )}

          {isDesktop && adState === "finished" && (
            <div
              style={{
                ...desktopVideoControlsScrimStyle,
                opacity: (showDesktopVideoControls && !isExiting) ? 1 : 0,
                transform: (showDesktopVideoControls && !isExiting) ? "translateY(0)" : "translateY(6px)",
                transition: isExiting ? "opacity 110ms ease-out, transform 110ms ease-out" : desktopVideoControlsScrimStyle.transition,
                pointerEvents: (showDesktopVideoControls && !isExiting) ? "auto" : "none"
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseEnter={() => setIsDesktopControlsHovered(true)}
              onMouseLeave={() => setIsDesktopControlsHovered(false)}
            >
              {renderDownloadBanner()}
              {renderProgressBar()}
              {renderMediaControlsRow()}
            </div>
          )}
        </div>
        </div>

        {/* Desktop Blended Side-by-Side Contents & Engagement Pane */}
        {isDesktop && desktopFrameMetrics && (
          <aside
            ref={sidePaneRef}
            data-desktop-middle-pane="true"
            data-desktop-player-side-pane="true"
            style={{
              ...desktopSidePaneStyle,
              width: `${desktopFrameMetrics.sideWidth}px`,
              opacity: isExiting ? 0 : 1,
              transition: isExiting ? "opacity 110ms ease-out" : undefined,
              pointerEvents: isExiting ? "none" : "auto"
            }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Top Creator Header */}
            <div style={desktopSideHeaderStyle}>
              {renderCreatorHeader({
                inlineRightSlot: adState === "finished"
                  ? renderMoreMenuButton(desktopInlineMoreBtnStyle, true)
                  : null
              })}
            </div>

            {/* Middle Scrollable Contents Area (Caption + Stats/Metadata) */}
            <div
              ref={desktopContentScrollRef}
              className="custom-scrollbar"
              style={desktopSideContentScrollStyle}
            >
              {renderCaptionBlock({ desktopExpanded: true })}
              {renderDesktopMetaRow()}
            </div>

            {/* Bottom Engagement Icons (Cleanly paired with Captions) */}
            <div style={desktopSideEngagementDockStyle}>
              {renderEngagementBar({ includeViews: false, compact: true })}
            </div>
          </aside>
        )}
      </div>

      {/* Edit Video Modal */}
      {isEditingMode && (() => {
        const editNode = (
          <div style={{ ...editFullscreenStyle, zIndex: 1000345 }} onClick={(e) => e.stopPropagation()}>
            <div style={editTopNavStyle}>
              <button 
                type="button" 
                onClick={handleCloseEditMode}
                style={editNavBackBtnStyle}
                title="Back"
                aria-label="Back"
              >
                <ArrowLeft size={28} strokeWidth={2.7} color="#f4f4f5" />
              </button>
              <span style={editTopNavTitleStyle}>Edit Post Caption</span>
              <button 
                type="button" 
                onClick={handleSaveEdit}
                style={{ ...editTopNavDoneBtnStyle, color: "var(--primary-color, #e11d48)" }}
              >
                Done
              </button>
            </div>

            <div style={editScrollAreaStyle}>
              <form onSubmit={handleSaveEdit} style={editFormInnerStyle}>
                <div style={inputGroupStyle}>
                  <label style={formLabelStyle}>Caption</label>
                  <textarea 
                    rows={5}
                    value={editForm.caption} 
                    onChange={e => setEditForm({...editForm, caption: e.target.value})} 
                    style={{
                      ...formInputStyle,
                      minHeight: "120px",
                      resize: "vertical",
                      lineHeight: "1.5",
                      fontFamily: "inherit"
                    }}
                    placeholder="Enter video caption, hashtags, and mentions..." 
                  />
                </div>
                <div style={inputGroupStyle}>
                  <label style={formLabelStyle}>Category</label>
                  <NativeSelectSheet
                    title="Select category"
                    value={editForm.category}
                    onChange={(val) => setEditForm({ ...editForm, category: val })}
                    options={[
                      ...(APP_CONFIG.categories || fallbackCategories).map((cat) => ({
                        value: cat,
                        label: cat.charAt(0).toUpperCase() + cat.slice(1)
                      })),
                      { value: "premium", label: "Premium" }
                    ]}
                    triggerStyle={formInputStyle}
                  />
                </div>
                <button type="submit" style={saveBtnStyle}>Save Changes</button>
              </form>
            </div>
          </div>
        );
        return typeof document !== "undefined" ? createPortal(editNode, document.body) : editNode;
      })()}

      <style>{`
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        .spin-animation { animation: spin 1s linear infinite; }
        @keyframes pulseAnim { 0%, 100% { transform: translateY(0); opacity: 1; } 50% { transform: translateY(2px); opacity: 0.65; } }
        .pulse-animation { animation: pulseAnim 0.8s ease-in-out infinite; }


        /* Heart burst animation for double-tap */
        @keyframes heartBurst {
          0% {
            transform: scale(0.2);
            opacity: 0;
          }
          40% {
            transform: scale(1.25);
            opacity: 1;
          }
          70% {
            transform: scale(1.05);
            opacity: 0.9;
          }
          100% {
            transform: scale(1.4);
            opacity: 0;
          }
        }
        .heart-burst-anim {
          animation: heartBurst 0.75s cubic-bezier(0.16, 1, 0.3, 1) forwards;
          filter: drop-shadow(0 4px 16px rgba(249, 24, 128, 0.6));
        }

        @keyframes playerSheetSlideUp {
          from { transform: translate3d(0, 100%, 0); opacity: 0.92; }
          to { transform: translate3d(0, 0, 0); opacity: 1; }
        }
        @keyframes promptFadeScale {
          from { opacity: 0; transform: scale(0.96); }
          to { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>
  );
}

// 🖌 UI STYLES
const overlayStyle = { position: "fixed", inset: 0, height: "100%", backgroundColor: "#09090b", zIndex: 999999, display: "flex", flexDirection: "column", overflow: "hidden", touchAction: "none", overscrollBehavior: "none" };
const desktopOverlayStyle = {
  position: "fixed",
  inset: 0,
  height: "100%",
  backgroundColor: "#09090b",
  zIndex: 999999,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "22px 28px",
  boxSizing: "border-box",
  overflow: "hidden",
  overscrollBehavior: "none"
};
const desktopAmbientWrapStyle = {
  position: "absolute",
  inset: "-10%",
  overflow: "hidden",
  pointerEvents: "none",
  zIndex: 0
};
const desktopAmbientImgStyle = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  filter: "blur(84px) saturate(1.25) brightness(0.45)",
  opacity: 0.45,
  transform: "scale(1.18)"
};
const desktopAmbientVignetteStyle = {
  position: "absolute",
  inset: 0,
  background: "radial-gradient(circle at 46% 50%, rgba(9, 9, 11, 0.25) 0%, rgba(9, 9, 11, 0.88) 76%, rgba(9, 9, 11, 1) 100%)",
  pointerEvents: "none"
};
const desktopTheaterStageStyle = {
  display: "flex",
  flexDirection: "row",
  alignItems: "stretch",
  borderRadius: "20px",
  overflow: "hidden",
  position: "relative",
  zIndex: 2,
  backgroundColor: "#0c0d11",
  boxShadow: "0 18px 56px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.06)"
};
const stageStyle = { display: "flex", width: "100%", height: "100%", background: "#09090b", position: "relative" };
const videoWrapperStyle = { flex: 1, width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", position: "relative", cursor: "pointer", WebkitTapHighlightColor: "transparent" };
const loaderContainerStyle = { position: "absolute", zIndex: 10, display: "flex", alignItems: "center", justifyContent: "center" };

const centerHeartBurstStyle = {
  position: "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  zIndex: 10010,
  pointerEvents: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const topGradientStyle = { position: "absolute", top: 0, left: 0, right: 0, height: "130px", background: "linear-gradient(to bottom, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.25) 60%, rgba(0,0,0,0) 100%)", zIndex: 10005, transition: "opacity 0.3s ease" };
const bottomGradientStyle = { position: "absolute", bottom: 0, left: 0, right: 0, height: "320px", background: "linear-gradient(to top, rgba(9,9,11,0.95) 0%, rgba(9,9,11,0.6) 55%, rgba(9,9,11,0) 100%)", zIndex: 10001, transition: "opacity 0.3s ease", pointerEvents: "none" };

const mobileBackButtonStyle = { position: "absolute", top: "max(16px, env(safe-area-inset-top))", left: "14px", background: "transparent", color: "#f4f4f5", border: "none", borderRadius: "50%", minWidth: "48px", minHeight: "48px", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.7))", cursor: "pointer", transition: "all 0.2s ease", outline: "none", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" };
const desktopStageCloseButtonStyle = {
  position: "absolute",
  top: "16px",
  left: "16px",
  backgroundColor: "rgba(18, 19, 24, 0.65)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  color: "#f4f4f5",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  borderRadius: "50%",
  width: "40px",
  height: "40px",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
  transition: "background-color 0.18s ease, opacity 0.24s ease"
};
const desktopVideoPaneStyle = {
  flexShrink: 0,
  height: "100%",
  backgroundColor: "#08090c",
  position: "relative",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "hidden"
};
const desktopVideoTopVignetteStyle = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  height: "64px",
  background: "linear-gradient(to bottom, rgba(8, 9, 12, 0.36) 0%, rgba(8, 9, 12, 0) 100%)",
  pointerEvents: "none",
  zIndex: 10002,
  transition: "opacity 0.24s ease"
};
const desktopVideoRightSeamFeatherStyle = {
  position: "absolute",
  top: 0,
  bottom: 0,
  right: 0,
  width: "14px",
  background: "linear-gradient(to left, rgba(16, 17, 22, 0.26) 0%, rgba(16, 17, 22, 0) 100%)",
  pointerEvents: "none",
  zIndex: 10001
};
const desktopVideoControlsScrimStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 10004,
  padding: "28px 16px 12px 16px",
  background: "linear-gradient(to top, rgba(8, 9, 12, 0.78) 0%, rgba(10, 11, 15, 0.34) 52%, rgba(10, 11, 15, 0) 100%)",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  transition: "opacity 0.24s ease, transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)",
  boxSizing: "border-box"
};
const desktopSidePaneStyle = {
  flexShrink: 0,
  height: "100%",
  background: "linear-gradient(to right, rgba(16, 17, 22, 0.88) 0%, rgba(17, 18, 24, 0.84) 55%, rgba(16, 17, 22, 0.9) 100%)",
  backdropFilter: "blur(24px)",
  WebkitBackdropFilter: "blur(24px)",
  display: "flex",
  flexDirection: "column",
  position: "relative",
  overflow: "hidden",
  boxSizing: "border-box"
};
const desktopSideHeaderStyle = {
  flexShrink: 0,
  padding: "16px 18px 14px 18px",
  borderBottom: "1px solid rgba(255, 255, 255, 0.05)"
};
const desktopInlineMoreBtnStyle = {
  position: "static",
  top: "auto",
  right: "auto",
  width: "36px",
  height: "36px",
  minWidth: "36px",
  minHeight: "36px",
  backgroundColor: "rgba(255, 255, 255, 0.05)",
  filter: "none"
};
const desktopSideContentScrollStyle = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "16px 18px",
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  overscrollBehavior: "contain"
};
const desktopMetaRowStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "8px",
  fontSize: "12.5px",
  color: "#a1a1aa",
  paddingTop: "4px"
};
const desktopMetaStatStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  color: "#a1a1aa"
};
const desktopMetaDotStyle = {
  color: "#52525b"
};
const desktopCategoryPillStyle = {
  padding: "2px 9px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  color: "#d4d4d8",
  fontSize: "11.5px",
  fontWeight: "600",
  letterSpacing: "0.01em"
};
const desktopSideEngagementDockStyle = {
  flexShrink: 0,
  backgroundColor: "rgba(10, 11, 15, 0.55)",
  borderTop: "1px solid rgba(255, 255, 255, 0.05)",
  padding: "12px 18px 15px 18px",
  display: "flex",
  flexDirection: "column",
  boxSizing: "border-box"
};
const desktopEngagementBarStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  width: "100%",
  padding: "0 2px",
  boxSizing: "border-box"
};
const desktopProgressContainerStyle = {
  position: "relative",
  width: "100%",
  height: "16px",
  zIndex: 2,
  cursor: "pointer",
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  margin: 0,
  padding: 0
};
const desktopVisualTrackStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  top: "50%",
  transform: "translateY(-50%)",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.24)",
  pointerEvents: "none",
  overflow: "hidden"
};
const desktopPlayerControlsRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  padding: "0",
  boxSizing: "border-box"
};
const desktopMediaControlBtnStyle = {
  background: "transparent",
  border: "none",
  color: "#f4f4f5",
  minWidth: "36px",
  minHeight: "36px",
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "background-color 0.16s ease",
  padding: 0
};

const menuButtonStyle = { position: "absolute", top: "max(20px, env(safe-area-inset-top))", background: "transparent", color: "#d4d4d8", border: "none", borderRadius: "50%", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.7))", transition: "all 0.2s ease", cursor: "pointer", touchAction: "manipulation" };
const dropdownMenuStyle = { position: "absolute", top: "max(75px, calc(env(safe-area-inset-top) + 75px))", background: "rgba(25, 25, 25, 0.95)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px", padding: "6px", display: "flex", flexDirection: "column", gap: "2px", minWidth: "170px", backdropFilter: "blur(15px)", boxShadow: "0 10px 40px rgba(0,0,0,0.8)" };
const dropdownItemStyle = { background: "transparent", border: "none", color: "#d4d4d8", padding: "12px 14px", display: "flex", alignItems: "center", gap: "12px", fontSize: "14px", fontWeight: "500", cursor: "pointer", borderRadius: "8px", width: "100%", textAlign: "left", transition: "background 0.2s" };
const dropdownDividerStyle = { height: "1px", background: "rgba(255,255,255,0.08)", margin: "4px 0" };

const bottomUIWrapper = { 
  position: "absolute", 
  bottom: 0, 
  left: 0, 
  right: 0, 
  padding: 0, 
  zIndex: 10002, 
  display: "flex", 
  flexDirection: "column", 
  transition: "opacity 0.25s ease, transform 0.28s cubic-bezier(0.16, 1, 0.3, 1)" 
};

const bottomControlsAreaStyle = {
  backgroundColor: "#09090b", // Exact App background (Zinc 950) like X/Twitter
  width: "100%",
  display: "flex",
  flexDirection: "column",
  paddingTop: "2px",
  paddingBottom: "max(8px, env(safe-area-inset-bottom))",
  boxSizing: "border-box"
};

const progressContainerStyle = {
  position: "relative",
  width: "100%",
  height: "14px",
  zIndex: 2,
  cursor: "pointer",
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  margin: 0,
  padding: 0
};

const visualTrackStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  height: "3px",
  backgroundColor: "rgba(255, 255, 255, 0.28)",
  pointerEvents: "none",
  overflow: "hidden"
};

const progressFillStyle = {
  height: "100%",
  background: "linear-gradient(90deg, #9ca3af 0%, #f3f4f6 100%)",
  pointerEvents: "none"
};

const scrubberThumbStyle = {
  position: "absolute",
  bottom: "1.5px",
  width: "12px",
  height: "12px",
  borderRadius: "50%",
  backgroundColor: "#f3f4f6",
  boxShadow: "0 1px 6px rgba(0, 0, 0, 0.9)",
  pointerEvents: "none",
  transition: "transform 0.15s ease",
  cursor: "grab"
};

const playerControlsRowStyle = { 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "space-between", 
  width: "100%", 
  padding: "3px 14px 4px 14px", 
  boxSizing: "border-box" 
};

const controlsLeftStyle = { 
  display: "flex", 
  alignItems: "center", 
  gap: "10px" 
};

const controlsRightStyle = { 
  display: "flex", 
  alignItems: "center", 
  gap: "6px" 
};

const playPauseBtnStyle = { 
  background: "transparent", 
  border: "none", 
  cursor: "pointer", 
  padding: 0, 
  minWidth: "44px", 
  minHeight: "44px", 
  width: "44px", 
  height: "44px", 
  borderRadius: "50%", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  transition: "transform 0.15s ease", 
  color: "#f4f4f5",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const mediaControlBtnStyle = { 
  background: "transparent", 
  border: "none", 
  color: "#f4f4f5", 
  minWidth: "44px", 
  minHeight: "44px", 
  width: "44px", 
  height: "44px", 
  borderRadius: "50%", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  cursor: "pointer", 
  transition: "all 0.18s ease",
  padding: 0,
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const timeDisplayStyle = { 
  display: "flex", 
  alignItems: "center", 
  fontSize: "11px", 
  fontWeight: "500", 
  letterSpacing: "0.2px", 
  fontVariantNumeric: "tabular-nums", 
  color: "#a1a1aa", // Dimmer white (Zinc 400)
  whiteSpace: "nowrap", 
  flexShrink: 0 
};

const postInfoStyle = { 
  display: "flex", 
  flexDirection: "column", 
  gap: "6px", 
  marginBottom: "1px", 
  padding: "0 14px", 
  width: "100%", 
  boxSizing: "border-box" 
};

const creatorHeaderRowStyle = { 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "space-between", 
  width: "100%", 
  gap: "10px" 
};

const creatorLeftGroupStyle = { 
  display: "flex", 
  alignItems: "center", 
  gap: "10px", 
  minWidth: 0, 
  flex: 1 
};

const creatorNamesColStyle = { 
  display: "flex", 
  flexDirection: "column", 
  justifyContent: "center", 
  gap: "1px", 
  minWidth: 0, 
  flex: 1 
};

const displayNameStyle = { 
  fontSize: "14.5px", 
  fontWeight: "700", 
  color: "#f4f4f5", 
  textShadow: "0px 1px 3px rgba(0,0,0,0.8)", 
  overflow: "hidden", 
  textOverflow: "ellipsis", 
  whiteSpace: "nowrap", 
  lineHeight: "1.25" 
};

const handleRowStyle = { 
  display: "inline-flex", 
  alignItems: "center", 
  gap: "4.5px", 
  overflow: "hidden", 
  minWidth: 0,
  maxWidth: "100%"
};

const handleSubtextStyle = { 
  fontSize: "12.5px", 
  fontWeight: "500", 
  color: "rgba(244, 244, 245, 0.65)",
  textShadow: "0px 1px 3px rgba(0,0,0,0.8)", 
  overflow: "hidden", 
  textOverflow: "ellipsis", 
  whiteSpace: "nowrap", 
  lineHeight: "1.2" 
};

const followBtnStyle = {
  background: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "6px 16px",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  transition: "opacity 0.18s ease, background-color 0.2s ease",
  WebkitTapHighlightColor: "transparent"
};

const followingBtnStyle = {
  background: "rgba(255, 255, 255, 0.14)",
  color: "#f4f4f5",
  border: "none",
  borderRadius: "9999px",
  padding: "6px 15px",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  transition: "opacity 0.18s ease, background-color 0.2s ease",
  WebkitTapHighlightColor: "transparent"
};

const captionStyle = { 
  fontSize: "14px", 
  color: "#e7e9ea", 
  lineHeight: "1.4", 
  wordWrap: "break-word", 
  textShadow: "0px 1px 3px rgba(0,0,0,0.8)",
  transition: "max-height 0.2s ease"
};

const engagementBarStyle = { 
  display: "flex", 
  justifyContent: "space-between", 
  alignItems: "center", 
  padding: "2px 14px 0 14px",
  marginBottom: "-4px",
  width: "100%", 
  boxSizing: "border-box" 
};

const engagementBtnStyle = { 
  background: "transparent", 
  border: "none", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center",
  minWidth: "34px",
  minHeight: "32px",
  gap: "4px", 
  color: "#d4d4d8", 
  fontSize: "13px", 
  fontWeight: "600", 
  lineHeight: "1",
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer", 
  filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.65))", 
  transition: "transform 0.15s ease, color 0.18s ease", 
  padding: "2px 6px", 
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const editFullscreenStyle = {
  position: "fixed",
  inset: 0,
  background: "#09090b",
  display: "flex",
  flexDirection: "column",
  zIndex: 2000150,
  animation: "fadeIn 0.2s ease-out"
};

const editTopNavStyle = {
  height: "50px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "0 16px",
  borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
  backgroundColor: "#09090b",
  flexShrink: 0
};

const editNavBackBtnStyle = {
  background: "none",
  border: "none",
  color: "#f4f4f5",
  cursor: "pointer",
  minWidth: "48px",
  minHeight: "48px",
  width: "48px",
  height: "48px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  margin: "0 0 0 -10px",
  outline: "none",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const editTopNavTitleStyle = {
  fontSize: "16px",
  fontWeight: "700",
  color: "#d4d4d8",
  letterSpacing: "0.2px"
};

const editTopNavDoneBtnStyle = {
  background: "none",
  border: "none",
  color: "var(--primary-color, #0095f6)",
  fontSize: "15px",
  fontWeight: "700",
  cursor: "pointer",
  padding: "6px"
};

const editScrollAreaStyle = {
  flex: 1,
  overflowY: "auto",
  padding: "24px 16px"
};

const editFormInnerStyle = {
  width: "100%",
  maxWidth: "500px",
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: "16px"
};
const inputGroupStyle = { display: "flex", flexDirection: "column", gap: "6px", marginBottom: "15px" };
const formLabelStyle = { fontSize: "13px", color: "#8e8e93", fontWeight: "600" };
const formInputStyle = { background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.1)", padding: "12px", borderRadius: "8px", color: "#d4d4d8", fontSize: "14px", outline: "none" };
const saveBtnStyle = { width: "100%", background: "var(--primary-color)", color: "#d4d4d8", border: "none", padding: "12px", borderRadius: "8px", fontWeight: "700", fontSize: "15px", cursor: "pointer", marginTop: "10px" };

const playerMenuOverlay = {
  position: "fixed",
  inset: 0,
  zIndex: 2000140,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  flexDirection: "row",
  justifyContent: "center",
  alignItems: "flex-end",
  overscrollBehavior: "contain"
};

const playerMenuSheet = {
  width: "100%",
  maxWidth: "400px",
  backgroundColor: "#18181b",
  border: "none",
  borderRadius: "24px 24px 0 0",
  padding: "12px 16px max(20px, env(safe-area-inset-bottom, 20px))",
  boxSizing: "border-box",
  boxShadow: "0 -6px 24px rgba(0, 0, 0, 0.28)",
  display: "flex",
  flexDirection: "column",
  animation: "playerSheetSlideUp 0.26s cubic-bezier(0.16, 1, 0.3, 1)"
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
  height: "4px",
  borderRadius: "2px",
  backgroundColor: "rgba(255, 255, 255, 0.16)"
};

const playerMenuList = {
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  marginBottom: "8px"
};

const playerMenuItem = {
  background: "none",
  border: "none",
  cursor: "pointer",
  width: "100%",
  minHeight: "48px",
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "12px 14px",
  borderRadius: "12px",
  color: "#f4f4f5",
  fontSize: "14px",
  fontWeight: "600",
  textAlign: "left",
  transition: "all 0.15s ease"
};

const playerCancelBtn = {
  width: "100%",
  padding: "11px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.04)",
  border: "1px solid rgba(255, 255, 255, 0.06)",
  color: "#a1a1aa",
  fontSize: "13.5px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const tiktokDownloadBannerStyle = {
  display: "flex",
  flexDirection: "column",
  backgroundColor: "rgba(24, 24, 27, 0.94)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  borderRadius: "8px",
  padding: "6px 12px 7px 12px",
  margin: "4px 12px 6px 12px",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.6)",
  zIndex: 10004,
  pointerEvents: "auto"
};

const tiktokDownloadRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginBottom: "5px"
};

const tiktokDownloadLeftStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px"
};

const tiktokDownloadTitleStyle = {
  fontSize: "12px",
  fontWeight: 600,
  color: "#f4f4f5",
  letterSpacing: "-0.01em"
};

const tiktokDownloadRightStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px"
};

const tiktokDownloadSizeStyle = {
  fontSize: "11px",
  color: "#a1a1aa",
  fontVariantNumeric: "tabular-nums"
};

const tiktokDownloadBadgeStyle = {
  fontSize: "11px",
  fontWeight: 700,
  color: "#f43f5e",
  backgroundColor: "rgba(244, 63, 94, 0.18)",
  padding: "1px 6px",
  borderRadius: "4px",
  fontVariantNumeric: "tabular-nums"
};

const tiktokDownloadTrackStyle = {
  height: "3px",
  width: "100%",
  backgroundColor: "rgba(255, 255, 255, 0.12)",
  borderRadius: "2px",
  overflow: "hidden"
};

const tiktokDownloadFillStyle = {
  height: "100%",
  borderRadius: "2px",
  transition: "width 0.15s ease-out"
};
