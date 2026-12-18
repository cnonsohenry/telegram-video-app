import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { ArrowLeft, ChevronsDown, Layers } from "lucide-react";
import AppHeader from "../components/AppHeader";
import DesktopRightSidebar from "../components/DesktopRightSidebar";
import VideoCard from "../components/VideoCard";
import TwitterVerifiedBadge from "../components/TwitterVerifiedBadge";
import PullToRefresh from "../components/PullToRefresh";
import { getPostDisplayName } from "../utils/date";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { useVideos } from "../hooks/useVideos";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { expandApp } from "../utils/telegram";
import { triggerSmartlinkIfEligible } from "../utils/adManager";
import LegalFooter from "../components/LegalFooter";
import { APP_CONFIG } from "../config"; 
import { isUserSubscribedToCreator, getVideoCreatorHandle, isSessionAdExempt } from "../utils/subscription"; 
import { openPremiumUnlockModal } from "../utils/stars";
import { showToast, promptLogin } from "../utils/toast"; 
import { isBackgroundScrollLocked, useRestoreScrollAfterOverlay } from "../utils/scrollLock";
import {
  getAuthAndViewerHeaders,
  getInitialHomeCategoryIndex,
  rememberHomeCategory,
  navigateSpa
} from "../utils/viewer";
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

const MAX_CACHE_SIZE = 6;
const TREND_TIMEFRAMES = ["all_time", "monthly", "weekly"];
const CATEGORY_FEED_MODES = ["for_you", "weekly_best", "recent"];

function isVideoMatchingHomeCategory(video, category) {
  if (!video || !category) return false;
  if (category === "trends") return true;
  if (video.category === category) return true;
  if (category === "amateurs" && video.category === "amateur") return true;
  if (category === "premium" && Boolean(video.is_premium)) return true;
  return false;
}

