import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { 
  Heart, MessageCircle, Eye, Play, Lock, 
  ChevronLeft, ChevronRight, MoreVertical, Bookmark, Repeat2, Volume2, VolumeOff 
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { isUserSubscribedToCreator, getVideoCreatorHandle } from "../utils/subscription";
import { getPremiumVideoUnlockStars, openPremiumUnlockModal, formatStars, starsToUsd } from "../utils/stars";
import { renderClickableCaption } from "./ClickableCaption";
import { promptLogin, showToast, openShareSheet, promptEmailVerification } from "../utils/toast";
import { formatTwitterDate, getPostDisplayName } from "../utils/date";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StoryAvatar from "./StoryAvatar";
import { AtelierStarUnlockTag, AtelierShareGlyph } from "./AtelierIdentity";
import { StarMark } from "./StarEmblems";
import { loadedThumbnailsCache } from "./VideoCard";
import { cacheVideoDimensions } from "../utils/videoDimensions";
import { createFeedMediaHandoff } from "../utils/mediaHandoff";
import {
  getPlaybackPrefs,
  reportWatchProgress,
  getSavedResumePosition,
  getAuthAndViewerHeaders,
  pauseMediaElement
} from "../utils/viewer";
import { trackEvent, reportPlaybackError, recordCardImpression, resolveStorageNode, getNetworkContext } from "../utils/behaviorTracker";
import {
  recoverMediaElementWithR2Fallback,
  clearElementFallbackState,
  isSignedR2Url,
  buildRepairThumbnailUrl,
  safePlay
} from "../utils/mediaFallback";

// Single-active feed autoplay coordinator: guarantees strictly one FeedPost plays at a time
const feedPlayCandidates = new Map();
let nextFeedCandidateSeq = 0;
let currentActiveFeedId = null;
let feedEvalThrottleTimer = null;
let feedEvalRafId = null;
let isFeedTouchActive = false;
let feedListenersBound = false;

function stopAllActiveFeedPosts() {
  if (feedEvalThrottleTimer) {
    clearTimeout(feedEvalThrottleTimer);
    feedEvalThrottleTimer = null;
  }
  if (feedEvalRafId) {
    cancelAnimationFrame(feedEvalRafId);
    feedEvalRafId = null;
  }
  if (currentActiveFeedId !== null) {
    currentActiveFeedId = null;
  }
  for (const cand of feedPlayCandidates.values()) {
    cand.onActiveChange(false);
  }
}

function claimActiveFeedPost(targetCandId) {
  if (!targetCandId) return;
  if (feedEvalThrottleTimer) {
    clearTimeout(feedEvalThrottleTimer);
    feedEvalThrottleTimer = null;
  }
  if (feedEvalRafId) {
    cancelAnimationFrame(feedEvalRafId);
    feedEvalRafId = null;
  }
  currentActiveFeedId = targetCandId;
  for (const cand of feedPlayCandidates.values()) {
    cand.onActiveChange(cand.id === targetCandId);
  }
}

function evaluateActiveFeedPost() {
  if (typeof window === "undefined" || document.hidden || isFeedTouchActive) {
    if (document.hidden) stopAllActiveFeedPosts();
    return;
  }

  const vw = window.innerWidth || 390;
  const vh = window.innerHeight || 844;
  const topBound = Math.min(vh * 0.16, 68);
  const bottomBound = vh - Math.min(vh * 0.14, 58);
  const focalY = topBound + Math.max(120, bottomBound - topBound) * 0.42;

  let bestId = null;
  let bestScore = Infinity;

  for (const cand of feedPlayCandidates.values()) {
    if (!cand.isInViewport() || !cand.isEligible()) continue;
    const el = cand.getContainerEl();
    if (!el) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) continue;
    if (rect.right <= 20 || rect.left >= vw - 20) continue;

    const visTop = Math.max(rect.top, topBound);
    const visBottom = Math.min(rect.bottom, bottomBound);
    const visibleH = visBottom - visTop;
    if (visibleH < 72) continue;

    const visibleRatio = visibleH / rect.height;
    if (visibleRatio < 0.35 && visibleH < Math.max(180, (bottomBound - topBound) * 0.45)) continue;

    const cx = Math.min(vw - 8, Math.max(8, rect.left + rect.width * 0.5));
    const cy = Math.min(vh - 8, Math.max(8, (visTop + visBottom) * 0.5));
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || (!el.contains(hit) && hit !== el)) continue;

    const centerY = rect.top + rect.height * 0.5;
    let score = Math.abs(centerY - focalY);
    if (visibleRatio < 0.65) {
      score += (0.65 - visibleRatio) * 180;
    }
    if (cand.id === currentActiveFeedId) {
      score -= 48;
    }

    if (score < bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }

  if (bestId !== currentActiveFeedId) {
    currentActiveFeedId = bestId;
    for (const cand of feedPlayCandidates.values()) {
      cand.onActiveChange(cand.id === currentActiveFeedId);
    }
  }
}

function scheduleFeedPlayEval(immediate = false) {
  if (feedEvalThrottleTimer) {
    clearTimeout(feedEvalThrottleTimer);
    feedEvalThrottleTimer = null;
  }

  if (immediate && !isFeedTouchActive) {
    if (feedEvalRafId) cancelAnimationFrame(feedEvalRafId);
    feedEvalRafId = requestAnimationFrame(() => {
      feedEvalRafId = null;
      evaluateActiveFeedPost();
    });
    return;
  }

  // Avoid getBoundingClientRect/elementFromPoint layout thrash mid-fling; evaluate once touch & scroll settle
  feedEvalThrottleTimer = setTimeout(() => {
    feedEvalThrottleTimer = null;
    if (isFeedTouchActive) {
      scheduleFeedPlayEval(false);
      return;
    }
    if (feedEvalRafId) cancelAnimationFrame(feedEvalRafId);
    feedEvalRafId = requestAnimationFrame(() => {
      feedEvalRafId = null;
      evaluateActiveFeedPost();
    });
  }, 180);
}

function onGlobalFeedTouchStart() {
  isFeedTouchActive = true;
}

function onGlobalFeedTouchEnd() {
  isFeedTouchActive = false;
  scheduleFeedPlayEval(false);
}

function onGlobalFeedScroll() {
  scheduleFeedPlayEval(false);
}

function onGlobalFeedVisibility() {
  if (typeof document !== "undefined" && document.hidden) {
    stopAllActiveFeedPosts();
    return;
  }
  scheduleFeedPlayEval(true);
}

function onGlobalFeedPauseMedia(e) {
  if (e?.detail?.except === "feed") return;
  stopAllActiveFeedPosts();
}

function ensureGlobalFeedListeners() {
  if (feedListenersBound || typeof window === "undefined") return;
  feedListenersBound = true;
  window.addEventListener("scroll", onGlobalFeedScroll, { capture: true, passive: true });
  window.addEventListener("resize", onGlobalFeedScroll, { passive: true });
  window.addEventListener("touchstart", onGlobalFeedTouchStart, { capture: true, passive: true });
  window.addEventListener("touchend", onGlobalFeedTouchEnd, { capture: true, passive: true });
  window.addEventListener("touchcancel", onGlobalFeedTouchEnd, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onGlobalFeedVisibility);
  window.addEventListener("pauseAllMedia", onGlobalFeedPauseMedia);
}

function cleanupGlobalFeedListenersIfEmpty() {
  if (!feedListenersBound || feedPlayCandidates.size > 0 || typeof window === "undefined") return;
  feedListenersBound = false;
  currentActiveFeedId = null;
  if (feedEvalThrottleTimer) {
    clearTimeout(feedEvalThrottleTimer);
    feedEvalThrottleTimer = null;
  }
  if (feedEvalRafId) {
    cancelAnimationFrame(feedEvalRafId);
    feedEvalRafId = null;
  }
  window.removeEventListener("scroll", onGlobalFeedScroll, { capture: true });
  window.removeEventListener("resize", onGlobalFeedScroll);
  window.removeEventListener("touchstart", onGlobalFeedTouchStart, { capture: true });
  window.removeEventListener("touchend", onGlobalFeedTouchEnd, { capture: true });
  window.removeEventListener("touchcancel", onGlobalFeedTouchEnd, { capture: true });
  document.removeEventListener("visibilitychange", onGlobalFeedVisibility);
  window.removeEventListener("pauseAllMedia", onGlobalFeedPauseMedia);
}

export const postStyle = { 
  padding: "13px 16px 10px 16px", 
  borderBottom: "1px solid #22252c", 
  display: "flex", 
  flexDirection: "row", 
  contain: "layout style",
  animation: "fadeIn 0.3s ease-out" 
};

export const avatarColumnStyle = { marginRight: "11px", flexShrink: 0 };
export const contentColumnStyle = { flex: 1, display: "flex", flexDirection: "column", minWidth: 0 };
const postHeaderStyle = { display: "flex", alignItems: "center", gap: "4px", marginBottom: "2px", lineHeight: "18px" };
const avatarStyle = { width: "40px", height: "40px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#17191d", border: "1px solid #2e323b" };
const usernameStyle = { fontSize: "15.5px", fontWeight: "700", color: "#f3f4f6", lineHeight: "18px" };
const timeStyle = { fontSize: "13px", color: "#9ca3af", lineHeight: "18px", textTransform: "none", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const captionStyle = { fontSize: "14.2px", lineHeight: "19.5px", letterSpacing: "-0.008em", color: "#e5e7eb", margin: "0 0 7px 0", wordBreak: "break-word", overflowWrap: "break-word", whiteSpace: "pre-line" };

const videoContainerStyle = { 
  position: "relative", 
  width: "100%",
  borderRadius: "8px 8px 0 0", 
  overflow: "hidden", 
  background: "#0a0b0d", 
  border: "none", 
  cursor: "pointer", 
  maxHeight: "560px",
  minHeight: "220px",
  aspectRatio: "16 / 9",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const thumbnailImgStyle = { width: "100%", height: "100%", maxHeight: "560px", objectFit: "cover", display: "block" };
const playOverlayStyle = { 
  position: "absolute", 
  top: "50%", 
  left: "50%", 
  transform: "translate(-50%, -50%)", 
  width: "54px", 
  height: "54px", 
  borderRadius: "50%", 
  background: "rgba(9, 9, 11, 0.68)", 
  color: "#f2efe9", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  boxShadow: "0 6px 20px rgba(0, 0, 0, 0.45)", 
  border: "none", 
  zIndex: 2 
};

const groupBadgeStyle = { 
  position: "absolute", 
  top: "12px", 
  right: "12px", 
  background: "rgba(10, 11, 13, 0.78)", 
  color: "#f4f4f5", 
  fontFamily: "var(--font-mono, monospace)",
  fontSize: "10px", 
  fontWeight: "600", 
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  padding: "4px 10px", 
  borderRadius: "9999px", 
  border: "none", 
  zIndex: 11 
};

const actionBarStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", marginTop: "4px", boxSizing: "border-box" };
const actionItemStyle = { display: "flex", alignItems: "center", justifyContent: "center", gap: "5px", minWidth: "36px", minHeight: "34px", padding: "3px 6px", borderRadius: "9999px", color: "#d4d4d8", fontSize: "13px", fontWeight: "600", lineHeight: "1", fontVariantNumeric: "tabular-nums", cursor: "pointer", filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.45))", transition: "color 0.2s ease, transform 0.15s ease", WebkitTapHighlightColor: "transparent", touchAction: "manipulation" };

const vipLockedOverlayStyle = {
  position: "absolute",
  inset: 0,
  zIndex: 10,
  background: "rgba(9, 9, 11, 0.72)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  padding: "20px",
  textAlign: "center",
  borderRadius: "inherit"
};

const vipBadgePillStyle = {
  position: "absolute",
  top: "12px",
  left: "12px",
  background: "rgba(10, 11, 13, 0.85)",
  color: "#d1d5db",
  border: "none",
  padding: "4px 10px",
  borderRadius: "9999px",
  fontSize: "9.5px",
  fontWeight: "600",
  letterSpacing: "0.14em",
  display: "flex",
  alignItems: "center",
  zIndex: 11
};

const vipLockCenterStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "10px",
  maxWidth: "240px"
};

