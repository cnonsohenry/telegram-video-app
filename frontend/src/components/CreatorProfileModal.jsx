import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { 
  ArrowLeft, Share2, Heart, Lock, Grid3X3, Repeat2,
  MapPin, Globe, Sparkles, Send, Play, Loader2,
  Film, Link2, ChevronDown, Plus, UserPlus, X
} from "lucide-react";
import { APP_CONFIG } from "../config";
import VideoCard from "./VideoCard";
import FeedPost from "./FeedPost";
import PostOptionsModal from "./PostOptionsModal";
import ReportModal from "./ReportModal";
import CreatorTipModal from "./CreatorTipModal";
import CreatorSubscribeModal from "./CreatorSubscribeModal";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StoryAvatar from "./StoryAvatar";
import StoryHighlightsTray from "./StoryHighlightsTray";
import DiscoverCreatorsSection from "./DiscoverCreatorsSection";
import FollowListModal from "./FollowListModal";
import DesktopLeftSidebar from "./DesktopLeftSidebar";
import DesktopRightSidebar from "./DesktopRightSidebar";
import PullToRefresh from "./PullToRefresh";
import { promptLogin, showToast, promptEmailVerification, showConfirm, openShareSheet } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import useModalHistory from "../hooks/useModalHistory";
import { useScrollLock } from "../utils/scrollLock";
import { 
  getCachedCreator, 
  setCachedCreator, 
  updateCachedCreator, 
  saveCreatorScroll, 
  getCreatorScroll, 
  getGlobalFollow, 
  setGlobalFollow 
} from "../utils/creatorProfileCache";

const renderBioWithLinks = (bioText) => {
  if (!bioText || typeof bioText !== "string") return null;
  const parts = bioText.split(/(https?:\/\/[^\s]+)/gi);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          style={{
            color: "#38bdf8",
            textDecoration: "none",
            fontWeight: "600",
            wordBreak: "break-all"
          }}
        >
          {part}
        </a>
      );
    }
    return part;
  });
};