export default function Home({ user, isActive = true, isAnyModalOpen = false, onProfileClick, setHideFooter, setActiveVideo, setShowPaywall, onCreatorClick }) {
  // Track whether the user explicitly chose or deep-linked ?cat= so random landing never rewrites / into /?cat=
  const hasExplicitCategoryRef = useRef(
    typeof window !== "undefined" &&
      (new URLSearchParams(window.location.search).has("cat") ||
        Boolean(getBootAuthReturnState()?.homeCategory))
  );

  // 🟢 Initialize category tab from explicit ?cat= param, post-login return state, or randomly across Home tabs
  const [activeTab, setActiveTab] = useState(() => {
    try {
      if (typeof window !== "undefined") {
        const catParam = new URLSearchParams(window.location.search).get("cat");
        if (catParam) {
          const idx = APP_CONFIG.categories.findIndex((c) => c.toLowerCase() === catParam.toLowerCase());
          if (idx !== -1) return idx;
        }
      }
      const bootCat = getBootAuthReturnState()?.homeCategory;
      if (bootCat) {
        const idx = APP_CONFIG.categories.findIndex((c) => c.toLowerCase() === String(bootCat).toLowerCase());
        if (idx !== -1) return idx;
      }
    } catch (_) {}
    return getInitialHomeCategoryIndex(APP_CONFIG.categories);
  }); 
  const [trendsTimeframe, setTrendsTimeframe] = useState(() => {
    const bootTf = getBootAuthReturnState()?.homeTrendsTimeframe;
    if (bootTf && TREND_TIMEFRAMES.includes(bootTf)) return bootTf;
    return TREND_TIMEFRAMES[Math.floor(Math.random() * TREND_TIMEFRAMES.length)];
  });

  // 🟢 Personalized default ("for_you") for core categories; reselecting tab cycles modes
  const [categoryFeedModes, setCategoryFeedModes] = useState(() => {
    const defaults = {
      knacks: "for_you",
      baddies: "for_you",
      hotties: "for_you",
      amateurs: "for_you"
    };
    const bootState = getBootAuthReturnState();
    if (
      bootState?.homeCategory &&
      defaults[bootState.homeCategory] !== undefined &&
      CATEGORY_FEED_MODES.includes(bootState.homeFeedMode)
    ) {
      defaults[bootState.homeCategory] = bootState.homeFeedMode;
    }
    return defaults;
  });

  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [unlockedVideos, setUnlockedVideos] = useState(new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [videoCache, setVideoCache] = useState({});
  const videoCacheRef = useRef(videoCache);
  videoCacheRef.current = videoCache;
  const [cacheOrder, setCacheOrder] = useState([]); 
  const [isChangingTab, setIsChangingTab] = useState(false);
  const [activeGroup, setActiveGroup] = useState(null);
  const [tabSlideDir, setTabSlideDir] = useState(null);
  const mobileFeedWrapRef = useRef(null);
  const homePagerRef = useRef(null);
  const prefetchingCatsRef = useRef(new Set());

  // 🟢 Refs to keep track of current category & open album for history popstate events
  const activeCategoryRef = useRef(activeTab);
  useEffect(() => {
    activeCategoryRef.current = activeTab;
  }, [activeTab]);

  const activeGroupRef = useRef(activeGroup);
  useEffect(() => {
    activeGroupRef.current = activeGroup;
  }, [activeGroup]);

  const [isUIHidden, setIsUIHidden] = useState(false);
  const [premiumPool, setPremiumPool] = useState([]);
  
  const premiumInjectionMap = useRef(new Map());
  const premiumTracker = useRef(0);
  const scrollContainerRef = useRef(null);
  const mobileHeaderRef = useRef(null);
  const isMobileHeaderHiddenRef = useRef(false);
  const scrollPositionRef = useRef(0);
  const categoryScrollRef = useRef({});
  const wasGroupOpenRef = useRef(false);
  const lastScrollY = useRef(0);
  const handleOpenVideoRef = useRef(null);

  const applyMobileHeaderHidden = useCallback((hide) => {
    const next = Boolean(hide);
    isMobileHeaderHiddenRef.current = next;
    const hdr = mobileHeaderRef.current;
    if (hdr) {
      hdr.style.transform = next ? "translate3d(0, -100%, 0)" : "translate3d(0, 0, 0)";
      hdr.style.pointerEvents = next ? "none" : "auto";
    }
  }, []);

  const currentCategory = APP_CONFIG.categories[activeTab];
  const isDesktop = windowWidth > 1024;
  useSmoothWheelScroll(scrollContainerRef, { enabled: isDesktop && isActive });
  
  const shouldHideUI = isUIHidden;
  const fetchLimit = isDesktop ? 25 : 18;
  const homeLoadSentinelRef = useRef(null);
  
  const categoryForFetch = currentCategory === "trends" 
    ? `${currentCategory}&timeframe=${trendsTimeframe}` 
    : (["knacks", "baddies", "hotties", "amateurs"].includes(currentCategory)
        ? `${currentCategory}&sort=${categoryFeedModes[currentCategory] || "for_you"}`
        : currentCategory);

  const { videos, sidebarSuggestions, loading, loadingMore, hasMore, loadMore } = useVideos(categoryForFetch, fetchLimit);

  // 🟢 Slidable Category Tabs & TikTok-Style Sliding Indicator
  const tabsNavRef = useRef(null);
  const tabRefs = useRef([]);
  const homeIndicatorRef = useRef(null);
  const [indicatorStyleState, setIndicatorStyleState] = useState({ left: 0, width: 36 });
  const [scrollBlendSide, setScrollBlendSide] = useState(() => 
    activeTab >= Math.ceil(APP_CONFIG.tabs.length / 2) ? "left" : "right"
  );

  // Sync scroll blend side when activeTab changes
  useEffect(() => {
    const isSecondHalf = activeTab >= Math.ceil(APP_CONFIG.tabs.length / 2);
    setScrollBlendSide(isSecondHalf ? "left" : "right");
  }, [activeTab]);

  // Center active tab and update sliding indicator
  useEffect(() => {
    const updateIndicatorAndScroll = () => {
      const activeEl = tabRefs.current[activeTab];
      if (activeEl && tabsNavRef.current) {
        const nav = tabsNavRef.current;
        setIndicatorStyleState({
          left: activeEl.offsetLeft,
          width: activeEl.offsetWidth
        });
        const targetScroll = activeEl.offsetLeft - (nav.clientWidth / 2) + (activeEl.clientWidth / 2);
        nav.scrollTo({
          left: targetScroll,
          behavior: "smooth"
        });
      }
    };

    updateIndicatorAndScroll();
    const rafId = requestAnimationFrame(updateIndicatorAndScroll);
    return () => cancelAnimationFrame(rafId);
  }, [activeTab, windowWidth]);

  // Track manual horizontal scrolling of tabs to determine which end is scrolling away
  const handleTabsScroll = () => {
    if (!tabsNavRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = tabsNavRef.current;
    const maxScroll = scrollWidth - clientWidth;
    if (maxScroll <= 4) return;
    if (scrollLeft > maxScroll * 0.45) {
      setScrollBlendSide("left");
    } else {
      setScrollBlendSide("right");
    }
  };

  // Nav container mask: clean and open without cutting off edge tabs
  const getNavMaskStyle = () => {
    return {};
  };

  // 🟢 Capitalize only the first letter (e.g. "Baddies", "Amateurs")
  const formatCategoryLabel = (label) => {
    if (!label) return "";
    return label.charAt(0).toUpperCase() + label.slice(1).toLowerCase();
  };

  // 🟢 TikTok-Style Dynamic Tab Blending Effect:
  // ONLY one extreme end scrolling away gently blends;
  // maintains high readability (minimum 0.38 opacity) so the row never goes dark.
  const getTabStyle = (index) => {
    const isCurrent = index === activeTab;
    const blendSide = scrollBlendSide; // "right" or "left"

    if (isCurrent) {
      return {
        opacity: 1,
        transform: "scale(1)",
        color: "var(--atelier-ivory, #f2efe9)",
        fontWeight: "600",
        textShadow: "none",
        letterSpacing: "0.01em",
        fontSize: "13.5px",
        transition: "opacity 0.28s cubic-bezier(0.25, 1, 0.5, 1), transform 0.28s cubic-bezier(0.25, 1, 0.5, 1), color 0.25s ease, font-weight 0.2s ease, text-shadow 0.25s ease",
        display: "inline-block"
      };
    }

    let opacity = 0.75;
    let scale = 0.97;
    let fontWeight = "600";

    if (blendSide === "right") {
      // User is towards the left:
      // Left side tabs (index < activeTab) are on-screen and fully visible.
      if (index < activeTab) {
        opacity = 0.75;
        scale = 0.97;
        fontWeight = "600";
      } else {
        // Right side is scrolling away from the screen:
        const rightDist = index - activeTab;
        if (rightDist === 1) {
          opacity = 0.75;
          scale = 0.97;
          fontWeight = "600";
        } else if (rightDist === 2) {
          opacity = 0.62;
          scale = 0.95;
          fontWeight = "500";
        } else if (rightDist === 3) {
          opacity = 0.50;
          scale = 0.92;
          fontWeight = "500";
        } else {
          // 4 or more steps away: gently softly blended into dark background, but remains readable
          opacity = 0.38;
          scale = 0.90;
          fontWeight = "500";
        }
      }
    } else {
      // User is towards the right (blendSide === "left"):
      // Right side tabs (index > activeTab) are on-screen and fully visible.
      if (index > activeTab) {
        opacity = 0.75;
        scale = 0.97;
        fontWeight = "600";
      } else {
        // Left side is scrolling away from the screen:
        const leftDist = activeTab - index;
        if (leftDist === 1) {
          opacity = 0.75;
          scale = 0.97;
          fontWeight = "600";
        } else if (leftDist === 2) {
          opacity = 0.62;
          scale = 0.95;
          fontWeight = "500";
        } else if (leftDist === 3) {
          opacity = 0.50;
          scale = 0.92;
          fontWeight = "500";
        } else {
          // 4 or more steps away: gently softly blended into dark background, but remains readable
          opacity = 0.38;
          scale = 0.90;
          fontWeight = "500";
        }
      }
    }

    return {
      opacity,
      transform: `scale(${scale})`,
      color: activeTab === index ? "#f4f4f5" : "#a1a1aa",
      fontWeight,
      textShadow: "none",
      letterSpacing: "0.15px",
      fontSize: "13.5px",
      transition: "opacity 0.28s cubic-bezier(0.25, 1, 0.5, 1), transform 0.28s cubic-bezier(0.25, 1, 0.5, 1), color 0.25s ease, font-weight 0.2s ease, text-shadow 0.25s ease",
      display: "inline-block"
    };
  };

  // 🟢 THE FIX: Track stale videos when changing categories to prevent bleeding old content into new tabs
  const lastCategoryRef = useRef(categoryForFetch);
  const staleVideosRef = useRef(null);

  if (categoryForFetch !== lastCategoryRef.current) {
    lastCategoryRef.current = categoryForFetch;
    staleVideosRef.current = videos;
  }

  // If the hook's videos haven't changed since the category switched, they are stale!
  const isVideosFresh = videos !== staleVideosRef.current;

  const isFetchingPremium = useRef(false);

  const fetchMorePremium = useCallback(async () => {
    if (isFetchingPremium.current) return;
    isFetchingPremium.current = true;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/videos?category=premium&limit=20&sort=random`, {
        headers: getAuthAndViewerHeaders()
      });
      const data = await res.json();
      if (data?.videos && data.videos.length > 0) {
        setPremiumPool(prev => {
          const existingIds = new Set(prev.map(v => v.message_id));
          const newVideos = data.videos.filter(v => !existingIds.has(v.message_id));
          return [...prev, ...newVideos];
        });
      }
    } catch (err) {
      console.error("Failed to load premium pool", err);
    } finally {
      isFetchingPremium.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isActive || premiumPool.length > 0) return;
    const t = setTimeout(() => {
      fetchMorePremium();
    }, 600);
    return () => clearTimeout(t);
  }, [isActive, premiumPool.length, fetchMorePremium]);

  const updateCache = useCallback((category, data) => {
    setCacheOrder(prevOrder => {
      const filtered = prevOrder.filter(c => c !== category);
      const newOrder = [category, ...filtered].slice(0, MAX_CACHE_SIZE);
      setVideoCache(prevCache => {
        const newCache = { ...prevCache, [category]: data };
        const currentKeys = Object.keys(newCache);
        if (currentKeys.length > MAX_CACHE_SIZE) {
          const evicted = currentKeys.find(key => !newOrder.includes(key));
          if (evicted) delete newCache[evicted];
        }
        return newCache;
      });
      return newOrder;
    });
  }, []);

  const rawVideosToDisplay = useMemo(() => {
    if (isChangingTab) return []; 
    
    let baseList = [];
    
    if (videoCache[currentCategory] && videoCache[currentCategory].length > 0) {
      baseList = videoCache[currentCategory];
    } 
    // 🟢 Prevent displaying videos until we are 100% sure they belong to the new fetch
    else if (!loading && videos.length > 0 && isVideosFresh) {
       if (isVideoMatchingHomeCategory(videos[0], currentCategory)) {
          baseList = videos;
       }
    }

    if (currentCategory !== "premium" && baseList.length > 0 && premiumPool.length > 0) {
      const newList = [...baseList];
      const totalChunks = Math.ceil(newList.length / fetchLimit);

      for (let i = 0; i < totalChunks; i++) {
        const chunkKey = `${currentCategory}-page-${i}`;
        
        if (!premiumInjectionMap.current.has(chunkKey)) {
           const minOffset = isDesktop ? 2 : 1; 
           const randomOffset = Math.floor(Math.random() * (fetchLimit - minOffset)) + minOffset;
           
           const assignedPremiumIndex = premiumTracker.current % premiumPool.length;
           premiumTracker.current += 1;

           premiumInjectionMap.current.set(chunkKey, { offset: randomOffset, videoIndex: assignedPremiumIndex });
        }
        
        const injectionData = premiumInjectionMap.current.get(chunkKey);
        const absoluteIndex = (i * fetchLimit) + injectionData.offset;

        if (absoluteIndex < newList.length) {
           const premiumVideo = premiumPool[injectionData.videoIndex];
           newList[absoluteIndex] = premiumVideo;
        }
      }
      return newList;
    }
    
    return baseList;
  }, [videoCache, currentCategory, loading, videos, isChangingTab, premiumPool, fetchLimit, isDesktop, isVideosFresh]);

  useEffect(() => {
    if (premiumPool.length > 0 && premiumTracker.current >= premiumPool.length - 15) {
      fetchMorePremium();
    }
  }, [rawVideosToDisplay.length, premiumPool.length, fetchMorePremium]);

  useEffect(() => {
    if (!loading) setIsChangingTab(false);
  }, [loading]);

  useEffect(() => {
    // 🟢 Prevent the system from improperly caching the previous tab's videos under another tab
    if (!loading && videos?.length > 0 && isVideosFresh) {
      if (isVideoMatchingHomeCategory(videos[0], currentCategory)) {
        updateCache(currentCategory, videos);
      }
    }
  }, [videos, currentCategory, loading, updateCache, isVideosFresh]);

  // 🟢 Prefetch immediate adjacent categories (prev & next) on idle so side-by-side swiping shows REAL content instantly
  useEffect(() => {
    if (!isActive || loading || activeGroup || isDesktop) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const neighborIndices = [activeTab - 1, activeTab + 1].filter(
        (idx) => idx >= 0 && idx < APP_CONFIG.categories.length
      );
      neighborIndices.forEach((idx) => {
        const cat = APP_CONFIG.categories[idx];
        if (!cat) return;
        if (videoCacheRef.current[cat]?.length > 0) return;
        if (prefetchingCatsRef.current.has(cat)) return;
        prefetchingCatsRef.current.add(cat);

        const sortSuffix =
          cat === "trends"
            ? `&timeframe=${encodeURIComponent(trendsTimeframe)}`
            : ["knacks", "baddies", "hotties", "amateurs"].includes(cat)
              ? `&sort=${encodeURIComponent(categoryFeedModes[cat] || "for_you")}`
              : "";
        fetch(
          `${APP_CONFIG.apiUrl}/api/videos?category=${encodeURIComponent(cat)}&page=1&limit=10${sortSuffix}`,
          { headers: getAuthAndViewerHeaders() }
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (cancelled || !data) return;
            const list = Array.isArray(data.videos) ? data.videos : Array.isArray(data) ? data : [];
            if (list.length > 0) {
              warmGalleryThumbnails(list, { limit: 6 });
              updateCache(cat, list);
            }
          })
          .catch(() => {})
          .finally(() => {
            prefetchingCatsRef.current.delete(cat);
          });
      });
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isActive, loading, activeGroup, isDesktop, activeTab, trendsTimeframe, categoryFeedModes, updateCache]);

  const getScrollY = useCallback(() => {
    if (isDesktop && scrollContainerRef.current) {
      return scrollContainerRef.current.scrollTop || 0;
    }
    return window.scrollY || document.documentElement.scrollTop || 0;
  }, [isDesktop]);

  // Keep passive live nav state synced so auth return capture always knows exact category & scroll
  useEffect(() => {
    updateLiveNavState({
      homeCategory: currentCategory,
      homeTrendsTimeframe: trendsTimeframe,
      homeFeedMode: categoryFeedModes[currentCategory] || "for_you"
    });
  }, [currentCategory, trendsTimeframe, categoryFeedModes]);

  useEffect(() => {
    return registerTabScrollGetter("home", () => getScrollY());
  }, [getScrollY]);

  const setScrollY = useCallback((y, smooth = false) => {
    if (isDesktop && scrollContainerRef.current) {
      if (smooth) scrollContainerRef.current.scrollTo({ top: y, behavior: "smooth" });
      else scrollContainerRef.current.scrollTop = y;
    } else {
      window.scrollTo({ top: y, behavior: smooth ? "smooth" : "auto" });
    }
  }, [isDesktop]);

  // Restore scroll position once after Google OAuth redirect return into Home
  const pendingPostLoginScrollRef = useRef(null);
  useEffect(() => {
    if (pendingPostLoginScrollRef.current === null) {
      pendingPostLoginScrollRef.current = consumeBootScrollRestore("home");
    }
    const targetY = pendingPostLoginScrollRef.current;
    if (!targetY || !isActive || isAnyModalOpen || rawVideosToDisplay.length === 0) return;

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
  }, [isActive, isAnyModalOpen, rawVideosToDisplay.length, setScrollY]);

  const scrollToTop = useCallback(() => {
    setScrollY(0, true);
  }, [setScrollY]);

  const handleCloseGroup = useCallback(() => {
    activeGroupRef.current = null;
    setActiveGroup(null);
    if (window.history.state?.albumOpen) {
      window.history.back();
    }
  }, []);

  // 🟢 Synchronize category tabs with browser history
  const handleTabClick = useCallback((index, fromHistory = false) => {
    setActiveGroup(null); 
    activeGroupRef.current = null;

    if (activeCategoryRef.current === index && !fromHistory) {
      const clickedCat = APP_CONFIG.categories[index];
      if (clickedCat === "trends") {
        const newTimeframe = TREND_TIMEFRAMES[Math.floor(Math.random() * TREND_TIMEFRAMES.length)];
        setTrendsTimeframe(newTimeframe);
        setVideoCache(prev => {
          const newCache = { ...prev };
          delete newCache["trends"];
          return newCache;
        });
      } else if (["knacks", "baddies", "hotties", "amateurs"].includes(clickedCat)) {
        const newMode = CATEGORY_FEED_MODES[Math.floor(Math.random() * CATEGORY_FEED_MODES.length)];
        setCategoryFeedModes(prev => ({ ...prev, [clickedCat]: newMode }));
        setVideoCache(prev => {
          const newCache = { ...prev };
          delete newCache[clickedCat];
          return newCache;
        });
      }
      scrollToTop();
      return;
    }

    const prevIdx = activeCategoryRef.current;
    const prevCat = APP_CONFIG.categories[prevIdx];
    if (prevCat && !isBackgroundScrollLocked()) {
      categoryScrollRef.current[prevCat] = getScrollY();
    }

    if (index !== prevIdx) {
      setTabSlideDir(index > prevIdx ? "forward" : "backward");
    }
    const targetCatName = APP_CONFIG.categories[index];
    const hasWarmCache = Boolean(
      targetCatName && videoCacheRef.current[targetCatName]?.length > 0
    );
    if (!hasWarmCache) {
      setIsChangingTab(true);
    }
    setActiveTab(index);
    activeCategoryRef.current = index;
    
    const catName = APP_CONFIG.categories[index];
    rememberHomeCategory(catName);
    if (!fromHistory && catName) {
      trackEvent("category_select", {
        target_type: "category",
        target_id: catName,
        category: catName,
        metadata: { surface: "home", index },
        dedupMs: 500
      });
    }
    // Preserve warm cached/prefetched categories during side-by-side tab slides so content never flashes to skeletons
    const shouldResetCategoryScroll = !fromHistory && !hasWarmCache;
    if (!hasWarmCache) {
      if (catName === "trends") {
        const newTimeframe = TREND_TIMEFRAMES[Math.floor(Math.random() * TREND_TIMEFRAMES.length)];
        setTrendsTimeframe(newTimeframe);
      } else if (["knacks", "baddies", "hotties", "amateurs"].includes(catName)) {
        const newMode = CATEGORY_FEED_MODES[Math.floor(Math.random() * CATEGORY_FEED_MODES.length)];
        setCategoryFeedModes(prev => ({ ...prev, [catName]: newMode }));
      }
    }

    const nextY = shouldResetCategoryScroll ? 0 : (categoryScrollRef.current[catName] || 0);
    if (shouldResetCategoryScroll) {
      categoryScrollRef.current[catName] = 0;
    }
    scrollPositionRef.current = nextY;
    requestAnimationFrame(() => setScrollY(nextY));

    if (!fromHistory) {
      hasExplicitCategoryRef.current = true;
      const catName = APP_CONFIG.categories[index];
      const currentState = window.history.state || {};
      const newState = {
        ...currentState,
        tab: "home",
        cat: catName,
        catIndex: index
      };
      // Clean up overlay modal states
      delete newState.videoPlayer;
      delete newState.messageId;
      delete newState.commentModal;
      delete newState.paywall;
      delete newState.searchOpen;
      delete newState.albumOpen;

      window.history.replaceState(newState, document.title, `/?cat=${encodeURIComponent(catName)}`);
    }
  }, [scrollToTop, getScrollY, setScrollY]);

  // 🟢 Live finger-following side-by-side category indicator sync
  const handleHomeSwipeProgress = useCallback(({ progress, phase, targetIndex }) => {
    const ind = homeIndicatorRef.current;
    if (!ind) return;
    const curIdx = activeCategoryRef.current;
    const curEl = tabRefs.current[curIdx];
    if (!curEl) return;

    if (phase === "drag") {
      const nextTargetIdx = progress < 0 ? curIdx + 1 : curIdx - 1;
      const nextEl = tabRefs.current[nextTargetIdx];
      const frac = Math.min(1, Math.abs(progress));
      const nextLeft = nextEl
        ? curEl.offsetLeft + (nextEl.offsetLeft - curEl.offsetLeft) * frac
        : curEl.offsetLeft - progress * 22;
      const nextWidth = nextEl
        ? curEl.offsetWidth + (nextEl.offsetWidth - curEl.offsetWidth) * frac
        : curEl.offsetWidth;
      ind.style.transition = "none";
      ind.style.transform = `translate3d(${nextLeft.toFixed(1)}px, 0, 0)`;
      ind.style.width = `${nextWidth.toFixed(1)}px`;
    } else if (phase === "cancel") {
      ind.style.transition = "transform 250ms cubic-bezier(0.22, 1, 0.36, 1), width 250ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${curEl.offsetLeft}px, 0, 0)`;
      ind.style.width = `${curEl.offsetWidth}px`;
    } else if (phase === "commit") {
      const nextTargetIdx = typeof targetIndex === "number" ? targetIndex : (progress < 0 ? curIdx + 1 : curIdx - 1);
      const nextEl = tabRefs.current[nextTargetIdx];
      ind.style.transition = "transform 265ms cubic-bezier(0.22, 1, 0.36, 1), width 265ms cubic-bezier(0.22, 1, 0.36, 1)";
      if (nextEl) {
        ind.style.transform = `translate3d(${nextEl.offsetLeft}px, 0, 0)`;
        ind.style.width = `${nextEl.offsetWidth}px`;
      }
    }
  }, []);

  const handleMobileTabButtonPress = useCallback((index) => {
    if (!isDesktop && !activeGroupRef.current && index !== activeCategoryRef.current && homePagerRef.current) {
      homePagerRef.current.slideTo(index);
      return;
    }
    handleTabClick(index);
  }, [isDesktop, handleTabClick]);

  useSwipeBack({
    ref: mobileFeedWrapRef,
    enabled: !isDesktop && isActive && !isAnyModalOpen && Boolean(activeGroup),
    onBack: handleCloseGroup
  });

  // 🟢 Handle topic / category selection from DesktopRightSidebar
  const handleSelectTopic = useCallback((catId) => {
    if (!catId) return;
    const catIndex = APP_CONFIG.categories.findIndex(
      (c) => c.toLowerCase() === String(catId).toLowerCase()
    );
    if (catIndex !== -1) {
      handleTabClick(catIndex);
    } else {
      navigateSpa(
        { tab: "explore", exploreTab: "for_you", category: catId },
        `/?tab=explore&category=${encodeURIComponent(catId)}`
      );
    }
  }, [handleTabClick]);

  // 🟢 Sync history state/URL for Home category only when explicitly selected or deep-linked
  useEffect(() => {
    if (!hasExplicitCategoryRef.current) return;
    const currentCat = APP_CONFIG.categories[activeTab];
    const currentState = window.history.state || {};
    if (!currentState.cat) {
      const isHomeTab = !currentState.tab || currentState.tab === "home";
      const hasOtherParams = window.location.search.includes("cat=") || window.location.search.includes("legal=") || window.location.search.includes("v=");
      const targetUrl = hasOtherParams
        ? window.location.href
        : (isHomeTab && window.location.pathname === "/" && !window.location.search
            ? `/?cat=${encodeURIComponent(currentCat)}`
            : window.location.href);

      window.history.replaceState({
        ...currentState,
        tab: currentState.tab || "home",
        cat: currentCat,
        catIndex: activeTab
      }, document.title, targetUrl);
    }
  }, [activeTab]);

  // 🟢 Handle browser Back button (popstate) for Category switching and Album closing
  useEffect(() => {
    const handleHomePopState = (event) => {
      const state = event.state || {};

      // 1. If viewing an album and state no longer has albumOpen, close album
      if (activeGroupRef.current && !state.albumOpen) {
        activeGroupRef.current = null;
        setActiveGroup(null);
        return;
      }

      // 2. If any overlay modal is open/active, do not process category changes
      if (state.videoPlayer || state.commentModal || state.paywall || state.searchOpen || state.creatorProfile || state.storyPlayer || state.discoverCreators) {
        return;
      }

      // 3. Only handle category change if current tab is home
      const currentTab = state.tab || new URLSearchParams(window.location.search).get("tab") || "home";
      if (currentTab !== "home") {
        return;
      }

      // 4. Check category index
      let targetIndex = -1;
      if (typeof state.catIndex === "number" && state.catIndex >= 0 && state.catIndex < APP_CONFIG.categories.length) {
        targetIndex = state.catIndex;
      } else {
        const catParam = state.cat || new URLSearchParams(window.location.search).get("cat");
        if (catParam) {
          targetIndex = APP_CONFIG.categories.findIndex(c => c.toLowerCase() === catParam.toLowerCase());
        }
      }

      if (targetIndex !== -1 && targetIndex !== activeCategoryRef.current) {
        handleTabClick(targetIndex, true);
      }
    };

    window.addEventListener("popstate", handleHomePopState);
    return () => window.removeEventListener("popstate", handleHomePopState);
  }, [handleTabClick]);

  // 🟢 Listen for Home footer tab reselection to scroll to top & re-randomize category mode
  useEffect(() => {
    const handleTabReselect = (e) => {
      if (e.detail === "home") {
        scrollPositionRef.current = 0;
        const currentCat = APP_CONFIG.categories[activeCategoryRef.current];
        if (currentCat) categoryScrollRef.current[currentCat] = 0;
        scrollToTop();
        if (["knacks", "baddies", "hotties", "amateurs"].includes(currentCat)) {
          const newMode = CATEGORY_FEED_MODES[Math.floor(Math.random() * CATEGORY_FEED_MODES.length)];
          setCategoryFeedModes(prev => ({ ...prev, [currentCat]: newMode }));
          setVideoCache(prev => {
            const newCache = { ...prev };
            delete newCache[currentCat];
            return newCache;
          });
        }
      }
    };
    window.addEventListener("tabReselected", handleTabReselect);
    return () => window.removeEventListener("tabReselected", handleTabReselect);
  }, [scrollToTop]);

  const playVideo = async (video) => {
    try {
      if (typeof window !== "undefined") {
        window.__activeVideoPlaylist = actualVideosToDisplay;
      }
      try {
        document.querySelectorAll('video').forEach(el => el.pause());
      } catch (_) {}

      const token = localStorage.getItem("token");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      if (video.video_url) {
        setActiveVideo({ ...video, video_url: video.video_url });
        if (video.chat_id && video.message_id) {
          fetch(
            `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&ping=1`,
            { headers }
          ).catch(() => {});
        }
        return;
      }

      setActiveVideo({ ...video, video_url: null }); 
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}`, { headers });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(errPayload?.error || "Server error");
      }
      const data = await res.json();
      if (data.video_url) {
        setActiveVideo(prev => ({ ...prev, video_url: data.video_url }));
      }
    } catch (e) { 
      setActiveVideo(null);
      showToast(`🚨 Playback Error: ${e.message}`, "error"); 
    }
  };

  const handleOpenVideo = useCallback(async (video, e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!video) return;

    if (video.category === "premium" || video.is_premium) {
      const hasAccess = isUserSubscribedToCreator(user, video);
      if (!hasAccess) {
        const creatorHandle = getVideoCreatorHandle(video);
        openPremiumUnlockModal({
          video,
          onUnlocked: (unlockedVid) => {
            if (unlockedVid.is_group && !activeGroup) {
              handleOpenVideo(unlockedVid, e);
            } else {
              playVideo(unlockedVid);
            }
          },
          onOpenCreator: (uname, opts) => {
            window.dispatchEvent(new CustomEvent("openCreatorProfile", {
              detail: { username: uname || creatorHandle, ...(opts || { autoSubscribe: true }) }
            }));
          }
        });
        return;
      }
      if (!video.is_group || activeGroup) {
        playVideo(video);
        return;
      }
    }

    if (video.is_group && !activeGroup) {
      scrollPositionRef.current = getScrollY();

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
          creatorName: getPostDisplayName(video),
          creatorHandle: video.uploader_handle || video.uploader_name || "",
          avatarUrl: video.avatar_url || "",
          uploaderId: video.uploader_id || null,
          isVerified: Boolean(video.is_verified),
          videos: cleanGroupVideos
        };
        setActiveGroup(groupData);
        activeGroupRef.current = groupData;

        // Push history entry for the album
        window.history.pushState(
          { ...(window.history.state || {}), albumOpen: true },
          document.title,
          window.location.href
        );
        
        setScrollY(0);

      } catch (err) {
        showToast("🚨 Failed to load album contents.", "error");
      }
      return;
    }

    const videoKey = `${video.chat_id}:${video.message_id}`;
    
    if (unlockedVideos.has(videoKey)) { 
      playVideo(video); 
      return; 
    }

    const nextSet = new Set(unlockedVideos);
    nextSet.add(videoKey);
    setUnlockedVideos(nextSet);
    localStorage.setItem("unlockedVideos", JSON.stringify([...nextSet]));

    // 🟢 Centralized Ad & Smartlink Management (Reduced frequency, cooldown & VIP exemption)
    await triggerSmartlinkIfEligible(user, e);
    playVideo(video);
  }, [user, unlockedVideos, activeGroup]);

  handleOpenVideoRef.current = handleOpenVideo;
  const onCardOpen = useCallback((vData, e) => {
    handleOpenVideoRef.current?.(vData, e);
  }, []);
  
  useEffect(() => {
    if (activeGroup) {
      wasGroupOpenRef.current = true;
      return;
    }
    if (!wasGroupOpenRef.current) return;
    wasGroupOpenRef.current = false;
    const savedY = scrollPositionRef.current || 0;
    requestAnimationFrame(() => {
      setScrollY(savedY);
    });
  }, [activeGroup, setScrollY]);

  useEffect(() => {
    if (!isActive || loading || videos.length === 0) return;
    const prefetch = async () => {
      const neighbors = [(activeTab + 1) % APP_CONFIG.categories.length, (activeTab - 1 + APP_CONFIG.categories.length) % APP_CONFIG.categories.length];
      for (const idx of neighbors) {
        const cat = APP_CONFIG.categories[idx];
        if (!videoCache[cat]) {
          try {
            const fetchCat = cat === "trends" ? `${cat}&timeframe=${trendsTimeframe}` : cat;
            let prefetchUrl = `${APP_CONFIG.apiUrl}/api/videos?category=${fetchCat}&limit=${fetchLimit}`;
            if (cat === "premium") {
              prefetchUrl += `&sort=random`;
            } else if (cat === "trends") {
              prefetchUrl += `&sort=trending`;
            } else {
              prefetchUrl += `&sort=for_you`;
            }
            const res = await fetch(prefetchUrl, { headers: getAuthAndViewerHeaders() });
            if (res.ok) {
              const data = await res.json();
              updateCache(cat, data.videos);
              warmGalleryThumbnails(data.videos, { limit: 12 });
            }
          } catch (e) {}
        }
      }
    };
    const timer = setTimeout(prefetch, 2000);
    return () => clearTimeout(timer);
  }, [isActive, activeTab, loading, videos, videoCache, updateCache, fetchLimit, trendsTimeframe]);

  // 🟢 TikTok-style lookahead infinite scroll: triggers 1600px before bottom to flush pre-buffered pages in 0ms
  useEffect(() => {
    if (!isActive || activeGroup || loading || loadingMore || !hasMore || isChangingTab) return;
    const sentinel = homeLoadSentinelRef.current;
    if (!sentinel) return;

    const rootEl = isDesktop ? scrollContainerRef.current : null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMore();
        }
      },
      { root: rootEl, rootMargin: "1600px 0px", threshold: 0 }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isActive, activeGroup, loading, loadingMore, hasMore, isChangingTab, isDesktop, loadMore]);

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
        if (!activeGroupRef.current) {
          scrollPositionRef.current = currentY;
          const curCat = APP_CONFIG.categories[activeCategoryRef.current];
          if (curCat) categoryScrollRef.current[curCat] = currentY;
        }

        const updateMobileChrome = (hide) => {
          if (isMobileHeaderHiddenRef.current !== hide) {
            applyMobileHeaderHidden(hide);
            setHideFooter(hide);
          }
        };

        if (currentY < 60) {
          if (isDesktop) setIsUIHidden((prev) => (prev ? false : prev));
          else updateMobileChrome(false);
        } else if (currentY > lastScrollY.current + 44) {
          if (isDesktop) setIsUIHidden((prev) => (!prev ? true : prev));
          else updateMobileChrome(true);
        } else if (currentY < lastScrollY.current - 36) {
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
  }, [isDesktop, isActive, isAnyModalOpen, getScrollY, applyMobileHeaderHidden, setHideFooter]);

  const getSavedHomeScrollY = useCallback(() => {
    if (activeGroupRef.current) return 0;
    const curCat = APP_CONFIG.categories[activeCategoryRef.current];
    return (curCat ? categoryScrollRef.current[curCat] : undefined) ?? scrollPositionRef.current ?? 0;
  }, []);

  useRestoreScrollAfterOverlay({
    isActive,
    isBlocked: isAnyModalOpen || !isActive,
    isDesktop,
    getSavedY: getSavedHomeScrollY,
    getScrollY,
    setScrollY
  });

  useEffect(() => {
    if (isActive) {
      setIsUIHidden(false);
      applyMobileHeaderHidden(false);
      setHideFooter(false);
    }
  }, [isActive, applyMobileHeaderHidden, setHideFooter]);

  useEffect(() => {
    if (isDesktop) setHideFooter(shouldHideUI);
    return () => setHideFooter(false);
  }, [isDesktop, shouldHideUI, setHideFooter]);

  useEffect(() => {
    expandApp();
    const handleResize = () => {
      const nextWidth = window.innerWidth;
      setWindowWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleVideoDeleted = (event) => {
      const deletedId = String(event.detail);

      setVideoCache(prevCache => {
        const newCache = { ...prevCache };
        Object.keys(newCache).forEach(category => {
          newCache[category] = newCache[category].filter(v => 
            String(v.id) !== deletedId && String(v.message_id) !== deletedId
          );
        });
        return newCache;
      });

      setActiveGroup(prevGroup => {
        if (!prevGroup) return null;
        return {
          ...prevGroup,
          videos: prevGroup.videos.filter(v => 
            String(v.id) !== deletedId && String(v.message_id) !== deletedId
          )
        };
      });
      
      setPremiumPool(prevPool => 
        prevPool.filter(v => String(v.id) !== deletedId && String(v.message_id) !== deletedId)
      );
    };

    const handleVideoUpdated = (e) => {
      const { id, message_id, caption, category } = e.detail || {};
      const targetId = String(id || message_id);
      if (!targetId) return;

      const updateList = (list) => (list || []).map(v => {
        if (String(v.id) === targetId || String(v.message_id) === targetId) {
          return { ...v, caption: caption ?? v.caption, category: category ?? v.category };
        }
        return v;
      });

      setVideoCache(prevCache => {
        const newCache = { ...prevCache };
        Object.keys(newCache).forEach(cat => {
          newCache[cat] = updateList(newCache[cat]);
        });
        return newCache;
      });

      setActiveGroup(prevGroup => {
        if (!prevGroup) return null;
        return {
          ...prevGroup,
          videos: updateList(prevGroup.videos)
        };
      });

      setPremiumPool(prevPool => updateList(prevPool));
    };

    const handleVideoNotInterested = (e) => {
      const targetId = String(e.detail?.message_id || e.detail?.id || "");
      if (!targetId) return;
      setVideoCache(prevCache => {
        const newCache = { ...prevCache };
        Object.keys(newCache).forEach(cat => {
          newCache[cat] = newCache[cat].filter(v => String(v.id) !== targetId && String(v.message_id) !== targetId);
        });
        return newCache;
      });
      setPremiumPool(prevPool => prevPool.filter(v => String(v.id) !== targetId && String(v.message_id) !== targetId));
    };

    window.addEventListener('videoDeleted', handleVideoDeleted);
    window.addEventListener('videoUpdated', handleVideoUpdated);
    window.addEventListener('videoNotInterested', handleVideoNotInterested);
    return () => {
      window.removeEventListener('videoDeleted', handleVideoDeleted);
      window.removeEventListener('videoUpdated', handleVideoUpdated);
      window.removeEventListener('videoNotInterested', handleVideoNotInterested);
    };
  }, []);
  
  const handleRefresh = async () => {
    premiumInjectionMap.current.clear(); 
    premiumTracker.current = 0;
    setActiveGroup(null); 
    window.location.reload();
  };

  const actualVideosToDisplay = useMemo(() => {
    if (activeGroup) {
      return (activeGroup.videos || []).map(v => ({
        ...v,
        is_group: false,
        group_count: 1
      }));
    }
    return rawVideosToDisplay;
  }, [activeGroup, rawVideosToDisplay]);

  const previewThumbnails = useMemo(() => {
    if (!actualVideosToDisplay || actualVideosToDisplay.length === 0) return [];
    
    const shuffled = [...actualVideosToDisplay].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, 3);
    
    return selected.map(v => {
      let url = v.thumbnail_url;
      if (!url) return null;
      if (url.startsWith('/')) {
        url = `${APP_CONFIG.apiUrl}${url}`;
      }
      return url;
    }).filter(Boolean); 
  }, [actualVideosToDisplay]);

  return (
    <div style={{
      background: "var(--bg-color)",
      minHeight: isDesktop ? "100dvh" : "100svh",
      display: "flex",
      flexDirection: "column",
      overflow: isDesktop ? "hidden" : "visible",
      position: "relative"
    }}>
      
      <div
        ref={!isDesktop ? mobileHeaderRef : null}
        style={{
          position: "fixed",
          top: 0, left: 0, right: 0,
          height: isDesktop ? "60px" : "auto",
          zIndex: 1000,
          willChange: "transform",
          transition: "transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)",
          transform: (isDesktop ? shouldHideUI : isMobileHeaderHiddenRef.current)
            ? "translate3d(0, -100%, 0)"
            : "translate3d(0, 0, 0)",
          pointerEvents: (isDesktop ? shouldHideUI : isMobileHeaderHiddenRef.current) ? "none" : "auto", 
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-color)" 
        }}
      >
        <AppHeader 
          tab="home"
          isDesktop={isDesktop} 
          searchTerm={searchTerm} 
          setSearchTerm={setSearchTerm} 
          user={user} 
          onProfileClick={onProfileClick} 
          suggestions={sidebarSuggestions} 
          onVideoClick={(v, e) => handleOpenVideo(v, e)} 
          onCreatorClick={onCreatorClick}
        />

        {!isDesktop && (
          <div style={mobileNavWrapper}>
            <nav 
              ref={tabsNavRef}
              className="slidable-category-tabs"
              onScroll={handleTabsScroll}
              style={{
                ...mobileNavStyle,
                ...getNavMaskStyle()
              }}
            >
              {APP_CONFIG.tabs.map((tab, index) => (
                <button 
                  key={index} 
                  ref={el => tabRefs.current[index] = el}
                  onClick={() => handleMobileTabButtonPress(index)} 
                  style={tabButtonStyle}
                >
                  <span style={getTabStyle(index)}>
                    {formatCategoryLabel(tab.label)}
                  </span>
                </button>
              ))}
              <div 
                ref={homeIndicatorRef}
                style={{ 
                  ...indicatorStyle, 
                  transform: `translate3d(${indicatorStyleState.left}px, 0, 0)`, 
                  width: `${indicatorStyleState.width}px` 
                }}
              >
                <div style={indicatorPillStyle} />
              </div>
            </nav>
          </div>
        )}
      </div>
      
      <div style={{ display: "flex", flex: 1, position: "relative" }}>
        
        {isDesktop && (
          <div style={{
            width: "80px",
            flexShrink: 0,
            position: "sticky",
            top: shouldHideUI ? "0px" : "60px",
            height: shouldHideUI ? "100vh" : "calc(100vh - 60px)",
            zIndex: 110,
            transition: "top 0.3s cubic-bezier(0.4, 0, 0.2, 1), height 0.3s cubic-bezier(0.4, 0, 0.2, 1)"
          }}>
            <nav style={sidebarStyle}>
              {APP_CONFIG.tabs.map((tab, index) => (
                <button 
                  key={index} 
                  onClick={() => handleTabClick(index)} 
                  className="desktop-category-btn"
                  style={{ 
                    ...desktopTabButtonStyle, 
                    background: activeTab === index ? "#17191d" : "transparent", 
                    color: activeTab === index ? "#f3f4f6" : "#9ca3af",
                    border: "none"
                  }}
                  aria-label={formatCategoryLabel(tab.label)}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {tab.icon}
                  </div>
                  <div className="desktop-category-popout">
                    {formatCategoryLabel(tab.label)}
                  </div>
                </button>
              ))}
            </nav>
          </div>
        )}

        <div style={{ flex: 1, minWidth: 0 }}>
          <PullToRefresh scrollRef={isDesktop ? scrollContainerRef : null} useWindowScroll={!isDesktop} onRefresh={handleRefresh}>
            <div 
            ref={isDesktop ? scrollContainerRef : mobileFeedWrapRef}
            style={isDesktop ? { 
              touchAction: "pan-y", 
              overscrollBehaviorY: "contain", 
              overflowAnchor: "none",
              height: "100vh", 
              overflowY: "auto", 
              paddingBottom: "0px",
            } : {
              touchAction: "pan-y",
              overflowAnchor: "none",
              overflowX: "clip",
              minHeight: "100svh"
            }}>
              <div
                style={{ 
                  paddingTop: isDesktop ? "76px" : "92px", 
                  paddingBottom: "80px",
                  overflowX: "clip"
                }}>
                 
                 {activeGroup && (
                   <div style={{ ...groupHeaderStyle, marginLeft: isDesktop ? "25px" : "15px", marginRight: isDesktop ? "25px" : "15px" }}>
                     <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", gap: "12px" }}>
                       <button onClick={handleCloseGroup} style={backButtonStyle}>
                         <ArrowLeft size={22} strokeWidth={2.4} color="#f4f4f5" />
                         <span>Back to {currentCategory.toUpperCase()}</span>
                       </button>
                       <span style={groupTitleStyle}>
                         <Layers size={12} color="#d4d4d8" />
                         <span>{activeGroup.videos.length} clips</span>
                       </span>
                     </div>
                     {(activeGroup.creatorHandle || activeGroup.title) && (
                       <div style={{ display: "flex", flexDirection: "column", gap: "6px", width: "100%", marginTop: "4px", minWidth: 0 }}>
                         {activeGroup.creatorHandle && (
                           <button
                             type="button"
                             onClick={() => {
                               if (onCreatorClick) onCreatorClick(activeGroup.creatorHandle);
                               else window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: activeGroup.creatorHandle }));
                             }}
                             style={{
                               display: "flex",
                               alignItems: "center",
                               gap: "10px",
                               background: "none",
                               border: "none",
                               padding: "2px 0",
                               cursor: "pointer",
                               color: "#f4f4f5",
                               maxWidth: "100%",
                               minWidth: 0,
                               textAlign: "left"
                             }}
                           >
                             <img
                               src={resolveAvatar(activeGroup.avatarUrl, activeGroup.creatorName, activeGroup.uploaderId || activeGroup.creatorHandle)}
                               alt=""
                               loading="eager"
                               onError={(e) => handleAvatarError(e, activeGroup.creatorName, activeGroup.uploaderId || activeGroup.creatorHandle)}
                               style={{
                                 width: "32px",
                                 height: "32px",
                                 minWidth: "32px",
                                 minHeight: "32px",
                                 flexShrink: 0,
                                 borderRadius: "50%",
                                 objectFit: "cover",
                                 background: "#27272a",
                                 border: "1px solid rgba(255,255,255,0.14)"
                               }}
                             />
                             <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                               <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                                 <span style={{ fontSize: "13.5px", fontWeight: "700", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                   {activeGroup.creatorName || activeGroup.creatorHandle}
                                 </span>
                                 {activeGroup.isVerified && <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />}
                               </div>
                               <span style={{ fontSize: "12px", color: "#9ca3af", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                 @{String(activeGroup.creatorHandle).replace(/^@/, "")}
                               </span>
                             </div>
                           </button>
                         )}
                         {activeGroup.title && activeGroup.title !== "Collection" && (
                           <span style={{ fontSize: "13px", color: "#a1a1aa", lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>
                             {activeGroup.title}
                           </span>
                         )}
                       </div>
                     )}
                   </div>
                 )}

                 {isDesktop || activeGroup ? (
                   <div style={{ paddingLeft: isDesktop ? "25px" : "15px", paddingRight: isDesktop ? "25px" : "15px" }}>
                     <div
                       key={activeGroup ? "home-group" : `home-cat-${currentCategory}`}
                       className={
                         activeGroup
                           ? "nhm-sub-forward-in"
                           : tabSlideDir === "forward"
                             ? "nhm-sub-forward-in"
                             : tabSlideDir === "backward"
                               ? "nhm-sub-backward-in"
                               : ""
                       }
                       data-home-video-grid="true"
                       style={{ 
                         display: "grid", 
                         gridTemplateColumns: isDesktop ? "repeat(5, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))", 
                         gap: isDesktop ? "20px" : "10px",
                         alignItems: "start"
                       }}
                     >
                        {actualVideosToDisplay.map((v, idx) => (
                          <VideoCard 
                            key={`${v.chat_id}:${v.message_id}`} 
                            video={v} 
                            priority={idx < (isDesktop ? 10 : 6)}
                            isAnyModalOpen={isAnyModalOpen || !isActive}
                            onOpen={onCardOpen} 
                          />
                        ))}
                        
                        {(loading || isChangingTab) && !activeGroup && actualVideosToDisplay.length === 0 && (
                          [...Array(fetchLimit)].map((_, i) => <div key={i} style={skeletonSocket} />)
                        )}
                        {loadingMore && !activeGroup && actualVideosToDisplay.length > 0 && (
                          [...Array(isDesktop ? 5 : 4)].map((_, i) => <div key={`more-skel-${i}`} style={skeletonSocket} />)
                        )}
                     </div>
                   </div>
                 ) : (
                   <SwipeTabPager
                     ref={homePagerRef}
                     gestureTargetRef={mobileFeedWrapRef}
                     stickyAnchorRef={mobileHeaderRef}
                     stickyTopOffset={92}
                     activeIndex={activeTab}
                     count={APP_CONFIG.tabs.length}
                     enabled={!isDesktop && isActive && !isAnyModalOpen && !activeGroup}
                     getPaneScrollY={(idx) => categoryScrollRef.current[APP_CONFIG.categories[idx]] || 0}
                     onDragProgress={handleHomeSwipeProgress}
                     onChange={(nextIndex, dir) => {
                       setTabSlideDir(dir);
                       handleTabClick(nextIndex);
                     }}
                     renderPane={(paneIdx, { isActive: isPaneActive, isAdjacent }) => {
                       const paneCat = APP_CONFIG.categories[paneIdx];
                       const paneVideos = isPaneActive
                         ? actualVideosToDisplay
                         : (videoCache[paneCat] || []).slice(0, 10);
                       const showSkeletons = isPaneActive
                         ? (loading || isChangingTab) && paneVideos.length === 0
                         : paneVideos.length === 0;
                       return (
                         <div style={{ paddingLeft: "15px", paddingRight: "15px", boxSizing: "border-box" }}>
                           <div
                             data-home-video-grid={isPaneActive ? "true" : undefined}
                             style={{
                               display: "grid",
                               gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                               gap: "10px",
                               alignItems: "start"
                             }}
                           >
                             {paneVideos.map((v, idx) => (
                               <VideoCard
                                 key={`${paneCat}:${v.chat_id}:${v.message_id}`}
                                 video={v}
                                 priority={isPaneActive && idx < 6}
                                 isAnyModalOpen={isAnyModalOpen || !isActive || isAdjacent}
                                 onOpen={onCardOpen}
                               />
                             ))}
                             {showSkeletons &&
                               [...Array(isAdjacent ? 8 : fetchLimit)].map((_, i) => (
                                 <div key={`${paneCat}-skel-${i}`} style={skeletonSocket} />
                               ))}
                             {isPaneActive && loadingMore && paneVideos.length > 0 &&
                               [...Array(4)].map((_, i) => <div key={`more-skel-${i}`} style={skeletonSocket} />)}
                           </div>
                         </div>
                       );
                     }}
                   />
                 )}

                 {!activeGroup && hasMore && actualVideosToDisplay.length > 0 && (
                   <div ref={homeLoadSentinelRef} style={{ height: "1px", width: "100%", pointerEvents: "none" }} aria-hidden="true" />
                 )}

                 {actualVideosToDisplay.length > 0 && !activeGroup && !isSessionAdExempt(user) && (
                   <ExoClickWidget />
                 )}
                 
                 {(!loading && !loadingMore && !isChangingTab && !activeGroup && hasMore) && actualVideosToDisplay.length > 0 && (
                   <button onClick={loadMore} style={{ ...showMoreButtonStyle, opacity: 0.72, padding: "12px 18px" }}>
                     {previewThumbnails.length > 0 && (
                       <div style={{ display: 'flex', alignItems: 'center' }}>
                         {previewThumbnails.map((thumb, i) => (
                           <div 
                             key={i} 
                             style={{
                               width: '28px',
                               height: '28px',
                               borderRadius: '50%',
                               marginLeft: i === 0 ? '0' : '-10px',
                               border: '2px solid #1c1c1e',
                               backgroundImage: `url(${thumb})`,
                               backgroundSize: 'cover',
                               backgroundPosition: 'center',
                               backgroundColor: '#333',
                               zIndex: 3 - i
                             }} 
                           />
                         ))}
                       </div>
                     )}
                     <span>Load more videos</span>
                   </button>
                 )}
              </div>
              
              {actualVideosToDisplay.length > 0 && (
                <div style={seoFooterStyle}>
                  Join the largest community of Unlimited Naija <br />homemade videos and hottest models.<br />
                  Daily updates ensure you always get the best <br />quality full length Naija xxx.
                </div>
              )}

              {actualVideosToDisplay.length > 0 && <LegalFooter />}
            </div>
          </PullToRefresh>
        </div>

        {isDesktop && (
          <DesktopRightSidebar
            user={user}
            showSearch={false}
            onCreatorClick={onCreatorClick}
            onVideoClick={(v) => handleOpenVideo(v)}
            onOpenDiscover={() => {
              window.dispatchEvent(new CustomEvent("openDiscoverCreatorsModal"));
            }}
            onSelectTopic={handleSelectTopic}
            onSearchSubmit={(q) => {
              window.dispatchEvent(new CustomEvent("openSearchModal", { detail: { query: q } }));
            }}
            style={{
              top: shouldHideUI ? "0px" : "60px",
              height: shouldHideUI ? "100vh" : "calc(100vh - 60px)",
              transition: "top 0.3s cubic-bezier(0.4, 0, 0.2, 1), height 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
              borderLeft: "none",
              flexShrink: 0
            }}
          />
        )}
      </div>

      <style>{`
        @keyframes bounce {
        0%, 20%, 50%, 80%, 100% { transform: translateY(0); }
        40% { transform: translateY(4px); }
        60% { transform: translateY(2px); }
        }

        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes pulse { 0% { opacity: 0.5; } 50% { opacity: 0.8; } 100% { opacity: 0.5; } }
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
        .custom-scrollbar:hover::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.2); }
        .slidable-category-tabs::-webkit-scrollbar { display: none; width: 0; height: 0; }
        .desktop-category-btn { position: relative; }
        .desktop-category-btn:hover { background-color: rgba(255, 255, 255, 0.08) !important; }
        .desktop-category-popout {
          position: absolute;
          left: calc(100% + 10px);
          top: 50%;
          transform: translateY(-50%) translateX(-6px);
          background-color: #14161b;
          border: none;
          color: #f4f4f5;
          font-size: 12.5px;
          font-weight: 600;
          font-family: var(--font-sans, 'Plus Jakarta Sans', 'Inter', sans-serif);
          letter-spacing: 0.01em;
          padding: 6px 14px;
          border-radius: 9999px;
          white-space: nowrap;
          pointer-events: none;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
          opacity: 0;
          visibility: hidden;
          transition: opacity 0.16s ease, transform 0.16s ease, visibility 0.16s;
          z-index: 1000;
        }
        .desktop-category-popout::before {
          content: "";
          position: absolute;
          left: -5px;
          top: 50%;
          transform: translateY(-50%);
          width: 0;
          height: 0;
          border-top: 5px solid transparent;
          border-bottom: 5px solid transparent;
          border-right: 5px solid #18181b;
        }
        .desktop-category-btn:hover .desktop-category-popout {
          opacity: 1;
          visibility: visible;
          transform: translateY(-50%) translateX(0);
        }
      `}</style>
    </div>
  );
}

// 🖌 STYLES
const skeletonSocket = { width: "100%", aspectRatio: "9/16", background: "#14161b", borderRadius: "10px", border: "1px solid rgba(255, 255, 255, 0.04)", animation: "pulse 1.5s infinite" };
const mobileNavWrapper = { position: "relative", width: "100%", background: "var(--bg-color, #0a0b0d)", borderBottom: "none", zIndex: 1000 };
const mobileNavStyle = { display: "flex", alignItems: "center", overflowX: "auto", overflowY: "hidden", whiteSpace: "nowrap", scrollbarWidth: "none", msOverflowStyle: "none", WebkitOverflowScrolling: "touch", scrollBehavior: "smooth", position: "relative", padding: "0 8px" };
const tabButtonStyle = { flexShrink: 0, padding: "10px 10px 9px 10px", background: "none", border: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", position: "relative", cursor: "pointer", WebkitTapHighlightColor: "transparent", outline: "none" };
const indicatorStyle = { position: "absolute", bottom: 0, left: 0, display: "flex", justifyContent: "center", transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1)", pointerEvents: "none", zIndex: 2, willChange: "transform, width" };
const indicatorPillStyle = { width: "26px", height: "2px", borderRadius: "2px", background: "rgba(244, 244, 245, 0.88)" };
const sidebarStyle = { width: "80px", height: "100%", position: "absolute", top: 0, left: 0, display: "flex", flexDirection: "column", gap: "6px", background: "var(--bg-color, #0a0b0d)", borderRight: "none", padding: "16px 0", boxSizing: "border-box" };
const desktopTabButtonStyle = { display: "flex", alignItems: "center", justifyContent: "center", position: "relative", border: "none", borderRadius: "9999px", cursor: "pointer", width: "calc(100% - 16px)", margin: "0 8px", height: "46px", transition: "background-color 0.2s ease, color 0.2s ease", outline: "none" };
const showMoreButtonStyle = { 
  position: "relative", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  gap: "10px",
  margin: "30px 0",
  background: "#181a20", 
  color: "#f3f4f6", 
  padding: "14px 20px",
  borderRadius: "9999px",
  border: "none",
  fontWeight: "600",
  fontSize: "13.5px",
  letterSpacing: "0.02em",
  cursor: "pointer", 
  width: "100%", 
  transition: "border-color 0.2s ease, background-color 0.2s ease" 
};
const groupHeaderStyle = { display: "flex", flexDirection: "column", padding: "0 0 14px 0", marginBottom: "16px", borderBottom: "1px solid rgba(255,255,255,0.08)" };
const backButtonStyle = { display: "inline-flex", alignItems: "center", gap: "8px", background: "none", border: "none", color: "#f4f4f5", fontSize: "14.5px", fontWeight: "700", cursor: "pointer", padding: "8px 12px 8px 0", minHeight: "48px", minWidth: "48px", borderRadius: "9999px", WebkitTapHighlightColor: "transparent" };
const groupTitleStyle = { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", color: "#e4e4e7", fontWeight: "600", background: "#18181b", border: "1px solid rgba(255,255,255,0.08)", padding: "5px 10px", borderRadius: "9999px", fontVariantNumeric: "tabular-nums" };
const seoFooterStyle = { padding: "20px 25px", fontSize: "12px", color: "#666", textAlign: "center", lineHeight: "1.6", maxWidth: "800px", margin: "20px auto 0", borderTop: "1px solid rgba(255,255,255,0.05)" };

const ExoClickWidget = () => {
  useEffect(() => {
    if (!document.querySelector('script[src="https://a.magsrv.com/ad-provider.js"]')) {
      const script = document.createElement('script');
      script.src = "https://a.magsrv.com/ad-provider.js";
      script.async = true;
      script.type = "application/javascript";
      document.body.appendChild(script);
    }
    window.AdProvider = window.AdProvider || [];
    window.AdProvider.push({"serve": {}});
  }, []);

  return (
    <div style={{ width: "100%", marginTop: "20px", marginBottom: "20px" }}>
      <ins className="eas6a97888e20" data-zoneid={APP_CONFIG.exoClickZoneId} style={{ display: "block", width: "100%" }}></ins>
    </div>
  );
};