const vipLockCircleStyle = {
  width: "54px",
  height: "54px",
  borderRadius: "50%",
  background: "rgba(10, 11, 13, 0.85)",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 6px 20px rgba(0, 0, 0, 0.45)"
};

const vipSubscribeButtonStyle = {
  background: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "9px 18px",
  fontSize: "12.5px",
  fontWeight: "700",
  letterSpacing: "0.02em",
  display: "flex",
  alignItems: "center",
  gap: "8px",
  cursor: "pointer",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
  transition: "transform 0.15s ease",
  marginTop: "4px"
};

const vipUnlockedBadgeStyle = {
  position: "absolute",
  top: "12px",
  left: "12px",
  background: "rgba(0, 0, 0, 0.55)",
  color: "#d4d4d8",
  border: "none",
  padding: "3px 8px",
  borderRadius: "6px",
  fontSize: "10px",
  fontWeight: "800",
  letterSpacing: "0.5px",
  display: "flex",
  alignItems: "center",
  zIndex: 11,
  boxShadow: "0 2px 8px rgba(0,0,0,0.3)"
};

const albumWrapperStyle = {
  position: "relative",
  width: "100%",
  margin: "2px 0 4px 0"
};

const albumRowTrackStyle = {
  display: "flex",
  flexDirection: "row",
  gap: "10px",
  overflowX: "auto",
  overflowY: "hidden",
  scrollSnapType: "x mandatory",
  overscrollBehaviorX: "contain",
  touchAction: "pan-x pan-y",
  WebkitOverflowScrolling: "touch",
  scrollbarWidth: "none",
  msOverflowStyle: "none",
  padding: "2px 0 4px 0",
  width: "100%",
  boxSizing: "border-box"
};

const albumVideoCardStyle = {
  flex: "0 0 min(272px, 82%)",
  width: "min(272px, 82%)",
  aspectRatio: "4 / 5",
  maxHeight: "380px",
  minHeight: "260px",
  borderRadius: "14px",
  overflow: "hidden",
  position: "relative",
  background: "#09090b",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  boxSizing: "border-box",
  boxShadow: "0 6px 20px rgba(0, 0, 0, 0.42)",
  scrollSnapAlign: "start",
  scrollSnapStop: "normal",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const albumCardCounterStyle = {
  position: "absolute",
  top: "10px",
  right: "10px",
  background: "rgba(10, 11, 13, 0.8)",
  color: "#f4f4f5",
  fontFamily: "var(--font-mono, monospace)",
  fontVariantNumeric: "tabular-nums",
  fontSize: "10px",
  fontWeight: "600",
  padding: "4px 9px",
  borderRadius: "9999px",
  letterSpacing: "0.06em",
  zIndex: 11,
  pointerEvents: "none",
  border: "none"
};

const albumLockedCardOverlayStyle = {
  position: "absolute",
  inset: 0,
  background: "rgba(9, 9, 11, 0.64)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 10,
  pointerEvents: "none"
};

const albumLockCircleStyle = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  background: "rgba(10, 11, 13, 0.85)",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)"
};

const albumSubscribeBarBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  width: "100%",
  marginTop: "10px",
  padding: "10px 16px",
  borderRadius: "9999px",
  background: "#f3f4f6",
  border: "none",
  color: "#0a0b0d",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "all 0.18s ease"
};

const albumDotsContainerStyle = {
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: "6px",
  marginTop: "6px"
};

const carouselNavBtnStyle = {
  position: "absolute",
  top: "50%",
  transform: "translateY(-50%)",
  width: "40px",
  height: "40px",
  borderRadius: "50%",
  background: "rgba(0, 0, 0, 0.75)",
  border: "none",
  color: "#d4d4d8",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  zIndex: 15,
  boxShadow: "0 2px 8px rgba(0,0,0,0.5)"
};