export default function CreatorProfileModal({ 
  creatorUsername, 
  currentUser, 
  onClose, 
  onVideoClick, 
  autoOpenSubscribe = false,
  setShowPaywall,
  onSubscriptionUpdated,
  onCommentClick,
  zIndex
}) {
  const normalizedTarget = String(creatorUsername || "").toLowerCase().replace(/^@/, "").trim();
  const initialCache = getCachedCreator(normalizedTarget);

  const [creatorData, setCreatorData] = useState(() => initialCache?.creatorData || null);
  const [videos, setVideos] = useState(() => initialCache?.videos || []);
  const [loading, setLoading] = useState(() => !initialCache || !initialCache.creatorData);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("posts");
  const [isFollowing, setIsFollowing] = useState(() => initialCache ? getGlobalFollow(normalizedTarget, Boolean(initialCache.isFollowing)) : false);
  const [followersCount, setFollowersCount] = useState(() => initialCache?.followersCount || 0);
  const [followingCount, setFollowingCount] = useState(() => initialCache?.followingCount || 0);
  const [followListTab, setFollowListTab] = useState(() => {
    const st = window.history.state || {};
    return (st.creatorFollowList && st.creatorFollowListUser === normalizedTarget) ? st.creatorFollowList : null;
  });
  const followListTabRef = useRef(followListTab);
  useEffect(() => {
    followListTabRef.current = followListTab;
  }, [followListTab]);

  const [isFollowLoading, setIsFollowLoading] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(() => initialCache ? Boolean(initialCache.isSubscribed) : false);
  const [subscribersCount, setSubscribersCount] = useState(() => initialCache?.subscribersCount || 0);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [showTipModal, setShowTipModal] = useState(false);
  const [showSubscribeModal, setShowSubscribeModal] = useState(false);

  const handleOpenTipModal = () => {
    if (!currentUser) return promptLogin("tip");
    if (!currentUser.email_verified && currentUser.role !== "admin") {
      return promptEmailVerification({ reason: "tip", email: currentUser.email });
    }
    setShowTipModal(true);
  };
  const [showDiscoverCreators, setShowDiscoverCreators] = useState(() => Boolean(initialCache?.showDiscoverCreators));
  const [optionsVideo, setOptionsVideo] = useState(null);
  const [reportedVideo, setReportedVideo] = useState(null);
  const [showAvatarPreview, setShowAvatarPreview] = useState(false);
  const [previewImgMeta, setPreviewImgMeta] = useState({ width: 0, height: 0, isSvg: false });
  useScrollLock(true);
  const handleCloseAvatarPreview = useModalHistory(showAvatarPreview, () => setShowAvatarPreview(false), "avatarPreview");
  const mobileScrollRef = useRef(null);
  const desktopScrollRef = useRef(null);
  const loaderSentinelRef = useRef(null);
  const activeDOMTargetRef = useRef(normalizedTarget);
  const isSwitchingTargetRef = useRef(false);
  const [showScrolledHeader, setShowScrolledHeader] = useState(() => getCreatorScroll(normalizedTarget) > 105);
  const [highlights, setHighlights] = useState(() => initialCache?.highlights || []);
  const isAnyModalOpen = Boolean(showTipModal || showSubscribeModal || optionsVideo || reportedVideo || followListTab || showAvatarPreview);
  const [tabVideos, setTabVideos] = useState(() => initialCache?.tabVideos || {
    posts: initialCache?.videos || [],
    reposts: [],
    reels: [],
    premium: []
  });
  const [tabPages, setTabPages] = useState(() => initialCache?.tabPages || {
    posts: 1,
    reposts: 1,
    reels: 1,
    premium: 1
  });
  const [tabHasMore, setTabHasMore] = useState(() => initialCache?.tabHasMore || {
    posts: Boolean(initialCache?.videos?.length >= 12),
    reposts: false,
    reels: false,
    premium: false
  });
  const [tabLoading, setTabLoading] = useState({
    posts: false,
    reposts: false,
    reels: false,
    premium: false
  });
  const [loadedTabs, setLoadedTabs] = useState(() => initialCache?.loadedTabs || {
    posts: true,
    reposts: false,
    reels: false,
    premium: false
  });

  const [isDesktop, setIsDesktop] = useState(window.innerWidth > 1024);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (showAvatarPreview) {
          handleCloseAvatarPreview();
        } else if (!isAnyModalOpen) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isAnyModalOpen, onClose, showAvatarPreview, handleCloseAvatarPreview]);

  const handleAvatarTap = useCallback(() => {
    setPreviewImgMeta({ width: 0, height: 0, isSvg: false });
    setShowAvatarPreview(true);
  }, []);

  const handleOpenFollowList = useCallback((tab) => {
    const curScroll = isDesktop
      ? (desktopScrollRef.current?.scrollTop || 0)
      : (mobileScrollRef.current?.scrollTop || 0);
    saveCreatorScroll(normalizedTarget, curScroll);
    followListTabRef.current = tab;
    setFollowListTab(tab);
    const currentState = window.history.state || {};
    if (!currentState.creatorFollowList || currentState.creatorFollowListUser !== normalizedTarget) {
      window.history.pushState(
        { ...currentState, creatorFollowList: tab, creatorFollowListUser: normalizedTarget },
        document.title,
        window.location.href
      );
    } else if (currentState.creatorFollowList !== tab) {
      window.history.replaceState(
        { ...currentState, creatorFollowList: tab, creatorFollowListUser: normalizedTarget },
        document.title,
        window.location.href
      );
    }
  }, [normalizedTarget]);

  const handleFollowListTabChange = useCallback((newTab) => {
    followListTabRef.current = newTab;
    setFollowListTab(newTab);
    const currentState = window.history.state || {};
    if (currentState.creatorFollowList && currentState.creatorFollowList !== newTab) {
      window.history.replaceState(
        { ...currentState, creatorFollowList: newTab, creatorFollowListUser: normalizedTarget },
        document.title,
        window.location.href
      );
    }
  }, [normalizedTarget]);

  const handleCloseFollowList = useCallback(() => {
    followListTabRef.current = null;
    setFollowListTab(null);
    if (window.history.state?.creatorFollowList) {
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const syncFollowListFromHistory = (stateObj) => {
      const st = stateObj || window.history.state || {};
      if (
        st.creatorFollowList &&
        st.creatorFollowListUser === normalizedTarget &&
        !st.videoPlayer &&
        !st.storyPlayer
      ) {
        if (followListTabRef.current !== st.creatorFollowList) {
          followListTabRef.current = st.creatorFollowList;
          setFollowListTab(st.creatorFollowList);
        }
      } else if (followListTabRef.current) {
        followListTabRef.current = null;
        setFollowListTab(null);
      }
    };

    syncFollowListFromHistory(window.history.state);

    const handlePopState = (e) => {
      syncFollowListFromHistory(e.state || {});
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [normalizedTarget]);

  const fetchTabVideos = useCallback(async (targetTab, targetPage = 1, isAppend = false) => {
    setTabLoading(prev => ({ ...prev, [targetTab]: true }));
    try {
      const cleanUsername = String(creatorUsername || "").replace(/^@/, "").trim();
      const token = localStorage.getItem("token");
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(cleanUsername)}/videos?tab=${targetTab}&page=${targetPage}&limit=12`,
        { headers }
      );
      const data = await res.json();
      if (data?.videos) {
        setTabVideos(prev => {
          const prevList = isAppend ? (prev[targetTab] || []) : [];
          const map = new Map();
          prevList.forEach(v => map.set(`${v.chat_id}:${v.message_id}`, v));
          data.videos.forEach(v => map.set(`${v.chat_id}:${v.message_id}`, v));
          const updated = {
            ...prev,
            [targetTab]: Array.from(map.values())
          };
          updateCachedCreator(normalizedTarget, { tabVideos: updated });
          return updated;
        });
        setTabPages(prev => {
          const updated = { ...prev, [targetTab]: targetPage };
          updateCachedCreator(normalizedTarget, { tabPages: updated });
          return updated;
        });
        setTabHasMore(prev => {
          const updated = { ...prev, [targetTab]: Boolean(data.hasMore) };
          updateCachedCreator(normalizedTarget, { tabHasMore: updated });
          return updated;
        });
        setLoadedTabs(prev => {
          const updated = { ...prev, [targetTab]: true };
          updateCachedCreator(normalizedTarget, { loadedTabs: updated });
          return updated;
        });
      }
    } catch (err) {
      console.error(`Failed to load ${targetTab} videos`, err);
    } finally {
      setTabLoading(prev => ({ ...prev, [targetTab]: false }));
    }
  }, [creatorUsername, normalizedTarget]);

  // Scroll restoration helper (single atomic pre-paint/rAF pass, zero jitter timers)
  const restoreScroll = useCallback((scrollY) => {
    const targetY = typeof scrollY === "number" && scrollY > 0 ? scrollY : 0;
    setShowScrolledHeader(targetY > 105);
    const apply = () => {
      if (mobileScrollRef.current && Math.abs(mobileScrollRef.current.scrollTop - targetY) > 1) {
        mobileScrollRef.current.scrollTop = targetY;
      }
      if (desktopScrollRef.current && Math.abs(desktopScrollRef.current.scrollTop - targetY) > 1) {
        desktopScrollRef.current.scrollTop = targetY;
      }
    };
    apply();
    requestAnimationFrame(() => {
      apply();
      isSwitchingTargetRef.current = false;
    });
  }, []);

  // Passive scroll position tracker for instant back restoration + TikTok-style top header reveal
  const handleProfileScroll = useCallback(() => {
    if (isSwitchingTargetRef.current || activeDOMTargetRef.current !== normalizedTarget) return;
    const el = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
    if (el) {
      saveCreatorScroll(activeDOMTargetRef.current, el.scrollTop);
      const shouldShow = el.scrollTop > 105;
      setShowScrolledHeader(prev => (prev !== shouldShow ? shouldShow : prev));
    }
  }, [isDesktop, normalizedTarget]);

  const scrollToProfileTop = useCallback(() => {
    const el = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
    if (el) el.scrollTo({ top: 0, behavior: "smooth" });
  }, [isDesktop]);

  // Instant Suggested Creators toggle with cache persistence
  const handleToggleDiscoverCreators = useCallback(() => {
    setShowDiscoverCreators(prev => {
      const next = !prev;
      updateCachedCreator(normalizedTarget, { showDiscoverCreators: next });
      return next;
    });
  }, [normalizedTarget]);

  const tabScrollsRef = useRef({});

  // Tab change handler with cache & per-tab scroll persistence
  const handleTabChange = useCallback((targetTab) => {
    if (targetTab === activeTab) {
      scrollToProfileTop();
      return;
    }
    const el = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
    if (el && normalizedTarget) {
      tabScrollsRef.current[`${normalizedTarget}:${activeTab}`] = el.scrollTop || 0;
    }
    setActiveTab(targetTab);
    updateCachedCreator(normalizedTarget, { activeTab: targetTab });
    const nextScroll = tabScrollsRef.current[`${normalizedTarget}:${targetTab}`] || 0;
    requestAnimationFrame(() => {
      restoreScroll(nextScroll);
    });
  }, [normalizedTarget, activeTab, isDesktop, scrollToProfileTop, restoreScroll]);

  // Save final active creator scroll position cleanly on modal unmount only
  const isDesktopRef = useRef(isDesktop);
  useEffect(() => { isDesktopRef.current = isDesktop; }, [isDesktop]);
  useEffect(() => {
    return () => {
      const targetKey = activeDOMTargetRef.current;
      if (targetKey) {
        const curScroll = isDesktopRef.current
          ? (desktopScrollRef.current?.scrollTop || 0)
          : (mobileScrollRef.current?.scrollTop || 0);
        saveCreatorScroll(targetKey, curScroll);
      }
    };
  }, []);

  // Synchronize follow changes across the application
  useEffect(() => {
    const handleFollowChange = (e) => {
      const { username, isFollowing: nextFoll } = e.detail || {};
      if (username && username.toLowerCase() === normalizedTarget) {
        setIsFollowing(Boolean(nextFoll));
        if (nextFoll) {
          setFollowersCount(c => c + 1);
        } else {
          setFollowersCount(c => Math.max(0, c - 1));
        }
      }
    };
    window.addEventListener("creatorFollowChanged", handleFollowChange);
    return () => window.removeEventListener("creatorFollowChanged", handleFollowChange);
  }, [normalizedTarget]);

  const fetchCreator = useCallback(async (targetKey, isSilent = false) => {
    try {
      const cleanUsername = String(targetKey || "").replace(/^@/, "").trim();
      const token = localStorage.getItem("token");
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(cleanUsername)}`, { headers });
      if (!res.ok) {
        if (!isSilent) throw new Error("Creator not found");
        return;
      }

      const data = await res.json();
      if (!data?.creator || activeDOMTargetRef.current !== targetKey) return;

      const isSub = Boolean(data.creator.is_subscribed);
      const isFoll = getGlobalFollow(targetKey, Boolean(data.creator.is_following));
      const subsCount = Number(data.creator.stats?.subscribers || 0);
      const follsCount = Number(data.creator.stats?.followers || 0);
      const follingCount = Number(data.creator.stats?.following || 0);
      const initialVideos = data.videos || [];
      const hls = data.creator.highlights || [];

      setCreatorData(data.creator);
      setIsSubscribed(isSub);
      setIsFollowing(isFoll);
      setSubscribersCount(subsCount);
      setFollowersCount(follsCount);
      setFollowingCount(follingCount);
      const existingCached = getCachedCreator(targetKey);
      let resolvedPosts = initialVideos;
      if (!isSilent) {
        setHighlights(hls);
        setVideos(initialVideos);
        setTabVideos(prev => ({ ...prev, posts: initialVideos }));
      } else {
        // On background refresh, preserve paginated tail and skip redundant list replacement if unchanged
        const curPosts = existingCached?.tabVideos?.posts || [];
        const nextLeadId = initialVideos[0]?.message_id || null;
        const curLeadId = curPosts[0]?.message_id || null;
        const shouldPreserveTail =
          (curPosts.length > initialVideos.length && nextLeadId && nextLeadId === curLeadId) ||
          (curPosts.length === initialVideos.length && nextLeadId === curLeadId && curPosts.length > 0);
        if (shouldPreserveTail) {
          resolvedPosts = curPosts;
        }
        setTabVideos(prev => {
          const livePosts = prev.posts || [];
          const liveLead = livePosts[0]?.message_id || null;
          if (livePosts.length > initialVideos.length && nextLeadId && nextLeadId === liveLead) {
            return prev;
          }
          if (livePosts.length === initialVideos.length && nextLeadId === liveLead && livePosts.length > 0) {
            return prev;
          }
          return { ...prev, posts: initialVideos };
        });
      }

      // Cache the complete snapshot including posts tab & pagination state
      const prevCachedTabs = existingCached?.tabVideos || {};
      const prevCachedPages = existingCached?.tabPages || { posts: 1, reposts: 1, reels: 1, premium: 1 };
      const prevCachedHasMore = existingCached?.tabHasMore || { posts: false, reposts: false, reels: false, premium: false };
      const prevCachedLoaded = existingCached?.loadedTabs || { posts: true, reposts: false, reels: false, premium: false };

      setCachedCreator(targetKey, {
        creatorData: data.creator,
        videos: resolvedPosts,
        tabVideos: {
          reposts: [],
          reels: [],
          premium: [],
          ...prevCachedTabs,
          posts: resolvedPosts
        },
        tabPages: !isSilent
          ? { ...prevCachedPages, posts: 1 }
          : prevCachedPages,
        tabHasMore: !isSilent
          ? { ...prevCachedHasMore, posts: Boolean(initialVideos.length >= 12) }
          : prevCachedHasMore,
        loadedTabs: !isSilent
          ? { posts: true, reposts: false, reels: false, premium: false }
          : { ...prevCachedLoaded, posts: true },
        highlights: hls,
        isSubscribed: isSub,
        isFollowing: isFoll,
        subscribersCount: subsCount,
        followersCount: follsCount,
        followingCount: follingCount
      });

      if (!isSilent) {
        setTabHasMore(prev => ({
          ...prev,
          posts: Boolean(initialVideos.length >= 12)
        }));
        setTabPages(prev => ({
          ...prev,
          posts: 1
        }));
        setLoadedTabs({
          posts: true,
          reposts: false,
          reels: false,
          premium: false
        });
      }

      const st = window.history.state || {};
      const restoredTab = (st.creatorFollowList && st.creatorFollowListUser === targetKey) ? st.creatorFollowList : null;
      followListTabRef.current = restoredTab;
      setFollowListTab(restoredTab);

      if (autoOpenSubscribe && !isSub && !data.creator.is_owner) {
        if (!token) {
          promptLogin("subscribe");
        } else {
          setShowSubscribeModal(true);
        }
      }
    } catch (err) {
      if (!isSilent) {
        setError(err.message);
      }
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  }, [autoOpenSubscribe]);

  // Pre-paint synchronous hydration on creator switch (eliminates stale creator flash & scroll flicker)
  useLayoutEffect(() => {
    const targetKey = normalizedTarget;
    if (!targetKey) return;

    const prevKey = activeDOMTargetRef.current;
    if (prevKey && prevKey !== targetKey) {
      const prevEl = isDesktopRef.current ? desktopScrollRef.current : mobileScrollRef.current;
      if (prevEl) {
        saveCreatorScroll(prevKey, prevEl.scrollTop || 0);
      }
    }

    isSwitchingTargetRef.current = true;
    activeDOMTargetRef.current = targetKey;

    const cached = getCachedCreator(targetKey);
    if (cached && cached.creatorData) {
      const cachedPostsFallback = (cached.tabVideos?.posts && cached.tabVideos.posts.length > 0)
        ? cached.tabVideos.posts
        : (cached.videos || []);
      const hydratedTabVideos = {
        reposts: [],
        reels: [],
        premium: [],
        ...(cached.tabVideos || {}),
        posts: cachedPostsFallback
      };
      setCreatorData(cached.creatorData);
      setVideos(cached.videos || cachedPostsFallback);
      setTabVideos(hydratedTabVideos);
      setTabPages(cached.tabPages || { posts: 1, reposts: 1, reels: 1, premium: 1 });
      setTabHasMore(cached.tabHasMore || { posts: false, reposts: false, reels: false, premium: false });
      setLoadedTabs(cached.loadedTabs || { posts: true, reposts: false, reels: false, premium: false });
      setActiveTab("posts");
      setHighlights(cached.highlights || []);
      setIsSubscribed(Boolean(cached.isSubscribed));
      setIsFollowing(getGlobalFollow(targetKey, Boolean(cached.isFollowing)));
      setSubscribersCount(Number(cached.subscribersCount || 0));
      setFollowersCount(Number(cached.followersCount || 0));
      setFollowingCount(Number(cached.followingCount || 0));
      setShowDiscoverCreators(Boolean(cached.showDiscoverCreators));
      setLoading(false);
      setError("");

      const savedScroll = cached.scrollPosition || getCreatorScroll(targetKey);
      restoreScroll(savedScroll);

      // Avoid background re-fetch churn when switching quickly back and forth between cached profiles
      const cacheAgeMs = Date.now() - (cached.timestamp || 0);
      if (cacheAgeMs > 45_000) {
        fetchCreator(targetKey, true);
      }
    } else {
      setCreatorData(null);
      setActiveTab("posts");
      setVideos([]);
      setTabVideos({ posts: [], reposts: [], reels: [], premium: [] });
      setTabPages({ posts: 1, reposts: 1, reels: 1, premium: 1 });
      setTabHasMore({ posts: false, reposts: false, reels: false, premium: false });
      setLoadedTabs({ posts: true, reposts: false, reels: false, premium: false });
      setHighlights([]);
      setShowDiscoverCreators(false);
      restoreScroll(0);
      setLoading(true);
      setError("");
      fetchCreator(targetKey, false);
    }
  }, [normalizedTarget, fetchCreator, restoreScroll]);

  useEffect(() => {
    if (!creatorData) return;
    if (activeTab === "premium" && !loadedTabs.premium && !tabLoading.premium) {
      fetchTabVideos("premium", 1, false);
    } else if (activeTab === "reels" && !loadedTabs.reels && !tabLoading.reels) {
      fetchTabVideos("reels", 1, false);
    } else if (activeTab === "reposts" && !loadedTabs.reposts && !tabLoading.reposts) {
      fetchTabVideos("reposts", 1, false);
    } else if (activeTab === "posts" && !loadedTabs.posts && !tabLoading.posts) {
      fetchTabVideos("posts", 1, false);
    }
  }, [activeTab, creatorData, loadedTabs, tabLoading, fetchTabVideos]);

  useEffect(() => {
    if (autoOpenSubscribe && !isSubscribed && creatorData && !creatorData.is_owner && Number(creatorData.subscription_price || 0) > 0) {
      const token = localStorage.getItem("token");
      if (!token) {
        promptLogin("subscribe");
      } else {
        setShowSubscribeModal(true);
      }
    }
  }, [autoOpenSubscribe, isSubscribed, creatorData]);

  useEffect(() => {
    const handleVideoDeleted = (event) => {
      const deletedId = String(event.detail);
      setVideos(prev => prev.filter(item => String(item.message_id || item.id) !== deletedId));
      setTabVideos(prev => ({
        ...prev,
        posts: (prev.posts || []).filter(item => String(item.message_id || item.id) !== deletedId),
        reposts: (prev.reposts || []).filter(item => String(item.message_id || item.id) !== deletedId),
        reels: (prev.reels || []).filter(item => String(item.message_id || item.id) !== deletedId),
        premium: (prev.premium || []).filter(item => String(item.message_id || item.id) !== deletedId),
      }));
    };

    const handleRepostSync = (event) => {
      const { message_id, reposted, reposts_count } = event.detail || {};
      const targetId = String(message_id || "");
      if (!targetId) return;
      const syncList = (list) => (list || []).map((v) =>
        String(v.message_id || "") === targetId
          ? {
              ...v,
              is_reposted: Boolean(reposted),
              reposts_count: typeof reposts_count === "number" ? reposts_count : v.reposts_count
            }
          : v
      );
      setTabVideos(prev => ({
        ...prev,
        posts: syncList(prev.posts),
        reposts: syncList(prev.reposts),
        reels: syncList(prev.reels),
      }));
    };

    const handleVideoUpdated = (event) => {
      const { id, message_id, caption, category } = event.detail || {};
      const targetId = String(id || message_id);
      if (!targetId) return;

      const updateList = (list) => (list || []).map(v => {
        if (String(v.id) === targetId || String(v.message_id) === targetId) {
          return { ...v, caption: caption ?? v.caption, category: category ?? v.category };
        }
        return v;
      });

      setCatalog(prev => ({
        ...prev,
        posts: updateList(prev.posts),
        reels: updateList(prev.reels),
        premium: updateList(prev.premium),
      }));
    };

    window.addEventListener("videoDeleted", handleVideoDeleted);
    window.addEventListener("videoUpdated", handleVideoUpdated);
    window.addEventListener("videoRepostChanged", handleRepostSync);
    return () => {
      window.removeEventListener("videoDeleted", handleVideoDeleted);
      window.removeEventListener("videoUpdated", handleVideoUpdated);
      window.removeEventListener("videoRepostChanged", handleRepostSync);
    };
  }, []);

  const handleDeletePost = useCallback(async (targetVideo) => {
    if (!targetVideo) return;
    const v = typeof targetVideo === 'object' ? targetVideo : { id: targetVideo, message_id: targetVideo };
    const videoId = v.message_id || v.id;
    if (!videoId) return;

    try {
      const token = localStorage.getItem("token");
      let res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/videos/${encodeURIComponent(videoId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/video/${encodeURIComponent(videoId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        });
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const deletedId = String(videoId);
        setVideos(prev => prev.filter(item => String(item.message_id || item.id) !== deletedId));
        setTabVideos(prev => ({
          ...prev,
          posts: (prev.posts || []).filter(item => String(item.message_id || item.id) !== deletedId),
          reels: (prev.reels || []).filter(item => String(item.message_id || item.id) !== deletedId),
          premium: (prev.premium || []).filter(item => String(item.message_id || item.id) !== deletedId),
        }));
        window.dispatchEvent(new CustomEvent('videoDeleted', { detail: videoId }));
        showToast(data.message || "Post deleted successfully", "success");
      } else {
        showToast(data.error || "Failed to delete post", "error");
      }
    } catch (e) {
      showToast("Error deleting post", "error");
    } finally {
      setOptionsVideo(null);
    }
  }, []);

  const handleLoadMoreVideos = useCallback(() => {
    const curLoading = tabLoading[activeTab];
    const curHasMore = tabHasMore[activeTab];
    if (curLoading || !curHasMore) return;
    const nextPage = (tabPages[activeTab] || 1) + 1;
    fetchTabVideos(activeTab, nextPage, true);
  }, [tabLoading, tabHasMore, tabPages, activeTab, fetchTabVideos]);

  // 🟢 Pull to Refresh handler
  const handleRefresh = useCallback(async () => {
    try {
      const cleanUsername = String(creatorUsername || "").replace(/^@/, "").trim();
      const token = localStorage.getItem("token");
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      // 1. Refresh creator profile data
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(cleanUsername)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data?.creator) {
          setCreatorData(data.creator);
          setIsSubscribed(Boolean(data.creator.is_subscribed));
          setIsFollowing(Boolean(data.creator.is_following));
          setSubscribersCount(Number(data.creator.stats?.subscribers || 0));
          setFollowersCount(Number(data.creator.stats?.followers || 0));
          setFollowingCount(Number(data.creator.stats?.following || 0));
          setHighlights(data.creator.highlights || []);
        }
      }

      // 2. Refresh active tab videos from page 1
      await fetchTabVideos(activeTab, 1, false);
      setTabPages(prev => ({ ...prev, [activeTab]: 1 }));
    } catch (err) {
      console.error("Failed to refresh creator profile:", err);
    }
  }, [creatorUsername, activeTab, fetchTabVideos]);

  // 🟢 Infinite Scroll IntersectionObserver
  useEffect(() => {
    const curHasMore = tabHasMore[activeTab];
    const curLoading = tabLoading[activeTab];
    if (!curHasMore || curLoading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !tabLoading[activeTab] && tabHasMore[activeTab]) {
          handleLoadMoreVideos();
        }
      },
      { root: null, rootMargin: "350px", threshold: 0.1 }
    );

    const el = loaderSentinelRef.current;
    if (el) observer.observe(el);
    return () => {
      if (el) observer.unobserve(el);
      observer.disconnect();
    };
  }, [activeTab, tabHasMore, tabLoading, handleLoadMoreVideos]);

  const handleFollowToggle = async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("follow");
      return;
    }

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      promptEmailVerification({ reason: "follow", email: currentUser.email });
      return;
    }

    if (creatorData?.is_owner) {
      showToast("This is your own profile!", "info");
      return;
    }

    setIsFollowLoading(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(creatorUsername)}/follow`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (res.status === 403 && data.requires_email_verification) {
        promptEmailVerification({ reason: "follow", email: data.email || currentUser?.email });
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update follow");
      }
      setIsFollowing(Boolean(data.following));
      if (typeof data.followers_count === "number") {
        setFollowersCount(data.followers_count);
      }
      setGlobalFollow(normalizedTarget, Boolean(data.following));
      updateCachedCreator(normalizedTarget, {
        isFollowing: Boolean(data.following),
        followersCount: data.followers_count
      });
      showToast(data.following ? `Following @${creatorUsername}` : `Unfollowed @${creatorUsername}`, data.following ? "success" : "error");
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (e) {
      showToast(e.message || "Failed to update follow", "error");
    } finally {
      setIsFollowLoading(false);
    }
  };

  const handleSubscribeToggle = async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("subscribe");
      return;
    }

    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      promptEmailVerification({ reason: "subscribe", email: currentUser.email });
      return;
    }

    if (creatorData?.is_owner) {
      showToast("This is your own profile!", "info");
      return;
    }

    const price = Number(creatorData?.subscription_price || 0);

    // If currently subscribed, confirm cancellation
    if (isSubscribed) {
      const confirmed = await showConfirm({
        title: "Cancel VIP subscription?",
        message: `You will lose VIP access to @${creatorData?.username || creatorUsername} at the end of your current period.`,
        confirmText: "Cancel VIP",
        cancelText: "Keep VIP",
        destructive: true
      });
      if (!confirmed) return;

      setIsSubscribing(true);
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(creatorUsername)}/subscribe`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          }
        });
        const data = await res.json();
        if (res.status === 403 && data.requires_email_verification) {
          promptEmailVerification({ reason: "subscribe", email: data.email || currentUser?.email });
          return;
        }
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to cancel subscription");
        }
        setIsSubscribed(false);
        setSubscribersCount(data.subscribers_count);
        updateCachedCreator(normalizedTarget, {
          isSubscribed: false,
          subscribersCount: data.subscribers_count
        });
        showToast("VIP subscription cancelled", "info");
        if (onSubscriptionUpdated) onSubscriptionUpdated();
        window.dispatchEvent(new CustomEvent("refreshUser"));
      } catch (e) {
        showToast(e.message || "Failed to cancel subscription", "error");
      } finally {
        setIsSubscribing(false);
      }
      return;
    }

    // Launch NOWPayments crypto checkout for paying and joining premium!
    if (price > 0) {
      setShowSubscribeModal(true);
      return;
    }

    // Free VIP tier if price === 0
    setIsSubscribing(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(creatorUsername)}/subscribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (res.status === 403 && data.requires_email_verification) {
        promptEmailVerification({ reason: "subscribe", email: data.email || currentUser?.email });
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update subscription");
      }
      setIsSubscribed(data.subscribed);
      setSubscribersCount(data.subscribers_count);
      updateCachedCreator(normalizedTarget, {
        isSubscribed: Boolean(data.subscribed),
        subscribersCount: data.subscribers_count
      });
      showToast("Subscribed to VIP tier!", "success");
      if (onSubscriptionUpdated) onSubscriptionUpdated();
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (e) {
      showToast(e.message || "Failed to subscribe", "error");
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleShare = () => {
    const shareUrl = `${window.location.origin}/?creator=${creatorUsername}`;
    openShareSheet({
      url: shareUrl,
      title: `${creatorData?.display_name || creatorUsername} on ${APP_CONFIG.appNamePrefix}`,
      text: `Check out @${creatorData?.username || creatorUsername} on ${APP_CONFIG.appNamePrefix}`,
      avatarUrl: creatorData?.avatar_url,
      subtitle: `@${creatorData?.username || creatorUsername}`,
      username: creatorData?.username || creatorUsername
    });
  };

  const formatStat = (num) => {
    const n = Number(num) || 0;
    return Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
  };

  const cleanUname = String(creatorData?.username || creatorUsername || "").toLowerCase().replace(/^@/, "").trim();
  const isOwner = Boolean(
    creatorData?.is_owner || 
    (currentUser && (
      (currentUser.username && currentUser.username.toLowerCase().replace(/^@/, "").trim() === cleanUname) ||
      (currentUser.id && creatorData?.id && String(currentUser.id) === String(creatorData.id))
    ))
  );
  const rawAvatarUrl = (isOwner && currentUser?.avatar_url)
    ? currentUser.avatar_url
    : (cleanUname === "naijaxxx"
        ? "/avatar.jpg?user_id=-1004344719694&v=canonical_v1"
        : (creatorData?.avatar_url || (cleanUname ? `/avatar.jpg?username=${encodeURIComponent(cleanUname)}&v=2` : "")));
  const avatar = resolveAvatar(rawAvatarUrl, creatorData?.display_name || cleanUname, creatorData?.id || cleanUname);
  const price = Number(creatorData?.subscription_price || 0);
  const isMonetizedCreator = Boolean(creatorData?.is_creator) || price > 0;
  const hasUniversalAccess = currentUser?.role === "admin" || (currentUser?.is_premium && cleanUname === "naijahomemade");
  const hasAccess = price <= 0 || isSubscribed || isOwner || hasUniversalAccess;
  const canContactUser = Boolean(creatorData && !isOwner && (isSubscribed || !isMonetizedCreator));

  const handleOpenMessage = () => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("message");
      return;
    }
    window.dispatchEvent(new CustomEvent("openMessages", {
      detail: {
        username: creatorData?.username || cleanUname,
        display_name: creatorData?.display_name || creatorUsername,
        avatar_url: avatar,
        is_verified: Boolean(creatorData?.is_verified),
        is_creator: isMonetizedCreator,
        subscription_price: price,
        is_subscribed: isSubscribed
      }
    }));
  };

  const postsCount = creatorData?.stats?.posts || (tabVideos.posts.length > 0 ? tabVideos.posts.length : videos.length) || 0;
  const likesCount = creatorData?.stats?.likes || 0;

  const displayedVideos = tabVideos[activeTab] || [];
  const loadingMoreVideos = Boolean(tabLoading[activeTab]);
  const hasMoreVideos = Boolean(tabHasMore[activeTab]);

  const handleVideoCardClick = (vData, e) => {
    const isPremiumVideo = String(vData.category || "").toLowerCase().trim() === "premium" || Boolean(vData.is_premium);
    const creatorPrice = Number(creatorData?.subscription_price || 0);

    if (isPremiumVideo && !hasAccess) {
      const token = localStorage.getItem("token");
      if (!token) {
        promptLogin("subscribe");
        return;
      }
      setShowSubscribeModal(true);
      return;
    }

    const currentScroll = isDesktop 
      ? (desktopScrollRef.current?.scrollTop || 0)
      : (mobileScrollRef.current?.scrollTop || 0);
    saveCreatorScroll(normalizedTarget, currentScroll);
    updateCachedCreator(normalizedTarget, {
      showDiscoverCreators,
      activeTab
    });

    if (onVideoClick) {
      onVideoClick({
        ...vData,
        uploader_handle: vData.reposted_by ? (vData.uploader_handle || creatorData?.username || creatorUsername) : (creatorData?.username || creatorUsername),
        subscription_price: creatorPrice,
        is_subscribed: hasAccess
      }, e);
    }
  };

  const renderProfileBody = () => (
    <>
      {/* MOBILE HEADER */}
      {!isDesktop ? (
              <div style={{ padding: "4px 16px 6px 16px" }}>
                {/* Top Row: Details on left (Display Name, @username, 3-column stats); Avatar on right */}
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "14px", marginBottom: "6px" }}>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                    {/* Line 1: Display Name */}
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                      <h1 style={getCreatorDisplayNameStyle(cleanUname, creatorData?.display_name || creatorUsername, {
                        margin: 0,
                        fontSize: "22px",
                        fontWeight: "800",
                        letterSpacing: "-0.4px",
                        color: "#f4f4f5",
                        lineHeight: "1.2"
                      })}>
                        {creatorData?.display_name || creatorUsername}
                      </h1>
                    </div>

                    {/* Line 2: Username + Verified badge below Display Name */}
                    <div style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      marginTop: "2px",
                      marginBottom: "10px",
                      minWidth: 0
                    }}>
                      <span style={{
                        fontSize: "13.5px",
                        color: "#a1a1aa",
                        fontWeight: "500"
                      }}>
                        @{cleanUname}
                      </span>
                      {creatorData?.is_verified && <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />}
                    </div>

                    {/* Line 3: 3-Column Stats (Stops around half subscribe button, does NOT go below Avatar) */}
                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      maxWidth: "230px",
                      paddingRight: "8px"
                    }}>
                      <div
                        onClick={() => handleOpenFollowList("followers")}
                        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                        title="View followers"
                      >
                        <span style={{ fontSize: "17px", fontWeight: "800", color: "#f4f4f5", lineHeight: "1.2", fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', -apple-system, sans-serif" }}>
                          {formatStat(followersCount)}
                        </span>
                        <span style={{ fontSize: "12px", color: "#a1a1aa", fontWeight: "500", marginTop: "2px" }}>
                          Followers
                        </span>
                      </div>

                      <div
                        onClick={() => handleOpenFollowList("following")}
                        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                        title="View following"
                      >
                        <span style={{ fontSize: "17px", fontWeight: "800", color: "#f4f4f5", lineHeight: "1.2", fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', -apple-system, sans-serif" }}>
                          {formatStat(followingCount)}
                        </span>
                        <span style={{ fontSize: "12px", color: "#a1a1aa", fontWeight: "500", marginTop: "2px" }}>
                          Following
                        </span>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                        <span style={{ fontSize: "17px", fontWeight: "800", color: "#f4f4f5", lineHeight: "1.2", fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', -apple-system, sans-serif" }}>
                          {formatStat(likesCount)}
                        </span>
                        <span style={{ fontSize: "12px", color: "#a1a1aa", fontWeight: "500", marginTop: "2px" }}>
                          Likes
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Avatar on Right (Bigger TikTok style) */}
                  <div style={avatarContainerMobile}>
                    <StoryAvatar
                      username={creatorUsername}
                      avatarUrl={avatar}
                      displayName={creatorData?.display_name || creatorUsername}
                      size={98}
                      borderWidth={3}
                      onClick={handleAvatarTap}
                    />
                  </div>
                </div>

                {/* Action Buttons Row */}
                <div style={mobileActionButtonsRow}>
                  {!creatorData?.is_owner && (
                    <button
                      onClick={handleFollowToggle}
                      disabled={isFollowLoading}
                      style={{
                        ...mobileFollowBtn,
                        backgroundColor: isFollowing ? "rgba(255, 255, 255, 0.08)" : "#e4e4e7",
                        color: isFollowing ? "#a1a1aa" : "#09090b",
                        border: isFollowing ? "1px solid rgba(255, 255, 255, 0.12)" : "none"
                      }}
                    >
                      {isFollowLoading ? "..." : (isFollowing ? "Following" : "Follow")}
                    </button>
                  )}

                  {!isOwner && (canContactUser ? (
                    <button
                      type="button"
                      onClick={handleOpenMessage}
                      style={{
                        ...mobileSubscribeBtn,
                        backgroundColor: "#27272a",
                        color: "#d4d4d8",
                        border: "1px solid rgba(255, 255, 255, 0.08)"
                      }}
                    >
                      Message
                    </button>
                  ) : price > 0 ? (
                    <button
                      onClick={handleSubscribeToggle}
                      disabled={isSubscribing}
                      style={{
                        ...mobileSubscribeBtn,
                        backgroundColor: "#e11d48",
                        color: "#f4f4f5",
                        border: "none"
                      }}
                    >
                      Subscribe
                    </button>
                  ) : null)}

                  {/* User icon passport with plus sign positioned besides Subscribe button */}
                  <button
                    type="button"
                    onClick={handleToggleDiscoverCreators}
                    style={{
                      height: "44px",
                      width: "44px",
                      minWidth: "44px",
                      borderRadius: "22px",
                      backgroundColor: showDiscoverCreators ? "rgba(255, 255, 255, 0.18)" : "#27272a",
                      border: showDiscoverCreators ? "1px solid rgba(255, 255, 255, 0.28)" : "1px solid rgba(255, 255, 255, 0.08)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      flexShrink: 0,
                      transition: "all 0.2s ease"
                    }}
                    title="Discover creators"
                    aria-label="Discover creators"
                  >
                    <UserPlus size={19} color={showDiscoverCreators ? "#f4f4f5" : "#d4d4d8"} />
                  </button>
                </div>

                {/* Bio text brought BELOW the Follow/Subscribe button */}
                {creatorData?.creator_bio && (
                  <p style={{
                    fontSize: "13.5px",
                    color: "#e4e4e7",
                    lineHeight: "1.45",
                    margin: "8px 0 6px 0",
                    whiteSpace: "pre-line",
                    wordBreak: "break-word"
                  }}>
                    {renderBioWithLinks(creatorData.creator_bio)}
                  </p>
                )}

                {/* Links & Meta */}
                {(creatorData?.website || creatorData?.location) && (
                  <div style={metaRowStyle}>
                    {creatorData?.website && (
                      <a 
                        href={creatorData.website.startsWith("http://") || creatorData.website.startsWith("https://") ? creatorData.website : `https://${creatorData.website}`} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        style={websiteLinkStyle}
                      >
                        <Link2 size={13} color="#00aff0" />
                        <span>{creatorData.website.replace(/^https?:\/\//, "")}</span>
                      </a>
                    )}
                    {creatorData?.location && (
                      <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <MapPin size={13} color="#8e8e93" />
                        <span>{creatorData.location}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* DESKTOP HEADER */
              <div style={{ display: "flex", gap: "40px", alignItems: "flex-start", justifyContent: "space-between", padding: "14px 24px 10px 24px", marginBottom: "8px" }}>
                
                {/* Desktop Details on Left */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Line 1: Display Name */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                    <h1 style={getCreatorDisplayNameStyle(cleanUname, creatorData?.display_name || creatorUsername, {
                      fontSize: "34px",
                      fontWeight: "800",
                      letterSpacing: "-0.6px",
                      color: "#f4f4f5",
                      margin: 0,
                      lineHeight: "1.15"
                    })}>
                      {creatorData?.display_name || creatorUsername}
                    </h1>
                  </div>

                  {/* Line 2: Username + Verified badge below Display Name */}
                  <div style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    marginBottom: "14px"
                  }}>
                    <span style={{
                      fontSize: "15px",
                      color: "#a1a1aa",
                      fontWeight: "500"
                    }}>
                      @{cleanUname}
                    </span>
                    {creatorData?.is_verified && <TwitterVerifiedBadge size={15} style={{ flexShrink: 0 }} />}
                  </div>

                  {/* Line 3: Followers, following, likes count (TikTok style with labels below) */}
                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "36px",
                    marginTop: "4px",
                    marginBottom: "20px"
                  }}>
                    <div
                      onClick={() => handleOpenFollowList("followers")}
                      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                      title="View followers"
                    >
                      <span style={{ color: "#f4f4f5", fontSize: "20px", fontWeight: "800", lineHeight: "1.2", fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', -apple-system, sans-serif" }}>
                        {formatStat(followersCount)}
                      </span>
                      <span style={{ color: "#a1a1aa", fontSize: "13px", fontWeight: "500", marginTop: "2px" }}>
                        Followers
                      </span>
                    </div>

                    <div
                      onClick={() => handleOpenFollowList("following")}
                      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                      title="View following"
                    >
                      <span style={{ color: "#f4f4f5", fontSize: "20px", fontWeight: "800", lineHeight: "1.2", fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', -apple-system, sans-serif" }}>
                        {formatStat(followingCount)}
                      </span>
                      <span style={{ color: "#a1a1aa", fontSize: "13px", fontWeight: "500", marginTop: "2px" }}>
                        Following
                      </span>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                      <span style={{ color: "#f4f4f5", fontSize: "20px", fontWeight: "800", lineHeight: "1.2", fontFamily: "'TikTok Sans', 'Plus Jakarta Sans', -apple-system, sans-serif" }}>
                        {formatStat(likesCount)}
                      </span>
                      <span style={{ color: "#a1a1aa", fontSize: "13px", fontWeight: "500", marginTop: "2px" }}>
                        Likes
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "16px" }}>
                    {!creatorData?.is_owner && (
                      <button
                        onClick={handleFollowToggle}
                        disabled={isFollowLoading}
                        style={{
                          ...desktopFollowBtn,
                          backgroundColor: isFollowing ? "rgba(255, 255, 255, 0.08)" : "#e4e4e7",
                          color: isFollowing ? "#a1a1aa" : "#09090b",
                          border: isFollowing ? "1px solid rgba(255, 255, 255, 0.12)" : "none"
                        }}
                      >
                        {isFollowLoading ? "..." : (isFollowing ? "Following" : "Follow")}
                      </button>
                    )}

                    {!isOwner && (canContactUser ? (
                      <button
                        type="button"
                        onClick={handleOpenMessage}
                        style={{
                          ...desktopSubscribeBtn,
                          backgroundColor: "#27272a",
                          color: "#d4d4d8",
                          border: "1px solid rgba(255, 255, 255, 0.08)"
                        }}
                      >
                        Message
                      </button>
                    ) : price > 0 ? (
                      <button
                        onClick={handleSubscribeToggle}
                        disabled={isSubscribing}
                        style={{
                          ...desktopSubscribeBtn,
                          backgroundColor: "#e11d48",
                          color: "#f4f4f5",
                          border: "none"
                        }}
                      >
                        Subscribe
                      </button>
                    ) : null)}

                    {/* User icon passport with plus sign positioned besides Subscribe button */}
                    <button
                      type="button"
                      onClick={handleToggleDiscoverCreators}
                      style={{
                        height: "44px",
                        width: "44px",
                        minWidth: "44px",
                        borderRadius: "22px",
                        backgroundColor: showDiscoverCreators ? "rgba(255, 255, 255, 0.18)" : "#27272a",
                        border: showDiscoverCreators ? "1px solid rgba(255, 255, 255, 0.28)" : "1px solid rgba(255, 255, 255, 0.08)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        flexShrink: 0,
                        transition: "all 0.2s ease"
                      }}
                      title="Discover creators"
                      aria-label="Discover creators"
                    >
                      <UserPlus size={19} color={showDiscoverCreators ? "#f4f4f5" : "#d4d4d8"} />
                    </button>
                  </div>

                  {/* Bio directly BELOW the Follow/Subscribe button */}
                  {creatorData?.creator_bio && (
                    <p style={{
                      fontSize: "14.5px",
                      color: "#d4d4d8",
                      lineHeight: "1.48",
                      margin: "0 0 14px 0",
                      maxWidth: "600px",
                      whiteSpace: "pre-line",
                      wordBreak: "break-word"
                    }}>
                      {renderBioWithLinks(creatorData.creator_bio)}
                    </p>
                  )}

                  {/* Links & Meta */}
                  {(creatorData?.website || creatorData?.location) && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "center", fontSize: "13px", color: "#8e8e93" }}>
                      {creatorData?.website && (
                        <a 
                          href={creatorData.website.startsWith("http://") || creatorData.website.startsWith("https://") ? creatorData.website : `https://${creatorData.website}`} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          style={websiteLinkStyle}
                        >
                          <Link2 size={13} color="#00aff0" />
                          <span>{creatorData.website.replace(/^https?:\/\//, "")}</span>
                        </a>
                      )}
                      {creatorData?.location && (
                        <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                          <MapPin size={13} color="#8e8e93" />
                          <span>{creatorData.location}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Desktop Avatar on Right (Bigger TikTok style) */}
                <div style={{ flexShrink: 0, position: "relative" }}>
                  <StoryAvatar
                    username={creatorUsername}
                    avatarUrl={avatar}
                    displayName={creatorData?.display_name || creatorUsername}
                    size={150}
                    borderWidth={4}
                    onClick={handleAvatarTap}
                  />
                </div>

              </div>
            )}

            {/* 🌟 DISCOVER CREATORS SECTION (ALWAYS PRELOADED, INSTANT DISPLAY TOGGLE) */}
            <div style={{
              width: "100%",
              maxWidth: isDesktop ? "935px" : "100%",
              margin: isDesktop ? "0 auto 4px auto" : "0 0 2px 0",
              boxSizing: "border-box",
              display: showDiscoverCreators ? "block" : "none"
            }}>
              <DiscoverCreatorsSection 
                user={currentUser}
                excludeUsername={creatorData?.username || creatorUsername}
                onCreatorClick={(uname) => {
                  const currentScroll = isDesktop 
                    ? (desktopScrollRef.current?.scrollTop || 0)
                    : (mobileScrollRef.current?.scrollTop || 0);
                  saveCreatorScroll(normalizedTarget, currentScroll);
                  updateCachedCreator(normalizedTarget, {
                    showDiscoverCreators: true,
                    activeTab
                  });
                  window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
                }}
                onSeeAll={() => {
                  window.dispatchEvent(new CustomEvent("openDiscoverCreators"));
                }}
                title="Suggested Creators"
                style={{
                  margin: 0,
                  background: "transparent",
                  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                  borderBottom: "none",
                  padding: isDesktop ? "8px 24px" : "4px 10px"
                }}
              />
            </div>

            {/* 🌟 INSTAGRAM STORY HIGHLIGHTS TRAY */}
            <StoryHighlightsTray
              highlights={highlights}
              creator={creatorData}
              isOwner={Boolean(creatorData?.is_owner)}
              onHighlightCreated={(newHl) => {
                setHighlights((prev) => [newHl, ...prev.filter(h => h.id !== newHl.id && !h.is_auto)]);
              }}
              onHighlightDeleted={(deletedId) => {
                setHighlights((prev) => prev.filter(h => h.id !== deletedId));
              }}
              style={{
                padding: isDesktop ? "0 24px 8px 24px" : "2px 16px 4px 16px"
              }}
            />

            {/* 🌟 INSTAGRAM TABS */}
            <div style={{ 
              ...tabsContainerStyle, 
              justifyContent: isDesktop ? "center" : "space-around",
              gap: isDesktop ? "40px" : "0",
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
              top: isDesktop ? "53px" : "0px",
              zIndex: 90
            }}>
              <button 
                onClick={() => handleTabChange("posts")} 
                style={{ 
                  ...tabBtnStyle, 
                  borderTop: (isDesktop && activeTab === "posts") ? "1px solid #ffffff" : "none",
                  borderBottom: (!isDesktop && activeTab === "posts") ? "2px solid #ffffff" : "none",
                  opacity: activeTab === "posts" ? 1 : 0.4, 
                  color: activeTab === "posts" ? "#d4d4d8" : "#a8a8a8" 
                }}
              >
                <Grid3X3 size={isDesktop ? 16 : 22} />
                {isDesktop && <span style={{ fontSize: "12px", fontWeight: "700", letterSpacing: "1px" }}>POSTS</span>}
              </button>
              <button 
                onClick={() => handleTabChange("reposts")} 
                style={{ 
                  ...tabBtnStyle, 
                  borderTop: (isDesktop && activeTab === "reposts") ? "1px solid #ffffff" : "none",
                  borderBottom: (!isDesktop && activeTab === "reposts") ? "2px solid #ffffff" : "none",
                  opacity: activeTab === "reposts" ? 1 : 0.4, 
                  color: activeTab === "reposts" ? "#d4d4d8" : "#a8a8a8" 
                }}
              >
                <Repeat2 size={isDesktop ? 16 : 22} />
                {isDesktop && <span style={{ fontSize: "12px", fontWeight: "700", letterSpacing: "1px" }}>REPOSTS</span>}
              </button>
              <button 
                onClick={() => handleTabChange("reels")} 
                style={{ 
                  ...tabBtnStyle, 
                  borderTop: (isDesktop && activeTab === "reels") ? "1px solid #ffffff" : "none",
                  borderBottom: (!isDesktop && activeTab === "reels") ? "2px solid #ffffff" : "none",
                  opacity: activeTab === "reels" ? 1 : 0.4, 
                  color: activeTab === "reels" ? "#d4d4d8" : "#a8a8a8" 
                }}
              >
                <Film size={isDesktop ? 16 : 22} />
                {isDesktop && <span style={{ fontSize: "12px", fontWeight: "700", letterSpacing: "1px" }}>REELS</span>}
              </button>
              {isMonetizedCreator && (
                <button 
                  onClick={() => handleTabChange("premium")} 
                  style={{ 
                    ...tabBtnStyle, 
                    borderTop: (isDesktop && activeTab === "premium") ? "1px solid #ffffff" : "none",
                    borderBottom: (!isDesktop && activeTab === "premium") ? "2px solid #ffffff" : "none",
                    opacity: activeTab === "premium" ? 1 : 0.4, 
                    color: activeTab === "premium" ? "#d4d4d8" : "#a8a8a8" 
                  }}
                >
                  <Lock size={isDesktop ? 16 : 22} />
                  {isDesktop && <span style={{ fontSize: "12px", fontWeight: "700", letterSpacing: "1px" }}>VIP EXCLUSIVE</span>}
                </button>
              )}
            </div>

            {/* 🌟 3-COLUMN INSTAGRAM SQUARE MEDIA GRID */}
            {activeTab === "premium" && !hasAccess && price > 0 ? (
              <div style={premiumTabContainerStyle}>
                <div style={lockedBannerStyle}>
                  <div style={{ width: "56px", height: "56px", borderRadius: "50%", backgroundColor: "rgba(255, 215, 0, 0.12)", border: "1px solid rgba(255, 215, 0, 0.3)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "16px" }}>
                    <Lock size={26} color="#FFD700" />
                  </div>
                  <h3 style={{ margin: "0 0 6px 0", fontSize: "18px", fontWeight: "800", color: "#d4d4d8" }}>
                    VIP Exclusive Drops
                  </h3>
                  <p style={{ margin: "0 0 20px 0", color: "#8e8e93", fontSize: "13px", maxWidth: "340px", lineHeight: "1.5" }}>
                    Subscribe to @{creatorData?.username || creatorUsername} to unlock private full-length videos, uncensored drops, and member-only updates.
                  </p>
                  <button 
                    onClick={handleSubscribeToggle}
                    style={unlockNowBtnStyle}
                  >
                    <span>Subscribe</span>
                  </button>
                </div>
              </div>
            ) : (
              loadingMoreVideos && displayedVideos.length === 0 ? (
                <div style={{ ...loaderCenterStyle, padding: "80px 20px" }}>
                  <Loader2 size={32} className="animate-spin" color="#FFD700" />
                  <span style={{ marginTop: "12px", color: "#8e8e93", fontSize: "14px" }}>
                    {activeTab === "premium" ? "Loading VIP exclusive drops..." : activeTab === "reposts" ? "Loading reposts..." : "Loading posts..."}
                  </span>
                </div>
              ) : displayedVideos.length === 0 ? (
                <div style={emptyVideosStyle}>
                  <div style={{ width: "56px", height: "56px", borderRadius: "50%", border: "2px solid #333", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "12px" }}>
                    {activeTab === "premium" ? <Lock size={26} color="#FFD700" /> : activeTab === "reposts" ? <Repeat2 size={26} color="#555" /> : <Grid3X3 size={26} color="#555" />}
                  </div>
                  <span style={{ color: "#d4d4d8", fontWeight: "700", fontSize: "15px" }}>
                    {activeTab === "premium" ? "No VIP Exclusive Drops Yet" : activeTab === "reposts" ? "No Reposts Yet" : "No Posts Yet"}
                  </span>
                  <span style={{ marginTop: "4px", color: "#8e8e93", fontSize: "13px" }}>
                    {activeTab === "premium" 
                      ? `When @${creatorUsername} publishes VIP exclusive drops, they will appear here.`
                      : activeTab === "reposts"
                      ? `When @${creatorUsername} reposts fellow creators, they will appear here.`
                      : `When @${creatorUsername} uploads posts or reels, they will appear here.`}
                  </span>
                </div>
              ) : (
                <div style={{ 
                  padding: (activeTab === "posts" || activeTab === "reposts") ? "0 0 30px 0" : (isDesktop ? "16px 12px 30px 12px" : "14px 4px 24px 4px"),
                  width: "100%",
                  boxSizing: "border-box"
                }}>
                  {(activeTab === "posts" || activeTab === "reposts") ? (
                    <div style={{
                      width: "100%"
                    }}>
                      {displayedVideos.map((v, idx) => (
                        <FeedPost 
                          key={`${v.reposted_by?.id ? `rp-${v.reposted_by.id}-` : ""}${v.chat_id || ''}:${v.message_id || v.id || idx}`}
                          video={v}
                          priority={idx < 2}
                          isLast={idx === displayedVideos.length - 1}
                          onVideoClick={(vData) => handleVideoCardClick(vData)}
                          onCommentClick={(vData) => {
                            if (onCommentClick) {
                              onCommentClick(vData);
                            } else {
                              window.dispatchEvent(new CustomEvent("openCommentModal", { detail: { video: vData } }));
                            }
                          }}
                          isAnyModalOpen={isAnyModalOpen}
                          onCreatorClick={(handle, opts) => {
                            if (opts?.autoSubscribe) {
                              setShowSubscribeModal(true);
                              return;
                            }
                            const cleanHandle = String(handle || "").replace(/^@/, "").trim().toLowerCase();
                            const currentHandle = String(creatorData?.username || creatorUsername || "").replace(/^@/, "").trim().toLowerCase();
                            if (cleanHandle && cleanHandle !== currentHandle) {
                              const currentScroll = isDesktop
                                ? (desktopScrollRef.current?.scrollTop || 0)
                                : (mobileScrollRef.current?.scrollTop || 0);
                              saveCreatorScroll(normalizedTarget, currentScroll);
                              updateCachedCreator(normalizedTarget, {
                                showDiscoverCreators,
                                activeTab
                              });
                              window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: { username: cleanHandle } }));
                            }
                          }}
                          onReportClick={(vData) => {
                            if (!localStorage.getItem("token")) return promptLogin("report");
                            setReportedVideo(vData);
                          }}
                          onOptionsClick={(vData) => setOptionsVideo(vData)}
                          user={currentUser}
                        />
                      ))}
                    </div>
                  ) : (
                    <div style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                      gap: isDesktop ? "6px" : "4px",
                      alignItems: "start",
                      width: "100%"
                    }}>
                      {displayedVideos.map((v, idx) => (
                        <VideoCard 
                          key={`${v.chat_id}:${v.message_id}`}
                          video={v}
                          priority={idx < 2}
                          onOpen={(vData, e) => handleVideoCardClick(vData, e)}
                          showDetails={false}
                        />
                      ))}
                    </div>
                  )}

                  {hasMoreVideos && (
                    <div ref={loaderSentinelRef} style={{ display: "flex", justifyContent: "center", padding: "24px 0", color: "#d4d4d8", width: "100%" }}>
                      <Loader2 size={24} className="animate-spin" color="var(--primary-color, #e11d48)" />
                    </div>
                  )}
                </div>
              )
            )}

    </>
  );

  const profileModalContent = (
    <div
      ref={!isDesktop ? mobileScrollRef : null}
      onScroll={!isDesktop ? handleProfileScroll : undefined}
      style={{
        ...containerStyle,
        zIndex: zIndex || 1000040,
        overflow: isDesktop ? "hidden" : undefined,
        overflowY: isDesktop ? "hidden" : "auto",
        overflowX: "clip",
        overscrollBehaviorY: "contain"
      }}
    >
      {isDesktop ? (
        <div style={desktopContainerStyle}>
          <div style={desktopInnerWrapperStyle}>
            {/* 1. LEFT SIDEBAR */}
            <DesktopLeftSidebar
              user={currentUser}
              activeNav="creators"
              onNavigateHome={() => {
                onClose();
                window.location.href = "/";
              }}
              onProfileClick={() => {
                onClose();
                window.location.href = "/?tab=profile";
              }}
              onOpenDiscover={() => {
                onClose();
                window.dispatchEvent(new CustomEvent("openDiscoverCreatorsModal"));
              }}
              onPostClick={onClose}
              onSelectCategory={(catId) => {
                onClose();
                window.location.href = `/?tab=explore&category=${catId}`;
              }}
              onTabSwitch={(tab) => {
                onClose();
                if (tab === "community") window.location.href = "/?tab=explore&sub=community";
                else window.location.href = "/?tab=explore";
              }}
            />

            {/* 2. MIDDLE CREATOR PROFILE COLUMN */}
            <div
              ref={desktopScrollRef}
              className="custom-scrollbar"
              style={desktopCenterProfileRailStyle}
              onScroll={handleProfileScroll}
            >
              {/* Desktop Sticky Header with Back Button & Scroll-Revealed Creator Identity */}
              <div style={desktopProfileStickyHeaderStyle}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                  <button 
                    onClick={onClose} 
                    style={desktopBackBtnStyle} 
                    title="Back"
                    aria-label="Back"
                  >
                    <ArrowLeft size={24} strokeWidth={2.6} color="#f4f4f5" />
                  </button>

                  {!loading && !error && creatorData && (
                    <div
                      onClick={scrollToProfileTop}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "9px",
                        minWidth: 0,
                        cursor: "pointer",
                        opacity: showScrolledHeader ? 1 : 0,
                        transform: showScrolledHeader ? "translate3d(0, 0, 0)" : "translate3d(0, 6px, 0)",
                        pointerEvents: showScrolledHeader ? "auto" : "none",
                        transition: "opacity 0.18s ease, transform 0.18s ease"
                      }}
                    >
                      <img
                        src={avatar}
                        onError={(e) => handleAvatarError(e, creatorData?.display_name || cleanUname, creatorData?.id || cleanUname)}
                        alt={creatorData?.display_name || creatorUsername}
                        style={{
                          width: "30px",
                          height: "30px",
                          borderRadius: "50%",
                          objectFit: "cover",
                          backgroundColor: "#27272a",
                          border: "1px solid rgba(255, 255, 255, 0.14)",
                          flexShrink: 0
                        }}
                      />
                      <span
                        style={getCreatorDisplayNameStyle(cleanUname, creatorData?.display_name || creatorUsername, {
                          fontSize: "16px",
                          fontWeight: "800",
                          color: "#f4f4f5",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis"
                        })}
                      >
                        {creatorData?.display_name || creatorUsername}
                      </span>
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                  {!creatorData?.is_owner && isMonetizedCreator && creatorData?.allow_tips !== false && (
                    <button 
                      onClick={handleOpenTipModal} 
                      style={desktopHeaderIconBtnStyle} 
                      title="Send Tip"
                    >
                      <Heart size={18} fill="#f91880" color="#f91880" />
                    </button>
                  )}
                  <button onClick={handleShare} style={desktopHeaderIconBtnStyle} title="Share Profile">
                    <Share2 size={18} color="#d4d4d8" />
                  </button>
                </div>
              </div>

              {/* Main Body */}
              {loading ? (
                <div style={loaderCenterStyle}>
                  <Loader2 size={32} className="animate-spin" color="#0095f6" />
                  <span style={{ marginTop: "12px", color: "#8e8e93", fontSize: "14px" }}>Loading profile...</span>
                </div>
              ) : error ? (
                <div style={errorCenterStyle}>
                  <span style={{ fontSize: "16px", color: "#d4d4d8", fontWeight: "700" }}>Profile Not Found</span>
                  <p style={{ color: "#8e8e93", fontSize: "13px", marginTop: "4px" }}>The requested account could not be found.</p>
                  <button onClick={onClose} style={errorBackBtnStyle}>Back to Feed</button>
                </div>
              ) : (
                <PullToRefresh scrollRef={desktopScrollRef} onRefresh={handleRefresh}>
                  <div style={{ paddingBottom: "60px" }}>
                    {renderProfileBody()}
                  </div>
                </PullToRefresh>
              )}
            </div>

            {/* 3. RIGHT SIDEBAR */}
            <DesktopRightSidebar
              user={currentUser}
              onCreatorClick={(uname) => {
                if (uname.toLowerCase() !== normalizedTarget) {
                  const currentScroll = desktopScrollRef.current?.scrollTop || 0;
                  saveCreatorScroll(normalizedTarget, currentScroll);
                  updateCachedCreator(normalizedTarget, {
                    showDiscoverCreators,
                    activeTab
                  });
                  window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
                }
              }}
              onVideoClick={(v) => {
                const currentScroll = isDesktop 
                  ? (desktopScrollRef.current?.scrollTop || 0)
                  : (mobileScrollRef.current?.scrollTop || 0);
                saveCreatorScroll(normalizedTarget, currentScroll);
                updateCachedCreator(normalizedTarget, {
                  showDiscoverCreators,
                  activeTab
                });
                if (onVideoClick) onVideoClick(v);
              }}
              onOpenDiscover={() => {
                onClose();
                window.dispatchEvent(new CustomEvent("openDiscoverCreatorsModal"));
              }}
              onSelectTopic={(catId) => {
                onClose();
                window.location.href = `/?tab=explore&category=${catId}`;
              }}
              onSearchSubmit={(q) => {
                onClose();
                window.location.href = `/?tab=explore&q=${encodeURIComponent(q)}`;
              }}
            />
          </div>
        </div>
      ) : (
        <>
          {/* Top Navbar with TikTok-style Scroll-Revealed Avatar & Display Name */}
          <div style={topNavStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
              <button onClick={onClose} style={navBackBtnTapArea} title="Back" aria-label="Back">
                <ArrowLeft size={28} strokeWidth={2.7} color="#f4f4f5" />
              </button>

              {!loading && !error && creatorData && (
                <div
                  onClick={scrollToProfileTop}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    minWidth: 0,
                    cursor: "pointer",
                    opacity: showScrolledHeader ? 1 : 0,
                    transform: showScrolledHeader ? "translate3d(0, 0, 0)" : "translate3d(0, 6px, 0)",
                    pointerEvents: showScrolledHeader ? "auto" : "none",
                    transition: "opacity 0.18s ease, transform 0.18s ease"
                  }}
                >
                  <img
                    src={avatar}
                    onError={(e) => handleAvatarError(e, creatorData?.display_name || cleanUname, creatorData?.id || cleanUname)}
                    alt={creatorData?.display_name || creatorUsername}
                    style={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      objectFit: "cover",
                      backgroundColor: "#27272a",
                      border: "1px solid rgba(255, 255, 255, 0.14)",
                      flexShrink: 0
                    }}
                  />
                  <span
                    style={getCreatorDisplayNameStyle(cleanUname, creatorData?.display_name || creatorUsername, {
                      fontSize: "15px",
                      fontWeight: "800",
                      color: "#f4f4f5",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis"
                    })}
                  >
                    {creatorData?.display_name || creatorUsername}
                  </span>
                </div>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
              {!creatorData?.is_owner && isMonetizedCreator && creatorData?.allow_tips !== false && (
                <button 
                  onClick={handleOpenTipModal} 
                  style={navBtnStyle} 
                  title="Send Tip"
                >
                  <Heart size={20} fill="#f91880" color="#f91880" />
                </button>
              )}
              <button onClick={handleShare} style={navBtnStyle} title="Share Profile">
                <Share2 size={20} color="#d4d4d8" />
              </button>
            </div>
          </div>

          {loading ? (
            <div style={loaderCenterStyle}>
              <Loader2 size={32} className="animate-spin" color="#0095f6" />
              <span style={{ marginTop: "12px", color: "#8e8e93", fontSize: "14px" }}>Loading profile...</span>
            </div>
          ) : error ? (
            <div style={errorCenterStyle}>
              <span style={{ fontSize: "16px", color: "#d4d4d8", fontWeight: "700" }}>Profile Not Found</span>
              <p style={{ color: "#8e8e93", fontSize: "13px", marginTop: "4px" }}>The requested account could not be found.</p>
              <button onClick={onClose} style={errorBackBtnStyle}>Back to Feed</button>
            </div>
          ) : (
            <div style={scrollContentStyle}>
              <PullToRefresh scrollRef={mobileScrollRef} onRefresh={handleRefresh}>
                <div style={profileInnerContainer}>
                  {renderProfileBody()}
                </div>
              </PullToRefresh>
            </div>
          )}
        </>
      )}

      {/* Tip Modal */}
      {showTipModal && (
        <CreatorTipModal 
          creator={creatorData}
          onClose={() => setShowTipModal(false)}
          onTipSuccess={(amt) => {
            showToast(`🎉 Successfully sent $${amt.toLocaleString()} tip to @${creatorData?.username}!`, "success");
          }}
        />
      )}

      {/* Subscribe Modal (NOWPayments Crypto Flow) */}
      {showSubscribeModal && (
        <CreatorSubscribeModal 
          creator={creatorData}
          onClose={() => setShowSubscribeModal(false)}
          onSubscribeSuccess={() => {
            setIsSubscribed(true);
            setSubscribersCount(prev => prev + 1);
            if (onSubscriptionUpdated) onSubscriptionUpdated();
            window.dispatchEvent(new CustomEvent("refreshUser"));
          }}
        />
      )}

      {/* 🌟 POST OPTIONS MODAL (X-Style Bottom Sheet) */}
      {optionsVideo && (
        <PostOptionsModal
          isOpen={Boolean(optionsVideo)}
          video={optionsVideo}
          currentUser={currentUser}
          isFollowing={isFollowing}
          onClose={() => setOptionsVideo(null)}
          onReport={(v) => {
            setOptionsVideo(null);
            if (!localStorage.getItem("token")) return promptLogin("report");
            setReportedVideo(v || optionsVideo);
          }}
          onNotInterested={() => setOptionsVideo(null)}
          onFollowToggle={handleFollowToggle}
          onDelete={handleDeletePost}
        />
      )}

      {/* 🚩 REPORT VIDEO MODAL */}
      {reportedVideo && (
        <ReportModal
          isOpen={Boolean(reportedVideo)}
          video={reportedVideo}
          onClose={() => setReportedVideo(null)}
        />
      )}

      {/* 👥 FOLLOWERS / FOLLOWING LIST MODAL */}
      {followListTab && (
        <FollowListModal
          username={creatorData?.username || creatorUsername}
          displayName={creatorData?.display_name || creatorUsername}
          initialTab={followListTab}
          followersCount={followersCount}
          followingCount={followingCount}
          currentUser={currentUser}
          isOwner={isOwner}
          onClose={handleCloseFollowList}
          onTabChange={handleFollowListTabChange}
          onSelectUser={(uname) => {
            const cleanTarget = String(uname || "").replace(/^@/, "").trim();
            if (!cleanTarget) return;
            if (cleanTarget.toLowerCase() === cleanUname) {
              handleCloseFollowList();
              return;
            }
            followListTabRef.current = null;
            setFollowListTab(null);
            window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: { username: cleanTarget } }));
          }}
          onCountsChange={({ followersDelta = 0, followingDelta = 0 }) => {
            if (followersDelta) setFollowersCount(prev => Math.max(0, prev + followersDelta));
            if (followingDelta) setFollowingCount(prev => Math.max(0, prev + followingDelta));
          }}
        />
      )}

      {/* 🖼️ FULL PROFILE PICTURE PREVIEW LIGHTBOX */}
      {showAvatarPreview && (
        <div
          onClick={handleCloseAvatarPreview}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            return false;
          }}
          onDragStart={(e) => e.preventDefault()}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000260,
            backgroundColor: "rgba(9, 9, 11, 0.56)",
            backdropFilter: "blur(26px) saturate(135%)",
            WebkitBackdropFilter: "blur(26px) saturate(135%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: isDesktop ? "56px" : "44px 36px",
            boxSizing: "border-box",
            animation: "avatarLightboxFadeIn 0.22s ease-out forwards",
            userSelect: "none",
            WebkitUserSelect: "none",
            WebkitTouchCallout: "none",
            touchAction: "manipulation"
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCloseAvatarPreview();
            }}
            aria-label="Close profile picture"
            style={{
              position: "absolute",
              top: "max(18px, env(safe-area-inset-top))",
              right: "18px",
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              border: "1px solid rgba(255, 255, 255, 0.14)",
              backgroundColor: "rgba(24, 24, 27, 0.55)",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
              color: "#f4f4f5",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              zIndex: 2,
              WebkitTapHighlightColor: "transparent"
            }}
          >
            <X size={20} strokeWidth={2.2} />
          </button>

          {(() => {
            const previewSrc = avatar;
            const isSvgSrc = previewImgMeta.isSvg || String(previewSrc || "").startsWith("data:image/svg+xml");
            const isSmallSquare =
              previewImgMeta.width > 0 &&
              previewImgMeta.width < 260 &&
              previewImgMeta.height < 260;

            return (
              <div
                onClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  return false;
                }}
                onDragStart={(e) => e.preventDefault()}
                style={{
                  position: "relative",
                  display: "inline-flex",
                  borderRadius: "18px",
                  overflow: "hidden",
                  boxShadow: "0 28px 70px rgba(0, 0, 0, 0.85), 0 12px 30px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.08)",
                  backgroundColor: isSvgSrc ? "#18181b" : "transparent",
                  animation: "avatarLightboxPopIn 0.26s cubic-bezier(0.16, 1, 0.3, 1) forwards",
                  userSelect: "none",
                  WebkitUserSelect: "none",
                  WebkitTouchCallout: "none"
                }}
              >
                <img
                  src={previewSrc}
                  alt={creatorData?.display_name || creatorUsername}
                  draggable={false}
                  onDragStart={(e) => e.preventDefault()}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    return false;
                  }}
                  onLoad={(e) => {
                    const nw = e.currentTarget.naturalWidth || 0;
                    const nh = e.currentTarget.naturalHeight || 0;
                    const currentSrc = e.currentTarget.currentSrc || e.currentTarget.src || "";
                    setPreviewImgMeta({
                      width: nw,
                      height: nh,
                      isSvg: currentSrc.startsWith("data:image/svg+xml") || nw === 0
                    });
                  }}
                  onError={(e) => handleAvatarError(e, creatorData?.display_name || cleanUname, cleanUname)}
                  style={{
                    display: "block",
                    width: isSvgSrc
                      ? (isDesktop ? "320px" : "min(70vw, 280px)")
                      : (isSmallSquare ? (isDesktop ? "300px" : "min(68vw, 260px)") : "auto"),
                    height: isSvgSrc
                      ? (isDesktop ? "320px" : "min(70vw, 280px)")
                      : "auto",
                    maxWidth: isDesktop ? "min(66vw, 440px)" : "min(76vw, 330px)",
                    maxHeight: isDesktop ? "66vh" : "60vh",
                    objectFit: "contain",
                    pointerEvents: "none",
                    userSelect: "none",
                    WebkitUserSelect: "none",
                    WebkitTouchCallout: "none",
                    WebkitUserDrag: "none"
                  }}
                />
                {/* Transparent shield blocks direct touch/context-menu save prompts on the image */}
                <div
                  aria-hidden="true"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    return false;
                  }}
                  onDragStart={(e) => e.preventDefault()}
                  style={{
                    position: "absolute",
                    inset: 0,
                    zIndex: 1,
                    userSelect: "none",
                    WebkitUserSelect: "none",
                    WebkitTouchCallout: "none"
                  }}
                />
              </div>
            );
          })()}
        </div>
      )}

      <style>{`
        @keyframes creatorModalSlideUp {
          from {
            opacity: 0;
            transform: translateY(24px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes avatarLightboxFadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
        @keyframes avatarLightboxPopIn {
          from {
            opacity: 0;
            transform: scale(0.92);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
      `}</style>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(profileModalContent, document.body)
    : profileModalContent;
}

