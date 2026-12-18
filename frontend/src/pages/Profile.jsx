import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { 
  ArrowLeft, Settings, Grid3X3, Heart, Lock,
  Camera, Sparkles, Edit3, MapPin, Globe, Award, ExternalLink, ShieldCheck, Eye,
  Film, Play, Plus, ChevronRight, TrendingUp, Link2, ChevronDown, Bookmark, Copy, UserPlus, Loader2, Clock, Trash2, Repeat2, Star
} from "lucide-react";
import { FaTelegram } from "react-icons/fa6";
import TwitterVerifiedBadge from "../components/TwitterVerifiedBadge";
import DirectMessageIcon from "../components/DirectMessageIcon"; 
import { AtelierBellGlyph } from "../components/AtelierIdentity";
import { getNextOverlayZIndex } from "../utils/zIndex";
import VideoCard from "../components/VideoCard"; 
import SettingsView from "../components/SettingsView"; 
import CreatorSetupModal from "../components/CreatorSetupModal";
import EditProfileModal from "../components/EditProfileModal";
import CreatorProfileModal from "../components/CreatorProfileModal";
import CreatorStudioModal from "../components/CreatorStudioModal";
import CreatorUploadModal from "../components/CreatorUploadModal";
import DiscoverCreatorsSection from "../components/DiscoverCreatorsSection";
import DiscoverCreatorsModal from "../components/DiscoverCreatorsModal";
import StoryAvatar from "../components/StoryAvatar";
import StoryHighlightsTray from "../components/StoryHighlightsTray";
import StoryComposerModal from "../components/StoryComposerModal";
import { pickVideoFileDirectly, pickStoryMediaDirectly } from "../utils/directMediaPicker";
import FeedPost from "../components/FeedPost";
import { isBackgroundScrollLocked, useRestoreScrollAfterOverlay } from "../utils/scrollLock";
import PostOptionsModal from "../components/PostOptionsModal";
import ReportModal from "../components/ReportModal";
import FollowListModal from "../components/FollowListModal";
import DesktopLeftSidebar from "../components/DesktopLeftSidebar";
import DesktopRightSidebar from "../components/DesktopRightSidebar";
import PullToRefresh from "../components/PullToRefresh";
import { useVideos } from "../hooks/useVideos";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { warmGalleryThumbnails } from "../utils/galleryPrefetch";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import SwipeTabPager from "../components/SwipeTabPager";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../config";
import { isUserSubscribedToCreator, getVideoCreatorHandle } from "../utils/subscription";
import { showToast, promptLogin, openShareSheet, showConfirm, promptEmailVerification } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { getAuthAndViewerHeaders, navigateSpa } from "../utils/viewer";
import { formatStars, openStarStoreModal, openPremiumUnlockModal } from "../utils/stars";
import { CALM_LINK_BLUE, PROFILE_LINK_STYLE, renderBioWithLinks, resolveCreatorTelegramLink } from "../utils/bioLinks";
import { StarMark } from "../components/StarEmblems";

