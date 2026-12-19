import React, { useState, useEffect, useLayoutEffect, useCallback, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { 
  ArrowLeft, Heart, Lock, Grid3X3, Repeat2,
  MapPin, Globe, Sparkles, Send, Play, Loader2,
  Film, Link2, Check, ChevronDown, ChevronRight, Plus, UserPlus, X, Gift, MoreHorizontal, Settings
} from "lucide-react";
import { FaTelegram, FaWhatsapp, FaXTwitter } from "react-icons/fa6";
import { AtelierShareGlyph } from "./AtelierIdentity";
import { getNextOverlayZIndex } from "../utils/zIndex";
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
import StoryComposerModal from "./StoryComposerModal";
import { pickVideoFileDirectly, pickStoryMediaDirectly } from "../utils/directMediaPicker";
import DiscoverCreatorsSection from "./DiscoverCreatorsSection";
import FollowListModal from "./FollowListModal";
import DesktopLeftSidebar from "./DesktopLeftSidebar";
import DesktopRightSidebar from "./DesktopRightSidebar";
import PullToRefresh from "./PullToRefresh";
import { StarMark } from "./StarEmblems";
import { promptLogin, showToast, promptEmailVerification, showConfirm, openShareSheet, copyToClipboard } from "../utils/toast";
import { buildExternalShareTargets } from "../utils/shareChannels";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { formatStars, getPremiumVideoUnlockStars, openPremiumUnlockModal } from "../utils/stars";
import { isUserSubscribedToCreator } from "../utils/subscription";
import { CALM_LINK_BLUE, PROFILE_LINK_STYLE, renderBioWithLinks, resolveCreatorTelegramLink } from "../utils/bioLinks";
import { warmGalleryThumbnails } from "../utils/galleryPrefetch";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import { useScrollLock } from "../utils/scrollLock";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import SwipeTabPager from "./SwipeTabPager";
import { 
  getCachedCreator, 
  setCachedCreator, 
  updateCachedCreator, 
  clearCreatorCache,
  saveCreatorScroll, 
  getCreatorScroll, 
  getGlobalFollow, 
  setGlobalFollow 
} from "../utils/creatorProfileCache";
import { trackEvent } from "../utils/behaviorTracker";
import { navigateSpa } from "../utils/viewer";

const SettingsView = lazy(() => import("./SettingsView"));
const EditProfileModal = lazy(() => import("./EditProfileModal"));
const CreatorStudioModal = lazy(() => import("./CreatorStudioModal"));
const CreatorUploadModal = lazy(() => import("./CreatorUploadModal"));

const navigateFromCreatorDesktop = (detail, fallbackUrl, onFallbackClose) => {
  if (typeof window !== "undefined" && window.__nhmSpaTabHandlerActive) {
    navigateSpa(detail, fallbackUrl);
    return;
  }
  onFallbackClose?.();
  if (typeof window !== "undefined") {
    window.location.href = fallbackUrl;
  }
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
  isCoveredByOverlay = false,
  isActive = true,
  isExiting = false,
  zIndex
}) {
  const normalizedTarget = String(creatorUsername || "").toLowerCase().replace(/^@/, "").trim();
  const initialCache = getCachedCreator(normalizedTarget);

  const [creatorData, setCreatorData] = useState(() => initialCache?.creatorData || null);
  const [videos, setVideos] = useState(() => initialCache?.videos || []);
  const [loading, setLoading] = useState(() => !initialCache || !initialCache.creatorData);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("posts");
  const [tabSlideDir, setTabSlideDir] = useState(null);
  const creatorTabShiftRef = useRef(null);
  const [isFollowing, setIsFollowing] = useState(() => initialCache ? getGlobalFollow(normalizedTarget, Boolean(initialCache.isFollowing)) : false);
  const [followersCount, setFollowersCount] = useState(() => initialCache?.followersCount || 0);
  const [followingCount, setFollowingCount] = useState(() => initialCache?.followingCount || 0);
  const [followListTab, setFollowListTab] = useState(() => {
    const st = window.history.state || {};
    return (st.creatorFollowList && st.creatorFollowListUser === normalizedTarget) ? st.creatorFollowList : null;
  });
  const followListPresence = useMotionPresence(followListTab, MOTION_DURATIONS.pop);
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
  const [subOverlayZIndex, setSubOverlayZIndex] = useState(() => getNextOverlayZIndex());

  useEffect(() => {
    if (showSubscribeModal) {
      setSubOverlayZIndex(getNextOverlayZIndex());
    }
  }, [showSubscribeModal]);

  const handleOpenTipModal = () => {
    if (!currentUser) return promptLogin("tip");
    if (!currentUser.email_verified && currentUser.role !== "admin") {
      return promptEmailVerification({ reason: "tip", email: currentUser.email });
    }
    setSubOverlayZIndex(getNextOverlayZIndex());
    setShowTipModal(true);
  };
  const [showDiscoverCreators, setShowDiscoverCreators] = useState(() => Boolean(initialCache?.showDiscoverCreators));
  const [activeGroup, setActiveGroup] = useState(null);
  const activeGroupRef = useRef(null);
  const albumPreScrollRef = useRef(0);
  const isOwnerRef = useRef(false);
  useEffect(() => {
    activeGroupRef.current = activeGroup;
  }, [activeGroup]);
  useEffect(() => {
    isOwnerRef.current = Boolean(creatorData?.is_owner);
  }, [creatorData?.is_owner]);
  const handleCloseGroup = useCallback(() => {
    if (!activeGroupRef.current) return;
    setActiveGroup(null);
    activeGroupRef.current = null;
    if (window.history.state?.creatorAlbumOpen) {
      window.history.back();
    }
    const prevY = albumPreScrollRef.current || 0;
    requestAnimationFrame(() => {
      const el = isDesktopRef.current ? desktopScrollRef.current : mobileScrollRef.current;
      if (el) el.scrollTop = prevY;
    });
  }, []);
  useEffect(() => {
    const onAlbumPopState = (e) => {
      const st = e.state || window.history.state || {};
      if (!st.creatorAlbumOpen && activeGroupRef.current && !st.videoPlayer && !st.storyPlayer) {
        setActiveGroup(null);
        activeGroupRef.current = null;
        const prevY = albumPreScrollRef.current || 0;
        requestAnimationFrame(() => {
          const el = isDesktopRef.current ? desktopScrollRef.current : mobileScrollRef.current;
          if (el) el.scrollTop = prevY;
        });
      }
    };
    window.addEventListener("popstate", onAlbumPopState);
    return () => window.removeEventListener("popstate", onAlbumPopState);
  }, []);
  const [optionsVideo, setOptionsVideo] = useState(null);
  const [reportedVideo, setReportedVideo] = useState(null);
  const [showAvatarPreview, setShowAvatarPreview] = useState(false);
  const [avatarShareCopied, setAvatarShareCopied] = useState(false);
  const [previewImgMeta, setPreviewImgMeta] = useState({ width: 0, height: 0, isSvg: false });
  const avatarLightboxRef = useRef(null);
  useScrollLock(Boolean(isActive));
  const [navPushSeq, setNavPushSeq] = useState(0);
  const prevTargetRef = useRef(normalizedTarget);
  useEffect(() => {
    if (prevTargetRef.current && prevTargetRef.current !== normalizedTarget) {
      setNavPushSeq((s) => s + 1);
    }
    prevTargetRef.current = normalizedTarget;
  }, [normalizedTarget]);
  const handleCloseAvatarPreview = useModalHistory(showAvatarPreview, () => setShowAvatarPreview(false), "avatarPreview");
  const mobileScrollRef = useRef(null);
  const desktopScrollRef = useRef(null);
  const loaderSentinelRef = useRef(null);
  const activeDOMTargetRef = useRef(normalizedTarget);
  const isSwitchingTargetRef = useRef(false);
  const [showScrolledHeader, setShowScrolledHeader] = useState(() => getCreatorScroll(normalizedTarget) > 105);
  const [highlights, setHighlights] = useState(() => initialCache?.highlights || []);
  const [showStoryComposer, setShowStoryComposer] = useState(false);
  const [pendingStoryFile, setPendingStoryFile] = useState(null);

  // Admin Profile Management Settings & Sub-Modals (for Managed Creators & Userbots)
  const [showAdminSettings, setShowAdminSettings] = useState(false);
  const [adminSettingsZIndex, setAdminSettingsZIndex] = useState(() => getNextOverlayZIndex());
  const [adminSubModalZIndex, setAdminSubModalZIndex] = useState(() => getNextOverlayZIndex());
  const [showAdminEditModal, setShowAdminEditModal] = useState(false);
  const [showAdminStudioModal, setShowAdminStudioModal] = useState(false);
  const [showAdminUploadModal, setShowAdminUploadModal] = useState(false);
  const [pendingAdminUploadFile, setPendingAdminUploadFile] = useState(null);
  const [adminUploadDefaultCategory, setAdminUploadDefaultCategory] = useState("community");

  const launchDirectStoryUpload = () => {
    const opened = pickStoryMediaDirectly((file) => {
      setPendingStoryFile(file);
      setShowStoryComposer(true);
    });
    if (!opened) setShowStoryComposer(true);
  };

  const launchDirectAdminUpload = (cat = "community") => {
    setAdminUploadDefaultCategory(cat);
    setAdminSubModalZIndex(getNextOverlayZIndex());
    const opened = pickVideoFileDirectly((file) => {
      setPendingAdminUploadFile(file);
      setShowAdminUploadModal(true);
    });
    if (!opened) setShowAdminUploadModal(true);
  };
  const adminSettingsPresence = useMotionPresence(showAdminSettings, MOTION_DURATIONS.pop);
  const handleCloseAdminSettings = useModalHistory(
    showAdminSettings,
    () => setShowAdminSettings(false),
    "creatorAdminSettings"
  );
  const activeCreatorIdRef = useRef(initialCache?.creatorData?.id || null);
  useEffect(() => {
    if (creatorData?.id) activeCreatorIdRef.current = creatorData.id;
  }, [creatorData?.id]);

  const isAnyModalOpen = Boolean(
    showTipModal ||
    showSubscribeModal ||
    optionsVideo ||
    reportedVideo ||
    followListTab ||
    showAvatarPreview ||
    showStoryComposer ||
    showAdminSettings ||
    showAdminEditModal ||
    showAdminStudioModal ||
    showAdminUploadModal
  );
  const isMediaPaused = Boolean(isAnyModalOpen || isCoveredByOverlay);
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
  useSmoothWheelScroll(desktopScrollRef, { enabled: Boolean(isDesktop && !showAvatarPreview) });

  useEffect(() => {
    if (!showAvatarPreview) return undefined;
    const el = avatarLightboxRef.current;
    if (!el) return undefined;
    const blockScroll = (ev) => {
      ev.preventDefault();
    };
    el.addEventListener("touchmove", blockScroll, { passive: false });
    el.addEventListener("wheel", blockScroll, { passive: false });
    return () => {
      el.removeEventListener("touchmove", blockScroll);
      el.removeEventListener("wheel", blockScroll);
    };
  }, [showAvatarPreview]);
  const actionRowRef = useRef(null);
  const secondActionBtnRef = useRef(null);

  useEffect(() => {
    const targetUname = String(creatorData?.username || creatorUsername || "").replace(/^@/, "").toLowerCase();
    if (!targetUname) return;
    const onHlUpdate = (e) => {
      const evUname = String(e?.detail?.username || targetUname).replace(/^@/, "").toLowerCase();
      if (evUname !== targetUname) return;
      if (e?.detail?.highlight && (e.detail.action === "created" || e.detail.action === "updated")) {
        const hl = e.detail.highlight;
        setHighlights((prev) => [hl, ...prev.filter((h) => h.id !== hl.id && !h.is_auto)]);
      } else if (e?.detail?.action === "deleted" && e?.detail?.deletedId) {
        setHighlights((prev) => prev.filter((h) => h.id !== e.detail.deletedId));
      } else {
        const token = localStorage.getItem("token");
        fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(targetUname)}/highlights`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (Array.isArray(d?.highlights)) setHighlights(d.highlights);
          })
          .catch(() => {});
      }
    };
    window.addEventListener("highlightsUpdated", onHlUpdate);
    return () => window.removeEventListener("highlightsUpdated", onHlUpdate);
  }, [creatorData?.username, creatorUsername]);
  const [bioMaxWidth, setBioMaxWidth] = useState(null);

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
    setAvatarShareCopied(false);
    setSubOverlayZIndex(getNextOverlayZIndex());
    setPreviewImgMeta({ width: 0, height: 0, isSvg: false });
    setShowAvatarPreview(true);
  }, []);

  const handleOpenFollowList = useCallback((tab) => {
    const curScroll = isDesktop
      ? (desktopScrollRef.current?.scrollTop || 0)
      : (mobileScrollRef.current?.scrollTop || 0);
    saveCreatorScroll(normalizedTarget, curScroll);
    setSubOverlayZIndex(getNextOverlayZIndex());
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

    const handleNavigateTab = () => {
      followListTabRef.current = null;
      setFollowListTab(null);
      activeGroupRef.current = null;
      setActiveGroup(null);
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("navigateToTab", handleNavigateTab);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("navigateToTab", handleNavigateTab);
    };
  }, [normalizedTarget]);

  const fetchTabVideos = useCallback(async (targetTab, targetPage = 1, isAppend = false) => {
    setTabLoading(prev => ({ ...prev, [targetTab]: true }));
    try {
      const cleanUsername = String(creatorUsername || "").replace(/^@/, "").trim();
      const token = localStorage.getItem("token");
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const batchLimit = isDesktop ? 24 : 18;
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(cleanUsername)}/videos?tab=${targetTab}&page=${targetPage}&limit=${batchLimit}`,
        { headers }
      );
      const data = await res.json();
      if (data?.videos) {
        warmGalleryThumbnails(data.videos, { limit: batchLimit });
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
  }, [creatorUsername, normalizedTarget, isDesktop]);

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

  // Passive rAF-throttled scroll position tracker for instant back restoration + top header reveal
  const handleProfileScroll = useCallback(() => {
    if (isSwitchingTargetRef.current || activeDOMTargetRef.current !== normalizedTarget) return;
    const el = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
    if (!el) return;
    if (el.__nhmScrollRaf) return;
    el.__nhmScrollRaf = requestAnimationFrame(() => {
      el.__nhmScrollRaf = 0;
      if (isSwitchingTargetRef.current || activeDOMTargetRef.current !== normalizedTarget) return;
      saveCreatorScroll(activeDOMTargetRef.current, el.scrollTop);
      const shouldShow = el.scrollTop > 105;
      setShowScrolledHeader((prev) => (prev !== shouldShow ? shouldShow : prev));
    });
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
    if (activeGroupRef.current) {
      setActiveGroup(null);
      activeGroupRef.current = null;
      if (window.history.state?.creatorAlbumOpen) {
        const clean = { ...window.history.state };
        delete clean.creatorAlbumOpen;
        window.history.replaceState(clean, document.title, window.location.href);
      }
    }
    if (targetTab === activeTab) {
      scrollToProfileTop();
      return;
    }
    const el = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
    if (el && normalizedTarget) {
      tabScrollsRef.current[`${normalizedTarget}:${activeTab}`] = el.scrollTop || 0;
    }
    const order = ["posts", "reposts", "reels", "premium"];
    const pIdx = order.indexOf(activeTab);
    const nIdx = order.indexOf(targetTab);
    if (pIdx !== -1 && nIdx !== -1 && pIdx !== nIdx) {
      setTabSlideDir(nIdx > pIdx ? "forward" : "backward");
    }
    setActiveTab(targetTab);
    updateCachedCreator(normalizedTarget, { activeTab: targetTab });
    trackEvent("creator_tab_switch", {
      target_type: "creator",
      target_id: String(normalizedTarget || ""),
      category: targetTab,
      dedupMs: 400
    });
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

  const wasCoveredRef = useRef(isCoveredByOverlay);
  useEffect(() => {
    const wasCovered = wasCoveredRef.current;
    wasCoveredRef.current = isCoveredByOverlay;
    if (!wasCovered || isCoveredByOverlay || activeGroupRef.current) return;
    const targetKey = activeDOMTargetRef.current;
    const savedY = targetKey ? getCreatorScroll(targetKey) : 0;
    if (savedY <= 0) return undefined;
    const rafId = requestAnimationFrame(() => {
      const el = isDesktopRef.current ? desktopScrollRef.current : mobileScrollRef.current;
      if (el && Math.abs((el.scrollTop || 0) - savedY) > 6) {
        restoreScroll(savedY);
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [isCoveredByOverlay, restoreScroll]);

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
    setActiveGroup(null);

    const cached = getCachedCreator(targetKey);
    const isSameAccountRename = Boolean(
      cached?.creatorData?.id &&
      activeCreatorIdRef.current &&
      Number(cached.creatorData.id) === Number(activeCreatorIdRef.current)
    );
    if (!isSameAccountRename) {
      setShowAdminSettings(false);
      setShowAdminEditModal(false);
      setShowAdminStudioModal(false);
      setShowAdminUploadModal(false);
    }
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
    if (showSubscribeModal && creatorData?.username) {
      trackEvent("subscribe_modal_open", {
        target_type: "creator",
        target_id: creatorData.username,
        value_num: Number(creatorData.subscription_price || 0),
        dedupMs: 2000
      });
    }
  }, [showSubscribeModal, creatorData?.username, creatorData?.subscription_price]);

  useEffect(() => {
    if (showTipModal && creatorData?.username) {
      trackEvent("tip_modal_open", {
        target_type: "creator",
        target_id: creatorData.username,
        dedupMs: 2000
      });
    }
  }, [showTipModal, creatorData?.username]);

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
      setTabVideos(prev => {
        const nextReposts = syncList(prev.reposts);
        const filteredReposts = (isOwnerRef.current && !reposted)
          ? nextReposts.filter((v) => String(v.message_id || "") !== targetId)
          : nextReposts;
        return {
          ...prev,
          posts: syncList(prev.posts),
          reposts: filteredReposts,
          reels: syncList(prev.reels),
          premium: syncList(prev.premium),
        };
      });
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

      setTabVideos(prev => ({
        ...prev,
        posts: updateList(prev.posts),
        reposts: updateList(prev.reposts),
        reels: updateList(prev.reels),
        premium: updateList(prev.premium),
      }));
    };

    const handleCreatorPostCreated = (event) => {
      const newVideo = event?.detail?.video;
      if (!newVideo?.message_id) return;
      if (!activeCreatorIdRef.current || Number(newVideo.uploader_id) !== Number(activeCreatorIdRef.current)) return;
      const isVip = String(newVideo.category || "").toLowerCase().trim() === "premium" || Boolean(newVideo.is_premium);
      setVideos((prev) => (prev.some((v) => String(v.message_id) === String(newVideo.message_id)) ? prev : [newVideo, ...prev]));
      setTabVideos((prev) => ({
        ...prev,
        posts: (prev.posts || []).some((v) => String(v.message_id) === String(newVideo.message_id))
          ? prev.posts
          : [newVideo, ...(prev.posts || [])],
        reels: (prev.reels || []).some((v) => String(v.message_id) === String(newVideo.message_id))
          ? prev.reels
          : [newVideo, ...(prev.reels || [])],
        premium: isVip && !(prev.premium || []).some((v) => String(v.message_id) === String(newVideo.message_id))
          ? [newVideo, ...(prev.premium || [])]
          : (prev.premium || [])
      }));
      setCreatorData((prev) => prev ? {
        ...prev,
        stats: {
          ...(prev.stats || {}),
          posts: Number(prev.stats?.posts || 0) + 1
        }
      } : prev);
    };

    window.addEventListener("videoDeleted", handleVideoDeleted);
    window.addEventListener("videoUpdated", handleVideoUpdated);
    window.addEventListener("videoRepostChanged", handleRepostSync);
    window.addEventListener("creatorPostCreated", handleCreatorPostCreated);
    return () => {
      window.removeEventListener("videoDeleted", handleVideoDeleted);
      window.removeEventListener("videoUpdated", handleVideoUpdated);
      window.removeEventListener("videoRepostChanged", handleRepostSync);
      window.removeEventListener("creatorPostCreated", handleCreatorPostCreated);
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

    const rootEl = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !tabLoading[activeTab] && tabHasMore[activeTab]) {
          handleLoadMoreVideos();
        }
      },
      { root: rootEl || null, rootMargin: "1400px 0px", threshold: 0 }
    );

    const el = loaderSentinelRef.current;
    if (el) observer.observe(el);
    return () => {
      if (el) observer.unobserve(el);
      observer.disconnect();
    };
  }, [activeTab, tabHasMore, tabLoading, handleLoadMoreVideos, isDesktop]);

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
    const cleanHandle = String(creatorData?.username || creatorUsername || "").trim().replace(/^@+/, "");
    const shareUrl = `${window.location.origin}/@${encodeURIComponent(cleanHandle)}`;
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
  const canAdminManage = Boolean(
    currentUser?.role === "admin" &&
    !isOwner &&
    creatorData?.id &&
    (creatorData?.can_admin_manage || creatorData?.is_managed || creatorData?.is_userbot)
  );

  const handleOpenAdminSettings = useCallback(() => {
    if (!canAdminManage) return;
    setAdminSettingsZIndex(getNextOverlayZIndex());
    setShowAdminSettings(true);
    // Ensure admin-private fields (email, is_banned, stars_balance, has_password) are hydrated if loaded from an older cache
    if (creatorData && creatorData.is_banned === undefined && creatorData.email === undefined) {
      fetchCreator(normalizedTarget, true);
    }
  }, [canAdminManage, creatorData, fetchCreator, normalizedTarget]);

  const handleAdminUserUpdated = useCallback((updatedPatch) => {
    if (!updatedPatch) return;
    setCreatorData((prev) => {
      if (!prev) return prev;
      const mergedSettings = updatedPatch.settings
        ? { ...(prev.settings || {}), ...updatedPatch.settings }
        : prev.settings;
      const nextCreator = {
        ...prev,
        ...updatedPatch,
        settings: mergedSettings,
        allow_tips: mergedSettings ? mergedSettings.allow_tips !== false : (prev.allow_tips !== false),
        is_private_profile: mergedSettings ? Boolean(mergedSettings.private_profile) : prev.is_private_profile,
        hide_follow_list: mergedSettings ? Boolean(mergedSettings.hide_follow_list || mergedSettings.private_profile) : prev.hide_follow_list,
        stats: prev.stats,
        highlights: prev.highlights,
        active_stories: prev.active_stories,
        active_story: prev.active_story
      };
      nextCreator.can_admin_manage = Boolean(
        currentUser?.role === "admin" &&
        !nextCreator.is_owner &&
        (nextCreator.is_managed || nextCreator.is_userbot)
      );

      const nextKey = String(nextCreator.username || normalizedTarget).toLowerCase().replace(/^@/, "").trim();
      const existingCached = getCachedCreator(normalizedTarget) || {};
      setCachedCreator(nextKey, {
        ...existingCached,
        creatorData: nextCreator,
        videos: tabVideos.posts || existingCached.videos || [],
        tabVideos,
        tabPages,
        tabHasMore,
        loadedTabs,
        highlights,
        isSubscribed,
        isFollowing,
        subscribersCount,
        followersCount,
        followingCount
      });
      return nextCreator;
    });

    if (
      updatedPatch.avatar_url !== undefined ||
      updatedPatch.display_name !== undefined ||
      updatedPatch.username !== undefined ||
      updatedPatch.is_verified !== undefined ||
      updatedPatch.subscription_price !== undefined
    ) {
      const syncItem = (v) => {
        if (v.reposted_by) return v;
        return {
          ...v,
          ...(updatedPatch.avatar_url !== undefined ? { avatar_url: updatedPatch.avatar_url } : {}),
          ...(updatedPatch.display_name !== undefined ? { uploader_name: updatedPatch.display_name, display_name: updatedPatch.display_name } : {}),
          ...(updatedPatch.username !== undefined ? { uploader_handle: updatedPatch.username } : {}),
          ...(updatedPatch.is_verified !== undefined ? { is_verified: Boolean(updatedPatch.is_verified) } : {}),
          ...(updatedPatch.subscription_price !== undefined ? { subscription_price: Number(updatedPatch.subscription_price || 0) } : {})
        };
      };
      setVideos((prev) => prev.map(syncItem));
      setTabVideos((prev) => ({
        ...prev,
        posts: (prev.posts || []).map(syncItem),
        reels: (prev.reels || []).map(syncItem),
        premium: (prev.premium || []).map(syncItem)
      }));
    }
  }, [
    currentUser?.role,
    normalizedTarget,
    tabVideos,
    tabPages,
    tabHasMore,
    loadedTabs,
    highlights,
    isSubscribed,
    isFollowing,
    subscribersCount,
    followersCount,
    followingCount
  ]);

  const handleAdminAccountDeleted = useCallback(() => {
    setShowAdminEditModal(false);
    setShowAdminStudioModal(false);
    setShowAdminUploadModal(false);
    clearCreatorCache();
    handleCloseAdminSettings();
    setTimeout(() => {
      onClose?.();
    }, 120);
  }, [handleCloseAdminSettings, onClose]);
  const rawAvatarUrl = (isOwner && currentUser?.avatar_url)
    ? currentUser.avatar_url
    : (cleanUname === "naijaxxx"
        ? "/avatar.jpg?user_id=-1004344719694&v=canonical_v1"
        : (creatorData?.avatar_url || (cleanUname ? `/avatar.jpg?username=${encodeURIComponent(cleanUname)}&v=2` : "")));
  const avatar = resolveAvatar(rawAvatarUrl, creatorData?.display_name || cleanUname, creatorData?.id || cleanUname);
  const isOfficialFreeBrand = cleanUname === "naijahomemade";
  const price = isOfficialFreeBrand ? 0 : Number(creatorData?.subscription_price || 0);
  const isMonetizedCreator = Boolean(creatorData?.is_creator) || price > 0;
  const isManagedCreator = Boolean(creatorData?.is_managed);
  const hasUniversalAccess =
    currentUser?.role === "admin" ||
    isOfficialFreeBrand ||
    Boolean(currentUser?.is_premium && (cleanUname === "naijaxxx" || isManagedCreator));
  const hasAccess = price <= 0 || isSubscribed || isOwner || hasUniversalAccess;
  const canContactUser = Boolean(creatorData && !isOwner && (isSubscribed || hasUniversalAccess || !isMonetizedCreator));
  const showMessageInActionRow = Boolean(creatorData && !isOwner && (canContactUser || isManagedCreator));
  const showBioSubscriptionButton = Boolean(isManagedCreator && !isOwner && price > 0);

  const creatorTabs = isMonetizedCreator && !isOfficialFreeBrand
    ? ["posts", "reposts", "reels", "premium"]
    : ["posts", "reposts", "reels"];
  const activeCreatorTabIndex = Math.max(0, creatorTabs.indexOf(activeTab));
  const creatorIndicatorRef = useRef(null);
  const creatorPagerRef = useRef(null);
  const creatorTabsBarRef = useRef(null);
  const creatorActiveTabIndexRef = useRef(activeCreatorTabIndex);
  creatorActiveTabIndexRef.current = activeCreatorTabIndex;
  const gesturesAllowed = Boolean(!isDesktop && isActive && !isExiting && !isCoveredByOverlay && !isAnyModalOpen);

  // 🟢 Preload immediate adjacent creator tabs (prev & next) on idle so side-by-side swiping shows real content immediately
  useEffect(() => {
    if (!gesturesAllowed || !creatorData || activeGroup) return;
    const t = setTimeout(() => {
      const neighbors = [activeCreatorTabIndex - 1, activeCreatorTabIndex + 1]
        .map((i) => creatorTabs[i])
        .filter(Boolean);
      neighbors.forEach((tabKey) => {
        if (!loadedTabs[tabKey] && !tabLoading[tabKey]) {
          fetchTabVideos(tabKey, 1, false);
        }
      });
    }, 300);
    return () => clearTimeout(t);
  }, [gesturesAllowed, creatorData, activeGroup, activeCreatorTabIndex, creatorTabs, loadedTabs, tabLoading, fetchTabVideos]);

  const handleCreatorSwipeProgress = useCallback(({ progress, phase, targetIndex }) => {
    const ind = creatorIndicatorRef.current;
    if (!ind) return;
    const curIdx = creatorActiveTabIndexRef.current;
    const total = creatorTabs.length;
    if (phase === "drag") {
      const clamped = Math.max(0, Math.min(total - 1, curIdx - progress));
      ind.style.transition = "none";
      ind.style.transform = `translate3d(${(clamped * 100).toFixed(2)}%, 0, 0)`;
    } else if (phase === "cancel") {
      ind.style.transition = "transform 250ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${curIdx * 100}%, 0, 0)`;
    } else if (phase === "commit") {
      const nextIdx =
        typeof targetIndex === "number"
          ? targetIndex
          : Math.max(0, Math.min(total - 1, curIdx + (progress < 0 ? 1 : -1)));
      ind.style.transition = "transform 265ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${nextIdx * 100}%, 0, 0)`;
    }
  }, [creatorTabs.length]);

  const handleMobileCreatorTabPress = useCallback((targetTab) => {
    const targetIdx = creatorTabs.indexOf(targetTab);
    if (!isDesktop && !activeGroupRef.current && targetTab !== activeTab && targetIdx !== -1 && creatorPagerRef.current) {
      creatorPagerRef.current.slideTo(targetIdx);
      return;
    }
    handleTabChange(targetTab);
  }, [isDesktop, creatorTabs, activeTab, handleTabChange]);

  useSwipeBack({
    ref: mobileScrollRef,
    enabled: gesturesAllowed,
    edgeOnly: !activeGroup && activeCreatorTabIndex > 0,
    edgeWidth: 44,
    keepOffscreenOnCommit: !activeGroup,
    rebindKey: navPushSeq,
    onBack: () => {
      if (activeGroupRef.current) {
        handleCloseGroup();
      } else {
        onClose?.();
      }
    }
  });
  const isDetailedXBio = String(creatorData?.creator_bio || "").trim().length >= 125;

  useLayoutEffect(() => {
    const measureBioCap = () => {
      const row = actionRowRef.current;
      const btn2 = secondActionBtnRef.current;
      if (!row || !btn2) {
        setBioMaxWidth(null);
        return;
      }
      const rowRect = row.getBoundingClientRect();
      const btnRect = btn2.getBoundingClientRect();
      if (rowRect.width > 0 && btnRect.width > 0) {
        const cap = Math.round((btnRect.left - rowRect.left) + btnRect.width * (2 / 3));
        setBioMaxWidth(cap >= 140 ? cap : null);
      }
    };
    measureBioCap();
    const rafId = requestAnimationFrame(measureBioCap);
    let ro = null;
    if (typeof ResizeObserver !== "undefined" && actionRowRef.current) {
      ro = new ResizeObserver(measureBioCap);
      ro.observe(actionRowRef.current);
      if (secondActionBtnRef.current) ro.observe(secondActionBtnRef.current);
    }
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [isDesktop, loading, creatorData?.id, creatorData?.creator_bio, isOwner, price, canContactUser, isManagedCreator, isFollowing, isSubscribed]);

  const renderBioSubscriptionButton = (isCompactMobile = false) => {
    if (!showBioSubscriptionButton) return null;
    return (
      <div style={{ marginTop: isCompactMobile ? "8px" : "10px", display: "flex", alignItems: "center" }}>
        <button
          type="button"
          onClick={handleSubscribeToggle}
          disabled={isSubscribing}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            height: isCompactMobile ? "32px" : "34px",
            padding: isCompactMobile ? "0 11px" : "0 13px",
            borderRadius: "8px",
            backgroundColor: isSubscribed ? "rgba(16, 185, 129, 0.1)" : "#18181b",
            border: isSubscribed
              ? "1px solid rgba(52, 211, 153, 0.28)"
              : "1px solid rgba(244, 63, 94, 0.26)",
            color: isSubscribed ? "#d1fae5" : "#f4f4f5",
            fontSize: "12.5px",
            fontWeight: "600",
            letterSpacing: "-0.01em",
            cursor: isSubscribing ? "default" : "pointer",
            opacity: isSubscribing ? 0.65 : 1,
            transition: "background-color 0.18s ease, border-color 0.18s ease, opacity 0.15s ease"
          }}
        >
          {isSubscribed ? (
            <Check size={13} strokeWidth={2.4} color="#34d399" />
          ) : (
            <StarMark size={13} color="#f43f5e" />
          )}
          <span>{isSubscribed ? "Subscribed" : "Subscription"}</span>
          <ChevronRight size={13} strokeWidth={2.1} color={isSubscribed ? "#6ee7b7" : "#a1a1aa"} style={{ marginLeft: "-1px" }} />
        </button>
      </div>
    );
  };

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

  const activeGridVideos = activeGroup ? activeGroup.videos : displayedVideos;

  const [unlockTick, setUnlockTick] = useState(0);
  useEffect(() => {
    const onUnlockOrRefresh = () => setUnlockTick((t) => t + 1);
    window.addEventListener("videoUnlocked", onUnlockOrRefresh);
    window.addEventListener("refreshUser", onUnlockOrRefresh);
    return () => {
      window.removeEventListener("videoUnlocked", onUnlockOrRefresh);
      window.removeEventListener("refreshUser", onUnlockOrRefresh);
    };
  }, []);

  const handleVideoCardClick = async (vData, e) => {
    void unlockTick;
    const isPremiumVideo = String(vData.category || "").toLowerCase().trim() === "premium" || Boolean(vData.is_premium);
    const creatorPrice = Number(creatorData?.subscription_price || 0);
    const resolvedCreatorHandle = vData.reposted_by
      ? (vData.uploader_handle || creatorData?.username || creatorUsername)
      : (vData.uploader_handle || creatorData?.username || creatorUsername);
    const hasSingleOrFullAccess =
      !isPremiumVideo ||
      hasAccess ||
      isUserSubscribedToCreator(currentUser, {
        ...vData,
        uploader_handle: resolvedCreatorHandle,
        subscription_price: creatorPrice
      });

    if (isPremiumVideo && !hasSingleOrFullAccess) {
      openPremiumUnlockModal({
        video: {
          ...vData,
          uploader_id: vData.uploader_id || creatorData?.id,
          uploader_handle: resolvedCreatorHandle,
          uploader_name: vData.uploader_name || creatorData?.display_name || resolvedCreatorHandle,
          avatar_url: vData.avatar_url || creatorData?.avatar_url,
          is_verified: vData.is_verified ?? creatorData?.is_verified,
          subscription_price: vData.subscription_price !== undefined ? vData.subscription_price : creatorPrice
        },
        onUnlocked: (unlockedVid) => {
          handleVideoCardClick({ ...unlockedVid, is_unlocked: true }, e);
        },
        onOpenCreator: () => setShowSubscribeModal(true)
      });
      return;
    }

    if (vData.is_group && !activeGroup && vData.media_group_id && vData.media_group_id !== "none") {
      const el = isDesktop ? desktopScrollRef.current : mobileScrollRef.current;
      albumPreScrollRef.current = el?.scrollTop || 0;
      try {
        let groupItems = Array.isArray(vData.group_videos) && vData.group_videos.length > 1
          ? vData.group_videos
          : null;
        if (!groupItems) {
          const tkn = localStorage.getItem("token");
          const res = await fetch(`${APP_CONFIG.apiUrl}/api/group?media_group_id=${encodeURIComponent(vData.media_group_id)}`, {
            headers: tkn ? { Authorization: `Bearer ${tkn}` } : {}
          });
          if (res.ok) {
            groupItems = await res.json();
          }
        }
        const cleanGroupVideos = Array.isArray(groupItems)
          ? groupItems.map(item => ({
              ...item,
              uploader_handle: item.uploader_handle || creatorData?.username || creatorUsername,
              subscription_price: creatorPrice,
              is_subscribed: Boolean(hasAccess || vData.is_unlocked || item.is_unlocked),
              is_group: false,
              group_count: 1
            }))
          : [];
        if (cleanGroupVideos.length > 0) {
          const groupData = {
            title: vData.caption || "Collection",
            videos: cleanGroupVideos
          };
          setActiveGroup(groupData);
          activeGroupRef.current = groupData;
          if (!window.history.state?.creatorAlbumOpen) {
            window.history.pushState(
              { ...(window.history.state || {}), creatorAlbumOpen: true },
              document.title,
              window.location.href
            );
          }
          if (el) el.scrollTop = 0;
          return;
        }
      } catch (err) {
        showToast("🚨 Failed to load album contents.", "error");
        return;
      }
    }

    const currentScroll = isDesktop 
      ? (desktopScrollRef.current?.scrollTop || 0)
      : (mobileScrollRef.current?.scrollTop || 0);
    saveCreatorScroll(normalizedTarget, currentScroll);
    updateCachedCreator(normalizedTarget, {
      showDiscoverCreators,
      activeTab
    });

    if (typeof window !== "undefined") {
      const basePlaylist =
        Array.isArray(vData?._albumPlaylist) && vData._albumPlaylist.length > 1
          ? vData._albumPlaylist
          : (activeGroup ? activeGroup.videos : displayedVideos);
      window.__activeVideoPlaylist = basePlaylist.map(item => ({
        ...item,
        uploader_handle: item.reposted_by ? (item.uploader_handle || creatorData?.username || creatorUsername) : (creatorData?.username || creatorUsername),
        subscription_price: creatorPrice,
        is_subscribed: hasAccess
      }));
    }

    if (onVideoClick) {
      onVideoClick({
        ...vData,
        uploader_handle: resolvedCreatorHandle,
        subscription_price: creatorPrice,
        is_subscribed: Boolean(hasAccess),
        is_unlocked: Boolean(vData.is_unlocked || hasSingleOrFullAccess)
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
                      {canAdminManage && creatorData?.is_banned && (
                        <span style={{
                          fontSize: "10px",
                          fontWeight: "700",
                          padding: "2px 7px",
                          borderRadius: "9999px",
                          backgroundColor: "rgba(244, 63, 94, 0.16)",
                          color: "#fda4af"
                        }}>
                          Suspended
                        </span>
                      )}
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
                        <span className="nhm-tabular" style={{ fontSize: "17px", fontWeight: "700", color: "var(--atelier-ivory, #f2efe9)", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                          {formatStat(followersCount)}
                        </span>
                        <span style={{ fontSize: "11.5px", color: "var(--atelier-muted, #8a877f)", fontWeight: "500", marginTop: "2px" }}>
                          Followers
                        </span>
                      </div>

                      <div
                        onClick={() => handleOpenFollowList("following")}
                        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                        title="View following"
                      >
                        <span className="nhm-tabular" style={{ fontSize: "17px", fontWeight: "700", color: "var(--atelier-ivory, #f2efe9)", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                          {formatStat(followingCount)}
                        </span>
                        <span style={{ fontSize: "11.5px", color: "var(--atelier-muted, #8a877f)", fontWeight: "500", marginTop: "2px" }}>
                          Following
                        </span>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                        <span className="nhm-tabular" style={{ fontSize: "17px", fontWeight: "700", color: "var(--atelier-ivory, #f2efe9)", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                          {formatStat(likesCount)}
                        </span>
                        <span style={{ fontSize: "11.5px", color: "var(--atelier-muted, #8a877f)", fontWeight: "500", marginTop: "2px" }}>
                          Likes
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Avatar on Right */}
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
                <div ref={actionRowRef} style={mobileActionButtonsRow}>
                  {!creatorData?.is_owner && (
                    <button
                      onClick={handleFollowToggle}
                      disabled={isFollowLoading}
                      style={{
                        ...mobileFollowBtn,
                        backgroundColor: isFollowing ? "#181a20" : "var(--atelier-ivory, #f3f4f6)",
                        color: isFollowing ? "var(--atelier-muted, #9ca3af)" : "#0a0b0d",
                        border: "none"
                      }}
                    >
                      {isFollowLoading ? "..." : (isFollowing ? "Following" : "Follow")}
                    </button>
                  )}

                  {!isOwner && (showMessageInActionRow ? (
                    <button
                      ref={secondActionBtnRef}
                      type="button"
                      onClick={handleOpenMessage}
                      style={{
                        ...mobileSubscribeBtn,
                        backgroundColor: "#181a20",
                        color: "#f3f4f6",
                        border: "none"
                      }}
                    >
                      Message
                    </button>
                  ) : price > 0 ? (
                    <button
                      ref={secondActionBtnRef}
                      onClick={handleSubscribeToggle}
                      disabled={isSubscribing}
                      style={{
                        ...mobileSubscribeBtn,
                        backgroundColor: "#16181e",
                        color: "#e5e7eb",
                        border: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: "0 14px"
                      }}
                    >
                      <span>{isSubscribed ? "Subscribed" : "Subscribe"}</span>
                    </button>
                  ) : null)}

                  {/* Discover creators toggle */}
                  <button
                    type="button"
                    onClick={handleToggleDiscoverCreators}
                    style={{
                      height: "44px",
                      width: "44px",
                      minWidth: "44px",
                      borderRadius: "22px",
                      backgroundColor: showDiscoverCreators ? "#232732" : "#16181e",
                      border: "none",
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
                    <UserPlus size={21} strokeWidth={1.7} color={showDiscoverCreators ? "#f3f4f6" : "#d1d5db"} />
                  </button>
                </div>

                {/* Bio below Follow/Subscribe: brief & medium tiers cap at 2/3 of Subscribe/Message; detailed X extends naturally */}
                {creatorData?.creator_bio && (
                  <p style={{
                    fontSize: "13.5px",
                    color: "#e4e4e7",
                    lineHeight: "1.45",
                    margin: "8px 0 6px 0",
                    maxWidth: isDetailedXBio ? "100%" : (bioMaxWidth ? `${bioMaxWidth}px` : "min(68%, 245px)"),
                    whiteSpace: "pre-line",
                    wordBreak: "break-word"
                  }}>
                    {renderBioWithLinks(creatorData.creator_bio)}
                  </p>
                )}

                {/* Links & Meta */}
                {(() => {
                  const telegramChannelLink = resolveCreatorTelegramLink(creatorData);
                  if (!creatorData?.website && !telegramChannelLink && !creatorData?.location) return null;
                  return (
                    <div style={metaRowStyle}>
                      {telegramChannelLink && (
                        <a
                          href={telegramChannelLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={websiteLinkStyle}
                          title="Open Telegram Channel"
                        >
                          <FaTelegram size={13} color={CALM_LINK_BLUE} />
                          <span>{telegramChannelLink.label}</span>
                        </a>
                      )}
                      {creatorData?.website && (
                        <a 
                          href={creatorData.website.startsWith("http://") || creatorData.website.startsWith("https://") ? creatorData.website : `https://${creatorData.website}`} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          onClick={(e) => e.stopPropagation()}
                          style={websiteLinkStyle}
                        >
                          <Link2 size={13} color={CALM_LINK_BLUE} />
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
                  );
                })()}

                {/* TikTok-style sleek Subscription CTA below bio links for managed creators */}
                {renderBioSubscriptionButton(true)}
              </div>
            ) : (
              /* DESKTOP HEADER */
              <div style={{ padding: "14px 24px 10px 24px", marginBottom: "8px", boxSizing: "border-box" }}>
                {/* Top Row: Details on Left, Bigger Avatar on Right */}
                <div style={{ display: "flex", gap: "40px", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "18px" }}>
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
                      {canAdminManage && creatorData?.is_banned && (
                        <span style={{
                          fontSize: "11px",
                          fontWeight: "700",
                          padding: "2px 8px",
                          borderRadius: "9999px",
                          backgroundColor: "rgba(244, 63, 94, 0.16)",
                          color: "#fda4af"
                        }}>
                          Suspended
                        </span>
                      )}
                    </div>

                    {/* Line 3: Followers, following, likes count (TikTok style with labels below) */}
                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "36px",
                      marginTop: "4px",
                      marginBottom: "4px"
                    }}>
                      <div
                        onClick={() => handleOpenFollowList("followers")}
                        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                        title="View followers"
                      >
                        <span className="nhm-tabular" style={{ color: "var(--atelier-ivory, #f2efe9)", fontSize: "20px", fontWeight: "700", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                          {formatStat(followersCount)}
                        </span>
                        <span style={{ color: "var(--atelier-muted, #8a877f)", fontSize: "12.5px", fontWeight: "500", marginTop: "2px" }}>
                          Followers
                        </span>
                      </div>

                      <div
                        onClick={() => handleOpenFollowList("following")}
                        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", cursor: "pointer" }}
                        title="View following"
                      >
                        <span className="nhm-tabular" style={{ color: "var(--atelier-ivory, #f2efe9)", fontSize: "20px", fontWeight: "700", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                          {formatStat(followingCount)}
                        </span>
                        <span style={{ color: "var(--atelier-muted, #8a877f)", fontSize: "12.5px", fontWeight: "500", marginTop: "2px" }}>
                          Following
                        </span>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                        <span className="nhm-tabular" style={{ color: "var(--atelier-ivory, #f2efe9)", fontSize: "20px", fontWeight: "700", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                          {formatStat(likesCount)}
                        </span>
                        <span style={{ color: "var(--atelier-muted, #8a877f)", fontSize: "12.5px", fontWeight: "500", marginTop: "2px" }}>
                          Likes
                        </span>
                      </div>
                    </div>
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

                {/* Action Buttons: end-to-end across desktop profile header */}
                <div ref={actionRowRef} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", marginBottom: "16px" }}>
                  {!creatorData?.is_owner && (
                    <button
                      onClick={handleFollowToggle}
                      disabled={isFollowLoading}
                      style={{
                        ...desktopFollowBtn,
                        backgroundColor: isFollowing ? "#181a20" : "var(--atelier-ivory, #f3f4f6)",
                        color: isFollowing ? "var(--atelier-muted, #9ca3af)" : "#0a0b0d",
                        border: "none"
                      }}
                    >
                      {isFollowLoading ? "..." : (isFollowing ? "Following" : "Follow")}
                    </button>
                  )}

                  {!isOwner && (showMessageInActionRow ? (
                    <button
                      ref={secondActionBtnRef}
                      type="button"
                      onClick={handleOpenMessage}
                      style={{
                        ...desktopSubscribeBtn,
                        backgroundColor: "#181a20",
                        color: "#f3f4f6",
                        border: "none"
                      }}
                    >
                      Message
                    </button>
                  ) : price > 0 ? (
                    <button
                      ref={secondActionBtnRef}
                      onClick={handleSubscribeToggle}
                      disabled={isSubscribing}
                      style={{
                        ...desktopSubscribeBtn,
                        backgroundColor: "#16181e",
                        color: "#e5e7eb",
                        border: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      <span>{isSubscribed ? "Subscribed" : "Subscribe"}</span>
                    </button>
                  ) : null)}

                  {/* Discover creators */}
                  <button
                    type="button"
                    onClick={handleToggleDiscoverCreators}
                    style={{
                      height: "44px",
                      width: "44px",
                      minWidth: "44px",
                      borderRadius: "22px",
                      backgroundColor: showDiscoverCreators ? "#232732" : "#16181e",
                      border: "none",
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
                    <UserPlus size={21} strokeWidth={1.7} color={showDiscoverCreators ? "#f3f4f6" : "#d1d5db"} />
                  </button>
                </div>

                {/* Bio directly below Follow/Subscribe: brief & medium tiers cap at 2/3 of Subscribe/Message; detailed X extends naturally */}
                {creatorData?.creator_bio && (
                  <p style={{
                    fontSize: isDetailedXBio ? "14px" : "13.5px",
                    color: "#d4d4d8",
                    lineHeight: isDetailedXBio ? "1.48" : "1.46",
                    margin: "0 0 14px 0",
                    maxWidth: isDetailedXBio ? "540px" : (bioMaxWidth ? `${bioMaxWidth}px` : "210px"),
                    whiteSpace: "pre-line",
                    wordBreak: "break-word"
                  }}>
                    {renderBioWithLinks(creatorData.creator_bio)}
                  </p>
                )}

                {/* Links & Meta */}
                {(() => {
                  const telegramChannelLink = resolveCreatorTelegramLink(creatorData);
                  if (!creatorData?.website && !telegramChannelLink && !creatorData?.location) return null;
                  return (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "center", fontSize: "13px", color: "#8e8e93" }}>
                      {telegramChannelLink && (
                        <a
                          href={telegramChannelLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={websiteLinkStyle}
                          title="Open Telegram Channel"
                        >
                          <FaTelegram size={14} color={CALM_LINK_BLUE} />
                          <span>{telegramChannelLink.label}</span>
                        </a>
                      )}
                      {creatorData?.website && (
                        <a 
                          href={creatorData.website.startsWith("http://") || creatorData.website.startsWith("https://") ? creatorData.website : `https://${creatorData.website}`} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          onClick={(e) => e.stopPropagation()}
                          style={websiteLinkStyle}
                        >
                          <Link2 size={13} color={CALM_LINK_BLUE} />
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
                  );
                })()}

                {/* TikTok-style sleek Subscription CTA below bio links for managed creators */}
                {renderBioSubscriptionButton(false)}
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
                  borderTop: "none",
                  borderBottom: "none",
                  padding: isDesktop ? "8px 24px" : "4px 10px"
                }}
              />
            </div>

            {/* 🌟 INSTAGRAM STORY HIGHLIGHTS TRAY */}
            <div data-swipe-tabs-ignore="true">
            <StoryHighlightsTray
              highlights={highlights}
              creator={creatorData}
              isOwner={Boolean(creatorData?.is_owner || canAdminManage)}
              canCreateHighlights={Boolean(creatorData?.is_owner || canAdminManage)}
              targetUserId={canAdminManage ? creatorData?.id : null}
              onPostStory={launchDirectStoryUpload}
              onHighlightCreated={(newHl) => {
                setHighlights((prev) => [newHl, ...prev.filter(h => h.id !== newHl.id && !h.is_auto)]);
              }}
              onHighlightUpdated={(updatedHl) => {
                setHighlights((prev) => [updatedHl, ...prev.filter(h => h.id !== updatedHl.id)]);
              }}
              onHighlightDeleted={(deletedId) => {
                setHighlights((prev) => prev.filter(h => h.id !== deletedId));
              }}
              style={{
                padding: isDesktop ? "0 24px 8px 24px" : "2px 16px 4px 16px"
              }}
            />
            </div>

            {showStoryComposer && (
              <StoryComposerModal
                isOpen={showStoryComposer}
                onClose={() => {
                  setShowStoryComposer(false);
                  setPendingStoryFile(null);
                }}
                user={canAdminManage ? creatorData : (currentUser || creatorData)}
                targetUserId={canAdminManage ? creatorData?.id : null}
                initialFile={pendingStoryFile}
              />
            )}

            {/* 🌟 ATELIER PROFILE TABS */}
            <div
              ref={creatorTabsBarRef}
              style={{ 
              ...tabsContainerStyle, 
              justifyContent: "space-around",
              gap: "0",
              borderTop: "none",
              borderBottom: "1px solid var(--atelier-hairline, rgba(255, 255, 255, 0.068))",
              top: isDesktop ? "53px" : "0px",
              zIndex: 90
            }}>
              <button 
                onClick={() => handleMobileCreatorTabPress("posts")} 
                style={{ 
                  ...tabBtnStyle, 
                  borderTop: "none",
                  borderBottom: "2px solid transparent",
                  opacity: activeTab === "posts" ? 1 : 0.6, 
                  color: activeTab === "posts" ? "#ffffff" : "#9ca3af" 
                }}
              >
                <Grid3X3 size={isDesktop ? 19 : 25} strokeWidth={1.7} />
                {isDesktop && <span style={{ fontSize: "11px", fontWeight: "600", letterSpacing: "0.12em" }}>POSTS</span>}
              </button>
              <button 
                onClick={() => handleMobileCreatorTabPress("reposts")} 
                style={{ 
                  ...tabBtnStyle, 
                  borderTop: "none",
                  borderBottom: "2px solid transparent",
                  opacity: activeTab === "reposts" ? 1 : 0.6, 
                  color: activeTab === "reposts" ? "#ffffff" : "#9ca3af" 
                }}
              >
                <Repeat2 size={isDesktop ? 19 : 25} strokeWidth={1.7} />
                {isDesktop && <span style={{ fontSize: "11px", fontWeight: "600", letterSpacing: "0.12em" }}>REPOSTS</span>}
              </button>
              <button 
                onClick={() => handleMobileCreatorTabPress("reels")} 
                style={{ 
                  ...tabBtnStyle, 
                  borderTop: "none",
                  borderBottom: "2px solid transparent",
                  opacity: activeTab === "reels" ? 1 : 0.6, 
                  color: activeTab === "reels" ? "#ffffff" : "#9ca3af" 
                }}
              >
                <Film size={isDesktop ? 19 : 25} strokeWidth={1.7} />
                {isDesktop && <span style={{ fontSize: "11px", fontWeight: "600", letterSpacing: "0.12em" }}>REELS</span>}
              </button>
              {isMonetizedCreator && !isOfficialFreeBrand && (
                <button 
                  onClick={() => handleMobileCreatorTabPress("premium")} 
                  style={{ 
                    ...tabBtnStyle, 
                    borderTop: "none",
                    borderBottom: "2px solid transparent",
                    opacity: activeTab === "premium" ? 1 : 0.6, 
                    color: activeTab === "premium" ? "#ffffff" : "#9ca3af" 
                  }}
                >
                  <Lock size={isDesktop ? 19 : 25} strokeWidth={1.7} />
                  {isDesktop && <span style={{ fontSize: "11px", fontWeight: "600", letterSpacing: "0.12em" }}>VIP ARCHIVE</span>}
                </button>
              )}
              <div
                ref={creatorIndicatorRef}
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  width: `${100 / Math.max(1, creatorTabs.length)}%`,
                  display: "flex",
                  justifyContent: "center",
                  pointerEvents: "none",
                  transform: `translate3d(${activeCreatorTabIndex * 100}%, 0, 0)`,
                  transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
                  willChange: "transform"
                }}
              >
                <div style={{ width: isDesktop ? "44px" : "36px", height: "2px", borderRadius: "2px 2px 0 0", backgroundColor: "rgba(244, 244, 245, 0.88)" }} />
              </div>
            </div>

            {/* 🌟 GALLERY MEDIA GRID (True TikTok-style side-by-side panes on mobile) */}
            {(() => {
              const renderCreatorTabPane = (tabKey, { isAdjacent = false } = {}) => {
                const paneVideos = tabVideos[tabKey] || [];
                const paneLoading = Boolean(tabLoading[tabKey]);
                const paneHasMore = Boolean(tabHasMore[tabKey]);
                const panePaused = Boolean(isMediaPaused || isAdjacent);
                const paneGridList = !isAdjacent && activeGroup
                  ? activeGroup.videos
                  : (isAdjacent ? paneVideos.slice(0, tabKey === "posts" ? 5 : 12) : paneVideos);

                return (
                  <div style={{ width: "100%", boxSizing: "border-box" }}>
                    {tabKey === "premium" && !hasAccess && price > 0 && (!activeGroup || isAdjacent) && paneVideos.length > 0 && (
                      <div style={{
                        margin: isDesktop ? "12px 12px 2px 12px" : "10px 12px 2px 12px",
                        padding: "14px 16px",
                        borderRadius: "18px",
                        backgroundColor: "#111215",
                        border: "none",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        flexWrap: "wrap"
                      }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#f4f4f5", display: "flex", alignItems: "center", gap: "6px" }}>
                            <StarMark size={13} tone="gold" />
                            <span>VIP Archive · {getPremiumVideoUnlockStars(price)} Stars / clip</span>
                          </div>
                          <div style={{ fontSize: "11.5px", color: "#71717a", marginTop: "3px" }}>
                            Tap any drop to unlock with Stars, or subscribe to unlock everything.
                          </div>
                        </div>
                        <button
                          type="button"
                          className="nhm-tactile"
                          onClick={handleSubscribeToggle}
                          style={{
                            backgroundColor: "#f3f4f6",
                            color: "#0a0b0d",
                            border: "none",
                            borderRadius: "9999px",
                            padding: "9px 15px",
                            fontSize: "12px",
                            fontWeight: "700",
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                            transition: "background-color 0.18s ease, transform 0.16s ease"
                          }}
                        >
                          Subscribe · {formatStars(price)} ⭐/mo
                        </button>
                      </div>
                    )}

                    {paneLoading && (!activeGroup || isAdjacent) && paneVideos.length === 0 ? (
                      <div style={{ ...loaderCenterStyle, padding: "80px 20px" }}>
                        <Loader2 size={28} className="animate-spin" color="#9ca3af" />
                        <span style={{ marginTop: "12px", color: "#9ca3af", fontSize: "13.5px" }}>
                          {tabKey === "premium" ? "Loading VIP exclusive drops..." : tabKey === "reposts" ? "Loading reposts..." : tabKey === "reels" ? "Loading reels..." : "Loading posts..."}
                        </span>
                      </div>
                    ) : (!activeGroup || isAdjacent) && paneVideos.length === 0 ? (
                      <div style={emptyVideosStyle}>
                        <div style={{ width: "54px", height: "54px", borderRadius: "10px", border: "1px solid #1d2028", background: "#111216", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "14px" }}>
                          {tabKey === "premium" ? <Lock size={22} strokeWidth={1.75} color="#d1d5db" /> : tabKey === "reposts" ? <Repeat2 size={22} strokeWidth={1.6} color="#9ca3af" /> : tabKey === "reels" ? <Film size={22} strokeWidth={1.6} color="#9ca3af" /> : <Grid3X3 size={22} strokeWidth={1.6} color="#9ca3af" />}
                        </div>
                        <span style={{ fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)", color: "#f3f4f6", fontWeight: "700", fontSize: "18px" }}>
                          {tabKey === "premium" ? "No VIP Exclusive Drops Yet" : tabKey === "reposts" ? "No Reposts Yet" : tabKey === "reels" ? "No Reels Yet" : "No Posts Yet"}
                        </span>
                        <span style={{ marginTop: "4px", color: "#8e8e93", fontSize: "13px" }}>
                          {tabKey === "premium" 
                            ? `When @${creatorUsername} publishes VIP exclusive drops, they will appear here.`
                            : tabKey === "reposts"
                            ? `When @${creatorUsername} reposts fellow creators, they will appear here.`
                            : tabKey === "reels"
                            ? `When @${creatorUsername} uploads videos or albums, they will appear here.`
                            : `When @${creatorUsername} uploads posts, they will appear here.`}
                        </span>
                      </div>
                    ) : (
                      <div
                        style={{ 
                          padding: (!activeGroup || isAdjacent) && tabKey === "posts" ? "0 0 30px 0" : (isDesktop ? "14px 12px 30px 12px" : "10px 0 24px 0"),
                          width: "100%",
                          boxSizing: "border-box"
                        }}
                      >
                        {!isAdjacent && activeGroup && (
                          <div key={`grp-hd-${activeGroup.id || activeGroup.title || "g"}`} className="nhm-sub-forward-in" style={groupHeaderStyle}>
                            <button type="button" onClick={handleCloseGroup} style={groupBackBtnStyle}>
                              <ArrowLeft size={20} strokeWidth={2.4} color="#f4f4f5" />
                              <span>Back to profile</span>
                            </button>
                            <span style={groupTitleStyle} title={activeGroup.title || "Collection"}>
                              {(activeGroup.title || "Collection").slice(0, 32)} ({activeGroup.videos.length} clips)
                            </span>
                          </div>
                        )}

                        {(!activeGroup || isAdjacent) && tabKey === "posts" ? (
                          <div style={{ width: "100%" }}>
                            {paneGridList.map((v, idx) => (
                              <FeedPost 
                                key={`${tabKey}-${v.reposted_by?.id ? `rp-${v.reposted_by.id}-` : ""}${v.chat_id || ''}:${v.message_id || v.id || idx}`}
                                video={v}
                                priority={!isAdjacent && idx < 2}
                                isLast={!isAdjacent && idx === paneGridList.length - 1}
                                onVideoClick={(vData) => handleVideoCardClick(vData)}
                                onCommentClick={(vData) => {
                                  if (onCommentClick) {
                                    onCommentClick(vData);
                                  } else {
                                    window.dispatchEvent(new CustomEvent("openCommentModal", { detail: { video: vData } }));
                                  }
                                }}
                                isAnyModalOpen={panePaused}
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
                            gap: isDesktop ? "3px" : "2px",
                            background: "#121318",
                            borderRadius: "4px",
                            alignItems: "start",
                            width: "100%"
                          }}>
                            {paneGridList.map((v, idx) => (
                              <VideoCard 
                                key={`${tabKey}-${v.reposted_by?.id ? `rp-${v.reposted_by.id}-` : ""}${v.chat_id || ""}:${v.message_id || v.id || idx}`}
                                video={v}
                                priority={!isAdjacent && idx < (isDesktop ? 8 : 6)}
                                isAnyModalOpen={panePaused}
                                onOpen={(vData, e) => handleVideoCardClick(vData, e)}
                                showDetails={false}
                                surface="profile"
                              />
                            ))}
                            {!isAdjacent && paneLoading && paneGridList.length > 0 && (
                              [...Array(isDesktop ? 4 : 3)].map((_, i) => (
                                <div
                                  key={`creator-more-skel-${i}`}
                                  style={{
                                    width: "100%",
                                    aspectRatio: "9 / 16",
                                    borderRadius: "8px",
                                    background: "#18181b",
                                    animation: "pulse 1.5s ease-in-out infinite"
                                  }}
                                />
                              ))
                            )}
                          </div>
                        )}

                        {!isAdjacent && paneHasMore && !activeGroup && (
                          <div ref={loaderSentinelRef} style={{ height: "1px", width: "100%", pointerEvents: "none" }} aria-hidden="true" />
                        )}
                      </div>
                    )}
                  </div>
                );
              };

              if (isDesktop || activeGroup) {
                return (
                  <div style={{ width: "100%", overflowX: "clip" }}>
                    <div
                      key={activeGroup ? "creator-group" : `creator-tab-${activeTab}`}
                      className={
                        activeGroup
                          ? "nhm-sub-forward-in"
                          : tabSlideDir === "forward"
                            ? "nhm-sub-forward-in"
                            : tabSlideDir === "backward"
                              ? "nhm-sub-backward-in"
                              : ""
                      }
                    >
                      {renderCreatorTabPane(activeTab, { isAdjacent: false })}
                    </div>
                  </div>
                );
              }

              return (
                <SwipeTabPager
                  ref={creatorPagerRef}
                  gestureTargetRef={mobileScrollRef}
                  stickyAnchorRef={creatorTabsBarRef}
                  stickyTopOffset={48}
                  activeIndex={activeCreatorTabIndex}
                  count={creatorTabs.length}
                  enabled={gesturesAllowed && !activeGroup}
                  ignoreRightAtFirst={true}
                  leftEdgeExcludePx={activeCreatorTabIndex > 0 ? 44 : 24}
                  rebindKey={navPushSeq}
                  getPaneScrollY={(idx) => {
                    const key = creatorTabs[idx];
                    const saved = key ? (tabScrollsRef.current[`${normalizedTarget}:${key}`] || 0) : 0;
                    const tabsOffset = creatorTabsBarRef.current ? creatorTabsBarRef.current.offsetTop : 0;
                    return Math.max(0, saved - tabsOffset);
                  }}
                  onDragProgress={handleCreatorSwipeProgress}
                  onChange={(nextIndex, dir) => {
                    const nextTab = creatorTabs[nextIndex];
                    if (!nextTab) return;
                    setTabSlideDir(dir);
                    handleTabChange(nextTab);
                  }}
                  renderPane={(paneIdx, { isAdjacent }) => {
                    const paneTab = creatorTabs[paneIdx];
                    if (!paneTab) return null;
                    return renderCreatorTabPane(paneTab, { isAdjacent });
                  }}
                />
              );
            })()}

    </>
  );

  const profileModalContent = (
    <div
      key={`creator-shell-${navPushSeq}`}
      ref={!isDesktop ? mobileScrollRef : null}
      onScroll={!isDesktop ? handleProfileScroll : undefined}
      style={{
        ...containerStyle,
        zIndex: zIndex || 1000040,
        pointerEvents: isExiting ? "none" : "auto",
        boxShadow: !isDesktop ? "-12px 0 32px rgba(0, 0, 0, 0.48)" : undefined,
        animation: isExiting
          ? (isDesktop
              ? "nhmDesktopPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
              : "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
          : (isDesktop
              ? "nhmDesktopPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
              : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"),
        overflow: isDesktop ? "hidden" : undefined,
        overflowY: isDesktop ? "hidden" : "auto",
        overflowX: "clip",
        WebkitOverflowScrolling: "touch",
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
              onNavigateHome={() => navigateFromCreatorDesktop("home", "/?tab=home", onClose)}
              onProfileClick={() => navigateFromCreatorDesktop("profile", "/?tab=profile", onClose)}
              onOpenDiscover={() => {
                onClose();
                window.dispatchEvent(new CustomEvent("openDiscoverCreatorsModal"));
              }}
              onPostClick={onClose}
              onSelectCategory={(catId) =>
                navigateFromCreatorDesktop(
                  { tab: "explore", exploreTab: "for_you", category: catId },
                  `/?tab=explore&category=${catId}`,
                  onClose
                )
              }
              onTabSwitch={(tab) => {
                if (tab === "community") {
                  navigateFromCreatorDesktop(
                    { tab: "explore", exploreTab: "community" },
                    "/?tab=explore&sub=community",
                    onClose
                  );
                } else {
                  navigateFromCreatorDesktop(
                    { tab: "explore", exploreTab: tab || "for_you" },
                    "/?tab=explore",
                    onClose
                  );
                }
              }}
            />

            {/* 2. MIDDLE CREATOR PROFILE COLUMN */}
            <div
              ref={desktopScrollRef}
              data-desktop-middle-pane="true"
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
                      title="Send Gift"
                    >
                      <Gift size={20} color="#f3f4f6" />
                    </button>
                  )}
                  <button onClick={handleShare} style={desktopHeaderIconBtnStyle} title="Share Profile">
                    <AtelierShareGlyph size={20} color="#d4d4d8" />
                  </button>
                  {!loading && !error && canAdminManage && (
                    <button
                      type="button"
                      onClick={handleOpenAdminSettings}
                      style={desktopHeaderIconBtnStyle}
                      title="Manage account settings"
                      aria-label="Manage account settings"
                    >
                      <Settings size={20} strokeWidth={1.85} color="#f3f4f6" />
                    </button>
                  )}
                </div>
              </div>

              {/* Main Body */}
              {loading ? (
                <div style={loaderCenterStyle}>
                  <Loader2 size={28} className="animate-spin" color="#d1d5db" />
                  <span style={{ marginTop: "12px", color: "var(--atelier-muted, #8a877f)", fontSize: "13.5px" }}>Loading profile...</span>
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
              onSelectTopic={(catId) =>
                navigateFromCreatorDesktop(
                  { tab: "explore", exploreTab: "for_you", category: catId },
                  `/?tab=explore&category=${catId}`,
                  onClose
                )
              }
              onSearchSubmit={(q) =>
                navigateFromCreatorDesktop(
                  { tab: "explore", searchQuery: q },
                  `/?tab=explore&q=${encodeURIComponent(q)}`,
                  onClose
                )
              }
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
            <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
              {!creatorData?.is_owner && isMonetizedCreator && creatorData?.allow_tips !== false && (
                <button 
                  onClick={handleOpenTipModal} 
                  style={navBtnStyle} 
                  title="Send Gift"
                >
                  <Gift size={24} color="#f3f4f6" />
                </button>
              )}
              <button onClick={handleShare} style={navBtnStyle} title="Share Profile">
                <AtelierShareGlyph size={24} color="#d4d4d8" />
              </button>
              {!loading && !error && canAdminManage && (
                <button
                  type="button"
                  onClick={handleOpenAdminSettings}
                  style={navBtnStyle}
                  title="Manage account settings"
                  aria-label="Manage account settings"
                >
                  <Settings size={22} strokeWidth={1.75} color="#f3f4f6" />
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div style={loaderCenterStyle}>
              <Loader2 size={28} className="animate-spin" color="#d1d5db" />
              <span style={{ marginTop: "12px", color: "var(--atelier-muted, #8a877f)", fontSize: "13.5px" }}>Loading profile...</span>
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

      {/* Collectible Gift Modal */}
      {showTipModal && (
        <CreatorTipModal 
          creator={creatorData}
          zIndex={subOverlayZIndex}
          onClose={() => setShowTipModal(false)}
          onTipSuccess={(starsAmt) => {
            showToast(`Sent collectible gift (${formatStars(starsAmt)} Stars) to @${creatorData?.username}.`, "success");
          }}
        />
      )}

      {/* Subscribe Modal (NOWPayments Crypto Flow) */}
      {showSubscribeModal && (
        <CreatorSubscribeModal 
          creator={creatorData}
          zIndex={subOverlayZIndex}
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
      {followListPresence.mounted && followListPresence.value && (
        <FollowListModal
          username={creatorData?.username || creatorUsername}
          displayName={creatorData?.display_name || creatorUsername}
          initialTab={followListPresence.value}
          followersCount={followersCount}
          followingCount={followingCount}
          currentUser={currentUser}
          isOwner={isOwner}
          isActive={!followListPresence.isExiting}
          isExiting={followListPresence.isExiting}
          zIndex={subOverlayZIndex}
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

      {/* 🛡️ ADMIN SETTINGS & MANAGEMENT MODALS FOR MANAGED CREATORS & USERBOTS */}
      {adminSettingsPresence.mounted && creatorData?.id && (
        <Suspense fallback={null}>
          <SettingsView
            user={creatorData}
            creatorStats={{
              ...(creatorData?.stats || {}),
              followers: followersCount,
              following: followingCount,
              subscribers: subscribersCount
            }}
            adminManageMode={true}
            targetUserId={creatorData.id}
            zIndex={adminSettingsZIndex}
            isActive={!adminSettingsPresence.isExiting}
            isExiting={adminSettingsPresence.isExiting}
            onBack={handleCloseAdminSettings}
            onOpenEditProfile={() => {
              setAdminSubModalZIndex(getNextOverlayZIndex());
              setShowAdminEditModal(true);
            }}
            onOpenCreatorStudio={() => {
              setAdminSubModalZIndex(getNextOverlayZIndex());
              setShowAdminStudioModal(true);
            }}
            onOpenUpload={() => launchDirectAdminUpload(activeTab === "premium" && isMonetizedCreator ? "premium" : "community")}
            onOpenPostStory={launchDirectStoryUpload}
            onShareProfile={handleShare}
            onUpdateUser={handleAdminUserUpdated}
            onAccountDeleted={handleAdminAccountDeleted}
          />
        </Suspense>
      )}

      {showAdminEditModal && creatorData?.id && (
        <Suspense fallback={null}>
          <EditProfileModal
            user={creatorData}
            adminManageMode={true}
            targetUserId={creatorData.id}
            zIndex={adminSubModalZIndex}
            onClose={() => setShowAdminEditModal(false)}
            onUpdateSuccess={(updatedUser, shouldClose = true) => {
              handleAdminUserUpdated(updatedUser);
              if (shouldClose) setShowAdminEditModal(false);
            }}
          />
        </Suspense>
      )}

      {showAdminStudioModal && creatorData?.id && (
        <Suspense fallback={null}>
          <CreatorStudioModal
            isOpen={showAdminStudioModal}
            onClose={() => setShowAdminStudioModal(false)}
            user={creatorData}
            adminManageMode={true}
            targetUserId={creatorData.id}
            zIndex={adminSubModalZIndex}
            onReturnToProfile={() => {
              setShowAdminStudioModal(false);
              setTimeout(() => handleCloseAdminSettings(), 100);
            }}
            onUpdateUser={handleAdminUserUpdated}
          />
        </Suspense>
      )}

      {showAdminUploadModal && creatorData?.id && (
        <Suspense fallback={null}>
          <CreatorUploadModal
            isOpen={showAdminUploadModal}
            onClose={() => {
              setShowAdminUploadModal(false);
              setPendingAdminUploadFile(null);
            }}
            defaultCategory={adminUploadDefaultCategory}
            user={creatorData}
            targetUserId={creatorData.id}
            zIndex={adminSubModalZIndex}
            initialFile={pendingAdminUploadFile}
            onUpdateUser={handleAdminUserUpdated}
            onSuccess={() => {
              fetchCreator(normalizedTarget, true);
            }}
          />
        </Suspense>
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

  // 🖼️ FULL PROFILE PICTURE PREVIEW LIGHTBOX (Portaled to body so parent transform/scroll never moves it)
  const avatarLightboxNode = showAvatarPreview ? (() => {
    const profileHandle = creatorData?.username || creatorUsername;
    const profileDisplay = creatorData?.display_name || profileHandle;
    const cleanProfileHandle = String(profileHandle || "").trim().replace(/^@+/, "");
    const shareTargets = buildExternalShareTargets({
      url: `${window.location.origin}/@${encodeURIComponent(cleanProfileHandle)}`,
      title: `${profileDisplay} on ${APP_CONFIG.appNamePrefix}`,
      text: `Check out @${profileHandle} on ${APP_CONFIG.appNamePrefix}`
    });

    const handleCopyProfileLink = async () => {
      const ok = await copyToClipboard(shareTargets.shareUrl, "Profile link copied!");
      if (ok) {
        setAvatarShareCopied(true);
        setTimeout(() => setAvatarShareCopied(false), 2000);
      }
    };

    const handleMoreProfileShare = async () => {
      if (navigator.share) {
        try {
          await navigator.share({
            title: shareTargets.shareTitle,
            text: shareTargets.shareText,
            url: shareTargets.shareUrl
          });
          return;
        } catch (err) {
          if (err?.name === "AbortError") return;
        }
      }
      openShareSheet({
        url: shareTargets.shareUrl,
        title: shareTargets.shareTitle,
        text: shareTargets.shareText,
        avatarUrl: creatorData?.avatar_url,
        subtitle: `@${profileHandle}`,
        username: profileHandle
      });
    };

    const openSocialShare = (targetUrl) => {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    };

    const avatarShareActions = [
      {
        key: "copy",
        label: avatarShareCopied ? "Copied" : "Copy link",
        bg: avatarShareCopied ? "#f3f4f6" : "#16181e",
        color: avatarShareCopied ? "#0a0b0d" : "#f4f4f5",
        icon: avatarShareCopied ? <Check size={20} strokeWidth={2.1} /> : <Link2 size={20} strokeWidth={1.75} />,
        onClick: handleCopyProfileLink
      },
      {
        key: "whatsapp",
        label: "WhatsApp",
        bg: "#16181e",
        color: "#7cc89c",
        icon: <FaWhatsapp size={21} />,
        onClick: () => openSocialShare(shareTargets.whatsappUrl)
      },
      {
        key: "x",
        label: "X",
        bg: "#16181e",
        color: "#f4f4f5",
        icon: <FaXTwitter size={19} />,
        onClick: () => openSocialShare(shareTargets.xUrl)
      },
      {
        key: "telegram",
        label: "Telegram",
        bg: "#16181e",
        color: "#9bc4e2",
        icon: <FaTelegram size={20} />,
        onClick: () => openSocialShare(shareTargets.telegramUrl)
      },
      {
        key: "more",
        label: "More",
        bg: "#16181e",
        color: "#d1d5db",
        icon: <MoreHorizontal size={20} strokeWidth={1.75} />,
        onClick: handleMoreProfileShare
      }
    ];

    const previewSrc = avatar;
    const isSvgSrc = previewImgMeta.isSvg || String(previewSrc || "").startsWith("data:image/svg+xml");
    const isSmallSquare =
      previewImgMeta.width > 0 &&
      previewImgMeta.width < 260 &&
      previewImgMeta.height < 260;

    return (
      <div
        ref={avatarLightboxRef}
        data-avatar-lightbox="true"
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
          width: "100%",
          height: "100dvh",
          maxHeight: "100dvh",
          overflow: "hidden",
          overscrollBehavior: "none",
          touchAction: "none",
          zIndex: Math.max(subOverlayZIndex, (Number(zIndex) || 1000040) + 10),
          backgroundColor: "var(--bg-color, #09090b)",
          backdropFilter: "none",
          WebkitBackdropFilter: "none",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: isDesktop
            ? "28px 40px 32px"
            : "max(18px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom))",
          boxSizing: "border-box",
          animation: "avatarLightboxFadeIn 0.22s ease-out forwards",
          userSelect: "none",
          WebkitUserSelect: "none",
          WebkitTouchCallout: "none"
        }}
      >
        {/* Top Bar */}
        <div style={{ width: "100%", display: "flex", justifyContent: "flex-end", alignItems: "center", flexShrink: 0 }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCloseAvatarPreview();
            }}
            aria-label="Close profile picture"
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              border: "none",
              backgroundColor: "#16181e",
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
        </div>

        {/* Centered Profile Photo */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px 0"
          }}
        >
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
              borderRadius: "4px",
              overflow: "hidden",
              border: "none",
              boxShadow: "none",
              backgroundColor: isSvgSrc ? "#16181e" : "#09090b",
              animation: "avatarLightboxPopIn 0.26s cubic-bezier(0.16, 1, 0.3, 1) forwards",
              userSelect: "none",
              WebkitUserSelect: "none",
              WebkitTouchCallout: "none"
            }}
          >
            <img
              src={previewSrc}
              alt={profileDisplay}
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
              onError={(e) => handleAvatarError(e, profileDisplay, cleanUname)}
              style={{
                display: "block",
                width: isSvgSrc
                  ? (isDesktop ? "300px" : "min(68vw, 260px)")
                  : (isSmallSquare ? (isDesktop ? "290px" : "min(66vw, 250px)") : "auto"),
                height: isSvgSrc
                  ? (isDesktop ? "300px" : "min(68vw, 260px)")
                  : "auto",
                maxWidth: isDesktop ? "min(62vw, 420px)" : "min(84vw, 350px)",
                maxHeight: isDesktop ? "58vh" : "54vh",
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
        </div>

        {/* Bottom TikTok-Style Share Profile Bar */}
        <div
          data-avatar-share-bar="true"
          onClick={(e) => e.stopPropagation()}
          style={{
            width: "100%",
            maxWidth: "420px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "12px",
            flexShrink: 0,
            paddingTop: "8px"
          }}
        >
          <span
            style={{
              fontSize: "12px",
              fontWeight: "600",
              letterSpacing: "0.02em",
              color: "#8e929c"
            }}
          >
            Share profile
          </span>
          <div
            style={{
              width: "100%",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "8px"
            }}
          >
            {avatarShareActions.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                aria-label={item.label}
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "6px",
                  background: "none",
                  border: "none",
                  padding: "4px 2px",
                  cursor: "pointer",
                  color: "#d4d4d8",
                  WebkitTapHighlightColor: "transparent"
                }}
              >
                <span
                  style={{
                    width: "46px",
                    height: "46px",
                    borderRadius: "50%",
                    backgroundColor: item.bg,
                    color: item.color,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transition: "transform 0.15s ease, background-color 0.15s ease"
                  }}
                >
                  {item.icon}
                </span>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: "500",
                    color: "#9ca3af",
                    lineHeight: 1.2,
                    whiteSpace: "nowrap"
                  }}
                >
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  })() : null;

  if (typeof document !== "undefined") {
    return (
      <>
        {createPortal(profileModalContent, document.body)}
        {avatarLightboxNode && createPortal(avatarLightboxNode, document.body)}
      </>
    );
  }

  return (
    <>
      {profileModalContent}
      {avatarLightboxNode}
    </>
  );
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
  backgroundColor: "rgba(9, 9, 11, 0.98)",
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
  minWidth: "44px",
  minHeight: "44px",
  width: "44px",
  height: "44px",
  padding: 0, 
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
  ...PROFILE_LINK_STYLE,
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  fontSize: "13px"
};

// Mobile Action Buttons
const mobileActionButtonsRow = {
  display: "flex",
  width: "100%",
  gap: "8px",
  marginTop: "8px",
  marginBottom: "4px"
};

const mobileFollowBtn = {
  flex: "0.85 1 0",
  minWidth: 0,
  height: "44px",
  padding: "0 12px",
  borderRadius: "9999px",
  fontSize: "14px",
  fontWeight: "600",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "all 0.2s ease"
};

const mobileSubscribeBtn = {
  flex: "1.1 1 0",
  minWidth: 0,
  height: "44px",
  padding: "0 14px",
  borderRadius: "9999px",
  fontSize: "13.5px",
  fontWeight: "600",
  whiteSpace: "nowrap",
  border: "none",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const mobileSecondaryBtn = {
  height: "44px",
  padding: "0 18px",
  backgroundColor: "#181a20",
  color: "#f3f4f6",
  border: "none",
  borderRadius: "9999px",
  fontSize: "13.5px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer"
};

const mobileIconBtn = {
  height: "44px",
  width: "44px",
  backgroundColor: "#181a20",
  border: "none",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  flexShrink: 0
};

// Desktop Action Buttons
const desktopFollowBtn = {
  flex: "1 1 0",
  minWidth: 0,
  height: "44px",
  padding: "0 20px",
  borderRadius: "9999px",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  whiteSpace: "nowrap",
  transition: "all 0.2s ease"
};

const desktopSubscribeBtn = {
  flex: "1 1 0",
  minWidth: 0,
  height: "44px",
  padding: "0 20px",
  borderRadius: "9999px",
  fontSize: "14px",
  fontWeight: "700",
  border: "none",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  whiteSpace: "nowrap"
};

const desktopSecondaryBtn = {
  height: "42px",
  padding: "0 18px",
  backgroundColor: "#181a20",
  color: "#f3f4f6",
  border: "none",
  borderRadius: "9999px",
  fontSize: "13.5px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer"
};

const desktopIconBtnStyle = {
  background: "#181a20",
  border: "none",
  borderRadius: "50%",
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
  padding: "10px 0",
  minHeight: "46px",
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
  backgroundColor: "var(--atelier-surface, #111114)",
  border: "1px solid var(--atelier-hairline, rgba(255, 255, 255, 0.068))",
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
  background: "#16181e",
  color: "#e5e7eb",
  border: "none",
  borderRadius: "9999px",
  padding: "10px 24px",
  fontWeight: "600",
  fontSize: "13.5px",
  letterSpacing: "0.01em",
  cursor: "pointer"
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
  border: "none",
  borderRadius: "9999px",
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
  borderLeft: "1px solid var(--border-color, #22252c)",
  borderRight: "1px solid var(--border-color, #22252c)",
  display: "flex",
  flexDirection: "column",
  position: "relative",
  boxSizing: "border-box",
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
  backgroundColor: "rgba(10, 11, 13, 0.88)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  borderBottom: "none",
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
  background: "#16181e",
  border: "none",
  borderRadius: "50%",
  minWidth: "48px",
  minHeight: "48px",
  width: "48px",
  height: "48px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease",
  flexShrink: 0
};

const desktopHeaderIconBtnStyle = {
  background: "#16181e",
  border: "none",
  borderRadius: "50%",
  width: "40px",
  height: "40px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const groupHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 14px",
  marginBottom: "8px",
  background: "#111215",
  borderRadius: "16px",
  border: "none"
};

const groupBackBtnStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  background: "none",
  border: "none",
  color: "#d4d4d8",
  fontSize: "13.5px",
  fontWeight: "600",
  cursor: "pointer",
  minHeight: "36px",
  padding: "0 4px"
};

const groupTitleStyle = {
  fontSize: "12.5px",
  color: "#8e8e8e",
  fontWeight: "500",
  maxWidth: "52%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