// 🖌 Styles (Clean AMOLED Instagram Dark Theme)
const containerStyle = {
  position: "fixed",
  inset: 0,
  height: "100dvh",
  minHeight: "100%",
  zIndex: 1000040,
  backgroundColor: "#09090b",
  display: "flex",
  flexDirection: "column",
  overscrollBehavior: "contain",
  touchAction: "pan-y",
  animation: "creatorModalSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards"
};

const topNavStyle = {
  height: "48px",
  padding: "0 16px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  backgroundColor: "rgba(9, 9, 11, 0.94)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
  position: "sticky",
  top: 0,
  zIndex: 100,
  flexShrink: 0
};

// 🟢 Invisible Tap Area for Mobile Back Arrow (>= 48px touch target with negative margin extension)
const navBackBtnTapArea = {
  background: "none",
  border: "none",
  cursor: "pointer",
  minWidth: "48px",
  minHeight: "48px",
  width: "48px",
  height: "48px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "0",
  margin: "0 0 0 -10px",
  outline: "none",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const navBtnStyle = { 
  background: "none", 
  border: "none", 
  cursor: "pointer", 
  minWidth: "40px",
  minHeight: "40px",
  padding: "6px", 
  display: "flex", 
  alignItems: "center",
  justifyContent: "center",
  outline: "none",
  touchAction: "manipulation"
};
const topNavNameStyle = { fontWeight: "700", fontSize: "16px", color: "#d4d4d8" };
const scrollContentStyle = { paddingBottom: "60px" };

const profileInnerContainer = {
  maxWidth: "935px",
  margin: "0 auto",
  width: "100%"
};

// Story Gradient Rings & Avatar
const avatarContainerMobile = {
  position: "relative",
  flexShrink: 0
};

const storyGradientRingMobile = {
  borderRadius: "50%",
  display: "inline-block",
  flexShrink: 0
};

const avatarInnerCircleMobile = {
  width: "84px",
  height: "84px",
  borderRadius: "50%",
  border: "1.5px solid rgba(255, 255, 255, 0.12)",
  overflow: "hidden",
  backgroundColor: "#1c1c1e"
};

const storyGradientRingDesktop = {
  borderRadius: "50%",
  display: "inline-block"
};

const avatarInnerCircleDesktop = {
  width: "132px",
  height: "132px",
  borderRadius: "50%",
  border: "2px solid rgba(255, 255, 255, 0.12)",
  overflow: "hidden",
  backgroundColor: "#1c1c1e"
};

const verifiedBadgeStyle = {
  position: "absolute",
  bottom: "0px",
  right: "0px",
  backgroundColor: "#000",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1px"
};

const categoryBadgeStyle = {
  fontSize: "9.5px",
  fontWeight: "600",
  color: "#00aff0",
  background: "rgba(0, 175, 240, 0.12)",
  padding: "1px 6px",
  borderRadius: "6px",
  whiteSpace: "nowrap",
  flexShrink: 0,
  lineHeight: "1.2"
};

// Stat Columns & Rows
const statsContainerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-around",
  padding: "14px 0",
  marginTop: "14px",
  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
  borderBottom: "1px solid rgba(255, 255, 255, 0.08)"
};