export default function Profile({ 
  user, 
  isActive = true,
  isRootModalOpen = false,
  onLogout, 
  onNavigateTab = null,
  setHideFooter, 
  setActiveVideo, 
  setShowPaywall, 
  onUpdateUser,
  onCreatorClick,
  onOpenDiscoverCreators,
  onCommentClick
}) {
  const [activeTab, setActiveTab] = useState("videos");
  const [tabSlideDir, setTabSlideDir] = useState(null);
  const [visitedTabs, setVisitedTabs] = useState({ videos: true });
  const [currentView, setCurrentView] = useState("profile");
  const [isDesktop, setIsDesktop] = useState(window.innerWidth > 1024);
  const [showDiscoverModal, setShowDiscoverModal] = useState(false);
  const mobileProfileWrapRef = useRef(null);
  const profileTabShiftRef = useRef(null);

  const handleOpenDiscover = useCallback(() => {
    if (onOpenDiscoverCreators) {
      onOpenDiscoverCreators();
    } else {
      setShowDiscoverModal(true);
    }
  }, [onOpenDiscoverCreators]);

  useEffect(() => {
    if (!user?.is_creator && activeTab === "premium") {
      setActiveTab("videos");
    }
  }, [user?.is_creator, activeTab]);
  
  const [activeGroup, setActiveGroup] = useState(null);
  const [deletedVideoIds, setDeletedVideoIds] = useState(new Set());
  const [showStudioModal, setShowStudioModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showStoryComposer, setShowStoryComposer] = useState(false);
  const [pendingUploadFile, setPendingUploadFile] = useState(null);
  const [pendingStoryFile, setPendingStoryFile] = useState(null);
  const [showDiscoverCreators, setShowDiscoverCreators] = useState(false);
  const [uploadDefaultCategory, setUploadDefaultCategory] = useState("community");

  const launchDirectPostUpload = (cat = "community") => {
    setUploadDefaultCategory(cat);
    if (user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "upload", email: user.email || "" });
      return;
    }
    const opened = pickVideoFileDirectly((file) => {
      setPendingUploadFile(file);
      setShowUploadModal(true);
    });
    if (!opened) setShowUploadModal(true);
  };

  const launchDirectStoryUpload = () => {
    const isAllowed = Boolean(user?.role === "admin" || user?.is_managed || user?.is_creator || user?.role === "creator");
    if (!isAllowed) {
      setShowStoryComposer(true);
      return;
    }
    if (user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "story", email: user.email || "" });
      return;
    }
    const opened = pickStoryMediaDirectly((file) => {
      setPendingStoryFile(file);
      setShowStoryComposer(true);
    });
    if (!opened) setShowStoryComposer(true);
  };
  
  // Creator & Social Modals
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [followListTab, setFollowListTab] = useState(null); // "followers" | "following" | null
  const [followListZIndex, setFollowListZIndex] = useState(1000250);
  const [optionsVideo, setOptionsVideo] = useState(null);
  const [reportedVideo, setReportedVideo] = useState(null);

  const isAnyModalOpen = Boolean(
    showSetupModal || 
    showEditModal || 
    showPreviewModal || 
    showStudioModal || 
    showUploadModal || 
    showStoryComposer ||
    showDiscoverModal || 
    followListTab ||
    optionsVideo || 
    reportedVideo || 
    currentView !== "profile"
  );
  
  // Live profile stats
  const [creatorStats, setCreatorStats] = useState({
    posts: 0,
    reposts: 0,
    followers: 0,
    following: 0,
    subscribers: 0,
    likes: 0,
    views: 0
  });
  const [highlights, setHighlights] = useState([]);
  // User/Creator's own posts state (hydrated in 1 shot alongside stats & highlights)
  const [creatorPosts, setCreatorPosts] = useState([]);
  const [creatorPostsLoading, setCreatorPostsLoading] = useState(false);
  const [creatorPostsPage, setCreatorPostsPage] = useState(1);
  const [hasMoreCreatorPosts, setHasMoreCreatorPosts] = useState(true);

  // 🟢 NEW: Scroll Tracking State
  const [isUIHidden, setIsUIHidden] = useState(false);
  const [showScrolledHeader, setShowScrolledHeader] = useState(false);
  
  const loaderRef = useRef(null);
  const scrollContainerRef = useRef(null); 
  const scrollPositionRef = useRef(0);
  const subTabScrollRef = useRef({});
  const activeProfileTabRef = useRef(activeTab);
  const wasGroupOpenRef = useRef(false);
  const wasSettingsOpenRef = useRef(false);
  const settingsReturnScrollRef = useRef(0);
  const lastScrollY = useRef(0);

  useEffect(() => {
    activeProfileTabRef.current = activeTab;
  }, [activeTab]);

  const getProfileScrollY = useCallback(() => {
    if (isDesktop && scrollContainerRef.current) {
      return scrollContainerRef.current.scrollTop || 0;
    }
    return window.scrollY || document.documentElement.scrollTop || 0;
  }, [isDesktop]);

  const setProfileScrollY = useCallback((y, smooth = false) => {
    const safeY = Math.max(0, Math.round(y || 0));
    if (isDesktop && scrollContainerRef.current) {
      if (smooth) scrollContainerRef.current.scrollTo({ top: safeY, behavior: "smooth" });
      else scrollContainerRef.current.scrollTop = safeY;
    } else if (!isDesktop) {
      try {
        window.scrollTo({ top: safeY, behavior: smooth ? "smooth" : "instant" });
      } catch (_) {
        window.scrollTo(0, safeY);
      }
    }
  }, [isDesktop]);

  const shouldHideUI = isUIHidden && !isDesktop; // Mobile only
  useSmoothWheelScroll(scrollContainerRef, { enabled: isDesktop && isActive });

  useEffect(() => {
    const handleResize = () => {
      const next = window.innerWidth > 1024;
      setIsDesktop((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const handleOpenStudio = () => setShowStudioModal(true);
    window.addEventListener("openCreatorStudio", handleOpenStudio);
    return () => window.removeEventListener("openCreatorStudio", handleOpenStudio);
  }, []);

  // Fetch live stats, highlights & page-1 posts for user/creator profile in one request
  useEffect(() => {
    if (!user?.username) return;
    let isMounted = true;
    setCreatorPostsLoading(true);

    const headers = getAuthAndViewerHeaders();

    fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(user.username)}`, { headers })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!isMounted || !data?.creator) return;
        if (data.creator.stats) {
          setCreatorStats(data.creator.stats);
        }
        if (Array.isArray(data.creator.highlights)) {
          setHighlights(data.creator.highlights);
        }
        if (Array.isArray(data.videos)) {
          setCreatorPosts(data.videos);
          setHasMoreCreatorPosts(data.videos.length >= 12);
          setCreatorPostsPage(2);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setCreatorPostsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [user?.username]);

  // Keep highlights tray synced whenever stories or highlights change across StoryComposer, StoryPlayer, or CreatorStudio
  useEffect(() => {
    if (!user?.username) return;
    const handleHighlightsSync = async (e) => {
      const targetUname = String(e?.detail?.username || user.username).replace(/^@/, "").toLowerCase();
      if (targetUname !== String(user.username).toLowerCase()) return;
      if (e?.detail?.highlight && (e.detail.action === "created" || e.detail.action === "updated")) {
        const hl = e.detail.highlight;
        setHighlights((prev) => [hl, ...prev.filter((h) => h.id !== hl.id && !h.is_auto)]);
        return;
      }
      if (e?.detail?.action === "deleted" && e?.detail?.deletedId) {
        setHighlights((prev) => prev.filter((h) => h.id !== e.detail.deletedId));
        return;
      }
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(user.username)}/highlights`, {
          headers: getAuthAndViewerHeaders()
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.highlights)) setHighlights(data.highlights);
        }
      } catch (_) {}
    };
    window.addEventListener("highlightsUpdated", handleHighlightsSync);
    return () => window.removeEventListener("highlightsUpdated", handleHighlightsSync);
  }, [user?.username]);

  const currentViewRef = useRef(currentView);
  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  const activeGroupRef = useRef(activeGroup);
  useEffect(() => {
    activeGroupRef.current = activeGroup;
  }, [activeGroup]);

  const followListTabRef = useRef(followListTab);
  useEffect(() => {
    followListTabRef.current = followListTab;
  }, [followListTab]);

  const settingsPresence = useMotionPresence(currentView === "settings", MOTION_DURATIONS.pop);
  const followListPresence = useMotionPresence(
    followListTab && user?.username ? followListTab : null,
    MOTION_DURATIONS.pop
  );
  const previewCreatorPresence = useMotionPresence(
    showPreviewModal && user?.username ? user.username : null,
    MOTION_DURATIONS.pop
  );
  const discoverPresence = useMotionPresence(Boolean(showDiscoverModal), MOTION_DURATIONS.pop);

  const handleOpenFollowList = useCallback((tab) => {
    setFollowListZIndex(getNextOverlayZIndex());
    followListTabRef.current = tab;
    setFollowListTab(tab);
    const currentState = window.history.state || {};
    if (!currentState.profileFollowList) {
      window.history.pushState(
        { ...currentState, profileFollowList: tab },
        document.title,
        window.location.href
      );
    } else if (currentState.profileFollowList !== tab) {
      window.history.replaceState(
        { ...currentState, profileFollowList: tab },
        document.title,
        window.location.href
      );
    }
  }, []);

  const handleFollowListTabChange = useCallback((newTab) => {
    followListTabRef.current = newTab;
    setFollowListTab(newTab);
    const currentState = window.history.state || {};
    if (currentState.profileFollowList && currentState.profileFollowList !== newTab) {
      window.history.replaceState(
        { ...currentState, profileFollowList: newTab },
        document.title,
        window.location.href
      );
    }
  }, []);

  const handleCloseFollowList = useCallback(() => {
    followListTabRef.current = null;
    setFollowListTab(null);
    if (window.history.state?.profileFollowList) {
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const clearNestedModals = () => {
      followListTabRef.current = null;
      setFollowListTab(null);
      activeGroupRef.current = null;
      setActiveGroup(null);
    };
    window.addEventListener("navigateToTab", clearNestedModals);
    return () => window.removeEventListener("navigateToTab", clearNestedModals);
  }, []);

  const handleOpenSettings = () => {
    settingsReturnScrollRef.current = getProfileScrollY();
    wasSettingsOpenRef.current = true;
    setCurrentView("settings");
    currentViewRef.current = "settings";
    if (!window.history.state?.settingsOpen) {
      window.history.pushState(
        { ...(window.history.state || {}), settingsOpen: true },
        document.title,
        window.location.href
      );
    }
  };

  const handleCloseSettings = () => {
    currentViewRef.current = "profile";
    setCurrentView("profile");
    if (window.history.state?.settingsOpen) {
      window.history.back();
    }
  };

  useEffect(() => {
    if (currentView === "settings") {
      wasSettingsOpenRef.current = true;
      return;
    }
    if (!wasSettingsOpenRef.current || currentView !== "profile") return;
    wasSettingsOpenRef.current = false;
    const savedY = settingsReturnScrollRef.current || 0;
    requestAnimationFrame(() => {
      setProfileScrollY(savedY);
      requestAnimationFrame(() => setProfileScrollY(savedY));
    });
    const t = setTimeout(() => {
      if (Math.abs(getProfileScrollY() - savedY) > 6) setProfileScrollY(savedY);
    }, 65);
    return () => clearTimeout(t);
  }, [currentView, getProfileScrollY, setProfileScrollY]);

  const handleCloseGroup = useCallback(() => {
    activeGroupRef.current = null;
    setActiveGroup(null);
    if (window.history.state?.albumOpen) {
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const handleProfilePopState = (event) => {
      const state = event.state || {};

      // Restore or close Profile FollowListModal based on history state
      if (state.profileFollowList && !state.creatorProfile && !state.videoPlayer && !state.storyPlayer) {
        if (followListTabRef.current !== state.profileFollowList) {
          followListTabRef.current = state.profileFollowList;
          setFollowListTab(state.profileFollowList);
        }
        return;
      }
      if (followListTabRef.current && (!state.profileFollowList || state.creatorProfile)) {
        followListTabRef.current = null;
        setFollowListTab(null);
        if (!state.creatorProfile) return;
      }

      // Restore or close SettingsView based on history state (only when Profile tab is active)
      if (
        state.settingsOpen &&
        window.__activeTab === "profile" &&
        !state.creatorProfile &&
        !state.videoPlayer &&
        !state.messagesModal &&
        currentViewRef.current !== "settings"
      ) {
        currentViewRef.current = "settings";
        setCurrentView("settings");
        return;
      }
      if (currentViewRef.current === "settings" && !state.settingsOpen) {
        currentViewRef.current = "profile";
        setCurrentView("profile");
        return;
      }

      if (activeGroupRef.current && !state.albumOpen) {
        activeGroupRef.current = null;
        setActiveGroup(null);
        return;
      }
    };
    window.addEventListener("popstate", handleProfilePopState);
    return () => window.removeEventListener("popstate", handleProfilePopState);
  }, []);

  // Always land on Profile main view when leaving/returning to the Profile tab or tapping Profile again
  useEffect(() => {
    if (!isActive && currentViewRef.current !== "profile") {
      currentViewRef.current = "profile";
      setCurrentView("profile");
      if (window.history.state?.settingsOpen) {
        const clean = { ...(window.history.state || {}) };
        delete clean.settingsOpen;
        delete clean.settingsModal;
        delete clean.settingsSearch;
        delete clean.logoutConfirm;
        window.history.replaceState(clean, document.title, window.location.href);
      }
    } else if (isActive && !window.history.state?.settingsOpen && currentViewRef.current !== "profile") {
      currentViewRef.current = "profile";
      setCurrentView("profile");
    }
  }, [isActive]);

  const isMediaPaused = Boolean(isAnyModalOpen || isRootModalOpen || !isActive);

  useEffect(() => {
    const handleTabReselected = (e) => {
      if (e?.detail === "profile") {
        if (activeProfileTabRef.current) {
          subTabScrollRef.current[activeProfileTabRef.current] = 0;
        }
        scrollPositionRef.current = 0;
        if (currentViewRef.current === "settings") {
          currentViewRef.current = "profile";
          setCurrentView("profile");
          if (window.history.state?.settingsOpen) {
            window.history.back();
          }
        }
        if (window.innerWidth <= 1024) {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    };
    window.addEventListener("tabReselected", handleTabReselected);
    return () => window.removeEventListener("tabReselected", handleTabReselected);
  }, []);

  // 🟢 Footer broadcast logic
  useEffect(() => {
    if (currentView === "settings" || isAnyModalOpen) {
      setHideFooter(true);
    } else if (isActive) {
      setHideFooter(false);
    }
    return () => setHideFooter(false);
  }, [currentView, isAnyModalOpen, isActive, setHideFooter]);

  useEffect(() => {
    setActiveGroup(null);
  }, [activeTab]);

  const fetchLimit = isDesktop ? 24 : 18;
  const creatorPostsLimit = isDesktop ? 24 : 18;

  const { videos: liked, loading: likedLoading, hasMore: hasMoreLiked, loadMore: loadMoreLiked, refresh: refreshLiked } = useVideos("likes", fetchLimit, Boolean(visitedTabs.likes));
  const { videos: saved, loading: savedLoading, hasMore: hasMoreSaved, loadMore: loadMoreSaved, refresh: refreshSaved } = useVideos("saved", fetchLimit, Boolean(visitedTabs.saved));
  const { videos: reposted, loading: repostsLoading, hasMore: hasMoreReposts, loadMore: loadMoreReposts, refresh: refreshReposts } = useVideos("reposts", fetchLimit, Boolean(visitedTabs.reposts));
  const { videos: history, loading: historyLoading, hasMore: hasMoreHistory, loadMore: loadMoreHistory, refresh: refreshHistory } = useVideos("history", fetchLimit, Boolean(visitedTabs.history));

  // Creator's VIP Exclusive posts state
  const [creatorPremiumPosts, setCreatorPremiumPosts] = useState([]);
  const [creatorPremiumLoading, setCreatorPremiumLoading] = useState(false);
  const [creatorPremiumPage, setCreatorPremiumPage] = useState(1);
  const [hasMoreCreatorPremiumPosts, setHasMoreCreatorPremiumPosts] = useState(true);
  const [hasLoadedPremiumOnce, setHasLoadedPremiumOnce] = useState(false);

  const fetchCreatorPosts = useCallback(async (targetPage, isNew) => {
    if (!user?.username) return;
    setCreatorPostsLoading(true);
    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(user.username)}/videos?page=${targetPage}&limit=${creatorPostsLimit}`,
        { headers: getAuthAndViewerHeaders() }
      );
      const data = await res.json();
      if (data?.videos) {
        warmGalleryThumbnails(data.videos, { limit: creatorPostsLimit });
        setCreatorPosts(prev => {
          const combined = isNew ? data.videos : [...prev, ...data.videos];
          const map = new Map();
          combined.forEach(v => map.set(`${v.reposted_by?.id ? `rp-${v.reposted_by.id}-` : ""}${v.chat_id}:${v.message_id}`, v));
          return Array.from(map.values());
        });
        setHasMoreCreatorPosts(Boolean(data.hasMore));
        setCreatorPostsPage(targetPage + 1);
      }
    } catch (e) {
      console.error("Failed to load profile posts", e);
    } finally {
      setCreatorPostsLoading(false);
    }
  }, [user?.username, creatorPostsLimit]);

  const fetchCreatorPremiumPosts = useCallback(async (targetPage, isNew) => {
    if (!user?.username || !user?.is_creator) return;
    setCreatorPremiumLoading(true);
    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(user.username)}/videos?tab=premium&page=${targetPage}&limit=${fetchLimit}`,
        { headers: getAuthAndViewerHeaders() }
      );
      const data = await res.json();
      if (data?.videos) {
        warmGalleryThumbnails(data.videos, { limit: creatorPostsLimit });
        setCreatorPremiumPosts(prev => {
          const combined = isNew ? data.videos : [...prev, ...data.videos];
          const map = new Map();
          combined.forEach(v => map.set(`${v.chat_id}:${v.message_id}`, v));
          return Array.from(map.values());
        });
        setHasMoreCreatorPremiumPosts(Boolean(data.hasMore));
        setCreatorPremiumPage(targetPage + 1);
        setHasLoadedPremiumOnce(true);
      }
    } catch (e) {
      console.error("Failed to load creator VIP posts", e);
    } finally {
      setCreatorPremiumLoading(false);
    }
  }, [user?.username, user?.is_creator, fetchLimit]);

  // 🟢 Live Avatar Sync: Immediately update creator's cached tab videos when own avatar is updated
  useEffect(() => {
    const handleAvatarUpdate = (e) => {
      const detail = e.detail || {};
      const evUserId = detail.userId ?? detail.user?.id;
      const evUsername = String(detail.username || detail.user?.username || "").replace(/^@/, "").toLowerCase();
      const myUsername = String(user?.username || "").replace(/^@/, "").toLowerCase();
      if (evUserId && user?.id && Number(evUserId) !== Number(user.id)) return;
      if (!evUserId && evUsername && myUsername && evUsername !== myUsername) return;
      const newUrl = detail.avatarUrl || detail.user?.avatar_url;
      if (newUrl) {
        setCreatorPosts(prev => prev.map(v => ({ ...v, avatar_url: newUrl })));
        setCreatorPremiumPosts(prev => prev.map(v => ({ ...v, avatar_url: newUrl })));
      }
    };
    window.addEventListener("userAvatarUpdated", handleAvatarUpdate);
    return () => window.removeEventListener("userAvatarUpdated", handleAvatarUpdate);
  }, [user?.id, user?.username]);

  useEffect(() => {
    const handleRepostSync = (e) => {
      const { message_id, reposted, reposts_count } = e.detail || {};
      const targetId = String(message_id || "");
      if (!targetId) return;

      const syncOwnList = (prev) =>
        (prev || []).map((v) =>
          String(v.message_id || "") === targetId
            ? {
                ...v,
                is_reposted: Boolean(reposted),
                reposts_count: typeof reposts_count === "number" ? reposts_count : v.reposts_count
              }
            : v
        );

      setCreatorPosts(syncOwnList);
      setCreatorPremiumPosts(syncOwnList);
    };
    window.addEventListener("videoRepostChanged", handleRepostSync);
    return () => window.removeEventListener("videoRepostChanged", handleRepostSync);
  }, []);

  useEffect(() => {
    if (user?.is_creator && user?.username && activeTab === "premium" && !hasLoadedPremiumOnce && !creatorPremiumLoading) {
      setCreatorPremiumPage(1);
      fetchCreatorPremiumPosts(1, true);
    }
  }, [user?.is_creator, user?.username, activeTab, hasLoadedPremiumOnce, creatorPremiumLoading, fetchCreatorPremiumPosts]);

  const handleUploadSuccess = useCallback((newVideo) => {
    if (!newVideo?.message_id) return;
    let added = false;
    setCreatorPosts((prev) => {
      if (prev.some((v) => String(v.message_id) === String(newVideo.message_id))) return prev;
      added = true;
      return [newVideo, ...prev];
    });
    const isVip = String(newVideo.category || "").toLowerCase().trim() === "premium" || Boolean(newVideo.is_premium);
    if (isVip) {
      setCreatorPremiumPosts((prev) => {
        if (prev.some((v) => String(v.message_id) === String(newVideo.message_id))) return prev;
        return [newVideo, ...prev];
      });
    }
    if (added) {
      setCreatorStats((prev) => ({
        ...prev,
        posts: (prev.posts || 0) + 1
      }));
    }
  }, []);

  useEffect(() => {
    const onCreatorPostCreated = (ev) => {
      const newVideo = ev?.detail?.video;
      if (!newVideo?.message_id) return;
      if (user?.id && Number(newVideo.uploader_id) !== Number(user.id)) return;
      handleUploadSuccess(newVideo);
    };
    window.addEventListener("creatorPostCreated", onCreatorPostCreated);
    return () => window.removeEventListener("creatorPostCreated", onCreatorPostCreated);
  }, [user?.id, handleUploadSuccess]);

  let rawVideosToDisplay = [];
  let loading = false;
  let hasMore = false;
  let loadMore = () => {};

  if (activeTab === "videos" || activeTab === "reels") {
    rawVideosToDisplay = creatorPosts;
    loading = creatorPostsLoading;
    hasMore = hasMoreCreatorPosts;
    loadMore = () => {
      if (!creatorPostsLoading && hasMoreCreatorPosts) {
        fetchCreatorPosts(creatorPostsPage, false);
      }
    };
  } else if (activeTab === "premium" && user?.is_creator) {
    rawVideosToDisplay = creatorPremiumPosts;
    loading = creatorPremiumLoading;
    hasMore = hasMoreCreatorPremiumPosts;
    loadMore = () => {
      if (!creatorPremiumLoading && hasMoreCreatorPremiumPosts) {
        fetchCreatorPremiumPosts(creatorPremiumPage, false);
      }
    };
  } else if (activeTab === "likes") {
    rawVideosToDisplay = liked || [];
    loading = likedLoading;
    hasMore = hasMoreLiked;
    loadMore = loadMoreLiked;
  } else if (activeTab === "saved") {
    rawVideosToDisplay = saved || [];
    loading = savedLoading;
    hasMore = hasMoreSaved;
    loadMore = loadMoreSaved;
  } else if (activeTab === "reposts") {
    rawVideosToDisplay = reposted || [];
    loading = repostsLoading;
    hasMore = hasMoreReposts;
    loadMore = loadMoreReposts;
  } else if (activeTab === "history") {
    rawVideosToDisplay = history || [];
    loading = historyLoading;
    hasMore = hasMoreHistory;
    loadMore = loadMoreHistory;
  }

  // 🟢 Pull to Refresh handler
  const handleRefresh = useCallback(async () => {
    try {
      const token = localStorage.getItem("token");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      // 1. Refresh creator stats and highlights
      if (user?.username) {
        fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(user.username)}`, { headers })
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data?.creator?.stats) {
              setCreatorStats(data.creator.stats);
              setFollowersCount(Number(data.creator.stats.followers || 0));
              setFollowingCount(Number(data.creator.stats.following || 0));
            }
            if (data?.creator?.highlights) {
              setHighlights(data.creator.highlights);
            }
          })
          .catch(() => {});
      }

      // 2. Refresh auth profile state
      if (token && onUpdateUser) {
        fetch(`${APP_CONFIG.apiUrl}/api/auth/me`, { headers })
          .then(res => res.ok ? res.json() : null)
          .then(freshUser => {
            if (freshUser) onUpdateUser(freshUser);
          })
          .catch(() => {});
      }

      // 3. Refresh active tab videos from page 1
      if (activeTab === "videos" || activeTab === "reels") {
        setCreatorPostsPage(1);
        await fetchCreatorPosts(1, true);
      } else if (activeTab === "premium" && user?.is_creator) {
        setCreatorPremiumPage(1);
        await fetchCreatorPremiumPosts(1, true);
      } else if (activeTab === "likes") {
        if (refreshLiked) await refreshLiked();
      } else if (activeTab === "saved") {
        if (refreshSaved) await refreshSaved();
      } else if (activeTab === "reposts") {
        if (refreshReposts) await refreshReposts();
      } else if (activeTab === "history") {
        if (refreshHistory) await refreshHistory();
      }
    } catch (err) {
      console.error("Profile pull-to-refresh error:", err);
    }
  }, [user?.username, user?.is_creator, activeTab, fetchCreatorPosts, fetchCreatorPremiumPosts, refreshLiked, refreshSaved, refreshReposts, refreshHistory, onUpdateUser]);

  const handleClearWatchHistory = async () => {
    const ok = await showConfirm({
      title: "Clear watch history?",
      message: "All videos in your watch history will be removed.",
      confirmText: "Clear",
      destructive: true
    });
    if (!ok) return;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/interactions/history`, {
        method: "DELETE",
        headers: getAuthAndViewerHeaders()
      });
      if (res.ok) {
        window.dispatchEvent(new CustomEvent("watchHistoryCleared"));
        if (refreshHistory) refreshHistory();
        showToast("Watch history cleared", "success");
      }
    } catch {
      showToast("Failed to clear watch history", "error");
    }
  };

  const [unreadMessagesCount, setUnreadMessagesCount] = useState(() =>
    typeof window !== "undefined" ? Number(window.__unreadMessagesCount || 0) : 0
  );
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(() =>
    typeof window !== "undefined" ? Number(window.__unreadNotificationsCount || 0) : 0
  );

  useEffect(() => {
    const onUnreadChanged = (e) => {
      setUnreadMessagesCount(Number(e?.detail?.unreadCount ?? window.__unreadMessagesCount ?? 0));
    };
    const onNotifChanged = (e) => {
      setUnreadNotificationsCount(Number(e?.detail?.unreadCount ?? window.__unreadNotificationsCount ?? 0));
    };
    window.addEventListener("unreadMessagesChanged", onUnreadChanged);
    window.addEventListener("notificationsUnreadChanged", onNotifChanged);
    return () => {
      window.removeEventListener("unreadMessagesChanged", onUnreadChanged);
      window.removeEventListener("notificationsUnreadChanged", onNotifChanged);
    };
  }, []);

  useEffect(() => {
    const handleVideoDeleted = (event) => {
      const deletedId = String(event.detail); 
      setDeletedVideoIds(prev => new Set(prev).add(deletedId));
      setActiveGroup(prevGroup => {
        if (!prevGroup) return null;
        return {
          ...prevGroup,
          videos: prevGroup.videos.filter(v => String(v.id) !== deletedId && String(v.message_id) !== deletedId)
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

      setCreatorPosts(prev => updateList(prev));
      setCreatorPremiumPosts(prev => updateList(prev));
      setActiveGroup(prevGroup => {
        if (!prevGroup) return null;
        return {
          ...prevGroup,
          videos: updateList(prevGroup.videos)
        };
      });
    };

    window.addEventListener("videoDeleted", handleVideoDeleted);
    window.addEventListener("videoUpdated", handleVideoUpdated);
    return () => {
      window.removeEventListener("videoDeleted", handleVideoDeleted);
      window.removeEventListener("videoUpdated", handleVideoUpdated);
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
        setDeletedVideoIds(prev => new Set([...prev, String(videoId)]));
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

  const filteredRawVideos = rawVideosToDisplay.filter(v => 
    !deletedVideoIds.has(String(v.id)) && !deletedVideoIds.has(String(v.message_id))
  );

  const videosToDisplay = useMemo(() => {
    if (activeGroup) {
      return (activeGroup.videos || []).map(v => ({
        ...v,
        is_group: false,
        group_count: 1
      }));
    }
    return filteredRawVideos;
  }, [activeGroup, filteredRawVideos]);

  useEffect(() => {
    if (!hasMore || loading || activeGroup) return;

    const rootEl = isDesktop ? scrollContainerRef.current : null;
    const observer = new IntersectionObserver(
      (entries) => {
        const target = entries[0];
        if (target.isIntersecting && !loading && !activeGroup && hasMore) {
          loadMore();
        }
      },
      { root: rootEl, rootMargin: "1400px 0px", threshold: 0 }
    );

    const el = loaderRef.current;
    if (el) observer.observe(el);
    return () => {
      if (el) observer.unobserve(el);
      observer.disconnect();
    };
  }, [loading, loadMore, activeGroup, hasMore, isDesktop]);

  const scrollToProfileTop = useCallback(() => {
    if (isDesktop && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [isDesktop]);

  // 🟢 Scroll Listener (rAF-throttled; mobile footer toggles imperatively without document layout churn)
  useEffect(() => {
    const target = isDesktop ? scrollContainerRef.current : window;
    if (!target) return;

    let rafId = 0;
    const isFooterHiddenRef = { current: false };
    const handleScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (!isActive || currentView !== "profile" || isMediaPaused || isBackgroundScrollLocked()) return;
        const currentY = isDesktop
          ? (scrollContainerRef.current?.scrollTop || 0)
          : (window.scrollY || document.documentElement.scrollTop || 0);

        if (!activeGroupRef.current) {
          scrollPositionRef.current = currentY;
          if (activeProfileTabRef.current) {
            subTabScrollRef.current[activeProfileTabRef.current] = currentY;
          }
        }

        const nextHeaderShown = currentY > 105;
        setShowScrolledHeader((prev) => (prev === nextHeaderShown ? prev : nextHeaderShown));

        const syncMobileFooter = (hide) => {
          if (isFooterHiddenRef.current !== hide) {
            isFooterHiddenRef.current = hide;
            setHideFooter(hide);
          }
        };

        if (currentY < 60) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? false : prev));
          else syncMobileFooter(false);
        } else if (currentY > lastScrollY.current + 40) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? prev : true));
          else syncMobileFooter(true);
        } else if (currentY < lastScrollY.current - 32) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? false : prev));
          else syncMobileFooter(false);
        }

        lastScrollY.current = currentY;
      });
    };

    handleScroll();
    target.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      target.removeEventListener("scroll", handleScroll);
    };
  }, [isDesktop, isActive, currentView, isMediaPaused, setHideFooter]);

  const getSavedProfileScrollY = useCallback(() => {
    if (activeGroupRef.current) return 0;
    return (activeProfileTabRef.current ? subTabScrollRef.current[activeProfileTabRef.current] : undefined) ?? scrollPositionRef.current ?? 0;
  }, []);

  useRestoreScrollAfterOverlay({
    isActive: isActive && currentView === "profile",
    isBlocked: isMediaPaused || currentView !== "profile",
    isDesktop,
    getSavedY: getSavedProfileScrollY,
    getScrollY: getProfileScrollY,
    setScrollY: setProfileScrollY
  });

  const handleOpenVideo = useCallback(async (video, e) => {
    if (e && typeof e.preventDefault === "function") {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!video) return;

    if (video.is_group && !activeGroup) {
      scrollPositionRef.current = isDesktop
        ? (scrollContainerRef.current?.scrollTop || 0)
        : (window.scrollY || document.documentElement.scrollTop || 0);

      try {
        let groupVideos =
          Array.isArray(video.group_videos) && video.group_videos.length > 1
            ? video.group_videos
            : null;
        if (!groupVideos) {
          const res = await fetch(
            `${APP_CONFIG.apiUrl}/api/group?media_group_id=${encodeURIComponent(video.media_group_id)}`,
            { headers: getAuthAndViewerHeaders() }
          );
          groupVideos = res.ok ? await res.json() : [];
        }
        
        const cleanGroupVideos = Array.isArray(groupVideos)
          ? groupVideos.map(v => ({ ...v, is_group: false, group_count: 1 }))
          : [];

        const groupData = {
          title: video.caption || "Collection",
          videos: cleanGroupVideos
        };
        setActiveGroup(groupData);
        activeGroupRef.current = groupData;

        window.history.pushState(
          { ...(window.history.state || {}), albumOpen: true },
          document.title,
          window.location.href
        );
        
        if (isDesktop && scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        } else {
          window.scrollTo(0, 0);
        }
      } catch (err) {
        showToast("🚨 Failed to load album contents.", "error");
      }
      return;
    }

    const isPremium = String(video.category || "").toLowerCase().trim() === "premium" || activeTab === "premium" || Boolean(video.is_premium);
    if (isPremium) {
      const hasAccess = isUserSubscribedToCreator(user, video);
      if (!hasAccess) {
        const creatorHandle = getVideoCreatorHandle(video);
        openPremiumUnlockModal({
          video,
          onUnlocked: (unlockedVid) => handleOpenVideo(unlockedVid, e),
          onOpenCreator: (uname, opts) => {
            window.dispatchEvent(new CustomEvent("openCreatorProfile", { 
              detail: { username: uname || creatorHandle, ...(opts || { autoSubscribe: true }) } 
            }));
          }
        });
        return;
      }
    }

    try {
      if (typeof window !== "undefined") {
        window.__activeVideoPlaylist =
          Array.isArray(video?._albumPlaylist) && video._albumPlaylist.length > 1
            ? video._albumPlaylist
            : videosToDisplay;
      }
      // Pause any existing feed videos to release HTTP range-request socket locks
      try {
        document.querySelectorAll('video').forEach(el => el.pause());
      } catch (_) {}

      if (video.video_url) {
        setActiveVideo(video);
        return;
      }

      setActiveVideo({ ...video, video_url: null }); 
      const token = localStorage.getItem("token");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${video.chat_id}&message_id=${video.message_id}`, { headers });
      if (!res.ok) throw new Error("Fetch failed");
      const data = await res.json();
      if (data.video_url) {
        setActiveVideo(prev => ({ ...prev, video_url: data.video_url }));
      }
    } catch (err) {
      console.error("Profile Video Load Error:", err);
      setActiveVideo(null);
    }
  }, [user, activeTab, setActiveVideo, activeGroup, isDesktop]); 

  useEffect(() => {
    if (activeGroup) {
      wasGroupOpenRef.current = true;
      return;
    }
    if (!wasGroupOpenRef.current) return;
    wasGroupOpenRef.current = false;
    const savedY = scrollPositionRef.current || 0;
    requestAnimationFrame(() => {
      setProfileScrollY(savedY);
    });
  }, [activeGroup, setProfileScrollY]);

  const profileTabs = useMemo(() => {
    const tabs = ["videos", "reposts"];
    if (user?.is_creator) tabs.push("premium");
    tabs.push("likes", "saved", "history");
    if (!user?.is_creator) tabs.push("subscriptions");
    return tabs;
  }, [user?.is_creator]);

  const handleProfileTabSelect = useCallback((nextTab, refreshFn = null) => {
    if (nextTab === activeTab) {
      subTabScrollRef.current[nextTab] = 0;
      scrollPositionRef.current = 0;
      setProfileScrollY(0, true);
      if (refreshFn) refreshFn();
      return;
    }
    const prevIdx = profileTabs.indexOf(activeTab);
    const nextIdx = profileTabs.indexOf(nextTab);
    if (prevIdx !== -1 && nextIdx !== -1 && nextIdx !== prevIdx) {
      setTabSlideDir(nextIdx > prevIdx ? "forward" : "backward");
    }
    const alreadyVisited = Boolean(visitedTabs[nextTab]);
    if (!alreadyVisited) {
      setVisitedTabs(prev => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
    }
    if (!isBackgroundScrollLocked()) {
      subTabScrollRef.current[activeTab] = getProfileScrollY();
    }
    const nextY = subTabScrollRef.current[nextTab] || 0;
    scrollPositionRef.current = nextY;
    activeProfileTabRef.current = nextTab;
    setActiveTab(nextTab);
    if (alreadyVisited && refreshFn) refreshFn();
    requestAnimationFrame(() => {
      setProfileScrollY(nextY);
      setTimeout(() => {
        if (Math.abs(getProfileScrollY() - nextY) > 6) setProfileScrollY(nextY);
      }, 45);
    });
  }, [activeTab, profileTabs, visitedTabs, getProfileScrollY, setProfileScrollY]);

  const activeProfileTabIndex = Math.max(0, profileTabs.indexOf(activeTab));
  const profileIndicatorRef = useRef(null);
  const profilePagerRef = useRef(null);
  const profileTabsBarRef = useRef(null);

  // 🟢 Preload immediate neighbor tabs (prev & next) on idle so side-by-side swiping shows real content immediately
  useEffect(() => {
    if (!isActive || isDesktop || currentView !== "profile" || activeGroup) return;
    const t = setTimeout(() => {
      const neighbors = [activeProfileTabIndex - 1, activeProfileTabIndex + 1]
        .map((i) => profileTabs[i])
        .filter(Boolean);
      const toMark = neighbors.filter((k) => ["likes", "saved", "reposts", "history"].includes(k) && !visitedTabs[k]);
      if (toMark.length > 0) {
        setVisitedTabs((prev) => {
          const next = { ...prev };
          toMark.forEach((k) => { next[k] = true; });
          return next;
        });
      }
      if (neighbors.includes("premium") && user?.is_creator && !hasLoadedPremiumOnce && !creatorPremiumLoading) {
        fetchCreatorPremiumPosts(1, true);
      }
    }, 320);
    return () => clearTimeout(t);
  }, [
    isActive,
    isDesktop,
    currentView,
    activeGroup,
    activeProfileTabIndex,
    profileTabs,
    visitedTabs,
    user?.is_creator,
    hasLoadedPremiumOnce,
    creatorPremiumLoading,
    fetchCreatorPremiumPosts
  ]);

  const handleProfileSwipeProgress = useCallback(({ progress, phase, targetIndex }) => {
    const ind = profileIndicatorRef.current;
    if (!ind) return;
    const curIdx = Math.max(0, profileTabs.indexOf(activeProfileTabRef.current));
    if (phase === "drag") {
      const clamped = Math.max(0, Math.min(profileTabs.length - 1, curIdx - progress));
      ind.style.transition = "none";
      ind.style.transform = `translate3d(${(clamped * 100).toFixed(2)}%, 0, 0)`;
    } else if (phase === "cancel") {
      ind.style.transition = "transform 250ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${curIdx * 100}%, 0, 0)`;
    } else if (phase === "commit") {
      const nextIdx =
        typeof targetIndex === "number"
          ? targetIndex
          : Math.max(0, Math.min(profileTabs.length - 1, curIdx + (progress < 0 ? 1 : -1)));
      ind.style.transition = "transform 265ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${nextIdx * 100}%, 0, 0)`;
    }
  }, [profileTabs]);

  const handleMobileProfileTabPress = useCallback((nextTab, refreshFn = null) => {
    const targetIdx = profileTabs.indexOf(nextTab);
    if (!isDesktop && !activeGroup && nextTab !== activeProfileTabRef.current && targetIdx !== -1 && profilePagerRef.current) {
      profilePagerRef.current.slideTo(targetIdx);
      return;
    }
    handleProfileTabSelect(nextTab, refreshFn);
  }, [isDesktop, activeGroup, profileTabs, handleProfileTabSelect]);

  useSwipeBack({
    ref: mobileProfileWrapRef,
    enabled: !isDesktop && isActive && !isAnyModalOpen && !isRootModalOpen && currentView === "profile" && Boolean(activeGroup),
    onBack: handleCloseGroup
  });

  const handleShareProfile = () => {
    const shareUrl = `${window.location.origin}/?creator=${user?.username}`;
    openShareSheet({
      url: shareUrl,
      title: `${user?.display_name || user?.username} on ${APP_CONFIG.appNamePrefix}`,
      text: `Check out @${user?.username} on ${APP_CONFIG.appNamePrefix}`,
      avatarUrl: user?.avatar_url,
      subtitle: `@${user?.username}`,
      username: user?.username
    });
  };

  const handleUpdateSuccess = (updatedUser) => {
    if (onUpdateUser) {
      onUpdateUser(updatedUser);
    }
  };

  const formatStat = (num) => {
    const n = Number(num) || 0;
    return Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
  };

  const postsCount = creatorStats.posts !== undefined ? Math.max(creatorStats.posts, creatorPosts.length) : creatorPosts.length;
  const followersCount = creatorStats.followers !== undefined ? creatorStats.followers : (user?.followers_count || 0);
  const followingCount = creatorStats.following !== undefined ? creatorStats.following : (user?.following_count !== undefined ? user.following_count : (user?.follows?.length || 0));
  const likesCount = creatorStats.likes || (liked?.length || 0);

  const renderProfileBody = () => (
    <>
      {/* 🌟 INSTAGRAM / CREATOR STYLE PROFILE HEADER */}
      <div style={{ padding: isDesktop ? "16px 20px 8px 20px" : "4px 16px 6px 16px" }}>
          
          {/* MOBILE HEADER LAYOUT */}
          {!isDesktop ? (
            <div>
              {/* Top Row: Details on left (Display Name, @username, 3-column stats); Avatar on right */}
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "14px", marginBottom: "6px" }}>
                
                {/* Display Name, @username, and 3-column stats */}
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  {/* Line 1: Display Name */}
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    <h1 style={getCreatorDisplayNameStyle(user?.username, user?.display_name || user?.username || "Member", {
                      margin: 0,
                      fontSize: "24px",
                      fontWeight: "800",
                      letterSpacing: "-0.02em",
                      color: "#f3f4f6",
                      lineHeight: "1.18"
                    })}>
                      {user?.display_name || user?.username || "Member"}
                    </h1>
                    {(user?.is_creator || user?.is_verified) && (
                      <TwitterVerifiedBadge size={16} style={{ flexShrink: 0 }} />
                    )}
                  </div>

                  {/* Line 2: Username below Display Name */}
                  <span style={{
                    fontSize: "13px",
                    color: "var(--atelier-muted, #8a877f)",
                    fontWeight: "500",
                    marginTop: "2px",
                    marginBottom: "10px"
                  }}>
                    @{user?.username || APP_CONFIG.defaultUploader}
                  </span>

                  {/* Line 3: 3-Column Stats (Stops around half upload button, does NOT go below Avatar) */}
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
                      <span style={{ fontSize: "12px", color: "var(--atelier-muted, #8a877f)", fontWeight: "500", marginTop: "2px" }}>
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
                      <span style={{ fontSize: "12px", color: "var(--atelier-muted, #8a877f)", fontWeight: "500", marginTop: "2px" }}>
                        Following
                      </span>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                      <span className="nhm-tabular" style={{ fontSize: "17px", fontWeight: "700", color: "var(--atelier-ivory, #f2efe9)", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                        {formatStat(likesCount)}
                      </span>
                      <span style={{ fontSize: "12px", color: "var(--atelier-muted, #8a877f)", fontWeight: "500", marginTop: "2px" }}>
                        Likes
                      </span>
                    </div>
                  </div>
                </div>

                {/* Avatar on Right (Bigger TikTok style) + Camera Edit Badge */}
                <div style={{ position: "relative", flexShrink: 0 }}>
                  <StoryAvatar
                    username={user?.username}
                    avatarUrl={user?.avatar_url || (user?.id ? `/avatar.jpg?user_id=${user.id}&v=2` : (user?.username ? `/avatar.jpg?username=${encodeURIComponent(user.username)}&v=2` : ""))}
                    displayName={user?.display_name || user?.username}
                    size={98}
                    borderWidth={3}
                    onClick={() => setShowEditModal(true)}
                  />
                  
                  {/* Camera / Edit shortcut badge */}
                  <button 
                    onClick={() => setShowEditModal(true)} 
                    style={mobileAvatarEditBadge}
                    title="Change Profile Photo"
                  >
                    <Camera size={16} color="#f3f4f6" strokeWidth={1.75} />
                  </button>
                </div>

              </div>

              {/* Action Buttons Row */}
              <div style={mobileActionButtonsRow}>
                <button 
                  onClick={() => setShowEditModal(true)} 
                  style={{
                    ...mobileActionButton,
                    backgroundColor: "#f3f4f6",
                    color: "#0a0b0d",
                    border: "none",
                    fontWeight: "700"
                  }}
                >
                  Edit profile
                </button>
                <button 
                  onClick={() => launchDirectPostUpload(activeTab === "premium" && user?.is_creator ? "premium" : "community")} 
                  style={{
                    ...mobileActionButton,
                    backgroundColor: "#16181e",
                    color: "#f4f4f5",
                    border: "none",
                    fontWeight: "600"
                  }}
                >
                  <Plus size={20} strokeWidth={1.85} color="#f4f4f5" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDiscoverCreators(prev => !prev)}
                  style={{
                    height: "44px",
                    width: "44px",
                    minWidth: "44px",
                    borderRadius: "9999px",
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

              {/* Bio text brought BELOW the Action Buttons */}
              {(user?.creator_bio || user?.bio || user?.is_creator) && (() => {
                const bioVal = String(user?.creator_bio || user?.bio || APP_CONFIG.profileBioSubtitle || "");
                const isLongX = bioVal.trim().length >= 125;
                return (
                  <p style={{
                    fontSize: "13.5px",
                    color: "#d1d5db",
                    lineHeight: "1.45",
                    margin: "8px 0 6px 0",
                    maxWidth: isLongX ? "100%" : "min(68%, 245px)",
                    whiteSpace: "pre-line",
                    wordBreak: "break-word"
                  }}>
                    {renderBioWithLinks(bioVal)}
                  </p>
                );
              })()}

              {/* Telegram Channel, Website Link & Location */}
              {(() => {
                const telegramChannelLink = resolveCreatorTelegramLink(user);
                if (!user?.website && !telegramChannelLink && !user?.location) return null;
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
                    {user?.website && (
                      <a 
                        href={user.website.startsWith("http") ? user.website : `https://${user.website}`} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        onClick={(e) => e.stopPropagation()}
                        style={websiteLinkStyle}
                      >
                        <Link2 size={13} color={CALM_LINK_BLUE} />
                        <span>{user.website.replace(/^https?:\/\//, "")}</span>
                      </a>
                    )}
                    {user?.location && (
                      <div style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "12.5px", color: "var(--atelier-muted, #8a877f)" }}>
                        <MapPin size={13} color="var(--atelier-muted, #8a877f)" />
                        <span>{user.location}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : (
            /* DESKTOP HEADER LAYOUT */
            <div style={{ display: "flex", gap: "40px", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "12px" }}>
              
              {/* Desktop Details (Left column) */}
              <div style={{ flex: 1, minWidth: 0 }}>
                
                {/* Line 1: Display Name */}
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                  <h1 style={getCreatorDisplayNameStyle(user?.username, user?.display_name || user?.username || "Member", {
                    fontSize: "34px",
                    fontWeight: "800",
                    letterSpacing: "-0.02em",
                    color: "#f3f4f6",
                    margin: 0,
                    lineHeight: "1.14"
                  })}>
                    {user?.display_name || user?.username || "Member"}
                  </h1>
                  {(user?.is_creator || user?.is_verified) && (
                    <TwitterVerifiedBadge size={18} style={{ flexShrink: 0 }} />
                  )}
                </div>

                {/* Line 2: Username below Display Name */}
                <span style={{
                  fontSize: "14.5px",
                  color: "var(--atelier-muted, #8a877f)",
                  fontWeight: "500",
                  display: "block",
                  marginBottom: "14px"
                }}>
                  @{user?.username || APP_CONFIG.defaultUploader}
                </span>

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
                    <span className="nhm-tabular" style={{ color: "var(--atelier-ivory, #f2efe9)", fontSize: "20px", fontWeight: "700", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                      {formatStat(followersCount)}
                    </span>
                    <span style={{ color: "var(--atelier-muted, #8a877f)", fontSize: "13px", fontWeight: "500", marginTop: "2px" }}>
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
                    <span style={{ color: "var(--atelier-muted, #8a877f)", fontSize: "13px", fontWeight: "500", marginTop: "2px" }}>
                      Following
                    </span>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                    <span className="nhm-tabular" style={{ color: "var(--atelier-ivory, #f2efe9)", fontSize: "20px", fontWeight: "700", lineHeight: "1.2", fontFamily: "var(--font-sans, 'Plus Jakarta Sans', -apple-system, sans-serif)" }}>
                      {formatStat(likesCount)}
                    </span>
                    <span style={{ color: "var(--atelier-muted, #8a877f)", fontSize: "13px", fontWeight: "500", marginTop: "2px" }}>
                      Likes
                    </span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "16px" }}>
                  <button 
                    onClick={() => setShowEditModal(true)} 
                    style={{
                      ...desktopActionButton,
                      backgroundColor: "#f3f4f6",
                      color: "#0a0b0d",
                      border: "none",
                      fontWeight: "700"
                    }}
                  >
                    Edit profile
                  </button>
                  <button 
                    onClick={() => launchDirectPostUpload(activeTab === "premium" && user?.is_creator ? "premium" : "community")} 
                    style={{
                      ...desktopActionButton,
                      backgroundColor: "#16181e",
                      color: "#f4f4f5",
                      border: "none",
                      fontWeight: "600"
                    }}
                  >
                    <Plus size={20} strokeWidth={1.85} color="#f4f4f5" />
                    <span>Upload Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDiscoverCreators(prev => !prev)}
                    style={{
                      height: "44px",
                      width: "44px",
                      minWidth: "44px",
                      borderRadius: "9999px",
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
                  <button onClick={handleOpenSettings} style={desktopIconBtnStyle} title="Settings">
                    <Settings size={21} strokeWidth={1.7} color="#d1d5db" />
                  </button>
                </div>

                {/* Bio directly BELOW Action Buttons */}
                {(user?.creator_bio || user?.bio || user?.is_creator) && (() => {
                  const bioVal = String(user?.creator_bio || user?.bio || APP_CONFIG.profileBioSubtitle || "");
                  const isLongX = bioVal.trim().length >= 125;
                  return (
                    <p style={{
                      fontSize: isLongX ? "14px" : "13.5px",
                      color: "#d1d5db",
                      lineHeight: isLongX ? "1.48" : "1.46",
                      margin: "0 0 14px 0",
                      maxWidth: isLongX ? "540px" : "220px",
                      whiteSpace: "pre-line",
                      wordBreak: "break-word"
                    }}>
                      {renderBioWithLinks(bioVal)}
                    </p>
                  );
                })()}

                {/* Links & Meta */}
                {(() => {
                  const telegramChannelLink = resolveCreatorTelegramLink(user);
                  if (!user?.website && !telegramChannelLink && !user?.location) return null;
                  return (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "center", fontSize: "13px", color: "#9ca3af" }}>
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
                      {user?.website && (
                        <a 
                          href={user.website.startsWith("http") ? user.website : `https://${user.website}`} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          onClick={(e) => e.stopPropagation()}
                          style={websiteLinkStyle}
                        >
                          <Link2 size={14} color={CALM_LINK_BLUE} />
                          <span>{user.website.replace(/^https?:\/\//, "")}</span>
                        </a>
                      )}
                      {user?.location && (
                        <span style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                          <MapPin size={14} color="#9ca3af" />
                          <span>{user.location}</span>
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Desktop Avatar (Right column 150px, Story ring if active) */}
              <div style={{ flexShrink: 0, position: "relative" }}>
                <StoryAvatar
                  username={user?.username}
                  avatarUrl={user?.avatar_url || (user?.id ? `/avatar.jpg?user_id=${user.id}&v=2` : (user?.username ? `/avatar.jpg?username=${encodeURIComponent(user.username)}&v=2` : ""))}
                  displayName={user?.display_name || user?.username}
                  size={150}
                  borderWidth={4}
                  onClick={() => setShowEditModal(true)}
                />
                <button 
                  onClick={() => setShowEditModal(true)} 
                  style={desktopAvatarEditBadge}
                  title="Change Profile Photo"
                >
                  <Camera size={15} color="#f3f4f6" strokeWidth={1.7} />
                </button>
              </div>

            </div>
          )}

        </div>

        {/* 🌟 DISCOVER CREATORS (ALWAYS PRELOADED, INSTANT DISPLAY TOGGLE) */}
        <div style={{ 
          width: "100%", 
          maxWidth: isDesktop ? "935px" : "100%",
          margin: isDesktop ? "0 auto 4px auto" : "0 0 2px 0",
          boxSizing: "border-box",
          display: showDiscoverCreators ? "block" : "none"
        }}>
          <DiscoverCreatorsSection 
            user={user}
            excludeUsername={user?.username}
            onCreatorClick={(uname) => {
              if (onCreatorClick) {
                onCreatorClick(uname);
              } else {
                window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
              }
            }}
            onSeeAll={handleOpenDiscover}
            title="Discover Creators"
            style={{
              margin: 0,
              background: "transparent",
              borderTop: "none",
              borderBottom: "none",
              padding: isDesktop ? "8px 0" : "4px 10px"
            }}
          />
        </div>

        {/* 🌟 INSTAGRAM STORY HIGHLIGHTS TRAY */}
        <div data-swipe-tabs-ignore="true">
        <StoryHighlightsTray
          highlights={highlights}
          creator={user}
          isOwner={true}
          canCreateHighlights={Boolean(user?.role === "admin" || user?.is_managed || user?.is_creator || user?.role === "creator")}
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
            padding: isDesktop ? "0 0 8px 0" : "2px 12px 4px 12px"
          }}
        />
        </div>

        {/* 🌟 INSTAGRAM PROFILE TABS NAVIGATION */}
        <div
          ref={profileTabsBarRef}
          style={{ 
          ...tabsContainerStyle, 
          justifyContent: "space-around",
          gap: "0",
          borderTop: "none",
          borderBottom: "1px solid var(--atelier-hairline, rgba(255, 255, 255, 0.068))",
          top: isDesktop ? "53px" : "48px"
        }}>
          <TabButton 
            isDesktop={isDesktop} 
            active={activeTab === "videos"} 
            onClick={() => handleMobileProfileTabPress("videos")} 
            icon={<Grid3X3 size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
            label="POSTS" 
          />
          <TabButton 
            isDesktop={isDesktop} 
            active={activeTab === "reposts"} 
            onClick={() => handleMobileProfileTabPress("reposts", refreshReposts)} 
            icon={<Repeat2 size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
            label="REPOSTS" 
          />
          {user?.is_creator && (
            <TabButton 
              isDesktop={isDesktop} 
              active={activeTab === "premium"} 
              onClick={() => handleMobileProfileTabPress("premium")} 
              icon={<Lock size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
              label="VIP EXCLUSIVE" 
            />
          )}
          <TabButton 
            isDesktop={isDesktop} 
            active={activeTab === "likes"} 
            onClick={() => handleMobileProfileTabPress("likes")} 
            icon={<Heart size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
            label="LIKED" 
          />
          <TabButton 
            isDesktop={isDesktop} 
            active={activeTab === "saved"} 
            onClick={() => handleMobileProfileTabPress("saved")} 
            icon={<Bookmark size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
            label="SAVED" 
          />
          <TabButton 
            isDesktop={isDesktop} 
            active={activeTab === "history"} 
            onClick={() => handleMobileProfileTabPress("history", refreshHistory)} 
            icon={<Clock size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
            label="HISTORY" 
          />
          {!user?.is_creator && (
            <TabButton 
              isDesktop={isDesktop} 
              active={activeTab === "subscriptions"} 
              onClick={() => handleMobileProfileTabPress("subscriptions")} 
              icon={<Sparkles size={isDesktop ? 22 : 25} strokeWidth={1.75} />} 
              label="VIP PASSES" 
            />
          )}
          <div
            ref={profileIndicatorRef}
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              width: `${100 / Math.max(1, profileTabs.length)}%`,
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none",
              transform: `translate3d(${activeProfileTabIndex * 100}%, 0, 0)`,
              transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
              willChange: "transform"
            }}
          >
            <div style={{ width: isDesktop ? "44px" : "34px", height: "2px", borderRadius: "2px 2px 0 0", backgroundColor: "rgba(244, 244, 245, 0.88)" }} />
          </div>
        </div>

        {/* 🌟 VIDEO FEED GRID / SUBSCRIPTIONS */}
        {(() => {
          const getProfilePaneData = (tabKey) => {
            let list = [];
            let isTabLoading = false;
            let tabHasMore = false;
            if (tabKey === "videos" || tabKey === "reels") {
              list = creatorPosts || [];
              isTabLoading = creatorPostsLoading;
              tabHasMore = hasMoreCreatorPosts;
            } else if (tabKey === "premium" && user?.is_creator) {
              list = creatorPremiumPosts || [];
              isTabLoading = creatorPremiumLoading;
              tabHasMore = hasMoreCreatorPremiumPosts;
            } else if (tabKey === "likes") {
              list = liked || [];
              isTabLoading = likedLoading;
              tabHasMore = hasMoreLiked;
            } else if (tabKey === "saved") {
              list = saved || [];
              isTabLoading = savedLoading;
              tabHasMore = hasMoreSaved;
            } else if (tabKey === "reposts") {
              list = reposted || [];
              isTabLoading = repostsLoading;
              tabHasMore = hasMoreReposts;
            } else if (tabKey === "history") {
              list = history || [];
              isTabLoading = historyLoading;
              tabHasMore = hasMoreHistory;
            }
            const clean = list.filter(
              (v) => !deletedVideoIds.has(String(v.id)) && !deletedVideoIds.has(String(v.message_id))
            );
            return { clean, isTabLoading, tabHasMore };
          };

          const renderProfileTabPane = (tabKey, { isAdjacent = false } = {}) => {
            const panePaused = Boolean(isMediaPaused || isAdjacent);
            const { clean: paneFiltered, isTabLoading: paneLoading, tabHasMore: paneHasMore } = getProfilePaneData(tabKey);
            const paneVideos = !isAdjacent && activeGroup
              ? videosToDisplay
              : (isAdjacent ? paneFiltered.slice(0, tabKey === "videos" ? 5 : 12) : paneFiltered);

            return (
              <div
                style={{
                  paddingTop: tabKey === "videos" ? "0" : (isDesktop ? "20px" : "14px"),
                  paddingBottom: "30px",
                  width: "100%",
                  boxSizing: "border-box"
                }}
              >
                {!isAdjacent && activeGroup && (
                  <div key={`pgrp-hd-${activeGroup.id || activeGroup.title || "g"}`} className="nhm-sub-forward-in" style={groupHeaderStyle}>
                    <button onClick={handleCloseGroup} style={backButtonStyle}>
                      <ArrowLeft size={24} strokeWidth={2.6} color="#f4f4f5" />
                      <span>Back to profile</span>
                    </button>
                    <span style={groupTitleStyle} title={activeGroup.title || "Collection"}>
                      {(activeGroup.title || "Collection").slice(0, 32)} ({activeGroup.videos.length} clips)
                    </span>
                  </div>
                )}

                {tabKey === "subscriptions" ? (
                  <div style={{ maxWidth: "600px", margin: "0 auto", padding: "10px 0" }}>
                    {(!user?.subscriptions || user.subscriptions.length === 0) ? (
                      <div style={{ padding: "64px 20px", textAlign: "center", color: "var(--atelier-muted, #8a877f)" }}>
                        <div style={{
                          width: "56px",
                          height: "56px",
                          borderRadius: "50%",
                          border: "1px solid rgba(230, 213, 184, 0.28)",
                          background: "rgba(230, 213, 184, 0.04)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          margin: "0 auto 16px auto"
                        }}>
                          <Sparkles size={24} strokeWidth={1.6} color="#d1d5db" />
                        </div>
                        <h3 style={{
                          fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
                          fontSize: "19px",
                          fontWeight: "700",
                          letterSpacing: "-0.015em",
                          color: "#f3f4f6",
                          margin: "0 0 8px 0"
                        }}>
                          No Active VIP Passes
                        </h3>
                        <p style={{ fontSize: "13px", color: "var(--atelier-muted, #8a877f)", maxWidth: "320px", margin: "0 auto 20px auto", lineHeight: "1.5" }}>
                          Subscribe to your favorite creators to unlock their private releases and VIP exclusive content.
                        </p>
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                        {user.subscriptions.map((sub, idx) => (
                          <div key={idx} style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            background: "#111215",
                            border: "none",
                            borderRadius: "18px",
                            padding: "14px 16px"
                          }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                              <div style={{
                                width: "44px",
                                height: "44px",
                                borderRadius: "50%",
                                background: "conic-gradient(from 140deg, #2e323b, #4b5563 45%, #17191d 75%, #2e323b)",
                                padding: "2px",
                                flexShrink: 0
                              }}>
                                <img 
                                  src={`/avatar.jpg?user_id=${sub.creator_id}`}
                                  onError={(e) => handleAvatarError(e, sub.creator_name || sub.creator_username, sub.creator_id)}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover", border: "1.5px solid #0a0b0d" }}
                                />
                              </div>
                              <div>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                  <span style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5" }}>
                                    {sub.creator_display_name || sub.creator_username || "Creator"}
                                  </span>
                                  <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />
                                </div>
                                <div style={{ fontSize: "12px", color: "var(--atelier-muted, #8a877f)", marginTop: "2px" }}>
                                  @{sub.creator_username || "creator"} · <span style={{ color: "#d1d5db", fontWeight: "600" }}>Active VIP Pass</span>
                                </div>
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                window.dispatchEvent(new CustomEvent("openCreatorProfile", {
                                  detail: { username: sub.creator_username }
                                }));
                              }}
                              style={{
                                padding: "8px 14px",
                                borderRadius: "9999px",
                                background: "#16181e",
                                border: "none",
                                color: "#e5e7eb",
                                fontSize: "12px",
                                fontWeight: "600",
                                cursor: "pointer",
                                display: "flex",
                                alignItems: "center",
                                gap: "4px"
                              }}
                            >
                              <span>View Channel</span>
                              <ChevronRight size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {tabKey === "videos" && (!activeGroup || isAdjacent) ? (
                      <div style={{ width: "100%" }}>
                        {paneVideos.map((v, idx) => (
                          <FeedPost 
                            key={`${tabKey}-${v.reposted_by?.id ? `rp-${v.reposted_by.id}-` : ""}${v.chat_id || ''}:${v.message_id || v.id || idx}`} 
                            video={v} 
                            priority={!isAdjacent && idx < 2}
                            isLast={!isAdjacent && idx === paneVideos.length - 1} 
                            onVideoClick={(vData) => handleOpenVideo(vData)} 
                            onCommentClick={(vData) => {
                              if (onCommentClick) {
                                onCommentClick(vData);
                              } else {
                                window.dispatchEvent(new CustomEvent("openCommentModal", { detail: { video: vData } }));
                              }
                            }} 
                            isAnyModalOpen={panePaused} 
                            onCreatorClick={onCreatorClick} 
                            onReportClick={(vData) => {
                              if (!localStorage.getItem("token")) return promptLogin("report");
                              setReportedVideo(vData);
                            }} 
                            onOptionsClick={(vData) => setOptionsVideo(vData)} 
                            user={user} 
                          />
                        ))}
                      </div>
                    ) : (
                      <>
                        {tabKey === "history" && paneVideos.length > 0 && (
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 4px 12px 4px" }}>
                            <span style={{ fontSize: "12.5px", color: "var(--atelier-muted, #8a877f)", fontWeight: "600" }}>
                              Recently Watched ({paneFiltered.length})
                            </span>
                            <button
                              type="button"
                              onClick={handleClearWatchHistory}
                              style={{
                                background: "#181a20",
                                color: "var(--atelier-ivory, #f2efe9)",
                                border: "none",
                                borderRadius: "9999px",
                                padding: "6px 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "5px",
                                cursor: "pointer"
                              }}
                            >
                              <Trash2 size={13} strokeWidth={1.65} />
                              <span>Clear history</span>
                            </button>
                          </div>
                        )}
                        <div style={{ 
                          display: "grid", 
                          gridTemplateColumns: isDesktop ? "repeat(4, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))", 
                          gap: isDesktop ? "3px" : "2px",
                          background: "#121318",
                          borderRadius: "4px",
                          alignItems: "start",
                          width: "100%"
                        }}>
                          {paneVideos.map((v, idx) => (
                            <VideoCard 
                              key={`${tabKey}-${v.is_repost_entry || tabKey === "reposts" ? "rp-" : ""}${v.chat_id || ""}:${v.message_id || v.id || idx}`} 
                              video={v} 
                              priority={!isAdjacent && idx < (isDesktop ? 8 : 6)}
                              isAnyModalOpen={panePaused}
                              onOpen={(vData, e) => handleOpenVideo(vData, e)} 
                              showDetails={false}
                            />
                          ))}
                        </div>
                      </>
                    )}
                    
                    {paneLoading && (!activeGroup || isAdjacent) && paneFiltered.length === 0 && (
                      <div style={loaderStyle}>Loading posts...</div>
                    )}
                    
                    {!paneLoading && (!activeGroup || isAdjacent) && paneFiltered.length === 0 && (
                      <div style={{ padding: "80px 20px", textAlign: "center", color: "var(--atelier-muted, #8a877f)" }}>
                        <div style={{
                          width: "56px",
                          height: "56px",
                          borderRadius: "50%",
                          background: "#16181e",
                          border: "none",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          margin: "0 auto 16px auto"
                        }}>
                          {tabKey === "likes" ? (
                            <Heart size={24} strokeWidth={1.5} color="#8a877f" />
                          ) : tabKey === "reposts" ? (
                            <Repeat2 size={24} strokeWidth={1.5} color="#8a877f" />
                          ) : tabKey === "saved" ? (
                            <Bookmark size={24} strokeWidth={1.5} color="#8a877f" />
                          ) : tabKey === "history" ? (
                            <Clock size={24} strokeWidth={1.5} color="#8a877f" />
                          ) : tabKey === "premium" ? (
                            <Lock size={24} strokeWidth={1.6} color="#d1d5db" />
                          ) : (
                            <Grid3X3 size={24} strokeWidth={1.5} color="#6b7280" />
                          )}
                        </div>
                        <h3 style={{
                          fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
                          fontSize: "19px",
                          fontWeight: "700",
                          letterSpacing: "-0.015em",
                          color: "#f3f4f6",
                          margin: "0 0 8px 0"
                        }}>
                          {tabKey === "likes" 
                            ? "No Liked Videos Yet" 
                            : tabKey === "reposts"
                            ? "No Reposts Yet"
                            : tabKey === "saved"
                            ? "No Saved Videos Yet"
                            : tabKey === "history"
                            ? "No Watch History Yet"
                            : tabKey === "premium"
                            ? "No VIP Exclusive Posts"
                            : "Share Your First Video"}
                        </h3>
                        <p style={{ fontSize: "13px", color: "var(--atelier-muted, #8a877f)", maxWidth: "300px", margin: "0 auto", lineHeight: "1.5" }}>
                          {tabKey === "likes" 
                            ? "Videos you like will appear here." 
                            : tabKey === "reposts"
                            ? "Videos you repost will appear here and in your followers' feeds."
                            : tabKey === "saved"
                            ? "Videos you bookmark will appear here for easy access."
                            : tabKey === "history"
                            ? "Videos you watch will appear here so you can easily resume or rewatch them."
                            : tabKey === "premium"
                            ? "Exclusive paywalled content for your subscribers will be displayed here."
                            : "Upload videos and reels to your profile. Want to set a subscription price and monetize? Complete Email & Identity KYC."}
                        </p>
                        {(tabKey === "videos" || tabKey === "premium") && (
                          <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap", marginTop: "18px" }}>
                            <button
                              onClick={() => launchDirectPostUpload(tabKey === "premium" && user?.is_creator ? "premium" : "community")}
                              style={{
                                padding: "11px 22px",
                                borderRadius: "9999px",
                                background: "#f3f4f6",
                                color: "#0a0b0d",
                                border: "none",
                                fontSize: "13.5px",
                                fontWeight: "700",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "7px"
                              }}
                            >
                              <Plus size={16} strokeWidth={1.8} />
                              <span>Upload {tabKey === "premium" ? "VIP Exclusive Post" : "First Video"}</span>
                            </button>
                            {!user?.is_creator && (
                              <button
                                onClick={() => setShowSetupModal(true)}
                                style={{
                                  padding: "10px 18px",
                                  borderRadius: "999px",
                                  background: "#16181e",
                                  color: "#e5e7eb",
                                  border: "none",
                                  fontSize: "13.5px",
                                  fontWeight: "600",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px"
                                }}
                              >
                                <ShieldCheck size={16} strokeWidth={1.65} />
                                <span>Verify & Monetize</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {!isAdjacent && !activeGroup && paneHasMore && paneFiltered.length > 0 && (
                      <div ref={loaderRef} style={{ height: "1px", width: "100%", pointerEvents: "none" }} aria-hidden="true" />
                    )}
                    {!isAdjacent && !activeGroup && paneLoading && paneFiltered.length > 0 && (
                      <div style={{
                        display: "grid",
                        gridTemplateColumns: isDesktop ? "repeat(4, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
                        gap: isDesktop ? "12px" : "2px",
                        width: "100%",
                        marginTop: isDesktop ? "12px" : "2px"
                      }}>
                        {[...Array(isDesktop ? 4 : 3)].map((_, i) => (
                          <div
                            key={`profile-more-skel-${i}`}
                            style={{
                              width: "100%",
                              aspectRatio: "9 / 16",
                              borderRadius: isDesktop ? "12px" : "4px",
                              background: "#18181b",
                              animation: "pulse 1.5s ease-in-out infinite"
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          };

          if (isDesktop || activeGroup) {
            return (
              <div style={{ width: "100%", overflowX: "clip" }}>
                <div
                  key={activeGroup ? "profile-group" : `profile-tab-${activeTab}`}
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
                  {renderProfileTabPane(activeTab, { isAdjacent: false })}
                </div>
              </div>
            );
          }

          return (
            <SwipeTabPager
              ref={profilePagerRef}
              gestureTargetRef={mobileProfileWrapRef}
              stickyAnchorRef={profileTabsBarRef}
              stickyTopOffset={94}
              activeIndex={activeProfileTabIndex}
              count={profileTabs.length}
              enabled={!isDesktop && isActive && !isAnyModalOpen && !isRootModalOpen && currentView === "profile" && !activeGroup}
              getPaneScrollY={(idx) => {
                const saved = subTabScrollRef.current[profileTabs[idx]] || 0;
                const tabsOffset = profileTabsBarRef.current ? profileTabsBarRef.current.offsetTop : 0;
                return Math.max(0, saved - tabsOffset);
              }}
              onDragProgress={handleProfileSwipeProgress}
              onChange={(nextIndex, dir) => {
                const nextTab = profileTabs[nextIndex];
                if (!nextTab) return;
                setTabSlideDir(dir);
                const refreshFn = nextTab === "reposts" ? refreshReposts : nextTab === "history" ? refreshHistory : null;
                handleProfileTabSelect(nextTab, refreshFn);
              }}
              renderPane={(paneIdx, { isAdjacent }) => {
                const paneTab = profileTabs[paneIdx];
                if (!paneTab) return null;
                return renderProfileTabPane(paneTab, { isAdjacent });
              }}
            />
          );
        })()}
    </>
  );

  const renderTopBarUnreadBadge = (count) => {
    if (!count || count <= 0) return null;
    return (
      <span
        style={{
          position: "absolute",
          top: "-5px",
          right: "-6px",
          minWidth: "16px",
          height: "16px",
          padding: "0 4px",
          borderRadius: "999px",
          backgroundColor: "#e11d48",
          color: "#ffffff",
          fontSize: "10px",
          fontWeight: "800",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: "1.5px solid #09090b",
          lineHeight: 1,
          pointerEvents: "none"
        }}
      >
        {count > 99 ? "99+" : count}
      </span>
    );
  };

  const renderScrolledHeaderIdentity = (compact = false) => {
    const displayName = user?.display_name || user?.username || "Profile";
    const handle = String(user?.username || "").replace(/^@/, "").trim();
    const avatarSrc = resolveAvatar(user?.avatar_url, displayName, user?.id || user?.username);
    const avatarDim = compact ? 28 : 30;
    const isVerified = Boolean(user?.is_creator || user?.is_verified);

    return (
      <div
        onClick={scrollToProfileTop}
        style={{
          display: "flex",
          alignItems: "center",
          gap: compact ? "8px" : "9px",
          minWidth: 0,
          cursor: "pointer",
          opacity: showScrolledHeader ? 1 : 0,
          transform: showScrolledHeader ? "translate3d(0, 0, 0)" : "translate3d(0, 6px, 0)",
          pointerEvents: showScrolledHeader ? "auto" : "none",
          transition: "opacity 0.18s ease, transform 0.18s ease"
        }}
      >
        <img
          src={avatarSrc}
          onError={(e) => handleAvatarError(e, displayName, user?.id || user?.username)}
          alt={displayName}
          referrerPolicy="no-referrer-when-downgrade"
          style={{
            width: `${avatarDim}px`,
            height: `${avatarDim}px`,
            borderRadius: "50%",
            objectFit: "cover",
            backgroundColor: "#16161a",
            border: "1px solid rgba(230, 213, 184, 0.2)",
            flexShrink: 0
          }}
        />
        <span
          style={getCreatorDisplayNameStyle(handle, displayName, {
            fontSize: compact ? "15px" : "16px",
            fontWeight: "700",
            color: "var(--atelier-ivory, #f2efe9)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          })}
        >
          {displayName}
        </span>
        {isVerified && (
          <TwitterVerifiedBadge size={compact ? 14 : 15} style={{ flexShrink: 0 }} />
        )}
      </div>
    );
  };

  const renderHeaderActionButtons = (desktopVariant = false) => {
    const btnStyle = desktopVariant ? desktopHeaderIconBtnStyle : headerIconButton;
    const iconSize = desktopVariant ? 21 : 25;
    const iconBoxDim = desktopVariant ? 24 : 28;
    const iconWrapStyle = {
      position: "relative",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: `${iconBoxDim}px`,
      height: `${iconBoxDim}px`
    };

    return (
      <div style={{ display: "flex", alignItems: "center", gap: desktopVariant ? "8px" : "4px", flexShrink: 0 }}>
        {user?.id && (
          <button
            type="button"
            onClick={() => openStarStoreModal()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: desktopVariant ? "6px 11px" : "5px 10px",
              borderRadius: "999px",
              backgroundColor: "#16181e",
              border: "none",
              color: "var(--atelier-ivory, #f2efe9)",
              fontSize: desktopVariant ? "12.5px" : "12px",
              fontWeight: "600",
              fontVariantNumeric: "tabular-nums",
              cursor: "pointer",
              marginRight: "2px",
              whiteSpace: "nowrap"
            }}
            title="Stars Balance"
            aria-label="Open Stars Balance"
          >
            <StarMark size={13} />
            <span>{formatStars(user?.stars_balance || 0)}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("openNotifications"))}
          style={btnStyle}
          title="Notifications"
          aria-label="Notifications"
        >
          <span style={iconWrapStyle}>
            <AtelierBellGlyph size={iconSize} color="var(--atelier-ivory, #f2efe9)" />
            {renderTopBarUnreadBadge(unreadNotificationsCount)}
          </span>
        </button>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("openMessages", { detail: null }))}
          style={btnStyle}
          title="Messages"
          aria-label="Messages"
        >
          <span style={iconWrapStyle}>
            <DirectMessageIcon size={iconSize} color="var(--atelier-ivory, #f2efe9)" strokeWidth={2.25} />
            {renderTopBarUnreadBadge(unreadMessagesCount)}
          </span>
        </button>
        <button
          type="button"
          onClick={handleOpenSettings}
          style={btnStyle}
          title="Settings"
          aria-label="Settings"
        >
          <span style={iconWrapStyle}>
            <Settings size={iconSize} color="var(--atelier-ivory, #f2efe9)" strokeWidth={1.5} />
          </span>
        </button>
      </div>
    );
  };

  return (
    <>
      {isDesktop ? (
        <div style={desktopContainerStyle}>
          <div style={desktopInnerWrapperStyle}>
            {/* 1. LEFT SIDEBAR: Navigation Rail */}
            <DesktopLeftSidebar
              user={user}
              activeNav="profile"
              onNavigateHome={() => onNavigateTab ? onNavigateTab("home") : navigateSpa("home", "/?tab=home")}
              onProfileClick={() => {}}
              onOpenDiscover={handleOpenDiscover}
              onPostClick={() => launchDirectPostUpload(activeTab === "premium" && user?.is_creator ? "premium" : "community")}
              onSelectCategory={(catId) => {
                navigateSpa(
                  { tab: "explore", exploreTab: "for_you", category: catId },
                  `/?tab=explore&category=${catId}`
                );
              }}
              onTabSwitch={(tab) => {
                if (tab === "community") {
                  navigateSpa({ tab: "explore", exploreTab: "community" }, "/?tab=explore&sub=community");
                } else {
                  navigateSpa({ tab: "explore", exploreTab: tab || "for_you" }, "/?tab=explore");
                }
              }}
            />

            {/* 2. MIDDLE COLUMN: Profile View */}
            <div
              ref={scrollContainerRef}
              data-desktop-middle-pane="true"
              className="custom-scrollbar"
              style={desktopCenterProfileRailStyle}
            >
              {/* Desktop Sticky Header */}
              <div style={desktopProfileStickyHeaderStyle}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                  {renderScrolledHeaderIdentity(false)}
                </div>
                {renderHeaderActionButtons(true)}
              </div>

              {/* Profile Body with Pull to Refresh */}
              <PullToRefresh scrollRef={scrollContainerRef} onRefresh={handleRefresh}>
                {renderProfileBody()}
              </PullToRefresh>
            </div>

            {/* 3. RIGHT SIDEBAR: Highlights & Trends */}
            <DesktopRightSidebar
              user={user}
              onCreatorClick={onCreatorClick}
              onVideoClick={handleOpenVideo}
              onOpenDiscover={handleOpenDiscover}
              onSelectTopic={(catId) => {
                navigateSpa(
                  { tab: "explore", exploreTab: "for_you", category: catId },
                  `/?tab=explore&category=${catId}`
                );
              }}
              onSearchSubmit={(q) => {
                navigateSpa(
                  { tab: "explore", searchQuery: q },
                  `/?tab=explore&q=${encodeURIComponent(q)}`
                );
              }}
            />
          </div>
        </div>
      ) : (
        <div
          ref={mobileProfileWrapRef} 
          style={{ 
            ...containerStyle, 
            paddingTop: "0", 
            paddingLeft: "0",
            paddingRight: "0",
            paddingBottom: "80px",
            minHeight: "100svh",
            overflowX: "clip"
          }}
        >
          {/* TOP NAV BAR (Mobile) */}
          <div style={navGridStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
              {activeGroup && (
                <button
                  type="button"
                  onClick={handleCloseGroup}
                  style={{
                    ...headerIconButton,
                    minWidth: "40px",
                    width: "40px",
                    height: "40px",
                    marginLeft: "-8px"
                  }}
                  aria-label="Back"
                >
                  <ArrowLeft size={26} strokeWidth={2.5} color="#f4f4f5" />
                </button>
              )}
              {renderScrolledHeaderIdentity(true)}
            </div>
            {renderHeaderActionButtons(false)}
          </div>

          {/* Profile Body with Pull to Refresh */}
          <PullToRefresh scrollRef={null} useWindowScroll={true} onRefresh={handleRefresh}>
            {renderProfileBody()}
          </PullToRefresh>
        </div>
      )}

      {/* 🌟 SETTINGS OVERLAY (Preserves Profile underneath for smooth forward/back motion) */}
      {settingsPresence.mounted && (
        <SettingsView
          user={user}
          creatorStats={creatorStats}
          isActive={!settingsPresence.isExiting}
          isExiting={settingsPresence.isExiting}
          onBack={handleCloseSettings}
          onLogout={onLogout}
          onOpenEditProfile={() => setShowEditModal(true)}
          onOpenCreatorStudio={() => setShowStudioModal(true)}
          onOpenFanView={() => {
            if (user?.username) {
              window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: user.username }));
            }
          }}
          onOpenBecomeCreator={() => setShowSetupModal(true)}
          onOpenUpload={() => launchDirectPostUpload(activeTab === "premium" ? "premium" : "community")}
          onShareProfile={handleShareProfile}
          onUpdateUser={handleUpdateSuccess}
        />
      )}

      {/* 🌟 FOLLOWERS / FOLLOWING LIST MODAL */}
      {followListPresence.mounted && followListPresence.value && user?.username && (
        <FollowListModal
          username={user.username}
          displayName={user.display_name || user.username}
          initialTab={followListPresence.value}
          followersCount={followersCount}
          followingCount={followingCount}
          isOwner={true}
          currentUser={user}
          isActive={!followListPresence.isExiting}
          isExiting={followListPresence.isExiting}
          zIndex={followListZIndex}
          onClose={handleCloseFollowList}
          onTabChange={handleFollowListTabChange}
          onSelectUser={(uname) => {
            const cleanTarget = String(uname || "").replace(/^@/, "").trim();
            if (!cleanTarget) return;
            if (user?.username && cleanTarget.toLowerCase() === user.username.toLowerCase()) {
              handleCloseFollowList();
              return;
            }
            followListTabRef.current = null;
            setFollowListTab(null);
            if (onCreatorClick) {
              onCreatorClick(cleanTarget);
            } else {
              window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: cleanTarget }));
            }
          }}
          onCountsChange={({ followersDelta = 0, followingDelta = 0 }) => {
            setCreatorStats(prev => ({
              ...prev,
              followers: Math.max(0, (prev.followers || 0) + followersDelta),
              following: Math.max(0, (prev.following || 0) + followingDelta)
            }));
          }}
        />
      )}

      {/* 🌟 PROFILE EDIT MODAL */}
      {showEditModal && (
        <EditProfileModal 
          user={user}
          onClose={() => setShowEditModal(false)}
          onOpenCreatorSetup={() => setShowSetupModal(true)}
          onUpdateSuccess={(updatedUser, shouldClose = true) => {
            handleUpdateSuccess(updatedUser);
            if (shouldClose) setShowEditModal(false);
          }}
        />
      )}

      {/* 🌟 CREATOR ONBOARDING MODAL */}
      {showSetupModal && (
        <CreatorSetupModal 
          user={user}
          onClose={() => setShowSetupModal(false)}
          onSetupSuccess={(updatedUser, meta) => {
            handleUpdateSuccess(updatedUser);
            if (meta?.completed) {
              setShowSetupModal(false);
              if (meta?.action === "upload") {
                setUploadDefaultCategory(Number(updatedUser?.subscription_price || 0) > 0 ? "premium" : "community");
                setShowUploadModal(true);
              } else if (meta?.action === "studio") {
                setShowStudioModal(true);
              }
            }
          }}
        />
      )}

      {/* 🌟 CREATOR FAN PREVIEW MODAL */}
      {previewCreatorPresence.mounted && previewCreatorPresence.value && (
        <CreatorProfileModal 
          creatorUsername={previewCreatorPresence.value}
          currentUser={user}
          isActive={!previewCreatorPresence.isExiting}
          isExiting={previewCreatorPresence.isExiting}
          onClose={() => setShowPreviewModal(false)}
          onVideoClick={handleOpenVideo}
          setShowPaywall={setShowPaywall}
        />
      )}

      {/* 🌟 CREATOR STUDIO MODAL */}
      {showStudioModal && (
        <CreatorStudioModal 
          isOpen={showStudioModal}
          onClose={() => setShowStudioModal(false)}
          user={user}
          onUpdateUser={(updated) => {
            handleUpdateSuccess(updated);
          }}
        />
      )}

      {/* 🌟 CREATOR CONTENT UPLOAD MODAL */}
      {showUploadModal && (
        <CreatorUploadModal 
          isOpen={showUploadModal}
          onClose={() => {
            setShowUploadModal(false);
            setPendingUploadFile(null);
          }}
          onSuccess={handleUploadSuccess}
          defaultCategory={uploadDefaultCategory}
          user={user}
          initialFile={pendingUploadFile}
        />
      )}

      {/* 🌟 CREATOR STORY COMPOSER MODAL */}
      {showStoryComposer && (
        <StoryComposerModal
          isOpen={showStoryComposer}
          onClose={() => {
            setShowStoryComposer(false);
            setPendingStoryFile(null);
          }}
          user={user}
          initialFile={pendingStoryFile}
        />
      )}

      {/* 🌟 DISCOVER CREATORS MODAL */}
      {discoverPresence.mounted && (
        <DiscoverCreatorsModal 
          isOpen={!discoverPresence.isExiting}
          isExiting={discoverPresence.isExiting}
          currentUser={user}
          onClose={() => setShowDiscoverModal(false)}
          onCreatorClick={(uname) => {
            setShowDiscoverModal(false);
            if (onCreatorClick) {
              onCreatorClick(uname);
            } else {
              window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
            }
          }}
        />
      )}

      {/* 🌟 POST OPTIONS MODAL (X-Style Bottom Sheet) */}
      {optionsVideo && (
        <PostOptionsModal
          isOpen={Boolean(optionsVideo)}
          video={optionsVideo}
          currentUser={user}
          isFollowing={false}
          onClose={() => setOptionsVideo(null)}
          onReport={(v) => {
            setOptionsVideo(null);
            if (!localStorage.getItem("token")) return promptLogin("report");
            setReportedVideo(v || optionsVideo);
          }}
          onNotInterested={() => setOptionsVideo(null)}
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
    </>
  );
}

// 🎨 COMPONENT UI PIECES
const TabButton = ({ active, onClick, icon, label, isDesktop }) => (
  <button
    onClick={onClick}
    title={label}
    aria-label={label}
    style={{ 
      display: "flex", 
      alignItems: "center", 
      justifyContent: "center",
      background: "none", 
      border: "none", 
      padding: isDesktop ? "12px 0" : "10px 0",
      minHeight: "46px",
      minWidth: 0,
      borderTop: "none",
      borderBottom: "2px solid transparent",
      opacity: active ? 1 : 0.65, 
      color: active ? "#f3f4f6" : "#9ca3af", 
      cursor: "pointer",
      flex: 1,
      transition: "color 0.2s ease, opacity 0.2s ease"
    }}
  >
    {icon}
  </button>
);

// 🖌 STYLES (Dark Gallery & Cinema Atelier)
const containerStyle = { 
  minHeight: "100%", 
  background: "var(--bg-color, #09090b)", 
  color: "var(--atelier-ivory, #f2efe9)", 
  position: "relative", 
  overflowX: "clip" 
};

// 🌟 DESKTOP 3-COLUMN LAYOUT STYLES
const desktopContainerStyle = {
  display: "flex",
  justifyContent: "center",
  width: "100%",
  height: "100vh",
  overflow: "hidden",
  background: "var(--bg-color, #09090b)"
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
  background: "var(--bg-color, #0a0b0d)"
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
  backdropFilter: "blur(18px)",
  WebkitBackdropFilter: "blur(18px)",
  borderBottom: "none",
  minHeight: "53px",
  boxSizing: "border-box"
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

const desktopInnerWrapper = { maxWidth: "935px", margin: "0 auto", width: "100%" };
const navGridStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  height: "48px",
  padding: "0 10px 0 16px",
  borderBottom: "none",
  position: "sticky",
  top: 0,
  backgroundColor: "rgba(10, 11, 13, 0.98)",
  zIndex: 100,
  boxSizing: "border-box"
};
const centerTitleContainer = { display: "flex", alignItems: "center", cursor: "pointer" };
const usernameStyle = { fontSize: "16px", fontWeight: "700", margin: 0, color: "#f4f4f5" };
const tabsContainerStyle = { display: "flex", position: "sticky", background: "var(--bg-color, #0a0b0d)", zIndex: 90 };
const loaderStyle = { padding: "40px", textAlign: "center", color: "#9ca3af", fontSize: "13.5px" };

const groupHeaderStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 16px", background: "#0a0b0d", borderBottom: "none" };
const backButtonStyle = { display: "flex", alignItems: "center", gap: "6px", background: "none", border: "none", color: "#d4d4d8", fontSize: "14px", fontWeight: "600", cursor: "pointer", padding: "0" };
const groupTitleStyle = { 
  fontSize: "13px", 
  color: "#8e8e8e", 
  fontWeight: "500",
  maxWidth: "50%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

const headerIconButton = { 
  background: "none", 
  border: "none", 
  display: "inline-flex", 
  alignItems: "center", 
  justifyContent: "center", 
  cursor: "pointer", 
  minWidth: "44px",
  minHeight: "44px",
  width: "44px",
  height: "44px",
  borderRadius: "50%",
  padding: 0,
  outline: "none",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};
const desktopIconBtnStyle = { background: "#181a20", border: "none", borderRadius: "50%", width: "44px", height: "44px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", transition: "all 0.2s ease" };

// TikTok / Creator Avatars (Clean, no story blue outline)
const storyGradientRingMobile = {
  borderRadius: "50%",
  display: "inline-block"
};

const avatarInnerCircleMobile = {
  width: "98px",
  height: "98px",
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
  width: "150px",
  height: "150px",
  borderRadius: "50%",
  border: "2px solid rgba(255, 255, 255, 0.12)",
  overflow: "hidden",
  backgroundColor: "#1c1c1e"
};

const mobileAvatarEditBadge = {
  position: "absolute",
  bottom: "2px",
  right: "2px",
  width: "32px",
  height: "32px",
  borderRadius: "50%",
  backgroundColor: "#16161a",
  border: "1.5px solid #09090b",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  boxShadow: "0 0 0 1px rgba(230, 213, 184, 0.35), 0 4px 12px rgba(0, 0, 0, 0.65)"
};

const desktopAvatarEditBadge = {
  position: "absolute",
  bottom: "8px",
  right: "8px",
  width: "34px",
  height: "34px",
  borderRadius: "50%",
  backgroundColor: "#16161a",
  border: "1.5px solid #09090b",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  boxShadow: "0 0 0 1px rgba(230, 213, 184, 0.35), 0 4px 14px rgba(0, 0, 0, 0.7)"
};

// 3 Stat Columns
const statColStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center"
};

const statNumberStyle = {
  fontSize: "17px",
  fontWeight: "700",
  color: "var(--atelier-ivory, #f2efe9)"
};

const statLabelStyle = {
  fontSize: "13px",
  color: "var(--atelier-muted, #8a877f)",
  marginTop: "1px",
  fontWeight: "400"
};

// Badges and Links
const creatorBadgeTagStyle = {
  fontSize: "9px",
  fontWeight: "700",
  color: "#d1d5db",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "3px 8px",
  letterSpacing: "0.08em"
};

const websiteLinkStyle = {
  ...PROFILE_LINK_STYLE,
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  fontSize: "13.5px",
  fontWeight: "500"
};

const metaRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "14px",
  alignItems: "center",
  fontSize: "12.5px",
  color: "var(--atelier-muted, #8a877f)",
  marginTop: "10px"
};

const vipPricingBadgeStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "4px 10px",
  fontSize: "12px",
  fontWeight: "600",
  color: "#e5e7eb"
};

// Professional Dashboard Box
const professionalCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "18px",
  padding: "13px 15px",
  margin: "12px 0 14px 0",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  cursor: "pointer",
  transition: "background-color 0.15s ease"
};

const professionalIconStyle = {
  width: "38px",
  height: "38px",
  borderRadius: "12px",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

// Action Buttons
const mobileActionButtonsRow = {
  display: "flex",
  gap: "8px",
  marginTop: "8px",
  marginBottom: "4px"
};

const mobileActionButton = {
  flex: 1,
  height: "44px",
  backgroundColor: "#181a20",
  color: "var(--atelier-ivory, #f2efe9)",
  border: "none",
  borderRadius: "9999px",
  fontSize: "14.5px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  cursor: "pointer",
  transition: "all 0.2s ease"
};

const desktopActionButton = {
  height: "44px",
  padding: "0 26px",
  backgroundColor: "#181a20",
  color: "var(--atelier-ivory, #f2efe9)",
  border: "none",
  borderRadius: "9999px",
  fontSize: "14.5px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer",
  transition: "all 0.2s ease"
};