function FeedPost({ 
  video, 
  isLast = false, 
  hideBottomBorder = false,
  lastElementRef = null, 
  priority = false,
  onVideoClick, 
  onCommentClick, 
  isAnyModalOpen = false, 
  onCreatorClick, 
  onReportClick, 
  onOptionsClick, 
  user 
}) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const isMutedRef = useRef(true);
  const wasPlayingForMuteRef = useRef(false);
  const [isNear, setIsNear] = useState(false);
  const [videoUrl, setVideoUrl] = useState(video.video_url || null);
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState(null);
  const activeVideoUrl = fallbackVideoUrl || videoUrl;

  useEffect(() => {
    setFallbackVideoUrl(null);
    recoveryResumeTimeRef.current = 0;
    stallRecoveryCountRef.current = 0;
    clearElementFallbackState(videoRef.current);
  }, [video?.message_id, video?.video_url]);
  const [videoFrameReady, setVideoFrameReady] = useState(false);
  const [streamDelayElapsed, setStreamDelayElapsed] = useState(false);
  const [playbackPrefs, setPlaybackPrefs] = useState(() => getPlaybackPrefs());
  const [detectedDuration, setDetectedDuration] = useState(() => Number(video.duration || 0));
  const playStartedAtRef = useRef(null);
  const accumulatedWatchRef = useRef(0);
  const recoveryResumeTimeRef = useRef(0);
  const stallRecoveryCountRef = useRef(0);
  const stallTimerRef = useRef(null);

  useEffect(() => {
    const onPrefChange = () => setPlaybackPrefs(getPlaybackPrefs());
    window.addEventListener("playbackSettingsChanged", onPrefChange);
    return () => window.removeEventListener("playbackSettingsChanged", onPrefChange);
  }, []);

  const shouldAutoplayFeed = playbackPrefs.autoplayVideos && !playbackPrefs.dataSaver;
  const resumeRatio = React.useMemo(() => {
    const dur = Number(detectedDuration || video.duration || 0);
    if (dur < 10) return 0;
    const pos = getSavedResumePosition(video.message_id, video.last_position_seconds);
    if (pos < 3) return 0;
    const ratio = pos / dur;
    return ratio >= 0.92 ? 0 : Math.min(0.95, Math.max(0.04, ratio));
  }, [detectedDuration, video.duration, video.message_id, video.last_position_seconds]);
  
  // Track vertical vs square vs landscape orientation. Default to portrait card.
  const [mediaOrientation, setMediaOrientation] = useState("portrait");
  const isPortrait = mediaOrientation === "portrait";
  const isSquare = mediaOrientation === "square";

  const resolveVideoThumbUrl = useCallback((target) => {
    if (!target) return "/assets/default-thumbnail.jpg";
    let url = target.thumbnail_url;
    if (!url && target.chat_id && target.message_id) {
      if (target.chat_id === "internal") {
        url = `https://bucket.naijahomemade.com/thumbs/internal_${target.message_id}.jpg`;
      } else {
        url = `/api/thumbnail?chat_id=${target.chat_id}&message_id=${target.message_id}`;
      }
    }
    if (!url) return "/assets/default-thumbnail.jpg";
    if (url.includes("chat_id=internal") && url.includes("message_id=")) {
      const match = url.match(/message_id=([^&]+)/);
      if (match && match[1]) {
        return `https://bucket.naijahomemade.com/thumbs/internal_${match[1]}.jpg`;
      }
    }
    if (url.includes("/api/thumb?")) {
      url = url.replace("/api/thumb?", "/api/thumbnail?");
    }
    if (url.startsWith("/")) {
      url = `${APP_CONFIG.apiUrl}${url}`;
    }
    return url;
  }, []);

  const thumbSrc = React.useMemo(
    () => resolveVideoThumbUrl(video),
    [resolveVideoThumbUrl, video.thumbnail_url, video.chat_id, video.message_id]
  );

  const [thumbOverrideSrc, setThumbOverrideSrc] = useState(null);
  const [imgError, setImgError] = useState(false);
  const [albumThumbOverrides, setAlbumThumbOverrides] = useState({});
  const [albumThumbErrors, setAlbumThumbErrors] = useState({});
  const [albumSlidesLoaded, setAlbumSlidesLoaded] = useState({});
  const thumbImgRef = useRef(null);
  const activeThumbSrc = thumbOverrideSrc || thumbSrc;

  const [imgLoaded, setImgLoaded] = useState(() => Boolean(activeThumbSrc && loadedThumbnailsCache.has(activeThumbSrc)));

  useEffect(() => {
    setThumbOverrideSrc(null);
    setImgError(false);
    setImgLoaded(Boolean(thumbSrc && loadedThumbnailsCache.has(thumbSrc)));
  }, [thumbSrc]);

  useEffect(() => {
    setAlbumThumbOverrides({});
    setAlbumThumbErrors({});
    setAlbumSlidesLoaded({});
  }, [video.message_id, video.media_group_id]);

  useEffect(() => {
    const imgEl = thumbImgRef.current;
    if (!imgEl || !imgEl.complete) return;
    if (imgEl.naturalWidth > 0) {
      if (activeThumbSrc) loadedThumbnailsCache.add(activeThumbSrc);
      setImgLoaded(true);
    } else if (activeThumbSrc && !imgError) {
      const repairUrl = buildRepairThumbnailUrl(video, activeThumbSrc);
      if (repairUrl && !thumbOverrideSrc) {
        setThumbOverrideSrc(repairUrl);
      } else {
        setImgError(true);
        setImgLoaded(true);
      }
    }
  }, [activeThumbSrc, imgError, thumbOverrideSrc, video]);
  
  const [likesCount, setLikesCount] = useState(Number(video.likes_count || 0));
  const [isLiked, setIsLiked] = useState(Boolean(video.is_liked));
  const [likePopping, setLikePopping] = useState(false);
  const [savePopping, setSavePopping] = useState(false);
  const [repostPopping, setRepostPopping] = useState(false);
  
  const [savesCount, setSavesCount] = useState(Number(video.saves_count || 0));
  const [isSaved, setIsSaved] = useState(Boolean(video.is_saved));

  const [repostsCount, setRepostsCount] = useState(Number(video.reposts_count || 0));
  const [isReposted, setIsReposted] = useState(Boolean(video.is_reposted));
  
  const [sharesCount, setSharesCount] = useState(Number(video.shares_count || 0));
  const [commentsCount, setCommentsCount] = useState(Number(video.comments_count || 0));

  useEffect(() => {
    setRepostsCount(Number(video.reposts_count || 0));
    if (video.is_reposted !== undefined) setIsReposted(Boolean(video.is_reposted));
    if (video.is_liked !== undefined) setIsLiked(Boolean(video.is_liked));
    if (video.is_saved !== undefined) setIsSaved(Boolean(video.is_saved));
  }, [video.message_id, video.reposts_count, video.is_reposted, video.is_liked, video.is_saved]);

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

  const isAlbum = Boolean(video.is_group || (Array.isArray(video.group_videos) && video.group_videos.length > 1));
  const [albumVideos, setAlbumVideos] = useState(() =>
    Array.isArray(video.group_videos) && video.group_videos.length > 0
      ? video.group_videos
      : (isAlbum ? [video] : [])
  );
  const [activeSlide, setActiveSlide] = useState(0);
  const [carouselMetrics, setCarouselMetrics] = useState({ canLeft: false, canRight: false, hasOverflow: false, trackWidth: 0 });
  const carouselRef = useRef(null);

  useEffect(() => {
    if (Array.isArray(video.group_videos) && video.group_videos.length > 0) {
      setAlbumVideos(video.group_videos);
    } else if (isAlbum) {
      setAlbumVideos([video]);
    } else {
      setAlbumVideos([]);
    }
    setActiveSlide(0);
  }, [video.message_id, video.media_group_id, video.group_videos, isAlbum]);

  const isAlbumRendered = Boolean(isAlbum && albumVideos.length > 1);
  const isDesktopTwoUpAlbum = Boolean(isAlbumRendered && albumVideos.length === 2 && carouselMetrics.trackWidth >= 440);

  const isPremium = video.category === "premium" || video.is_premium === true;
  const [localUnlocked, setLocalUnlocked] = useState(false);
  const [unlockedSlideIds, setUnlockedSlideIds] = useState(() => new Set());

  const hasAnyPremiumSlide = useMemo(() => {
    if (isPremium) return true;
    return albumVideos.some((item) => item?.category === "premium" || item?.is_premium === true);
  }, [isPremium, albumVideos]);

  useEffect(() => {
    if (!hasAnyPremiumSlide) return;
    const onUnlockOrRefresh = (e) => {
      const d = e?.detail;
      if (
        e.type === "refreshUser" ||
        !d?.message_id ||
        String(d.message_id) === String(video.message_id) ||
        (video.media_group_id && video.media_group_id !== "none" && d.media_group_id === video.media_group_id) ||
        albumVideos.some((it) => String(it?.message_id) === String(d?.message_id))
      ) {
        if (
          (d?.message_id && String(d.message_id) === String(video.message_id)) ||
          (video.media_group_id && video.media_group_id !== "none" && d?.media_group_id === video.media_group_id)
        ) {
          setLocalUnlocked(true);
        } else if (d?.message_id) {
          setUnlockedSlideIds((prev) => {
            const next = new Set(prev);
            next.add(String(d.message_id));
            return next;
          });
        } else {
          setLocalUnlocked((prev) => prev || isUserSubscribedToCreator(user, video));
        }
      }
    };
    window.addEventListener("videoUnlocked", onUnlockOrRefresh);
    window.addEventListener("refreshUser", onUnlockOrRefresh);
    return () => {
      window.removeEventListener("videoUnlocked", onUnlockOrRefresh);
      window.removeEventListener("refreshUser", onUnlockOrRefresh);
    };
  }, [hasAnyPremiumSlide, video, albumVideos, user]);

  const getSlideLockState = useCallback((item) => {
    const target = item || video;
    const itemIsPremium = target.category === "premium" || target.is_premium === true;
    const itemIsUnlocked =
      !itemIsPremium ||
      localUnlocked ||
      Boolean(target.is_unlocked) ||
      unlockedSlideIds.has(String(target.message_id || "")) ||
      isUserSubscribedToCreator(user, target);
    const itemUnlockStars = itemIsPremium ? getPremiumVideoUnlockStars(target) : 0;
    return { itemIsPremium, itemIsUnlocked, itemUnlockStars };
  }, [video, localUnlocked, unlockedSlideIds, user]);

  const isUnlocked = !isPremium || localUnlocked || Boolean(video.is_unlocked) || isUserSubscribedToCreator(user, video);
  const firstLockedAlbumItem = useMemo(() => {
    if (!isAlbumRendered) return null;
    return albumVideos.find((item) => !getSlideLockState(item).itemIsUnlocked) || null;
  }, [isAlbumRendered, albumVideos, getSlideLockState]);
  const activeTargetItem = isAlbumRendered ? (albumVideos[activeSlide] || albumVideos[0] || video) : video;
  const activeSlideUnlocked = isAlbumRendered ? getSlideLockState(activeTargetItem).itemIsUnlocked : isUnlocked;
  const creatorHandle = getVideoCreatorHandle(video);
  const unlockStars = isPremium
    ? getPremiumVideoUnlockStars(video)
    : (firstLockedAlbumItem ? getPremiumVideoUnlockStars(firstLockedAlbumItem) : 0);
  const unlockUsdText = unlockStars > 0 ? starsToUsd(unlockStars) : "";
  const creatorSubPrice = Math.max(0, Math.round(Number(video.subscription_price || 0)));

  const triggerLockedUnlock = (e, targetVideo = video) => {
    if (e) e.stopPropagation();
    openPremiumUnlockModal({
      video: targetVideo,
      onUnlocked: (unlockedVid) => {
        if (targetVideo?.media_group_id && targetVideo.media_group_id !== "none") {
          setLocalUnlocked(true);
        } else if (targetVideo?.message_id) {
          setUnlockedSlideIds((prev) => {
            const next = new Set(prev);
            next.add(String(targetVideo.message_id));
            return next;
          });
          if (String(targetVideo.message_id) === String(video.message_id)) {
            setLocalUnlocked(true);
          }
        } else {
          setLocalUnlocked(true);
        }
        if (unlockedVid?.video_url) setVideoUrl(unlockedVid.video_url);
        if (onVideoClick) {
          onVideoClick(
            isAlbumRendered ? { ...unlockedVid, _albumPlaylist: albumVideos } : unlockedVid,
            e
          );
        }
      },
      onOpenCreator: (uname, opts) => {
        if (onCreatorClick) {
          onCreatorClick(uname || creatorHandle, opts || { autoSubscribe: true });
        } else {
          window.dispatchEvent(
            new CustomEvent("openCreatorProfile", {
              detail: { username: uname || creatorHandle, ...(opts || { autoSubscribe: true }) }
            })
          );
        }
      }
    });
  };

  useEffect(() => {
    if (isAlbum && video.media_group_id && video.media_group_id !== 'none' && albumVideos.length <= 1) {
      let isMounted = true;
      fetch(`${APP_CONFIG.apiUrl}/api/group?media_group_id=${encodeURIComponent(video.media_group_id)}`, {
        headers: getAuthAndViewerHeaders()
      })
        .then(res => res.ok ? res.json() : [])
        .then(groupItems => {
          if (isMounted && Array.isArray(groupItems) && groupItems.length > 0) {
            setAlbumVideos(groupItems);
          }
        })
        .catch(err => console.error("Failed to load album videos in FeedPost", err));
      return () => { isMounted = false; };
    }
  }, [isAlbum, video.media_group_id, albumVideos.length]);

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

  const updateCarouselMetrics = useCallback(() => {
    const track = carouselRef.current;
    if (!track) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const hasOverflow = maxScroll > 8;
    const canLeft = hasOverflow && track.scrollLeft > 8;
    const canRight = hasOverflow && track.scrollLeft < maxScroll - 8;
    const trackWidth = track.clientWidth || 0;
    setCarouselMetrics((prev) =>
      prev.canLeft === canLeft &&
      prev.canRight === canRight &&
      prev.hasOverflow === hasOverflow &&
      Math.abs(prev.trackWidth - trackWidth) < 2
        ? prev
        : { canLeft, canRight, hasOverflow, trackWidth }
    );
  }, []);

  useEffect(() => {
    if (!isAlbumRendered) return;
    const track = carouselRef.current;
    if (!track) return;
    updateCarouselMetrics();
    const raf = requestAnimationFrame(updateCarouselMetrics);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateCarouselMetrics);
      ro.observe(track);
    }
    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
    };
  }, [isAlbumRendered, albumVideos.length, updateCarouselMetrics]);

  const handleCarouselScroll = (e) => {
    const track = e.currentTarget;
    updateCarouselMetrics();
    if (track && track.children) {
      const scrollLeft = track.scrollLeft;
      let closestIdx = 0;
      let minDiff = Infinity;
      for (let i = 0; i < track.children.length; i++) {
        const child = track.children[i];
        const diff = Math.abs(child.offsetLeft - track.offsetLeft - scrollLeft);
        if (diff < minDiff) {
          minDiff = diff;
          closestIdx = i;
        }
      }
      if (closestIdx !== activeSlide) {
        setActiveSlide(closestIdx);
      }
    }
  };

  const scrollToSlide = (index) => {
    if (!carouselRef.current || !carouselRef.current.children) return;
    const target = Math.max(0, Math.min(albumVideos.length - 1, index));
    const child = carouselRef.current.children[target];
    if (child) {
      carouselRef.current.scrollTo({
        left: child.offsetLeft - carouselRef.current.offsetLeft,
        behavior: "smooth"
      });
      setActiveSlide(target);
    }
  };

  const scrollByCards = (direction) => {
    scrollToSlide(activeSlide + direction);
  };

  const containerRef = useRef(null);
  const feedVideoSlotRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const videoListenersCleanupRef = useRef(null);
  const isLoanedToFullscreenRef = useRef(false);
  const [isLoanedToFullscreen, setIsLoanedToFullscreen] = useState(false);
  const [hasLiveReturnedVideo, setHasLiveReturnedVideo] = useState(false);
  const [isSyncingReturnFrame, setIsSyncingReturnFrame] = useState(false);
  const justReturnedFromFullscreenRef = useRef(false);
  const returnSettleTimerRef = useRef(null);
  const syncReturnTimeoutRef = useRef(null);
  const suppressResetOnReturnRef = useRef(false);
  const feedCandidateIdRef = useRef(`fp_${++nextFeedCandidateSeq}`);
  const isPlayingRef = useRef(isPlaying);
  const isAnyModalOpenRef = useRef(isAnyModalOpen);
  const isEligibleRef = useRef(false);

  useEffect(() => {
    return () => {
      if (returnSettleTimerRef.current) clearTimeout(returnSettleTimerRef.current);
      if (syncReturnTimeoutRef.current) clearTimeout(syncReturnTimeoutRef.current);
    };
  }, []);

  isEligibleRef.current = Boolean(shouldAutoplayFeed && activeSlideUnlocked && !isAnyModalOpen);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    isAnyModalOpenRef.current = isAnyModalOpen;
    if (isAnyModalOpen) {
      if (!isLoanedToFullscreenRef.current && !justReturnedFromFullscreenRef.current) {
        pauseMediaElement(videoRef.current);
      }
      if (currentActiveFeedId === feedCandidateIdRef.current && !justReturnedFromFullscreenRef.current) {
        currentActiveFeedId = null;
      }
      if (isPlaying && !justReturnedFromFullscreenRef.current) {
        isPlayingRef.current = false;
        setIsPlaying(false);
      }
    }
  }, [isPlaying, isAnyModalOpen]);

  useEffect(() => {
    if (justReturnedFromFullscreenRef.current) return;
    scheduleFeedPlayEval(true);
  }, [shouldAutoplayFeed, activeSlideUnlocked, isAnyModalOpen, isAlbumRendered, activeSlide]);

  const activeAlbumThumbUrl = isAlbumRendered
    ? (albumThumbOverrides[activeSlide] || resolveVideoThumbUrl(activeTargetItem))
    : null;
  const thumbnailReady = isAlbumRendered
    ? Boolean(albumSlidesLoaded[activeSlide] || (activeAlbumThumbUrl && loadedThumbnailsCache.has(activeAlbumThumbUrl)))
    : (!thumbSrc || imgLoaded);
  const canAttachVideoStream = Boolean(
    isPlaying &&
    !isAnyModalOpen &&
    shouldAutoplayFeed &&
    activeSlideUnlocked &&
    activeVideoUrl &&
    (thumbnailReady || streamDelayElapsed)
  );
  const showLiveFeedVideo = Boolean(
    !isSyncingReturnFrame && (hasLiveReturnedVideo || (canAttachVideoStream && videoFrameReady))
  );
  const hideStaleThumbForHandoff = Boolean(
    isLoanedToFullscreen || hasLiveReturnedVideo || isSyncingReturnFrame
  );

  // If playing in viewport and thumbnail takes too long, allow video stream after 900ms fallback
  useEffect(() => {
    if (!isPlaying || isAnyModalOpen || !shouldAutoplayFeed || !activeSlideUnlocked || thumbnailReady) {
      setStreamDelayElapsed(false);
      return;
    }
    const timer = setTimeout(() => setStreamDelayElapsed(true), 900);
    return () => clearTimeout(timer);
  }, [isPlaying, isAnyModalOpen, shouldAutoplayFeed, activeSlideUnlocked, thumbnailReady]);

  useEffect(() => {
    if (!canAttachVideoStream && !justReturnedFromFullscreenRef.current && !isLoanedToFullscreenRef.current) {
      setVideoFrameReady(false);
    }
  }, [canAttachVideoStream]);

  // Pre-seek non-adopted FeedPost videos while FullscreenPlayer is exiting so returning never flashes frame 0
  useEffect(() => {
    const targetMsgId = activeTargetItem?.message_id ?? video?.message_id;
    if (!targetMsgId) return;
    const handleFullscreenReturning = (ev) => {
      const detail = ev?.detail;
      if (!detail || String(detail.messageId) !== String(targetMsgId)) return;
      if (detail.isAdopted || isLoanedToFullscreenRef.current) return;
      const targetTime = Number(detail.currentTime || 0);
      if (!Number.isFinite(targetTime) || targetTime <= 0.25) return;

      recoveryResumeTimeRef.current = targetTime;
      suppressResetOnReturnRef.current = true;
      setIsSyncingReturnFrame(true);
      if (syncReturnTimeoutRef.current) clearTimeout(syncReturnTimeoutRef.current);

      const finishSync = () => {
        if (syncReturnTimeoutRef.current) {
          clearTimeout(syncReturnTimeoutRef.current);
          syncReturnTimeoutRef.current = null;
        }
        setVideoFrameReady(true);
        setIsSyncingReturnFrame(false);
        setTimeout(() => {
          suppressResetOnReturnRef.current = false;
        }, 280);
      };

      const el = videoRef.current;
      if (el && (el.currentSrc || el.getAttribute("src"))) {
        const dur = Number(el.duration || detail.duration || 0);
        const clamped = dur > 0 ? Math.min(targetTime, Math.max(0.1, dur - 0.25)) : targetTime;
        if (Math.abs((el.currentTime || 0) - clamped) <= 0.4 && el.readyState >= 2) {
          finishSync();
          return;
        }
        const onSeekedOnce = () => {
          el.removeEventListener("seeked", onSeekedOnce);
          el.removeEventListener("loadeddata", onSeekedOnce);
          finishSync();
        };
        el.addEventListener("seeked", onSeekedOnce, { once: true });
        el.addEventListener("loadeddata", onSeekedOnce, { once: true });
        try {
          if (el.readyState >= 1) {
            el.currentTime = clamped;
          }
        } catch (_) {}
      }

      syncReturnTimeoutRef.current = setTimeout(finishSync, 340);
    };

    window.addEventListener("fullscreenVideoReturning", handleFullscreenReturning);
    return () => window.removeEventListener("fullscreenVideoReturning", handleFullscreenReturning);
  }, [activeTargetItem?.message_id, video?.message_id]);

  useEffect(() => {
    if (!isPlaying) return;
    if (
      video.is_liked !== undefined &&
      video.is_saved !== undefined &&
      video.is_reposted !== undefined
    ) {
      return;
    }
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
    })
    .catch(err => console.error("Failed to fetch interaction state", err));
  }, [isPlaying, video.message_id, video.is_liked, video.is_saved, video.is_reposted]);

  // Sync videoUrl whenever the active video (or active album slide) changes
  useEffect(() => {
    setFallbackVideoUrl(null);
    setVideoFrameReady(false);
    setVideoUrl(activeTargetItem?.video_url || null);
  }, [activeTargetItem?.message_id, activeTargetItem?.video_url]);

  // Two-stage observer: resolve legacy stream JSON near viewport; coordinate strictly one active playing FeedPost
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const candId = feedCandidateIdRef.current;
    let isInViewport = false;
    ensureGlobalFeedListeners();
    feedPlayCandidates.set(candId, {
      id: candId,
      getContainerEl: () => containerRef.current,
      isInViewport: () => isInViewport,
      isEligible: () => isEligibleRef.current,
      onActiveChange: (active) => {
        isPlayingRef.current = active;
        if (!active && videoRef.current) {
          try {
            videoRef.current.pause();
          } catch {
            // Ignore pause interruption
          }
        }
        setIsPlaying((prev) => (prev === active ? prev : active));
      }
    });

    const nearObserver = new IntersectionObserver(
      ([entry]) => setIsNear(entry.isIntersecting),
      { rootMargin: "950px 0px", threshold: 0.01 }
    );
    const playObserver = new IntersectionObserver(
      ([entry]) => {
        isInViewport = Boolean(entry.isIntersecting);
        if (isInViewport && video?.message_id) {
          recordCardImpression(video.message_id, "explore", video.category || "general");
        }
      },
      { threshold: 0, rootMargin: "120px 0px" }
    );

    nearObserver.observe(el);
    playObserver.observe(el);
    scheduleFeedPlayEval(false);

    const currentVideoEl = videoRef.current;
    return () => {
      feedPlayCandidates.delete(candId);
      if (currentActiveFeedId === candId) {
        currentActiveFeedId = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      pauseMediaElement(currentVideoEl, { detach: true });
      nearObserver.disconnect();
      playObserver.disconnect();
      cleanupGlobalFeedListenersIfEmpty();
    };
  }, [isAlbumRendered, video.message_id]);

  useEffect(() => {
    let cancelled = false;

    if (!shouldAutoplayFeed) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.removeAttribute("src");
          videoRef.current.load();
        } catch (_) {}
      }
      return;
    }

    if ((isNear || isPlaying) && activeSlideUnlocked) {
      const targetUrl = activeTargetItem?.video_url;
      if (targetUrl) {
        if (videoUrl !== targetUrl) {
          setVideoUrl(targetUrl);
        }
        return;
      }
      if (!videoUrl && activeTargetItem?.chat_id && activeTargetItem?.message_id) {
        const token = localStorage.getItem("token");
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(activeTargetItem.chat_id)}&message_id=${encodeURIComponent(activeTargetItem.message_id)}&noview=1`, { headers })
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (!cancelled && data?.video_url) {
              setVideoUrl(data.video_url);
            }
          })
          .catch(() => {});
      }
    } else if (!isNear && !isPlaying) {
      if (isLoanedToFullscreenRef.current) return () => { cancelled = true; };
      // Offscreen memory & decoder cleanup only when scrolled well past (>500px)
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
      if (!activeTargetItem?.video_url) {
        setVideoUrl(null);
      }
    }

    return () => { cancelled = true; };
  }, [isNear, isPlaying, activeSlideUnlocked, shouldAutoplayFeed, activeTargetItem?.chat_id, activeTargetItem?.message_id, activeTargetItem?.video_url, videoUrl]);

  const activeTargetItemRef = useRef(activeTargetItem);
  activeTargetItemRef.current = activeTargetItem;

  const styleFeedVideoElement = (el, albumMode) => {
    if (!el) return;
    el.style.width = "100%";
    el.style.height = "100%";
    el.style.maxHeight = albumMode ? "" : "560px";
    el.style.objectFit = "cover";
    el.style.objectPosition = "center";
    el.style.borderRadius = "inherit";
    el.style.display = "block";
    el.style.transform = "none";
    el.style.opacity = "1";
    el.style.userSelect = "none";
    el.style.webkitUserSelect = "none";
    el.style.webkitTouchCallout = "none";
  };

  const detachFeedVideoListeners = () => {
    if (videoListenersCleanupRef.current) {
      try { videoListenersCleanupRef.current(); } catch (_) {}
      videoListenersCleanupRef.current = null;
    }
  };

  const clearFeedStallTimer = () => {
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const attachFeedVideoListeners = (el) => {
    detachFeedVideoListeners();
    clearFeedStallTimer();
    if (!el) return;
    const onLoadedMeta = (ev) => {
      const targetResume = Number(recoveryResumeTimeRef.current || 0);
      if (targetResume > 0.25 && Number.isFinite(el.duration) && targetResume < Math.max(0.5, el.duration - 0.35)) {
        recoveryResumeTimeRef.current = 0;
        try { el.currentTime = targetResume; } catch (_) {}
      }
      handleMediaLoad(ev, activeTargetItemRef.current);
    };
    const onLoadedData = () => {
      clearFeedStallTimer();
      setVideoFrameReady(true);
    };
    const onPlaying = () => {
      clearFeedStallTimer();
      setVideoFrameReady(true);
    };
    const onPauseOrEnd = () => clearFeedStallTimer();
    const onWaiting = () => {
      clearFeedStallTimer();
      if (
        el.paused ||
        el.ended ||
        isLoanedToFullscreenRef.current ||
        isAnyModalOpenRef.current ||
        (typeof document !== "undefined" && document.hidden)
      ) {
        return;
      }
      stallTimerRef.current = setTimeout(async () => {
        const liveEl = videoRef.current;
        if (
          !liveEl ||
          liveEl !== el ||
          liveEl.paused ||
          liveEl.ended ||
          liveEl.readyState >= 3 ||
          isLoanedToFullscreenRef.current ||
          isAnyModalOpenRef.current ||
          (typeof document !== "undefined" && document.hidden)
        ) {
          return;
        }
        const targetItem = activeTargetItemRef.current || video;
        const curSrc = liveEl.currentSrc || liveEl.getAttribute?.("src") || fallbackVideoUrl || videoUrl || "";
        const curPos = Number(liveEl.currentTime || 0);
        const recovered = await recoverMediaElementWithR2Fallback({
          element: liveEl,
          currentUrl: curSrc,
          chatId: targetItem?.chat_id || video?.chat_id,
          messageId: targetItem?.message_id || video?.message_id,
          forceRefresh: stallRecoveryCountRef.current > 0,
          reason: "stall",
          onRecovered: (signedUrl) => {
            if (curPos > 0.25) recoveryResumeTimeRef.current = curPos;
            setFallbackVideoUrl(signedUrl);
          },
        });
        if (recovered) return;
        if (stallRecoveryCountRef.current < 1 && curSrc && !isSignedR2Url(curSrc)) {
          stallRecoveryCountRef.current += 1;
          if (curPos > 0.25) recoveryResumeTimeRef.current = curPos;
          try {
            const cleanUrl = curSrc.replace(/([?&])_retry=\d+/g, "");
            const retrySep = cleanUrl.includes("?") ? "&" : "?";
            liveEl.src = `${cleanUrl}${retrySep}_retry=${Date.now()}`;
            liveEl.load();
            if (isPlayingRef.current && !isAnyModalOpenRef.current && !document.hidden) {
              safePlay(liveEl);
            }
          } catch (_) {}
        }
      }, 5500);
    };
    const onErr = (ev) => {
      clearFeedStallTimer();
      handleFeedVideoError(ev, isAlbum ? "FeedPostAlbum" : "FeedPost", activeTargetItemRef.current);
    };
    const onCtx = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    const onDrag = (ev) => ev.preventDefault();

    el.addEventListener("loadedmetadata", onLoadedMeta);
    el.addEventListener("loadeddata", onLoadedData);
    el.addEventListener("playing", onPlaying);
    el.addEventListener("waiting", onWaiting);
    el.addEventListener("pause", onPauseOrEnd);
    el.addEventListener("ended", onPauseOrEnd);
    el.addEventListener("error", onErr);
    el.addEventListener("contextmenu", onCtx);
    el.addEventListener("dragstart", onDrag);

    videoListenersCleanupRef.current = () => {
      clearFeedStallTimer();
      el.removeEventListener("loadedmetadata", onLoadedMeta);
      el.removeEventListener("loadeddata", onLoadedData);
      el.removeEventListener("playing", onPlaying);
      el.removeEventListener("waiting", onWaiting);
      el.removeEventListener("pause", onPauseOrEnd);
      el.removeEventListener("ended", onPauseOrEnd);
      el.removeEventListener("error", onErr);
      el.removeEventListener("contextmenu", onCtx);
      el.removeEventListener("dragstart", onDrag);
    };
  };

  // Mount & manage unmanaged <video> inside feedVideoSlotRef so FullscreenPlayer can adopt & return it seamlessly
  useEffect(() => {
    const slot = feedVideoSlotRef.current;
    if (!activeSlideUnlocked || !shouldAutoplayFeed || !slot) {
      if (!isLoanedToFullscreenRef.current) {
        detachFeedVideoListeners();
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
        if (videoRef.current) {
          pauseMediaElement(videoRef.current, { detach: true });
          if (videoRef.current.parentElement === slot) {
            try { slot.removeChild(videoRef.current); } catch (_) {}
          }
          videoRef.current = null;
        }
      }
      return;
    }

    if (isLoanedToFullscreenRef.current) {
      return;
    }

    let el = videoRef.current;
    if (!el) {
      el = document.createElement("video");
      el.referrerPolicy = "no-referrer-when-downgrade";
      el.muted = Boolean(isMutedRef.current);
      el.loop = true;
      el.playsInline = true;
      el.disablePictureInPicture = true;
      el.disableRemotePlayback = true;
      el.setAttribute("playsinline", "");
      el.setAttribute("webkit-playsinline", "");
      el.setAttribute("controlsList", "nodownload noplaybackrate noremoteplayback");
      styleFeedVideoElement(el, isAlbumRendered);
      slot.appendChild(el);
      videoRef.current = el;
      attachFeedVideoListeners(el);
    } else {
      styleFeedVideoElement(el, isAlbumRendered);
      if (el.parentElement !== slot) {
        slot.appendChild(el);
      }
      if (!videoListenersCleanupRef.current) {
        attachFeedVideoListeners(el);
      }
    }

    return () => {
      if (isLoanedToFullscreenRef.current) return;
      detachFeedVideoListeners();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (videoRef.current) {
        const currentEl = videoRef.current;
        pauseMediaElement(currentEl, { detach: true });
        if (currentEl.parentElement) {
          try { currentEl.parentElement.removeChild(currentEl); } catch (_) {}
        }
        videoRef.current = null;
      }
    };
  }, [activeSlideUnlocked, shouldAutoplayFeed, isAlbumRendered, activeSlide, activeTargetItem?.message_id]);

  // Attach HLS or video src only when actively playing & thumbnail already loaded (avoids competing with thumbnail JPEGs)
  useEffect(() => {
    if (isLoanedToFullscreenRef.current) return;
    const el = videoRef.current;
    if (el) {
      el.preload = (canAttachVideoStream || justReturnedFromFullscreenRef.current) ? "auto" : "none";
      el.muted = Boolean(isMutedRef.current);
    }
    if (!el || !canAttachVideoStream) {
      if (justReturnedFromFullscreenRef.current) return;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (el && !isNear && el.getAttribute("src")) {
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
        } catch (_) {}
      }
      return;
    }

    // Preserve already-decoded live <video> / Hls stream returned from FullscreenPlayer without resetting frame 0
    if (
      justReturnedFromFullscreenRef.current &&
      el.readyState >= 2 &&
      (el.currentSrc || el.getAttribute("src") || hlsRef.current)
    ) {
      if (isPlayingRef.current && !isAnyModalOpenRef.current && !document.hidden && el.paused) {
        el.muted = Boolean(isMutedRef.current);
        safePlay(el);
      }
      return () => {
        if (isLoanedToFullscreenRef.current || justReturnedFromFullscreenRef.current) return;
      };
    }

    if (activeVideoUrl.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
      if (hlsRef.current && hlsRef.current.media === el && hlsRef.current.url === activeVideoUrl) {
        if (isPlayingRef.current && !isAnyModalOpenRef.current && !document.hidden && el.paused) {
          el.muted = Boolean(isMutedRef.current);
          safePlay(el);
        }
        return () => {
          if (isLoanedToFullscreenRef.current || justReturnedFromFullscreenRef.current) return;
        };
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      const hls = new window.Hls({ 
        startLevel: 1,
        capLevelToPlayerSize: true 
      }); 
      hlsRef.current = hls;
      hls.loadSource(activeVideoUrl);
      hls.attachMedia(el);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (isPlayingRef.current && !isAnyModalOpenRef.current && !document.hidden && videoRef.current) {
          videoRef.current.muted = Boolean(isMutedRef.current);
          safePlay(videoRef.current);
        }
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
              hlsRef.current = null;
              break;
          }
        }
      });
    } else {
      const liveCurSrc = el.currentSrc || el.getAttribute("src") || "";
      const keepExistingLiveSrc = Boolean(
        el.readyState >= 2 &&
        liveCurSrc &&
        (liveCurSrc === activeVideoUrl || isSignedR2Url(liveCurSrc))
      );
      if (!keepExistingLiveSrc && el.src !== activeVideoUrl) {
        el.src = activeVideoUrl;
      }
      const handleCanPlay = () => {
        const targetResume = Number(recoveryResumeTimeRef.current || 0);
        if (
          targetResume > 0.25 &&
          videoRef.current &&
          Number.isFinite(videoRef.current.duration) &&
          targetResume < Math.max(0.5, videoRef.current.duration - 0.35) &&
          Math.abs(videoRef.current.currentTime - targetResume) > 1.0
        ) {
          recoveryResumeTimeRef.current = 0;
          try { videoRef.current.currentTime = targetResume; } catch (_) {}
        }
        if (isPlayingRef.current && !isAnyModalOpenRef.current && !document.hidden && videoRef.current) {
          videoRef.current.muted = Boolean(isMutedRef.current);
          safePlay(videoRef.current);
        }
      };
      el.addEventListener('canplay', handleCanPlay, { once: true });
      if (isPlayingRef.current && !isAnyModalOpenRef.current && !document.hidden) {
        el.muted = Boolean(isMutedRef.current);
        safePlay(el);
      }
      return () => {
        el.removeEventListener('canplay', handleCanPlay);
      };
    }

    return () => {
      if (isLoanedToFullscreenRef.current || justReturnedFromFullscreenRef.current) return;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeVideoUrl, canAttachVideoStream, isNear]);

  // Control playback & feed dwell watch telemetry
  useEffect(() => {
    if (isLoanedToFullscreenRef.current) return;
    const el = videoRef.current;
    if (!el || !activeVideoUrl || !shouldAutoplayFeed) return;

    if (isPlaying && !isAnyModalOpen && !document.hidden && canAttachVideoStream) {
      suppressResetOnReturnRef.current = false;
      wasPlayingForMuteRef.current = true;
      el.muted = Boolean(isMutedRef.current);
      if (!playStartedAtRef.current) {
        playStartedAtRef.current = Date.now();
        trackEvent("video_play", {
          target_type: "video",
          target_id: String(video.message_id),
          category: video.category || "general",
          metadata: {
            surface: "explore",
            storage_node: resolveStorageNode(activeVideoUrl || video),
            ...getNetworkContext(),
          },
          dedupMs: 5000
        });
      }
      if (el.paused) {
        const playPromise = el.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {});
        }
      }
    } else {
      if (justReturnedFromFullscreenRef.current && !document.hidden) {
        return;
      }
      el.pause();
      if (wasPlayingForMuteRef.current && !isAnyModalOpen && !suppressResetOnReturnRef.current) {
        wasPlayingForMuteRef.current = false;
        el.muted = true;
        isMutedRef.current = true;
        setIsMuted(true);
      }
      if (playStartedAtRef.current) {
        const delta = (Date.now() - playStartedAtRef.current) / 1000;
        playStartedAtRef.current = null;
        if (delta > 0) accumulatedWatchRef.current += delta;
      }
      if (!isPlaying && accumulatedWatchRef.current >= 1.2) {
        const watchedSec = accumulatedWatchRef.current;
        const pos = Number(el.currentTime || 0);
        const dur = Number(el.duration || detectedDuration || video.duration || 0);
        accumulatedWatchRef.current = 0;
        reportWatchProgress({
          message_id: video.message_id,
          chat_id: video.chat_id,
          watch_seconds: watchedSec,
          duration_seconds: dur,
          last_position_seconds: pos
        });
        if (dur > 6 && pos / dur < 0.22 && watchedSec < 3.5) {
          trackEvent("video_skip", {
            target_type: "video",
            target_id: String(video.message_id),
            category: video.category || "general",
            duration_ms: Math.round(watchedSec * 1000),
            metadata: { surface: "feed" }
          });
        } else if (dur > 0 && pos / dur >= 0.85) {
          trackEvent("video_complete", {
            target_type: "video",
            target_id: String(video.message_id),
            category: video.category || "general",
            duration_ms: Math.round(watchedSec * 1000),
            metadata: { surface: "feed" }
          });
        }
      }
      if (!isPlaying && !isAnyModalOpen && !suppressResetOnReturnRef.current) {
        try {
          el.currentTime = 0;
        } catch (e) {}
      }
    }
  }, [isPlaying, isAnyModalOpen, canAttachVideoStream, activeVideoUrl, shouldAutoplayFeed, video.message_id, video.chat_id, video.duration, detectedDuration]);

  const openFeedVideoFullscreen = (targetItem, e, includeLiveTime = true) => {
    if (!onVideoClick) return;
    const el = videoRef.current;
    const livePos =
      includeLiveTime && el
        ? Number(el.currentTime || 0)
        : 0;

    const nw = Number(el?.videoWidth || targetItem?._naturalWidth || thumbImgRef.current?.naturalWidth || 0);
    const nh = Number(el?.videoHeight || targetItem?._naturalHeight || thumbImgRef.current?.naturalHeight || 0);
    if (nw > 0 && nh > 0) {
      cacheVideoDimensions(targetItem, nw, nh);
    }

    let handoffId = null;
    const canAdoptLive = Boolean(
      includeLiveTime &&
      el &&
      el.readyState >= 2 &&
      (el.currentSrc || el.src) &&
      !isLoanedToFullscreenRef.current
    );

    if (canAdoptLive) {
      const boxEl = feedVideoSlotRef.current || containerRef.current || el;
      const sourceRect = boxEl?.getBoundingClientRect ? boxEl.getBoundingClientRect() : null;
      detachFeedVideoListeners();
      isLoanedToFullscreenRef.current = true;
      setIsLoanedToFullscreen(true);
      videoRef.current = null;
      const loanedHls = hlsRef.current;
      hlsRef.current = null;

      handoffId = createFeedMediaHandoff({
        messageId: targetItem?.message_id ?? targetItem?.id,
        videoEl: el,
        hlsInstance: loanedHls,
        videoUrl: activeVideoUrl || targetItem?.video_url,
        sourceRect,
        getReturnRect: () => {
          const liveBox = feedVideoSlotRef.current || containerRef.current;
          if (!liveBox || !liveBox.isConnected) return null;
          return liveBox.getBoundingClientRect();
        },
        getReturnRadii: () => {
          const liveBox = feedVideoSlotRef.current || containerRef.current;
          if (!liveBox || !liveBox.isConnected || typeof window === "undefined") {
            return [8, 8, 8, 8];
          }
          const cs = window.getComputedStyle(liveBox);
          return [
            parseFloat(cs.borderTopLeftRadius) || 0,
            parseFloat(cs.borderTopRightRadius) || 0,
            parseFloat(cs.borderBottomRightRadius) || 0,
            parseFloat(cs.borderBottomLeftRadius) || 0,
          ];
        },
        getReturnMuted: () => Boolean(isMutedRef.current),
        dims: nw > 0 && nh > 0 ? { width: nw, height: nh } : null,
        onReturnToFeed: (returnedEl, returnedHls, returnMeta = {}) => {
          if (returnSettleTimerRef.current) {
            clearTimeout(returnSettleTimerRef.current);
            returnSettleTimerRef.current = null;
          }
          isLoanedToFullscreenRef.current = false;
          if (!returnedEl) {
            setIsLoanedToFullscreen(false);
            return;
          }
          const returnSlot = feedVideoSlotRef.current;
          if (returnSlot && returnSlot.isConnected) {
            const shouldResume = Boolean(
              !returnMeta.aborted &&
              returnMeta.resumeInFeed !== false &&
              !document.hidden
            );
            const preservedFeedMuted = Boolean(isMutedRef.current);
            returnedEl.muted = preservedFeedMuted;
            setIsMuted(preservedFeedMuted);
            styleFeedVideoElement(returnedEl, isAlbumRendered);
            returnedEl.preload = "auto";
            if (returnedEl.parentElement !== returnSlot) {
              returnSlot.appendChild(returnedEl);
            }
            videoRef.current = returnedEl;
            hlsRef.current = returnedHls || null;
            attachFeedVideoListeners(returnedEl);

            if (shouldResume) {
              suppressResetOnReturnRef.current = true;
              justReturnedFromFullscreenRef.current = true;
              // Synchronous DOM lock BEFORE browser paint so zero thumbnail or opacity fade flashes
              returnSlot.style.transition = "none";
              returnSlot.style.opacity = "1";
              returnSlot.style.pointerEvents = "auto";

              claimActiveFeedPost(feedCandidateIdRef.current);
              setVideoFrameReady(true);
              setHasLiveReturnedVideo(true);
              setIsLoanedToFullscreen(false);

              if (returnMeta.wasPlaying !== false) {
                if (returnedEl.paused) {
                  safePlay(returnedEl);
                }
              } else {
                try { returnedEl.pause(); } catch (_) {}
              }

              returnSettleTimerRef.current = setTimeout(() => {
                returnSettleTimerRef.current = null;
                justReturnedFromFullscreenRef.current = false;
                suppressResetOnReturnRef.current = false;
                setHasLiveReturnedVideo(false);
                if (isAnyModalOpenRef.current && videoRef.current === returnedEl) {
                  pauseMediaElement(returnedEl);
                }
              }, 320);
            } else {
              try { returnedEl.pause(); } catch (_) {}
              justReturnedFromFullscreenRef.current = false;
              suppressResetOnReturnRef.current = false;
              setHasLiveReturnedVideo(false);
              setIsLoanedToFullscreen(false);
              if (returnedEl.readyState >= 2) {
                setVideoFrameReady(true);
              }
            }
            return;
          }
          setIsLoanedToFullscreen(false);
          setHasLiveReturnedVideo(false);
          try { if (returnedHls) returnedHls.destroy(); } catch (_) {}
          pauseMediaElement(returnedEl, { detach: true });
        },
      });
    }

    onVideoClick(
      {
        ...targetItem,
        ...(nw > 0 && nh > 0 ? { _naturalWidth: nw, _naturalHeight: nh } : {}),
        video_url: includeLiveTime ? (activeVideoUrl || targetItem.video_url) : targetItem.video_url,
        initial_playback_time: Number.isFinite(livePos) && livePos > 0.25 ? livePos : 0,
        ...(handoffId ? { handoff_id: handoffId } : {}),
      },
      e
    );
  };

  const handleToggleFeedMute = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (isMutedRef.current) {
      const token = localStorage.getItem("token");
      if (!token) {
        promptLogin("unmute");
        return;
      }
    }
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    const el = videoRef.current;
    if (el) {
      el.muted = nextMuted;
      if (!nextMuted && el.paused && activeSlideUnlocked && !isAnyModalOpenRef.current) {
        safePlay(el);
      }
    }
    trackEvent("video_audio_toggle", {
      event_category: "playback",
      target_type: "video",
      target_id: String(video.message_id),
      value_num: nextMuted ? 0 : 1,
      metadata: { surface: "explore" }
    });
  };

  const renderFeedMuteBtn = (extraStyle = {}) => (
    <button
      type="button"
      className="nhm-tactile no-pop no-ad"
      data-no-pop="true"
      data-no-ad="true"
      onClick={handleToggleFeedMute}
      aria-label={isMuted ? "Unmute video" : "Mute video"}
      title={isMuted ? "Unmute" : "Mute"}
      style={{
        position: "absolute",
        right: "10px",
        bottom: "10px",
        zIndex: 15,
        width: "34px",
        height: "34px",
        borderRadius: "9999px",
        background: "rgba(9, 9, 11, 0.42)",
        border: "none",
        outline: "none",
        color: "#f4f4f5",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        padding: 0,
        boxShadow: "none",
        touchAction: "manipulation",
        WebkitTapHighlightColor: "transparent",
        ...extraStyle
      }}
    >
      {isMuted ? (
        <VolumeOff size={16} strokeWidth={2.1} color="#f4f4f5" style={{ filter: "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.5))" }} />
      ) : (
        <Volume2 size={16} strokeWidth={2.1} color="#f4f4f5" style={{ filter: "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.5))" }} />
      )}
    </button>
  );

  const handleFeedVideoError = async (e, componentName, targetItem = video) => {
    const videoEl = e.currentTarget;
    const errCode = videoEl?.error?.code;
    const currentSrc = videoEl?.currentSrc || videoEl?.getAttribute?.("src") || "";
    if (!currentSrc || Number(errCode) === 1) return;

    const curPos = Number(videoEl.currentTime || 0);
    const recovered = await recoverMediaElementWithR2Fallback({
      element: videoEl,
      currentUrl: currentSrc,
      chatId: targetItem?.chat_id || video?.chat_id,
      messageId: targetItem?.message_id || video?.message_id,
      errCode,
      reason: "error",
      onRecovered: (signedUrl) => {
        if (curPos > 0.25) recoveryResumeTimeRef.current = curPos;
        setFallbackVideoUrl(signedUrl);
      },
    });
    if (recovered) return;

    reportPlaybackError({
      component: componentName,
      targetType: "video",
      targetId: targetItem?.message_id || video?.message_id,
      category: video?.category,
      videoEl,
    });
  };

  const handleLike = async (e) => {
    e.stopPropagation();
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("like");

    const nextLiked = !isLiked;
    setIsLiked(nextLiked);
    setLikesCount(prev => isLiked ? Math.max(0, prev - 1) : prev + 1);
    if (nextLiked) {
      setLikePopping(true);
      setTimeout(() => setLikePopping(false), 380);
    }

    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/interactions/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message_id: video.message_id })
      });
    } catch (err) {}
  };

  const handleSave = async (e) => {
    e.stopPropagation();
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("save");

    const nextSaved = !isSaved;
    setIsSaved(nextSaved);
    setSavesCount(prev => isSaved ? Math.max(0, prev - 1) : prev + 1);
    if (nextSaved) {
      setSavePopping(true);
      setTimeout(() => setSavePopping(false), 380);
    }

    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/interactions/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message_id: video.message_id })
      });
    } catch (err) {}
  };

  const handleRepost = async (e) => {
    e.stopPropagation();
    if (isPremium) return;
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("repost");

    if (user && !user.email_verified && user.role !== "admin") {
      return promptEmailVerification({ reason: "repost", email: user.email });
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
          promptEmailVerification({ reason: "repost", email: data.email || user?.email });
        } else if (data?.error) {
          showToast(data.error, "error");
        }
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
    e.stopPropagation();
    if (isPremium) return;
    const shareUrl = `${window.location.origin}/v/${video.message_id}`;

    openShareSheet({
      url: shareUrl,
      title: video.caption || `${APP_CONFIG.appNamePrefix} ${APP_CONFIG.appNameSuffix}`,
      text: video.caption || `Watch @${getPostDisplayName(video)} on Naija Homemade`,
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
    } else {
      window.dispatchEvent(new CustomEvent("openCommentModal", { detail: { video } }));
    }
  };

  const handleMediaLoad = (e, targetVideo = video) => {
    const w = e.target.naturalWidth || e.target.videoWidth;
    const h = e.target.naturalHeight || e.target.videoHeight;
    if (w && h) {
      const ratio = w / h;
      if (ratio >= 0.92 && ratio <= 1.08) {
        setMediaOrientation("square");
      } else if (h > w) {
        setMediaOrientation("portrait");
      } else {
        setMediaOrientation("landscape");
      }
      cacheVideoDimensions(targetVideo, w, h);
      if (thumbSrc && targetVideo === video) cacheVideoDimensions(thumbSrc, w, h);
    }
    if (e.target.duration && Number.isFinite(e.target.duration) && e.target.duration > 0) {
      setDetectedDuration(e.target.duration);
    }
  };

  const uploaderId = video.uploader_id || video.user_id || video.creator_id || (video.creator && video.creator.id);

  // 🟢 Reactive User Avatar: If current logged-in user owns this post, prefer their live avatar state
  const isPostByCurrentUser = user && (
    (uploaderId && String(user.id) === String(uploaderId)) ||
    (user.username && creatorHandle && user.username.toLowerCase().replace(/^@/, '').trim() === creatorHandle.toLowerCase().replace(/^@/, '').trim())
  );

  const rawAvatar = (isPostByCurrentUser && user?.avatar_url)
    ? user.avatar_url
    : (video.avatar_url || video.creator?.avatar_url);

  const avatarUrl = rawAvatar || (uploaderId ? `${APP_CONFIG.apiUrl}/avatar.jpg?user_id=${uploaderId}&v=2` : (creatorHandle ? `${APP_CONFIG.apiUrl}/avatar.jpg?username=${encodeURIComponent(creatorHandle)}&v=2` : '/assets/default-avatar.png'));
  const displayName = getPostDisplayName(video);
  const formattedDate = formatTwitterDate(video.created_at);
  const reposter = video.reposted_by;
  const isSelfReposted = Boolean(user && reposter && (
    (reposter.id && Number(reposter.id) === Number(user.id)) ||
    (reposter.username && user.username && String(reposter.username).toLowerCase() === String(user.username).toLowerCase())
  ));
  const reposterHandle = reposter?.username;
  const reposterLabel = reposter
    ? (isSelfReposted ? "You reposted" : `${reposter.display_name || reposterHandle || "Someone"} reposted`)
    : null;

  return (
    <div ref={isLast ? lastElementRef : null} style={{ ...postStyle, flexDirection: "column", ...(hideBottomBorder ? { borderBottom: "none" } : {}), ...(priority ? { animation: "none" } : {}) }}>
      {reposter && (
        <div
          onClick={(e) => {
            if (reposterHandle && onCreatorClick) {
              e.stopPropagation();
              onCreatorClick(reposterHandle);
            }
          }}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginLeft: "26px",
            marginBottom: "6px",
            fontSize: "13px",
            fontWeight: "700",
            color: "#71767b",
            cursor: reposterHandle && onCreatorClick ? "pointer" : "default",
            minWidth: 0
          }}
        >
          <Repeat2 size={14} strokeWidth={2.3} color="#71767b" style={{ flexShrink: 0 }} />
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {reposterLabel}
          </span>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "row", minWidth: 0 }}>
      <div style={avatarColumnStyle}>
        <StoryAvatar
          username={creatorHandle}
          avatarUrl={avatarUrl}
          displayName={displayName}
          size={40}
          borderWidth={2}
          onClick={(e) => {
            if (onCreatorClick) {
              e.stopPropagation();
              onCreatorClick(creatorHandle);
            }
          }}
        />
      </div>

      <div style={contentColumnStyle}>
        <div style={{ ...postHeaderStyle, justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0, flex: 1, overflow: "hidden", marginRight: "6px" }}>
            {/* Display Name */}
            <span 
              style={getCreatorDisplayNameStyle(creatorHandle, displayName, { 
                ...usernameStyle, 
                whiteSpace: "nowrap", 
                overflow: "hidden", 
                textOverflow: "ellipsis",
                flexShrink: 0,
                maxWidth: "160px",
                cursor: onCreatorClick ? "pointer" : "default" 
              })}
              onClick={(e) => {
                if (onCreatorClick) {
                  e.stopPropagation();
                  onCreatorClick(creatorHandle);
                }
              }}
              title={displayName}
            >
              {displayName}
            </span>

            {/* Twitter Type Verified Badge (Creators & Verified accounts only) */}
            {Boolean(video?.is_verified) && (
              <TwitterVerifiedBadge size={14.5} style={{ flexShrink: 0 }} />
            )}

            {/* Username (@handle) - Abbreviated when not enough space for date */}
            <span 
              style={{
                fontSize: "15px",
                lineHeight: "20px",
                color: "#71767b",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                flexShrink: 1,
                minWidth: 0,
                cursor: onCreatorClick ? "pointer" : "default"
              }}
              onClick={(e) => {
                if (onCreatorClick) {
                  e.stopPropagation();
                  onCreatorClick(creatorHandle);
                }
              }}
              title={`@${creatorHandle}`}
            >
              @{creatorHandle}
            </span>

            {/* Date - Preserved without truncation */}
            {formattedDate && (
              <span style={{ ...timeStyle, flexShrink: 0, whiteSpace: "nowrap" }}>
                &middot; {formattedDate}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOptionsClick) onOptionsClick(video);
            }}
            style={{
              background: "none",
              border: "none",
              color: "#71767b",
              cursor: "pointer",
              padding: "6px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "50%",
              flexShrink: 0,
              width: "40px",
              height: "40px",
              margin: "-10px -8px -10px 0",
              touchAction: "manipulation",
              transition: "background-color 0.15s ease, color 0.15s ease"
            }}
            title="More"
            aria-label="More options"
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
              e.currentTarget.style.color = "#d4d4d8";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
              e.currentTarget.style.color = "#71767b";
            }}
          >
            <MoreVertical size={20} />
          </button>
        </div>

        <p style={captionStyle}>
          {renderClickableCaption(video.caption || APP_CONFIG.defaultCaption, onCreatorClick)}
        </p>

        {/* 🟢 Album: Responsive 2-up desktop grid or smooth horizontal swipe carousel with per-slide autoplay & lock controls */}
        {isAlbumRendered ? (
          <div ref={containerRef} data-swipe-tabs-ignore="true" style={albumWrapperStyle}>
            {/* Desktop Nav Arrows (only when real horizontal overflow exists in that direction) */}
            {carouselMetrics.trackWidth >= 440 && carouselMetrics.canLeft && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollByCards(-1);
                }}
                style={{ ...carouselNavBtnStyle, left: "8px" }}
                aria-label="Previous video"
              >
                <ChevronLeft size={20} color="#f4f4f5" />
              </button>
            )}

            {carouselMetrics.trackWidth >= 440 && carouselMetrics.canRight && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollByCards(1);
                }}
                style={{ ...carouselNavBtnStyle, right: "8px" }}
                aria-label="Next video"
              >
                <ChevronRight size={20} color="#f4f4f5" />
              </button>
            )}

            {/* Horizontal Track (or equal 2-column grid on desktop for 2-clip albums) */}
            <div
              ref={carouselRef}
              className="slidable-category-tabs"
              onScroll={handleCarouselScroll}
              style={{
                ...albumRowTrackStyle,
                ...(isDesktopTwoUpAlbum
                  ? { gap: "8px", overflowX: "hidden", scrollSnapType: "none" }
                  : {})
              }}
            >
              {albumVideos.map((item, idx) => {
                const { itemIsPremium, itemIsUnlocked, itemUnlockStars } = getSlideLockState(item);
                const resolvedItemThumb = albumThumbOverrides[idx] || resolveVideoThumbUrl(item);
                const isActiveAlbumSlide = idx === activeSlide;
                const slideCardStyle = isDesktopTwoUpAlbum
                  ? {
                      ...albumVideoCardStyle,
                      flex: "1 1 0",
                      width: "auto",
                      minWidth: 0,
                      aspectRatio: "4 / 5",
                      maxHeight: "370px",
                      scrollSnapAlign: "none"
                    }
                  : carouselMetrics.trackWidth >= 440
                    ? {
                        ...albumVideoCardStyle,
                        flex: "0 0 calc((100% - 10px) / 2.12)",
                        width: "calc((100% - 10px) / 2.12)",
                        maxHeight: "370px"
                      }
                    : albumVideoCardStyle;

                return (
                  <div
                    key={item.message_id || item.id || idx}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!itemIsUnlocked) {
                        triggerLockedUnlock(e, item);
                        return;
                      }
                      openFeedVideoFullscreen(
                        {
                          ...item,
                          video_url: isActiveAlbumSlide ? (activeVideoUrl || item.video_url) : item.video_url,
                          _albumPlaylist: albumVideos
                        },
                        e,
                        isActiveAlbumSlide
                      );
                    }}
                    style={slideCardStyle}
                  >
                    {/* Thumbnail (always keep crisp normalized thumbnail underneath playing video) */}
                    {!albumThumbErrors[idx] ? (
                      <img
                        src={resolvedItemThumb}
                        alt={`Video ${idx + 1} of ${albumVideos.length}`}
                        referrerPolicy="no-referrer-when-downgrade"
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                          position: "absolute",
                          inset: 0,
                          zIndex: 1,
                          borderRadius: "inherit",
                          opacity: (isActiveAlbumSlide && hideStaleThumbForHandoff) ? 0 : 1,
                          transition: (isActiveAlbumSlide && hideStaleThumbForHandoff) ? "none" : undefined
                        }}
                        loading={idx <= 2 ? "eager" : "lazy"}
                        decoding={priority && idx === 0 ? "sync" : "async"}
                        fetchPriority={priority && idx === 0 ? "high" : "auto"}
                        onLoad={(e) => {
                          if (resolvedItemThumb) loadedThumbnailsCache.add(resolvedItemThumb);
                          setAlbumSlidesLoaded((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }));
                          handleMediaLoad(e, item);
                        }}
                        onError={(e) => {
                          const failedUrl = e.currentTarget.currentSrc || e.currentTarget.getAttribute("src") || "";
                          const repairUrl = buildRepairThumbnailUrl(item, failedUrl);
                          if (repairUrl && !albumThumbOverrides[idx]) {
                            setAlbumThumbOverrides((prev) => ({ ...prev, [idx]: repairUrl }));
                            return;
                          }
                          setAlbumThumbErrors((prev) => ({ ...prev, [idx]: true }));
                          setAlbumSlidesLoaded((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }));
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          zIndex: 1,
                          borderRadius: "inherit",
                          background: "linear-gradient(180deg, #16171d 0%, #0f1014 100%)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center"
                        }}
                      >
                        <Play size={34} color="rgba(255,255,255,0.28)" fill="rgba(255,255,255,0.08)" />
                      </div>
                    )}

                    {/* Active slide live autoplay slot */}
                    {isActiveAlbumSlide && itemIsUnlocked && shouldAutoplayFeed && (
                      <div
                        ref={feedVideoSlotRef}
                        style={{
                          width: "100%",
                          height: "100%",
                          borderRadius: "inherit",
                          display: "block",
                          position: "absolute",
                          inset: 0,
                          zIndex: 2,
                          opacity: showLiveFeedVideo ? 1 : 0,
                          transition: hasLiveReturnedVideo ? "none" : "opacity 0.2s ease",
                          pointerEvents: showLiveFeedVideo ? "auto" : "none",
                          overflow: "hidden",
                          userSelect: "none",
                          WebkitUserSelect: "none",
                          WebkitTouchCallout: "none"
                        }}
                      />
                    )}

                    {/* Subtle lower edge scrim for legibility */}
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        zIndex: 3,
                        borderRadius: "inherit",
                        pointerEvents: "none",
                        background: "linear-gradient(180deg, rgba(9,9,11,0.18) 0%, transparent 28%, transparent 72%, rgba(9,9,11,0.48) 100%)"
                      }}
                    />

                    {/* Per-slide Star Unlock Badge on Top Left */}
                    {itemIsPremium && (
                      <AtelierStarUnlockTag
                        stars={itemUnlockStars}
                        unlocked={itemIsUnlocked}
                        compact
                        style={{ position: "absolute", top: "10px", left: "10px", zIndex: 11 }}
                      />
                    )}

                    {/* Clip index counter on Top Right */}
                    <div style={albumCardCounterStyle}>
                      {String(idx + 1).padStart(2, "0")} / {String(albumVideos.length).padStart(2, "0")}
                    </div>

                    {/* Unlocked Play Icon Overlay */}
                    {itemIsUnlocked && !(isActiveAlbumSlide && hideStaleThumbForHandoff) && (!isPlaying || !shouldAutoplayFeed || !isActiveAlbumSlide || !videoFrameReady || isAnyModalOpen) && (
                      <div style={{ ...playOverlayStyle, zIndex: 4, pointerEvents: "none" }}>
                        <Play size={22} fill="#f2efe9" strokeWidth={0} style={{ marginLeft: "2px" }} />
                      </div>
                    )}

                    {itemIsUnlocked && isActiveAlbumSlide && renderFeedMuteBtn()}

                    {/* Per-slide Locked Overlay */}
                    {!itemIsUnlocked && (
                      <div style={albumLockedCardOverlayStyle}>
                        <div style={albumLockCircleStyle}>
                          <Lock size={20} color="#d1d5db" strokeWidth={1.65} />
                        </div>
                        <span style={{
                          color: "#f4f4f5",
                          fontFamily: "inherit",
                          fontSize: "12.5px",
                          fontWeight: "700",
                          marginTop: "6px",
                          letterSpacing: "0.01em",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px"
                        }}>
                          <span>Unlock · {itemUnlockStars}</span>
                          <StarMark size={11} />
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Indicator Dots Below Row (only when slides actually scroll horizontally) */}
            {carouselMetrics.hasOverflow && (
              <div style={albumDotsContainerStyle}>
                {albumVideos.map((_, dotIdx) => (
                  <div
                    key={dotIdx}
                    onClick={(e) => {
                      e.stopPropagation();
                      scrollToSlide(dotIdx);
                    }}
                    style={{
                      width: dotIdx === activeSlide ? "14px" : "4px",
                      height: "3px",
                      borderRadius: "2px",
                      background: dotIdx === activeSlide ? "#d1d5db" : "rgba(255, 255, 255, 0.24)",
                      cursor: "pointer",
                      transition: "all 0.2s ease"
                    }}
                  />
                ))}
              </div>
            )}

            {/* If Any Slide Locked: Watch Album with Stars OR Subscribe below album row */}
            {firstLockedAlbumItem && (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "10px" }}>
                <button
                  type="button"
                  style={{ ...albumSubscribeBarBtnStyle, marginTop: 0 }}
                  onClick={(e) => triggerLockedUnlock(e, firstLockedAlbumItem)}
                >
                  <span>Watch Album · {unlockStars}</span>
                  <StarMark size={13} tone="mono" />
                </button>
                {creatorSubPrice > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const token = localStorage.getItem("token");
                      if (!token) {
                        promptLogin("subscribe");
                        return;
                      }
                      if (onCreatorClick) {
                        onCreatorClick(creatorHandle, { autoSubscribe: true });
                      } else {
                        window.dispatchEvent(new CustomEvent("openCreatorProfile", {
                          detail: { username: creatorHandle, autoSubscribe: true }
                        }));
                      }
                    }}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "#a1a1aa",
                      fontSize: "12px",
                      fontWeight: "600",
                      padding: "4px 8px",
                      cursor: "pointer"
                    }}
                  >
                    or Subscribe ({formatStars(creatorSubPrice)} ⭐/mo)
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Standard Single Video Post */
          <div 
            ref={containerRef} 
            style={{ 
              ...videoContainerStyle, 
              width: "100%",
              maxWidth: isPortrait ? "min(380px, 100%)" : isSquare ? "min(440px, 100%)" : "100%",
              aspectRatio: isPortrait ? "4 / 5" : isSquare ? "1 / 1" : "16 / 9",
              transition: "aspect-ratio 0.2s ease, max-width 0.2s ease"
            }} 
            onClick={(e) => {
              if (!isUnlocked) {
                triggerLockedUnlock(e, video);
                return;
              }
              openFeedVideoFullscreen(video, e, true);
            }}
          >
            {/* Shimmer skeleton placeholder before image loads */}
            {!imgLoaded && !imgError && !isPlaying && !hideStaleThumbForHandoff && (
              <div 
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "linear-gradient(110deg, #161616 8%, #242424 18%, #161616 33%)",
                  backgroundSize: "200% 100%",
                  animation: "skeleton-loading 1.5s infinite",
                  borderRadius: "inherit",
                  zIndex: 1
                }} 
              />
            )}

            {/* Clean fallback card if thumbnail is missing/unrecoverable (never show torn broken image icon) */}
            {imgError && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 2,
                  borderRadius: "inherit",
                  background: "linear-gradient(180deg, #16171d 0%, #0f1014 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                <div
                  style={{
                    width: "52px",
                    height: "52px",
                    borderRadius: "50%",
                    background: "rgba(255, 255, 255, 0.08)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center"
                  }}
                >
                  <Play size={22} color="rgba(255,255,255,0.65)" fill="rgba(255,255,255,0.22)" />
                </div>
              </div>
            )}

            {/* Permanent static thumbnail underneath */}
            {!imgError && activeThumbSrc && (
              <img 
                ref={thumbImgRef}
                src={activeThumbSrc} 
                alt="thumbnail" 
                referrerPolicy="no-referrer-when-downgrade"
                loading={priority ? "eager" : "lazy"} 
                decoding={priority ? "sync" : "async"}
                fetchPriority={priority ? "high" : "auto"}
                onLoad={(e) => {
                  loadedThumbnailsCache.add(activeThumbSrc);
                  setImgLoaded(true);
                  handleMediaLoad(e);
                }} 
                onError={(e) => {
                  const failedUrl = e.currentTarget.currentSrc || e.currentTarget.getAttribute("src") || "";
                  const repairUrl = buildRepairThumbnailUrl(video, failedUrl);
                  if (repairUrl && !thumbOverrideSrc) {
                    setThumbOverrideSrc(repairUrl);
                    return;
                  }
                  setImgError(true);
                  setImgLoaded(true);
                }}
                style={{
                  width: "100%", 
                  height: "100%", 
                  maxHeight: "560px", 
                  objectFit: "cover", 
                  borderRadius: "inherit",
                  display: "block",
                  position: "absolute",
                  inset: 0,
                  zIndex: 2,
                  opacity: hideStaleThumbForHandoff ? 0 : (imgLoaded ? 1 : 0),
                  transition: (hideStaleThumbForHandoff || priority || loadedThumbnailsCache.has(activeThumbSrc)) ? "none" : "opacity 0.16s ease-out"
                }} 
              />
            )}

            {/* Video preview layered smoothly on top of image once thumbnail & first frame are ready */}
            {isUnlocked && shouldAutoplayFeed && (
              <div
                ref={feedVideoSlotRef}
                style={{
                  width: "100%",
                  height: "100%",
                  maxHeight: "560px",
                  borderRadius: "inherit",
                  display: "block",
                  position: "absolute",
                  inset: 0,
                  zIndex: 3,
                  opacity: showLiveFeedVideo ? 1 : 0,
                  pointerEvents: showLiveFeedVideo ? "auto" : "none",
                  transition: hasLiveReturnedVideo ? "none" : "opacity 0.2s ease",
                  overflow: "hidden",
                  userSelect: "none",
                  WebkitUserSelect: "none",
                  WebkitTouchCallout: "none"
                }}
              />
            )}

            {!isUnlocked ? (
              <div style={vipLockedOverlayStyle}>
                <AtelierStarUnlockTag
                  stars={unlockStars}
                  unlocked={false}
                  showUsd
                  usdText={unlockUsdText}
                  style={{ position: "absolute", top: "10px", left: "10px", zIndex: 11 }}
                />
                <div style={vipLockCenterStyle}>
                  <div style={vipLockCircleStyle}>
                    <Lock size={23} color="#d1d5db" strokeWidth={1.75} />
                  </div>
                  <div style={{
                    color: "#f3f4f6",
                    fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
                    fontSize: "16px",
                    fontWeight: "700",
                    letterSpacing: "-0.01em",
                    textAlign: "center"
                  }}>
                    Locked VIP Release
                  </div>
                  <button
                    type="button"
                    style={vipSubscribeButtonStyle}
                    onClick={(e) => triggerLockedUnlock(e, video)}
                  >
                    <span>Watch · {unlockStars}</span>
                    <StarMark size={13} tone="mono" />
                  </button>
                  {creatorSubPrice > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const token = localStorage.getItem("token");
                        if (!token) {
                          promptLogin("subscribe");
                          return;
                        }
                        if (onCreatorClick) {
                          onCreatorClick(creatorHandle, { autoSubscribe: true });
                        } else {
                          window.dispatchEvent(new CustomEvent("openCreatorProfile", {
                            detail: { username: creatorHandle, autoSubscribe: true }
                          }));
                        }
                      }}
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "#d4d4d8",
                        fontSize: "12px",
                        fontWeight: "600",
                        padding: "2px 8px",
                        cursor: "pointer"
                      }}
                    >
                      or Subscribe ({formatStars(creatorSubPrice)} ⭐/mo)
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {!hideStaleThumbForHandoff && (!isPlaying || !shouldAutoplayFeed || isAnyModalOpen) && (
                  <div style={playOverlayStyle}>
                    <Play size={24} fill="#f2efe9" strokeWidth={0} style={{ marginLeft: "2px" }} />
                  </div>
                )}
                {isPremium && (
                  <AtelierStarUnlockTag
                    stars={unlockStars}
                    unlocked
                    style={{ position: "absolute", top: "10px", left: "10px", zIndex: 11 }}
                  />
                )}
                {renderFeedMuteBtn({ bottom: resumeRatio > 0 ? "12px" : "10px" })}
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
              </>
            )}

            {video.is_group && <div style={groupBadgeStyle}>Album</div>}
          </div>
        )}

        {!isPremium && (
          <div
            data-feed-action-bar="true"
            style={{
              ...actionBarStyle,
              maxWidth: !isAlbum ? (isPortrait ? "min(380px, 100%)" : isSquare ? "min(440px, 100%)" : "100%") : "100%",
              transition: "max-width 0.2s ease"
            }}
          >
            <div style={{ ...actionItemStyle, justifyContent: "flex-start", padding: "3px 8px 3px 0", minWidth: "auto", cursor: "default" }}>
              <Eye size={20} strokeWidth={2.25} />
              <span>{Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(video.views || 0))}</span>
            </div>
            
            <div className="nhm-tactile" style={actionItemStyle} onClick={handleCommentClick}>
              <MessageCircle size={20} strokeWidth={2.25} />
              {commentsCount > 0 && <span>{commentsCount}</span>}
            </div>

            <div
              className="nhm-tactile"
              style={{ ...actionItemStyle, color: isReposted ? "#10b981" : "#d4d4d8" }}
              onClick={handleRepost}
              aria-label="Repost"
            >
              <Repeat2
                size={20}
                strokeWidth={isReposted ? 2.5 : 2.25}
                className={repostPopping ? "nhm-icon-pop" : undefined}
              />
              {repostsCount > 0 && <span>{repostsCount}</span>}
            </div>

            <div
              className="nhm-tactile nhm-heart-btn"
              style={{ ...actionItemStyle, color: isLiked ? "#f43f5e" : "#d4d4d8" }}
              onClick={handleLike}
            >
              <Heart
                size={20}
                strokeWidth={2.25}
                fill={isLiked ? "#f43f5e" : "none"}
                className={likePopping ? "nhm-icon-pop" : undefined}
              />
              {likesCount > 0 && <span>{likesCount}</span>}
            </div>

            <div
              className="nhm-tactile"
              style={{ ...actionItemStyle, color: isSaved ? "#ffffff" : "#d4d4d8" }}
              onClick={handleSave}
            >
              <Bookmark
                size={20}
                strokeWidth={2.25}
                fill={isSaved ? "#ffffff" : "none"}
                className={savePopping ? "nhm-icon-pop" : undefined}
              />
              {savesCount > 0 && <span>{savesCount}</span>}
            </div>

            <div
              className="nhm-tactile"
              style={{ ...actionItemStyle, justifyContent: "flex-end", padding: "3px 0 3px 10px", color: "#d4d4d8" }}
              onClick={handleShare}
              aria-label="Share video"
            >
              <AtelierShareGlyph size={20} color="currentColor" />
              {sharesCount > 0 && <span>{sharesCount}</span>}
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}

export default React.memo(FeedPost, (prevProps, nextProps) => {
  return (
    prevProps.video.id === nextProps.video.id &&
    prevProps.video.message_id === nextProps.video.message_id &&
    prevProps.video.likes_count === nextProps.video.likes_count &&
    prevProps.video.comments_count === nextProps.video.comments_count &&
    prevProps.video.shares_count === nextProps.video.shares_count &&
    prevProps.video.saves_count === nextProps.video.saves_count &&
    prevProps.video.reposts_count === nextProps.video.reposts_count &&
    prevProps.video.is_reposted === nextProps.video.is_reposted &&
    prevProps.video.reposted_by?.username === nextProps.video.reposted_by?.username &&
    prevProps.isLast === nextProps.isLast &&
    prevProps.hideBottomBorder === nextProps.hideBottomBorder &&
    prevProps.priority === nextProps.priority &&
    prevProps.isAnyModalOpen === nextProps.isAnyModalOpen &&
    prevProps.user?.id === nextProps.user?.id &&
    prevProps.user?.subscriptions?.length === nextProps.user?.subscriptions?.length &&
    prevProps.user?.unlocked_video_ids?.length === nextProps.user?.unlocked_video_ids?.length &&
    prevProps.video.is_unlocked === nextProps.video.is_unlocked &&
    prevProps.video.thumbnail_url === nextProps.video.thumbnail_url &&
    prevProps.video.video_url === nextProps.video.video_url
  );
});
