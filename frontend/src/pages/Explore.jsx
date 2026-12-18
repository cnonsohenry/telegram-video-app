import React, { useState, useEffect, useRef, useCallback } from "react";
import { 
  Heart, MessageCircle, Eye, Play, Loader2, Bookmark, 
  Sparkles, Lock, ChevronLeft, ChevronRight, X, ArrowRight, Users, Film, Plus,
  Home, Compass, Flame, TrendingUp, User, Search, MoreHorizontal, MoreVertical, Grid3X3, ArrowLeft, RefreshCw, Flag
} from "lucide-react";
import { APP_CONFIG } from "../config";
import PullToRefresh from "../components/PullToRefresh";
import AppHeader from "../components/AppHeader"; // 🟢 IMPORT APPHEADER
import DiscoverCreatorsModal from "../components/DiscoverCreatorsModal";
import CreatorUploadModal from "../components/CreatorUploadModal";
import ReportModal from "../components/ReportModal";
import PostOptionsModal from "../components/PostOptionsModal";
import { isUserSubscribedToCreator, getVideoCreatorHandle } from "../utils/subscription";
import { renderClickableCaption } from "../components/ClickableCaption";
import { promptLogin, showToast, promptEmailVerification } from "../utils/toast";
import { pickVideoFileDirectly } from "../utils/directMediaPicker";
import { formatTwitterDate, getPostDisplayName } from "../utils/date";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { isBackgroundScrollLocked, useRestoreScrollAfterOverlay } from "../utils/scrollLock";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";

import FeedPost from "../components/FeedPost";
import TwitterVerifiedBadge from "../components/TwitterVerifiedBadge";
import StoryAvatar from "../components/StoryAvatar";
import DesktopLeftSidebar from "../components/DesktopLeftSidebar";
import DesktopRightSidebar from "../components/DesktopRightSidebar";
import ActiveStoriesBar from "../components/ActiveStoriesBar";
import { InstagramSuggestedCreators, prefetchFeaturedCreators } from "../components/DiscoverCreatorsSection";
import { getGlobalFollow, setGlobalFollow } from "../utils/creatorProfileCache";
import { getAuthAndViewerHeaders } from "../utils/viewer";
import { trackEvent } from "../utils/behaviorTracker";
import { warmGalleryThumbnails } from "../utils/galleryPrefetch";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import SwipeTabPager from "../components/SwipeTabPager";
import {
  getBootAuthReturnState,
  consumeBootScrollRestore,
  updateLiveNavState,
  registerTabScrollGetter
} from "../utils/authReturnState";

// 🌟 UNIFIED CREATOR SEARCH CARD
const SearchCreatorCard = ({ creator, onCreatorClick, onFollowToggle, isFollowing, isLoadingFollow }) => {
  const uname = creator.username;
  return (
    <div
      onClick={() => onCreatorClick && onCreatorClick(uname)}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        padding: "14px 16px",
        background: "transparent",
        borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        cursor: "pointer",
        transition: "background 0.15s ease",
        boxSizing: "border-box",
        width: "100%"
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = "var(--hover-bg, rgba(255, 255, 255, 0.03))"; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0, flex: 1 }}>
        <div style={{ position: "relative", width: "58px", height: "58px", flexShrink: 0 }}>
          <StoryAvatar
            username={uname}
            avatarUrl={creator.avatar_url}
            displayName={creator.display_name || uname}
            size={58}
            borderWidth={2.5}
            onClick={() => onCreatorClick && onCreatorClick(uname)}
          />
        </div>

        <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column" }}>
          {/* Line 1: Name, Verified Badge, Category */}
          <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0, maxWidth: "100%", overflow: "hidden" }}>
            <span style={getCreatorDisplayNameStyle(uname, creator.display_name || uname, { 
              fontWeight: "700", 
              fontSize: "15px", 
              color: "#f3f4f6", 
              whiteSpace: "nowrap", 
              overflow: "hidden", 
              textOverflow: "ellipsis",
              minWidth: 0,
              display: "inline-block"
            })}>
              {creator.display_name || uname}
            </span>
            {creator.is_verified && (
              <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />
            )}
            {creator.creator_category && (
              <span style={{
                fontSize: "10px",
                fontWeight: "600",
                color: "#d4d4d8",
                background: "rgba(255, 255, 255, 0.1)",
                padding: "1px 6px",
                borderRadius: "6px",
                flexShrink: 0,
                whiteSpace: "nowrap"
              }}>
                {creator.creator_category}
              </span>
            )}
          </div>

          {/* Line 2: Handle & Stats */}
          <div style={{ 
            display: "flex", 
            alignItems: "center", 
            gap: "6px", 
            marginTop: "2px", 
            fontSize: "12.5px", 
            color: "#8e8e93",
            minWidth: 0,
            maxWidth: "100%",
            overflow: "hidden",
            whiteSpace: "nowrap"
          }}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              @{uname}
            </span>
            {creator.followers_count > 0 && (
              <>
                <span style={{ flexShrink: 0 }}>•</span>
                <span style={{ flexShrink: 0 }}>{creator.followers_count.toLocaleString()} followers</span>
              </>
            )}
            {creator.video_count > 0 && (
              <>
                <span style={{ flexShrink: 0 }}>•</span>
                <span style={{ flexShrink: 0 }}>{creator.video_count.toLocaleString()} drops</span>
              </>
            )}
          </div>

          {/* Line 3: Bio */}
          {creator.creator_bio && (
            <p style={{
              margin: "5px 0 0 0",
              fontSize: "12.5px",
              color: "var(--text-secondary, #a0a4a8)",
              lineHeight: "1.4",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              wordBreak: "break-word",
              overflowWrap: "anywhere"
            }}>
              {creator.creator_bio}
            </p>
          )}
        </div>
      </div>

      <div style={{ marginLeft: "12px", flexShrink: 0, alignSelf: "center" }}>
        <button
          type="button"
          onClick={(e) => onFollowToggle(e, creator)}
          disabled={isLoadingFollow}
          style={{
            height: "32px",
            minWidth: "82px",
            padding: "0 16px",
            borderRadius: "9999px",
            fontSize: "12.5px",
            fontWeight: "700",
            cursor: "pointer",
            transition: "all 0.15s ease",
            border: "none",
            background: isFollowing ? "#181a20" : "#e4e4e7",
            color: isFollowing ? "#a1a1aa" : "#09090b",
            whiteSpace: "nowrap",
            textAlign: "center"
          }}
        >
          {isLoadingFollow ? "..." : (isFollowing ? "Following" : "Follow")}
        </button>
      </div>
    </div>
  );
};

// 🟢 Desktop Left and Right sidebars are imported from ../components/DesktopLeftSidebar and ../components/DesktopRightSidebar for multi-page reusability


// 🟢 Fast in-memory cache for instant featured creators & community feed display
let memoryCachedFeatured = null;
let memoryCachedCommunity = null;

// 🟢 Explore defaults to true personalized For You ranking, with optional fallback modes on explicit cycle
const EXPLORE_FEED_MODES = ["for_you", "weekly_best", "recent"];
const EXPLORE_TABS = ["for_you", "following", "community"];

