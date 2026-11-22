import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { ArrowUp, ArrowLeft, ChevronsDown } from "lucide-react";
import AppHeader from "../components/AppHeader";
import DesktopRightSidebar from "../components/DesktopRightSidebar";
import VideoCard from "../components/VideoCard";
import PullToRefresh from "../components/PullToRefresh"; 
import { useVideos } from "../hooks/useVideos";
import { expandApp } from "../utils/telegram";
import { triggerSmartlinkIfEligible } from "../utils/adManager";
import LegalFooter from "../components/LegalFooter";
import { APP_CONFIG } from "../config"; 
import { isUserSubscribedToCreator, getVideoCreatorHandle, isUserAdExempt } from "../utils/subscription"; 
import { showToast, promptLogin } from "../utils/toast"; 
import { isBackgroundScrollLocked } from "../utils/scrollLock";
import {
  getAuthAndViewerHeaders,
  getInitialHomeCategoryIndex,
  rememberHomeCategory
} from "../utils/viewer";

const MAX_CACHE_SIZE = 4;
const TREND_TIMEFRAMES = ["all_time", "monthly", "weekly"];
const CATEGORY_FEED_MODES = ["for_you", "weekly_best", "recent"];

export default function Home({ user, isActive = true, onProfileClick, setHideFooter, setActiveVideo, setShowPaywall, onCreatorClick }) {
  // 🟢 Initialize category tab from URL search params, remembered tab, or user preferred interests
  const [activeTab, setActiveTab] = useState(() =>
    getInitialHomeCategoryIndex(APP_CONFIG.categories, user)
  ); 
  const [trendsTimeframe, setTrendsTimeframe] = useState(() => TREND_TIMEFRAMES[Math.floor(Math.random() * TREND_TIMEFRAMES.length)]);

  // 🟢 Personalized default ("for_you") for core categories; reselecting tab cycles modes
  const [categoryFeedModes, setCategoryFeedModes] = useState(() => ({
    knacks: "for_you",
    baddies: "for_you",
    hotties: "for_you",
    amateurs: "for_you"
  }));

  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [unlockedVideos, setUnlockedVideos] = useState(new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [videoCache, setVideoCache] = useState({});
  const [cacheOrder, setCacheOrder] = useState([]); 
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [isChangingTab, setIsChangingTab] = useState(false);
  const [activeGroup, setActiveGroup] = useState(null);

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
  const scrollPositionRef = useRef(0);
  const categoryScrollRef = useRef({});
  const wasGroupOpenRef = useRef(false);
  const lastScrollY = useRef(0);

  const currentCategory = APP_CONFIG.categories[activeTab];
  const isDesktop = windowWidth > 1024;
  
  const shouldHideUI = isUIHidden;
  const fetchLimit = isDesktop ? 15 : 12;
  
  const categoryForFetch = currentCategory === "trends" 
    ? `${currentCategory}&timeframe=${trendsTimeframe}` 
    : (["knacks", "baddies", "hotties", "amateurs"].includes(currentCategory)
        ? `${currentCategory}&sort=${categoryFeedModes[currentCategory] || "for_you"}`
        : currentCategory);

  const { videos, sidebarSuggestions, loading, loadMore } = useVideos(categoryForFetch, fetchLimit);

  // 🟢 Slidable Category Tabs & TikTok-Style Sliding Indicator
  const tabsNavRef = useRef(null);
  const tabRefs = useRef([]);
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

  // 🟢 TikTok-Style Touch Gesture Swipe Detection (Horizontal swipe across feed)
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e) => {
    if (activeGroup) return; // Don't swipe tabs if viewing an album group
    const touchEndX = e.changedTouches[0].clientX;
    const touchEndY = e.changedTouches[0].clientY;
    const deltaX = touchEndX - touchStartX.current;
    const deltaY = touchEndY - touchStartY.current;

    // Intentional horizontal swipe detection (>65px and dominant over vertical)
    if (Math.abs(deltaX) > 65 && Math.abs(deltaX) > Math.abs(deltaY) * 1.6) {
      if (deltaX < 0 && activeTab < APP_CONFIG.tabs.length - 1) {
        handleTabClick(activeTab + 1);
      } else if (deltaX > 0 && activeTab > 0) {
        handleTabClick(activeTab - 1);
      }
    }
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
        color: "#d4d4d8",
        fontWeight: "700",
        textShadow: "none",
        letterSpacing: "0.15px",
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
       const isCorrectCategory = currentCategory === "trends" 
         || videos[0].category === currentCategory 
         || (currentCategory === "amateurs" && (videos[0].category === "amateurs" || videos[0].category === "amateur"));
       if (isCorrectCategory) {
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
    // 🟢 Prevent the system from improperly caching the previous tab's videos as "Trends"
    if (!loading && videos?.length > 0 && isVideosFresh) {
      const isCorrectCategory = currentCategory === "trends" || videos[0].category === currentCategory;
      if (isCorrectCategory) {
        updateCache(currentCategory, videos);
      }
    }
  }, [videos, currentCategory, loading, updateCache, isVideosFresh]);

  const getScrollY = useCallback(() => {
    if (isDesktop && scrollContainerRef.current) {
      return scrollContainerRef.current.scrollTop || 0;
    }
    return window.scrollY || document.documentElement.scrollTop || 0;
  }, [isDesktop]);

  const setScrollY = useCallback((y, smooth = false) => {
    if (isDesktop && scrollContainerRef.current) {
      if (smooth) scrollContainerRef.current.scrollTo({ top: y, behavior: "smooth" });
      else scrollContainerRef.current.scrollTop = y;
    } else {
      window.scrollTo({ top: y, behavior: smooth ? "smooth" : "auto" });
    }
  }, [isDesktop]);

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

    const prevCat = APP_CONFIG.categories[activeCategoryRef.current];
    if (prevCat && !isBackgroundScrollLocked()) {
      categoryScrollRef.current[prevCat] = getScrollY();
    }

    setIsChangingTab(true); 
    setActiveTab(index);
    activeCategoryRef.current = index;
    
    const catName = APP_CONFIG.categories[index];
    rememberHomeCategory(catName);
    let shouldResetCategoryScroll = false;
    if (catName === "trends") {
      const newTimeframe = TREND_TIMEFRAMES[Math.floor(Math.random() * TREND_TIMEFRAMES.length)];
      setTrendsTimeframe(newTimeframe);
      
      // 🟢 Always clear the cache for Trends so it pulls fresh data/timeframes on each visit
      setVideoCache(prev => {
        const newCache = { ...prev };
        delete newCache["trends"];
        return newCache;
      });
      shouldResetCategoryScroll = !fromHistory;
    } else if (["knacks", "baddies", "hotties", "amateurs"].includes(catName)) {
      // 🎲 Randomly select one of the 3 modes: random feed, best performing for the week, most recent posts
      const newMode = CATEGORY_FEED_MODES[Math.floor(Math.random() * CATEGORY_FEED_MODES.length)];
      setCategoryFeedModes(prev => ({ ...prev, [catName]: newMode }));
      
      // 🟢 Clear the cache for this category so each visit loads the freshly picked randomized feed mode
      setVideoCache(prev => {
        const newCache = { ...prev };
        delete newCache[catName];
        return newCache;
      });
      shouldResetCategoryScroll = !fromHistory;
    } else if (catName === "premium" && !fromHistory) {
      // 🟢 Always clear the cache for VIP/Premium on direct click so it generates a fresh random seed and feed
      setVideoCache(prev => {
        const newCache = { ...prev };
        delete newCache["premium"];
        return newCache;
      });
      shouldResetCategoryScroll = true;
    }

    const nextY = shouldResetCategoryScroll ? 0 : (categoryScrollRef.current[catName] || 0);
    if (shouldResetCategoryScroll) {
      categoryScrollRef.current[catName] = 0;
    }
    scrollPositionRef.current = nextY;
    requestAnimationFrame(() => setScrollY(nextY));

    if (!fromHistory) {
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

  // 🟢 Handle topic / category selection from DesktopRightSidebar
  const handleSelectTopic = useCallback((catId) => {
    if (!catId) return;
    const catIndex = APP_CONFIG.categories.findIndex(
      (c) => c.toLowerCase() === String(catId).toLowerCase()
    );
    if (catIndex !== -1) {
      handleTabClick(catIndex);
    } else {
      window.location.href = `/?tab=explore&category=${encodeURIComponent(catId)}`;
    }
  }, [handleTabClick]);

  // 🟢 Normalize initial history state for Home category
  useEffect(() => {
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
        scrollToTop();
        const currentCat = APP_CONFIG.categories[activeCategoryRef.current];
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
      if (!res.ok) throw new Error("Server error");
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

    if (video.is_group && !activeGroup) {
      scrollPositionRef.current = getScrollY();

      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/group?media_group_id=${video.media_group_id}`);
        const groupVideos = await res.json();
        
        const cleanGroupVideos = Array.isArray(groupVideos)
          ? groupVideos.map(v => ({ ...v, is_group: false, group_count: 1 }))
          : [];

        const groupData = {
          title: video.caption || "Collection",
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

    if (video.category === "premium" || video.is_premium) {
      const hasAccess = isUserSubscribedToCreator(user, video);
      if (!hasAccess) {
        const token = localStorage.getItem("token");
        if (!token) {
          promptLogin("subscribe");
          return;
        }
        const creatorHandle = getVideoCreatorHandle(video);
        window.dispatchEvent(new CustomEvent("openCreatorProfile", {
          detail: { username: creatorHandle, autoSubscribe: true }
        }));
        return;
      }
      playVideo(video);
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
            }
          } catch (e) {}
        }
      }
    };
    const timer = setTimeout(prefetch, 5000);
    return () => clearTimeout(timer);
  }, [isActive, activeTab, loading, videos, videoCache, updateCache, fetchLimit, trendsTimeframe]);

  useEffect(() => {
    const target = isDesktop ? scrollContainerRef.current : window;
    if (!target) return;

    const handleScroll = () => {
      if (!isActive || isBackgroundScrollLocked()) return;
      const currentY = getScrollY();
      if (!activeGroupRef.current) {
        scrollPositionRef.current = currentY;
        const curCat = APP_CONFIG.categories[activeCategoryRef.current];
        if (curCat) categoryScrollRef.current[curCat] = currentY;
      }
      setShowScrollTop(prev => {
        const next = currentY > 400;
        return prev !== next ? next : prev;
      });

      if (currentY < 50) {
        setIsUIHidden(prev => prev ? false : prev);
      } else if (currentY > lastScrollY.current + 30) {
        setIsUIHidden(prev => !prev ? true : prev);
      } else if (currentY < lastScrollY.current - 30) {
        setIsUIHidden(prev => prev ? false : prev);
      }

      lastScrollY.current = currentY;
    };

    target.addEventListener("scroll", handleScroll, { passive: true });
    return () => target.removeEventListener("scroll", handleScroll);
  }, [isDesktop, isActive, getScrollY]);

  useEffect(() => {
    setHideFooter(shouldHideUI);
    return () => setHideFooter(false);
  }, [shouldHideUI, setHideFooter]);

  useEffect(() => {
    expandApp();
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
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
      minHeight: "100dvh",
      display: "flex",
      flexDirection: "column",
      overflow: isDesktop ? "hidden" : "visible",
      position: "relative"
    }}>
      
      <div style={{
        position: "fixed",
        top: 0, left: 0, right: 0,
        height: isDesktop ? "70px" : "auto",
        zIndex: 1000,
        transition: "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease",
        transform: shouldHideUI ? "translateY(-100%)" : "translateY(0)",
        opacity: shouldHideUI ? 0 : 1,
        pointerEvents: shouldHideUI ? "none" : "auto", 
        display: "flex",
        flexDirection: "column",
        background: "var(--bg-color)" 
      }}>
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
                  onClick={() => handleTabClick(index)} 
                  style={tabButtonStyle}
                >
                  <span style={getTabStyle(index)}>
                    {formatCategoryLabel(tab.label)}
                  </span>
                </button>
              ))}
              <div 
                style={{ 
                  ...indicatorStyle, 
                  transform: `translateX(${indicatorStyleState.left}px)`, 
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
            top: shouldHideUI ? "0px" : "70px",
            height: shouldHideUI ? "100vh" : "calc(100vh - 70px)",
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
                    background: activeTab === index ? "rgba(255,255,255,0.08)" : "transparent", 
                    color: activeTab === index ? "var(--primary-color)" : "#f4f4f5" 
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
            ref={isDesktop ? scrollContainerRef : null}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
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
              minHeight: "100dvh"
            }}>
              <div style={{ 
                 paddingTop: isDesktop ? "90px" : "115px", 
                 paddingLeft: isDesktop ? "25px" : "15px",
                 paddingRight: isDesktop ? "25px" : "15px",
                 paddingBottom: "80px"
              }}>
                 
                 {activeGroup && (
                   <div style={groupHeaderStyle}>
                     <button onClick={handleCloseGroup} style={backButtonStyle}>
                       <ArrowLeft size={24} strokeWidth={2.6} color="#f4f4f5" />
                       <span>Back to {currentCategory.toUpperCase()}</span>
                     </button>
                     <span style={groupTitleStyle}>{activeGroup.videos.length} clips in collection</span>
                   </div>
                 )}

                 <div style={{ 
                   display: "grid", 
                   gridTemplateColumns: isDesktop ? "repeat(5, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))", 
                   gap: isDesktop ? "20px" : "10px",
                   alignItems: "start", 
                   animation: "fadeIn 0.3s ease-out" 
                 }}>
                  
                    {actualVideosToDisplay.map((v, idx) => (
                      <VideoCard 
                        key={`${v.chat_id}:${v.message_id}`} 
                        video={v} 
                        priority={idx < 2}
                        onOpen={(vData, e) => handleOpenVideo(vData, e)} 
                      />
                    ))}
                    
                    {(loading || isChangingTab) && !activeGroup && actualVideosToDisplay.length === 0 && (
                      [...Array(fetchLimit)].map((_, i) => <div key={i} style={skeletonSocket} />)
                    )}
                 </div>

                 {actualVideosToDisplay.length > 0 && !activeGroup && !isUserAdExempt(user) && (
                   <ExoClickWidget />
                 )}
                 
                 {(!loading && !isChangingTab && !activeGroup) && actualVideosToDisplay.length > 0 && (
                   <button onClick={loadMore} style={showMoreButtonStyle}>
                     
                     {previewThumbnails.length > 0 && (
                       <div style={{ display: 'flex', alignItems: 'center' }}>
                         {previewThumbnails.map((thumb, i) => (
                           <div 
                             key={i} 
                             style={{
                               width: '32px',
                               height: '32px',
                               borderRadius: '50%',
                               marginLeft: i === 0 ? '0' : '-12px',
                               border: '2px solid #1c1c1e',
                               backgroundImage: `url(${thumb})`,
                               backgroundSize: 'cover',
                               backgroundPosition: 'center',
                               backgroundColor: '#333',
                               zIndex: 3 - i,
                               boxShadow: "0 2px 4px rgba(0,0,0,0.2)"
                             }} 
                           />
                         ))}
                       </div>
                     )}
                     
                     <span>See more videos</span>

                     <div style={{
                       position: "absolute",
                       bottom: "4px",
                       left: "0",
                       right: "0",
                       display: "flex",
                       justifyContent: "center",
                       pointerEvents: "none",
                       animation: "bounce 1.5s infinite" 
                     }}>
                       <ChevronsDown 
                         size={16} 
                         color="#8e8e8e" 
                         style={{ transform: "scaleX(3.5)" }} 
                       />
                     </div>
                     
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
              top: shouldHideUI ? "0px" : "70px",
              height: shouldHideUI ? "100vh" : "calc(100vh - 70px)",
              transition: "top 0.3s cubic-bezier(0.4, 0, 0.2, 1), height 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
              borderLeft: "1px solid var(--border-color)",
              flexShrink: 0
            }}
          />
        )}
      </div>

      {!isDesktop && (
        <button 
          onClick={scrollToTop} 
          style={{ ...scrollTopButtonStyle, opacity: showScrollTop ? 1 : 0, transform: showScrollTop ? "translateY(0)" : "translateY(20px)", pointerEvents: showScrollTop ? "auto" : "none" }}
        >
          <ArrowUp size={24} color="#d4d4d8" />
        </button>
      )}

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
          background-color: #18181b;
          border: 1px solid rgba(255, 255, 255, 0.12);
          color: #f4f4f5;
          font-size: 13px;
          font-weight: 700;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
          letter-spacing: -0.1px;
          padding: 6px 12px;
          border-radius: 8px;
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
const skeletonSocket = { width: "100%", aspectRatio: "9/16", background: "#1a1a1a", borderRadius: "12px", animation: "pulse 1.5s infinite" };
const mobileNavWrapper = { position: "relative", width: "100%", background: "var(--bg-color)", borderBottom: "1px solid var(--border-color)", zIndex: 1000 };
const mobileNavStyle = { display: "flex", alignItems: "center", overflowX: "auto", overflowY: "hidden", whiteSpace: "nowrap", scrollbarWidth: "none", msOverflowStyle: "none", WebkitOverflowScrolling: "touch", scrollBehavior: "smooth", position: "relative", padding: "0 8px" };
const tabButtonStyle = { flexShrink: 0, padding: "12px 9px 11px 9px", background: "none", border: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", position: "relative", cursor: "pointer", WebkitTapHighlightColor: "transparent", outline: "none" };
const indicatorStyle = { position: "absolute", bottom: 0, left: 0, display: "flex", justifyContent: "center", transition: "transform 0.3s cubic-bezier(0.25, 1, 0.5, 1), width 0.3s cubic-bezier(0.25, 1, 0.5, 1)", pointerEvents: "none", zIndex: 2 };
const indicatorPillStyle = { width: "22px", height: "3px", borderRadius: "3px", background: "var(--primary-color)" };
const sidebarStyle = { width: "80px", height: "100%", position: "absolute", top: 0, left: 0, display: "flex", flexDirection: "column", gap: "8px", background: "rgba(9, 9, 11, 0.85)", backdropFilter: "blur(12px)", borderRight: "1px solid var(--border-color)", padding: "20px 0", boxSizing: "border-box" };
const desktopTabButtonStyle = { display: "flex", alignItems: "center", justifyContent: "center", position: "relative", border: "none", borderRadius: "12px", cursor: "pointer", width: "calc(100% - 16px)", margin: "0 8px", height: "50px", transition: "all 0.15s ease", outline: "none" };
const showMoreButtonStyle = { 
  position: "relative", 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center", 
  gap: "10px", // Slightly tighter gap between text and thumbnails
  margin: "30px 0", // Tighter margins around the button
  background: "transparent", 
  color: "#d4d4d8", 
  padding: "10px 20px 18px 20px", // 🟢 Drastically reduced height
  borderRadius: "35px", // 🟢 Adjusted curve to look natural on a thinner button
  border: "1px solid rgba(255, 255, 255, 0.15)", // 🟢 Softer border color for a premium feel
  fontWeight: "700", // 🟢 Changed from 900 to 700 to look less bulky
  fontSize: "14px", // Sleeker text size
  cursor: "pointer", 
  width: "100%", 
  transition: "all 0.2s ease" 
};
const scrollTopButtonStyle = { position: "fixed", bottom: "30px", right: "10px", width: "50px", height: "50px", borderRadius: "50%", background: "var(--primary-color)", border: "none", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, cursor: "pointer" };
const groupHeaderStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 0 15px 0", marginBottom: "15px", borderBottom: "1px solid rgba(255,255,255,0.1)" };
const backButtonStyle = { display: "inline-flex", alignItems: "center", gap: "8px", background: "none", border: "none", color: "#d4d4d8", fontSize: "15px", fontWeight: "600", cursor: "pointer", padding: "8px 12px 8px 4px", minHeight: "44px", borderRadius: "8px", WebkitTapHighlightColor: "transparent" };
const groupTitleStyle = { fontSize: "13px", color: "#8e8e8e", fontWeight: "500" };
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