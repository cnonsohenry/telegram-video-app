import React, { useEffect, useRef, useState } from "react";
import { 
  X, ArrowLeft, Play, Pause, Loader2, Maximize, Minimize, 
  Share2, Download, Check, Heart, MessageCircle, Bookmark, Repeat2,
  Volume2, VolumeX, MoreVertical, Edit2, Trash2, RotateCw,
  UserPlus, SkipForward, ExternalLink, Eye, Flag, Link2
} from "lucide-react";

// 🟢 IMPORT YOUR CENTRAL CONFIG & AD UTILITIES
import { APP_CONFIG } from "../config";
import { getVideoCreatorHandle, isUserFollowingCreator } from "../utils/subscription";
import { shouldPlayVastAd, recordVastAdPlayed, getVastConfig } from "../utils/adManager";
import { fetchVastAd, sendVastBeacons } from "../utils/vastParser";
import { renderClickableCaption } from "./ClickableCaption";
import { promptLogin, showToast, promptEmailVerification, showConfirm, openShareSheet } from "../utils/toast";
import { getPostDisplayName } from "../utils/date";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import ReportModal from "./ReportModal";
import NativeSelectSheet from "./NativeSelectSheet";
import useModalHistory from "../hooks/useModalHistory";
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
  formatVideoDuration
} from "../utils/viewer";