// 🟢 EXPLORE COMPONENT
export default function Explore({ 
  user,
  isActive = true,
  onProfileClick,
  onNavigateTab,
  setHideFooter,
  onVideoClick, 
  onCommentClick, 
  isAnyModalOpen,
  onCreatorClick,
  onOpenDiscoverCreators
}) {
  // 🟢 Personalized Default Mode: starts on "for_you" (or restores post-login return mode)
  const [feedMode, setFeedMode] = useState(() => {
    const bootMode = getBootAuthReturnState()?.exploreFeedMode;
    if (bootMode && EXPLORE_FEED_MODES.includes(bootMode)) return bootMode;
    return "for_you";
  });
  const feedModeRef = useRef(feedMode);
  useEffect(() => {
    feedModeRef.current = feedMode;
  }, [feedMode]);

  // Track whether the user explicitly chose or deep-linked a sub-tab so random initial selection doesn't rewrite the URL
  const hasExplicitExploreTabRef = useRef(
    typeof window !== "undefined" &&
      (EXPLORE_TABS.includes(new URLSearchParams(window.location.search).get("explore_tab")) ||
        EXPLORE_TABS.includes(getBootAuthReturnState()?.exploreTab))
  );

  // 🟢 THREE TABS: "for_you" | "following" | "community"
  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("explore_tab");
    if (tabParam === "community") return "community";
    if (tabParam === "following") return "following";
    if (tabParam === "for_you") return "for_you";
    const bootTab = getBootAuthReturnState()?.exploreTab;
    if (bootTab && EXPLORE_TABS.includes(bootTab)) return bootTab;
    if (params.get("q") || getBootAuthReturnState()?.exploreSearchQuery) return "for_you";
    // 🎲 Randomly default Explore landing between For You and Community
    return Math.random() < 0.5 ? "for_you" : "community";
  });
  const [tabSlideDir, setTabSlideDir] = useState(null);
  const mobileExploreWrapRef = useRef(null);
  const explorePagerRef = useRef(null);
  const exploreIndicatorRef = useRef(null);

  const [searchQuery, setSearchQuery] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("q") || getBootAuthReturnState()?.exploreSearchQuery || "";
  });

  // 🟢 Isolated search term for AppHeader portal modal to prevent overriding Explore For You timeline
  const [headerSearchTerm, setHeaderSearchTerm] = useState("");

  // 🟢 FOR YOU FEED STATE (Twitter/X Algorithm Platform & Curated Drops)
  const [forYouFeed, setForYouFeed] = useState([]);
  const [forYouLoading, setForYouLoading] = useState(true);
  const [forYouLoadingMore, setForYouLoadingMore] = useState(false);
  const [forYouPage, setForYouPage] = useState(1);
  const [hasMoreForYou, setHasMoreForYou] = useState(true);
  const forYouPageRef = useRef(1);
  const isFetchingForYouRef = useRef(false);
  const sessionSeedRef = useRef(Math.floor(Math.random() * 1000000).toString());

  // 🟢 FOLLOWING FEED STATE (Creators followed/subscribed by user)
  const [followingFeed, setFollowingFeed] = useState([]);
  const [followingLoading, setFollowingLoading] = useState(() => activeTab === "following");
  const [followingLoadingMore, setFollowingLoadingMore] = useState(false);
  const [followingPage, setFollowingPage] = useState(1);
  const [hasMoreFollowing, setHasMoreFollowing] = useState(true);
  const [followingRequiresAuth, setFollowingRequiresAuth] = useState(false);
  const isFetchingFollowingRef = useRef(false);

  // 🟢 COMMUNITY FEED STATE (Contents posted by web creators only)
  const [communityFeed, setCommunityFeed] = useState(() => memoryCachedCommunity?.videos || []);
  const [communityLoading, setCommunityLoading] = useState(
    () => !memoryCachedCommunity?.videos?.length && activeTab === "community"
  );
  const [communityLoadingMore, setCommunityLoadingMore] = useState(false);
  const [communityPage, setCommunityPage] = useState(1);
  const [hasMoreCommunity, setHasMoreCommunity] = useState(() =>
    memoryCachedCommunity ? Boolean(memoryCachedCommunity.hasMore) : true
  );
  const [communityCount, setCommunityCount] = useState(() => memoryCachedCommunity?.total || 0);
  const isFetchingCommunityRef = useRef(false);

  // 🟢 SEARCH FEED & CREATOR STATES
  const [searchFeed, setSearchFeed] = useState([]);
  const [searchCreators, setSearchCreators] = useState([]);
  const [searchSubTab, setSearchSubTab] = useState("all"); // "all" | "creators" | "videos"
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreSearch, setHasMoreSearch] = useState(true);
  const [searchFollowingMap, setSearchFollowingMap] = useState({});
  const [searchFollowingLoading, setSearchFollowingLoading] = useState({});

  // 🟢 CREATOR & MODAL STATES
  const [featuredCreators, setFeaturedCreators] = useState(() => {
    if (memoryCachedFeatured && memoryCachedFeatured.length > 0) return memoryCachedFeatured;
    try {
      const saved = sessionStorage.getItem("cached_featured_creators");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          memoryCachedFeatured = parsed;
          return parsed;
        }
      }
    } catch (e) {}
    return [];
  });
  const [suggestedIndex, setSuggestedIndex] = useState(() => Math.floor(Math.random() * 4) + 2);
  const [showDiscoverModal, setShowDiscoverModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [pendingUploadFile, setPendingUploadFile] = useState(null);

  const launchDirectVideoUpload = () => {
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
  const [reportedVideo, setReportedVideo] = useState(null);
  const handleOpenReport = useCallback((v) => {
    if (!localStorage.getItem("token")) {
      promptLogin("report");
      return;
    }
    setReportedVideo(v);
  }, []);
  const [optionsVideo, setOptionsVideo] = useState(null);
  const handleOpenOptions = useCallback((v) => setOptionsVideo(v), []);

  const handleNotInterested = useCallback((v) => {
    if (!v) return;
    const videoId = v.message_id || v.id;
    setForYouFeed(prev => prev.filter(item => (item.message_id || item.id) !== videoId));
    setFollowingFeed(prev => prev.filter(item => (item.message_id || item.id) !== videoId));
    setCommunityFeed(prev => prev.filter(item => (item.message_id || item.id) !== videoId));
    setSearchFeed(prev => prev.filter(item => (item.message_id || item.id) !== videoId));
  }, []);

  const handleDeletePost = useCallback(async (v) => {
    if (!v) return;
    const videoId = v.message_id || v.id;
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
        handleNotInterested(v);
        window.dispatchEvent(new CustomEvent('videoDeleted', { detail: videoId }));
        showToast(data.message || "Post deleted successfully", "success");
      } else {
        showToast(data.error || "Failed to delete post", "error");
      }
    } catch (e) {
      showToast("Error deleting post", "error");
    }
  }, [handleNotInterested]);

  // 🟢 DESKTOP CATEGORY FILTER & HIGHLIGHTS STATE
  const [selectedCategory, setSelectedCategory] = useState(() => {
    try {
      const urlCat = new URLSearchParams(window.location.search).get("category");
      if (urlCat) return urlCat;
    } catch (_) {}
    return getBootAuthReturnState()?.exploreCategory || null;
  });
  const [highlightVideos, setHighlightVideos] = useState([]);
  const [highlightLoading, setHighlightLoading] = useState(false);

  const fetchHighlights = useCallback(async () => {
    if (typeof window !== "undefined" && window.innerWidth <= 1024) return;
    try {
      setHighlightLoading(true);
      const randomSeed = Math.floor(Math.random() * 9999999);
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/videos?category=all&sort=for_you&limit=6&seed=${randomSeed}`,
        { headers: getAuthAndViewerHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.videos && data.videos.length > 0) {
          const seen = new Set();
          const cleanVideos = data.videos.filter(v => {
            if (!v || !v.thumbnail_url) return false;
            const id = v.message_id || v.id;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          });
          setHighlightVideos(cleanVideos.slice(0, 4));
        }
      }
    } catch (e) {
    } finally {
      setHighlightLoading(false);
    }
  }, []);

  // Derive desktop sidebar highlights from already-loaded For You feed to avoid duplicate API calls on startup
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth <= 1024) return;
    if (highlightVideos.length > 0) return;
    if (forYouFeed.length > 0) {
      const seen = new Set();
      const picks = [];
      for (const v of forYouFeed) {
        if (!v || !v.thumbnail_url) continue;
        const id = v.message_id || v.id;
        if (seen.has(id)) continue;
        seen.add(id);
        picks.push(v);
        if (picks.length >= 4) break;
      }
      if (picks.length > 0) {
        setHighlightVideos(picks);
        return;
      }
    }
    if (activeTab !== "for_you") {
      fetchHighlights();
    }
  }, [activeTab, forYouFeed, highlightVideos.length, fetchHighlights]);

  const handleSelectCategory = useCallback((catId, { scrollToTop = true } = {}) => {
    if (!catId && !selectedCategory) return;
    if (selectedCategory === catId) {
      setSelectedCategory(null);
      trackEvent("category_select", { target_type: "category", target_id: "all", category: "all", metadata: { surface: "explore" } });
    } else {
      setSelectedCategory(catId);
      trackEvent("category_select", { target_type: "category", target_id: catId || "all", category: catId || "all", metadata: { surface: "explore" } });
      if (catId && activeTab !== "for_you") {
        hasExplicitExploreTabRef.current = true;
        setActiveTab("for_you");
      }
    }
    forYouPageRef.current = 1;
    setForYouPage(1);
    setHasMoreForYou(true);
    if (scrollToTop) {
      subTabScrollRef.current.for_you = 0;
      scrollPositionRef.current = 0;
      if (window.innerWidth > 1024 && scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }, [selectedCategory, activeTab]);

  const handleOpenDiscover = useCallback(() => {
    if (onOpenDiscoverCreators) {
      onOpenDiscoverCreators();
    } else {
      setShowDiscoverModal(true);
    }
  }, [onOpenDiscoverCreators]);

  const fetchFeaturedCreators = useCallback(async (force = false) => {
    try {
      const creators = await prefetchFeaturedCreators(force);
      if (Array.isArray(creators) && creators.length > 0) {
        const tgOnly = creators.filter(c => {
          const email = String(c.email || "").toLowerCase();
          return !email.includes("@gmail.com") && !email.includes("@yahoo.com") && !email.includes("@hotmail.com");
        });
        memoryCachedFeatured = tgOnly;
        setFeaturedCreators(tgOnly);
      }
    } catch (e) {}
  }, []);

  useEffect(() => {
    fetchFeaturedCreators();
  }, [fetchFeaturedCreators]);

  // Sync explore_tab in URL only after explicit sub-tab navigation or deep-link
  useEffect(() => {
    if (!isActive || !hasExplicitExploreTabRef.current) return;
    const url = new URL(window.location.href);
    if (activeTab === "community" || activeTab === "following") {
      url.searchParams.set("explore_tab", activeTab);
    } else {
      url.searchParams.delete("explore_tab");
    }
    window.history.replaceState(window.history.state, "", url.toString());
  }, [activeTab, isActive]);

  // 🟢 SCROLL UI STATES
  const [isDesktop, setIsDesktop] = useState(window.innerWidth > 1024);
  const [isUIHidden, setIsUIHidden] = useState(false);
  
  const scrollContainerRef = useRef(null);
  const mobileHeaderRef = useRef(null);
  const isMobileHeaderHiddenRef = useRef(false);
  const scrollPositionRef = useRef(0);
  const subTabScrollRef = useRef({ for_you: 0, following: 0, community: 0 });
  const activeSubTabRef = useRef(activeTab);
  const lastScrollY = useRef(0);
  const isFirstMount = useRef(true);

  const applyMobileHeaderHidden = useCallback((hide) => {
    const next = Boolean(hide);
    isMobileHeaderHiddenRef.current = next;
    const hdr = mobileHeaderRef.current;
    if (hdr) {
      hdr.style.transform = next ? "translate3d(0, -100%, 0)" : "translate3d(0, 0, 0)";
      hdr.style.pointerEvents = next ? "none" : "auto";
    }
  }, []);

  useSmoothWheelScroll(scrollContainerRef, { enabled: isDesktop && isActive });

  useEffect(() => {
    activeSubTabRef.current = activeTab;
  }, [activeTab]);

  const shouldHideUI = isUIHidden;

  // 🟢 Window Resize Listener
  useEffect(() => {
    const handleResize = () => {
      const next = window.innerWidth > 1024;
      setIsDesktop((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const getScrollY = useCallback(() => {
    if (isDesktop && scrollContainerRef.current) {
      return scrollContainerRef.current.scrollTop || 0;
    }
    return window.scrollY || document.documentElement.scrollTop || 0;
  }, [isDesktop]);

  // Keep passive live nav state synced so auth return capture always preserves exact Explore sub-tab, filter & scroll
  useEffect(() => {
    updateLiveNavState({
      exploreTab: activeTab,
      exploreFeedMode: feedMode,
      exploreCategory: selectedCategory,
      exploreSearchQuery: searchQuery
    });
  }, [activeTab, feedMode, selectedCategory, searchQuery]);

  useEffect(() => {
    return registerTabScrollGetter("explore", () => getScrollY());
  }, [getScrollY]);

  const setScrollY = useCallback((y, smooth = false) => {
    if (isDesktop && scrollContainerRef.current) {
      if (smooth) scrollContainerRef.current.scrollTo({ top: y, behavior: "smooth" });
      else scrollContainerRef.current.scrollTop = y;
    } else {
      window.scrollTo({ top: y, behavior: smooth ? "smooth" : "auto" });
    }
  }, [isDesktop]);

  // Restore scroll position once after Google OAuth redirect return into Explore
  const pendingPostLoginScrollRef = useRef(null);
  const activeExploreFeedCount =
    searchQuery.trim()
      ? searchFeed.length + searchCreators.length
      : activeTab === "following"
        ? followingFeed.length
        : activeTab === "community"
          ? communityFeed.length
          : forYouFeed.length;

  useEffect(() => {
    if (pendingPostLoginScrollRef.current === null) {
      pendingPostLoginScrollRef.current = consumeBootScrollRestore("explore");
    }
    const targetY = pendingPostLoginScrollRef.current;
    if (!targetY || !isActive || isAnyModalOpen || activeExploreFeedCount === 0) return;

    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      pendingPostLoginScrollRef.current = 0;
    };
    window.addEventListener("wheel", cancel, { passive: true, once: true });
    window.addEventListener("touchstart", cancel, { passive: true, once: true });

    const apply = () => {
      if (cancelled || isBackgroundScrollLocked()) return;
      setScrollY(targetY, false);
    };
    const r1 = requestAnimationFrame(apply);
    const t1 = setTimeout(apply, 140);
    const t2 = setTimeout(() => {
      apply();
      pendingPostLoginScrollRef.current = 0;
    }, 360);

    return () => {
      cancelAnimationFrame(r1);
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchstart", cancel);
    };
  }, [isActive, isAnyModalOpen, activeExploreFeedCount, setScrollY]);

  // 🟢 Split Footer Broadcast Effects (Desktop state; Mobile uses imperative GPU transform)
  useEffect(() => {
    if (isDesktop && setHideFooter) setHideFooter(shouldHideUI);
  }, [isDesktop, shouldHideUI, setHideFooter]);

  useEffect(() => {
    if (isActive) {
      setIsUIHidden(false);
      applyMobileHeaderHidden(false);
      if (setHideFooter) setHideFooter(false);
    }
  }, [isActive, applyMobileHeaderHidden, setHideFooter]);

  useEffect(() => {
    return () => {
      if (setHideFooter) setHideFooter(false);
    };
  }, [setHideFooter]);

  // 🟢 Soft Delete & Real-Time Video Update Event Listeners across all feeds
  useEffect(() => {
    const handleVideoDeleted = (event) => {
      const deletedId = String(event.detail);
      setForYouFeed(prev => prev.filter(v => String(v.id) !== deletedId && String(v.message_id) !== deletedId));
      setCommunityFeed(prev => prev.filter(v => String(v.id) !== deletedId && String(v.message_id) !== deletedId));
      setSearchFeed(prev => prev.filter(v => String(v.id) !== deletedId && String(v.message_id) !== deletedId));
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

      setForYouFeed(prev => updateList(prev));
      setFollowingFeed(prev => updateList(prev));
      setCommunityFeed(prev => updateList(prev));
      setSearchFeed(prev => updateList(prev));
    };

    const handlePersonalizationUpdated = () => {
      forYouPageRef.current = 1;
      setForYouPage(1);
      setHasMoreForYou(true);
      loadForYouFeed(false, selectedCategory, 1, "for_you");
      fetchFeaturedCreators();
    };

    const handleUndoNotInterested = () => {
      forYouPageRef.current = 1;
      loadForYouFeed(false, selectedCategory, 1, feedModeRef.current || "for_you");
    };

    window.addEventListener('videoDeleted', handleVideoDeleted);
    window.addEventListener('videoUpdated', handleVideoUpdated);
    window.addEventListener('personalizationUpdated', handlePersonalizationUpdated);
    window.addEventListener('videoNotInterestedUndo', handleUndoNotInterested);
    return () => {
      window.removeEventListener('videoDeleted', handleVideoDeleted);
      window.removeEventListener('videoUpdated', handleVideoUpdated);
      window.removeEventListener('personalizationUpdated', handlePersonalizationUpdated);
      window.removeEventListener('videoNotInterestedUndo', handleUndoNotInterested);
    };
  }, []);

  // 🟢 Scroll Listener with Persistent Position Tracking
  useEffect(() => {
    const target = isDesktop ? scrollContainerRef.current : window;
    if (!target) return;

    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (!isActive || isAnyModalOpen || isBackgroundScrollLocked()) return;
        const currentY = getScrollY();

        scrollPositionRef.current = currentY;
        if (activeSubTabRef.current) {
          subTabScrollRef.current[activeSubTabRef.current] = currentY;
        }

        const updateMobileChrome = (hide) => {
          if (isMobileHeaderHiddenRef.current !== hide) {
            applyMobileHeaderHidden(hide);
            if (setHideFooter) setHideFooter(hide);
          }
        };

        if (currentY < 60) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? false : prev));
          else updateMobileChrome(false);
        } else if (currentY > lastScrollY.current + 40) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? prev : true));
          else updateMobileChrome(true);
        } else if (currentY < lastScrollY.current - 32) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? false : prev));
          else updateMobileChrome(false);
        }

        lastScrollY.current = currentY;
      });
    };

    target.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      target.removeEventListener("scroll", handleScroll);
    };
  }, [isAnyModalOpen, isDesktop, isActive, getScrollY, applyMobileHeaderHidden, setHideFooter]);

  const getSavedExploreScrollY = useCallback(
    () => subTabScrollRef.current[activeSubTabRef.current] ?? scrollPositionRef.current ?? 0,
    []
  );

  // 🟢 Restore feed scroll position when overlays/modals close (desktop rail + mobile unlock safeguard)
  useRestoreScrollAfterOverlay({
    isActive,
    isBlocked: isAnyModalOpen || !isActive,
    isDesktop,
    getSavedY: getSavedExploreScrollY,
    getScrollY,
    setScrollY
  });

  // 🟢 Restore desktop rail scroll position when search modal closes
  useEffect(() => {
    const handleRestoreFromSearch = () => {
      if (!isDesktop) return;
      const savedY = subTabScrollRef.current[activeSubTabRef.current] ?? scrollPositionRef.current ?? 0;
      requestAnimationFrame(() => {
        setScrollY(savedY);
      });
    };

    window.addEventListener("searchModalClosed", handleRestoreFromSearch);
    return () => window.removeEventListener("searchModalClosed", handleRestoreFromSearch);
  }, [isDesktop, setScrollY]);

  // 🟢 Wrapped interactions to capture scroll position immediately before opening overlays
  const handleCommentClick = useCallback((video) => {
    const curY = getScrollY();
    scrollPositionRef.current = curY;
    if (activeSubTabRef.current) {
      subTabScrollRef.current[activeSubTabRef.current] = curY;
    }
    if (onCommentClick) onCommentClick(video);
  }, [onCommentClick, getScrollY]);

  const handleFeedVideoClick = useCallback((video, e) => {
    const curY = getScrollY();
    scrollPositionRef.current = curY;
    if (activeSubTabRef.current) {
      subTabScrollRef.current[activeSubTabRef.current] = curY;
    }
    if (typeof window !== "undefined") {
      window.__activeVideoPlaylist =
        Array.isArray(video?._albumPlaylist) && video._albumPlaylist.length > 1
          ? video._albumPlaylist
          : searchQuery.trim()
            ? searchFeed
            : activeTab === "following"
              ? followingFeed
              : activeTab === "community"
                ? communityFeed
                : forYouFeed;
    }
    if (searchQuery.trim() && video?.message_id) {
      trackEvent("search_result_click", {
        event_category: "discovery",
        target_type: "video",
        target_id: String(video.message_id),
        metadata: {
          query: searchQuery.trim().slice(0, 120),
          surface: "explore_search",
          sub_tab: activeSubTabRef.current || "all",
        },
      });
    }
    if (onVideoClick) onVideoClick(video, e);
  }, [onVideoClick, getScrollY, searchQuery, searchFeed, activeTab, followingFeed, communityFeed, forYouFeed]);

  // 🟢 LOAD FOR YOU FEED (Randomly defaults to: Random Feed, Best of Week, or Most Recent)
  const loadForYouFeed = useCallback(async (isLoadMore = false, cat = selectedCategory, pageOverride = null, modeOverride = null) => {
    if (isFetchingForYouRef.current) return;

    const currentMode = modeOverride || feedModeRef.current;
    const targetPage = pageOverride !== null ? pageOverride : (isLoadMore ? forYouPageRef.current + 1 : 1);

    // On fresh load, pull-to-refresh, or category switch: generate new session exploration seed
    if (!isLoadMore) {
      sessionSeedRef.current = Math.floor(Math.random() * 1000000).toString();
    }

    isFetchingForYouRef.current = true;

    if (isLoadMore) {
      setForYouLoadingMore(true);
    } else {
      setForYouLoading(true);
      setSuggestedIndex(Math.floor(Math.random() * 4) + 2);
      fetchFeaturedCreators();
    }

    try {
      const categoryParam = cat ? `&category=${encodeURIComponent(cat)}` : "&category=all";
      let url = "";

      if (currentMode === "weekly_best") {
        url = `${APP_CONFIG.apiUrl}/api/videos?sort=weekly_best&timeframe=weekly&page=${targetPage}&limit=16${categoryParam}`;
      } else if (currentMode === "recent") {
        url = `${APP_CONFIG.apiUrl}/api/videos?sort=recent&page=${targetPage}&limit=16${categoryParam}`;
      } else {
        const seedParam = `&seed=${sessionSeedRef.current}`;
        url = `${APP_CONFIG.apiUrl}/api/videos?sort=for_you&page=${targetPage}&limit=16${categoryParam}${seedParam}`;
      }

      const res = await fetch(url, { headers: getAuthAndViewerHeaders() });
      if (res.ok) {
        const data = await res.json();
        const fetched = data.videos || [];
        warmGalleryThumbnails(fetched, { limit: 16 });

        if (data.hasMore !== undefined) {
          setHasMoreForYou(Boolean(data.hasMore));
        } else {
          setHasMoreForYou(fetched.length >= 16);
        }

        forYouPageRef.current = targetPage;
        setForYouPage(targetPage);
        if (isLoadMore && targetPage >= 2) {
          trackEvent("feed_depth", {
            event_category: "discovery",
            target_type: "explore",
            target_id: String(selectedCategory || "for_you"),
            value_num: targetPage,
            metadata: { mode: feedModeRef.current || "for_you" },
          });
        }

        if (isLoadMore) {
          setForYouFeed(prev => {
            const existingIds = new Set(prev.map(v => String(v.message_id || v.id)));
            const unique = fetched.filter(v => !existingIds.has(String(v.message_id || v.id)));
            return [...prev, ...unique];
          });
        } else {
          setForYouFeed(fetched);
        }
      }
    } catch (err) {
      console.error("Failed to load explore for you feed", err);
    } finally {
      isFetchingForYouRef.current = false;
      setForYouLoading(false);
      setForYouLoadingMore(false);
    }
  }, [fetchFeaturedCreators, selectedCategory]);

  const prevSelectedCategoryRef = useRef(selectedCategory);
  useEffect(() => {
    if (prevSelectedCategoryRef.current === selectedCategory) return;
    prevSelectedCategoryRef.current = selectedCategory;
    if (activeTab === "for_you") {
      forYouPageRef.current = 1;
      setForYouPage(1);
      setHasMoreForYou(true);
      loadForYouFeed(false, selectedCategory, 1, feedModeRef.current);
    }
  }, [selectedCategory, activeTab, loadForYouFeed]);

  // 🟢 LOAD FOLLOWING FEED (Creators the user follows or subscribes to)
  const loadFollowingFeed = useCallback(async (pageNum = 1, isLoadMore = false) => {
    if (isFetchingFollowingRef.current) return;
    isFetchingFollowingRef.current = true;
    if (isLoadMore) {
      setFollowingLoadingMore(true);
    } else {
      setFollowingLoading(true);
    }

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/videos?feed=following&page=${pageNum}&limit=16`, {
        headers: getAuthAndViewerHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        const safeVideos = data.videos || [];
        warmGalleryThumbnails(safeVideos, { limit: 16 });
        setFollowingRequiresAuth(Boolean(data.requires_auth));
        setHasMoreFollowing(Boolean(data.hasMore));
        setFollowingPage(pageNum);
        if (isLoadMore && pageNum >= 2) {
          trackEvent("feed_depth", {
            event_category: "discovery",
            target_type: "explore_following",
            target_id: "following",
            value_num: pageNum,
          });
        }

        if (isLoadMore) {
          setFollowingFeed(prev => {
            const existingIds = new Set(prev.map(v => String(v.message_id || v.id)));
            const unique = safeVideos.filter(v => !existingIds.has(String(v.message_id || v.id)));
            return [...prev, ...unique];
          });
        } else {
          setFollowingFeed(safeVideos);
        }
      }
    } catch (err) {
      console.error("Failed to load following feed", err);
    } finally {
      isFetchingFollowingRef.current = false;
      setFollowingLoading(false);
      setFollowingLoadingMore(false);
    }
  }, []);

  // 🟢 LOAD COMMUNITY FEED (Exclusively contents posted by web creators)
  const loadCommunityFeed = useCallback(async (pageNum = 1, isLoadMore = false, q = "", silent = false) => {
    if (isFetchingCommunityRef.current) return;
    isFetchingCommunityRef.current = true;
    if (isLoadMore) {
      setCommunityLoadingMore(true);
    } else if (!silent) {
      setCommunityLoading(true);
    }

    try {
      const searchParam = q ? `&q=${encodeURIComponent(q)}` : "";
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/community/videos?page=${pageNum}&limit=16${searchParam}`, {
        headers: getAuthAndViewerHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        const safeVideos = data.videos || [];
        warmGalleryThumbnails(safeVideos, { limit: 16 });
        const total = Number(data.total || safeVideos.length);
        const hasMore = Boolean(data.hasMore);
        setCommunityCount(total);
        setHasMoreCommunity(hasMore);
        setCommunityPage(pageNum);
        if (isLoadMore && pageNum >= 2) {
          trackEvent("feed_depth", {
            event_category: "discovery",
            target_type: "explore_community",
            target_id: "community",
            value_num: pageNum,
          });
        }

        if (isLoadMore) {
          setCommunityFeed(prev => {
            const newMap = new Map();
            prev.forEach(v => newMap.set(v.message_id || v.id, v));
            safeVideos.forEach(v => newMap.set(v.message_id || v.id, v));
            return Array.from(newMap.values());
          });
        } else {
          setCommunityFeed(safeVideos);
          if (!q && pageNum === 1) {
            memoryCachedCommunity = { videos: safeVideos, total, hasMore };
          }
        }
      }
    } catch (err) {
      console.error("Failed to load community feed", err);
    } finally {
      isFetchingCommunityRef.current = false;
      setCommunityLoading(false);
      setCommunityLoadingMore(false);
    }
  }, []);

  // Silently warm up Community feed page 1 in the background so switching tabs is instant
  useEffect(() => {
    if (activeTab === "for_you" && !forYouLoading && communityFeed.length === 0 && !isFetchingCommunityRef.current) {
      const t = setTimeout(() => {
        loadCommunityFeed(1, false, "", true);
      }, 350);
      return () => clearTimeout(t);
    }
  }, [activeTab, forYouLoading, communityFeed.length, loadCommunityFeed]);

  // 🟢 LOAD SEARCH FEED (Creators + Videos)
  const loadSearchFeed = useCallback(async (pageNum = 1, isLoadMore = false, subTab = searchSubTab, queryOverride = null) => {
    const term = (queryOverride !== null ? queryOverride : searchQuery).trim();
    if (!term) return;
    if (isLoadMore) setSearchLoadingMore(true);
    else setSearchLoading(true);

    try {
      const communityParam = activeTab === "community" ? "&community=true" : "";
      const typeParam = subTab === "creators" ? "&type=creators" : subTab === "videos" ? "&type=videos" : "&type=all";

      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/search?q=${encodeURIComponent(term)}&limit=15&page=${pageNum}${communityParam}${typeParam}`,
        { headers: getAuthAndViewerHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        const safeVideos = data.videos || [];
        const safeCreators = data.creators || [];

        if (isLoadMore) {
          if (subTab === "creators") {
            setSearchCreators(prev => {
              const ids = new Set(prev.map(c => c.username));
              return [...prev, ...safeCreators.filter(c => !ids.has(c.username))];
            });
          } else {
            setSearchFeed(prev => [...prev, ...safeVideos]);
          }
        } else {
          setSearchFeed(safeVideos);
          setSearchCreators(safeCreators);
          const initialFollows = {};
          safeCreators.forEach(c => {
            if (c.username && c.is_following !== undefined) {
              initialFollows[c.username] = Boolean(c.is_following);
            }
          });
          setSearchFollowingMap(prev => ({ ...initialFollows, ...prev }));
        }
        
        setHasMoreSearch(Boolean(data.hasMore));
        setSearchPage(pageNum);
      }
    } catch (err) {
      console.error("Search failed", err);
    }

    setSearchLoading(false);
    setSearchLoadingMore(false);
  }, [searchQuery, activeTab, searchSubTab]);

  // 🟢 SUBMIT SEARCH & SYNC BROWSER HISTORY
  const handleSearchSubmit = useCallback((term) => {
    const trimmed = (term || "").trim();
    if (!trimmed) {
      handleExitSearch();
      return;
    }

    setSearchQuery(trimmed);
    setSearchSubTab("all");
    setSearchPage(1);
    setHasMoreSearch(true);

    const currentState = window.history.state || {};
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "explore");
    params.set("q", trimmed);
    const targetUrl = `/?${params.toString()}`;

    // If searchOpen was active or already in exploreSearch, replace history entry so back button returns to pre-search Explore
    if (currentState.searchOpen || currentState.inExploreSearch) {
      window.history.replaceState(
        { ...currentState, searchOpen: false, inExploreSearch: true, searchQuery: trimmed },
        document.title,
        targetUrl
      );
    } else {
      window.history.pushState(
        { ...currentState, inExploreSearch: true, searchQuery: trimmed },
        document.title,
        targetUrl
      );
    }

    loadSearchFeed(1, false, "all", trimmed);
  }, [loadSearchFeed]);

  // 🟢 EXIT SEARCH & RESTORE TIMELINE
  const handleExitSearch = useCallback(() => {
    setSearchQuery("");
    setSearchFeed([]);
    setSearchCreators([]);
    setSearchSubTab("all");

    const currentState = window.history.state || {};
    if (currentState.inExploreSearch) {
      window.history.back();
    } else {
      const params = new URLSearchParams(window.location.search);
      params.delete("q");
      const remaining = params.toString();
      const targetUrl = remaining ? `/?${remaining}` : "/?tab=explore";
      window.history.replaceState(
        { ...currentState, inExploreSearch: false, searchQuery: "" },
        document.title,
        targetUrl
      );
    }
  }, []);

  // 🟢 INITIAL LOAD IF Q PARAM OR RESTORED SEARCH QUERY EXISTS ON MOUNT
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQ = params.get("q") || getBootAuthReturnState()?.exploreSearchQuery || "";
    if (initialQ && initialQ.trim()) {
      loadSearchFeed(1, false, "all", initialQ.trim());
    }
  }, []);

  // 🟢 Auto-reload Following feed when user logs in while viewing Explore -> Following
  const prevExploreUserIdRef = useRef(user?.id || null);
  useEffect(() => {
    const nextUserId = user?.id || null;
    const justLoggedIn = !prevExploreUserIdRef.current && Boolean(nextUserId);
    prevExploreUserIdRef.current = nextUserId;
    if (justLoggedIn && (followingRequiresAuth || activeTab === "following")) {
      setFollowingRequiresAuth(false);
      loadFollowingFeed(1, false);
    }
  }, [user?.id, followingRequiresAuth, activeTab, loadFollowingFeed]);

  // 🟢 Preload Following feed on idle when logged in so side-by-side swiping shows real Following posts instantly
  useEffect(() => {
    if (!isActive || isDesktop || !user?.id) return;
    if (followingFeed.length > 0 || followingLoading) return;
    const t = setTimeout(() => {
      if (followingFeed.length === 0 && !isFetchingFollowingRef.current) {
        loadFollowingFeed(1, false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [isActive, isDesktop, user?.id, followingFeed.length, followingLoading, loadFollowingFeed]);

  // 🟢 Resume Community upload intent after login when user clicked Upload while logged out
  const launchDirectVideoUploadRef = useRef(launchDirectVideoUpload);
  launchDirectVideoUploadRef.current = launchDirectVideoUpload;
  useEffect(() => {
    const handleOpenUploadAfterLogin = (e) => {
      const authedUser = e?.detail?.user || user;
      if (authedUser?.is_creator || authedUser?.role === "creator" || authedUser?.role === "admin") {
        launchDirectVideoUploadRef.current?.();
      } else {
        window.dispatchEvent(new CustomEvent("openCreatorSetup"));
        if (onProfileClick) onProfileClick();
      }
    };
    window.addEventListener("openUploadAfterLogin", handleOpenUploadAfterLogin);
    return () => window.removeEventListener("openUploadAfterLogin", handleOpenUploadAfterLogin);
  }, [user, onProfileClick]);

  // 🟢 SYNCHRONIZE BROWSER BACK/FORWARD BUTTONS WITH EXPLORE SEARCH
  useEffect(() => {
    const handleExplorePopState = (event) => {
      const state = event.state || {};
      if (state.creatorProfile || state.storyPlayer || state.videoPlayer || state.commentModal) {
        return;
      }
      const params = new URLSearchParams(window.location.search);
      const urlQuery = params.get("q");

      if (state.inExploreSearch && state.searchQuery) {
        if (state.searchQuery !== searchQuery) {
          setSearchQuery(state.searchQuery);
          loadSearchFeed(1, false, "all", state.searchQuery);
        }
      } else if (urlQuery && urlQuery.trim()) {
        if (urlQuery.trim() !== searchQuery) {
          setSearchQuery(urlQuery.trim());
          loadSearchFeed(1, false, "all", urlQuery.trim());
        }
      } else {
        // Exited search via phone/browser back button!
        if (searchQuery) {
          setSearchQuery("");
          setSearchFeed([]);
          setSearchCreators([]);
          setSearchSubTab("all");
        }
      }
    };

    window.addEventListener("popstate", handleExplorePopState);
    return () => window.removeEventListener("popstate", handleExplorePopState);
  }, [searchQuery, loadSearchFeed]);

  // Synchronize follow changes across the application
  useEffect(() => {
    const handleFollowChange = (e) => {
      const { username: changedUname, isFollowing } = e.detail || {};
      if (changedUname) {
        setSearchFollowingMap(prev => ({ ...prev, [changedUname]: isFollowing }));
      }
    };
    window.addEventListener("creatorFollowChanged", handleFollowChange);
    return () => window.removeEventListener("creatorFollowChanged", handleFollowChange);
  }, []);

  const handleSearchCreatorFollow = async (eventOrCreator, maybeCreator) => {
    if (eventOrCreator && typeof eventOrCreator.stopPropagation === "function") {
      eventOrCreator.stopPropagation();
    }
    const creator =
      maybeCreator && typeof maybeCreator === "object"
        ? maybeCreator
        : typeof eventOrCreator === "string"
          ? { username: eventOrCreator }
          : eventOrCreator && typeof eventOrCreator === "object"
            ? eventOrCreator
            : null;
    const uname = String(creator?.username || "").trim();
    if (!uname) return;
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("follow");
    if (searchFollowingLoading[uname]) return;

    const isCurrentlyFollowing = searchFollowingMap[uname] !== undefined
      ? searchFollowingMap[uname]
      : getGlobalFollow(uname, Boolean(creator.is_following));
    const nextFollowing = !isCurrentlyFollowing;

    setSearchFollowingMap(prev => ({ ...prev, [uname]: nextFollowing }));
    setSearchFollowingLoading(prev => ({ ...prev, [uname]: true }));
    setGlobalFollow(uname, nextFollowing);

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(uname)}/follow`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to update follow");
      setSearchFollowingMap(prev => ({ ...prev, [uname]: Boolean(data.following) }));
      setGlobalFollow(uname, Boolean(data.following));
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (err) {
      setSearchFollowingMap(prev => ({ ...prev, [uname]: isCurrentlyFollowing }));
      setGlobalFollow(uname, isCurrentlyFollowing);
      showToast(err.message || "Failed to update follow", "error");
    } finally {
      setSearchFollowingLoading(prev => ({ ...prev, [uname]: false }));
    }
  };

  // 🟢 Prepend newly uploaded background posts immediately into Community feed without reload
  useEffect(() => {
    const onCreatorPostCreated = (ev) => {
      const newVideo = ev?.detail?.video;
      if (!newVideo?.message_id) return;
      setCommunityFeed((prev) => {
        if (prev.some((v) => String(v.message_id) === String(newVideo.message_id))) return prev;
        return [newVideo, ...prev];
      });
      setCommunityCount((prev) => prev + 1);
    };
    window.addEventListener("creatorPostCreated", onCreatorPostCreated);
    return () => window.removeEventListener("creatorPostCreated", onCreatorPostCreated);
  }, []);

  // 🟢 INITIAL FEED LOADS
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      if (activeTab === "following") {
        loadFollowingFeed(1, false);
        loadForYouFeed(false, selectedCategory, 1, feedModeRef.current);
        loadCommunityFeed(1, false, "", true);
      } else {
        loadForYouFeed(false, selectedCategory, 1, feedModeRef.current);
        loadCommunityFeed(1, false);
      }
      return;
    }
  }, [activeTab, loadFollowingFeed, loadForYouFeed, loadCommunityFeed, selectedCategory]);

  // 🟢 Keep initial load smart when switching into Following, Community, or For You without wiping already-loaded feeds
  const wasActiveRef = useRef(isActive);
  useEffect(() => {
    if (isActive && !wasActiveRef.current) {
      if (activeTab === "following" && followingFeed.length === 0 && !followingLoading) {
        loadFollowingFeed(1, false);
      } else if (activeTab === "community" && communityFeed.length === 0 && !communityLoading) {
        loadCommunityFeed(1, false);
      } else if (activeTab === "for_you" && forYouFeed.length === 0 && !forYouLoading) {
        loadForYouFeed(false, selectedCategory, 1, feedModeRef.current || "for_you");
      }
    }
    wasActiveRef.current = isActive;
  }, [
    isActive,
    activeTab,
    selectedCategory,
    loadForYouFeed,
    loadFollowingFeed,
    loadCommunityFeed,
    forYouFeed.length,
    followingFeed.length,
    communityFeed.length,
    forYouLoading,
    followingLoading,
    communityLoading
  ]);

  // 🟢 AUTO-SEARCH DEBOUNCE
  useEffect(() => {
    if (isFirstMount.current) return;

    if (!searchQuery.trim()) {
      setSearchFeed([]);
      setSearchCreators([]);
      setSearchSubTab("all");
      return;
    }

    const delayDebounceFn = setTimeout(() => {
      setSearchPage(1);
      setHasMoreSearch(true);
      loadSearchFeed(1, false, searchSubTab);
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery, searchSubTab]);

  // 🟢 TAB SWITCHING HANDLER
  const handleTabSwitch = (tab) => {
    hasExplicitExploreTabRef.current = true;
    if (tab === activeTab) {
      subTabScrollRef.current[tab] = 0;
      scrollPositionRef.current = 0;
      setScrollY(0, true);
      if (tab === "for_you") {
        setFeedMode("for_you");
        feedModeRef.current = "for_you";
        forYouPageRef.current = 1;
        setForYouPage(1);
        setHasMoreForYou(true);
        loadForYouFeed(false, selectedCategory, 1, "for_you");
      } else if (tab === "following") {
        setFollowingPage(1);
        setHasMoreFollowing(true);
        loadFollowingFeed(1, false);
      } else if (tab === "community") {
        loadCommunityFeed(1, false);
      }
      return;
    }
    if (!isBackgroundScrollLocked()) {
      subTabScrollRef.current[activeTab] = getScrollY();
    }
    const prevIdx = EXPLORE_TABS.indexOf(activeTab);
    const nextIdx = EXPLORE_TABS.indexOf(tab);
    if (prevIdx !== -1 && nextIdx !== -1 && nextIdx !== prevIdx) {
      setTabSlideDir(nextIdx > prevIdx ? "forward" : "backward");
    }
    const nextY = subTabScrollRef.current[tab] || 0;
    scrollPositionRef.current = nextY;
    activeSubTabRef.current = tab;
    setActiveTab(tab);
    trackEvent("feed_mode_switch", { target_type: "feed", target_id: tab, category: tab, metadata: { surface: "explore" } });
    requestAnimationFrame(() => {
      setScrollY(nextY);
      setTimeout(() => {
        if (Math.abs(getScrollY() - nextY) > 8) {
          setScrollY(nextY);
        }
      }, 45);
    });
    if (tab === "following") {
      loadFollowingFeed(1, false);
    }
    if (tab === "community" && communityFeed.length === 0 && !communityLoading) {
      loadCommunityFeed(1, false);
    }
    if (tab === "for_you" && forYouFeed.length === 0 && !forYouLoading) {
      setFeedMode("for_you");
      feedModeRef.current = "for_you";
      forYouPageRef.current = 1;
      setForYouPage(1);
      setHasMoreForYou(true);
      loadForYouFeed(false, selectedCategory, 1, "for_you");
    }
  };

  // 🟢 Reselecting Explore in bottom navigation scrolls to top and refreshes personalized feed
  useEffect(() => {
    const handleReselect = (e) => {
      if (e.detail === "explore") {
        subTabScrollRef.current[activeTab] = 0;
        scrollPositionRef.current = 0;
        setScrollY(0, true);
        if (activeTab === "for_you") {
          setFeedMode("for_you");
          feedModeRef.current = "for_you";
          forYouPageRef.current = 1;
          setForYouPage(1);
          setHasMoreForYou(true);
          loadForYouFeed(false, selectedCategory, 1, "for_you");
        } else if (activeTab === "following") {
          loadFollowingFeed(1, false);
        } else if (activeTab === "community") {
          loadCommunityFeed(1, false);
        }
      }
    };
    window.addEventListener("tabReselected", handleReselect);
    return () => window.removeEventListener("tabReselected", handleReselect);
  }, [activeTab, loadForYouFeed, loadFollowingFeed, loadCommunityFeed, selectedCategory, setScrollY]);

  const handleTabSwitchRef = useRef(null);
  handleTabSwitchRef.current = handleTabSwitch;

  useEffect(() => {
    const handleExploreNavigate = (e) => {
      const { exploreTab, category, searchQuery: nextSearch } = e?.detail || {};
      if (typeof nextSearch === "string") {
        setSearchQuery(nextSearch);
        setSearchSubTab("all");
        setSearchPage(1);
        setHasMoreSearch(true);
        loadSearchFeed(1, false, "all");
        setScrollY(0);
        return;
      }
      if (category !== undefined) {
        handleSelectCategory(category, { scrollToTop: !exploreTab || exploreTab === "for_you" });
      }
      if (exploreTab && ["for_you", "following", "community"].includes(exploreTab) && exploreTab !== activeTab) {
        handleTabSwitchRef.current?.(exploreTab);
      }
    };
    window.addEventListener("exploreNavigate", handleExploreNavigate);
    return () => window.removeEventListener("exploreNavigate", handleExploreNavigate);
  }, [activeTab, handleSelectCategory, loadSearchFeed, setScrollY]);

  // 🟢 INFINITE SCROLL OBSERVER
  const observer = useRef();
  const lastElementRef = useCallback(node => {
    const isSearching = Boolean(searchQuery.trim());
    if (isSearching) {
      if (searchLoading || searchLoadingMore) return;
    } else if (activeTab === "following") {
      if (followingLoading || followingLoadingMore || !hasMoreFollowing || isFetchingFollowingRef.current) return;
    } else if (activeTab === "community") {
      if (communityLoading || communityLoadingMore) return;
    } else {
      if (forYouLoading || forYouLoadingMore || !hasMoreForYou || isFetchingForYouRef.current) return;
    }
    
    if (observer.current) observer.current.disconnect();
    
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) {
        if (isSearching) {
          if (hasMoreSearch) loadSearchFeed(searchPage + 1, true);
        } else if (activeTab === "following") {
          if (hasMoreFollowing && !isFetchingFollowingRef.current) {
            loadFollowingFeed(followingPage + 1, true);
          }
        } else if (activeTab === "community") {
          if (hasMoreCommunity) loadCommunityFeed(communityPage + 1, true);
        } else {
          if (hasMoreForYou && !isFetchingForYouRef.current) {
            loadForYouFeed(true, selectedCategory);
          }
        }
      }
    }, {
      root: isDesktop ? scrollContainerRef.current : null,
      rootMargin: "1600px 0px",
      threshold: 0
    });
    if (node) observer.current.observe(node);
  }, [
    isDesktop,
    searchQuery, searchLoading, searchLoadingMore, hasMoreSearch, searchPage, loadSearchFeed,
    activeTab, followingLoading, followingLoadingMore, hasMoreFollowing, followingPage, loadFollowingFeed,
    communityLoading, communityLoadingMore, hasMoreCommunity, communityPage, loadCommunityFeed,
    forYouLoading, forYouLoadingMore, hasMoreForYou, loadForYouFeed, selectedCategory
  ]);

  // Action for empty community state
  const handleCommunityAction = () => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("upload", { intent: { type: "upload" } });
      return;
    }
    if (user?.is_creator || user?.role === "creator") {
      launchDirectVideoUpload();
    } else {
      window.dispatchEvent(new CustomEvent("openCreatorSetup"));
      if (onProfileClick) onProfileClick();
    }
  };

  const isSearching = Boolean(searchQuery.trim());
  const activeExploreTabIndex = Math.max(0, EXPLORE_TABS.indexOf(activeTab));

  const handleExploreSwipeProgress = useCallback(({ progress, phase, targetIndex }) => {
    const ind = exploreIndicatorRef.current;
    if (!ind) return;
    const curIdx = Math.max(0, EXPLORE_TABS.indexOf(activeSubTabRef.current));
    if (phase === "drag") {
      const clampedOffset = Math.max(0, Math.min(EXPLORE_TABS.length - 1, curIdx - progress));
      ind.style.transition = "none";
      ind.style.transform = `translate3d(${(clampedOffset * 100).toFixed(2)}%, 0, 0)`;
    } else if (phase === "cancel") {
      ind.style.transition = "transform 250ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${curIdx * 100}%, 0, 0)`;
    } else if (phase === "commit") {
      const nextIdx =
        typeof targetIndex === "number"
          ? targetIndex
          : Math.max(0, Math.min(EXPLORE_TABS.length - 1, curIdx + (progress < 0 ? 1 : -1)));
      ind.style.transition = "transform 265ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${nextIdx * 100}%, 0, 0)`;
    }
  }, []);

  const handleMobileExploreTabPress = useCallback((tab) => {
    const targetIdx = EXPLORE_TABS.indexOf(tab);
    if (!isDesktop && !isSearching && tab !== activeSubTabRef.current && targetIdx !== -1 && explorePagerRef.current) {
      explorePagerRef.current.slideTo(targetIdx);
      return;
    }
    handleTabSwitchRef.current?.(tab);
  }, [isDesktop, isSearching]);

  useSwipeBack({
    ref: mobileExploreWrapRef,
    enabled: !isDesktop && isActive && !isAnyModalOpen && isSearching,
    onBack: handleExitSearch
  });

  // 🟢 COMMON TIMELINE FEED CONTENT (Shared between mobile side-by-side panes and desktop feed)
  const renderTimelineContent = (targetTab = activeTab, { isAdjacent = false } = {}) => {
    const paneModalLocked = Boolean(isAnyModalOpen || isAdjacent);
    const savedPaneY = subTabScrollRef.current[targetTab] || 0;
    const peekLimit = savedPaneY > 200 ? 16 : 6;

    // 1. Search Results View
    if (isSearching && !isAdjacent) {
      if (searchLoading && searchFeed.length === 0) {
        return [...Array(5)].map((_, i) => (
          <div key={i} style={postStyle}>
            <div style={avatarColumnStyle}><div style={skeletonAvatar} /></div>
            <div style={contentColumnStyle}>
              <div style={skeletonTextBase} />
              <div style={{ ...skeletonTextBase, width: "80%", marginTop: "6px", marginBottom: "12px" }} />
              <div style={skeletonVideo} />
            </div>
          </div>
        ));
      }

      const hasCreators = searchCreators.length > 0;
      const hasVideos = searchFeed.length > 0;

      // When subTab is "creators"
      if (searchSubTab === "creators") {
        if (!hasCreators) {
          return (
            <div style={{ padding: "60px 20px", textAlign: "center", color: "#71767b" }}>
              <Users size={40} color="#333" style={{ marginBottom: "12px" }} />
              <p style={{ margin: 0, fontSize: "16px", fontWeight: "600", color: "#ccc" }}>No accounts found</p>
              <p style={{ margin: "6px 0 0 0", fontSize: "13px" }}>No users or creators matched "{searchQuery}". Try searching for another name or handle.</p>
            </div>
          );
        }
        return (
          <div style={{ width: "100%" }}>
            {searchCreators.map(creator => (
              <SearchCreatorCard
                key={creator.username}
                creator={creator}
                onCreatorClick={onCreatorClick}
                onFollowToggle={handleSearchCreatorFollow}
                isFollowing={searchFollowingMap[creator.username] !== undefined ? searchFollowingMap[creator.username] : creator.is_following}
                isLoadingFollow={Boolean(searchFollowingLoading[creator.username])}
              />
            ))}
          </div>
        );
      }

      // When subTab is "videos"
      if (searchSubTab === "videos") {
        if (!hasVideos) {
          return (
            <div style={{ padding: "60px 20px", textAlign: "center", color: "#71767b" }}>
              <Film size={40} color="#333" style={{ marginBottom: "12px" }} />
              <p style={{ margin: 0, fontSize: "16px", fontWeight: "600", color: "#ccc" }}>No videos found</p>
              <p style={{ margin: "6px 0 0 0", fontSize: "13px" }}>No videos found for "{searchQuery}". Try a different keyword.</p>
            </div>
          );
        }
        return searchFeed.map((video, idx) => (
          <FeedPost 
            key={`search-${video.message_id || video.id}-${idx}`}
            video={video}
            isLast={searchFeed.length === idx + 1}
            lastElementRef={lastElementRef}
            onVideoClick={handleFeedVideoClick}
            onCommentClick={handleCommentClick} 
            isAnyModalOpen={isAnyModalOpen} 
            onCreatorClick={onCreatorClick}
            onReportClick={handleOpenReport}
            onOptionsClick={handleOpenOptions}
            user={user}
          />
        ));
      }

      // Default subTab: "all"
      if (!hasCreators && !hasVideos) {
        return (
          <div style={{ padding: "60px 20px", textAlign: "center", color: "#71767b" }}>
            <Search size={40} color="#333" style={{ marginBottom: "12px" }} />
            <p style={{ margin: 0, fontSize: "16px", fontWeight: "600", color: "#ccc" }}>No results found</p>
            <p style={{ margin: "6px 0 0 0", fontSize: "13px" }}>No accounts or videos found for "{searchQuery}". Try a different keyword, handle, or category.</p>
          </div>
        );
      }

      return (
        <div>
          {hasCreators && (
            <div style={{ marginBottom: "8px" }}>
              <InstagramSuggestedCreators 
                creators={searchCreators}
                onCreatorClick={(uname) => {
                  trackEvent("search_result_click", {
                    event_category: "discovery",
                    target_type: "creator",
                    target_id: String(uname || ""),
                    metadata: { query: searchQuery.trim().slice(0, 120), surface: "explore_search" },
                  });
                  if (onCreatorClick) onCreatorClick(uname);
                }}
                onSeeAll={searchCreators.length > 3 ? () => {
                  setSearchSubTab("creators");
                  loadSearchFeed(1, false, "creators");
                } : null}
                hideSeeAll={searchCreators.length <= 3}
                hideDismiss={true}
                title={`People (${searchCreators.length})`}
                style={{
                  background: "var(--bg-color, #0a0b0d)",
                  borderTop: "none",
                  borderBottom: "none",
                  padding: "10px 8px 12px 8px",
                  margin: 0
                }}
              />
            </div>
          )}

          {hasVideos && (
            <div>
              {hasCreators && (
                <div style={{ 
                  padding: "12px 16px 8px 16px", 
                  fontSize: "13px", 
                  fontWeight: "700", 
                  color: "#8e8e8e", 
                  textTransform: "uppercase", 
                  letterSpacing: "0.5px" 
                }}>
                  Videos
                </div>
              )}
              {searchFeed.map((video, idx) => (
                <FeedPost 
                  key={`search-${video.message_id || video.id}-${idx}`}
                  video={video}
                  isLast={searchFeed.length === idx + 1}
                  lastElementRef={lastElementRef}
                  onVideoClick={handleFeedVideoClick}
                  onCommentClick={handleCommentClick} 
                  isAnyModalOpen={isAnyModalOpen} 
                  onCreatorClick={onCreatorClick}
                  onReportClick={handleOpenReport}
                  onOptionsClick={handleOpenOptions}
                  user={user}
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    // 2. Following Tab View (Creators the user follows or subscribes to)
    if (targetTab === "following") {
      if (followingLoading && followingFeed.length === 0) {
        return [...Array(isAdjacent ? 3 : 5)].map((_, i) => (
          <div key={i} style={postStyle}>
            <div style={avatarColumnStyle}><div style={skeletonAvatar} /></div>
            <div style={contentColumnStyle}>
              <div style={skeletonTextBase} />
              <div style={{ ...skeletonTextBase, width: "80%", marginTop: "6px", marginBottom: "12px" }} />
              <div style={skeletonVideo} />
            </div>
          </div>
        ));
      }
      if (followingRequiresAuth || !localStorage.getItem("token")) {
        return (
          <div>
            <ActiveStoriesBar user={user} isDesktop={isDesktop} />
            <div style={communityEmptyWrapper}>
              <div style={communityEmptyIconBox}>
                <Users size={30} color="#d4d4d8" />
              </div>
              <h3 style={communityEmptyTitle}>Sign in for your Following feed</h3>
              <p style={communityEmptySubtitle}>
                Follow your favorite creators so their latest drops appear in one chronological timeline.
              </p>
              <button
                type="button"
                onClick={() => promptLogin("follow")}
                style={communityEmptyActionBtn}
              >
                <span>Log In to See Following</span>
              </button>
            </div>
            {featuredCreators.length > 0 && (
              <InstagramSuggestedCreators
                creators={featuredCreators.slice(0, 8)}
                onCreatorClick={onCreatorClick}
                onSeeAll={handleOpenDiscover}
                user={user}
              />
            )}
          </div>
        );
      }
      if (followingFeed.length === 0) {
        return (
          <div>
            <ActiveStoriesBar user={user} isDesktop={isDesktop} />
            <div style={communityEmptyWrapper}>
              <div style={communityEmptyIconBox}>
                <Users size={30} color="#d4d4d8" />
              </div>
              <h3 style={communityEmptyTitle}>Your Following feed is quiet</h3>
              <p style={communityEmptySubtitle}>
                Follow or subscribe to creators below to see their newest videos right here.
              </p>
            </div>
            {featuredCreators.length > 0 && (
              <InstagramSuggestedCreators
                creators={featuredCreators.slice(0, 12)}
                onCreatorClick={onCreatorClick}
                onSeeAll={handleOpenDiscover}
                user={user}
              />
            )}
          </div>
        );
      }
      const visibleFollowing = isAdjacent ? followingFeed.slice(0, peekLimit) : followingFeed;
      return (
        <div>
          <ActiveStoriesBar user={user} isDesktop={isDesktop} />
          {visibleFollowing.map((video, idx) => (
            <FeedPost
              key={`follow-${video.message_id || video.id}-${idx}`}
              video={video}
              isLast={!isAdjacent && visibleFollowing.length === idx + 1}
              lastElementRef={isAdjacent ? undefined : lastElementRef}
              onVideoClick={handleFeedVideoClick}
              onCommentClick={handleCommentClick}
              isAnyModalOpen={paneModalLocked}
              onCreatorClick={onCreatorClick}
              onReportClick={handleOpenReport}
              onOptionsClick={handleOpenOptions}
              user={user}
            />
          ))}
        </div>
      );
    }

    // 3. Community Tab View (Web creator uploads only)
    if (targetTab === "community") {
      if (communityLoading && communityFeed.length === 0) {
        return [...Array(isAdjacent ? 3 : 5)].map((_, i) => (
          <div key={i} style={postStyle}>
            <div style={avatarColumnStyle}><div style={skeletonAvatar} /></div>
            <div style={contentColumnStyle}>
              <div style={skeletonTextBase} />
              <div style={{ ...skeletonTextBase, width: "80%", marginTop: "6px", marginBottom: "12px" }} />
              <div style={skeletonVideo} />
            </div>
          </div>
        ));
      }
      if (communityFeed.length === 0) {
        return (
          <div style={communityEmptyWrapper}>
            <div style={communityEmptyIconBox}>
              <Users size={32} color="#d4d4d8" />
            </div>
            <h3 style={communityEmptyTitle}>Creator Community</h3>
            <p style={communityEmptySubtitle}>
              Exclusive videos, drops, and stories posted directly by verified web creators.
            </p>
            <div style={communityNoticeCard}>
              <Sparkles size={18} color="#d1d5db" strokeWidth={1.65} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: "13px", color: "#d1d5db", lineHeight: "1.45" }}>
                All content published by verified web creators appears exclusively here in the Community tab.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCommunityAction}
              style={communityEmptyActionBtn}
            >
              {user?.is_creator || user?.role === "creator" ? (
                <>
                  <Film size={16} />
                  <span>Publish First Video</span>
                </>
              ) : user ? (
                <>
                  <Sparkles size={16} />
                  <span>Become a Web Creator</span>
                </>
              ) : (
                <span>Log In to Post</span>
              )}
            </button>
          </div>
        );
      }
      const visibleCommunity = isAdjacent ? communityFeed.slice(0, peekLimit) : communityFeed;
      return visibleCommunity.map((video, idx) => (
        <FeedPost 
          key={`comm-${video.message_id || video.id}-${idx}`}
          video={video}
          isLast={!isAdjacent && visibleCommunity.length === idx + 1}
          lastElementRef={isAdjacent ? undefined : lastElementRef}
          onVideoClick={handleFeedVideoClick}
          onCommentClick={handleCommentClick} 
          isAnyModalOpen={paneModalLocked} 
          onCreatorClick={onCreatorClick}
          onReportClick={handleOpenReport}
          onOptionsClick={handleOpenOptions}
          user={user}
        />
      ));
    }

    // 4. For You Tab View (Platform content & Suggested Creators)
    if (forYouLoading && forYouFeed.length === 0) {
      return [...Array(isAdjacent ? 3 : 5)].map((_, i) => (
        <div key={i} style={postStyle}>
          <div style={avatarColumnStyle}><div style={skeletonAvatar} /></div>
          <div style={contentColumnStyle}>
            <div style={skeletonTextBase} />
            <div style={{ ...skeletonTextBase, width: "80%", marginTop: "6px", marginBottom: "12px" }} />
            <div style={skeletonVideo} />
          </div>
        </div>
      ));
    }
    if (forYouFeed.length === 0) {
      return (
        <div style={{ padding: "50px 20px", textAlign: "center", color: "#71767b" }}>
          No videos available in {selectedCategory ? `#${selectedCategory}` : "For You"}.
        </div>
      );
    }
    const visibleForYou = isAdjacent ? forYouFeed.slice(0, peekLimit) : forYouFeed;
    return (
      <div>
        {!selectedCategory && <ActiveStoriesBar user={user} isDesktop={isDesktop} />}
        {visibleForYou.map((video, idx) => {
          const isLast = !isAdjacent && visibleForYou.length === idx + 1;
          const isFirstSuggestedSpot = featuredCreators.length > 0 && !selectedCategory && (
            (idx === suggestedIndex) ||
            (idx === visibleForYou.length - 1 && visibleForYou.length <= suggestedIndex)
          );
          const isSecondSuggestedSpot = !isAdjacent && featuredCreators.length > 8 && !selectedCategory && (
            visibleForYou.length > 15 && idx === suggestedIndex + 14
          );

          return (
            <React.Fragment key={`for-you-${video.message_id || video.id}-${idx}`}>
              <FeedPost 
                video={video}
                isLast={isLast}
                hideBottomBorder={isFirstSuggestedSpot || isSecondSuggestedSpot}
                lastElementRef={isAdjacent ? undefined : lastElementRef}
                onVideoClick={handleFeedVideoClick}
                onCommentClick={handleCommentClick} 
                isAnyModalOpen={paneModalLocked} 
                onCreatorClick={onCreatorClick}
                onReportClick={handleOpenReport}
                onOptionsClick={handleOpenOptions}
                user={user}
              />

              {isFirstSuggestedSpot && (
                <InstagramSuggestedCreators 
                  creators={featuredCreators.slice(0, 8)}
                  onCreatorClick={onCreatorClick}
                  onSeeAll={handleOpenDiscover}
                  user={user}
                />
              )}

              {isSecondSuggestedSpot && (
                <InstagramSuggestedCreators 
                  creators={featuredCreators.slice(8, 16)}
                  onCreatorClick={onCreatorClick}
                  onSeeAll={handleOpenDiscover}
                  user={user}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  return (
    <div style={isDesktop ? {
      background: "var(--bg-color)",
      height: "100vh",
      overflow: "hidden",
      position: "relative"
    } : {
      background: "var(--bg-color)",
      minHeight: "100svh",
      position: "relative"
    }}>
      
      {/* 🟢 MOBILE VIEW (< 1024px) */}
      {!isDesktop && (
        <div style={{ minHeight: "100svh", display: "flex", flexDirection: "column", position: "relative", overflowX: "clip" }}>
          {/* Mobile AppHeader / Active Search Header + Two Tabs Overlay */}
          <div
            ref={mobileHeaderRef}
            style={{
              position: "fixed",
              top: 0, left: 0, right: 0,
              zIndex: 1000,
              willChange: "transform",
              transition: "transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)",
              transform: isMobileHeaderHiddenRef.current ? "translate3d(0, -100%, 0)" : "translate3d(0, 0, 0)",
              pointerEvents: isMobileHeaderHiddenRef.current ? "none" : "auto",
              background: "var(--bg-color, #09090b)"
            }}
          >
            {/* AppHeader is kept in tree for portal search modal */}
            <div style={{ display: isSearching ? "none" : "block" }}>
              <AppHeader 
                tab="explore"
                isDesktop={false} 
                searchTerm={headerSearchTerm} 
                setSearchTerm={setHeaderSearchTerm} 
                user={user} 
                onProfileClick={onProfileClick} 
                onVideoClick={handleFeedVideoClick}
                onCreatorClick={onCreatorClick}
              />
            </div>

            {/* When in Active Search Mode: Show Mobile Active Search Bar Header */}
            {isSearching && (
              <div style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                padding: "8px 14px",
                background: "var(--bg-color, #0a0a0a)",
                borderBottom: "1px solid #262626",
                minHeight: "50px",
                boxSizing: "border-box"
              }}>
                <button
                  type="button"
                  onClick={handleExitSearch}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#d4d4d8",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: "48px",
                    minHeight: "48px",
                    width: "48px",
                    height: "48px",
                    padding: 0,
                    margin: "0 0 0 -8px",
                    borderRadius: "50%",
                    flexShrink: 0,
                    WebkitTapHighlightColor: "transparent"
                  }}
                  title="Back to Explore"
                  aria-label="Back to Explore"
                >
                  <ArrowLeft size={28} strokeWidth={2.7} color="#f4f4f5" />
                </button>

                <div
                  onClick={() => window.dispatchEvent(new CustomEvent("openSearchModal"))}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    display: "flex",
                    alignItems: "center",
                    background: "#1c1c1e",
                    borderRadius: "20px",
                    padding: "6px 12px",
                    border: "1px solid #333333",
                    cursor: "pointer",
                    gap: "8px"
                  }}
                >
                  <Search size={19} color="#8e8e8e" style={{ flexShrink: 0 }} />
                  <span style={{
                    color: "#d4d4d8",
                    fontSize: "14px",
                    fontWeight: "600",
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                  }}>
                    {searchQuery}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExitSearch();
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#8e8e8e",
                      cursor: "pointer",
                      width: "36px",
                      height: "36px",
                      padding: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                    title="Clear search"
                    aria-label="Clear search"
                  >
                    <X size={20} />
                  </button>
                </div>

                <button 
                  type="button"
                  onClick={onProfileClick} 
                  style={{ background: "none", border: "none", cursor: "pointer", minWidth: "40px", minHeight: "40px", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, flexShrink: 0 }}
                >
                  {user?.id || user?.email ? (
                    <img 
                      src={resolveAvatar(user.avatar_url, user.display_name || user.username, user.id || user.username)} 
                      alt="P" 
                      style={{ width: "36px", height: "36px", borderRadius: "50%", border: "2px solid rgba(255, 255, 255, 0.2)", objectFit: "cover" }} 
                      onError={(e) => handleAvatarError(e, user.display_name || user.username, user.id || user.username)}
                    />
                  ) : (
                    <div style={{ background: "#c4c4c8", color: "#09090b", padding: "5px 10px", borderRadius: "18px", fontSize: "11px", fontWeight: "800" }}>
                      LOGIN
                    </div>
                  )}
                </button>
              </div>
            )}

            {/* Mobile Explore Tabs / Search Subtabs */}
            {isSearching ? (
              <div style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                background: "var(--bg-color, #0a0a0a)",
                borderBottom: "1px solid #2f3336",
                overflowX: "auto",
                WebkitOverflowScrolling: "touch"
              }}>
                {[
                  { key: "all", label: "Top" },
                  { key: "creators", label: `People (${searchCreators.length})` },
                  { key: "videos", label: `Videos (${searchFeed.length})` }
                ].map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setSearchSubTab(tab.key);
                      loadSearchFeed(1, false, tab.key);
                    }}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "18px",
                      fontSize: "12.5px",
                      fontWeight: searchSubTab === tab.key ? "700" : "500",
                      background: searchSubTab === tab.key ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.05)",
                      color: searchSubTab === tab.key ? "#f4f4f5" : "#71767b",
                      border: "none",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                      transition: "all 0.15s ease"
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            ) : (
              <div style={exploreTabsNavWrapper}>
                <div style={{ ...exploreTabsNavInner, position: "relative" }}>
                  <button
                    type="button"
                    onClick={() => handleMobileExploreTabPress("for_you")}
                    style={exploreTabBtnStyle}
                  >
                    <span style={{
                      fontSize: "14px",
                      fontWeight: activeTab === "for_you" ? "600" : "500",
                      color: activeTab === "for_you" ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                      letterSpacing: "0.015em",
                      transition: "color 0.2s ease, font-weight 0.15s ease"
                    }}>
                      For You
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleMobileExploreTabPress("following")}
                    style={exploreTabBtnStyle}
                  >
                    <span style={{
                      fontSize: "14px",
                      fontWeight: activeTab === "following" ? "600" : "500",
                      color: activeTab === "following" ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                      letterSpacing: "0.015em",
                      transition: "color 0.2s ease, font-weight 0.15s ease"
                    }}>
                      Following
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleMobileExploreTabPress("community")}
                    style={exploreTabBtnStyle}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{
                        fontSize: "14px",
                        fontWeight: activeTab === "community" ? "600" : "500",
                        color: activeTab === "community" ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                        letterSpacing: "0.015em",
                        transition: "color 0.2s ease, font-weight 0.15s ease"
                      }}>
                        Community
                      </span>
                      {communityCount > 0 && (
                        <span style={communityCountPillStyle}>
                          {communityCount}
                        </span>
                      )}
                    </div>
                  </button>

                  <div
                    ref={exploreIndicatorRef}
                    style={{
                      position: "absolute",
                      bottom: 0,
                      left: 0,
                      width: `${100 / EXPLORE_TABS.length}%`,
                      display: "flex",
                      justifyContent: "center",
                      pointerEvents: "none",
                      transform: `translate3d(${activeExploreTabIndex * 100}%, 0, 0)`,
                      transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
                      willChange: "transform"
                    }}
                  >
                    <div style={{ ...exploreTabActivePillStyle, position: "static" }} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Scrollable Timeline */}
          <div 
            ref={mobileExploreWrapRef}
            style={{
              paddingTop: "94px",
              paddingBottom: "80px"
            }}
          >
            <PullToRefresh 
              scrollRef={null}
              useWindowScroll={true}
              onRefresh={async () => {
                if (isSearching) {
                  setSearchPage(1);
                  setHasMoreSearch(true);
                  await loadSearchFeed(1, false);
                } else if (activeTab === "following") {
                  setFollowingPage(1);
                  setHasMoreFollowing(true);
                  await loadFollowingFeed(1, false);
                } else if (activeTab === "community") {
                  setCommunityPage(1);
                  setHasMoreCommunity(true);
                  await loadCommunityFeed(1, false);
                } else {
                  setFeedMode("for_you");
                  feedModeRef.current = "for_you";
                  forYouPageRef.current = 1;
                  setForYouPage(1);
                  setHasMoreForYou(true);
                  setSuggestedIndex(Math.floor(Math.random() * 4) + 2);
                  fetchFeaturedCreators();
                  await loadForYouFeed(false, selectedCategory, 1, "for_you");
                }
              }}
            >
              {isSearching ? (
                <div style={{ overflowX: "clip", width: "100%" }}>
                  <div
                    key="explore-search"
                    className="nhm-sub-forward-in"
                    style={feedWrapper}
                  >
                    {renderTimelineContent(activeTab)}

                    {searchLoadingMore && (
                      <div style={{ padding: "12px 16px 24px", display: "flex", flexDirection: "column", gap: "12px" }}>
                        <div style={{ height: "180px", borderRadius: "14px", background: "#18181b", animation: "skeleton-loading 1.4s ease-in-out infinite" }} />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <SwipeTabPager
                  ref={explorePagerRef}
                  gestureTargetRef={mobileExploreWrapRef}
                  stickyAnchorRef={mobileHeaderRef}
                  stickyTopOffset={90}
                  activeIndex={activeExploreTabIndex}
                  count={EXPLORE_TABS.length}
                  enabled={!isDesktop && isActive && !isAnyModalOpen && !isSearching}
                  getPaneScrollY={(idx) => subTabScrollRef.current[EXPLORE_TABS[idx]] || 0}
                  onDragProgress={handleExploreSwipeProgress}
                  onChange={(nextIndex, dir) => {
                    const nextTab = EXPLORE_TABS[nextIndex];
                    if (!nextTab) return;
                    setTabSlideDir(dir);
                    handleTabSwitchRef.current?.(nextTab);
                  }}
                  renderPane={(paneIdx, { isActive: isPaneActive, isAdjacent }) => {
                    const paneTab = EXPLORE_TABS[paneIdx];
                    const paneLoadingMore =
                      isPaneActive &&
                      (paneTab === "following"
                        ? followingLoadingMore
                        : paneTab === "community"
                          ? communityLoadingMore
                          : forYouLoadingMore);
                    return (
                      <div style={feedWrapper}>
                        {renderTimelineContent(paneTab, { isAdjacent })}
                        {paneLoadingMore && (
                          <div style={{ padding: "12px 16px 24px", display: "flex", flexDirection: "column", gap: "12px" }}>
                            <div style={{ height: "180px", borderRadius: "14px", background: "#18181b", animation: "skeleton-loading 1.4s ease-in-out infinite" }} />
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
              )}
            </PullToRefresh>
          </div>

          {/* Mobile Community Creator Post FAB */}
          {activeTab === "community" && (user?.is_creator || user?.role === "creator") && (
            <button
              type="button"
              onClick={launchDirectVideoUpload}
              style={communityFabStyle}
              title="Post video to Community"
              aria-label="Post video to Community"
            >
              <Plus size={25} color="#d4d4d8" strokeWidth={2.5} />
              <span style={{ fontSize: "13px", fontWeight: "700", color: "#d4d4d8", marginLeft: "4px" }}>
                Post
              </span>
            </button>
          )}
        </div>
      )}

      {/* 🟢 DESKTOP VIEW (>= 1024px: 3 Columns like X/Twitter) */}
      {isDesktop && (
        <div style={desktopContainerStyle}>
          <div style={desktopInnerWrapperStyle}>
            {/* 1. LEFT SIDEBAR: Menus and Categories */}
            <DesktopLeftSidebar
              user={user}
              activeTab={activeTab}
              onTabSwitch={handleTabSwitch}
              communityCount={communityCount}
              selectedCategory={selectedCategory}
              onSelectCategory={handleSelectCategory}
              onNavigateHome={() => onNavigateTab ? onNavigateTab("home") : (window.location.href = "/?tab=home")}
              onProfileClick={onProfileClick}
              onOpenDiscover={handleOpenDiscover}
              onPostClick={handleCommunityAction}
            />

            {/* 2. MIDDLE COLUMN: Main Feed */}
            <div 
              ref={isDesktop ? scrollContainerRef : null}
              data-desktop-middle-pane="true"
              style={{
                ...desktopCenterRailStyle,
                paddingBottom: "80px"
              }}
              className="custom-scrollbar"
            >
              {/* Desktop Sticky Header */}
              <div style={{
                ...desktopHeaderStickyStyle,
                transform: shouldHideUI ? "translateY(-100%)" : "translateY(0)",
                opacity: shouldHideUI ? 0 : 1,
                pointerEvents: shouldHideUI ? "none" : "auto",
                transition: "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease"
              }}>
                <div style={desktopHeaderTopStyle}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={desktopHeaderTitleStyle}>
                      {selectedCategory ? `Explore · #${selectedCategory.toUpperCase()}` : "Explore"}
                    </span>
                    {selectedCategory && (
                      <button
                        type="button"
                        onClick={() => handleSelectCategory(selectedCategory)}
                        style={categoryFilterTagStyle}
                        title="Clear category filter"
                      >
                        <span>#{selectedCategory}</span>
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      if (activeTab === "following") {
                        setFollowingPage(1);
                        setHasMoreFollowing(true);
                        await loadFollowingFeed(1, false);
                      } else if (activeTab === "community") {
                        setCommunityPage(1);
                        setHasMoreCommunity(true);
                        await loadCommunityFeed(1, false);
                      } else {
                        setFeedMode("for_you");
                        feedModeRef.current = "for_you";
                        forYouPageRef.current = 1;
                        setForYouPage(1);
                        setHasMoreForYou(true);
                        await loadForYouFeed(false, selectedCategory, 1, "for_you");
                      }
                      fetchHighlights();
                    }}
                    style={desktopRefreshBtnStyle}
                    title="Refresh Feed"
                  >
                    <RefreshCw size={20} />
                  </button>
                </div>

                {/* Explore Tabs (For You / Following / Community) */}
                {!isSearching && (
                  <div style={{ ...desktopTabsNavInner, position: "relative" }}>
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectCategory(null);
                        handleTabSwitch("for_you");
                      }}
                      style={desktopTabBtnStyle}
                    >
                      <span style={{
                        fontSize: "14.5px",
                        fontWeight: activeTab === "for_you" ? "600" : "500",
                        color: activeTab === "for_you" ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                        transition: "color 0.2s ease"
                      }}>
                        For You
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (selectedCategory) handleSelectCategory(null, { scrollToTop: false });
                        handleTabSwitch("following");
                      }}
                      style={desktopTabBtnStyle}
                    >
                      <span style={{
                        fontSize: "14.5px",
                        fontWeight: activeTab === "following" ? "600" : "500",
                        color: activeTab === "following" ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                        transition: "color 0.2s ease"
                      }}>
                        Following
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (selectedCategory) handleSelectCategory(null, { scrollToTop: false });
                        handleTabSwitch("community");
                      }}
                      style={desktopTabBtnStyle}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{
                          fontSize: "14.5px",
                          fontWeight: activeTab === "community" ? "600" : "500",
                          color: activeTab === "community" ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                          transition: "color 0.2s ease"
                        }}>
                          Community
                        </span>
                        {communityCount > 0 && (
                          <span style={communityCountPillStyle}>
                            {communityCount}
                          </span>
                        )}
                      </div>
                    </button>

                    <div
                      style={{
                        position: "absolute",
                        bottom: 0,
                        left: 0,
                        width: `${100 / EXPLORE_TABS.length}%`,
                        display: "flex",
                        justifyContent: "center",
                        pointerEvents: "none",
                        transform: `translate3d(${activeExploreTabIndex * 100}%, 0, 0)`,
                        transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
                        willChange: "transform"
                      }}
                    >
                      <div style={{ ...desktopTabActivePillStyle, position: "static" }} />
                    </div>
                  </div>
                )}

                {isSearching && (
                  <div style={{
                    padding: "14px 16px",
                    borderBottom: "1px solid #2f3336",
                    background: "rgba(0, 0, 0, 0.4)",
                    backdropFilter: "blur(10px)"
                  }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
                      <span style={{ fontSize: "15px", color: "#e7e9ea" }}>
                        Results for "<strong>{searchQuery}</strong>"
                      </span>
                      <button
                        type="button"
                        onClick={handleExitSearch}
                        style={desktopSearchClearBtn}
                      >
                        Clear
                      </button>
                    </div>

                    {/* Sub-tab pills */}
                    <div style={{ display: "flex", gap: "8px" }}>
                      {[
                        { key: "all", label: "Top / All" },
                        { key: "creators", label: `People (${searchCreators.length})` },
                        { key: "videos", label: `Videos (${searchFeed.length})` }
                      ].map(tab => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => {
                            setSearchSubTab(tab.key);
                            loadSearchFeed(1, false, tab.key);
                          }}
                          style={{
                            padding: "6px 14px",
                            borderRadius: "20px",
                            fontSize: "13px",
                            fontWeight: searchSubTab === tab.key ? "700" : "500",
                            background: searchSubTab === tab.key ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.05)",
                            color: searchSubTab === tab.key ? "#f4f4f5" : "#71767b",
                            border: "none",
                            cursor: "pointer",
                            transition: "all 0.15s ease"
                          }}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Main timeline content */}
              <div style={{ flex: 1, overflowX: "clip" }}>
                <div
                  key={isSearching ? "explore-search-desktop" : `explore-tab-desktop-${activeTab}`}
                  className={
                    isSearching
                      ? "nhm-sub-forward-in"
                      : tabSlideDir === "forward"
                        ? "nhm-sub-forward-in"
                        : tabSlideDir === "backward"
                          ? "nhm-sub-backward-in"
                          : ""
                  }
                >
                  {renderTimelineContent()}

                  {/* Subtle skeleton continuation (only visible if user outruns 1600px lookahead) */}
                  {(isSearching ? searchLoadingMore : (activeTab === "following" ? followingLoadingMore : activeTab === "community" ? communityLoadingMore : forYouLoadingMore)) && (
                    <div style={{ padding: "12px 16px 24px" }}>
                      <div style={{ height: "220px", borderRadius: "14px", background: "#18181b", animation: "skeleton-loading 1.4s ease-in-out infinite" }} />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 3. RIGHT SIDEBAR: Highlights & Trends */}
            <DesktopRightSidebar
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              onSearchSubmit={handleSearchSubmit}
              onClear={handleExitSearch}
              onSelectTopic={(catId) => handleSelectCategory(catId)}
              highlights={highlightVideos}
              highlightsLoading={highlightLoading}
              onRefreshHighlights={fetchHighlights}
              featuredCreators={featuredCreators}
              onCreatorClick={onCreatorClick}
              onVideoClick={onVideoClick}
              onOpenDiscover={handleOpenDiscover}
              user={user}
            />
          </div>
        </div>
      )}

      {/* 🌟 CREATOR CONTENT UPLOAD MODAL */}
      {showUploadModal && (
        <CreatorUploadModal 
          isOpen={showUploadModal}
          onClose={() => {
            setShowUploadModal(false);
            setPendingUploadFile(null);
          }}
          initialFile={pendingUploadFile}
          onSuccess={(newVideo) => {
            if (newVideo?.message_id) {
              setCommunityFeed((prev) => {
                if (prev.some((v) => String(v.message_id) === String(newVideo.message_id))) return prev;
                return [newVideo, ...prev];
              });
              setCommunityCount((prev) => prev + 1);
            }
          }}
          defaultCategory="community"
          user={user}
        />
      )}

      {/* 🌟 DISCOVER CREATORS MODAL */}
      {showDiscoverModal && (
        <DiscoverCreatorsModal 
          isOpen={showDiscoverModal}
          currentUser={user}
          onClose={() => setShowDiscoverModal(false)}
          onCreatorClick={(uname) => {
            setShowDiscoverModal(false);
            if (onCreatorClick) onCreatorClick(uname);
          }}
        />
      )}

      {/* 🌟 POST OPTIONS MODAL (X-Style Bottom Sheet) */}
      {optionsVideo && (
        <PostOptionsModal
          isOpen={Boolean(optionsVideo)}
          video={optionsVideo}
          currentUser={user}
          isFollowing={Boolean(optionsVideo && (searchFollowingMap[optionsVideo.creator_username || optionsVideo.uploader_name] !== undefined ? searchFollowingMap[optionsVideo.creator_username || optionsVideo.uploader_name] : optionsVideo.is_following))}
          onClose={() => setOptionsVideo(null)}
          onReport={(v) => {
            setOptionsVideo(null);
            if (!localStorage.getItem("token")) {
              promptLogin("report");
              return;
            }
            setReportedVideo(v);
          }}
          onNotInterested={handleNotInterested}
          onFollowToggle={(uname) => {
            const target = typeof uname === "string" ? uname.replace(/^@/, "").trim() : "";
            if (!target) return;
            handleSearchCreatorFollow(null, {
              username: target,
              is_following: Boolean(
                searchFollowingMap[target] !== undefined
                  ? searchFollowingMap[target]
                  : optionsVideo?.is_following
              )
            });
          }}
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

      <style>{`
        .animate-spin { animation: spin 1s linear infinite; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.18); border-radius: 10px; }
        .custom-scrollbar:hover::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.32); }
      `}</style>
    </div>
  );
}

// 🖌 STYLES 
const exploreTabsNavWrapper = {
  width: "100%",
  maxWidth: "600px",
  margin: "0 auto",
  display: "flex",
  borderBottom: "none",
  background: "var(--bg-color, #0a0b0d)",
  boxSizing: "border-box"
};

const exploreTabsNavInner = {
  display: "flex",
  width: "100%",
  height: "42px"
};

const exploreTabBtnStyle = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  position: "relative",
  background: "none",
  border: "none",
  cursor: "pointer",
  padding: "0 16px",
  transition: "background 0.2s ease"
};

const exploreTabActivePillStyle = {
  position: "absolute",
  bottom: 0,
  height: "2px",
  width: "40px",
  borderRadius: "2px 2px 0 0",
  backgroundColor: "rgba(244, 244, 245, 0.88)"
};

const communityCountPillStyle = {
  background: "#12141a",
  border: "1px solid #1f222a",
  color: "#d1d5db",
  fontFamily: "var(--font-mono, monospace)",
  fontVariantNumeric: "tabular-nums",
  fontSize: "10.5px",
  fontWeight: "600",
  padding: "1px 6px",
  borderRadius: "6px",
  lineHeight: "1.3"
};

const communityEmptyWrapper = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  padding: "56px 20px",
  textAlign: "center",
  maxWidth: "420px",
  margin: "0 auto"
};

const communityEmptyIconBox = {
  width: "60px",
  height: "60px",
  borderRadius: "50%",
  background: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "18px"
};

const communityEmptyTitle = {
  fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
  fontSize: "21px",
  fontWeight: "700",
  color: "#f3f4f6",
  marginBottom: "8px",
  letterSpacing: "-0.015em"
};

const communityEmptySubtitle = {
  fontSize: "13.5px",
  color: "#9ca3af",
  lineHeight: "1.55",
  marginBottom: "22px"
};

const communityNoticeCard = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "14px 16px",
  borderRadius: "18px",
  background: "#111215",
  border: "none",
  textAlign: "left",
  marginBottom: "24px",
  width: "100%",
  boxSizing: "border-box"
};

const communityEmptyActionBtn = {
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  padding: "11px 22px",
  borderRadius: "9999px",
  background: "#f3f4f6",
  color: "#0a0b0d",
  fontSize: "13.5px",
  fontWeight: "700",
  border: "none",
  cursor: "pointer",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)",
  transition: "transform 0.15s ease, opacity 0.2s ease"
};

const communityFabStyle = {
  position: "fixed",
  bottom: "82px",
  right: "18px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "10px 18px",
  borderRadius: "9999px",
  background: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.52)",
  cursor: "pointer",
  zIndex: 990,
  transition: "transform 0.15s ease, box-shadow 0.2s ease"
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
  width: "100%",
  maxWidth: "1420px",
  height: "100vh",
  position: "relative"
};

const desktopLeftRailStyle = {
  width: "260px",
  height: "100vh",
  overflowY: "auto",
  position: "sticky",
  top: 0,
  flexShrink: 0,
  borderRight: "1px solid var(--border-color)",
  padding: "16px 14px 20px 14px",
  display: "flex",
  flexDirection: "column",
  justifyContent: "space-between",
  boxSizing: "border-box"
};

const desktopBrandHeaderStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "8px 12px",
  cursor: "pointer",
  borderRadius: "9999px",
  transition: "background 0.2s ease",
  userSelect: "none"
};

