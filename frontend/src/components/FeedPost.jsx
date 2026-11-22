import React, { useState, useEffect, useRef } from "react";
import { 
  Heart, MessageCircle, Share2, Eye, Play, Lock, 
  ChevronLeft, ChevronRight, MoreVertical, Bookmark, Repeat2 
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { isUserSubscribedToCreator, getVideoCreatorHandle } from "../utils/subscription";
import { renderClickableCaption } from "./ClickableCaption";
import { promptLogin, showToast, openShareSheet, promptEmailVerification } from "../utils/toast";
import { formatTwitterDate, getPostDisplayName } from "../utils/date";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StoryAvatar from "./StoryAvatar";
import { loadedThumbnailsCache } from "./VideoCard";
import { cacheVideoDimensions } from "../utils/videoDimensions";
import {
  getPlaybackPrefs,
  reportWatchProgress,
  getSavedResumePosition
} from "../utils/viewer";

export const postStyle = { 
  padding: "10px 14px 8px 14px", 
  borderBottom: "1px solid var(--border-color, #262626)", 
  display: "flex", 
  flexDirection: "row", 
  animation: "fadeIn 0.3s ease-out" 
};

export const avatarColumnStyle = { marginRight: "10px", flexShrink: 0 };
export const contentColumnStyle = { flex: 1, display: "flex", flexDirection: "column", minWidth: 0 };
const postHeaderStyle = { display: "flex", alignItems: "center", gap: "4px", marginBottom: "1px", lineHeight: "18px" };
const avatarStyle = { width: "40px", height: "40px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#18181b" };
const usernameStyle = { fontSize: "15px", fontWeight: "700", color: "#d4d4d8", lineHeight: "18px" };
const timeStyle = { fontSize: "14px", color: "#71767b", lineHeight: "18px", textTransform: "none", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const captionStyle = { fontSize: "14.5px", lineHeight: "19px", letterSpacing: "-0.01em", color: "#c4c4c8", margin: "0 0 5px 0", wordBreak: "break-word", overflowWrap: "break-word", whiteSpace: "pre-line" };

const videoContainerStyle = { 
  position: "relative", 
  width: "100%",
  borderRadius: "16px", 
  overflow: "hidden", 
  background: "#161616", 
  border: "1px solid rgba(255, 255, 255, 0.12)", 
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
  width: "48px", 
  height: "48px", 
  borderRadius: "50%", 
  background: "rgba(0, 0, 0, 0.6)", 
  color: "#d4d4d8", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  boxShadow: "0 4px 16px rgba(0,0,0,0.5)", 
  border: "1.5px solid rgba(255,255,255,0.25)", 
  backdropFilter: "blur(4px)",
  zIndex: 2 
};

const groupBadgeStyle = { 
  position: "absolute", 
  top: "12px", 
  right: "12px", 
  background: "rgba(0,0,0,0.6)", 
  color: "#d4d4d8", 
  fontSize: "11px", 
  fontWeight: "700", 
  padding: "3px 8px", 
  borderRadius: "12px", 
  border: "1px solid rgba(255, 255, 255, 0.15)", 
  zIndex: 11 
};

const actionBarStyle = { display: "flex", justifyContent: "space-between", marginTop: "8px", maxWidth: "425px" };
const actionItemStyle = { display: "flex", alignItems: "center", gap: "6px", color: "#71767b", fontSize: "13px", cursor: "pointer", transition: "color 0.2s ease" };

const vipLockedOverlayStyle = {
  position: "absolute",
  inset: 0,
  zIndex: 10,
  background: "rgba(0, 0, 0, 0.45)",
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
  background: "rgba(0, 0, 0, 0.55)",
  color: "#d4d4d8",
  border: "1px solid rgba(255, 255, 255, 0.18)",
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

const vipLockCenterStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "10px",
  maxWidth: "240px"
};

const vipLockCircleStyle = {
  width: "52px",
  height: "52px",
  borderRadius: "50%",
  background: "rgba(0, 0, 0, 0.5)",
  border: "1px solid rgba(255, 215, 0, 0.4)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)"
};

const vipSubscribeButtonStyle = {
  background: "#e11d48",
  color: "#d4d4d8",
  border: "none",
  borderRadius: "100px",
  padding: "10px 18px",
  fontSize: "12.5px",
  fontWeight: "700",
  display: "flex",
  alignItems: "center",
  gap: "8px",
  cursor: "pointer",
  boxShadow: "0 2px 12px rgba(225, 29, 72, 0.25)",
  transition: "transform 0.15s ease",
  marginTop: "4px"
};

const vipUnlockedBadgeStyle = {
  position: "absolute",
  top: "12px",
  left: "12px",
  background: "rgba(0, 0, 0, 0.55)",
  color: "#d4d4d8",
  border: "1px solid rgba(255, 255, 255, 0.18)",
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
  margin: "0 0 8px 0"
};

const albumRowTrackStyle = {
  display: "flex",
  flexDirection: "row",
  gap: "12px",
  overflowX: "auto",
  overflowY: "hidden",
  scrollSnapType: "x mandatory",
  WebkitOverflowScrolling: "touch",
  scrollbarWidth: "none",
  msOverflowStyle: "none",
  padding: "4px 2px 8px 2px",
  width: "100%"
};

const albumVideoCardStyle = {
  flex: "0 0 min(260px, 80%)",
  width: "min(260px, 80%)",
  height: "360px",
  borderRadius: "16px",
  overflow: "hidden",
  position: "relative",
  background: "#0e0e0e",
  border: "1.5px solid rgba(255, 255, 255, 0.16)",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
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
  background: "rgba(0, 0, 0, 0.65)",
  color: "#d4d4d8",
  fontSize: "10.5px",
  fontWeight: "700",
  padding: "3px 8px",
  borderRadius: "10px",
  letterSpacing: "0.5px",
  zIndex: 11,
  pointerEvents: "none",
  border: "1px solid rgba(255, 255, 255, 0.16)"
};

const albumLockedCardOverlayStyle = {
  position: "absolute",
  inset: 0,
  background: "rgba(0, 0, 0, 0.38)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 10,
  pointerEvents: "none"
};

const albumLockCircleStyle = {
  width: "46px",
  height: "46px",
  borderRadius: "50%",
  background: "rgba(0, 0, 0, 0.65)",
  border: "1.5px solid rgba(255, 215, 0, 0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.5)"
};

const albumSubscribeBarBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  width: "100%",
  marginTop: "10px",
  padding: "10px 16px",
  borderRadius: "24px",
  background: "#e11d48",
  border: "none",
  color: "#d4d4d8",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  boxShadow: "0 2px 12px rgba(225, 29, 72, 0.22)",
  transition: "all 0.18s ease"
};

const albumDotsContainerStyle = {
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: "6px",
  marginTop: "8px"
};

const carouselNavBtnStyle = {
  position: "absolute",
  top: "50%",
  transform: "translateY(-50%)",
  width: "32px",
  height: "32px",
  borderRadius: "50%",
  background: "rgba(0, 0, 0, 0.75)",
  border: "1px solid rgba(255, 255, 255, 0.25)",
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
  const [isNear, setIsNear] = useState(false);
  const [videoUrl, setVideoUrl] = useState(video.video_url || null);
  const [videoFrameReady, setVideoFrameReady] = useState(false);
  const [streamDelayElapsed, setStreamDelayElapsed] = useState(false);
  const [playbackPrefs, setPlaybackPrefs] = useState(() => getPlaybackPrefs());
  const [detectedDuration, setDetectedDuration] = useState(() => Number(video.duration || 0));
  const playStartedAtRef = useRef(null);
  const accumulatedWatchRef = useRef(0);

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
  
  // Track vertical vs landscape orientation. Default to true (portrait card).
  const [isPortrait, setIsPortrait] = useState(true);

  const thumbSrc = React.useMemo(() => {
    let url = video.thumbnail_url;
    if (!url && video.chat_id && video.message_id) {
      if (video.chat_id === "internal") {
        url = `https://bucket.naijahomemade.com/thumbs/internal_${video.message_id}.jpg`;
      } else {
        url = `/api/thumbnail?chat_id=${video.chat_id}&message_id=${video.message_id}`;
      }
    }
    if (!url) return '/assets/default-thumbnail.jpg';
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

  const [imgLoaded, setImgLoaded] = useState(() => loadedThumbnailsCache.has(thumbSrc));
  const [albumSlideLoaded, setAlbumSlideLoaded] = useState(() => {
    const firstAlbumThumb = Array.isArray(video.group_videos) && video.group_videos[0]?.thumbnail_url;
    return Boolean(firstAlbumThumb && loadedThumbnailsCache.has(firstAlbumThumb));
  });

  useEffect(() => {
    setImgLoaded(Boolean(thumbSrc && loadedThumbnailsCache.has(thumbSrc)));
  }, [thumbSrc]);
  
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

  const isPremium = video.category === "premium" || video.is_premium === true;
  const isUnlocked = !isPremium || isUserSubscribedToCreator(user, video);
  const creatorHandle = getVideoCreatorHandle(video);
  
  const isAlbum = Boolean(video.is_group);
  const [albumVideos, setAlbumVideos] = useState(() => (Array.isArray(video.group_videos) && video.group_videos.length > 0 ? video.group_videos : (isAlbum ? [video] : [])));
  const [activeSlide, setActiveSlide] = useState(0);
  const carouselRef = useRef(null);

  useEffect(() => {
    if (isAlbum && video.media_group_id && video.media_group_id !== 'none' && albumVideos.length <= 1) {
      let isMounted = true;
      fetch(`${APP_CONFIG.apiUrl}/api/group?media_group_id=${video.media_group_id}`)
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

  const handleCarouselScroll = (e) => {
    const track = e.currentTarget;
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
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const isPlayingRef = useRef(isPlaying);
  const isAnyModalOpenRef = useRef(isAnyModalOpen);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    isAnyModalOpenRef.current = isAnyModalOpen;
  }, [isPlaying, isAnyModalOpen]);

  const thumbnailReady = isAlbum ? albumSlideLoaded : (!thumbSrc || imgLoaded);
  const canAttachVideoStream = Boolean(
    isPlaying &&
    !isAnyModalOpen &&
    shouldAutoplayFeed &&
    isUnlocked &&
    videoUrl &&
    (thumbnailReady || streamDelayElapsed)
  );

  // If playing in viewport and thumbnail takes too long, allow video stream after 900ms fallback
  useEffect(() => {
    if (!isPlaying || isAnyModalOpen || !shouldAutoplayFeed || !isUnlocked || thumbnailReady) {
      setStreamDelayElapsed(false);
      return;
    }
    const timer = setTimeout(() => setStreamDelayElapsed(true), 900);
    return () => clearTimeout(timer);
  }, [isPlaying, isAnyModalOpen, shouldAutoplayFeed, isUnlocked, thumbnailReady]);

  useEffect(() => {
    if (!canAttachVideoStream) {
      setVideoFrameReady(false);
    }
  }, [canAttachVideoStream]);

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

  // Keep videoUrl synced if feed provides direct public CDN url
  useEffect(() => {
    if (video.video_url && !videoUrl) {
      setVideoUrl(video.video_url);
    }
  }, [video.video_url, videoUrl]);

  // Two-stage observer: resolve legacy stream JSON near viewport, play only when actually in view & thumbnail painted
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const nearObserver = new IntersectionObserver(
      ([entry]) => setIsNear(entry.isIntersecting),
      { rootMargin: "500px 0px", threshold: 0.01 }
    );
    const playObserver = new IntersectionObserver(
      ([entry]) => setIsPlaying(entry.isIntersecting),
      { threshold: 0.35 }
    );

    nearObserver.observe(el);
    playObserver.observe(el);
    return () => {
      nearObserver.disconnect();
      playObserver.disconnect();
    };
  }, []);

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

    if ((isNear || isPlaying) && isUnlocked) {
      if (video.video_url) {
        if (videoUrl !== video.video_url) {
          setVideoUrl(video.video_url);
        }
        return;
      }
      if (!videoUrl) {
        const token = localStorage.getItem("token");
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&noview=1`, { headers })
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (!cancelled && data?.video_url) {
              setVideoUrl(data.video_url);
            }
          })
          .catch(() => {});
      }
    } else if (!isNear && !isPlaying) {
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
      if (!video.video_url) {
        setVideoUrl(null);
      }
    }

    return () => { cancelled = true; };
  }, [isNear, isPlaying, isUnlocked, shouldAutoplayFeed, video.chat_id, video.message_id, video.video_url, videoUrl]);

  // Attach HLS or video src only when actively playing & thumbnail already loaded (avoids competing with thumbnail JPEGs)
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !canAttachVideoStream) {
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

    if (videoUrl.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      const hls = new window.Hls({ 
        startLevel: 1,
        capLevelToPlayerSize: true 
      }); 
      hlsRef.current = hls;
      hls.loadSource(videoUrl);
      hls.attachMedia(el);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (isPlayingRef.current && !isAnyModalOpenRef.current && videoRef.current) {
          videoRef.current.muted = true;
          videoRef.current.play().catch(() => {});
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
      if (el.src !== videoUrl) {
        el.src = videoUrl;
      }
      const handleCanPlay = () => {
        if (isPlayingRef.current && !isAnyModalOpenRef.current && videoRef.current) {
          videoRef.current.muted = true;
          videoRef.current.play().catch(() => {});
        }
      };
      el.addEventListener('canplay', handleCanPlay, { once: true });
      if (isPlayingRef.current && !isAnyModalOpenRef.current) {
        el.muted = true;
        el.play().catch(() => {});
      }
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [videoUrl, canAttachVideoStream, isNear]);

  // Control playback & feed dwell watch telemetry
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoUrl || !shouldAutoplayFeed) return;

    if (isPlaying && !isAnyModalOpen && canAttachVideoStream) {
      el.muted = true;
      if (!playStartedAtRef.current) playStartedAtRef.current = Date.now();
      const playPromise = el.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {});
      }
    } else {
      el.pause();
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
      }
      if (!isPlaying) {
        try {
          el.currentTime = 0;
        } catch (e) {}
      }
    }
  }, [isPlaying, isAnyModalOpen, canAttachVideoStream, videoUrl, shouldAutoplayFeed, video.message_id, video.chat_id, video.duration, detectedDuration]);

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
    } else {
      window.dispatchEvent(new CustomEvent("openCommentModal", { detail: { video } }));
    }
  };

  const handleMediaLoad = (e, targetVideo = video) => {
    const w = e.target.naturalWidth || e.target.videoWidth;
    const h = e.target.naturalHeight || e.target.videoHeight;
    if (w && h) {
      setIsPortrait(h > w);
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
    <div ref={isLast ? lastElementRef : null} style={{ ...postStyle, flexDirection: "column", ...(priority ? { animation: "none" } : {}) }}>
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

            {/* Twitter Type Verified Badge */}
            <TwitterVerifiedBadge size={14.5} style={{ flexShrink: 0 }} />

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
              padding: "2px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "50%",
              flexShrink: 0,
              width: "22px",
              height: "22px",
              margin: "-1px 0",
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
            <MoreVertical size={15} />
          </button>
        </div>

        <p style={captionStyle}>
          {renderClickableCaption(video.caption || APP_CONFIG.defaultCaption, onCreatorClick)}
        </p>

        {/* 🟢 Album: Separate videos with clear boundaries, aligned horizontally and swipable */}
        {isAlbum && albumVideos.length > 1 ? (
          <div ref={containerRef} style={albumWrapperStyle}>
            {/* Desktop Nav Arrows (Left / Right) */}
            {activeSlide > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollByCards(-1);
                }}
                style={{ ...carouselNavBtnStyle, left: "6px" }}
                aria-label="Previous video"
              >
                <ChevronLeft size={18} color="#d4d4d8" />
              </button>
            )}

            {activeSlide < albumVideos.length - 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollByCards(1);
                }}
                style={{ ...carouselNavBtnStyle, right: "6px" }}
                aria-label="Next video"
              >
                <ChevronRight size={18} color="#d4d4d8" />
              </button>
            )}

            {/* Horizontal Swipable Track of Separate Videos */}
            <div
              ref={carouselRef}
              onScroll={handleCarouselScroll}
              style={albumRowTrackStyle}
            >
              {albumVideos.map((item, idx) => (
                <div
                  key={item.message_id || item.id || idx}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isUnlocked) {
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
                      return;
                    }
                    if (onVideoClick) {
                      onVideoClick({ ...item, video_url: idx === 0 ? videoUrl : null }, e);
                    }
                  }}
                  style={albumVideoCardStyle}
                >
                  {/* Thumbnail / Video (always keep crisp thumbnail underneath playing video) */}
                  <img 
                    src={item.thumbnail_url} 
                    alt={`Video ${idx + 1}`} 
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", position: "absolute", inset: 0, zIndex: 1 }} 
                    loading={priority && idx <= 1 ? "eager" : "lazy"}
                    decoding={priority && idx === 0 ? "sync" : "async"}
                    fetchPriority={priority && idx === 0 ? "high" : "auto"}
                    onLoad={(e) => {
                      loadedThumbnailsCache.add(item.thumbnail_url);
                      if (idx === 0) setAlbumSlideLoaded(true);
                      handleMediaLoad(e, item);
                    }}
                    onError={() => {
                      if (idx === 0) setAlbumSlideLoaded(true);
                    }}
                  />
                  {idx === 0 && isUnlocked && shouldAutoplayFeed && (
                    <video 
                      ref={videoRef} 
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                        position: "absolute",
                        inset: 0,
                        zIndex: 2,
                        opacity: (canAttachVideoStream && videoFrameReady) ? 1 : 0,
                        transition: "opacity 0.2s ease",
                        pointerEvents: (canAttachVideoStream && videoFrameReady) ? "auto" : "none",
                        userSelect: "none",
                        WebkitUserSelect: "none",
                        WebkitTouchCallout: "none"
                      }} 
                      muted 
                      loop 
                      playsInline 
                      controlsList="nodownload noplaybackrate noremoteplayback"
                      disablePictureInPicture
                      disableRemotePlayback
                      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onDragStart={(e) => e.preventDefault()}
                      preload={canAttachVideoStream ? "auto" : "none"} 
                      onLoadedMetadata={(e) => handleMediaLoad(e, item)}
                      onLoadedData={() => setVideoFrameReady(true)}
                      onPlaying={() => setVideoFrameReady(true)}
                    />
                  )}

                  {/* VIP Badge on Top Left */}
                  {isPremium && (
                    <div style={vipBadgePillStyle}>
                      <span>VIP</span>
                    </div>
                  )}

                  {/* Clip index counter on Top Right */}
                  <div style={albumCardCounterStyle}>
                    {idx + 1} / {albumVideos.length}
                  </div>

                  {/* Unlocked Play Icon Overlay */}
                  {isUnlocked && (!isPlaying || !shouldAutoplayFeed || idx !== 0 || isAnyModalOpen) && (
                    <div style={playOverlayStyle}>
                      <Play size={24} fill="#d4d4d8" strokeWidth={0} />
                    </div>
                  )}

                  {/* Locked Overlay */}
                  {!isUnlocked && (
                    <div style={albumLockedCardOverlayStyle}>
                      <div style={albumLockCircleStyle}>
                        <Lock size={20} color="#FFD700" />
                      </div>
                      <span style={{ color: "#d4d4d8", fontSize: "11px", fontWeight: "800", marginTop: "6px", letterSpacing: "0.5px" }}>
                        Locked
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Indicator Dots Below Row */}
            <div style={albumDotsContainerStyle}>
              {albumVideos.map((_, dotIdx) => (
                <div
                  key={dotIdx}
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollToSlide(dotIdx);
                  }}
                  style={{
                    width: dotIdx === activeSlide ? "16px" : "6px",
                    height: "6px",
                    borderRadius: "3px",
                    background: dotIdx === activeSlide ? "#d4d4d8" : "rgba(255, 255, 255, 0.3)",
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                />
              ))}
            </div>

            {/* If Locked: Actionable subscribe button below row */}
            {!isUnlocked && (
              <button
                type="button"
                style={albumSubscribeBarBtnStyle}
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
              >
                <Lock size={14} color="#d4d4d8" />
                <span>Subscribe</span>
              </button>
            )}
          </div>
        ) : (
          /* Standard Single Video Post */
          <div 
            ref={containerRef} 
            style={{ 
              ...videoContainerStyle, 
              width: "100%",
              maxWidth: isPortrait ? "min(380px, 100%)" : "100%",
              aspectRatio: isPortrait ? "4 / 5" : "16 / 9",
              transition: "aspect-ratio 0.2s ease, max-width 0.2s ease"
            }} 
            onClick={(e) => {
              if (!isUnlocked) {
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
                return;
              }
              if (onVideoClick) {
                onVideoClick({ ...video, video_url: videoUrl || video.video_url }, e);
              }
            }}
          >
            {/* Shimmer skeleton placeholder before image loads */}
            {!imgLoaded && !isPlaying && (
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

            {/* Permanent static thumbnail underneath */}
            <img 
              src={thumbSrc} 
              alt="thumbnail" 
              loading={priority ? "eager" : "lazy"} 
              decoding={priority ? "sync" : "async"}
              fetchPriority={priority ? "high" : "auto"}
              onLoad={(e) => {
                loadedThumbnailsCache.add(thumbSrc);
                setImgLoaded(true);
                handleMediaLoad(e);
              }} 
              onError={() => setImgLoaded(true)}
              style={{
                width: "100%", 
                height: "100%", 
                maxHeight: "560px", 
                objectFit: "cover", 
                display: "block",
                position: "absolute",
                inset: 0,
                zIndex: 2,
                opacity: imgLoaded ? 1 : 0,
                transition: (priority || loadedThumbnailsCache.has(thumbSrc)) ? "none" : "opacity 0.16s ease-out",
                transform: "translateZ(0)",
                WebkitTransform: "translateZ(0)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden"
              }} 
            />

            {/* Video preview layered smoothly on top of image once thumbnail & first frame are ready */}
            {isUnlocked && shouldAutoplayFeed && (
              <video 
                ref={videoRef} 
                style={{ 
                  width: "100%", 
                  height: "100%", 
                  maxHeight: "560px", 
                  objectFit: "cover", 
                  display: "block",
                  position: "absolute",
                  inset: 0,
                  zIndex: 3,
                  opacity: (canAttachVideoStream && videoFrameReady) ? 1 : 0,
                  pointerEvents: (canAttachVideoStream && videoFrameReady) ? "auto" : "none",
                  transition: "opacity 0.2s ease",
                  userSelect: "none", 
                  WebkitUserSelect: "none", 
                  WebkitTouchCallout: "none" 
                }} 
                muted 
                loop 
                playsInline 
                controlsList="nodownload noplaybackrate noremoteplayback"
                disablePictureInPicture
                disableRemotePlayback
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDragStart={(e) => e.preventDefault()}
                preload={canAttachVideoStream ? "auto" : "none"} 
                onLoadedMetadata={handleMediaLoad}
                onLoadedData={() => setVideoFrameReady(true)}
                onPlaying={() => setVideoFrameReady(true)}
              />
            )}

            {!isUnlocked ? (
              <div style={vipLockedOverlayStyle}>
                <div style={vipBadgePillStyle}>
                  <span>VIP</span>
                </div>
                <div style={vipLockCenterStyle}>
                  <div style={vipLockCircleStyle}>
                    <Lock size={24} color="#FFD700" />
                  </div>
                  <div style={{ color: "#d4d4d8", fontSize: "13px", fontWeight: "800", textAlign: "center" }}>
                    Locked Premium Release
                  </div>
                  <button
                    type="button"
                    style={vipSubscribeButtonStyle}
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
                  >
                    <span>Subscribe</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {(!isPlaying || !shouldAutoplayFeed || isAnyModalOpen) && (
                  <div style={playOverlayStyle}>
                    <Play size={24} fill="#d4d4d8" strokeWidth={0} />
                  </div>
                )}
                {isPremium && (
                  <div style={vipUnlockedBadgeStyle}>
                    <span>VIP</span>
                  </div>
                )}
                {resumeRatio > 0 && (
                  <div style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: "3px",
                    background: "rgba(255, 255, 255, 0.16)",
                    zIndex: 12,
                    pointerEvents: "none"
                  }}>
                    <div style={{
                      height: "100%",
                      width: `${Math.round(resumeRatio * 100)}%`,
                      background: "#e11d48"
                    }} />
                  </div>
                )}
              </>
            )}

            {video.is_group && <div style={groupBadgeStyle}>Album</div>}
          </div>
        )}

        {!isPremium && (
          <div style={actionBarStyle}>
            <div style={actionItemStyle}>
              <Eye size={18} />
              <span>{Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(video.views || 0))}</span>
            </div>
            
            <div className="nhm-tactile" style={actionItemStyle} onClick={handleCommentClick}>
              <MessageCircle size={18} />
              <span>{commentsCount > 0 ? commentsCount : ''}</span>
            </div>

            <div
              className="nhm-tactile"
              style={{ ...actionItemStyle, color: isReposted ? "#10b981" : "#71767b" }}
              onClick={handleRepost}
              aria-label="Repost"
            >
              <Repeat2
                size={18}
                strokeWidth={isReposted ? 2.4 : 2}
                className={repostPopping ? "nhm-icon-pop" : undefined}
              />
              <span>{repostsCount > 0 ? repostsCount : ''}</span>
            </div>

            <div
              className="nhm-tactile nhm-heart-btn"
              style={{ ...actionItemStyle, color: isLiked ? "#f91880" : "#71767b" }}
              onClick={handleLike}
            >
              <Heart
                size={18}
                fill={isLiked ? "#f91880" : "none"}
                className={likePopping ? "nhm-icon-pop" : undefined}
              />
              <span>{likesCount > 0 ? likesCount : ''}</span>
            </div>

            <div
              className="nhm-tactile"
              style={{ ...actionItemStyle, color: isSaved ? "#d4d4d8" : "#71767b" }}
              onClick={handleSave}
            >
              <Bookmark
                size={18}
                fill={isSaved ? "#d4d4d8" : "none"}
                className={savePopping ? "nhm-icon-pop" : undefined}
              />
              <span>{savesCount > 0 ? savesCount : ''}</span>
            </div>

            <div className="nhm-tactile" style={actionItemStyle} onClick={handleShare}>
              <Share2 size={18} />
              <span>{sharesCount > 0 ? sharesCount : ''}</span>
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
    prevProps.priority === nextProps.priority &&
    prevProps.isAnyModalOpen === nextProps.isAnyModalOpen &&
    prevProps.user?.id === nextProps.user?.id &&
    prevProps.video.thumbnail_url === nextProps.video.thumbnail_url &&
    prevProps.video.video_url === nextProps.video.video_url
  );
});