export default function FullscreenPlayer({ video, nextVideo = null, currentUser, onClose, isDesktop, onCommentClick, onCreatorClick }) {
  const videoRef = useRef(null);
  const containerRef = useRef(null); 
  const hlsRef = useRef(null);
  
  // VAST Pre-roll States
  const [adState, setAdState] = useState(() => shouldPlayVastAd(currentUser) ? "loading" : "finished");
  const [adData, setAdData] = useState(null);
  const [adCountdown, setAdCountdown] = useState(5);
  const [adCanSkip, setAdCanSkip] = useState(false);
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
  const [isPlaying, setIsPlaying] = useState(false); 
  const [isLoading, setIsLoading] = useState(true);
  const waitingTimerRef = useRef(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isZoomed, setIsZoomed] = useState(() =>
    shouldMaximizeVideoOnMobile(getCachedVideoDimensions(video), isDesktop)
  );
  const [isAspectReady, setIsAspectReady] = useState(() =>
    isDesktop || Boolean(getCachedVideoDimensions(video))
  );
  const [isRotated, setIsRotated] = useState(false);
  const hasManualZoomRef = useRef(false);
  const videoNaturalDimsRef = useRef(getCachedVideoDimensions(video) || { width: 0, height: 0 });

  const syncAutoZoom = (vidWidth, vidHeight) => {
    const w = Number(vidWidth || 0);
    const h = Number(vidHeight || 0);
    if (w <= 0 || h <= 0) return;
    const dims = { width: w, height: h };
    videoNaturalDimsRef.current = dims;
    cacheVideoDimensions(video, w, h);
    if (!hasManualZoomRef.current && !isDesktop) {
      setIsZoomed(shouldMaximizeVideoOnMobile(dims, isDesktop));
    }
    setIsAspectReady(true);
  };

  useEffect(() => {
    const handleViewportChange = () => {
      if (isDesktop) {
        if (!hasManualZoomRef.current) setIsZoomed(false);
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
  const [isMuted, setIsMuted] = useState(() => getPlaybackPrefs().muteOnStart);
  const [resumedFromSec, setResumedFromSec] = useState(0);
  const didAutoResumeRef = useRef(false);
  const sessionWatchSecRef = useRef(0);
  const playStartTsRef = useRef(null);
  const lastWatchBeaconTsRef = useRef(0);
  const latestPosRef = useRef(0);
  const latestDurRef = useRef(Number(video?.duration || 0)); 
  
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

  // 🟢 Keyboard controls: Space to toggle play, ArrowRight to fast-forward 5s, ArrowLeft to rewind 5s
  useEffect(() => {
    const handlePlayerKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(e.target?.tagName) || isEditingMode) return;
      if (e.key === "ArrowRight") {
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
  }, [duration, isEditingMode, isPlaying]);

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
      if (wasPlayingBeforeStoryRef.current === "ad" && adVideoRef.current) {
        adVideoRef.current.play().catch(() => {});
        wasPlayingBeforeStoryRef.current = false;
      } else if (wasPlayingBeforeStoryRef.current === "video" && videoRef.current) {
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
        wasPlayingBeforeStoryRef.current = false;
      }
    };

    window.addEventListener("pauseMainVideo", handlePauseForStory);
    window.addEventListener("resumeMainVideo", handleResumeFromStory);
    return () => {
      window.removeEventListener("pauseMainVideo", handlePauseForStory);
      window.removeEventListener("resumeMainVideo", handleResumeFromStory);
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
      showToast(data.following ? `Following @${creatorHandle}` : `Unfollowed @${creatorHandle}`, data.following ? "success" : "error");
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (err) {
      console.error("Follow error:", err);
      showToast(err.message || "Failed to follow creator", "error");
    } finally {
      setIsFollowLoading(false);
    }
  };

  const handleCreatorClick = (e, customHandle) => {
    e?.stopPropagation?.();
    if (videoRef.current) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
    const targetHandle = customHandle || creatorHandle;
    if (onCreatorClick) {
      onCreatorClick(targetHandle);
    } else {
      window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: targetHandle }));
    }
  };

  useEffect(() => {
    setIsLoading(true);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setShowMenu(false); 

    let isMounted = true;

    if (shouldPlayVastAd(currentUser)) {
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
    if (adState === "playing" && adVideoRef.current) {
      const playPromise = adVideoRef.current.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          if (adVideoRef.current) {
            adVideoRef.current.muted = true;
            setIsAdMuted(true);
            adVideoRef.current.play().catch(() => {});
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
      window.open(dest, "_blank");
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
  };

  useEffect(() => {
    didAutoResumeRef.current = false;
    hasManualZoomRef.current = false;
    setResumedFromSec(0);
    sessionWatchSecRef.current = 0;
    playStartTsRef.current = null;
    lastWatchBeaconTsRef.current = 0;
    latestPosRef.current = 0;
    latestDurRef.current = Number(video?.duration || 0);

    const knownDims = getCachedVideoDimensions(video);
    if (knownDims) {
      videoNaturalDimsRef.current = knownDims;
      setIsZoomed(shouldMaximizeVideoOnMobile(knownDims, isDesktop));
      setIsAspectReady(true);
      return;
    }

    videoNaturalDimsRef.current = { width: 0, height: 0 };
    setIsZoomed(false);

    if (isDesktop) {
      setIsAspectReady(true);
      return;
    }

    setIsAspectReady(false);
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

    const fallbackTimer = setTimeout(() => {
      if (!cancelled) setIsAspectReady(true);
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
    };
  }, [video?.message_id]);

  const handleClose = () => {
    flushWatchTelemetry(false, true);
    if (adVideoRef.current) {
      try { adVideoRef.current.pause(); } catch (_) {}
    }
    if (videoRef.current) {
      try { videoRef.current.pause(); } catch (_) {}
    }
    onClose();
  };

  useEffect(() => {
    return () => {
      flushWatchTelemetry(false, true);
    };
  }, [video?.message_id]);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!video.video_url) {
      setIsLoading(true);
      return;
    }

    // 🟢 Wait until VAST pre-roll is finished or skipped
    if (adState !== "finished") {
      return;
    }

    const playVideo = () => {
      const playPromise = videoElement.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsLoading(false);
            setIsPlaying(true);
          })
          .catch((err) => {
            console.warn("[Player] Autoplay promise caught:", err);
            setIsLoading(false);
            setIsPlaying(false);
            setShowControls(true);
          });
      }
    };

    if (video.video_url.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        startLevel: -1,
        capLevelToPlayerSize: true,
      });
      hls.loadSource(video.video_url);
      hls.attachMedia(videoElement);
      hlsRef.current = hls;

      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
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
              break;
          }
        }
      });
    } else {
      if (videoElement.src !== video.video_url) {
        videoElement.src = video.video_url;
      }
      if (videoElement.readyState >= 2) {
        setIsLoading(false);
      }
      playVideo();
    }

    // 🟢 Playback Watchdog: Detect and break browser range request / cache socket stalls
    const watchdogTimer = setTimeout(() => {
      if (videoElement && videoElement.readyState < 2 && video.video_url && adState === "finished") {
        console.warn("⚠️ [Watchdog] Video stream stalled in cache/socket lock. Attempting clean reconnect...");
        try {
          const cleanUrl = video.video_url.replace(/([?&])_retry=\d+/g, '');
          const retrySep = cleanUrl.includes('?') ? '&' : '?';
          const freshRetryUrl = `${cleanUrl}${retrySep}_retry=${Date.now()}`;
          videoElement.src = freshRetryUrl;
          videoElement.load();
          videoElement.play().catch(() => {
            setIsLoading(false);
            setShowControls(true);
          });
        } catch (_) {}
      }
    }, 4500);

    return () => {
      clearTimeout(watchdogTimer);
      if (waitingTimerRef.current) {
        clearTimeout(waitingTimerRef.current);
        waitingTimerRef.current = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [video.video_url, video.message_id, adState]);

  const handleTimeUpdate = () => {
    if (videoRef.current && !isDraggingRef.current) {
      if (isLoading && videoRef.current.currentTime > 0) {
        setIsLoading(false);
      }
      setCurrentTime(videoRef.current.currentTime);
      latestPosRef.current = videoRef.current.currentTime;
      if (videoRef.current.duration && Number.isFinite(videoRef.current.duration) && videoRef.current.duration !== duration) {
        setDuration(videoRef.current.duration);
        latestDurRef.current = videoRef.current.duration;
      }
      const now = Date.now();
      if (now - lastWatchBeaconTsRef.current >= 5000) {
        lastWatchBeaconTsRef.current = now;
        flushWatchTelemetry(false, false);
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

  const handleStageTap = (e) => {
    e.stopPropagation();
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      if (tapTimeoutRef.current) clearTimeout(tapTimeoutRef.current);
      lastTapRef.current = 0;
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
        handleInteraction(e);
      }, 260);
    }
  };

  const handleTogglePlay = (e) => {
    e.stopPropagation();
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
        setPlaybackFlash("pause");
      } else {
        videoRef.current.play().catch(() => {});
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
      onShared: () => {
        setSharesCount(prev => prev + 1);
        fetch(`${APP_CONFIG.apiUrl}/api/interactions/share`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message_id: video.message_id })
        }).catch(() => {});
      }
    });
  };

  const handleCommentClick = (e) => {
    e.stopPropagation();
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("comment");
    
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
    setShowMenu(false);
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

  useScrollLock(Boolean(video) && isDesktop);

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

  return (
    <div 
      ref={containerRef} 
      style={overlayStyle} 
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <div style={{ ...topGradientStyle, opacity: showControls ? 1 : 0, pointerEvents: "none" }} />

      {/* Header Buttons */}
      {!isDesktop ? (
        <button 
          onClick={(e) => { e.stopPropagation(); handleClose(); }} 
          style={{ 
            ...mobileBackButtonStyle, 
            opacity: (showControls || adState === "playing") ? 1 : 0, 
            pointerEvents: (showControls || adState === "playing") ? "auto" : "none", 
            zIndex: 10010 
          }}
          title="Back"
          aria-label="Back"
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          <ArrowLeft size={28} strokeWidth={2.7} color="#f4f4f5" />
        </button>
      ) : (
        <button 
          onClick={(e) => { e.stopPropagation(); handleClose(); }} 
          style={{ 
            ...desktopCloseButtonStyle, 
            opacity: (showControls || adState === "playing") ? 1 : 0, 
            pointerEvents: (showControls || adState === "playing") ? "auto" : "none", 
            zIndex: 10010 
          }}
          aria-label="Close"
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          <X size={24} />
        </button>
      )}

      {/* 3-Dot Menu Button - only visible on main video */}
      {adState === "finished" && (
        <button 
          onClick={(e) => { e.stopPropagation(); setShowMenu(!showMenu); }} 
          style={{ 
            ...menuButtonStyle, 
            right: isDesktop ? "90px" : "20px",
            opacity: showControls ? 1 : 0, 
            pointerEvents: showControls ? "auto" : "none", 
            zIndex: 10006 
          }}
          aria-label="More Options"
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
        >
          <MoreVertical size={24} />
        </button>
      )}

      {/* 🌟 FULLSCREEN PLAYER ACTION SHEET (Slides up from the bottom like X) */}
      {showMenu && (
        <div 
          style={{
            ...playerMenuOverlay,
            alignItems: isDesktop ? "center" : "flex-end"
          }} 
          onClick={(e) => { e.stopPropagation(); handleCloseMenu(); }}
        >
          <div 
            style={{
              ...playerMenuSheet,
              borderRadius: isDesktop ? "22px" : "24px 24px 0 0",
              border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
              animation: isDesktop ? "promptFadeScale 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards" : "playerSheetSlideUp 0.26s cubic-bezier(0.16, 1, 0.3, 1) forwards"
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
                    <Edit2 size={18} color="#a1a1aa" /> 
                    <span>Edit Caption</span>
                  </button>
                  <button 
                    style={{ ...playerMenuItem, color: '#fb7185' }} 
                    onClick={handleDeleteVideo}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(244, 33, 46, 0.08)"}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                  >
                    <Trash2 size={18} color="#fb7185" /> 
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
                    {copied ? <Check size={18} color="#34d399" /> : <Share2 size={18} color="#a1a1aa" />} 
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
                    {isDownloading ? <Loader2 size={18} className="spin-animation" color="#38bdf8" /> : <Download size={18} color="#a1a1aa" />} 
                    <span>{isDownloading ? "Preparing download..." : "Download Video"}</span>
                  </button>
                </>
              )}

              {/* Report Video Option */}
              <button 
                style={{ ...playerMenuItem, color: '#fb7185' }} 
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMenu(false);
                  if (!localStorage.getItem("token")) {
                    promptLogin("report");
                    return;
                  }
                  const currentState = window.history.state || {};
                  const newState = { ...currentState };
                  delete newState.playerMenu;
                  newState.reportModal = true;
                  window.history.replaceState(newState, document.title);
                  setShowReport(true);
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(244, 33, 46, 0.08)"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
              >
                <Flag size={18} color="#fb7185" />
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
        </div>
      )}

      {/* 🚩 REPORT MODAL */}
      {showReport && (
        <ReportModal 
          isOpen={showReport}
          video={video}
          onClose={() => setShowReport(false)}
        />
      )}

      <div style={stageStyle} onClick={(e) => e.stopPropagation()}>
        <div ref={videoWrapperRef} onClick={adState === "finished" ? handleStageTap : undefined} style={videoWrapperStyle}>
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
                animation: "nhmHeartBurstAtTap 800ms cubic-bezier(0.16, 1, 0.3, 1) forwards"
              }}
            >
              <Heart
                size={90}
                fill="#f43f5e"
                color="#f43f5e"
                style={{ filter: "drop-shadow(0 8px 24px rgba(244, 63, 94, 0.65))" }}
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
                width: "66px",
                height: "66px",
                borderRadius: "50%",
                backgroundColor: "rgba(9, 9, 11, 0.62)",
                backdropFilter: "blur(8px)",
                border: "1px solid rgba(255, 255, 255, 0.16)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 10010,
                pointerEvents: "none",
                animation: "nhmControlFlash 500ms cubic-bezier(0.16, 1, 0.3, 1) forwards"
              }}
            >
              {playbackFlash === "pause" ? (
                <Pause size={28} fill="#f4f4f5" color="#f4f4f5" />
              ) : (
                <Play size={28} fill="#f4f4f5" color="#f4f4f5" style={{ marginLeft: "3px" }} />
              )}
            </div>
          )}

          {(((isLoading || !isAspectReady) && !isDragging && adState === "finished") || adState === "loading") && (
            <div style={loaderContainerStyle}>
              <Loader2 size={48} color="var(--primary-color)" className="spin-animation" />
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
                  top: !isDesktop ? "max(24px, env(safe-area-inset-top))" : "32px",
                  left: !isDesktop ? "76px" : "30px",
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
                  top: !isDesktop ? "max(24px, env(safe-area-inset-top))" : "32px",
                  right: isDesktop ? "90px" : "20px",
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

          {/* Main Video */}
          <video
            ref={videoRef}
            crossOrigin="anonymous"
            poster={video.thumbnail_url || undefined}
            preload="auto"
            muted={isMuted}
            playsInline loop
            controlsList="nodownload noplaybackrate noremoteplayback"
            disablePictureInPicture
            disableRemotePlayback
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDragStart={(e) => e.preventDefault()}
            onTimeUpdate={() => {
              if (waitingTimerRef.current) {
                clearTimeout(waitingTimerRef.current);
                waitingTimerRef.current = null;
              }
              handleTimeUpdate();
            }}
            onLoadedMetadata={() => {
              const nw = videoRef.current?.videoWidth || 0;
              const nh = videoRef.current?.videoHeight || 0;
              if (nw > 0 && nh > 0) {
                syncAutoZoom(nw, nh);
              }
              if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
                const dur = videoRef.current.duration;
                setDuration(dur);
                latestDurRef.current = dur;
                if (!didAutoResumeRef.current && dur >= 30) {
                  didAutoResumeRef.current = true;
                  const savedPos = getSavedResumePosition(video.message_id, video.last_position_seconds);
                  if (savedPos >= 5 && savedPos < dur * 0.9) {
                    try {
                      videoRef.current.currentTime = savedPos;
                      setCurrentTime(savedPos);
                      latestPosRef.current = savedPos;
                      setResumedFromSec(savedPos);
                      setTimeout(() => setResumedFromSec(0), 4500);
                    } catch (_) {}
                  }
                }
              }
            }}
            onWaiting={() => {
              if (waitingTimerRef.current) clearTimeout(waitingTimerRef.current);
              waitingTimerRef.current = setTimeout(() => {
                setIsLoading(true);
              }, 220);
            }}
            onLoadedData={() => {
              const nw = videoRef.current?.videoWidth || 0;
              const nh = videoRef.current?.videoHeight || 0;
              if (nw > 0 && nh > 0 && (videoNaturalDimsRef.current.width !== nw || videoNaturalDimsRef.current.height !== nh)) {
                syncAutoZoom(nw, nh);
              }
              if (waitingTimerRef.current) { clearTimeout(waitingTimerRef.current); waitingTimerRef.current = null; }
              setIsLoading(false);
            }}
            onCanPlay={() => {
              if (waitingTimerRef.current) { clearTimeout(waitingTimerRef.current); waitingTimerRef.current = null; }
              setIsLoading(false);
            }}
            onCanPlayThrough={() => {
              if (waitingTimerRef.current) { clearTimeout(waitingTimerRef.current); waitingTimerRef.current = null; }
              setIsLoading(false);
            }}
            onPlaying={() => {
              if (waitingTimerRef.current) { clearTimeout(waitingTimerRef.current); waitingTimerRef.current = null; }
              setIsLoading(false);
              setIsPlaying(true);
              if (!playStartTsRef.current) playStartTsRef.current = Date.now();
            }}
            onPlay={() => {
              setIsPlaying(true);
              if (!playStartTsRef.current) playStartTsRef.current = Date.now();
            }}
            onPause={() => {
              setIsPlaying(false);
              flushWatchTelemetry(false, false);
            }}
            onEnded={() => {
              flushWatchTelemetry(true, false);
            }}
            onError={(e) => {
              console.warn("[Player] Video error event:", e);
              setIsLoading(false);
            }}
            style={{ 
                width: "100%", height: "100%", 
                objectFit: isZoomed ? "cover" : "contain",
                objectPosition: "center",
                // 🟢 NEW: Transition and Transform for flipping
                transition: "transform 0.3s ease",
                transform: isRotated ? "rotate(90deg)" : "none",
                display: adState === "playing" ? "none" : "block",
                opacity: isAspectReady ? 1 : 0,
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none"
            }}
          />

          {adState === "finished" && nextVideo?.video_url && !getPlaybackPrefs().dataSaver && (
            <video
              src={nextVideo.video_url}
              preload="metadata"
              muted
              playsInline
              style={{ display: "none" }}
            />
          )}

          {adState === "finished" && resumedFromSec > 0 && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                if (videoRef.current) {
                  videoRef.current.currentTime = 0;
                  setCurrentTime(0);
                }
                setResumedFromSec(0);
              }}
              style={{
                position: "absolute",
                top: !isDesktop ? "max(74px, env(safe-area-inset-top))" : "24px",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 10009,
                backgroundColor: "rgba(24, 24, 27, 0.9)",
                backdropFilter: "blur(10px)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                borderRadius: "9999px",
                padding: "6px 14px",
                color: "#f4f4f5",
                fontSize: "12px",
                fontWeight: "600",
                cursor: "pointer",
                whiteSpace: "nowrap",
                boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)"
              }}
            >
              Resumed at {formatVideoDuration(resumedFromSec)} · <span style={{ color: "#f43f5e", fontWeight: "700" }}>Restart</span>
            </div>
          )}

          {adState === "finished" && (
            <>
              <div style={{ ...bottomGradientStyle, opacity: showControls ? 1 : 0 }} />

              <div 
                style={{
                  ...bottomUIWrapper,
                  opacity: showControls ? 1 : 0,
                  transform: showControls ? "translateY(0)" : "translateY(8px)",
                  pointerEvents: showControls ? "auto" : "none"
                }}
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {/* 1. 🟢 Creator Info: Avatar + Names + Follow button row, followed by Caption starting directly below Avatar */}
                <div style={postInfoStyle}>
                   <div style={creatorHeaderRowStyle}>
                      <div style={creatorLeftGroupStyle}>
                        <StoryAvatar
                          username={creatorHandle}
                          avatarUrl={video.avatar_url || (video.uploader_id ? `${APP_CONFIG.apiUrl}/avatar.jpg?user_id=${video.uploader_id}&v=2` : (creatorHandle ? `${APP_CONFIG.apiUrl}/avatar.jpg?username=${encodeURIComponent(creatorHandle)}&v=2` : ""))}
                          displayName={getPostDisplayName(video)}
                          size={40}
                          borderWidth={2}
                          onClick={handleCreatorClick}
                        />
                        <div style={creatorNamesColStyle}>
                          <div 
                            style={getCreatorDisplayNameStyle(creatorHandle, getPostDisplayName(video), { ...displayNameStyle, cursor: onCreatorClick ? "pointer" : "default" })}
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
                            <span style={handleSubtextStyle}>@{creatorHandle}</span>
                            {isCreatorVerified && <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />}
                          </div>
                        </div>
                      </div>

                      {!isOwner && (
                        <button
                          onClick={handleFollowClick}
                          disabled={isFollowLoading}
                          style={isFollowing ? followingBtnStyle : followBtnStyle}
                          title={isFollowing ? `Unfollow @${creatorHandle}` : `Follow @${creatorHandle}`}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = isFollowing ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.2)";
                            e.currentTarget.style.transform = "scale(1.05)";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = "transparent";
                            e.currentTarget.style.transform = "scale(1)";
                          }}
                        >
                          <span>{isFollowLoading ? "..." : isFollowing ? "Following" : "+ Follow"}</span>
                        </button>
                      )}
                   </div>

                   {/* Caption: Starts directly below the Avatar, clamped to 2 lines with ellipsis, tap to expand */}
                   <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", position: "relative" }}>
                     <div 
                       data-allow-scroll={isCaptionExpanded ? "true" : undefined}
                       style={{
                         ...captionStyle,
                         flex: 1,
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
                       }}
                       onClick={(e) => {
                         e.stopPropagation();
                         setIsCaptionExpanded(prev => !prev);
                       }}
                       title={isCaptionExpanded ? "Tap to show less" : "Tap to show full caption"}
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
                </div>

                {/* 2. 🟢 Engagement Bar (Above Progress Bar, Below Creator Info: Views, Like, Comment, Save, Share) */}
                <div style={engagementBarStyle}>
                   <div style={{ ...engagementBtnStyle, cursor: "default" }}>
                      <Eye size={20} color="#d4d4d8" />
                      <span>{Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(video.views || 0))}</span>
                   </div>
                    <button 
                      className="nhm-tactile nhm-heart-btn"
                      style={engagementBtnStyle} 
                      onClick={(e) => {
                        if (!isLiked) {
                          setLikePopping(true);
                          setTimeout(() => setLikePopping(false), 380);
                        }
                        handleLike(e);
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.08)"}
                      onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
                    >
                       <Heart
                         size={21}
                         fill={isLiked ? "#f91880" : "none"}
                         color={isLiked ? "#f91880" : "#d4d4d8"}
                         className={likePopping ? "nhm-icon-pop" : undefined}
                       />
                       <span>{likesCount > 0 ? likesCount : 'Like'}</span>
                    </button>
                    <button 
                      className="nhm-tactile"
                      style={engagementBtnStyle} 
                      onClick={handleCommentClick}
                      onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.08)"}
                      onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
                    >
                       <MessageCircle size={21} color="#d4d4d8" />
                       <span>{commentsCount > 0 ? commentsCount : 'Reply'}</span>
                    </button>
                    {!isPremium && (
                      <button
                        className="nhm-tactile"
                        style={engagementBtnStyle}
                        onClick={handleRepost}
                        onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.08)"}
                        onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
                      >
                        <Repeat2
                          size={21}
                          color={isReposted ? "#10b981" : "#d4d4d8"}
                          strokeWidth={isReposted ? 2.4 : 2}
                          className={repostPopping ? "nhm-icon-pop" : undefined}
                        />
                        <span style={{ color: isReposted ? "#10b981" : undefined }}>
                          {repostsCount > 0 ? repostsCount : 'Repost'}
                        </span>
                      </button>
                    )}
                    <button 
                      className="nhm-tactile"
                      style={engagementBtnStyle} 
                      onClick={(e) => {
                        if (!isSaved) {
                          setSavePopping(true);
                          setTimeout(() => setSavePopping(false), 380);
                        }
                        handleSaveToProfile(e);
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.08)"}
                      onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
                    >
                       <Bookmark
                         size={21}
                         fill={isSaved ? "var(--primary-color)" : "none"}
                         color={isSaved ? "var(--primary-color)" : "#d4d4d8"}
                         className={savePopping ? "nhm-icon-pop" : undefined}
                       />
                       <span>{savesCount > 0 ? savesCount : 'Save'}</span>
                    </button>
                     {!isPremium && (
                       <button 
                         className="nhm-tactile"
                         style={engagementBtnStyle} 
                         onClick={handleShare}
                         onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.08)"}
                         onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
                       >
                         {copied ? <Check size={21} color="#f4f4f5" /> : <Share2 size={21} color="#d4d4d8" />}
                         <span>{sharesCount > 0 ? sharesCount : 'Share'}</span>
                      </button>
                    )}
                </div>

                {/* 3. 🟢 End-to-End Progress Bar (Stretches full width from edge to edge) */}
                <div 
                  ref={progressBarRef}
                  style={progressContainerStyle}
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
                  {/* Visual Background Track (end-to-end sleek bar) */}
                  <div style={visualTrackStyle}>
                    {/* Played Progress Fill */}
                    <div style={{ ...progressFillStyle, width: `${progressPercent}%` }} />
                  </div>

                  {/* Interactive Scrubbing Thumb */}
                  <div 
                    style={{
                      ...scrubberThumbStyle,
                      left: `${progressPercent}%`,
                      transform: `translate(-50%, 50%) scale(${isDragging ? 1.35 : 1})`
                    }} 
                  />
                </div>

                {/* 4. 🟢 Area Below Progress Bar: Solid App Background (#09090b / Calm Black) like X/Twitter */}
                <div style={bottomControlsAreaStyle}>
                  {/* TIKTOK-STYLE DOWNLOAD PROGRESS & DETAILS BANNER (Directly below progress bar) */}
                  {downloadState && downloadState.status !== "idle" && (
                    <div 
                      style={tiktokDownloadBannerStyle}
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

                      {/* Progress Track */}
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
                  )}

                  {/* Controls Row (Below Progress Bar): Play/Pause & Duration at extreme left; Volume, Download, Rotate, Zoom at extreme right */}
                  <div style={playerControlsRowStyle}>
                    {/* Extreme Left: Play/Pause and Time Count */}
                    <div style={controlsLeftStyle}>
                      <button 
                        onClick={handleTogglePlay} 
                        style={playPauseBtnStyle}
                        aria-label={isPlaying ? "Pause video" : "Play video"}
                        title={isPlaying ? "Pause" : "Play"}
                        onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.12)"}
                        onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}
                      >
                        {isPlaying ? (
                          <Pause size={20} fill="#f4f4f5" color="#f4f4f5" />
                        ) : (
                          <Play size={20} fill="#f4f4f5" color="#f4f4f5" style={{ marginLeft: "2px" }} />
                        )}
                      </button>

                      <div style={timeDisplayStyle}>
                        <span>{formatTime(currentTime)}</span>
                        <span style={{ opacity: 0.4, margin: "0 2.5px" }}>/</span>
                        <span>{formatTime(duration)}</span>
                      </div>
                    </div>

                    {/* Extreme Right: Volume, Download, Rotate, Zoom */}
                    <div style={controlsRightStyle}>
                      {/* Volume Mute Toggle */}
                      <button 
                        onClick={(e) => { e.stopPropagation(); setIsMuted(!isMuted); }} 
                        style={mediaControlBtnStyle} 
                        title={isMuted ? "Unmute" : "Mute"}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                      >
                        {isMuted ? <VolumeX size={19} color="#f4f4f5" /> : <Volume2 size={19} color="#f4f4f5" />}
                      </button>

                      {/* Direct Download Button (Hidden for premium videos) */}
                      {!isPremium && (
                        <button 
                          type="button"
                          className="no-pop no-ad"
                          data-no-pop="true"
                          data-no-ad="true"
                          onClick={(e) => handleDownload(e)} 
                          style={mediaControlBtnStyle} 
                          title="Download video"
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                        >
                          {isDownloading ? <Loader2 size={19} className="spin-animation" color="#f4f4f5" /> : <Download size={19} color="#f4f4f5" />}
                        </button>
                      )}

                      {/* Rotate Button */}
                      <button 
                        onClick={(e) => { e.stopPropagation(); setIsRotated(!isRotated); }} 
                        style={mediaControlBtnStyle} 
                        title="Rotate video"
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                      >
                        <RotateCw size={19} color="#f4f4f5" />
                      </button>

                      {/* Zoom / Aspect Ratio Toggle */}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          hasManualZoomRef.current = true;
                          setIsZoomed((prev) => !prev);
                        }} 
                        style={mediaControlBtnStyle} 
                        title={isZoomed ? "Fit to screen" : "Zoom to fill"}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.15)"}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
                      >
                        {isZoomed ? <Minimize size={19} color="#f4f4f5" /> : <Maximize size={19} color="#f4f4f5" />}
                      </button>
                    </div>
                  </div>
                </div>

              </div>
            </>
          )}
        </div>
      </div>

      {/* Edit Video Modal */}
      {isEditingMode && (
        <div style={editFullscreenStyle} onClick={(e) => e.stopPropagation()}>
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
      )}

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
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