const desktopBrandLogoCircle = {
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  background: "linear-gradient(135deg, #FF6B00 0%, #FF0055 100%)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 2px 10px rgba(255, 107, 0, 0.4)",
  flexShrink: 0
};

const desktopNavBtnStyle = {
  display: "flex",
  alignItems: "center",
  gap: "16px",
  padding: "12px 16px",
  width: "100%",
  border: "none",
  background: "transparent",
  borderRadius: "9999px",
  cursor: "pointer",
  transition: "background 0.2s ease",
  textAlign: "left",
  boxSizing: "border-box"
};

const desktopNavIconBox = {
  width: "26px",
  height: "26px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const desktopNavLabelStyle = {
  fontSize: "17px",
  fontWeight: "600",
  color: "#d4d4d8",
  letterSpacing: "0.2px"
};

const desktopNavDividerStyle = {
  height: "1px",
  background: "var(--border-color)",
  margin: "14px 8px 12px 8px"
};

const desktopSectionHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "6px 14px 8px 14px",
  fontSize: "11px",
  fontWeight: "800",
  color: "#71767b",
  letterSpacing: "0.8px"
};

const desktopClearCategoryBtn = {
  background: "none",
  border: "none",
  color: "#71767b",
  fontSize: "11px",
  fontWeight: "700",
  cursor: "pointer",
  padding: 0
};

const desktopCategoryBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "9px 14px",
  width: "100%",
  border: "none",
  background: "transparent",
  borderRadius: "9999px",
  cursor: "pointer",
  transition: "all 0.15s ease",
  textAlign: "left",
  boxSizing: "border-box"
};

const desktopPostBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "10px",
  width: "100%",
  height: "48px",
  borderRadius: "9999px",
  background: "#c4c4c8",
  color: "#09090b",
  border: "none",
  fontSize: "16px",
  fontWeight: "800",
  cursor: "pointer",
  marginTop: "18px",
  boxShadow: "0 2px 10px rgba(255, 255, 255, 0.15)",
  transition: "opacity 0.2s ease, transform 0.15s ease",
  boxSizing: "border-box"
};

const desktopUserPillStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "10px 12px",
  borderRadius: "9999px",
  cursor: "pointer",
  transition: "background 0.2s ease",
  width: "100%",
  boxSizing: "border-box",
  background: "rgba(255, 255, 255, 0.04)"
};

const desktopUserPillAvatar = {
  width: "38px",
  height: "38px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
  border: "1px solid rgba(255, 255, 255, 0.12)"
};

const desktopUserPillName = {
  fontSize: "14px",
  fontWeight: "700",
  color: "#d4d4d8",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis"
};