const statDividerStyle = {
  width: "1px",
  height: "24px",
  backgroundColor: "rgba(255, 255, 255, 0.1)"
};

const metaRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "14px",
  alignItems: "center",
  fontSize: "12.5px",
  color: "#8e8e93",
  marginTop: "12px"
};

const statColStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center"
};

const statNumberStyle = {
  fontSize: "17px",
  fontWeight: "700",
  color: "#d4d4d8"
};

const statLabelStyle = {
  fontSize: "13px",
  color: "#a8a8a8",
  marginTop: "1px",
  fontWeight: "400"
};

// Badges and Links
const creatorBadgeTagStyle = {
  fontSize: "9px",
  fontWeight: "800",
  color: "#FFD700",
  backgroundColor: "rgba(255, 215, 0, 0.12)",
  border: "1px solid rgba(255, 215, 0, 0.3)",
  borderRadius: "4px",
  padding: "2px 6px",
  letterSpacing: "0.5px"
};

const websiteLinkStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  color: "#00aff0",
  textDecoration: "none",
  fontSize: "13px",
  fontWeight: "600"
};

// Mobile Action Buttons
const mobileActionButtonsRow = {
  display: "flex",
  gap: "8px",
  marginTop: "8px",
  marginBottom: "4px"
};

const mobileFollowBtn = {
  flex: 1,
  height: "44px",
  borderRadius: "22px",
  fontSize: "15px",
  fontWeight: "700",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "all 0.2s ease"
};