// 🖌 UI STYLES
const overlayStyle = { position: "fixed", inset: 0, height: "100%", backgroundColor: "#09090b", zIndex: 999999, display: "flex", flexDirection: "column", overflow: "hidden", touchAction: "none", overscrollBehavior: "none" };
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
const desktopCloseButtonStyle = { position: "absolute", top: "30px", right: "30px", background: "transparent", color: "#d4d4d8", border: "none", borderRadius: "50%", width: "48px", height: "48px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.7))", transition: "all 0.2s ease" };

const menuButtonStyle = { position: "absolute", top: "max(20px, env(safe-area-inset-top))", background: "transparent", color: "#d4d4d8", border: "none", borderRadius: "50%", width: "44px", height: "44px", display: "flex", alignItems: "center", justifyContent: "center", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.7))", transition: "all 0.2s ease", cursor: "pointer" };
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
  height: "16px",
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
  backgroundColor: "#f4f4f5",
  pointerEvents: "none"
};

const scrubberThumbStyle = {
  position: "absolute",
  bottom: "1.5px",
  width: "12px",
  height: "12px",
  borderRadius: "50%",
  backgroundColor: "#ffffff",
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
  minWidth: "34px", 
  minHeight: "34px", 
  width: "34px", 
  height: "34px", 
  borderRadius: "50%", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  transition: "transform 0.15s ease", 
  color: "#f4f4f5",
  WebkitTapHighlightColor: "transparent"
};