const desktopUserPillHandle = {
  fontSize: "12px",
  color: "#71767b",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  display: "block"
};

const desktopLoginPillBtn = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  width: "100%",
  padding: "12px 16px",
  borderRadius: "9999px",
  background: "rgba(255, 255, 255, 0.08)",
  border: "1px solid rgba(255, 255, 255, 0.2)",
  color: "#d4d4d8",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "background 0.2s ease"
};

const desktopCenterRailStyle = {
  flex: 1,
  maxWidth: "620px",
  width: "100%",
  minWidth: 0,
  height: "100vh",
  overflowY: "auto",
  borderLeft: "1px solid var(--border-color)",
  borderRight: "1px solid var(--border-color)",
  display: "flex",
  flexDirection: "column",
  boxSizing: "border-box"
};

const desktopHeaderStickyStyle = {
  position: "sticky",
  top: 0,
  zIndex: 100,
  background: "var(--bg-color, #0a0b0d)",
  borderBottom: "none",
  boxSizing: "border-box"
};

const desktopHeaderTopStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  height: "54px",
  padding: "0 18px",
  boxSizing: "border-box"
};

const desktopHeaderTitleStyle = {
  fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
  fontSize: "19px",
  fontWeight: "700",
  color: "#f3f4f6",
  letterSpacing: "-0.015em"
};

const categoryFilterTagStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  padding: "3px 10px",
  borderRadius: "9999px",
  background: "rgba(255, 255, 255, 0.12)",
  color: "#d4d4d8",
  border: "none",
  fontSize: "12px",
  fontWeight: "700",
  cursor: "pointer"
};

const desktopRefreshBtnStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "50%",
  background: "none",
  border: "none",
  color: "#71767b",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "color 0.2s ease, background 0.2s ease"
};

const desktopTabsNavInner = {
  display: "flex",
  width: "100%",
  height: "48px",
  borderTop: "none"
};

const desktopTabBtnStyle = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  position: "relative",
  background: "none",
  border: "none",
  cursor: "pointer",
  transition: "background 0.2s ease"
};

const desktopTabActivePillStyle = {
  position: "absolute",
  bottom: 0,
  height: "2px",
  width: "44px",
  borderRadius: "2px 2px 0 0",
  backgroundColor: "rgba(244, 244, 245, 0.88)"
};

const desktopSearchActiveBanner = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "10px 16px",
  background: "rgba(255, 255, 255, 0.06)",
  borderTop: "1px solid rgba(255, 255, 255, 0.12)"
};

const desktopSearchClearBtn = {
  background: "none",
  border: "none",
  color: "#d4d4d8",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer"
};

