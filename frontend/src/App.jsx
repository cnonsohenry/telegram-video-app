import { useEffect, useState, useCallback, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import AppToast from "./components/AppToast";
import DirectMessageIcon from "./components/DirectMessageIcon";
import TapLiveEffect from "./components/TapLiveEffect";
import { useAdZapper } from "./hooks/useAdZapper";
import { Home as HomeIcon, Compass, User, ShieldCheck } from "lucide-react";

const Home = lazy(() => import("./pages/Home"));
const Explore = lazy(() => import("./pages/Explore"));
const Profile = lazy(() => import("./pages/Profile"));
const AdminDashboard = lazy(() => import("./components/AdminDashboard"));
const AuthForm = lazy(() => import("./components/AuthForm"));
const FullscreenPlayer = lazy(() => import("./components/FullscreenPlayer"));
const PaywallModal = lazy(() => import("./components/PaywallModal"));
const LegalPages = lazy(() => import("./pages/LegalPages"));
const CommentSectionModal = lazy(() => import("./components/CommentSectionModal"));
const CreatorProfileModal = lazy(() => import("./components/CreatorProfileModal"));
const ConfirmDialogModal = lazy(() => import("./components/ConfirmDialogModal"));
const ShareSheetModal = lazy(() => import("./components/ShareSheetModal"));
const LoginPromptModal = lazy(() => import("./components/LoginPromptModal"));
const EmailVerificationModal = lazy(() => import("./components/EmailVerificationModal"));
const DiscoverCreatorsModal = lazy(() => import("./components/DiscoverCreatorsModal"));
const MessagesModal = lazy(() => import("./components/MessagesModal"));
const NotificationsModal = lazy(() => import("./components/NotificationsModal"));
const InterestOnboardingModal = lazy(() => import("./components/InterestOnboardingModal"));

import { APP_CONFIG } from "./config";
import { isUserSubscribedToCreator, getVideoCreatorHandle, isUserAdExempt } from "./utils/subscription";
import { triggerSmartlinkIfEligible, syncVipAdFreeState } from "./utils/adManager";
import { showToast, promptLogin } from "./utils/toast";
import { acquireScrollLock, isBackgroundScrollLocked } from "./utils/scrollLock";
import { claimAnonymousViewer, getAuthAndViewerHeaders } from "./utils/viewer";
import { resolveAvatar, handleAvatarError } from "./utils/avatar";

export default function App() {
  const [token, setToken] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const redirectToken = params.get("auth_token");
      if (redirectToken) {
        localStorage.setItem("token", redirectToken);
        return redirectToken;
      }
    } catch (e) {}
    return localStorage.getItem("token");
  });
  const [user, setUser] = useState(null);
  
  // 🟢 Initialize activeTab from URL search params if present (?tab=explore, ?tab=profile, etc.)
  // When a user visits the domain without explicit parameters, randomly display between Home or Explore
  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam && ["home", "explore", "profile", "admin"].includes(tabParam.toLowerCase())) {
      return tabParam.toLowerCase();
    }
    if (params.get("admin") === "true") return "admin";
    if (window.location.pathname === "/login") return "profile";
    if (params.get("cat")) return "home";

    // 🎲 Randomly display between Home and Explore on root visit
    return Math.random() < 0.5 ? "home" : "explore";
  });

  const [isFooterVisible, setIsFooterVisible] = useState(true);
  const [activeVideo, setActiveVideo] = useState(null); 
  const [showPaywall, setShowPaywall] = useState(false);
  // 🟢 Initialize activeLegalPage from URL query param (?legal=about, ?legal=terms) OR direct path (/privacy, /terms)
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

    return null;
  }); 
  const [isSharedVideoView, setIsSharedVideoView] = useState(false);
  
  const [activeCommentVideo, setActiveCommentVideo] = useState(null);
  const [viewingCreator, setViewingCreator] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("creator")) return params.get("creator");
    const path = window.location.pathname;
    if (path.startsWith("/@")) return path.slice(2).trim();
    return null;
  });
  const [creatorAutoSubscribe, setCreatorAutoSubscribe] = useState(false);
  // 🟢 Dynamic Window Manager: Auto-incrementing Z-Index stacking
  const topZIndexRef = useRef(1000030);
  const getNextZIndex = useCallback(() => {
    topZIndexRef.current += 2;
    return topZIndexRef.current;
  }, []);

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
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [loginPromptAction, setLoginPromptAction] = useState(null);
  const [emailVerificationState, setEmailVerificationState] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalConfig, setAuthModalConfig] = useState({ mode: "welcome", accountType: "member" });
  const showAuthModalRef = useRef(false);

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

  const [showDiscoverCreators, setShowDiscoverCreators] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("page") === "discover-creators" || params.get("discover") === "creators";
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

  // 🟢 1. Track the active tab in a Ref so our callbacks can check it without re-rendering
  const activeTabRef = useRef(activeTab);

  useEffect(() => {
    activeTabRef.current = activeTab;
    window.__activeTab = activeTab;
    // Reset footer to visible whenever the user switches tabs!
    setIsFooterVisible(true);
  }, [activeTab]);

  // Continuously capture active mobile document scroll position so footer clicks and Back/Forward
  // history navigation (popstate) preserve every tab's independent scroll position accurately.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const trackTabScroll = () => {
      if (window.innerWidth > 1024 || isBackgroundScrollLocked()) return;
      const curTab = activeTabRef.current;
      if (curTab) {
        tabScrollPositionsRef.current[curTab] = window.scrollY || document.documentElement.scrollTop || 0;
      }
    };
    window.addEventListener("scroll", trackTabScroll, { passive: true });
    return () => window.removeEventListener("scroll", trackTabScroll);
  }, []);

  const restoreMobileTabScroll = useCallback((tabName) => {
    if (typeof window === "undefined" || window.innerWidth > 1024) return;
    const targetScrollY = tabScrollPositionsRef.current[tabName] || 0;
    const applyScroll = () => {
      if (isBackgroundScrollLocked()) return;
      try {
        window.scrollTo({ top: targetScrollY, behavior: "instant" });
      } catch (_) {
        window.scrollTo(0, targetScrollY);
      }
    };
    requestAnimationFrame(() => {
      applyScroll();
      requestAnimationFrame(applyScroll);
    });
    setTimeout(() => {
      if (activeTabRef.current === tabName && Math.abs((window.scrollY || 0) - targetScrollY) > 6) {
        applyScroll();
      }
    }, 55);
  }, []);

  // 🟢 Switch footer tabs with browser history integration
  const handleTabSwitch = useCallback((tabName, fromHistory = false) => {
    if (activeTabRef.current === tabName && !fromHistory) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      window.dispatchEvent(new CustomEvent("tabReselected", { detail: tabName }));
      return;
    }

    const prevTab = activeTabRef.current;
    if (typeof window !== "undefined" && window.innerWidth <= 1024 && !isBackgroundScrollLocked()) {
      tabScrollPositionsRef.current[prevTab] = window.scrollY || document.documentElement.scrollTop || 0;
    }
    activeTabRef.current = tabName;
    setActiveTab(tabName);
    restoreMobileTabScroll(tabName);

    // 🟢 Close any active overlays when switching footer tabs
    if (activeVideoRef.current) {
      activeVideoRef.current = null;
      setActiveVideo(null);
      setIsSharedVideoView(false);
    }
    if (viewingCreatorRef.current) {
      viewingCreatorRef.current = null;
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

    if (!fromHistory) {
      let targetUrl = "/";
      const currentState = window.history.state || {};
      const stateData = { ...currentState, tab: tabName };

      // Clean up overlay modal flags from new tab state
      delete stateData.videoPlayer;
      delete stateData.messageId;
      delete stateData.commentModal;
      delete stateData.paywall;
      delete stateData.searchOpen;
      delete stateData.albumOpen;
      delete stateData.creatorProfile;
      delete stateData.creatorPushed;
      delete stateData.discoverCreators;
      delete stateData.authModal;
      delete stateData.loginPrompt;
      delete stateData.settingsOpen;
      delete stateData.settingsModal;
      delete stateData.settingsSearch;
      delete stateData.logoutConfirm;
      delete stateData.notificationsModal;
      delete stateData.interestOnboarding;
      setShowNotificationsModal(false);

      if (tabName === "home") {
        const cat = stateData.cat || new URLSearchParams(window.location.search).get("cat");
        if (cat) {
          targetUrl = `/?cat=${encodeURIComponent(cat)}`;
        } else {
          targetUrl = "/";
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
  }, []);

  // 🟢 Normalize initial history state on mount
  useEffect(() => {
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
  }, [activeTab]);

  // 🟢 2. Create exclusive, stable callbacks for each specific tab
  const handleHomeHideFooter = useCallback((hide) => {
    if (activeTabRef.current === "home") setIsFooterVisible(!hide);
  }, []);

  const handleProfileHideFooter = useCallback((hide) => {
    if (activeTabRef.current === "profile") setIsFooterVisible(!hide);
  }, []);

  const handleExploreHideFooter = useCallback((hide) => {
    if (activeTabRef.current === "explore") setIsFooterVisible(!hide);
  }, []);

  // 🟢 Browser History & Back Button Management for Video/Modals
  const activeVideoRef = useRef(null);
  const activeCommentVideoRef = useRef(null);
  const showPaywallRef = useRef(false);
  const activeLegalPageRef = useRef(null);
  const viewingCreatorRef = useRef(null);
  const lastOpenCreatorTargetRef = useRef(null);
  const lastOpenCreatorTimeRef = useRef(0);

  useEffect(() => {
    activeVideoRef.current = activeVideo;
  }, [activeVideo]);

  useEffect(() => {
    activeCommentVideoRef.current = activeCommentVideo;
  }, [activeCommentVideo]);

  useEffect(() => {
    showPaywallRef.current = showPaywall;
  }, [showPaywall]);

  useEffect(() => {
    activeLegalPageRef.current = activeLegalPage;
  }, [activeLegalPage]);

  useEffect(() => {
    viewingCreatorRef.current = viewingCreator;
  }, [viewingCreator]);

  // 🟢 Synchronize browser history when opening a video
  useEffect(() => {
    if (activeVideo && activeVideo.message_id) {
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
      if (viewingCreatorRef.current && !state.creatorProfile) {
        viewingCreatorRef.current = null;
        lastOpenCreatorTargetRef.current = null;
        setViewingCreator(null);
        setCreatorAutoSubscribe(false);
      } else if (state.creatorProfile) {
        const wasDifferentCreator = state.creatorProfile !== viewingCreatorRef.current;
        if (wasDifferentCreator) {
          viewingCreatorRef.current = state.creatorProfile;
          lastOpenCreatorTargetRef.current = state.creatorProfile ? state.creatorProfile.toLowerCase() : null;
          lastOpenCreatorTimeRef.current = Date.now();
          setViewingCreator(state.creatorProfile);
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
          if (window.innerWidth <= 1024 && !isBackgroundScrollLocked()) {
            tabScrollPositionsRef.current[activeTabRef.current] = window.scrollY || document.documentElement.scrollTop || 0;
          }
          activeTabRef.current = state.tab;
          setActiveTab(state.tab);
          restoreMobileTabScroll(state.tab);
        }
        return;
      }

      // 7. Global Footer Tabs navigation
      const params = new URLSearchParams(window.location.search);
      const targetTab = state.tab || params.get("tab") || (params.get("admin") === "true" ? "admin" : "home");

      if (targetTab !== activeTabRef.current) {
        if (window.innerWidth <= 1024 && !isBackgroundScrollLocked()) {
          tabScrollPositionsRef.current[activeTabRef.current] = window.scrollY || document.documentElement.scrollTop || 0;
        }
        activeTabRef.current = targetTab;
        setActiveTab(targetTab);
        restoreMobileTabScroll(targetTab);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [getNextZIndex, restoreMobileTabScroll]);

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

    setCreatorZIndex(getNextZIndex());

    const autoSub = Boolean(options.autoSubscribe || target.autoSubscribe);
    setCreatorAutoSubscribe(autoSub);
    setViewingCreator(username);
    viewingCreatorRef.current = username;
    const currentState = window.history.state || {};
    const nextState = { ...currentState, creatorProfile: username, creatorPushed: true };
    delete nextState.searchOpen;
    delete nextState.storyPlayer;
    delete nextState.commentModal;
    delete nextState.profileFollowList;
    delete nextState.creatorFollowList;
    delete nextState.creatorFollowListUser;

    // If top of history state is already for this creator, replace instead of pushing
    if (currentState.creatorProfile && currentState.creatorProfile.toLowerCase() === normalizedUname) {
      window.history.replaceState(
        nextState,
        document.title,
        `/?creator=${encodeURIComponent(username)}`
      );
    } else {
      window.history.pushState(
        nextState,
        document.title,
        `/?creator=${encodeURIComponent(username)}`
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
      setLoginPromptAction(e.detail?.action || "continue");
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
      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        promptLogin("message");
        return;
      }
      const detail = e?.detail;
      const partner = detail && typeof detail === "object" && detail.username ? detail : null;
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
          const tkn = localStorage.getItem("token");
          if (!tkn) {
            promptLogin("subscribe");
            return;
          }
          const creatorHandle = getVideoCreatorHandle(videoData);
          window.dispatchEvent(new CustomEvent("openCreatorProfile", {
            detail: { username: creatorHandle, autoSubscribe: true }
          }));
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
        promptLogin("continue");
        return;
      }
      setNotificationsZIndex(getNextZIndex());
      setShowNotificationsModal(true);
    };

    const handleOpenOnboardingEvent = () => {
      setShowOnboardingModal(true);
    };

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
    window.addEventListener("openSharedVideo", handleOpenSharedVideoEvent);
    return () => {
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
    };
  }, [handleOpenCreator, handleCloseCreator, handleOpenDiscoverCreators, refreshUser, getNextZIndex]);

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
    activeVideoRef.current = null;
    setActiveVideo(null);
    setIsSharedVideoView(false);
    if (window.history.state?.videoPlayer) {
      window.history.back();
    } else if (window.location.pathname.startsWith('/v/') || window.location.search.includes('v=')) {
      const remainingState = { ...(window.history.state || {}) };
      delete remainingState.videoPlayer;
      delete remainingState.messageId;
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

  // 🟢 Synchronize VIP Ad-Free status to localStorage and ad scripts
  useEffect(() => {
    syncVipAdFreeState(user, { isHydrating: Boolean(token && !user) });
  }, [user, token]);

  const isVipExempt =
    isUserAdExempt(user) ||
    (!user && Boolean(token) && localStorage.getItem("vip_ad_free") === "true");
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

  const hasFullscreenOverlay = Boolean(
    activeVideo ||
    activeCommentVideo ||
    showPaywall ||
    activeLegalPage ||
    viewingCreator ||
    showDiscoverCreators ||
    messagesModalState.isOpen ||
    showNotificationsModal ||
    showAuthModal ||
    loginPromptAction ||
    emailVerificationState
  );
  hasFullscreenOverlayRef.current = hasFullscreenOverlay;

  const [isGlobalScrollLocked, setIsGlobalScrollLocked] = useState(() => isBackgroundScrollLocked());

  useEffect(() => {
    const syncLockState = (e) => {
      const next = typeof e?.detail?.locked === "boolean" ? e.detail.locked : isBackgroundScrollLocked();
      // Skip root App re-renders when App's own hasFullscreenOverlay state already governs the lock
      if (hasFullscreenOverlayRef.current && next) return;
      setIsGlobalScrollLocked((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("scrollLockChange", syncLockState);
    return () => window.removeEventListener("scrollLockChange", syncLockState);
  }, []);

  useEffect(() => {
    if (!hasFullscreenOverlay) return;
    const release = acquireScrollLock();
    return () => release();
  }, [hasFullscreenOverlay]);

  useEffect(() => {
    const isOverlayLocked = hasFullscreenOverlay || isGlobalScrollLocked;
    if (isMobileViewport && !isOverlayLocked) {
      return;
    }

    let touchStartX = 0;
    let touchStartY = 0;
    let lastTouchY = 0;

    const handleTouchStart = (e) => {
      if (e.touches && e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        lastTouchY = e.touches[0].clientY;
      }
    };

    const preventOverscroll = (e) => {
      if (!e.touches || e.touches.length > 1) return;

      // 🟢 Never block touch gestures inside Admin Dashboard or admin viewports
      if (
        activeTab === "admin" ||
        e.target.closest('.admin-dashboard-root, .admin-main-content, .content-area, .admin-sidebar, .admin-table-scroll') ||
        document.querySelector('.admin-dashboard-root')
      ) {
        return;
      }

      if (e.target.closest('input[type="range"]')) {
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - touchStartX;
      const totalDy = touch.clientY - touchStartY;
      const dy = touch.clientY - lastTouchY;
      lastTouchY = touch.clientY;

      const isHorizontalSwipe = Math.abs(dx) > Math.abs(totalDy) && Math.abs(dx) > 4;

      // Inspect element tree up to document.body (never documentElement) for a container that can actually scroll in this direction
      let el = e.target;
      while (el && el !== document.body && el !== document.documentElement) {
        const style = window.getComputedStyle(el);

        if (isHorizontalSwipe) {
          if (
            (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
            el.scrollWidth > el.clientWidth + 1
          ) {
            return;
          }
        } else {
          if (
            (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
            el.scrollHeight > el.clientHeight + 1
          ) {
            // Inside an open overlay on mobile, block overscroll-chaining past top/bottom bounds
            if (isMobileViewport && isOverlayLocked) {
              const atTop = el.scrollTop <= 0;
              const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
              if ((dy > 0 && !atTop) || (dy < 0 && !atBottom) || dy === 0) {
                return;
              }
            } else {
              return;
            }
          }
        }

        el = el.parentElement;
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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let sharedVideoId = params.get("v");

    if (!sharedVideoId && window.location.pathname.startsWith('/v/')) {
      sharedVideoId = window.location.pathname.split('/')[2];
    }

    if (sharedVideoId) {
      setIsSharedVideoView(true);
      // Replace direct URL with '/' so browser back button returns to the home feed instead of leaving the site
      window.history.replaceState({ tab: 'home' }, document.title, "/");
      window.history.pushState(
        { videoPlayer: true, messageId: String(sharedVideoId) },
        document.title,
        `/v/${sharedVideoId}`
      );
      const fetchSharedVideo = async () => {
        try {
          const res = await fetch(`${APP_CONFIG.apiUrl}/api/video/details?message_id=${sharedVideoId}`);
          if (res.ok) {
            const videoData = await res.json();
            const isPremium = videoData.category === "premium" || videoData.is_premium === true;
            if (isPremium) {
              const hasAccess = isUserSubscribedToCreator(user, videoData);
              if (!hasAccess) {
                const token = localStorage.getItem("token");
                if (!token) {
                  promptLogin("subscribe");
                  return;
                }
                const creatorHandle = getVideoCreatorHandle(videoData);
                window.dispatchEvent(new CustomEvent("openCreatorProfile", {
                  detail: { username: creatorHandle, autoSubscribe: true }
                }));
                return;
              }
            }
            
            const token = localStorage.getItem("token");
            const headers = token ? { Authorization: `Bearer ${token}` } : {};
            const playRes = await fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${videoData.chat_id}&message_id=${videoData.message_id}`, { headers });
            if (playRes.ok) {
              const playData = await playRes.json();
              if (playData.video_url) {
                const ts = Date.now();
                const separator = playData.video_url.includes('?') ? '&' : '?';
                setActiveVideo({ ...videoData, video_url: `${playData.video_url}${separator}cb=${ts}` });
              }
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

  const onLoginSuccess = (userData, userToken) => {
    localStorage.setItem("token", userToken);
    setToken(userToken);
    setUser(userData);
    syncVipAdFreeState(userData);
    claimAnonymousViewer();
    if (userData.settings?.theme) applyTheme(userData.settings.theme);
    window.dispatchEvent(new CustomEvent("refreshUser", { detail: userData }));

    // Trigger lightweight 2-step personalization onboarding once for new/non-onboarded users
    if (userData?.id && userData?.settings?.onboarding_completed !== true) {
      const promptKey = `nhm_onboard_prompted_${userData.id}`;
      if (!localStorage.getItem(promptKey)) {
        localStorage.setItem(promptKey, "1");
        setTimeout(() => {
          if (!viewingCreatorRef.current && !activeVideoRef.current) {
            setShowOnboardingModal(true);
          }
        }, 550);
      }
    }

    // Never switch tabs away if the user was interacting with a creator profile or watching a video
    if (viewingCreatorRef.current || activeVideoRef.current) {
      return;
    }

    // Only switch to profile if user logged in directly from the profile tab
    if (activeTabRef.current === "profile") {
      handleTabSwitch("profile");
    }
  };

  const onLogout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("post_login_ad_free");
    localStorage.removeItem("last_login_timestamp");
    localStorage.removeItem("vip_ad_free");
    window.__isAdExemptUser = false;
    setToken(null);
    setUser(null);
    handleTabSwitch("home", true);
    if (window.google?.accounts?.id) window.google.accounts.id.disableAutoSelect();
    window.location.href = "/"; 
  }, [handleTabSwitch]);

  useEffect(() => {
    if (token && !user) {
      fetch(`${APP_CONFIG.apiUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => {
        setUser(data);
        syncVipAdFreeState(data, { isHydrating: false });
        if (data.settings?.theme) applyTheme(data.settings.theme);
      })
      .catch(() => {
        localStorage.removeItem("token");
        localStorage.removeItem("vip_ad_free");
        window.__isAdExemptUser = false;
        setToken(null);
      });
    }
    
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth_token")) {
      params.delete("auth_token");
      const cleanQs = params.toString() ? `?${params.toString()}` : window.location.pathname;
      window.history.replaceState(window.history.state || {}, document.title, cleanQs);
    }
    if (params.get("auth_error")) {
      try {
        showToast(decodeURIComponent(params.get("auth_error")), "error");
      } catch (e) {}
      params.delete("auth_error");
      const cleanQs = params.toString() ? `?${params.toString()}` : window.location.pathname;
      window.history.replaceState(window.history.state || {}, document.title, cleanQs);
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
  }, [token, user, applyTheme, handleTabSwitch]);

  // 🟢 FIX: Only hide the footer when logged out if we are currently on the profile tab (showing AuthForm)
  const shouldShowFooter = isFooterVisible && !activeVideo && !showPaywall && activeTab !== "admin" && !activeCommentVideo && (activeTab !== "profile" || isLoggedIn);

  const handleSetActiveVideo = useCallback((val) => {
    if (val) {
      setVideoZIndex(getNextZIndex());
    }
    setActiveVideo(val);
  }, [getNextZIndex]);

  useEffect(() => {
    const timer = setTimeout(() => {
      import("./components/FullscreenPlayer").catch(() => {});
    }, 900);
    return () => clearTimeout(timer);
  }, []);

  const handleOpenVideo = async (video, clickEvent = null) => {
    setVideoZIndex(getNextZIndex());
    try {
      if (video.category === "premium" || video.is_premium) {
        const creatorPrice = video.subscription_price !== undefined ? Number(video.subscription_price) : null;
        const hasFee = creatorPrice === null ? true : creatorPrice > 0;
        const hasAccess = Boolean(video.is_subscribed || !hasFee || isUserSubscribedToCreator(user, video));
        if (!hasAccess) {
          const token = localStorage.getItem("token");
          if (!token) {
            promptLogin("subscribe");
            return;
          }
          const creatorHandle = getVideoCreatorHandle(video);
          handleOpenCreator(creatorHandle, { autoSubscribe: true });
          return;
        }
      } else {
        // Free video from Explore or Creator profile: check ad eligibility (Smartlink or ExoClick popunder)
        await triggerSmartlinkIfEligible(user, clickEvent);
      }

      activeCommentVideoRef.current = null;
      setActiveCommentVideo(null);
      // Pause inline feed videos synchronously without cache-busting the stream URL
      try {
        document.querySelectorAll('video').forEach(el => el.pause());
      } catch (_) {}

      const headers = getAuthAndViewerHeaders();

      if (video.video_url) {
        setActiveVideo({ ...video, video_url: video.video_url });
        // Non-blocking view increment ping
        if (video.chat_id && video.message_id) {
          fetch(
            `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&ping=1`,
            { headers }
          ).catch(() => {});
        }
        return;
      }

      // Fallback for legacy Telegram-worker or gated premium items without pre-resolved URL
      setActiveVideo({ ...video, video_url: null });
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}`, { headers });
      if (!res.ok) throw new Error("Server error");
      const data = await res.json();
      
      if (data.video_url) {
        setActiveVideo({ ...video, video_url: data.video_url });
      }
    } catch (e) { 
      setActiveVideo(null);
      showToast(`🚨 Playback Error: ${e.message}`, "error"); 
    }
  };

  return (
    <div style={isMobileViewport ? {
      minHeight: "100dvh",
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
          minHeight: "100dvh"
        } : { 
          position: 'relative',
          width: '100%',
          height: '100%',
          paddingBottom: "0px",
        }}
      > 
        <div style={isMobileViewport ? {
          display: activeTab === "home" ? "block" : "none",
          width: "100%"
        } : { 
          ...slideContainerStyle,
          transform: activeTab === "home" ? "translateX(0)" : "translateX(-100%)",
          opacity: activeTab === "home" ? 1 : 0,
          pointerEvents: activeTab === "home" ? "auto" : "none"
        }}>
          {(visitedTabs.home || activeTab === "home") && (
            <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#09090b" }} />}>
              <Home 
                user={user} 
                isActive={activeTab === "home"}
                onProfileClick={() => handleTabSwitch("profile")}
                setHideFooter={handleHomeHideFooter} // 🟢 UPDATED
                setActiveVideo={handleSetActiveVideo}
                setShowPaywall={handleSetShowPaywall} 
                onCreatorClick={handleOpenCreator}
              />
            </Suspense>
          )}
        </div>

        <div style={isMobileViewport ? {
          display: activeTab === "explore" ? "block" : "none",
          width: "100%"
        } : { 
          ...slideContainerStyle,
          transform: activeTab === "explore" ? "translateX(0)" : (activeTab === "home" ? "translateX(100%)" : "translateX(-100%)"),
          opacity: activeTab === "explore" ? 1 : 0,
          pointerEvents: activeTab === "explore" ? "auto" : "none"
        }}>
          {(visitedTabs.explore || activeTab === "explore") && (
            <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#09090b" }} />}>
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
                isAnyModalOpen={!!activeVideo || !!activeCommentVideo || showPaywall || !!activeLegalPage || !!viewingCreator || showDiscoverCreators || activeTab !== "explore"} 
              />
            </Suspense>
          )}
        </div>
        
        <div style={isMobileViewport ? {
          display: activeTab === "profile" ? "block" : "none",
          width: "100%"
        } : { 
          ...slideContainerStyle,
          transform: activeTab === "profile" ? "translateX(0)" : "translateX(100%)",
          opacity: activeTab === "profile" ? 1 : 0,
          pointerEvents: activeTab === "profile" ? "auto" : "none"
        }}>
          {(visitedTabs.profile || activeTab === "profile") && (
            <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#09090b" }} />}>
              {isLoggedIn ? (
                <Profile 
                  user={user} 
                  isActive={activeTab === "profile"}
                  onLogout={onLogout} 
                  setActiveVideo={handleSetActiveVideo} 
                  setHideFooter={handleProfileHideFooter} 
                  setShowPaywall={handleSetShowPaywall} 
                  onUpdateUser={(updated) => setUser(prev => ({ ...prev, ...updated }))}
                  onCreatorClick={handleOpenCreator}
                  onOpenDiscoverCreators={handleOpenDiscoverCreators}
                  onCommentClick={handleOpenComments}
                />
              ) : (
                (activeTab === "profile" && !showAuthModal) ? (
                  <AuthForm 
                    onLoginSuccess={onLoginSuccess} 
                    onClose={() => handleTabSwitch("home")} 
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

      {activeTab !== "admin" && !activeVideo && !showPaywall && !activeCommentVideo && !messagesModalState.isOpen && (activeTab !== "profile" || isLoggedIn) && (
        <nav style={{
          ...navStyle,
          transform: isFooterVisible ? "translateY(0)" : "translateY(100%)",
          opacity: isFooterVisible ? 1 : 0,
          pointerEvents: isFooterVisible ? "auto" : "none",
          transition: "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease"
        }}>
          <button 
            className="nhm-tactile"
            onClick={() => handleTabSwitch("home")} 
            style={{...btnStyle, color: activeTab === 'home' ? '#f4f4f5' : '#71717a'}}
          >
            <HomeIcon size={24} strokeWidth={activeTab === 'home' ? 2.5 : 2} fill={activeTab === 'home' ? 'currentColor' : 'none'} />
            <span style={labelStyle}>Home</span>
          </button>

          <button 
            className="nhm-tactile"
            onClick={() => handleTabSwitch("explore")} 
            style={{...btnStyle, color: activeTab === 'explore' ? '#d4d4d8' : '#71717a'}}
          >
            <Compass size={24} strokeWidth={activeTab === 'explore' ? 2.5 : 2} fill={activeTab === 'explore' ? 'currentColor' : 'none'} />
            <span style={labelStyle}>Explore</span>
          </button>

          <button 
            className="nhm-tactile"
            onClick={() => {
              if (!isLoggedIn) {
                promptLogin("message");
                return;
              }
              window.dispatchEvent(new CustomEvent("openMessages", { detail: null }));
            }} 
            style={{...btnStyle, position: 'relative', color: messagesModalState.isOpen ? '#d4d4d8' : '#71717a'}}
          >
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <DirectMessageIcon size={23} strokeWidth={messagesModalState.isOpen ? 2.2 : 1.9} filled={messagesModalState.isOpen} />
              {unreadMessagesCount > 0 && (
                <span style={{
                  position: 'absolute',
                  top: '-4px',
                  right: '-8px',
                  minWidth: '16px',
                  height: '16px',
                  padding: '0 4px',
                  borderRadius: '999px',
                  backgroundColor: '#e11d48',
                  color: '#ffffff',
                  fontSize: '10px',
                  fontWeight: '800',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1.5px solid #09090b',
                  lineHeight: 1
                }}>
                  {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                </span>
              )}
            </div>
            <span style={labelStyle}>Inbox</span>
          </button>

          <button 
            className="nhm-tactile"
            onClick={() => handleTabSwitch("profile")} 
            style={{...btnStyle, color: activeTab === 'profile' ? '#d4d4d8' : '#71717a'}}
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
                  width: "24px",
                  height: "24px",
                  borderRadius: "50%",
                  objectFit: "cover",
                  backgroundColor: "#18181b",
                  display: "block",
                  border: activeTab === "profile"
                    ? "2px solid #f4f4f5"
                    : "1.5px solid rgba(255, 255, 255, 0.25)",
                  boxSizing: "border-box"
                }}
              />
            ) : (
              <User size={24} strokeWidth={activeTab === 'profile' ? 2.5 : 2} fill={activeTab === 'profile' ? 'currentColor' : 'none'} />
            )}
            <span style={labelStyle}>Profile</span>
          </button>

          {user?.role === 'admin' && (
            <button 
              className="nhm-tactile"
              onClick={() => handleTabSwitch("admin")} 
              style={{...btnStyle, color: activeTab === 'admin' ? '#d4d4d8' : '#71717a'}}
            >
              <ShieldCheck size={24} strokeWidth={activeTab === 'admin' ? 2.5 : 2} fill={activeTab === 'admin' ? 'currentColor' : 'none'} />
              <span style={labelStyle}>Admin</span>
            </button>
          )}
        </nav>
      )}

      <Suspense fallback={null}>
        {showPaywall && isLoggedIn && (
          <PaywallModal user={user} onClose={handleClosePaywall} zIndex={paywallZIndex} />
        )}

        {activeLegalPage && (
          <LegalPages 
            initialPage={activeLegalPage} 
            onBack={handleCloseLegal} 
          />
        )}

        {activeVideo && (() => {
          let resolvedNextVideo = null;
          try {
            const list = typeof window !== "undefined" ? window.__activeVideoPlaylist : null;
            if (Array.isArray(list) && list.length > 1) {
              const idx = list.findIndex((item) => String(item?.message_id) === String(activeVideo?.message_id));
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
            <div style={{ position: "fixed", inset: 0, zIndex: videoZIndex, background: "var(--bg-color)" }}>
              <FullscreenPlayer 
                video={activeVideo}
                nextVideo={resolvedNextVideo}
                currentUser={user} 
                onClose={handleCloseVideo} 
                isDesktop={window.innerWidth > 1024} 
                onCommentClick={handleOpenComments}
                onCreatorClick={handleOpenCreator}
              />
            </div>
          );
          return typeof document !== "undefined"
            ? createPortal(playerOverlay, document.body)
            : playerOverlay;
        })()}

        {/* 🟢 THE FIX: Actually render the Comment Modal when activeCommentVideo is set */}
        {activeCommentVideo && (
          <CommentSectionModal 
            key={activeCommentVideo.message_id}
            video={activeCommentVideo} 
            onClose={handleCloseComments} 
            zIndex={commentZIndex}
          />
        )}

        {/* 🌟 DISCOVER CREATORS MODAL */}
        {showDiscoverCreators && (
          <DiscoverCreatorsModal 
            isOpen={showDiscoverCreators}
            currentUser={user}
            onClose={handleCloseDiscoverCreators}
            onCreatorClick={(uname, options) => {
              handleOpenCreator(uname, options);
            }}
            onVideoClick={handleOpenVideo}
            zIndex={discoverZIndex}
          />
        )}

        {/* 🟢 CREATOR PROFILE MODAL */}
        {viewingCreator && (
          <CreatorProfileModal 
            creatorUsername={viewingCreator} 
            currentUser={user} 
            autoOpenSubscribe={creatorAutoSubscribe}
            onClose={handleCloseCreator} 
            onVideoClick={handleOpenVideo} 
            setShowPaywall={handleSetShowPaywall} 
            onSubscriptionUpdated={refreshUser}
            onCommentClick={handleOpenComments}
            zIndex={creatorZIndex}
          />
        )}

        {/* 🟢 DIRECT MESSAGES MODAL */}
        {messagesModalState.isOpen && Boolean(isLoggedIn) && (
          <MessagesModal
            isOpen={true}
            initialPartner={messagesModalState.partner}
            currentUser={user}
            onClose={handleCloseMessages}
            onOpenCreator={(uname, opts) => handleOpenCreator(uname, opts)}
            zIndex={messagesZIndex}
          />
        )}

        {/* 🟢 IN-APP NOTIFICATIONS MODAL */}
        {showNotificationsModal && Boolean(isLoggedIn) && (
          <NotificationsModal
            isOpen={true}
            onClose={() => setShowNotificationsModal(false)}
            zIndex={notificationsZIndex}
          />
        )}

        {/* 🟢 INTERESTS ONBOARDING MODAL */}
        {showOnboardingModal && Boolean(isLoggedIn) && (
          <InterestOnboardingModal
            isOpen={true}
            user={user}
            onClose={() => setShowOnboardingModal(false)}
            onSaved={(updatedSettings) => {
              setUser((prev) => (prev ? { ...prev, settings: updatedSettings } : prev));
            }}
          />
        )}

        {/* 🟢 GLOBAL TOAST NOTIFICATIONS & NATIVE DIALOGS */}
        <AppToast />
        <ConfirmDialogModal />
        <ShareSheetModal />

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
        {showAuthModal && !isLoggedIn && (
          createPortal(
            <div 
              style={{ position: "fixed", inset: 0, zIndex: 1000350 }}
              onClick={(e) => e.stopPropagation()}
            >
              <AuthForm 
                initialMode={authModalConfig.mode}
                initialAccountType={authModalConfig.accountType}
                onLoginSuccess={(u, t) => {
                  onLoginSuccess(u, t);
                  handleCloseAuthModal();
                }} 
                onClose={handleCloseAuthModal} 
              />
            </div>,
            document.body
          )
        )}
      </Suspense>

      <TapLiveEffect />
      
    </div>
  );
}

// 🖌 STYLES
const navStyle = { position: 'fixed', bottom: 0, left: 0, right: 0, height: '70px', backgroundColor: '#09090b', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-around', alignItems: 'center', zIndex: 10000, paddingBottom: 'env(safe-area-inset-bottom)' };
const btnStyle = { background: 'none', border: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', cursor: 'pointer', flex: 1, transition: 'all 0.3s ease' };
const labelStyle = { fontSize: '10px', fontWeight: '700' };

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