const mediaControlBtnStyle = { 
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
  transition: "all 0.18s ease",
  padding: 0,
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
  marginBottom: "4px", 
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
  background: "transparent",
  color: "#f4f4f5",
  border: "1px solid rgba(255, 255, 255, 0.45)",
  borderRadius: "9999px",
  padding: "5px 16px",
  fontSize: "13.5px",
  fontWeight: "700",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.6))",
  transition: "all 0.2s ease",
  WebkitTapHighlightColor: "transparent"
};

const followingBtnStyle = {
  background: "transparent",
  color: "rgba(255, 255, 255, 0.85)",
  border: "1px solid rgba(255, 255, 255, 0.35)",
  borderRadius: "9999px",
  padding: "5px 14px",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  transition: "all 0.2s ease",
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
  padding: "4px 14px 6px 14px", 
  width: "100%", 
  boxSizing: "border-box" 
};

const engagementBtnStyle = { 
  background: "transparent", 
  border: "none", 
  display: "flex", 
  alignItems: "center", 
  gap: "6px", 
  color: "#f3f4f6", 
  fontSize: "13px", 
  fontWeight: "600", 
  cursor: "pointer", 
  filter: "drop-shadow(0 1px 3px rgba(0,0,0,0.8))", 
  transition: "transform 0.15s ease", 
  padding: "4px",
  WebkitTapHighlightColor: "transparent"
};

const editFullscreenStyle = {
  position: "fixed",
  inset: 0,
  background: "#09090b",
  display: "flex",
  flexDirection: "column",
  zIndex: 9999999,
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
  zIndex: 100020,
  backgroundColor: "rgba(0, 0, 0, 0.65)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  alignItems: "center"
};

const playerMenuSheet = {
  width: "100%",
  maxWidth: "400px",
  backgroundColor: "#18181b",
  border: "none",
  borderRadius: "24px 24px 0 0",
  padding: "12px 16px max(20px, env(safe-area-inset-bottom, 20px))",
  boxSizing: "border-box",
  boxShadow: "0 -10px 40px rgba(0, 0, 0, 0.6), 0 20px 60px rgba(0, 0, 0, 0.7)",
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
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "11px 12px",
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