const desktopRightRailStyle = {
  flex: "1 1 380px",
  minWidth: "350px",
  maxWidth: "440px",
  height: "100vh",
  overflowY: "auto",
  position: "sticky",
  top: 0,
  padding: "16px 18px 120px 18px",
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  boxSizing: "border-box"
};

const desktopSearchBoxWrapper = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "9px 14px",
  borderRadius: "9999px",
  background: "#17191d",
  border: "none",
  boxSizing: "border-box",
  transition: "border-color 0.2s ease, background 0.2s ease",
  width: "100%",
  flexShrink: 0
};

const desktopSearchInput = {
  flex: 1,
  background: "transparent",
  border: "none",
  color: "#f3f4f6",
  fontSize: "13px",
  fontWeight: "500",
  outline: "none"
};

const desktopSearchInputClearBtn = {
  width: "20px",
  height: "20px",
  borderRadius: "6px",
  background: "#2e323b",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0
};

const desktopCardStyle = {
  background: "#111215",
  borderRadius: "10px",
  border: "1px solid #22252c",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  width: "100%",
  boxSizing: "border-box",
  flexShrink: 0,
  minHeight: "fit-content"
};

const desktopCardHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "12px 16px",
  background: "#17191d",
  borderBottom: "1px solid #22252c"
};