const mobileSubscribeBtn = {
  flex: 1,
  height: "44px",
  borderRadius: "22px",
  fontSize: "15px",
  fontWeight: "700",
  border: "none",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const mobileSecondaryBtn = {
  height: "44px",
  padding: "0 18px",
  backgroundColor: "#262626",
  color: "#d4d4d8",
  border: "1px solid #363636",
  borderRadius: "22px",
  fontSize: "14px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer"
};

const mobileIconBtn = {
  height: "44px",
  width: "44px",
  backgroundColor: "#262626",
  border: "1px solid #363636",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  flexShrink: 0
};

// Desktop Action Buttons
const desktopFollowBtn = {
  height: "44px",
  padding: "0 28px",
  borderRadius: "22px",
  fontSize: "15px",
  fontWeight: "700",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "all 0.2s ease"
};

const desktopSubscribeBtn = {
  height: "44px",
  padding: "0 28px",
  borderRadius: "22px",
  fontSize: "15px",
  fontWeight: "700",
  border: "none",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const desktopSecondaryBtn = {
  height: "44px",
  padding: "0 20px",
  backgroundColor: "#262626",
  color: "#d4d4d8",
  border: "1px solid #363636",
  borderRadius: "22px",
  fontSize: "14px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer"
};

const desktopIconBtnStyle = {
  background: "#262626",
  border: "1px solid #363636",
  borderRadius: "22px",
  width: "44px",
  height: "44px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

// Tabs
const tabsContainerStyle = {
  display: "flex",
  position: "sticky",
  top: 0,
  background: "#09090b",
  zIndex: 90
};

const tabBtnStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "4px",
  background: "none",
  border: "none",
  padding: "9px 0",
  cursor: "pointer",
  flex: 1,
  transition: "all 0.15s ease"
};

// Empty & Locked States
const emptyVideosStyle = {
  padding: "80px 20px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center"
};

const premiumTabContainerStyle = {
  padding: "50px 16px",
  display: "flex",
  justifyContent: "center"
};

const lockedBannerStyle = {
  backgroundColor: "#16181c",
  border: "1px solid #262626",
  borderRadius: "16px",
  padding: "36px 24px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  width: "100%",
  maxWidth: "400px"
};

const unlockNowBtnStyle = {
  background: "#e11d48",
  color: "#d4d4d8",
  border: "none",
  borderRadius: "8px",
  padding: "10px 24px",
  fontWeight: "700",
  fontSize: "14px",
  cursor: "pointer",
  boxShadow: "0 2px 12px rgba(225, 29, 72, 0.25)"
};

const loaderCenterStyle = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "300px"
};

const errorCenterStyle = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  padding: "40px",
  textAlign: "center"
};

