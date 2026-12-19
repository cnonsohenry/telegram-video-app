import { useEffect, useState, useCallback, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import AppToast from "./components/AppToast";
import GlobalUploadBanner from "./components/GlobalUploadBanner";
import DirectMessageIcon from "./components/DirectMessageIcon";
import {
  AtelierHomeGlyph,
  AtelierExploreGlyph,
  AtelierProfileGlyph
} from "./components/AtelierIdentity";
import TapLiveEffect from "./components/TapLiveEffect";
import { useAdZapper } from "./hooks/useAdZapper";
import { useMotionPresence, MOTION_DURATIONS } from "./hooks/useMotionPresence";
import { ShieldCheck } from "lucide-react";
import { triggerHaptic } from "./utils/haptics";

const TAB_ORDER = { home: 0, explore: 1, profile: 2, admin: 3 };

/**
 * Retries transient mobile dynamic import() failures before surfacing to ErrorBoundary,
 * preventing React.lazy from permanently caching a one-off network drop.
 */
const lazyWithRetry = (importer, retries = 2) =>
  lazy(async () => {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  });

const Home = lazyWithRetry(() => import("./pages/Home"));
const Explore = lazyWithRetry(() => import("./pages/Explore"));
const Profile = lazyWithRetry(() => import("./pages/Profile"));
const AdminDashboard = lazyWithRetry(() => import("./components/AdminDashboard"));
const AuthForm = lazyWithRetry(() => import("./components/AuthForm"));
const FullscreenPlayer = lazyWithRetry(() => import("./components/FullscreenPlayer"));
const PaywallModal = lazyWithRetry(() => import("./components/PaywallModal"));
const LegalPages = lazyWithRetry(() => import("./pages/LegalPages"));
import CommentSectionModal from "./components/CommentSectionModal";
const CreatorProfileModal = lazyWithRetry(() => import("./components/CreatorProfileModal"));
const ConfirmDialogModal = lazyWithRetry(() => import("./components/ConfirmDialogModal"));
const ShareSheetModal = lazyWithRetry(() => import("./components/ShareSheetModal"));
const LoginPromptModal = lazyWithRetry(() => import("./components/LoginPromptModal"));
const EmailVerificationModal = lazyWithRetry(() => import("./components/EmailVerificationModal"));
const DiscoverCreatorsModal = lazyWithRetry(() => import("./components/DiscoverCreatorsModal"));
const MessagesModal = lazyWithRetry(() => import("./components/MessagesModal"));
const NotificationsModal = lazyWithRetry(() => import("./components/NotificationsModal"));
const InterestOnboardingModal = lazyWithRetry(() => import("./components/InterestOnboardingModal"));
const StarStoreModal = lazyWithRetry(() => import("./components/StarStoreModal"));
const PremiumUnlockModal = lazyWithRetry(() => import("./components/PremiumUnlockModal"));
const SupportFeedbackModal = lazyWithRetry(() => import("./components/SupportFeedbackModal"));

import { APP_CONFIG } from "./config";
import { isUserSubscribedToCreator, getVideoCreatorHandle, isSessionAdExempt, syncStoredUnlocksFromUser } from "./utils/subscription";
import { openPremiumUnlockModal } from "./utils/stars";
import { evaluateAndTriggerPreOpenAd, syncVipAdFreeState } from "./utils/adManager";
import { clearUnadoptedFeedMediaHandoff, getActiveHandoffVideoEl } from "./utils/mediaHandoff";
import { showToast, promptLogin, promptEmailVerification } from "./utils/toast";
import { isBackgroundScrollLocked, acquireScrollLock, getLockedScrollY, updateLockedScrollY } from "./utils/scrollLock";
import { claimAnonymousViewer, getAuthAndViewerHeaders, dispatchPauseAllMedia } from "./utils/viewer";
import { initBehaviorTracker, trackEvent } from "./utils/behaviorTracker";
import { resolveAvatar, handleAvatarError } from "./utils/avatar";
import { getNextOverlayZIndex, TIER2_Z } from "./utils/zIndex";
import {
  captureAuthReturnState,
  clearAuthReturnState,
  consumePendingAuthIntent,
  getBootAuthReturnInfo,
  getBootAuthReturnState,
  buildTabBaseUrl
} from "./utils/authReturnState";

const RESUMABLE_AUTH_INTENT_TYPES = new Set([
  "messages",
  "notifications",
  "starStore",
  "premiumUnlock",
  "story",
  "upload"
]);

export default function App() {
  const bootReturnInfo = getBootAuthReturnInfo();
  const bootReturn = getBootAuthReturnState();

  const [token, setToken] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const redirectToken = params.get("auth_token");
      if (redirectToken) {
        localStorage.setItem("token", redirectToken);
        localStorage.removeItem("user");
        localStorage.removeItem("vip_ad_free");
        return redirectToken;
      }
    } catch (e) {}
    return localStorage.getItem("token");
  });
  const [user, setUser] = useState(null);
  
  // 🟢 Initialize activeTab from URL search params or post-login return state if present
  // When a user visits the domain without explicit parameters, randomly display between Home or Explore
  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam && ["home", "explore", "profile", "admin"].includes(tabParam.toLowerCase())) {
      return tabParam.toLowerCase();
    }
    if (params.get("admin") === "true") return "admin";
    const cleanPath = window.location.pathname.toLowerCase().replace(/\/+$/, "");
    if (cleanPath === "/login") return "profile";
    if (cleanPath === "/explore") return "explore";
    if (params.get("cat")) return "home";

    // Preserve exact pre-login tab across Google OAuth redirect (never roll random on return)
    if (
      bootReturn?.activeTab &&
      ["home", "explore", "profile", "admin"].includes(bootReturn.activeTab)
    ) {
      return bootReturn.activeTab;
    }

    // Deterministic root tab for search crawlers; 50/50 split for human visitors
    if (/bot|googlebot|crawler|spider|robot|crawling|lighthouse/i.test(navigator.userAgent || "")) {
      return "home";
    }
    return Math.random() < 0.5 ? "home" : "explore";
  });

  const bottomNavRef = useRef(null);
  const isFooterHiddenRef = useRef(false);
  const applyFooterHidden = useCallback((hide) => {
    const nextHidden = Boolean(hide);
    isFooterHiddenRef.current = nextHidden;
    const nav = bottomNavRef.current;
    if (nav) {
      nav.style.transform = nextHidden ? "translate3d(0, 100%, 0)" : "translate3d(0, 0, 0)";
      nav.style.pointerEvents = nextHidden ? "none" : "auto";
    }
  }, []);
  const [activeVideo, setActiveVideo] = useState(null); 
  const [showPaywall, setShowPaywall] = useState(() => Boolean(bootReturn?.showPaywall));
  // 🟢 Initialize activeLegalPage from URL query param (?legal=about, ?legal=terms) OR direct path (/privacy, /terms) OR post-login return state
  const [activeLegalPage, setActiveLegalPage] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const legalParam = params.get("legal");
    if (legalParam) return legalParam;

    const path = window.location.pathname.toLowerCase().replace(/\/+$/, "");
    if (path === "/privacy" || path === "/privacy-policy") return "privacy";
    if (path === "/terms" || path === "/terms-of-service" || path === "/tos") return "terms";
    if (path === "/dmca") return "dmca";
    if (path === "/2257") return "2257";
    if (path === "/about") return "about";
    if (path === "/contact") return "contact";
    if (path === "/cookies") return "cookies";

    return bootReturn?.activeLegalPage || null;
  }); 
  const [isSharedVideoView, setIsSharedVideoView] = useState(false);
  
  const [activeCommentVideo, setActiveCommentVideo] = useState(null);
  const [viewingCreator, setViewingCreator] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("creator")) return params.get("creator");
    const path = window.location.pathname;
    if (path.startsWith("/@")) return decodeURIComponent(path.slice(2)).trim();
    if (bootReturn?.viewingCreator) return bootReturn.viewingCreator;
    return null;
  });
  const [creatorAutoSubscribe, setCreatorAutoSubscribe] = useState(() =>
    Boolean(bootReturn?.creatorAutoSubscribe)
  );
  // 🟢 Dynamic Window Manager: Shared two-tier monotonic Z-Index stacking
  const getNextZIndex = useCallback(() => getNextOverlayZIndex(), []);

  const [videoZIndex, setVideoZIndex] = useState(1000030);
  const [creatorZIndex, setCreatorZIndex] = useState(1000040);
  const [commentZIndex, setCommentZIndex] = useState(1000050);
  const [discoverZIndex, setDiscoverZIndex] = useState(1000060);
  const [paywallZIndex, setPaywallZIndex] = useState(1000070);
  const [messagesZIndex, setMessagesZIndex] = useState(1000080);
  const [messagesModalState, setMessagesModalState] = useState({ isOpen: false, partner: null });
  const messagesModalOpenRef = useRef(false);
  useEffect(() => {
    messagesModalOpenRef.current = messagesModalState.isOpen;
  }, [messagesModalState.isOpen]);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [notificationsZIndex, setNotificationsZIndex] = useState(1000180);
  const [starStoreState, setStarStoreState] = useState({ isOpen: false, initialTab: "buy", shortfall: 0, recommendedBundleId: null });
  const [starStoreZIndex, setStarStoreZIndex] = useState(1000190);
  const [premiumUnlockState, setPremiumUnlockState] = useState({ isOpen: false, video: null, onUnlocked: null, onOpenCreator: null });
  const [premiumUnlockZIndex, setPremiumUnlockZIndex] = useState(1000195);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [loginPromptAction, setLoginPromptAction] = useState(null);
  const [emailVerificationState, setEmailVerificationState] = useState(null);
  const [feedbackSheetState, setFeedbackSheetState] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalConfig, setAuthModalConfig] = useState({ mode: "welcome", accountType: "member" });
  const showAuthModalRef = useRef(false);
  const [animatingTab, setAnimatingTab] = useState(null);
  const animatingTabTimerRef = useRef(null);

  const triggerTabMotion = useCallback((fromTab, toTab) => {
    if (!fromTab || !toTab || fromTab === toTab) return;
    const fromIdx = TAB_ORDER[fromTab] ?? 1;
    const toIdx = TAB_ORDER[toTab] ?? 1;
    const dir = toIdx >= fromIdx ? "forward" : "backward";
    if (animatingTabTimerRef.current) {
      clearTimeout(animatingTabTimerRef.current);
    }
    setAnimatingTab({ tab: toTab, dir });
    animatingTabTimerRef.current = setTimeout(() => {
      animatingTabTimerRef.current = null;
      setAnimatingTab(null);
    }, 290);
  }, []);

  useEffect(() => {
    return () => {
      if (animatingTabTimerRef.current) clearTimeout(animatingTabTimerRef.current);
    };
  }, []);

  useEffect(() => {
    showAuthModalRef.current = showAuthModal;
    if (showAuthModal && !window.history.state?.authModal) {
      window.history.pushState(
        { ...(window.history.state || {}), authModal: true },
        document.title
      );
    }
  }, [showAuthModal]);

  const handleCloseAuthModal = useCallback(() => {
    if (showAuthModalRef.current && window.history.state?.authModal) {
      showAuthModalRef.current = false;
      window.history.back();
    }
    setShowAuthModal(false);
  }, []);

  const [isSearchModalOpen, setIsSearchModalOpen] = useState(() =>
    typeof window !== "undefined" ? Boolean(window.__isSearchModalOpen) : false
  );
  const [showDiscoverCreators, setShowDiscoverCreators] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (
      params.get("page") === "discover-creators" ||
      params.get("discover") === "creators" ||
      Boolean(bootReturn?.showDiscoverCreators)
    );
  });
  const showDiscoverCreatorsRef = useRef(false);
  useEffect(() => {
    showDiscoverCreatorsRef.current = showDiscoverCreators;
  }, [showDiscoverCreators]);

  // 🟢 THE FIX: App Height Lock Architecture (With resilient 100dvh fallback for tab wakeups)
  const windowWidth = useRef(typeof window !== "undefined" ? window.innerWidth : 0);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 1024 : true
  );
  const [homeGridRect, setHomeGridRect] = useState(null);
  const tabScrollPositionsRef = useRef({ home: 0, explore: 0, profile: 0, admin: 0 });
  const [appHeight, setAppHeight] = useState(() => {
    if (typeof window !== "undefined" && window.innerHeight > 0) {
      return `${window.innerHeight}px`;
    }
    return "100dvh";
  });

  const [visitedTabs, setVisitedTabs] = useState(() => ({ [activeTab]: true }));
  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  useEffect(() => {
    if (isMobileViewport || activeTab !== "home" || typeof document === "undefined") {
      return undefined;
    }

    let ro = null;
    let mo = null;
    let containerEl = null;
    let rafId = 0;

    const measure = () => {
      const el = document.querySelector('[data-home-video-grid="true"]');
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const wrap = document.querySelector('[data-home-slide-container="true"]');
      const wrapLeft = wrap ? wrap.getBoundingClientRect().left : 0;
      const nextLeft = Math.round(rect.left - wrapLeft);
      const nextWidth = Math.round(rect.width);
      if (nextWidth > 120 && nextLeft >= 0 && nextLeft < window.innerWidth) {
        setHomeGridRect((prev) =>
          prev && prev.left === nextLeft && prev.width === nextWidth
            ? prev
            : { left: nextLeft, width: nextWidth }
        );
      }
    };

    const handleTransitionEnd = (e) => {
      if (e.propertyName === "transform") measure();
    };

    const attach = () => {
      const gridEl = document.querySelector('[data-home-video-grid="true"]');
      if (!gridEl) return false;
      measure();
      if (typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(measure);
        ro.observe(gridEl);
      }
      containerEl = document.querySelector('[data-home-slide-container="true"]');
      if (containerEl) {
        containerEl.addEventListener("transitionend", handleTransitionEnd);
      }
      return true;
    };

    if (!attach()) {
      rafId = requestAnimationFrame(() => {
        if (!attach() && typeof MutationObserver !== "undefined") {
          mo = new MutationObserver(() => {
            if (attach() && mo) {
              mo.disconnect();
              mo = null;
            }
          });
          mo.observe(document.body, { childList: true, subtree: true });
        }
      });
    }

    window.addEventListener("resize", measure, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (mo) mo.disconnect();
      if (ro) ro.disconnect();
      if (containerEl) containerEl.removeEventListener("transitionend", handleTransitionEnd);
      window.removeEventListener("resize", measure);
    };
  }, [isMobileViewport, activeTab]);

  // 🟢 1. Track the active tab in a Ref so our callbacks can check it without re-rendering
  const activeTabRef = useRef(activeTab);

  useEffect(() => {
    activeTabRef.current = activeTab;
    window.__activeTab = activeTab;
    // Reset footer to visible whenever the user switches tabs!
    applyFooterHidden(false);
  }, [activeTab, applyFooterHidden]);

  // Continuously capture active mobile document scroll position via rAF throttle so footer clicks and Back/Forward
  // history navigation (popstate) preserve every tab's independent scroll position accurately without scroll jank.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId = 0;
    const trackTabScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (window.innerWidth > 1024 || isBackgroundScrollLocked()) return;
        const curTab = activeTabRef.current;
        if (curTab) {
          tabScrollPositionsRef.current[curTab] = window.scrollY || document.documentElement.scrollTop || 0;
        }
      });
    };
    window.addEventListener("scroll", trackTabScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", trackTabScroll);
    };
  }, []);

  const pendingMobileTabScrollRef = useRef(null);

  const saveMobileTabScroll = useCallback((tabName) => {
    if (typeof window === "undefined" || window.innerWidth > 1024 || !tabName) return;
    const y = isBackgroundScrollLocked()
      ? getLockedScrollY()
      : (window.scrollY || document.documentElement.scrollTop || 0);
    tabScrollPositionsRef.current[tabName] = Math.max(0, Math.round(y || 0));
  }, []);

  const restoreMobileTabScroll = useCallback((tabName) => {
    if (typeof window === "undefined" || window.innerWidth > 1024) return;
    const targetScrollY = tabScrollPositionsRef.current[tabName] || 0;
    pendingMobileTabScrollRef.current = { tab: tabName, y: targetScrollY };
    const applyScroll = () => {
      if (isBackgroundScrollLocked()) return false;
      try {
        window.scrollTo({ top: targetScrollY, behavior: "instant" });
      } catch (_) {
        window.scrollTo(0, targetScrollY);
      }
      return true;
    };
    requestAnimationFrame(() => {
      applyScroll();
      requestAnimationFrame(applyScroll);
    });
    setTimeout(() => {
      if (activeTabRef.current === tabName && Math.abs((window.scrollY || 0) - targetScrollY) > 6) {
        applyScroll();
      }
    }, 60);
    setTimeout(() => {
      if (activeTabRef.current === tabName && targetScrollY > 0 && Math.abs((window.scrollY || 0) - targetScrollY) > 6) {
        applyScroll();
      }
      if (pendingMobileTabScrollRef.current?.tab === tabName) {
        pendingMobileTabScrollRef.current = null;
      }
    }, 150);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    const onSearchState = (e) => {
      setIsSearchModalOpen(Boolean(e?.detail?.open));
    };
    window.addEventListener("searchModalState", onSearchState);
    return () => {
      window.removeEventListener("searchModalState", onSearchState);
    };
  }, []);

  // 🟢 Switch footer tabs with browser history integration
  const handleTabSwitch = useCallback((tabName, fromHistory = false) => {
    if (!fromHistory) {
      triggerHaptic("soft");
    }
    const hadOpenOverlay = Boolean(
      activeVideoRef.current ||
      viewingCreatorRef.current ||
      showDiscoverCreatorsRef.current ||
      activeCommentVideoRef.current ||
      showPaywallRef.current ||
      messagesModalOpenRef.current ||
      activeLegalPageRef.current
    );

    if (hadOpenOverlay || activeTabRef.current !== tabName) {
      dispatchPauseAllMedia({ reason: "tabSwitch" });
    }

    // 🟢 Close any active overlays when switching tabs
    if (activeVideoRef.current) {
      activeVideoRef.current = null;
      setActiveVideo(null);
      setIsSharedVideoView(false);
    }
    if (viewingCreatorRef.current) {
      viewingCreatorRef.current = null;
      lastOpenCreatorTargetRef.current = null;
      setViewingCreator(null);
      setCreatorAutoSubscribe(false);
    }
    if (showDiscoverCreatorsRef.current) {
      showDiscoverCreatorsRef.current = false;
      setShowDiscoverCreators(false);
    }
    if (activeCommentVideoRef.current) {
      activeCommentVideoRef.current = null;
      setActiveCommentVideo(null);
    }
    if (showPaywallRef.current) {
      showPaywallRef.current = false;
      setShowPaywall(false);
    }
    if (messagesModalOpenRef.current) {
      messagesModalOpenRef.current = false;
      setMessagesModalState({ isOpen: false, partner: null });
    }
    if (activeLegalPageRef.current) {
      activeLegalPageRef.current = null;
      setActiveLegalPage(null);
    }

    if (activeTabRef.current === tabName && !fromHistory && !hadOpenOverlay) {
      tabScrollPositionsRef.current[tabName] = 0;
      window.scrollTo({ top: 0, behavior: "smooth" });
      window.dispatchEvent(new CustomEvent("tabReselected", { detail: tabName }));
      return;
    }

    const prevTab = activeTabRef.current;
    if (prevTab !== tabName) {
      saveMobileTabScroll(prevTab);
      triggerTabMotion(prevTab, tabName);
    }
    if (typeof window !== "undefined" && window.innerWidth <= 1024 && isBackgroundScrollLocked()) {
      updateLockedScrollY(tabScrollPositionsRef.current[tabName] || 0);
    }
    activeTabRef.current = tabName;
    window.__activeTab = tabName;
    setActiveTab(tabName);
    trackEvent("tab_switch", {
      target_type: "tab",
      target_id: tabName,
      category: tabName,
      metadata: { from_tab: prevTab }
    });
    restoreMobileTabScroll(tabName);

    if (!fromHistory) {
      let targetUrl = "/?tab=home";
      const currentState = window.history.state || {};
      const stateData = { ...currentState, tab: tabName };

      // Clean up overlay modal flags from new tab state
      delete stateData.videoPlayer;
      delete stateData.messageId;
      delete stateData.commentModal;
      delete stateData.paywall;
      delete stateData.searchOpen;
      delete stateData.albumOpen;
      delete stateData.creatorAlbumOpen;
      delete stateData.creatorProfile;
      delete stateData.creatorPushed;
      delete stateData.profileFollowList;
      delete stateData.creatorFollowList;
      delete stateData.creatorFollowListUser;
      delete stateData.discoverCreators;
      delete stateData.authModal;
      delete stateData.loginPrompt;
      delete stateData.settingsOpen;
      delete stateData.settingsModal;
      delete stateData.settingsSearch;
      delete stateData.logoutConfirm;
      delete stateData.notificationsModal;
      delete stateData.interestOnboarding;
      delete stateData.messagesModal;
      delete stateData.storyPlayer;
      delete stateData.legal;
      setShowNotificationsModal(false);

      if (tabName === "home") {
        const cat = stateData.cat || new URLSearchParams(window.location.search).get("cat");
        if (cat) {
          targetUrl = `/?cat=${encodeURIComponent(cat)}`;
        } else {
          targetUrl = "/?tab=home";
        }
      } else {
        targetUrl = `/?tab=${encodeURIComponent(tabName)}`;
      }

      // 🟢 Deterministic Tab Navigation Architecture:
      // 1. Moving from Home to any secondary tab (Explore, Profile, Admin):
      //    Push state so pressing the device/browser Back button returns cleanly to Home!
      // 2. Returning to Home from a secondary tab:
      //    Always replace state with Home root. Never use window.history.back() on explicit tab clicks!
      // 3. Switching between secondary tabs (e.g. Explore <-> Profile):
      //    Replace state so secondary tabs do not build an infinite stack.
      if (tabName === "home") {
        delete stateData.fromHome;
        window.history.replaceState(stateData, document.title, targetUrl);
      } else if (prevTab === "home") {
        stateData.fromHome = true;
        window.history.pushState(stateData, document.title, targetUrl);
      } else {
        stateData.fromHome = Boolean(currentState.fromHome);
        window.history.replaceState(stateData, document.title, targetUrl);
      }
    }
  }, [restoreMobileTabScroll, saveMobileTabScroll]);

  // 🟢 Normalize initial history state on mount
  useEffect(() => {
    if (bootReturnInfo.isAuthRedirect) return;
    const currentState = window.history.state || {};
    if (!currentState.tab) {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      const currentTab = tabParam && ["home", "explore", "profile", "admin"].includes(tabParam.toLowerCase())
        ? tabParam.toLowerCase()
        : (params.get("admin") === "true" ? "admin" : (window.location.pathname === "/login" ? "profile" : activeTab));
      
      const catParam = params.get("cat");
      const legalParam = params.get("legal");
      const creatorParam = params.get("creator") || (window.location.pathname.startsWith("/@") ? window.location.pathname.slice(2).trim() : null);
      window.history.replaceState({
        ...currentState,
        tab: currentTab,
        ...(catParam ? { cat: catParam } : {}),
        ...(legalParam ? { legal: legalParam } : {}),
        ...(creatorParam ? { creatorProfile: creatorParam } : {})
      }, document.title, window.location.href);
    }
  }, [activeTab, bootReturnInfo.isAuthRedirect]);

  // 🟢 2. Create exclusive, stable callbacks for each specific tab (imperative GPU transform, zero root re-render)
  const handleHomeHideFooter = useCallback((hide) => {
    if (activeTabRef.current === "home") applyFooterHidden(hide);
  }, [applyFooterHidden]);

  const handleProfileHideFooter = useCallback((hide) => {
    if (activeTabRef.current === "profile") applyFooterHidden(hide);
  }, [applyFooterHidden]);

  const handleExploreHideFooter = useCallback((hide) => {
    if (activeTabRef.current === "explore") applyFooterHidden(hide);
  }, [applyFooterHidden]);

  // 🟢 Browser History & Back Button Management for Video/Modals
  const activeVideoRef = useRef(null);
  const activeCommentVideoRef = useRef(null);
  const showPaywallRef = useRef(showPaywall);
  const activeLegalPageRef = useRef(activeLegalPage);
  const viewingCreatorRef = useRef(viewingCreator);
  const creatorAutoSubscribeRef = useRef(creatorAutoSubscribe);
  const lastOpenCreatorTargetRef = useRef(null);
  const lastOpenCreatorTimeRef = useRef(0);
  const hasRestoredBootRedirectRef = useRef(false);
  const hasHandledBootAuthMeRef = useRef(false);

  useEffect(() => {
    creatorAutoSubscribeRef.current = creatorAutoSubscribe;
  }, [creatorAutoSubscribe]);

  const captureCurrentAppReturnState = useCallback((extra = {}) => {
    return captureAuthReturnState({
      activeTab: activeTabRef.current,
      viewingCreator: viewingCreatorRef.current,
      creatorAutoSubscribe: creatorAutoSubscribeRef.current,
      activeVideo: activeVideoRef.current,
      activeCommentVideo: activeCommentVideoRef.current,
      showDiscoverCreators: showDiscoverCreatorsRef.current,
      showPaywall: showPaywallRef.current,
      activeLegalPage: activeLegalPageRef.current,
      ...extra
    });
  }, []);

  useEffect(() => {
    window.__nhmCaptureAuthReturnState = captureCurrentAppReturnState;
    return () => {
      if (window.__nhmCaptureAuthReturnState === captureCurrentAppReturnState) {
        delete window.__nhmCaptureAuthReturnState;
      }
    };
  }, [captureCurrentAppReturnState]);

  useEffect(() => {
    activeVideoRef.current = activeVideo;
  }, [activeVideo]);

  useEffect(() => {
    activeCommentVideoRef.current = activeCommentVideo;
  }, [activeCommentVideo]);

  useEffect(() => {
    showPaywallRef.current = showPaywall;
    if (showPaywall) {
      trackEvent("paywall_view", { target_type: "plan", target_id: "vip", dedupMs: 2500 });
    }
  }, [showPaywall]);

  useEffect(() => {
    return initBehaviorTracker();
  }, []);

  useEffect(() => {
    activeLegalPageRef.current = activeLegalPage;
  }, [activeLegalPage]);

  useEffect(() => {
    viewingCreatorRef.current = viewingCreator;
  }, [viewingCreator]);

  // 🟢 Synchronize browser history when opening a video
  useEffect(() => {
    if (activeVideo && activeVideo.message_id) {
      trackEvent("video_open", {
        target_type: "video",
        target_id: String(activeVideo.message_id),
        category: activeVideo.category || "general",
        metadata: {
          uploader: activeVideo.uploader_handle || activeVideo.uploader_username || null,
          is_premium: Boolean(activeVideo.category === "premium" || activeVideo.is_premium)
        },
        dedupMs: 1200
      });
      const currentState = window.history.state;
      const targetPath = `/v/${activeVideo.message_id}`;
      const nextState = { ...(currentState || {}), videoPlayer: true, messageId: String(activeVideo.message_id) };
      delete nextState.searchOpen;
      delete nextState.storyPlayer;
      delete nextState.commentModal;
      delete nextState.profileFollowList;
      delete nextState.creatorFollowList;
      delete nextState.creatorFollowListUser;

      // Only push a new history entry if videoPlayer was not already open.
      // If videoPlayer was already active (swiped or clicked next video in player), use replaceState so hitting back once exits cleanly!
      if (!currentState?.videoPlayer) {
        window.history.pushState(
          nextState,
          document.title,
          targetPath
        );
      } else if (currentState?.messageId !== String(activeVideo.message_id)) {
        window.history.replaceState(
          nextState,
          document.title,
          targetPath
        );
      }
    }
  }, [activeVideo?.message_id]);

  // 🟢 Synchronize browser history when opening comment modal
  useEffect(() => {
    if (activeCommentVideo && activeCommentVideo.message_id) {
      if (!window.history.state?.commentModal) {
        window.history.pushState(
          { 
            ...(window.history.state || {}), 
            commentModal: true, 
            videoPlayer: !!activeVideoRef.current, 
            messageId: String(activeCommentVideo.message_id) 
          },
          document.title
        );
      }
    }
  }, [activeCommentVideo]);

  // 🟢 Synchronize browser history when opening paywall modal
  useEffect(() => {
    if (showPaywall) {
      if (!window.history.state?.paywall) {
        window.history.pushState(
          { ...(window.history.state || {}), paywall: true },
          document.title
        );
      }
    }
  }, [showPaywall]);

  // 🟢 Handle browser Back button (popstate) to close overlays and switch tabs
  useEffect(() => {
    const handlePopState = (event) => {
      const state = event.state || {};

      // 0. If auth modal was open and state no longer has authModal, close auth modal
      if (showAuthModalRef.current && !state.authModal) {
        showAuthModalRef.current = false;
        setShowAuthModal(false);
      } else if (state.authModal && !showAuthModalRef.current) {
        showAuthModalRef.current = true;
        setShowAuthModal(true);
      }

      // 1. If comments modal was open and state no longer has commentModal, close comments
      if (activeCommentVideoRef.current && !state.commentModal) {
        activeCommentVideoRef.current = null;
        setActiveCommentVideo(null);
      }

      // 2. If video player was open and state no longer has videoPlayer, close video
      if (activeVideoRef.current && !state.videoPlayer) {
        const handoffVideoEl = getActiveHandoffVideoEl(activeVideoRef.current?.handoff_id);
        dispatchPauseAllMedia({
          reason: "popstateCloseVideo",
          ...(handoffVideoEl ? { exceptElement: handoffVideoEl } : {})
        });
        activeVideoRef.current = null;
        setActiveVideo(null);
        setIsSharedVideoView(false);
      }

      // 3. If paywall was open and state no longer has paywall, close paywall
      if (showPaywallRef.current && !state.paywall) {
        showPaywallRef.current = false;
        setShowPaywall(false);
      } else if (state.paywall && !showPaywallRef.current) {
        setPaywallZIndex(getNextZIndex());
        showPaywallRef.current = true;
        setShowPaywall(true);
      }

      // 4. If legal page was open and state no longer has legal, close legal page
      if (activeLegalPageRef.current && !state.legal) {
        activeLegalPageRef.current = null;
        setActiveLegalPage(null);
      } else if (state.legal && state.legal !== activeLegalPageRef.current) {
        activeLegalPageRef.current = state.legal;
        setActiveLegalPage(state.legal);
      }

      // 5. Creator Profile popstate sync
      const popCreatorHandle = typeof state.creatorProfile === "string" ? state.creatorProfile.trim() : "";
      if (viewingCreatorRef.current && !popCreatorHandle) {
        viewingCreatorRef.current = null;
        lastOpenCreatorTargetRef.current = null;
        setViewingCreator(null);
        setCreatorAutoSubscribe(false);
      } else if (popCreatorHandle) {
        const wasDifferentCreator = popCreatorHandle !== viewingCreatorRef.current;
        if (wasDifferentCreator) {
          viewingCreatorRef.current = popCreatorHandle;
          lastOpenCreatorTargetRef.current = popCreatorHandle.toLowerCase();
          lastOpenCreatorTimeRef.current = Date.now();
          setViewingCreator(popCreatorHandle);
          setCreatorAutoSubscribe(false);
        }
        const coveredByTopOverlay = Boolean(
          state.discoverCreators ||
          state.messagesModal ||
          state.videoPlayer ||
          state.commentModal ||
          state.paywall ||
          state.storyPlayer
        );
        if (!coveredByTopOverlay && (wasDifferentCreator || showDiscoverCreatorsRef.current)) {
          setCreatorZIndex(getNextZIndex());
        }
      }

      // 5.5 Discover Creators popstate sync
      if (showDiscoverCreatorsRef.current && !state.discoverCreators) {
        showDiscoverCreatorsRef.current = false;
        setShowDiscoverCreators(false);
      } else if (state.discoverCreators) {
        const wasClosed = !showDiscoverCreatorsRef.current;
        showDiscoverCreatorsRef.current = true;
        setShowDiscoverCreators(true);
        // Only bring Discover Creators forward if not covered by an active top overlay
        if (wasClosed && !state.messagesModal && !state.videoPlayer && !state.paywall) {
          setDiscoverZIndex(getNextZIndex());
        }
      }

      // 6. If search overlay or profile follow list was open, their popstate listeners handle it
      if (state.searchOpen || state.profileFollowList) {
        if (state.tab && state.tab !== activeTabRef.current) {
          const prevPopTab = activeTabRef.current;
          saveMobileTabScroll(prevPopTab);
          triggerTabMotion(prevPopTab, state.tab);
          if (window.innerWidth <= 1024 && isBackgroundScrollLocked()) {
            updateLockedScrollY(tabScrollPositionsRef.current[state.tab] || 0);
          }
          activeTabRef.current = state.tab;
          window.__activeTab = state.tab;
          setActiveTab(state.tab);
          restoreMobileTabScroll(state.tab);
        }
        return;
      }

      // 7. Global Footer Tabs navigation
      const params = new URLSearchParams(window.location.search);
      const targetTab = state.tab || params.get("tab") || (params.get("admin") === "true" ? "admin" : "home");

      if (targetTab !== activeTabRef.current) {
        const prevPopTab = activeTabRef.current;
        dispatchPauseAllMedia({ reason: "popstateTabSwitch" });
        saveMobileTabScroll(prevPopTab);
        triggerTabMotion(prevPopTab, targetTab);
        if (window.innerWidth <= 1024 && isBackgroundScrollLocked()) {
          updateLockedScrollY(tabScrollPositionsRef.current[targetTab] || 0);
        }
        activeTabRef.current = targetTab;
        window.__activeTab = targetTab;
        setActiveTab(targetTab);
        restoreMobileTabScroll(targetTab);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [getNextZIndex, restoreMobileTabScroll, saveMobileTabScroll, triggerTabMotion]);

  // 🟢 Seamless in-app legal page navigation
  const handleOpenLegal = useCallback((pageId) => {
    setActiveLegalPage(pageId);
    activeLegalPageRef.current = pageId;
    const currentState = window.history.state || {};
    const url = pageId === "privacy" ? "/privacy" : (pageId === "terms" ? "/terms" : `/?legal=${encodeURIComponent(pageId)}`);
    window.history.pushState(
      { ...currentState, legal: pageId },
      document.title,
      url
    );
  }, []);

  const handleCloseLegal = useCallback(() => {
    activeLegalPageRef.current = null;
    setActiveLegalPage(null);
    if (window.history.state?.legal) {
      window.history.back();
    } else {
      const currentState = window.history.state || {};
      const currentTab = currentState.tab || "home";
      const targetUrl = currentTab === "home"
        ? (currentState.cat ? `/?cat=${encodeURIComponent(currentState.cat)}` : "/")
        : `/?tab=${encodeURIComponent(currentTab)}`;
      window.history.replaceState({ ...currentState, legal: null }, document.title, targetUrl);
    }
  }, []);

  useEffect(() => {
    const handleOpenLegalEvent = (e) => {
      if (e.detail) {
        handleOpenLegal(e.detail);
      }
    };
    window.addEventListener("openLegalPage", handleOpenLegalEvent);
    return () => window.removeEventListener("openLegalPage", handleOpenLegalEvent);
  }, [handleOpenLegal]);

  // 🟢 Seamless Discover Creators navigation
  const handleOpenDiscoverCreators = useCallback(() => {
    setDiscoverZIndex(getNextZIndex());
    setShowDiscoverCreators(true);
    showDiscoverCreatorsRef.current = true;
    const currentState = window.history.state || {};
    if (!currentState.discoverCreators) {
      const nextState = { ...currentState, discoverCreators: true };
      delete nextState.searchOpen;
      delete nextState.storyPlayer;
      delete nextState.commentModal;
      delete nextState.profileFollowList;
      delete nextState.creatorFollowList;
      delete nextState.creatorFollowListUser;
      window.history.pushState(
        nextState,
        document.title,
        window.location.search ? `${window.location.search}&discover=creators` : `/?discover=creators`
      );
    }
  }, [getNextZIndex]);

  const handleCloseDiscoverCreators = useCallback(() => {
    showDiscoverCreatorsRef.current = false;
    setShowDiscoverCreators(false);
    if (window.history.state?.discoverCreators) {
      window.history.back();
    } else {
      const currentState = window.history.state || {};
      delete currentState.discoverCreators;
      const params = new URLSearchParams(window.location.search);
      params.delete("discover");
      const qs = params.toString() ? `?${params.toString()}` : (currentState.tab === "home" ? "/" : `/?tab=${currentState.tab || "explore"}`);
      window.history.replaceState(currentState, document.title, qs);
    }
  }, []);

  // 🟢 Seamless Creator Profile navigation
  const handleOpenCreator = useCallback((target, options = {}) => {
    const rawUsername = typeof target === 'string' ? target : (target.username || target.creatorUsername);
    if (!rawUsername) return;
    const username = String(rawUsername).replace(/^@/, '').trim();
    if (!username) return;

    const normalizedUname = username.toLowerCase();
    const now = Date.now();

    // 🛑 Prevent rapid duplicate dispatches (e.g. avatar click bubbling to card click)
    if (
      lastOpenCreatorTargetRef.current === normalizedUname &&
      now - lastOpenCreatorTimeRef.current < 450
    ) {
      return;
    }

    // 🛑 If already viewing this exact creator, do not push another history entry
    if (viewingCreatorRef.current && viewingCreatorRef.current.toLowerCase() === normalizedUname) {
      if (messagesModalOpenRef.current) {
        if (options.autoSubscribe || target?.autoSubscribe) {
          setCreatorAutoSubscribe(true);
        }
        setCreatorZIndex(getNextZIndex());
        window.dispatchEvent(new CustomEvent("closeMessagesModal"));
      }
      return;
    }

    lastOpenCreatorTargetRef.current = normalizedUname;
    lastOpenCreatorTimeRef.current = now;

    dispatchPauseAllMedia({ reason: "openCreator" });
    setCreatorZIndex(getNextZIndex());

    const autoSub = Boolean(options.autoSubscribe || target.autoSubscribe);
    setCreatorAutoSubscribe(autoSub);
    setViewingCreator(username);
    viewingCreatorRef.current = username;
    trackEvent("creator_profile_view", {
      target_type: "creator",
      target_id: username,
      metadata: { auto_subscribe: autoSub },
      dedupMs: 2000
    });
    const currentState = window.history.state || {};
    const nextState = { ...currentState, creatorProfile: username, creatorPushed: true };
    delete nextState.creatorProfilePending;
    delete nextState.searchOpen;
    delete nextState.storyPlayer;
    delete nextState.commentModal;
    delete nextState.profileFollowList;
    delete nextState.creatorFollowList;
    delete nextState.creatorFollowListUser;

    // If top of history state is already for this creator, replace instead of pushing
    const activeHistoryCreator = typeof currentState.creatorProfile === "string"
      ? currentState.creatorProfile.toLowerCase()
      : "";
    const cleanCreatorHandle = String(username || "").trim().replace(/^@+/, "");
    const creatorUrl = cleanCreatorHandle ? `/@${encodeURIComponent(cleanCreatorHandle)}` : "/";
    if (activeHistoryCreator && activeHistoryCreator === normalizedUname) {
      window.history.replaceState(
        nextState,
        document.title,
        creatorUrl
      );
    } else {
      window.history.pushState(
        nextState,
        document.title,
        creatorUrl
      );
    }
  }, [getNextZIndex]);

  const handleCloseCreator = useCallback(() => {
    if (window.history.state?.creatorPushed) {
      window.history.back();
      return;
    }
    viewingCreatorRef.current = null;
    lastOpenCreatorTargetRef.current = null;
    setViewingCreator(null);
    setCreatorAutoSubscribe(false);
    const currentState = { ...(window.history.state || {}) };
    delete currentState.creatorProfile;
    delete currentState.creatorPushed;
    delete currentState.creatorFollowList;
    delete currentState.creatorFollowListUser;
    const targetTab = currentState.tab || "home";
    const targetUrl = targetTab === "home" ? "/" : `/?tab=${encodeURIComponent(targetTab)}`;
    window.history.replaceState(currentState, document.title, targetUrl);
  }, []);

  const refreshUser = useCallback(async () => {
    const activeToken = localStorage.getItem("token");
    if (!activeToken) return;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${activeToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        syncStoredUnlocksFromUser(data);
        try {
          localStorage.setItem("user", JSON.stringify(data));
        } catch (_) {}
        setUser((prev) => {
          if (!prev) return data;
          try {
            return JSON.stringify(prev) === JSON.stringify(data) ? prev : data;
          } catch (_) {
            return data;
          }
        });
      }
    } catch (e) {
      console.error("Failed to refresh user subscriptions:", e);
    }
  }, []);

  useEffect(() => {
    const handleOpenCreatorEvent = (e) => {
      if (e.detail) {
        if (typeof e.detail === "string") {
          handleOpenCreator(e.detail);
        } else if (typeof e.detail === "object") {
          handleOpenCreator(e.detail.username || e.detail.creator, {
            autoSubscribe: Boolean(e.detail.autoSubscribe)
          });
        }
      }
    };
    const handleOpenLoginPrompt = (e) => {
      const reason = e.detail?.action || "continue";
      const intent = e.detail?.intent || { type: "action", action: reason };
      captureCurrentAppReturnState({ pendingIntent: intent });
      trackEvent("login_prompt_shown", { target_type: "auth", target_id: reason, dedupMs: 1500 });
      setLoginPromptAction(reason);
    };
    const handleOpenEmailVerification = (e) => {
      setEmailVerificationState(e.detail || { reason: "download" });
    };

    // 🟢 Restore pending email verification if user was in the middle of verifying (e.g. switched to email app and tab woke up)
    try {
      const pendingStr = sessionStorage.getItem("pending_email_verification");
      if (pendingStr) {
        const pending = JSON.parse(pendingStr);
        if (pending && pending.email && (Date.now() - pending.sentAt < 15 * 60 * 1000)) {
          setEmailVerificationState({
            reason: pending.reason || "download",
            email: pending.email
          });
        }
      }
    } catch (e) {}
    const handleOpenAuthModal = (e) => {
      captureCurrentAppReturnState(e?.detail?.intent ? { pendingIntent: e.detail.intent } : {});
      setAuthModalConfig({
        mode:
          e?.detail?.mode === "signup"
            ? "signup"
            : e?.detail?.mode === "login"
              ? "login"
              : "welcome",
        accountType: e?.detail?.accountType === "creator" ? "creator" : "member"
      });
      setShowAuthModal(true);
    };
    const handleOpenMessagesEvent = (e) => {
      const detail = e?.detail;
      const partner = detail && typeof detail === "object" && detail.username ? detail : null;
      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        promptLogin("message", { intent: { type: "messages", partner } });
        return;
      }
      if (
        messagesModalOpenRef.current &&
        partner &&
        viewingCreatorRef.current &&
        viewingCreatorRef.current.toLowerCase() === partner.username.toLowerCase()
      ) {
        setMessagesModalState({ isOpen: true, partner });
        handleCloseCreator();
        return;
      }
      setMessagesZIndex(getNextZIndex());
      setMessagesModalState({ isOpen: true, partner });
      trackEvent(partner ? "dm_thread_open" : "dm_inbox_open", {
        target_type: "conversation",
        target_id: partner?.username || "inbox",
        dedupMs: 1200
      });
    };

    const handleOpenSharedVideoEvent = async (e) => {
      const msgId = e?.detail?.message_id;
      if (!msgId) return;
      try {
        setVideoZIndex(getNextZIndex());
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/video/details?message_id=${encodeURIComponent(msgId)}`);
        if (!res.ok) {
          showToast("Video is no longer available", "error");
          return;
        }
        const videoData = await res.json();
        let storedUser = null;
        try {
          storedUser = JSON.parse(localStorage.getItem("user") || "null");
        } catch (_) {}
        const isPremium = videoData.category === "premium" || videoData.is_premium === true;
        if (isPremium && !isUserSubscribedToCreator(storedUser, videoData)) {
          const creatorHandle = getVideoCreatorHandle(videoData);
          openPremiumUnlockModal({
            video: videoData,
            onUnlocked: (unlockedVid) => {
              handleOpenVideo(unlockedVid);
            },
            onOpenCreator: (uname, opts) => handleOpenCreator(uname || creatorHandle, opts || { autoSubscribe: true })
          });
          return;
        }
        const tkn = localStorage.getItem("token");
        const headers = tkn ? { Authorization: `Bearer ${tkn}` } : {};
        const playRes = await fetch(
          `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(videoData.chat_id)}&message_id=${encodeURIComponent(videoData.message_id)}`,
          { headers }
        );
        if (!playRes.ok) throw new Error("Unable to load video");
        const playData = await playRes.json();
        if (playData.video_url) {
          setVideoZIndex(getNextZIndex());
          activeVideoRef.current = { ...videoData, video_url: playData.video_url };
          setActiveVideo({ ...videoData, video_url: playData.video_url });
        }
      } catch (err) {
        showToast(err.message || "Could not open shared post", "error");
      }
    };

    const handleOpenNotificationsEvent = () => {
      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        promptLogin("continue", { intent: { type: "notifications" } });
        return;
      }
      setNotificationsZIndex(getNextZIndex());
      setShowNotificationsModal(true);
      trackEvent("notification_open", { target_type: "notifications", target_id: "drawer", dedupMs: 1200 });
    };

    const handleOpenOnboardingEvent = () => {
      setShowOnboardingModal(true);
    };

    const handleOpenStarStoreEvent = (e) => {
      const d = e?.detail || {};
      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        promptLogin("continue", {
          intent: {
            type: "starStore",
            initialTab: d.initialTab || "buy",
            shortfall: Number(d.shortfall || 0),
            recommendedBundleId: d.recommendedBundleId || null
          }
        });
        return;
      }
      setStarStoreZIndex(getNextZIndex());
      setStarStoreState({
        isOpen: true,
        initialTab: d.initialTab || "buy",
        shortfall: Number(d.shortfall || 0),
        recommendedBundleId: d.recommendedBundleId || null
      });
      trackEvent("star_store_open", {
        target_type: "star_pack",
        target_id: d.recommendedBundleId || d.initialTab || "buy",
        category: d.initialTab || "buy",
        value_num: Number(d.shortfall || 0),
        dedupMs: 1500
      });
    };

    const handleOpenPremiumUnlockEvent = (e) => {
      const d = e?.detail || {};
      const targetVideo = d.video;
      if (!targetVideo) return;

      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        promptLogin("subscribe", {
          intent: {
            type: "premiumUnlock",
            message_id: targetVideo.message_id,
            chat_id: targetVideo.chat_id || null
          }
        });
        return;
      }
      let stored = null;
      try {
        stored = JSON.parse(localStorage.getItem("user") || "null");
      } catch (_) {}
      if (stored && !stored.email_verified && stored.role !== "admin") {
        promptEmailVerification({ reason: "subscribe", email: stored.email || "" });
        return;
      }

      setPremiumUnlockZIndex(getNextZIndex());
      setPremiumUnlockState({
        isOpen: true,
        video: targetVideo,
        onUnlocked: typeof d.onUnlocked === "function" ? d.onUnlocked : null,
        onOpenCreator: typeof d.onOpenCreator === "function" ? d.onOpenCreator : null
      });
    };

    const handleNavigateTabEvent = (e) => {
      const targetTab = typeof e?.detail === "string" ? e.detail : e?.detail?.tab;
      const adminTab = typeof e?.detail === "object" ? e?.detail?.adminTab : null;
      const exploreTab = typeof e?.detail === "object" ? e?.detail?.exploreTab : null;
      const category = typeof e?.detail === "object" ? e?.detail?.category : undefined;
      const searchQuery = typeof e?.detail === "object" ? e?.detail?.searchQuery : undefined;
      if (adminTab) {
        window.__pendingAdminTab = adminTab;
        window.dispatchEvent(new CustomEvent("openAdminTab", { detail: adminTab }));
      }
      if (targetTab && ["home", "explore", "profile", "admin"].includes(targetTab)) {
        handleTabSwitch(targetTab);
        if (targetTab === "explore" && (exploreTab || category !== undefined || searchQuery !== undefined)) {
          requestAnimationFrame(() => {
            window.dispatchEvent(new CustomEvent("exploreNavigate", {
              detail: { exploreTab, category, searchQuery }
            }));
          });
        }
      }
    };

    const handleCreatorUsernameUpdated = (e) => {
      const oldU = String(e?.detail?.oldUsername || "").replace(/^@/, "").trim().toLowerCase();
      const newU = String(e?.detail?.newUsername || "").replace(/^@/, "").trim();
      if (!newU) return;
      const currentViewing = String(viewingCreatorRef.current || "").replace(/^@/, "").trim().toLowerCase();
      if (!currentViewing || (oldU && currentViewing !== oldU)) return;
      viewingCreatorRef.current = newU;
      lastOpenCreatorTargetRef.current = newU.toLowerCase();
      setViewingCreator(newU);
      const st = window.history.state || {};
      if (st.creatorProfile) {
        window.history.replaceState(
          { ...st, creatorProfile: newU },
          document.title,
          `/?creator=${encodeURIComponent(newU)}`
        );
      }
    };

    const handleOpenFeedbackSheet = (e) => {
      const d = e?.detail || {};
      setFeedbackSheetState({
        category: d.category || "other",
        summary: d.summary || "",
        context: d.context || null
      });
    };

    const handleOpenPaywallEvent = () => {
      handleSetShowPaywall(true);
    };

    window.__nhmSpaTabHandlerActive = true;
    window.addEventListener("navigateToTab", handleNavigateTabEvent);
    window.addEventListener("openCreatorProfile", handleOpenCreatorEvent);
    window.addEventListener("openDiscoverCreators", handleOpenDiscoverCreators);
    window.addEventListener("openDiscoverCreatorsModal", handleOpenDiscoverCreators);
    window.addEventListener("refreshUser", refreshUser);
    window.addEventListener("openLoginPrompt", handleOpenLoginPrompt);
    window.addEventListener("promptLogin", handleOpenLoginPrompt);
    window.addEventListener("openEmailVerification", handleOpenEmailVerification);
    window.addEventListener("openAuthModal", handleOpenAuthModal);
    window.addEventListener("openMessages", handleOpenMessagesEvent);
    window.addEventListener("openNotifications", handleOpenNotificationsEvent);
    window.addEventListener("openInterestOnboarding", handleOpenOnboardingEvent);
    window.addEventListener("openStarStore", handleOpenStarStoreEvent);
    window.addEventListener("openPaywall", handleOpenPaywallEvent);
    window.addEventListener("openPremiumUnlock", handleOpenPremiumUnlockEvent);
    window.addEventListener("openSharedVideo", handleOpenSharedVideoEvent);
    window.addEventListener("openFeedbackSheet", handleOpenFeedbackSheet);
    window.addEventListener("creatorUsernameUpdated", handleCreatorUsernameUpdated);
    return () => {
      window.__nhmSpaTabHandlerActive = false;
      window.removeEventListener("navigateToTab", handleNavigateTabEvent);
      window.removeEventListener("openCreatorProfile", handleOpenCreatorEvent);
      window.removeEventListener("openDiscoverCreators", handleOpenDiscoverCreators);
      window.removeEventListener("openDiscoverCreatorsModal", handleOpenDiscoverCreators);
      window.removeEventListener("refreshUser", refreshUser);
      window.removeEventListener("openLoginPrompt", handleOpenLoginPrompt);
      window.removeEventListener("promptLogin", handleOpenLoginPrompt);
      window.removeEventListener("openEmailVerification", handleOpenEmailVerification);
      window.removeEventListener("openSharedVideo", handleOpenSharedVideoEvent);
      window.removeEventListener("openAuthModal", handleOpenAuthModal);
      window.removeEventListener("openMessages", handleOpenMessagesEvent);
      window.removeEventListener("openNotifications", handleOpenNotificationsEvent);
      window.removeEventListener("openInterestOnboarding", handleOpenOnboardingEvent);
      window.removeEventListener("openStarStore", handleOpenStarStoreEvent);
      window.removeEventListener("openPaywall", handleOpenPaywallEvent);
      window.removeEventListener("openPremiumUnlock", handleOpenPremiumUnlockEvent);
      window.removeEventListener("openFeedbackSheet", handleOpenFeedbackSheet);
      window.removeEventListener("creatorUsernameUpdated", handleCreatorUsernameUpdated);
    };
  }, [handleTabSwitch, handleOpenCreator, handleCloseCreator, handleOpenDiscoverCreators, refreshUser, getNextZIndex, captureCurrentAppReturnState]);

  // 🟢 Sync unread direct messages & in-app notifications count globally
  useEffect(() => {
    let active = true;
    const syncUnread = async () => {
      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        if (active) {
          setUnreadMessagesCount(0);
          window.__unreadMessagesCount = 0;
          window.__unreadNotificationsCount = 0;
          window.dispatchEvent(new CustomEvent("unreadMessagesChanged", { detail: { unreadCount: 0 } }));
          window.dispatchEvent(new CustomEvent("notificationsUnreadChanged", { detail: { unreadCount: 0 } }));
        }
        return;
      }
      try {
        const [dmRes, notifRes] = await Promise.all([
          fetch(`${APP_CONFIG.apiUrl}/api/messages/unread-count`, {
            headers: { Authorization: `Bearer ${currentToken}` }
          }),
          fetch(`${APP_CONFIG.apiUrl}/api/notifications/unread-count`, {
            headers: { Authorization: `Bearer ${currentToken}` }
          })
        ]);
        if (dmRes.ok && active) {
          const data = await dmRes.json();
          const count = Number(data?.unread_count || 0);
          setUnreadMessagesCount(count);
          window.__unreadMessagesCount = count;
          window.dispatchEvent(new CustomEvent("unreadMessagesChanged", { detail: { unreadCount: count } }));
        }
        if (notifRes.ok && active) {
          const nData = await notifRes.json();
          const nCount = Number(nData?.unread_count || 0);
          window.__unreadNotificationsCount = nCount;
          window.dispatchEvent(new CustomEvent("notificationsUnreadChanged", { detail: { unreadCount: nCount } }));
        }
      } catch { /* ignore */ }
    };

    syncUnread();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") syncUnread();
    }, 30000);
    window.addEventListener("messagesUnreadUpdated", syncUnread);
    window.addEventListener("notificationsUpdated", syncUnread);
    window.addEventListener("focus", syncUnread);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("messagesUnreadUpdated", syncUnread);
      window.removeEventListener("notificationsUpdated", syncUnread);
      window.removeEventListener("focus", syncUnread);
    };
  }, [token, user?.id]);

  const handleCloseMessages = useCallback(() => {
    setMessagesModalState({ isOpen: false, partner: null });
    window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
  }, []);

  const handleCloseVideo = useCallback(() => {
    const handoffVideoEl = getActiveHandoffVideoEl(activeVideoRef.current?.handoff_id);
    dispatchPauseAllMedia({
      reason: "closeVideo",
      ...(handoffVideoEl ? { exceptElement: handoffVideoEl } : {})
    });
    const hadCommentModal = Boolean(activeCommentVideoRef.current && window.history.state?.commentModal);
    activeCommentVideoRef.current = null;
    setActiveCommentVideo(null);
    activeVideoRef.current = null;
    setActiveVideo(null);
    setIsSharedVideoView(false);
    if (hadCommentModal && window.history.state?.videoPlayer) {
      window.history.go(-2);
    } else if (window.history.state?.videoPlayer) {
      window.history.back();
    } else if (window.location.pathname.startsWith('/v/') || window.location.search.includes('v=')) {
      const remainingState = { ...(window.history.state || {}) };
      delete remainingState.videoPlayer;
      delete remainingState.messageId;
      delete remainingState.commentModal;
      window.history.replaceState(remainingState, document.title, "/");
    }
  }, []);

  const handleOpenComments = useCallback((video) => {
    if (!video) return;
    setCommentZIndex(getNextZIndex());
    activeCommentVideoRef.current = video;
    setActiveCommentVideo(video);
  }, [getNextZIndex]);

  const handleCloseComments = useCallback((isTransitioning = false) => {
    activeCommentVideoRef.current = null;
    setActiveCommentVideo(null);
    if (!isTransitioning && window.history.state?.commentModal) {
      window.history.back();
    }
  }, []);

  const handleSetShowPaywall = useCallback((show) => {
    const shouldShow = Boolean(show);
    if (shouldShow) {
      setPaywallZIndex(getNextZIndex());
    }
    showPaywallRef.current = shouldShow;
    setShowPaywall(shouldShow);
  }, [getNextZIndex]);

  const handleClosePaywall = useCallback(() => {
    showPaywallRef.current = false;
    setShowPaywall(false);
    if (window.history.state?.paywall) {
      window.history.back();
    }
  }, []);

  useEffect(() => {
    // 🟢 Let React mount and render the UI, then tell Prerender to take the snapshot instantly
    // We use a small 1.5-second timeout to ensure your feed videos have fetched from the DB
    const timer = setTimeout(() => {
      if (window.prerenderReady === false) {
        window.prerenderReady = true;
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, []);

  const hasFullscreenOverlayRef = useRef(false);
  const lastWakeupAtRef = useRef(0);
  const lastWakeupRefreshAtRef = useRef(0);

  useEffect(() => {
    const updateDimensions = (force = false) => {
      if (typeof window === "undefined") return;
      const h = window.innerHeight;
      const w = window.innerWidth;
      if (h <= 0) return;

      const isInputFocused = document.activeElement && 
        (document.activeElement.tagName === "INPUT" || 
         document.activeElement.tagName === "TEXTAREA" || 
         document.activeElement.isContentEditable);

      // Mobile viewports use CSS minHeight: 100dvh; only desktop shell needs pixel appHeight updates.
      const widthChanged = w !== windowWidth.current;
      const nextIsMobile = w <= 1024;
      const prevWasMobile = windowWidth.current <= 1024;
      if (widthChanged || nextIsMobile !== prevWasMobile) {
        windowWidth.current = w;
        setIsMobileViewport(nextIsMobile);
      }

      if (!nextIsMobile && (force || widthChanged || !isInputFocused)) {
        setAppHeight(`${h}px`);
      }
    };

    const handleResize = () => updateDimensions(false);
    window.addEventListener('resize', handleResize);

    // 🟢 Tab Wakeup & Visibility Recovery (Debounced so visibilitychange+pageshow+focus don't thrash layers)
    const handleWakeup = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastWakeupAtRef.current < 350) return;
      lastWakeupAtRef.current = now;

      updateDimensions(true);

      // Never toggle #root.style.transform while an overlay/scrollLock is open — transforming #root shifts
      // position:fixed descendants inside #root and forces GPU layer teardown/flash on mobile.
      const isOverlayActive =
        hasFullscreenOverlayRef.current ||
        document.body.classList.contains("overlay-scroll-locked");
      if (!isOverlayActive) {
        requestAnimationFrame(() => {
          const root = document.getElementById("root");
          if (root) {
            root.style.transform = "translateZ(0)";
            requestAnimationFrame(() => {
              root.style.transform = "";
            });
          }
        });
      }

      // Throttle auth refresh on rapid app switching
      if (now - lastWakeupRefreshAtRef.current > 15000) {
        lastWakeupRefreshAtRef.current = now;
        refreshUser();
      }
    };

    document.addEventListener("visibilitychange", handleWakeup);
    window.addEventListener("pageshow", handleWakeup);
    window.addEventListener("focus", handleWakeup);

    return () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener("visibilitychange", handleWakeup);
      window.removeEventListener("pageshow", handleWakeup);
      window.removeEventListener("focus", handleWakeup);
    };
  }, [refreshUser]);

  const isLoggedIn = !!token;

  useEffect(() => {
    if (showPaywall && !isLoggedIn) {
      setShowPaywall(false);
      promptLogin("subscribe");
    }
  }, [showPaywall, isLoggedIn]);

  useEffect(() => {
    document.title = `${APP_CONFIG.appNamePrefix}${APP_CONFIG.appNameSuffix}`;
  }, []);

  // 🟢 Synchronize Ad-Free status to localStorage and ad scripts
  useEffect(() => {
    syncVipAdFreeState(user, { isHydrating: Boolean(token && !user) });
  }, [user, token]);

  const isVipExempt = isSessionAdExempt(user);
  const isAdFreeZone = isVipExempt || activeTab === "profile" || activeTab === "admin" || (showPaywall && isLoggedIn) || !!activeLegalPage || !!viewingCreator || (!!activeVideo && !isSharedVideoView) || !!activeCommentVideo;
  
  useAdZapper(isAdFreeZone);

  useEffect(() => {
    const styleId = "nuclear-ad-blocker";
    let styleEl = document.getElementById(styleId);

    if (isAdFreeZone) {
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = styleId;
        styleEl.innerHTML = `
          div[id^="container-"], 
          iframe[src*="adsterra"], 
          iframe[src*="topcreativeformat"],
          .adsterra-social-bar,
          .adsterra-wrapper,
          [id*="effectivegatecpm"],
          div[style*="z-index: 2147483647"],
          div[style*="z-index: 2147483646"] { 
            display: none !important; 
            opacity: 0 !important; 
            pointer-events: none !important; 
            visibility: hidden !important; 
            z-index: -9999 !important;
            width: 0 !important;
            height: 0 !important;
          }
        `;
        document.head.appendChild(styleEl);
      }

      // Initial clean sweep without repetitive battery-draining intervals
      const ads = document.querySelectorAll('iframe[src*="adsterra"], div[id^="container-"], .adsterra-social-bar, [id*="effectivegatecpm"], .adsterra-wrapper');
      ads.forEach(ad => ad.remove());
      
      if (document.body.style.paddingTop) document.body.style.paddingTop = "";
      if (document.body.style.marginTop) document.body.style.marginTop = "";
    } else {
      if (styleEl) styleEl.remove();
    }
  }, [isAdFreeZone]);

  const videoPresence = useMotionPresence(activeVideo, MOTION_DURATIONS.playerExit);

  const hasFullscreenOverlay = Boolean(
    activeVideo ||
    videoPresence.mounted ||
    activeCommentVideo ||
    showPaywall ||
    activeLegalPage ||
    viewingCreator ||
    showDiscoverCreators ||
    messagesModalState.isOpen ||
    showNotificationsModal ||
    showAuthModal ||
    loginPromptAction ||
    emailVerificationState ||
    premiumUnlockState.isOpen ||
    starStoreState.isOpen ||
    showOnboardingModal ||
    feedbackSheetState
  );
  hasFullscreenOverlayRef.current = hasFullscreenOverlay;

  const isAnyRootOverlayOpen = Boolean(hasFullscreenOverlay || isSearchModalOpen);
  const hasHigherOverlayAbove = (targetZ, { skipKey, includeComment = false } = {}) => Boolean(
    (skipKey !== "video" && activeVideo && videoZIndex > targetZ) ||
    (skipKey !== "creator" && viewingCreator && creatorZIndex > targetZ) ||
    (includeComment && activeCommentVideo && commentZIndex > targetZ) ||
    (showDiscoverCreators && discoverZIndex > targetZ) ||
    (messagesModalState.isOpen && messagesZIndex > targetZ) ||
    (showNotificationsModal && notificationsZIndex > targetZ) ||
    (showPaywall && paywallZIndex > targetZ) ||
    (premiumUnlockState.isOpen && premiumUnlockZIndex > targetZ) ||
    (starStoreState.isOpen && starStoreZIndex > targetZ) ||
    activeLegalPage ||
    showAuthModal ||
    loginPromptAction ||
    emailVerificationState ||
    showOnboardingModal ||
    feedbackSheetState ||
    isSearchModalOpen
  );
  const isPlayerCoveredByOverlay = hasHigherOverlayAbove(videoZIndex, { skipKey: "video" });
  const isCreatorCoveredByOverlay = hasHigherOverlayAbove(creatorZIndex, { skipKey: "creator", includeComment: true });

  const paywallPresence = useMotionPresence(Boolean(showPaywall && isLoggedIn), MOTION_DURATIONS.push);
  const legalPresence = useMotionPresence(activeLegalPage, MOTION_DURATIONS.pop);
  const discoverPresence = useMotionPresence(Boolean(showDiscoverCreators), MOTION_DURATIONS.pop);
  const creatorPresence = useMotionPresence(viewingCreator, MOTION_DURATIONS.pop);
  const messagesPresence = useMotionPresence(
    messagesModalState.isOpen && isLoggedIn ? messagesModalState : null,
    MOTION_DURATIONS.pop
  );
  const notificationsPresence = useMotionPresence(
    Boolean(showNotificationsModal && isLoggedIn),
    MOTION_DURATIONS.pop
  );
  const starStorePresence = useMotionPresence(
    starStoreState.isOpen && isLoggedIn ? starStoreState : null,
    MOTION_DURATIONS.push
  );
  const premiumUnlockPresence = useMotionPresence(
    premiumUnlockState.isOpen && premiumUnlockState.video ? premiumUnlockState : null,
    MOTION_DURATIONS.card
  );
  const onboardingPresence = useMotionPresence(
    Boolean(showOnboardingModal && isLoggedIn),
    MOTION_DURATIONS.card
  );
  const authPresence = useMotionPresence(
    Boolean(showAuthModal && !isLoggedIn),
    MOTION_DURATIONS.card
  );

  const [isGlobalScrollLocked, setIsGlobalScrollLocked] = useState(() => isBackgroundScrollLocked());

  useEffect(() => {
    const syncLockState = (e) => {
      const next = typeof e?.detail?.locked === "boolean" ? e.detail.locked : isBackgroundScrollLocked();
      // When transitioning back to a tab while a lock is releasing, apply pending mobile tab scroll once unlocked
      if (!next && pendingMobileTabScrollRef.current && typeof window !== "undefined" && window.innerWidth <= 1024) {
        const pending = pendingMobileTabScrollRef.current;
        if (pending.tab === activeTabRef.current) {
          try {
            window.scrollTo({ top: pending.y, behavior: "instant" });
          } catch (_) {
            window.scrollTo(0, pending.y);
          }
        }
        pendingMobileTabScrollRef.current = null;
      }
      // Skip root App re-renders when App's own hasFullscreenOverlay state already governs the lock
      if (hasFullscreenOverlayRef.current && next) return;
      setIsGlobalScrollLocked((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("scrollLockChange", syncLockState);
    return () => window.removeEventListener("scrollLockChange", syncLockState);
  }, []);

  useEffect(() => {
    if (!hasFullscreenOverlay) {
      applyFooterHidden(false);
      return undefined;
    }
    const release = acquireScrollLock();
    return () => release();
  }, [hasFullscreenOverlay, applyFooterHidden]);

  useEffect(() => {
    const isOverlayLocked = hasFullscreenOverlay || isGlobalScrollLocked;
    if (isMobileViewport && !isOverlayLocked) {
      return;
    }

    let touchStartX = 0;
    let touchStartY = 0;
    let lastTouchY = 0;
    let cachedVerticalEl = null;
    let cachedHorizontalEl = null;
    let skipOverscrollCheck = false;

    const handleTouchStart = (e) => {
      cachedVerticalEl = null;
      cachedHorizontalEl = null;
      skipOverscrollCheck = false;
      if (!e.touches || e.touches.length !== 1) return;

      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      lastTouchY = e.touches[0].clientY;

      if (
        activeTab === "admin" ||
        e.target.closest?.('input[type="range"], .admin-dashboard-root, .admin-main-content, .content-area, .admin-sidebar, .admin-table-scroll') ||
        document.querySelector('.admin-dashboard-root')
      ) {
        skipOverscrollCheck = true;
        return;
      }

      // Resolve scrollable ancestors ONCE on touchstart instead of calling getComputedStyle on every touchmove frame
      let el = e.target;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el instanceof Element) {
          const style = window.getComputedStyle(el);
          if (
            !cachedHorizontalEl &&
            (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
            el.scrollWidth > el.clientWidth + 1
          ) {
            cachedHorizontalEl = el;
          }
          if (
            !cachedVerticalEl &&
            (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
            el.scrollHeight > el.clientHeight + 1
          ) {
            cachedVerticalEl = el;
          }
          if (cachedHorizontalEl && cachedVerticalEl) break;
        }
        el = el.parentElement;
      }
    };

    const preventOverscroll = (e) => {
      if (skipOverscrollCheck || !e.touches || e.touches.length > 1) return;

      const touch = e.touches[0];
      const dx = touch.clientX - touchStartX;
      const totalDy = touch.clientY - touchStartY;
      const dy = touch.clientY - lastTouchY;
      lastTouchY = touch.clientY;

      const isHorizontalSwipe = Math.abs(dx) > Math.abs(totalDy) && Math.abs(dx) > 4;

      if (isHorizontalSwipe) {
        if (cachedHorizontalEl) return;
      } else if (cachedVerticalEl) {
        if (isMobileViewport && isOverlayLocked) {
          const atTop = cachedVerticalEl.scrollTop <= 0;
          const atBottom =
            cachedVerticalEl.scrollTop + cachedVerticalEl.clientHeight >=
            cachedVerticalEl.scrollHeight - 1;
          if ((dy > 0 && !atTop) || (dy < 0 && !atBottom) || dy === 0) {
            return;
          }
        } else {
          return;
        }
      }

      // Block bounce/scroll-chaining that would hit or scroll the background page
      if (e.cancelable) e.preventDefault();
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', preventOverscroll, { passive: false });
    return () => {
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', preventOverscroll);
    };
  }, [activeTab, isMobileViewport, hasFullscreenOverlay, isGlobalScrollLocked]);

  const applyTheme = useCallback((theme) => {
    localStorage.setItem("theme", theme);
    if (theme === "orange") {
      document.body.classList.add("theme-orange");
    } else {
      document.body.classList.remove("theme-orange");
    }
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem("theme") || "red";
    applyTheme(savedTheme);
  }, [applyTheme]);

  useEffect(() => {
    const handleCustomCommentModal = (e) => {
      if (e.detail?.video) {
        handleOpenComments(e.detail.video);
      }
    };
    window.addEventListener("openCommentModal", handleCustomCommentModal);
    return () => window.removeEventListener("openCommentModal", handleCustomCommentModal);
  }, [handleOpenComments]);

  const handleOpenVideoRef = useRef(null);

  const resumePendingAuthIntent = useCallback(async (intent, authedUser = null) => {
    if (!intent || !RESUMABLE_AUTH_INTENT_TYPES.has(intent.type)) return;
    try {
      if (intent.type === "messages") {
        setMessagesZIndex(getNextZIndex());
        setMessagesModalState({ isOpen: true, partner: intent.partner || null });
        return;
      }
      if (intent.type === "notifications") {
        setNotificationsZIndex(getNextZIndex());
        setShowNotificationsModal(true);
        return;
      }
      if (intent.type === "starStore") {
        setStarStoreZIndex(getNextZIndex());
        setStarStoreState({
          isOpen: true,
          initialTab: intent.initialTab || "buy",
          shortfall: Number(intent.shortfall || 0),
          recommendedBundleId: intent.recommendedBundleId || null
        });
        return;
      }
      if (intent.type === "story" && intent.username) {
        window.dispatchEvent(new CustomEvent("openStoryPlayer", { detail: { username: intent.username } }));
        return;
      }
      if (intent.type === "upload") {
        window.dispatchEvent(new CustomEvent("openUploadAfterLogin", { detail: { user: authedUser } }));
        return;
      }
      if (intent.type === "premiumUnlock" && intent.message_id) {
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/video/details?message_id=${encodeURIComponent(intent.message_id)}`
        );
        if (!res.ok) return;
        const videoData = await res.json();
        const activeToken = localStorage.getItem("token");
        const hasAccess = isUserSubscribedToCreator(authedUser, videoData);
        if (hasAccess && activeToken) {
          const playRes = await fetch(
            `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(videoData.chat_id)}&message_id=${encodeURIComponent(videoData.message_id)}`,
            { headers: { Authorization: `Bearer ${activeToken}` } }
          );
          if (playRes.ok) {
            const playData = await playRes.json();
            if (playData.video_url) {
              setVideoZIndex(getNextZIndex());
              activeVideoRef.current = { ...videoData, video_url: playData.video_url };
              setActiveVideo({ ...videoData, video_url: playData.video_url });
              return;
            }
          }
        }
        if (authedUser && !authedUser.email_verified && authedUser.role !== "admin") {
          promptEmailVerification({ reason: "subscribe", email: authedUser.email || "" });
          return;
        }
        const creatorHandle = getVideoCreatorHandle(videoData);
        openPremiumUnlockModal({
          video: videoData,
          onUnlocked: (unlockedVid) => handleOpenVideoRef.current?.(unlockedVid),
          onOpenCreator: (uname, opts) => handleOpenCreator(uname || creatorHandle, opts || { autoSubscribe: true })
        });
      }
    } catch (err) {
      console.warn("[AUTH RETURN INTENT] Unable to resume pending intent:", err);
    }
  }, [getNextZIndex, handleOpenCreator]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let sharedVideoId = params.get("v");

    if (!sharedVideoId && window.location.pathname.startsWith('/v/')) {
      sharedVideoId = window.location.pathname.split('/')[2];
    }
    if (!sharedVideoId && bootReturn?.activeVideo?.message_id) {
      sharedVideoId = String(bootReturn.activeVideo.message_id);
    }

    if (sharedVideoId) {
      setIsSharedVideoView(true);
      const baseTab = activeTabRef.current || bootReturn?.activeTab || "home";
      const baseState = {
        tab: baseTab,
        ...(bootReturn?.homeCategory ? { cat: bootReturn.homeCategory } : {}),
        ...(bootReturn?.viewingCreator ? { creatorProfile: bootReturn.viewingCreator, creatorPushed: true } : {})
      };
      const baseUrl = bootReturn?.viewingCreator
        ? `/@${encodeURIComponent(bootReturn.viewingCreator)}`
        : buildTabBaseUrl(bootReturn || { activeTab: baseTab });
      // Replace direct URL with underlying tab/creator so browser Back returns there cleanly instead of exiting
      window.history.replaceState(baseState, document.title, baseUrl);
      window.history.pushState(
        { ...baseState, videoPlayer: true, messageId: String(sharedVideoId) },
        document.title,
        `/v/${sharedVideoId}`
      );
      const fetchSharedVideo = async () => {
        try {
          const res = await fetch(`${APP_CONFIG.apiUrl}/api/video/details?message_id=${encodeURIComponent(sharedVideoId)}`);
          if (res.ok) {
            const videoData = await res.json();
            const isPremium = videoData.category === "premium" || videoData.is_premium === true;
            const activeToken = localStorage.getItem("token");
            const headers = activeToken ? { Authorization: `Bearer ${activeToken}` } : {};

            if (isPremium && !activeToken) {
              const creatorHandle = getVideoCreatorHandle(videoData);
              openPremiumUnlockModal({
                video: videoData,
                onUnlocked: (unlockedVid) => handleOpenVideoRef.current?.(unlockedVid),
                onOpenCreator: (uname, opts) => handleOpenCreator(uname || creatorHandle, opts || { autoSubscribe: true })
              });
              return;
            }

            const playRes = await fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(videoData.chat_id)}&message_id=${encodeURIComponent(videoData.message_id)}`, { headers });
            if (playRes.ok) {
              const playData = await playRes.json();
              if (playData.video_url) {
                setVideoZIndex(getNextZIndex());
                activeVideoRef.current = { ...videoData, video_url: playData.video_url };
                setActiveVideo({ ...videoData, video_url: playData.video_url });
              }
            } else if (isPremium) {
              const creatorHandle = getVideoCreatorHandle(videoData);
              openPremiumUnlockModal({
                video: videoData,
                onUnlocked: (unlockedVid) => handleOpenVideoRef.current?.(unlockedVid),
                onOpenCreator: (uname, opts) => handleOpenCreator(uname || creatorHandle, opts || { autoSubscribe: true })
              });
            }
          }
        } catch (error) {
          console.error("Failed to load shared video:", error);
        } finally {
          // 🟢 Tell Prerender the video is loaded and ready for snapshotting
          if (window.prerenderReady === false) {
            window.prerenderReady = true;
          }
        }
      };
      fetchSharedVideo();
    }
  }, []);

  const onLoginSuccess = (userData, userToken, options = {}) => {
    const pendingIntent = consumePendingAuthIntent();
    localStorage.setItem("token", userToken);
    try {
      localStorage.setItem("user", JSON.stringify(userData));
    } catch (_) {}
    setToken(userToken);
    setUser(userData);
    syncVipAdFreeState(userData);
    claimAnonymousViewer();
    if (userData.settings?.theme) applyTheme(userData.settings.theme);
    window.dispatchEvent(new CustomEvent("refreshUser", { detail: userData }));

    const hasResumableIntent = Boolean(
      pendingIntent && RESUMABLE_AUTH_INTENT_TYPES.has(pendingIntent.type)
    );
    const hasActiveContext = Boolean(
      viewingCreatorRef.current ||
      activeVideoRef.current ||
      activeCommentVideoRef.current ||
      showPaywallRef.current ||
      showDiscoverCreatorsRef.current ||
      hasResumableIntent
    );

    if (hasResumableIntent) {
      // Delay briefly when closing AuthModal so history.back() settles before the resumed modal pushes history
      const delayMs = options.fromAuthModal ? 150 : 60;
      setTimeout(() => {
        resumePendingAuthIntent(pendingIntent, userData);
      }, delayMs);
    }

    // Trigger lightweight 2-step personalization onboarding once for new/non-onboarded users
    if (!hasActiveContext && userData?.id && userData?.settings?.onboarding_completed !== true) {
      const promptKey = `nhm_onboard_prompted_${userData.id}`;
      if (!localStorage.getItem(promptKey)) {
        localStorage.setItem(promptKey, "1");
        setTimeout(() => {
          if (
            !viewingCreatorRef.current &&
            !activeVideoRef.current &&
            !activeCommentVideoRef.current &&
            !messagesModalOpenRef.current
          ) {
            setShowOnboardingModal(true);
          }
        }, 550);
      }
    }
  };

  const onLogout = useCallback(() => {
    clearAuthReturnState();
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("post_login_ad_free");
    localStorage.removeItem("last_login_timestamp");
    localStorage.removeItem("vip_ad_free");
    window.__isAdExemptUser = false;
    syncStoredUnlocksFromUser(null);
    setToken(null);
    setUser(null);
    handleTabSwitch("home", true);
    if (window.google?.accounts?.id) window.google.accounts.id.disableAutoSelect();
    window.location.href = "/"; 
  }, [handleTabSwitch]);

  // 🟢 Restore clean URL, history stack, and comment overlay once after Google OAuth redirect
  useEffect(() => {
    if (!bootReturnInfo.isAuthRedirect || hasRestoredBootRedirectRef.current) return;
    hasRestoredBootRedirectRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const bootErrorMsg = bootReturnInfo.authError || params.get("auth_error");
    if (bootErrorMsg) {
      try {
        showToast(decodeURIComponent(bootErrorMsg), "error");
      } catch (e) {
        showToast(String(bootErrorMsg), "error");
      }
    }
    params.delete("auth_token");
    params.delete("auth_error");

    const cleanedCurrentUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
    const hasSharedVideoRestore = Boolean(
      window.location.pathname.startsWith("/v/") ||
      params.get("v") ||
      bootReturn?.activeVideo?.message_id
    );

    if (bootReturn && !hasSharedVideoRestore) {
      const baseTab = bootReturn.activeTab || activeTabRef.current || "home";
      const baseState = {
        ...(window.history.state || {}),
        tab: baseTab,
        ...(bootReturn.homeCategory ? { cat: bootReturn.homeCategory } : {})
      };
      const baseTabUrl = buildTabBaseUrl(bootReturn);

      if (bootReturn.viewingCreator) {
        const cleanHandle = String(bootReturn.viewingCreator).replace(/^@+/, "").trim();
        window.history.replaceState(baseState, document.title, baseTabUrl);
        window.history.pushState(
          { ...baseState, creatorProfile: cleanHandle, creatorPushed: true },
          document.title,
          `/@${encodeURIComponent(cleanHandle)}`
        );
      } else {
        const nextState = {
          ...baseState,
          ...(bootReturn.showDiscoverCreators ? { discoverCreators: true } : {}),
          ...(bootReturn.activeLegalPage ? { legal: bootReturn.activeLegalPage } : {}),
          ...(bootReturn.showPaywall ? { paywall: true } : {})
        };
        const targetUrl =
          bootReturn.path && bootReturn.path !== "/" ? bootReturn.path : cleanedCurrentUrl;
        window.history.replaceState(nextState, document.title, targetUrl);
      }
    } else if (!hasSharedVideoRestore) {
      window.history.replaceState(window.history.state || {}, document.title, cleanedCurrentUrl);
    }

    // Re-open comment sheet if user was prompted to log in while viewing comments
    if (bootReturn?.activeCommentVideo?.message_id) {
      const commentMsgId = bootReturn.activeCommentVideo.message_id;
      fetch(`${APP_CONFIG.apiUrl}/api/video/details?message_id=${encodeURIComponent(commentMsgId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((vid) => {
          if (vid && vid.message_id) {
            handleOpenComments(vid);
          }
        })
        .catch(() => {});
    }
  }, [bootReturnInfo.isAuthRedirect, bootReturn, handleOpenComments]);

  useEffect(() => {
    if (token && !user) {
      fetch(`${APP_CONFIG.apiUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => {
        syncStoredUnlocksFromUser(data);
        try {
          localStorage.setItem("user", JSON.stringify(data));
        } catch (_) {}
        setUser(data);
        syncVipAdFreeState(data, { isHydrating: false });
        if (data.settings?.theme) applyTheme(data.settings.theme);

        if (bootReturnInfo.hadAuthToken && !hasHandledBootAuthMeRef.current) {
          hasHandledBootAuthMeRef.current = true;
          claimAnonymousViewer();
          window.dispatchEvent(new CustomEvent("refreshUser", { detail: data }));
          if (bootReturn?.pendingIntent && RESUMABLE_AUTH_INTENT_TYPES.has(bootReturn.pendingIntent.type)) {
            setTimeout(() => {
              resumePendingAuthIntent(bootReturn.pendingIntent, data);
            }, 140);
          }
        }
      })
      .catch(() => {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        localStorage.removeItem("vip_ad_free");
        window.__isAdExemptUser = false;
        setToken(null);
      });
    }
    
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth_token")) {
      params.delete("auth_token");
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState(window.history.state || {}, document.title, cleanUrl);
    }
    if (params.get("auth_error")) {
      try {
        showToast(decodeURIComponent(params.get("auth_error")), "error");
      } catch (e) {}
      params.delete("auth_error");
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState(window.history.state || {}, document.title, cleanUrl);
    }
    if (params.get("admin") === "true") handleTabSwitch("admin", true);
    
    const legalParam = params.get("legal");
    if (legalParam) {
      setActiveLegalPage(legalParam);
    }

    if (window.location.pathname === "/login") {
      handleTabSwitch("profile", true); 
      window.history.replaceState({ tab: "profile" }, document.title, "/"); 
    }
  }, [token, user, applyTheme, handleTabSwitch, bootReturnInfo.hadAuthToken, bootReturn, resumePendingAuthIntent]);

  // Footer visibility is handled directly via GPU transform in applyFooterHidden

  const handleSetActiveVideo = useCallback((val) => {
    if (val) {
      setIsSearchModalOpen(false);
      setVideoZIndex(getNextZIndex());
    }
    setActiveVideo(val);
  }, [getNextZIndex]);

  useEffect(() => {
    const timer = setTimeout(() => {
      import("./pages/Home").catch(() => {});
      import("./components/FullscreenPlayer").catch(() => {});
    }, 450);
    return () => clearTimeout(timer);
  }, []);

  const handleOpenVideo = async (video, clickEvent = null) => {
    setVideoZIndex(getNextZIndex());
    let pendingHandoffId = video?.handoff_id || null;
    try {
      if (video.category === "premium" || video.is_premium) {
        const creatorPrice = video.subscription_price !== undefined ? Number(video.subscription_price) : null;
        const hasFee = creatorPrice === null ? true : creatorPrice > 0;
        const hasAccess = Boolean(video.is_subscribed || video.is_unlocked || !hasFee || isUserSubscribedToCreator(user, video));
        if (!hasAccess) {
          if (pendingHandoffId) {
            clearUnadoptedFeedMediaHandoff(pendingHandoffId);
            pendingHandoffId = null;
          }
          const creatorHandle = getVideoCreatorHandle(video);
          openPremiumUnlockModal({
            video,
            onUnlocked: (unlockedVid) => handleOpenVideo(unlockedVid, clickEvent),
            onOpenCreator: (uname, opts) => handleOpenCreator(uname || creatorHandle, opts || { autoSubscribe: true })
          });
          return;
        }
      } else {
        // Free video from Explore or Creator profile: check ad eligibility synchronously first
        const adResult = evaluateAndTriggerPreOpenAd(user, clickEvent);
        if (adResult.opened && adResult.waitPromise) {
          if (pendingHandoffId) {
            clearUnadoptedFeedMediaHandoff(pendingHandoffId);
            pendingHandoffId = null;
          }
          dispatchPauseAllMedia({ reason: "openVideoAd" });
          await adResult.waitPromise;
        }
      }

      activeCommentVideoRef.current = null;
      setActiveCommentVideo(null);
      setIsSearchModalOpen(false);
      // Pause other background media synchronously without breaking any handed-off video element
      const handoffVideoEl = pendingHandoffId ? getActiveHandoffVideoEl(pendingHandoffId) : null;
      dispatchPauseAllMedia({
        reason: "openVideo",
        ...(handoffVideoEl ? { exceptElement: handoffVideoEl } : {})
      });
      setVideoZIndex(getNextZIndex());

      const headers = getAuthAndViewerHeaders();

      if (video.video_url) {
        const nextVideoPayload = pendingHandoffId
          ? { ...video, video_url: video.video_url, handoff_id: pendingHandoffId }
          : { ...video, video_url: video.video_url, handoff_id: undefined };
        setActiveVideo(nextVideoPayload);
        // Non-blocking view increment ping
        if (video.chat_id && video.message_id) {
          fetch(
            `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&ping=1`,
            { headers }
          ).catch(() => {});
        }
        return;
      }

      if (pendingHandoffId) {
        clearUnadoptedFeedMediaHandoff(pendingHandoffId);
        pendingHandoffId = null;
      }
      // Fallback for legacy Telegram-worker or gated premium items without pre-resolved URL
      setActiveVideo({ ...video, video_url: null, handoff_id: undefined });
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}`, { headers });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(errPayload?.error || "Server error");
      }
      const data = await res.json();
      
      if (data.video_url) {
        setActiveVideo({ ...video, video_url: data.video_url, handoff_id: undefined });
      }
    } catch (e) { 
      if (pendingHandoffId) {
        clearUnadoptedFeedMediaHandoff(pendingHandoffId);
      }
      setActiveVideo(null);
      showToast(`🚨 Playback Error: ${e.message}`, "error"); 
    }
  };
  handleOpenVideoRef.current = handleOpenVideo;

  return (
    <div style={isMobileViewport ? {
      minHeight: "100svh",
      width: "100%",
      backgroundColor: "var(--bg-color)",
      color: "#d4d4d8",
      overflowX: "clip"
    } : { 
      height: appHeight && appHeight !== "0px" ? appHeight : "100dvh",
      minHeight: "100%",
      width: '100vw', 
      backgroundColor: 'var(--bg-color)', 
      color: '#d4d4d8', 
      overflow: 'hidden',
      position: 'fixed',
      inset: 0,
      top: 0, 
      left: 0
    }}>
      <main 
        style={isMobileViewport ? {
          position: "relative",
          width: "100%",
          minHeight: "100svh"
        } : { 
          position: 'relative',
          width: '100%',
          height: '100%',
          paddingBottom: "0px",
        }}
      > 
        <div
          data-home-slide-container="true"
          className={
            isMobileViewport && animatingTab?.tab === "home"
              ? (animatingTab.dir === "forward" ? "nhm-tab-forward-in" : "nhm-tab-backward-in")
              : undefined
          }
          style={isMobileViewport ? {
            display: activeTab === "home" ? "block" : "none",
            width: "100%"
          } : { 
            ...slideContainerStyle,
            transform: activeTab === "home" ? "translateX(0)" : "translateX(-100%)",
            opacity: activeTab === "home" ? 1 : 0,
            pointerEvents: activeTab === "home" ? "auto" : "none"
          }}
        >
          {(visitedTabs.home || activeTab === "home") && (
            <Suspense fallback={<div style={{ minHeight: "100svh", background: "#09090b" }} />}>
              <Home 
                user={user} 
                isActive={activeTab === "home"}
                isAnyModalOpen={isAnyRootOverlayOpen || activeTab !== "home"}
                onProfileClick={() => handleTabSwitch("profile")}
                setHideFooter={handleHomeHideFooter} // 🟢 UPDATED
                setActiveVideo={handleSetActiveVideo}
                setShowPaywall={handleSetShowPaywall} 
                onCreatorClick={handleOpenCreator}
              />
            </Suspense>
          )}
        </div>

        <div
          className={
            isMobileViewport && animatingTab?.tab === "explore"
              ? (animatingTab.dir === "forward" ? "nhm-tab-forward-in" : "nhm-tab-backward-in")
              : undefined
          }
          style={isMobileViewport ? {
            display: activeTab === "explore" ? "block" : "none",
            width: "100%"
          } : { 
            ...slideContainerStyle,
            transform: activeTab === "explore" ? "translateX(0)" : (activeTab === "home" ? "translateX(100%)" : "translateX(-100%)"),
            opacity: activeTab === "explore" ? 1 : 0,
            pointerEvents: activeTab === "explore" ? "auto" : "none"
          }}
        >
          {(visitedTabs.explore || activeTab === "explore") && (
            <Suspense fallback={<div style={{ minHeight: "100svh", background: "#09090b" }} />}>
              <Explore 
                user={user} 
                isActive={activeTab === "explore"}
                onProfileClick={() => handleTabSwitch("profile")}
                onNavigateTab={handleTabSwitch}
                setHideFooter={handleExploreHideFooter} 
                onVideoClick={handleOpenVideo}
                onCommentClick={handleOpenComments}
                onCreatorClick={handleOpenCreator}
                onOpenDiscoverCreators={handleOpenDiscoverCreators}
                isAnyModalOpen={isAnyRootOverlayOpen || activeTab !== "explore"} 
              />
            </Suspense>
          )}
        </div>
        
        <div
          className={
            isMobileViewport && animatingTab?.tab === "profile"
              ? (animatingTab.dir === "forward" ? "nhm-tab-forward-in" : "nhm-tab-backward-in")
              : undefined
          }
          style={isMobileViewport ? {
            display: activeTab === "profile" ? "block" : "none",
            width: "100%"
          } : { 
            ...slideContainerStyle,
            transform: activeTab === "profile" ? "translateX(0)" : "translateX(100%)",
            opacity: activeTab === "profile" ? 1 : 0,
            pointerEvents: activeTab === "profile" ? "auto" : "none"
          }}
        >
          {(visitedTabs.profile || activeTab === "profile") && (
            <Suspense fallback={<div style={{ minHeight: "100svh", background: "#09090b" }} />}>
              {isLoggedIn ? (
                <Profile 
                  user={user} 
                  isActive={activeTab === "profile"}
                  isRootModalOpen={isAnyRootOverlayOpen || activeTab !== "profile"}
                  onLogout={onLogout} 
                  onNavigateTab={handleTabSwitch}
                  setActiveVideo={handleSetActiveVideo} 
                  setHideFooter={handleProfileHideFooter} 
                  setShowPaywall={handleSetShowPaywall} 
                  onUpdateUser={(updated) => setUser((prev) => {
                    const next = { ...prev, ...updated };
                    try {
                      localStorage.setItem("user", JSON.stringify(next));
                    } catch (_) {}
                    return next;
                  })}
                  onCreatorClick={handleOpenCreator}
                  onOpenDiscoverCreators={handleOpenDiscoverCreators}
                  onCommentClick={handleOpenComments}
                />
              ) : (
                (activeTab === "profile" && !showAuthModal) ? (
                  <AuthForm 
                    onLoginSuccess={onLoginSuccess} 
                    onClose={() => {
                      clearAuthReturnState();
                      handleTabSwitch("home");
                    }} 
                  />
                ) : null
              )}
            </Suspense>
          )}
        </div>
      </main>

      {activeTab === "admin" && (
        <Suspense fallback={null}>
          <AdminDashboard 
            user={user}
            onLogout={() => {
              window.history.replaceState({}, document.title, "/"); 
              handleTabSwitch("home", true); 
            }} 
          />
        </Suspense>
      )}

      {(isMobileViewport || activeTab === "home") && activeTab !== "admin" && !activeVideo && !showPaywall && !activeCommentVideo && !messagesModalState.isOpen && (activeTab !== "profile" || isLoggedIn) && (
        <nav
          ref={bottomNavRef}
          style={{
            ...navStyle,
            ...(isMobileViewport ? {} : {
              height: '62px',
              justifyContent: 'center',
              left: homeGridRect ? `${homeGridRect.left}px` : '105px',
              right: homeGridRect ? 'auto' : '420px',
              width: homeGridRect ? `${homeGridRect.width}px` : 'auto',
              paddingLeft: 0,
              paddingBottom: 0
            }),
            transform: isFooterHiddenRef.current ? "translate3d(0, 100%, 0)" : "translate3d(0, 0, 0)",
            pointerEvents: isFooterHiddenRef.current ? "none" : "auto",
            willChange: "transform",
            transition: "transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)"
          }}
        >
          <div style={isMobileViewport ? mobileFooterInnerStyle : desktopFooterInnerStyle}>
            <button 
              type="button"
              className="nhm-tactile"
              onClick={() => handleTabSwitch("home")} 
              aria-label="Home"
              title="Home"
              style={{...(isMobileViewport ? btnStyle : desktopFooterBtnStyle), color: activeTab === 'home' ? '#ffffff' : '#c4c7d0'}}
            >
              <AtelierHomeGlyph size={isMobileViewport ? 27 : 23} active={activeTab === 'home'} solid color={activeTab === 'home' ? '#ffffff' : '#c4c7d0'} />
              {!isMobileViewport && <span style={labelStyle}>Home</span>}
            </button>

            <button 
              type="button"
              className="nhm-tactile"
              onClick={() => handleTabSwitch("explore")} 
              aria-label="Explore"
              title="Explore"
              style={{...(isMobileViewport ? btnStyle : desktopFooterBtnStyle), color: activeTab === 'explore' ? '#ffffff' : '#c4c7d0'}}
            >
              <AtelierExploreGlyph size={isMobileViewport ? 27 : 23} active={activeTab === 'explore'} solid color={activeTab === 'explore' ? '#ffffff' : '#c4c7d0'} />
              {!isMobileViewport && <span style={labelStyle}>Explore</span>}
            </button>

            <button 
              type="button"
              className="nhm-tactile"
              onClick={() => {
                if (!isLoggedIn) {
                  promptLogin("message", { intent: { type: "messages", partner: null } });
                  return;
                }
                window.dispatchEvent(new CustomEvent("openMessages", { detail: null }));
              }} 
              aria-label="Inbox"
              title="Inbox"
              style={{...(isMobileViewport ? btnStyle : desktopFooterBtnStyle), position: 'relative', color: messagesModalState.isOpen ? '#ffffff' : '#c4c7d0'}}
            >
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <DirectMessageIcon size={isMobileViewport ? 25 : 22} strokeWidth={2.35} filled={messagesModalState.isOpen} solid={messagesModalState.isOpen} color={messagesModalState.isOpen ? '#ffffff' : '#d4d4d8'} />
                {unreadMessagesCount > 0 && (
                  <span className="nhm-tabular" style={{
                    position: 'absolute',
                    top: '-4px',
                    right: '-7px',
                    minWidth: '17px',
                    height: '17px',
                    padding: '0 4px',
                    borderRadius: '999px',
                    backgroundColor: '#ef4444',
                    color: '#ffffff',
                    fontSize: '9.5px',
                    fontWeight: '800',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '1.5px solid #0a0b0d',
                    lineHeight: 1
                  }}>
                    {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                  </span>
                )}
              </div>
              {!isMobileViewport && <span style={labelStyle}>Inbox</span>}
            </button>

            <button 
              type="button"
              className="nhm-tactile"
              onClick={() => handleTabSwitch("profile")} 
              aria-label="Profile"
              title="Profile"
              style={{...(isMobileViewport ? btnStyle : desktopFooterBtnStyle), color: activeTab === 'profile' ? '#ffffff' : '#c4c7d0'}}
            >
              {isLoggedIn && user ? (
                <img
                  src={resolveAvatar(
                    user.avatar_url,
                    user.display_name || user.username,
                    user.id || user.username
                  )}
                  alt={user.display_name || user.username || "Profile"}
                  referrerPolicy="no-referrer-when-downgrade"
                  onError={(e) => handleAvatarError(e, user.display_name || user.username, user.id || user.username)}
                  style={{
                    width: isMobileViewport ? "27px" : "23px",
                    height: isMobileViewport ? "27px" : "23px",
                    borderRadius: "50%",
                    objectFit: "cover",
                    backgroundColor: "#111215",
                    display: "block",
                    border: activeTab === "profile"
                      ? "2px solid #ffffff"
                      : "1.5px solid rgba(255, 255, 255, 0.35)",
                    boxSizing: "border-box"
                  }}
                />
              ) : (
                <AtelierProfileGlyph size={isMobileViewport ? 27 : 23} active={activeTab === 'profile'} solid color={activeTab === 'profile' ? '#ffffff' : '#c4c7d0'} />
              )}
              {!isMobileViewport && <span style={labelStyle}>Profile</span>}
            </button>

            {user?.role === 'admin' && (
              <button 
                type="button"
                className="nhm-tactile"
                onClick={() => handleTabSwitch("admin")} 
                aria-label="Admin"
                title="Admin"
                style={{
                  ...(isMobileViewport ? btnStyle : desktopFooterBtnStyle),
                  color: activeTab === 'admin' ? '#ffffff' : '#c4c7d0'
                }}
              >
                <ShieldCheck size={isMobileViewport ? 26 : 22} strokeWidth={2.2} fill={activeTab === 'admin' ? '#ffffff' : 'none'} color={activeTab === 'admin' ? '#ffffff' : '#c4c7d0'} />
                {!isMobileViewport && <span style={labelStyle}>Admin</span>}
              </button>
            )}
          </div>
        </nav>
      )}

      {paywallPresence.mounted && (
        <Suspense fallback={null}>
          <PaywallModal
            user={user}
            onClose={handleClosePaywall}
            zIndex={paywallZIndex}
            isActive={!paywallPresence.isExiting}
            isExiting={paywallPresence.isExiting}
          />
        </Suspense>
      )}

      {legalPresence.mounted && legalPresence.value && (
        <Suspense fallback={null}>
          <LegalPages
            initialPage={legalPresence.value}
            onBack={handleCloseLegal}
            isExiting={legalPresence.isExiting}
          />
        </Suspense>
      )}

      {videoPresence.mounted && videoPresence.value && (() => {
        const renderedVideo = videoPresence.value;
        let resolvedNextVideo = null;
        try {
          const list = typeof window !== "undefined" ? window.__activeVideoPlaylist : null;
          if (Array.isArray(list) && list.length > 1) {
            const idx = list.findIndex((item) => String(item?.message_id) === String(renderedVideo?.message_id));
            if (idx !== -1) {
              for (let j = idx + 1; j < list.length; j++) {
                if (list[j]?.video_url) {
                  resolvedNextVideo = list[j];
                  break;
                }
              }
            }
          }
        } catch (_) {}
        const playerOverlay = (
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: videoZIndex,
              background: (renderedVideo?.handoff_id || videoPresence.isExiting) ? "transparent" : "var(--bg-color)",
              pointerEvents: videoPresence.isExiting ? "none" : "auto"
            }}
          >
            <Suspense fallback={null}>
              <FullscreenPlayer
                video={renderedVideo}
                nextVideo={resolvedNextVideo}
                currentUser={user}
                onClose={handleCloseVideo}
                isDesktop={window.innerWidth > 1024}
                isCoveredByOverlay={isPlayerCoveredByOverlay}
                isActive={!videoPresence.isExiting}
                isExiting={videoPresence.isExiting}
                onCommentClick={handleOpenComments}
                onCreatorClick={handleOpenCreator}
                onSwitchVideo={(nextVid) => {
                  if (nextVid) handleOpenVideo(nextVid);
                }}
              />
            </Suspense>
          </div>
        );
        return typeof document !== "undefined"
          ? createPortal(playerOverlay, document.body)
          : playerOverlay;
      })()}

      {/* 🟢 Render Comment Modal eagerly outside Suspense so first tap never flashes previous views */}
      {activeCommentVideo && (
        <CommentSectionModal 
          key={activeCommentVideo.message_id}
          video={activeCommentVideo} 
          onClose={handleCloseComments} 
          zIndex={commentZIndex}
          lockScroll={!activeVideo && !viewingCreator && !messagesModalState.isOpen && !showDiscoverCreators && !showNotificationsModal && !starStoreState.isOpen && !showPaywall}
        />
      )}

      {/* 🌟 DISCOVER CREATORS MODAL */}
      {discoverPresence.mounted && (
        <Suspense fallback={null}>
          <DiscoverCreatorsModal 
            isOpen={!discoverPresence.isExiting}
            isExiting={discoverPresence.isExiting}
            currentUser={user}
            onClose={handleCloseDiscoverCreators}
            onCreatorClick={(uname, options) => {
              handleOpenCreator(uname, options);
            }}
            onVideoClick={handleOpenVideo}
            zIndex={discoverZIndex}
          />
        </Suspense>
      )}

      {/* 🟢 CREATOR PROFILE MODAL */}
      {creatorPresence.mounted && creatorPresence.value && (
        <Suspense fallback={null}>
          <CreatorProfileModal 
            creatorUsername={creatorPresence.value} 
            currentUser={user} 
            autoOpenSubscribe={creatorAutoSubscribe}
            onClose={handleCloseCreator} 
            onVideoClick={handleOpenVideo} 
            setShowPaywall={handleSetShowPaywall} 
            onSubscriptionUpdated={refreshUser}
            onCommentClick={handleOpenComments}
            isCoveredByOverlay={isCreatorCoveredByOverlay}
            isActive={!creatorPresence.isExiting}
            isExiting={creatorPresence.isExiting}
            zIndex={creatorZIndex}
          />
        </Suspense>
      )}

      {/* 🟢 DIRECT MESSAGES MODAL */}
      {messagesPresence.mounted && Boolean(isLoggedIn) && (
        <Suspense fallback={null}>
          <MessagesModal
            isOpen={!messagesPresence.isExiting}
            isExiting={messagesPresence.isExiting}
            initialPartner={messagesPresence.value?.partner || null}
            currentUser={user}
            onClose={handleCloseMessages}
            onOpenCreator={(uname, opts) => handleOpenCreator(uname, opts)}
            zIndex={messagesZIndex}
          />
        </Suspense>
      )}

      {/* 🟢 IN-APP NOTIFICATIONS MODAL */}
      {notificationsPresence.mounted && Boolean(isLoggedIn) && (
        <Suspense fallback={null}>
          <NotificationsModal
            isOpen={!notificationsPresence.isExiting}
            isExiting={notificationsPresence.isExiting}
            onClose={() => setShowNotificationsModal(false)}
            zIndex={notificationsZIndex}
            user={user}
          />
        </Suspense>
      )}

      {/* ⭐ TELEGRAM-STYLE STARS STORE MODAL */}
      {starStorePresence.mounted && starStorePresence.value && Boolean(isLoggedIn) && (
        <Suspense fallback={null}>
          <StarStoreModal
            user={user}
            initialTab={starStorePresence.value.initialTab}
            shortfall={starStorePresence.value.shortfall}
            recommendedBundleId={starStorePresence.value.recommendedBundleId}
            isActive={!starStorePresence.isExiting}
            isExiting={starStorePresence.isExiting}
            onClose={() => setStarStoreState((prev) => ({ ...prev, isOpen: false }))}
            onSuccess={() => refreshUser()}
            zIndex={starStoreZIndex}
          />
        </Suspense>
      )}

      {/* 🔓 QUICK PER-VIDEO STAR UNLOCK MODAL (2-5 Stars or Monthly VIP) */}
      {premiumUnlockPresence.mounted && premiumUnlockPresence.value?.video && (
        <Suspense fallback={null}>
          <PremiumUnlockModal
            video={premiumUnlockPresence.value.video}
            user={user}
            isActive={!premiumUnlockPresence.isExiting}
            isExiting={premiumUnlockPresence.isExiting}
            onClose={() => setPremiumUnlockState((prev) => ({ ...prev, isOpen: false, video: null }))}
            onUnlocked={(unlockedVid) => {
              const fn = premiumUnlockPresence.value?.onUnlocked;
              if (fn) {
                fn(unlockedVid);
              } else {
                handleOpenVideo(unlockedVid);
              }
            }}
            onOpenCreator={(uname, opts) => {
              const fn = premiumUnlockPresence.value?.onOpenCreator;
              if (fn) {
                fn(uname, opts);
              } else {
                handleOpenCreator(uname, opts || { autoSubscribe: true });
              }
            }}
            zIndex={premiumUnlockZIndex}
          />
        </Suspense>
      )}

      {/* 🟢 INTERESTS ONBOARDING MODAL */}
      {onboardingPresence.mounted && Boolean(isLoggedIn) && (
        <Suspense fallback={null}>
          <InterestOnboardingModal
            isOpen={!onboardingPresence.isExiting}
            isExiting={onboardingPresence.isExiting}
            user={user}
            onClose={() => setShowOnboardingModal(false)}
            onSaved={(updatedSettings) => {
              setUser((prev) => (prev ? { ...prev, settings: updatedSettings } : prev));
            }}
          />
        </Suspense>
      )}

      {/* 🟢 GLOBAL TOAST NOTIFICATIONS & NATIVE DIALOGS */}
      <AppToast />
      <ConfirmDialogModal />
      <ShareSheetModal />

      <Suspense fallback={null}>
        <SupportFeedbackModal
          isOpen={Boolean(feedbackSheetState)}
          user={user}
          initialCategory={feedbackSheetState?.category || "other"}
          initialSummary={feedbackSheetState?.summary || ""}
          initialContext={feedbackSheetState?.context || null}
          onClose={() => setFeedbackSheetState(null)}
        />
      </Suspense>

      {/* 🟢 APP-NATIVE LOGIN PROMPT MODAL */}
      <LoginPromptModal 
        isOpen={Boolean(loginPromptAction)} 
        action={loginPromptAction || "continue"} 
        onClose={() => setLoginPromptAction(null)} 
        onLogin={(preferredMode = "login") => {
          setLoginPromptAction(null);
          setAuthModalConfig({
            mode: preferredMode === "signup" ? "signup" : "login",
            accountType: "member"
          });
          setShowAuthModal(true);
        }} 
      />

      {/* 🟢 APP-NATIVE EMAIL VERIFICATION MODAL */}
      <EmailVerificationModal
        isOpen={Boolean(emailVerificationState)}
        reason={emailVerificationState?.reason || "download"}
        initialEmail={emailVerificationState?.email || user?.email || ""}
        currentUser={user}
        onClose={() => setEmailVerificationState(null)}
        onVerified={(updatedUser) => {
          const cb = emailVerificationState?.onVerified;
          setEmailVerificationState(null);
          if (cb) cb(updatedUser);
        }}
      />

      {/* 🟢 TOP-LEVEL AUTH MODAL (ALWAYS ON TOP OF PLAYERS AND MODALS) */}
      {authPresence.mounted && !isLoggedIn && (
        createPortal(
          <div 
            style={{
              position: "fixed",
              inset: 0,
              zIndex: TIER2_Z.AUTH_MODAL,
              pointerEvents: authPresence.isExiting ? "none" : "auto",
              animation: authPresence.isExiting
                ? (isMobileViewport
                    ? "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                    : "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
                : (isMobileViewport
                    ? "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                    : "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <Suspense fallback={null}>
              <AuthForm 
                initialMode={authModalConfig.mode}
                initialAccountType={authModalConfig.accountType}
                onLoginSuccess={(u, t) => {
                  handleCloseAuthModal();
                  onLoginSuccess(u, t, { fromAuthModal: true });
                }} 
                onClose={() => {
                  clearAuthReturnState();
                  handleCloseAuthModal();
                }} 
              />
            </Suspense>
          </div>,
          document.body
        )
      )}

      <GlobalUploadBanner onOpenVideo={handleOpenVideo} />
      <TapLiveEffect />
      
    </div>
  );
}

// 🖌 STYLES
const navStyle = { position: 'fixed', bottom: 0, left: 0, right: 0, height: 'calc(50px + env(safe-area-inset-bottom))', backgroundColor: 'var(--bg-color, #0a0b0d)', borderTop: 'none', display: 'flex', justifyContent: 'space-around', alignItems: 'center', zIndex: 10000, paddingBottom: 'env(safe-area-inset-bottom)', boxSizing: 'border-box' };
const mobileFooterInnerStyle = { display: 'flex', width: '100%', height: '100%', justifyContent: 'space-around', alignItems: 'center' };
const desktopFooterInnerStyle = { display: 'flex', width: 'min(440px, 100%)', maxWidth: '100%', height: '100%', padding: '0 16px', boxSizing: 'border-box', justifyContent: 'space-between', alignItems: 'center' };
const btnStyle = { background: 'none', border: 'none', minHeight: '44px', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 1, transition: 'color 0.18s ease, transform 0.15s ease', padding: 0 };
const desktopFooterBtnStyle = { ...btnStyle, flexDirection: 'column', gap: '4px', flex: '0 0 auto', width: 'auto', minWidth: '52px', padding: '4px 4px', boxSizing: 'border-box' };
const labelStyle = { fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.02em', lineHeight: 1.1, whiteSpace: 'nowrap' };

const slideContainerStyle = { 
  position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', 
  overflowY: 'auto', backgroundColor: 'var(--bg-color)', 
  transition: 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.3s ease', 
  willChange: 'transform, opacity', 
  WebkitOverflowScrolling: 'touch',
  transform: 'translateZ(0)', 
  WebkitBackfaceVisibility: 'hidden', 
  backfaceVisibility: 'hidden',
  overscrollBehaviorY: 'contain', 
  touchAction: 'pan-y'            
};