const desktopCardTitleStyle = {
  fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
  fontSize: "13px",
  fontWeight: "700",
  color: "#f3f4f6",
  margin: 0,
  textTransform: "uppercase",
  letterSpacing: "0.06em"
};

const desktopTrendItemStyle = {
  display: "flex",
  flexDirection: "column",
  padding: "11px 16px",
  cursor: "pointer",
  transition: "background 0.15s ease"
};

const desktopTrendSublabel = {
  fontSize: "12px",
  color: "#71767b",
  marginBottom: "4px"
};

const desktopTrendTitle = {
  fontSize: "15.5px",
  fontWeight: "800",
  color: "#c4c4c8",
  marginBottom: "4px",
  letterSpacing: "-0.2px"
};

const desktopTrendPosts = {
  fontSize: "12.5px",
  color: "#71767b"
};

const desktopHighlightCardStyle = {
  display: "flex",
  gap: "12px",
  padding: "10px 16px",
  cursor: "pointer",
  transition: "background 0.15s ease",
  alignItems: "center"
};

const desktopHighlightThumbBox = {
  width: "68px",
  height: "86px",
  borderRadius: "8px",
  overflow: "hidden",
  background: "#111",
  flexShrink: 0,
  position: "relative"
};

const desktopHighlightThumbImg = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block"
};

const desktopHighlightPlayOverlay = {
  position: "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  width: "24px",
  height: "24px",
  borderRadius: "50%",
  background: "rgba(0,0,0,0.65)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const desktopHighlightVipTag = {
  position: "absolute",
  top: 4,
  left: 4,
  background: "rgba(255, 215, 0, 0.9)",
  color: "#000",
  fontSize: "9px",
  fontWeight: "800",
  padding: "1px 5px",
  borderRadius: "4px"
};

const desktopHighlightInfo = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: "4px"
};

const desktopHighlightCaption = {
  color: "#c4c4c8",
  fontSize: "13.5px",
  fontWeight: "600",
  margin: "0 0 5px 0",
  lineHeight: "1.4",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden"
};

const desktopHighlightMeta = {
  color: "#71767b",
  fontSize: "12px",
  display: "flex",
  alignItems: "center",
  gap: "6px"
};

const desktopHighlightSkeleton = {
  display: "flex",
  gap: "12px",
  padding: "10px 16px",
  alignItems: "center"
};

const desktopSideCreatorRow = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "12px 16px",
  cursor: "pointer",
  transition: "background 0.15s ease",
  borderBottom: "1px solid rgba(255, 255, 255, 0.03)"
};

const desktopSideCreatorAvatarRing = {
  width: "42px",
  height: "42px",
  borderRadius: "50%",
  padding: "2px",
  background: "rgba(255, 255, 255, 0.12)",
  flexShrink: 0
};

const desktopSideCreatorAvatarImg = {
  width: "100%",
  height: "100%",
  borderRadius: "50%",
  objectFit: "cover",
  display: "block",
  background: "#222"
};

const desktopSideCreatorInfo = {
  flex: 1,
  minWidth: 0
};

const desktopSideCreatorName = {
  fontSize: "14px",
  fontWeight: "700",
  color: "#d4d4d8",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  display: "block"
};

const desktopSideCreatorHandle = {
  fontSize: "12px",
  color: "#71767b",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  display: "block"
};

const desktopSideFollowBtn = {
  padding: "6px 16px",
  borderRadius: "9999px",
  background: "#c4c4c8",
  color: "#09090b",
  border: "none",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  flexShrink: 0,
  transition: "background 0.2s ease"
};

const desktopSideFollowingBtn = {
  padding: "6px 16px",
  borderRadius: "9999px",
  background: "#181a20",
  color: "#a1a1aa",
  border: "none",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  flexShrink: 0
};

const desktopCardShowMoreBtn = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  padding: "14px 16px",
  background: "none",
  border: "none",
  borderTop: "1px solid rgba(255, 255, 255, 0.05)",
  color: "var(--primary-color, #f43f5e)",
  fontSize: "14px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background 0.15s ease",
  textAlign: "left",
  width: "100%"
};

const desktopFooterStyle = {
  padding: "4px 8px",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  flexShrink: 0
};

const desktopFooterLinks = {
  display: "flex",
  flexWrap: "wrap",
  gap: "8px 12px"
};

const desktopFooterLink = {
  color: "#71767b",
  fontSize: "12px",
  textDecoration: "none"
};

const desktopFooterCopy = {
  color: "#71767b",
  fontSize: "12px",
  marginTop: "4px"
};

const feedWrapper = { maxWidth: "600px", margin: "0 auto", width: "100%", borderLeft: window.innerWidth > 600 ? "1px solid var(--border-color)" : "none", borderRight: window.innerWidth > 600 ? "1px solid var(--border-color)" : "none", minHeight: "100vh" };
const postStyle = { padding: "12px 14px 10px 14px", borderBottom: "1px solid #22252c", display: "flex", flexDirection: "row", animation: "fadeIn 0.3s ease-out" };
const avatarColumnStyle = { marginRight: "10px", flexShrink: 0 };
const contentColumnStyle = { flex: 1, display: "flex", flexDirection: "column", minWidth: 0 };
const postHeaderStyle = { display: "flex", alignItems: "center", gap: "6px", marginBottom: "2px" };
const avatarStyle = { width: "40px", height: "40px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#222" };
const usernameStyle = { fontSize: "15px", fontWeight: "700", color: "#d4d4d8" };
const timeStyle = { fontSize: "13px", color: "#71767b", textTransform: "capitalize", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const captionStyle = { fontSize: "14.5px", lineHeight: "1.4", color: "#e7e9ea", margin: "0 0 6px 0", wordWrap: "break-word" };

// 🟢 FIX: Removed hardcoded width (now handled inline by state). Removed aspectRatio.
const videoContainerStyle = { position: "relative", borderRadius: "8px", overflow: "hidden", background: "#0a0b0d", border: "none", cursor: "pointer", maxHeight: "600px" };

// 🟢 FIX: Let media scale naturally up to 600px tall
const thumbnailImgStyle = { width: "100%", height: "100%", maxHeight: "560px", objectFit: "cover", display: "block" };
const playOverlayStyle = { position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: "48px", height: "48px", borderRadius: "50%", background: "rgba(9, 9, 11, 0.68)", color: "#d4d4d8", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 16px rgba(0,0,0,0.5)", border: "none" };
const groupBadgeStyle = { position: "absolute", top: "12px", right: "12px", background: "rgba(0,0,0,0.6)", color: "#d4d4d8", fontSize: "11px", fontWeight: "700", padding: "3px 8px", borderRadius: "12px", border: "none", zIndex: 11 };
const actionBarStyle = { display: "flex", justifyContent: "space-between", marginTop: "8px", maxWidth: "425px" };
const actionItemStyle = { display: "flex", alignItems: "center", gap: "6px", color: "#71767b", fontSize: "13px", cursor: "pointer", transition: "color 0.2s ease" };
const skeletonAvatar = { width: "40px", height: "40px", borderRadius: "50%", animation: "skeleton-loading 1.5s infinite" };
const skeletonTextBase = { width: "150px", height: "20px", borderRadius: "4px", marginTop: "4px", animation: "skeleton-loading 1.5s infinite" };
const skeletonVideo = { width: "100%", maxWidth: "380px", aspectRatio: "4 / 5", minHeight: "260px", borderRadius: "16px", animation: "skeleton-loading 1.5s infinite" };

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
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)"
};

const vipSubscribeButtonStyle = {
  background: "#e11d48",
  color: "#d4d4d8",
  border: "none",
  borderRadius: "9999px",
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
  margin: "4px 0 8px 0"
};

const albumRowTrackStyle = {
  display: "flex",
  flexDirection: "row",
  gap: "12px",
  overflowX: "auto",
  overflowY: "hidden",
  scrollSnapType: "x proximity",
  overscrollBehaviorX: "contain",
  touchAction: "pan-x pan-y",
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
  border: "none"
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
  border: "none",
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
  borderRadius: "9999px",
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
  border: "none",
  color: "#d4d4d8",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  zIndex: 15,
  boxShadow: "0 2px 8px rgba(0,0,0,0.5)"
};