const errorBackBtnStyle = {
  marginTop: "16px",
  backgroundColor: "#262626",
  color: "#d4d4d8",
  border: "1px solid #363636",
  borderRadius: "8px",
  padding: "8px 18px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: "600"
};

// 🌟 DESKTOP 3-COLUMN LAYOUT STYLES (Twitter/X Inspired)
const desktopContainerStyle = {
  display: "flex",
  justifyContent: "center",
  width: "100%",
  height: "100vh",
  overflow: "hidden",
  background: "var(--bg-color)"
};

const desktopInnerWrapperStyle = {
  display: "flex",
  justifyContent: "center",
  width: "100%",
  maxWidth: "1420px",
  height: "100vh",
  position: "relative"
};

const desktopCenterProfileRailStyle = {
  flex: 1,
  maxWidth: "680px",
  width: "100%",
  minWidth: 0,
  height: "100vh",
  overflowY: "auto",
  borderLeft: "1px solid var(--border-color)",
  borderRight: "1px solid var(--border-color)",
  display: "flex",
  flexDirection: "column",
  position: "relative",
  background: "var(--bg-color)"
};

const desktopProfileStickyHeaderStyle = {
  position: "sticky",
  top: 0,
  zIndex: 95,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "10px 20px",
  backgroundColor: "rgba(9, 9, 11, 0.82)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  borderBottom: "1px solid var(--border-color)",
  minHeight: "53px",
  boxSizing: "border-box"
};

const desktopProfileHeaderTitleStyle = {
  fontSize: "18px",
  fontWeight: "800",
  color: "#f4f4f5",
  letterSpacing: "-0.3px",
  margin: 0
};

const desktopBackBtnStyle = {
  background: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  borderRadius: "50%",
  minWidth: "42px",
  minHeight: "42px",
  width: "42px",
  height: "42px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease",
  flexShrink: 0
};

const desktopHeaderIconBtnStyle = {
  background: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  borderRadius: "50%",
  width: "36px",
  height: "36px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

