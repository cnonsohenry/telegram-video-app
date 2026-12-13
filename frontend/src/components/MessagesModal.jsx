import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Send, Search, Lock, Loader2, X, Trash2, Smile, ImagePlus, Play } from "lucide-react";
import { APP_CONFIG } from "../config";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import DirectMessageIcon from "./DirectMessageIcon";
import MediaPickerSheet from "./MediaPickerSheet";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { parseGiftMessagePayload, formatStars } from "../utils/stars";
import { GiftEmblem, StarAmount } from "./StarEmblems";
import { showToast } from "../utils/toast";
import { useScrollLock } from "../utils/scrollLock";
import { trackEvent } from "../utils/behaviorTracker";
import { useVisualViewport } from "../hooks/useVisualViewport";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import {
  CHAT_QUICK_EMOJIS as DM_QUICK_EMOJIS,
  CHAT_STICKERS as DM_STICKERS,
  CHAT_DOODLE_WALLPAPER as WHATSAPP_CHAT_WALLPAPER,
  compressChatImage as compressImageForDm,
  preloadChatImage as preloadImageUrl
} from "../utils/chatTheme";

// Fast stale-while-revalidate caches (memory + sessionStorage) for instant open
const dmInboxCache = new Map();
const dmThreadCache = new Map();

function getStorageKey(uid, suffix) {
  return `dm_v2_${uid || "anon"}_${suffix}`;
}

function getCachedInbox(uid) {
  const key = String(uid || "anon");
  if (dmInboxCache.has(key)) return dmInboxCache.get(key);
  try {
    const raw = sessionStorage.getItem(getStorageKey(key, "inbox"));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        dmInboxCache.set(key, parsed);
        return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function setCachedInbox(uid, list) {
  const key = String(uid || "anon");
  const safeList = Array.isArray(list) ? list : [];
  dmInboxCache.set(key, safeList);
  try {
    sessionStorage.setItem(getStorageKey(key, "inbox"), JSON.stringify(safeList.slice(0, 40)));
  } catch (_) {}
}

function getCachedThread(uid, username) {
  if (!username) return null;
  const cacheKey = `${uid || "anon"}:${String(username).toLowerCase()}`;
  if (dmThreadCache.has(cacheKey)) return dmThreadCache.get(cacheKey);
  try {
    const raw = sessionStorage.getItem(getStorageKey(uid, `thread_${String(username).toLowerCase()}`));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.messages)) {
        dmThreadCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function setCachedThread(uid, username, payload) {
  if (!username || !payload) return;
  const cacheKey = `${uid || "anon"}:${String(username).toLowerCase()}`;
  const cleanMsgs = (Array.isArray(payload.messages) ? payload.messages : [])
    .filter((m) => !m._optimistic && Number(m.id) > 0)
    .slice(-60);
  const snapshot = {
    partner: payload.partner || null,
    can_message: payload.can_message !== false,
    requires_subscription: Boolean(payload.requires_subscription),
    is_subscribed: Boolean(payload.is_subscribed),
    reason: payload.reason || "",
    messages: cleanMsgs
  };
  dmThreadCache.set(cacheKey, snapshot);
  try {
    sessionStorage.setItem(
      getStorageKey(uid, `thread_${String(username).toLowerCase()}`),
      JSON.stringify(snapshot)
    );
  } catch (_) {}
}



function resolveSharedPostData(msg) {
  if (!msg) return null;
  if (msg.shared_post && msg.shared_post.message_id) {
    return msg.shared_post;
  }
  const urlMatch =
    (msg.media_type === "post" && msg.media_url
      ? String(msg.media_url).match(/\/v\/([A-Za-z0-9_-]+)/)
      : null) ||
    String(msg.body || "").match(/https?:\/\/[^\s]*\/v\/([A-Za-z0-9_-]+)|(?:^|\s)\/v\/([A-Za-z0-9_-]+)/);
  if (!urlMatch) return null;
  const pid = urlMatch[1] || urlMatch[2];
  if (!pid) return null;
  return {
    message_id: pid,
    caption: "",
    thumbnail_url: `${APP_CONFIG.apiUrl}/og-thumb/${encodeURIComponent(pid)}.jpg`,
    creator_username: null,
    creator_name: "Watch Post",
    creator_avatar: null,
    creator_verified: false
  };
}

function stripSharedPostUrlFromBody(body = "", messageId = "") {
  if (!body || !messageId) return String(body || "").trim();
  const escId = String(messageId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return String(body)
    .replace(new RegExp(`https?:\\/\\/[^\\s]*\\/v\\/${escId}(?:\\?[^\\s]*)?`, "gi"), "")
    .replace(new RegExp(`(?:^|\\s)\\/v\\/${escId}(?:\\?[^\\s]*)?`, "gi"), "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function formatShortTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24 && d.getDate() === now.getDate()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays < 7) {
    return d.toLocaleDateString([], { weekday: "short" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function MessagesModal({
  isOpen,
  isExiting = false,
  initialPartner = null,
  currentUser = null,
  onClose,
  onOpenCreator,
  zIndex = 1000250
}) {
  const userId = currentUser?.id ? String(currentUser.id) : "anon";
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useScrollLock(Boolean(isOpen && !isExiting));

  const [isDesktop, setIsDesktop] = useState(
    typeof window !== "undefined" ? window.innerWidth >= 768 : false
  );
  const dmViewport = useVisualViewport(Boolean(isOpen) && !isDesktop);
  const [activePartner, setActivePartner] = useState(initialPartner);
  const [openedDirectly, setOpenedDirectly] = useState(Boolean(initialPartner?.username));
  const [viewDirection, setViewDirection] = useState("initial"); // "initial" | "forward" | "back"

  // Inbox state
  const [conversations, setConversations] = useState(() => getCachedInbox(userId) || []);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchUsers, setSearchUsers] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  // Thread state
  const [threadPartner, setThreadPartner] = useState(initialPartner);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [canMessage, setCanMessage] = useState(true);
  const [requiresSub, setRequiresSub] = useState(false);
  const [blockReason, setBlockReason] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showStickerTray, setShowStickerTray] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState(null);

  const inboxListRef = useRef(null);
  const threadListRef = useRef(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const latestMsgIdRef = useRef(0);
  const prewarmedThreadsRef = useRef(new Set());
  const localObjectUrlsRef = useRef(new Set());
  const threadAbortRef = useRef(null);

  useSmoothWheelScroll(inboxListRef, { enabled: isDesktop && Boolean(isOpen) && !activePartner });
  useSmoothWheelScroll(threadListRef, { enabled: isDesktop && Boolean(isOpen) && Boolean(activePartner) });

  // Navigation & history refs (avoids stale closures and listener thrashing)
  const wasOpenRef = useRef(false);
  const activePartnerRef = useRef(activePartner);
  activePartnerRef.current = activePartner;
  const openedDirectlyRef = useRef(openedDirectly);
  openedDirectlyRef.current = openedDirectly;
  const lightboxImageUrlRef = useRef(lightboxImageUrl);
  lightboxImageUrlRef.current = lightboxImageUrl;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const pushedModalRef = useRef(false);
  const pushedThreadRef = useRef(null);
  const pushedLightboxRef = useRef(false);
  const closeFallbackTimerRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Cleanup any leftover object URLs when modal unmounts
  useEffect(() => {
    return () => {
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
      }
      localObjectUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch (_) {}
      });
      localObjectUrlsRef.current.clear();
      if (threadAbortRef.current) {
        try { threadAbortRef.current.abort(); } catch (_) {}
        threadAbortRef.current = null;
      }
    };
  }, []);

  const hydrateThreadFromCache = useCallback(
    (partnerObj) => {
      if (!partnerObj?.username) return false;
      const cached = getCachedThread(userId, partnerObj.username);
      if (cached) {
        setThreadPartner(cached.partner || partnerObj);
        setCanMessage(cached.can_message !== false);
        setRequiresSub(Boolean(cached.requires_subscription));
        setBlockReason(cached.reason || "");
        setMessages(cached.messages);
        latestMsgIdRef.current = cached.messages.reduce(
          (mx, m) => Math.max(mx, Number(m.id || 0)),
          0
        );
        setLoadingThread(false);
        return true;
      }
      setThreadPartner(partnerObj);
      setMessages([]);
      latestMsgIdRef.current = 0;
      setLoadingThread(true);
      return false;
    },
    [userId]
  );

  const resetInternalState = useCallback(() => {
    if (threadAbortRef.current) {
      try { threadAbortRef.current.abort(); } catch (_) {}
      threadAbortRef.current = null;
    }
    activePartnerRef.current = null;
    setActivePartner(null);
    setThreadPartner(null);
    setOpenedDirectly(false);
    openedDirectlyRef.current = false;
    setMessages([]);
    setSearchQuery("");
    setSearchUsers([]);
    setDraft("");
    setShowStickerTray(false);
    setShowMediaPicker(false);
    setLightboxImageUrl(null);
    latestMsgIdRef.current = 0;
    pushedModalRef.current = false;
    pushedThreadRef.current = null;
    pushedLightboxRef.current = false;
  }, []);

  const handleCloseWholeModal = useCallback(() => {
    if (closeFallbackTimerRef.current) {
      clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }

    const st = window.history.state || {};
    let stepsBack =
      (pushedLightboxRef.current ? 1 : 0) +
      (pushedThreadRef.current ? 1 : 0) +
      (pushedModalRef.current ? 1 : 0);

    if (stepsBack === 0) {
      stepsBack =
        (st.messagesLightbox ? 1 : 0) +
        (st.messagesThread ? 1 : 0) +
        (st.messagesModal ? 1 : 0);
    }

    if (stepsBack > 0) {
      // Wait for popstate to fire after history rewinds so we never leak a stray popstate to App.jsx
      window.history.go(-stepsBack);
      closeFallbackTimerRef.current = setTimeout(() => {
        closeFallbackTimerRef.current = null;
        resetInternalState();
        if (onCloseRef.current) onCloseRef.current();
      }, 180);
      return;
    }

    resetInternalState();
    if (onCloseRef.current) onCloseRef.current();
  }, [resetInternalState]);

  const openLightbox = useCallback((url) => {
    if (!url) return;
    setLightboxImageUrl(url);
    const st = window.history.state || {};
    if (!st.messagesLightbox) {
      window.history.pushState({ ...st, messagesLightbox: true }, document.title);
      pushedLightboxRef.current = true;
    }
  }, []);

  const closeLightbox = useCallback(() => {
    if (pushedLightboxRef.current && window.history.state?.messagesLightbox) {
      window.history.back();
      return;
    }
    pushedLightboxRef.current = false;
    setLightboxImageUrl(null);
  }, []);

  // Deterministic history + modal lifecycle (runs on isOpen transitions only, no state churn)
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
        closeFallbackTimerRef.current = null;
      }
      if (!isExiting) {
        resetInternalState();
      }
      return;
    }

    const newlyOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (newlyOpened) {
      setViewDirection("initial");
      setSearchQuery("");
      setSearchUsers([]);
      setDraft("");
      setShowStickerTray(false);
      setShowMediaPicker(false);
      setLightboxImageUrl(null);
      pushedLightboxRef.current = false;

      const currentState = window.history.state || {};
      if (initialPartner?.username) {
        setActivePartner(initialPartner);
        setOpenedDirectly(true);
        openedDirectlyRef.current = true;
        hydrateThreadFromCache(initialPartner);
        const nextState = {
          ...currentState,
          messagesModal: true,
          messagesDirect: initialPartner.username
        };
        delete nextState.messagesThread;
        delete nextState.messagesLightbox;
        window.history.pushState(nextState, document.title);
        pushedModalRef.current = true;
        pushedThreadRef.current = null;
      } else {
        setActivePartner(null);
        setThreadPartner(null);
        setOpenedDirectly(false);
        openedDirectlyRef.current = false;
        setMessages([]);
        latestMsgIdRef.current = 0;
        const cachedInbox = getCachedInbox(userId);
        if (cachedInbox) {
          setConversations(cachedInbox);
          setLoadingInbox(false);
        } else {
          setLoadingInbox(true);
        }
        const nextState = { ...currentState, messagesModal: true };
        delete nextState.messagesThread;
        delete nextState.messagesDirect;
        delete nextState.messagesLightbox;
        window.history.pushState(nextState, document.title);
        pushedModalRef.current = true;
        pushedThreadRef.current = null;
      }
    }

    const handlePopState = (e) => {
      const st = e.state || {};

      // Closing Lightbox via Back
      if (lightboxImageUrlRef.current && !st.messagesLightbox) {
        pushedLightboxRef.current = false;
        setLightboxImageUrl(null);
        if (st.messagesModal) return;
      }

      // Whole modal exited
      if (!st.messagesModal) {
        if (closeFallbackTimerRef.current) {
          clearTimeout(closeFallbackTimerRef.current);
          closeFallbackTimerRef.current = null;
        }
        resetInternalState();
        if (onCloseRef.current) onCloseRef.current();
        return;
      }

      // Inside Inbox <-> Thread stack (when opened via Inbox tab)
      if (!openedDirectlyRef.current) {
        if (!st.messagesThread && activePartnerRef.current) {
          pushedThreadRef.current = null;
          activePartnerRef.current = null;
          if (threadAbortRef.current) {
            try { threadAbortRef.current.abort(); } catch (_) {}
            threadAbortRef.current = null;
          }
          setShowStickerTray(false);
          setShowMediaPicker(false);
          setViewDirection("back");
          setActivePartner(null);
          setThreadPartner(null);
          setMessages([]);
          setLoadingThread(false);
          latestMsgIdRef.current = 0;
        } else if (st.messagesThread) {
          const uname = String(st.messagesThread);
          pushedThreadRef.current = uname;
          if (activePartnerRef.current?.username?.toLowerCase() !== uname.toLowerCase()) {
            const matchedConv = conversationsRef.current.find(
              (c) => c.partner?.username?.toLowerCase() === uname.toLowerCase()
            );
            const targetObj = matchedConv?.partner || { username: uname };
            activePartnerRef.current = targetObj;
            setViewDirection("forward");
            setActivePartner(targetObj);
            hydrateThreadFromCache(targetObj);
          }
        }
      }
    };

    const handleExternalClose = () => {
      handleCloseWholeModal();
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (lightboxImageUrlRef.current) {
          closeLightbox();
        } else {
          handleCloseWholeModal();
        }
      }
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("closeMessagesModal", handleExternalClose);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("closeMessagesModal", handleExternalClose);
      window.removeEventListener("keydown", handleKeyDown);
    };
    // Intentionally depend ONLY on isOpen so internal state transitions never churn listeners or re-push history
  }, [isOpen]);

  // Handle direct-partner switch while modal is already open (e.g. Thread -> CreatorProfile -> Message button)
  useEffect(() => {
    if (!isOpen || !wasOpenRef.current) return;
    if (
      initialPartner?.username &&
      activePartnerRef.current?.username?.toLowerCase() !== initialPartner.username.toLowerCase()
    ) {
      setViewDirection("forward");
      setActivePartner(initialPartner);
      setOpenedDirectly(true);
      openedDirectlyRef.current = true;
      hydrateThreadFromCache(initialPartner);
    }
  }, [isOpen, initialPartner, hydrateThreadFromCache]);

  const fetchInbox = useCallback(
    async (silent = false) => {
      const token = localStorage.getItem("token");
      if (!token) return;
      const hasCached = Boolean(getCachedInbox(userId));
      if (!silent && !hasCached) setLoadingInbox(true);
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/messages/conversations`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          const convList = Array.isArray(data.conversations) ? data.conversations : [];
          setConversations(convList);
          setCachedInbox(userId, convList);

          // Prewarm top 3 conversations cleanly in background (mark_read=0 keeps unread badges intact!)
          convList.slice(0, 3).forEach((conv) => {
            const uname = conv?.partner?.username;
            if (!uname) return;
            const key = `${userId}:${uname.toLowerCase()}`;
            if (prewarmedThreadsRef.current.has(key) || getCachedThread(userId, uname)) return;
            prewarmedThreadsRef.current.add(key);
            fetch(
              `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(uname)}?mark_read=0`,
              { headers: { Authorization: `Bearer ${token}` } }
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((tData) => {
                if (tData && Array.isArray(tData.messages)) {
                  setCachedThread(userId, uname, tData);
                }
              })
              .catch(() => {});
          });
        }
      } catch (err) {
        console.error("Failed to fetch inbox:", err);
      } finally {
        setLoadingInbox(false);
      }
    },
    [userId]
  );

  const blockedPaywallRef = useRef("");

  const fetchThread = useCallback(
    async (partnerUname, incremental = false) => {
      const token = localStorage.getItem("token");
      if (!token || !partnerUname) return;
      if (
        activePartnerRef.current?.username?.toLowerCase() !== String(partnerUname).toLowerCase()
      ) {
        return;
      }

      if (!incremental && threadAbortRef.current) {
        try { threadAbortRef.current.abort(); } catch (_) {}
      }
      const controller = new AbortController();
      threadAbortRef.current = controller;

      const hasCached = Boolean(getCachedThread(userId, partnerUname));
      if (!incremental && !hasCached) setLoadingThread(true);
      try {
        const afterParam =
          incremental && latestMsgIdRef.current > 0 ? `?after_id=${latestMsgIdRef.current}` : "";
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(partnerUname)}${afterParam}`,
          { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        const stillViewing =
          activePartnerRef.current?.username?.toLowerCase() === String(partnerUname).toLowerCase();
        if (!stillViewing) return;

        if (res.ok) {
          const data = await res.json();
          if (
            controller.signal.aborted ||
            activePartnerRef.current?.username?.toLowerCase() !== String(partnerUname).toLowerCase()
          ) {
            return;
          }
          if (data.partner) setThreadPartner(data.partner);
          setCanMessage(Boolean(data.can_message));
          setRequiresSub(Boolean(data.requires_subscription));
          setBlockReason(data.reason || "");
          if (data.requires_subscription && !data.can_message) {
            const pKey = String(partnerUname).toLowerCase();
            if (blockedPaywallRef.current !== pKey) {
              blockedPaywallRef.current = pKey;
              trackEvent("dm_paywall_blocked", {
                event_category: "social",
                target_type: "creator",
                target_id: partnerUname,
                dedupMs: 5000,
              });
            }
          }

          const incoming = Array.isArray(data.messages) ? data.messages : [];
          if (incremental) {
            if (incoming.length > 0) {
              setMessages((prev) => {
                const seen = new Set(prev.map((m) => m.id));
                const added = incoming.filter((m) => !seen.has(m.id));
                if (added.length === 0) return prev;
                const next = [...prev, ...added];
                setCachedThread(userId, partnerUname, { ...data, messages: next });
                return next;
              });
              window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
            }
          } else {
            setMessages((prev) => {
              // Keep any in-flight optimistic messages so background sync never erases them
              const inFlight = prev.filter((m) => m._optimistic);
              const next = inFlight.length > 0 ? [...incoming, ...inFlight] : incoming;
              setCachedThread(userId, partnerUname, { ...data, messages: incoming });
              return next;
            });
            // Optimistically clear unread badge for this partner in inbox cache
            setConversations((prev) => {
              const idx = prev.findIndex(
                (c) => c.partner?.username?.toLowerCase() === partnerUname.toLowerCase()
              );
              if (idx === -1 || !prev[idx].unread_count) return prev;
              const next = prev.map((c, i) => (i === idx ? { ...c, unread_count: 0 } : c));
              setCachedInbox(userId, next);
              return next;
            });
            window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
          }

          const maxId = incoming.reduce(
            (mx, m) => Math.max(mx, Number(m.id || 0)),
            latestMsgIdRef.current
          );
          latestMsgIdRef.current = maxId;
        }
      } catch (err) {
        if (err?.name !== "AbortError") {
          console.error("Failed to fetch thread:", err);
        }
      } finally {
        if (
          activePartnerRef.current?.username?.toLowerCase() === String(partnerUname).toLowerCase()
        ) {
          setLoadingThread(false);
        }
      }
    },
    [userId]
  );

  // Load Inbox or Thread when active state changes (uses cache first for 0ms visual swap)
  useEffect(() => {
    if (!isOpen) return;
    if (activePartner?.username) {
      fetchThread(activePartner.username, false);
    } else {
      fetchInbox(false);
    }
  }, [isOpen, activePartner?.username, fetchThread, fetchInbox]);

  // Live gentle polling while modal is open & tab is visible
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (activePartner?.username) {
        fetchThread(activePartner.username, true);
      } else {
        fetchInbox(true);
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [isOpen, activePartner?.username, fetchThread, fetchInbox]);

  // Re-check messaging unlock status after user subscribes in overlaid creator profile
  useEffect(() => {
    if (!isOpen || !activePartner?.username) return;
    const onSubscribed = () => {
      fetchThread(activePartner.username, false);
    };
    window.addEventListener("userSubscribed", onSubscribed);
    return () => window.removeEventListener("userSubscribed", onSubscribed);
  }, [isOpen, activePartner?.username, fetchThread]);

  // Auto-scroll thread to newest message (instant on initial open/cached hydration, smooth for live arrivals)
  const prevMsgCountRef = useRef(0);
  useEffect(() => {
    if (!activePartner?.username) {
      prevMsgCountRef.current = 0;
      return;
    }
    if (messagesEndRef.current) {
      const behavior = prevMsgCountRef.current === 0 ? "auto" : "smooth";
      messagesEndRef.current.scrollIntoView({ behavior });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, activePartner?.username]);

  // Inbox user search debounce
  useEffect(() => {
    if (!isOpen || activePartner?.username) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchUsers([]);
      setSearchingUsers(false);
      return;
    }
    setSearchingUsers(true);
    const timer = setTimeout(async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/messages/search?q=${encodeURIComponent(q)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          const data = await res.json();
          setSearchUsers(Array.isArray(data.users) ? data.users : []);
        }
      } catch (e) {
        console.error("DM search failed:", e);
      } finally {
        setSearchingUsers(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, isOpen, activePartner?.username]);

  const updateInboxSummaryAfterSend = useCallback(
    (targetUname, msg) => {
      if (!targetUname || !msg) return;
      const snippet =
        msg.media_type === "gift"
          ? msg.body || "Sent a Collectible Gift"
          : msg.media_type === "image"
            ? msg.body
              ? `📷 ${msg.body}`
              : "📷 Photo"
            : msg.media_type === "sticker"
              ? msg.body || "Sticker"
              : msg.body || "";

      setConversations((prev) => {
        const idx = prev.findIndex(
          (c) => c.partner?.username?.toLowerCase() === targetUname.toLowerCase()
        );
        if (idx === -1) return prev;
        const updated = {
          ...prev[idx],
          last_message: snippet,
          last_message_at: msg.created_at || new Date().toISOString(),
          is_from_me: true,
          unread_count: 0
        };
        const next = [updated, ...prev.filter((_, i) => i !== idx)];
        setCachedInbox(userId, next);
        return next;
      });
    },
    [userId]
  );

  const sendMessagePayload = async ({ body = "", media_url = null, media_type = null } = {}) => {
    const cleanBody = String(body || "").trim();
    const targetUname = threadPartner?.username || activePartner?.username;
    if ((!cleanBody && !media_url && media_type !== "sticker") || !targetUname || sending) return false;
    const token = localStorage.getItem("token");
    if (!token) return false;

    setSending(true);
    const tempId = -Date.now();
    const optimistic = {
      id: tempId,
      sender_id: currentUser?.id,
      is_from_me: true,
      body: cleanBody,
      media_url: media_url || null,
      media_type: media_type || null,
      created_at: new Date().toISOString(),
      _optimistic: true
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(targetUname)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            body: cleanBody,
            media_url: media_url || null,
            media_type: media_type || null
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.message) {
        setMessages((prev) => {
          const next = prev.map((m) => (m.id === tempId ? data.message : m));
          const existingCache = getCachedThread(userId, targetUname) || {};
          setCachedThread(userId, targetUname, {
            ...existingCache,
            partner: threadPartner || activePartner,
            can_message: canMessage,
            requires_subscription: requiresSub,
            reason: blockReason,
            messages: next
          });
          return next;
        });
        latestMsgIdRef.current = Math.max(latestMsgIdRef.current, Number(data.message.id || 0));
        updateInboxSummaryAfterSend(targetUname, data.message);
        return true;
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        showToast(data.error || "Failed to send message", "error");
        if (data.requires_subscription) {
          setCanMessage(false);
          setRequiresSub(true);
        }
        return false;
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      showToast("Connection error while sending message", "error");
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setDraft("");
    setShowStickerTray(false);
    if (inputRef.current) inputRef.current.style.height = "auto";
    const ok = await sendMessagePayload({ body: text });
    if (!ok) setDraft(text);
  };

  const handleSendSticker = async (sticker) => {
    setShowStickerTray(false);
    await sendMessagePayload({ body: sticker, media_type: "sticker" });
  };

  const handleImagePicked = async (file) => {
    if (!file || uploadingMedia || sending) return;
    const token = localStorage.getItem("token");
    const targetUname = threadPartner?.username || activePartner?.username;
    if (!token || !targetUname) return;

    const captionText = draft.trim();
    setDraft("");
    setShowStickerTray(false);
    if (inputRef.current) inputRef.current.style.height = "auto";

    // Compress first (~20-50ms) or generate local preview immediately
    setUploadingMedia(true);
    const localUrl = URL.createObjectURL(file);
    localObjectUrlsRef.current.add(localUrl);
    const tempId = -Date.now();
    const optimistic = {
      id: tempId,
      sender_id: currentUser?.id,
      is_from_me: true,
      body: captionText,
      media_url: localUrl,
      media_type: "image",
      created_at: new Date().toISOString(),
      _optimistic: true,
      _uploading: true
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const processedFile = await compressImageForDm(file, 1280, 0.82);
      const formData = new FormData();
      formData.append("file", processedFile);

      const upRes = await fetch(`${APP_CONFIG.apiUrl}/api/messages/upload-media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      const upData = await upRes.json().catch(() => ({}));
      if (!upRes.ok || !upData.media_url) {
        throw new Error(upData.error || "Failed to upload picture");
      }

      const sendRes = await fetch(
        `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(targetUname)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            body: captionText,
            media_url: upData.media_url,
            media_type: "image"
          })
        }
      );
      const sendData = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok || !sendData.message) {
        throw new Error(sendData.error || "Failed to send picture");
      }

      // Pre-decode remote CDN URL so swapping off the local blob has zero flicker
      await preloadImageUrl(sendData.message.media_url, 2200);

      setMessages((prev) => {
        const next = prev.map((m) => (m.id === tempId ? sendData.message : m));
        const existingCache = getCachedThread(userId, targetUname) || {};
        setCachedThread(userId, targetUname, {
          ...existingCache,
          partner: threadPartner || activePartner,
          can_message: canMessage,
          requires_subscription: requiresSub,
          reason: blockReason,
          messages: next
        });
        return next;
      });
      latestMsgIdRef.current = Math.max(latestMsgIdRef.current, Number(sendData.message.id || 0));
      updateInboxSummaryAfterSend(targetUname, sendData.message);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (captionText) setDraft(captionText);
      showToast(err.message || "Could not send picture", "error");
    } finally {
      setUploadingMedia(false);
      localObjectUrlsRef.current.delete(localUrl);
      try {
        URL.revokeObjectURL(localUrl);
      } catch (_) {}
    }
  };

  const handleDeleteMessage = async (msgId) => {
    if (!msgId || msgId < 0) return;
    const token = localStorage.getItem("token");
    if (!token) return;
    const targetUname = threadPartner?.username || activePartner?.username;
    setMessages((prev) => {
      const next = prev.filter((m) => m.id !== msgId);
      if (targetUname) {
        const existingCache = getCachedThread(userId, targetUname) || {};
        setCachedThread(userId, targetUname, { ...existingCache, messages: next });
      }
      return next;
    });
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/messages/${msgId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (_) {}
  };

  const handleSelectPartnerFromInbox = (targetUser) => {
    if (!targetUser?.username) return;
    if (
      activePartnerRef.current?.username?.toLowerCase() ===
      String(targetUser.username).toLowerCase()
    ) {
      return;
    }
    setShowStickerTray(false);
    setShowMediaPicker(false);
    setViewDirection("forward");
    activePartnerRef.current = targetUser;
    setActivePartner(targetUser);
    hydrateThreadFromCache(targetUser);
    if (!openedDirectlyRef.current) {
      const current = window.history.state || {};
      if (current.messagesThread !== targetUser.username) {
        window.history.pushState(
          { ...current, messagesModal: true, messagesThread: targetUser.username },
          document.title
        );
        pushedThreadRef.current = targetUser.username;
      }
    }
  };

  const handleBack = () => {
    if (lightboxImageUrl) {
      closeLightbox();
      return;
    }
    if (activePartner && !openedDirectlyRef.current) {
      if (threadAbortRef.current) {
        try { threadAbortRef.current.abort(); } catch (_) {}
        threadAbortRef.current = null;
      }
      if (pushedThreadRef.current || window.history.state?.messagesThread) {
        window.history.back();
        return;
      }
      activePartnerRef.current = null;
      setViewDirection("back");
      setActivePartner(null);
      setThreadPartner(null);
      setMessages([]);
      setLoadingThread(false);
      fetchInbox(false);
    } else {
      handleCloseWholeModal();
    }
  };

  const panelRef = useRef(null);
  const backdropRef = useRef(null);
  const willCloseModalOnBack = Boolean(!activePartner || openedDirectlyRef.current);

  useSwipeBack({
    ref: panelRef,
    backdropRef,
    enabled: Boolean(!isDesktop && isOpen && !isExiting && !showMediaPicker && !lightboxImageUrl),
    keepOffscreenOnCommit: willCloseModalOnBack,
    onBack: handleBack
  });

  if (!isOpen) return null;

  const partner = activePartner ? (threadPartner || activePartner) : null;
  const filteredConvs = searchQuery.trim()
    ? conversations.filter((c) => {
        const q = searchQuery.trim().toLowerCase();
        return (
          (c.partner?.username || "").toLowerCase().includes(q) ||
          (c.partner?.display_name || "").toLowerCase().includes(q)
        );
      })
    : conversations;

  const existingPartnerUsernames = new Set(
    conversations.map((c) => (c.partner?.username || "").toLowerCase())
  );
  const newSearchPeople = searchUsers.filter(
    (u) => !existingPartnerUsernames.has((u.username || "").toLowerCase())
  );

  const hasDmViewportBox = !isDesktop && dmViewport.height > 120;
  const dmMobileBox = hasDmViewportBox
    ? {
        top: `${dmViewport.top}px`,
        left: `${dmViewport.left}px`,
        right: "auto",
        bottom: "auto",
        width: dmViewport.width > 0 ? `${dmViewport.width}px` : "100%",
        height: `${dmViewport.height}px`
      }
    : {};

  const modalContent = (
    <div
      ref={backdropRef}
      style={{
        position: "fixed",
        inset: 0,
        height: isDesktop ? "100%" : "100dvh",
        ...dmMobileBox,
        zIndex,
        backgroundColor: isDesktop ? "rgba(5, 6, 8, 0.58)" : "transparent",
        backdropFilter: isDesktop ? "blur(6px)" : "none",
        WebkitBackdropFilter: isDesktop ? "blur(6px)" : "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        overscrollBehavior: "contain",
        touchAction: isDesktop ? "auto" : "none",
        pointerEvents: isExiting ? "none" : "auto",
        animation: isDesktop
          ? (isExiting ? "nhmBackdropOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards" : "nhmBackdropIn 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
          : "none"
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (isDesktop && e.target === e.currentTarget) handleCloseWholeModal();
      }}
    >
      <div
        ref={panelRef}
        style={{
          width: isDesktop ? "500px" : "100%",
          maxWidth: isDesktop ? "94vw" : "100%",
          height: isDesktop ? "min(740px, 88vh)" : "100%",
          minHeight: isDesktop ? undefined : "100%",
          backgroundColor: partner ? "#09090b" : (isDesktop ? "#111215" : "#09090b"),
          backgroundImage: partner ? WHATSAPP_CHAT_WALLPAPER : "none",
          backgroundRepeat: partner ? "repeat" : undefined,
          backgroundSize: partner ? "380px 380px" : undefined,
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
          borderRadius: isDesktop ? "22px" : "0",
          boxShadow: isDesktop ? "0 20px 56px rgba(0, 0, 0, 0.52)" : "-12px 0 32px rgba(0, 0, 0, 0.48)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          overscrollBehavior: "contain",
          touchAction: "pan-y",
          color: "#f4f4f5",
          animation: isExiting
            ? (isDesktop
                ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                : "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
            : (isDesktop
                ? "nhmCardIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                : dmViewport.keyboardOpen
                  ? "none"
                  : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP HEADER (calm translucent obsidian bar with whisper hairline) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "12px 16px" : "10px 14px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
            backgroundColor: partner
              ? "rgba(9, 9, 11, 0.82)"
              : isDesktop
                ? "rgba(17, 18, 21, 0.88)"
                : "rgba(9, 9, 11, 0.88)",
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            flexShrink: 0,
            gap: "10px",
            zIndex: 4
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
            <button
              type="button"
              onClick={handleBack}
              className="nhm-tactile dm-icon-btn"
              style={{
                background: "transparent",
                border: "none",
                color: "#f4f4f5",
                cursor: "pointer",
                width: "48px",
                height: "48px",
                marginLeft: "-8px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "50%",
                touchAction: "manipulation",
                flexShrink: 0
              }}
              aria-label="Back"
            >
              <ArrowLeft size={23} strokeWidth={2.1} />
            </button>

            {partner ? (
              <div
                className="nhm-tactile"
                onClick={() => {
                  if (onOpenCreator && partner.username) {
                    onOpenCreator(partner.username);
                  }
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  minWidth: 0,
                  cursor: onOpenCreator ? "pointer" : "default"
                }}
              >
                <img
                  src={resolveAvatar(partner.avatar_url, partner.username)}
                  onError={(e) => handleAvatarError(e, partner.username)}
                  alt={partner.display_name || partner.username}
                  style={{
                    width: "38px",
                    height: "38px",
                    borderRadius: "50%",
                    objectFit: "cover",
                    backgroundColor: "#18181b",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    flexShrink: 0
                  }}
                />
                <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "1px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                    <span
                      style={getCreatorDisplayNameStyle(
                        partner.username,
                        partner.display_name || partner.username,
                        {
                          fontSize: "15px",
                          fontWeight: "700",
                          lineHeight: "1.2",
                          letterSpacing: "-0.01em",
                          color: "#f4f4f5",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis"
                        }
                      )}
                    >
                      {partner.display_name || partner.username}
                    </span>
                    {partner.is_verified && <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />}
                  </div>
                  <span style={{ fontSize: "12px", lineHeight: "1.2", color: "#a1a1aa" }}>
                    @{partner.username}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                <DirectMessageIcon size={21} color="#f4f4f5" strokeWidth={2.1} />
                <span style={{ fontSize: "19px", fontWeight: "700", letterSpacing: "-0.02em", color: "#f4f4f5" }}>
                  Messages
                </span>
              </div>
            )}
          </div>

          {isDesktop && (
            <button
              type="button"
              onClick={handleCloseWholeModal}
              className="nhm-tactile dm-icon-btn"
              style={{
                background: "rgba(255, 255, 255, 0.05)",
                border: "none",
                color: "#a1a1aa",
                width: "40px",
                height: "40px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0
              }}
              aria-label="Close messages"
            >
              <X size={19} />
            </button>
          )}
        </div>

        {/* BODY */}
        {!partner ? (
          /* ================= INBOX VIEW ================= */
          <div
            key="dm-inbox-view"
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              animation: viewDirection === "back" ? "dmInboxSlideIn 0.24s cubic-bezier(0.22, 1, 0.36, 1)" : "none"
            }}
          >
            <div style={{ padding: "12px 14px 8px 14px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  backgroundColor: isDesktop ? "#18181b" : "#14151a",
                  borderRadius: "9999px",
                  padding: "6px 14px",
                  minHeight: "42px",
                  border: searchFocused
                    ? "1px solid rgba(45, 212, 191, 0.35)"
                    : "1px solid rgba(255, 255, 255, 0.05)",
                  transition: "border-color 0.2s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease",
                  boxSizing: "border-box"
                }}
              >
                <Search size={17} color={searchFocused ? "#2dd4bf" : "#71717a"} style={{ flexShrink: 0, transition: "color 0.2s ease" }} />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations or users..."
                  style={{
                    flex: 1,
                    background: "none",
                    border: "none",
                    outline: "none",
                    color: "#f4f4f5",
                    fontSize: "14px",
                    lineHeight: "1.4"
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="nhm-tactile"
                    style={{
                      background: "rgba(255, 255, 255, 0.07)",
                      border: "none",
                      borderRadius: "50%",
                      color: "#a1a1aa",
                      cursor: "pointer",
                      width: "26px",
                      height: "26px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: 0,
                      flexShrink: 0
                    }}
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div
              ref={inboxListRef}
              className="custom-scrollbar"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overscrollBehavior: "contain",
                overscrollBehaviorY: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                padding: "4px 10px 20px 10px"
              }}
            >
              {loadingInbox && conversations.length === 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", padding: "4px 2px" }}>
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={`inbox-skel-${i}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        padding: "11px 10px",
                        borderRadius: "16px"
                      }}
                    >
                      <div
                        className="dm-skel"
                        style={{
                          width: "46px",
                          height: "46px",
                          borderRadius: "50%",
                          flexShrink: 0,
                          animationDelay: `${i * 75}ms`
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
                          <div
                            className="dm-skel"
                            style={{ width: `${34 + (i % 3) * 12}%`, height: "13px", borderRadius: "6px", animationDelay: `${i * 75}ms` }}
                          />
                          <div
                            className="dm-skel"
                            style={{ width: "32px", height: "10px", borderRadius: "5px", animationDelay: `${i * 75}ms` }}
                          />
                        </div>
                        <div
                          className="dm-skel"
                          style={{ width: `${56 + (i % 2) * 18}%`, height: "11px", borderRadius: "6px", animationDelay: `${i * 75 + 40}ms` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredConvs.length === 0 && newSearchPeople.length === 0 && !searchingUsers ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "72px 24px",
                    textAlign: "center",
                    color: "#a1a1aa"
                  }}
                >
                  <div
                    style={{
                      width: "56px",
                      height: "56px",
                      borderRadius: "50%",
                      backgroundColor: "#18181b",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: "14px"
                    }}
                  >
                    <DirectMessageIcon size={23} color="#a1a1aa" strokeWidth={1.9} />
                  </div>
                  <div style={{ fontSize: "16px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f4f4f5", marginBottom: "6px" }}>
                    {searchQuery.trim() ? "No matching users found" : "Your inbox is quiet"}
                  </div>
                  <div style={{ fontSize: "13px", maxWidth: "276px", lineHeight: "1.5", color: "#71717a" }}>
                    {searchQuery.trim()
                      ? "Try searching another username to start a conversation."
                      : "Message any community user from their profile, or subscribe to a creator to unlock direct messages."}
                  </div>
                </div>
              ) : (
                <>
                  {filteredConvs.map((c) => {
                    const p = c.partner;
                    if (!p) return null;
                    const hasUnread = c.unread_count > 0;
                    return (
                      <button
                        key={p.id || p.username}
                        type="button"
                        onClick={() => handleSelectPartnerFromInbox(p)}
                        className={`nhm-tactile dm-inbox-row${hasUnread ? " dm-inbox-row-unread" : ""}`}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          padding: "11px 12px",
                          marginBottom: "2px",
                          borderRadius: "16px",
                          border: "none",
                          cursor: "pointer",
                          textAlign: "left"
                        }}
                      >
                        <img
                          src={resolveAvatar(p.avatar_url, p.username)}
                          onError={(e) => handleAvatarError(e, p.username)}
                          alt={p.display_name || p.username}
                          style={{
                            width: "46px",
                            height: "46px",
                            borderRadius: "50%",
                            objectFit: "cover",
                            backgroundColor: "#18181b",
                            flexShrink: 0
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                              <span
                                style={getCreatorDisplayNameStyle(
                                  p.username,
                                  p.display_name || p.username,
                                  {
                                    fontSize: "14.5px",
                                    fontWeight: hasUnread ? "700" : "600",
                                    letterSpacing: "-0.01em",
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }
                                )}
                              >
                                {p.display_name || p.username}
                              </span>
                              {p.is_verified && <TwitterVerifiedBadge size={13} />}
                            </div>
                            <span
                              style={{
                                fontSize: "11.5px",
                                fontWeight: hasUnread ? "600" : "400",
                                color: hasUnread ? "#2dd4bf" : "#71717a",
                                flexShrink: 0
                              }}
                            >
                              {formatShortTime(c.last_message_at)}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "3px" }}>
                            <span
                              style={{
                                fontSize: "13px",
                                color: hasUnread ? "#e4e4e7" : "#a1a1aa",
                                fontWeight: hasUnread ? "500" : "400",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis"
                              }}
                            >
                              {c.is_from_me ? `You: ${c.last_message}` : c.last_message}
                            </span>
                            {hasUnread && (
                              <span
                                style={{
                                  minWidth: "20px",
                                  height: "20px",
                                  padding: "0 6px",
                                  borderRadius: "9999px",
                                  backgroundColor: "#14b8a6",
                                  color: "#09090b",
                                  fontSize: "11px",
                                  fontWeight: "800",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  flexShrink: 0
                                }}
                              >
                                {c.unread_count > 99 ? "99+" : c.unread_count}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {newSearchPeople.length > 0 && (
                    <div style={{ marginTop: "12px" }}>
                      <div style={{ padding: "4px 12px 6px 12px", fontSize: "11px", fontWeight: "700", color: "#71717a", letterSpacing: "0.06em" }}>
                        START NEW MESSAGE
                      </div>
                      {newSearchPeople.map((u) => (
                        <button
                          key={u.id || u.username}
                          type="button"
                          onClick={() => handleSelectPartnerFromInbox(u)}
                          className="nhm-tactile dm-inbox-row"
                          style={{
                            width: "100%",
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                            padding: "10px 12px",
                            marginBottom: "2px",
                            borderRadius: "16px",
                            border: "none",
                            cursor: "pointer",
                            textAlign: "left"
                          }}
                        >
                          <img
                            src={resolveAvatar(u.avatar_url, u.username)}
                            onError={(e) => handleAvatarError(e, u.username)}
                            alt={u.display_name || u.username}
                            style={{
                              width: "42px",
                              height: "42px",
                              borderRadius: "50%",
                              objectFit: "cover",
                              backgroundColor: "#18181b",
                              flexShrink: 0
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: "2px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                              <span
                                style={getCreatorDisplayNameStyle(
                                  u.username,
                                  u.display_name || u.username,
                                  {
                                    fontSize: "14px",
                                    fontWeight: "600",
                                    lineHeight: "1.2",
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }
                                )}
                              >
                                {u.display_name || u.username}
                              </span>
                              {u.is_verified && <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />}
                            </div>
                            <span style={{ fontSize: "12.5px", lineHeight: "1.2", color: "#71717a" }}>@{u.username}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchingUsers && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", padding: "6px 2px" }}>
                      {[0, 1].map((i) => (
                        <div key={`search-skel-${i}`} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "10px 12px" }}>
                          <div className="dm-skel" style={{ width: "42px", height: "42px", borderRadius: "50%", flexShrink: 0, animationDelay: `${i * 80}ms` }} />
                          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "7px" }}>
                            <div className="dm-skel" style={{ width: "42%", height: "12px", borderRadius: "6px", animationDelay: `${i * 80}ms` }} />
                            <div className="dm-skel" style={{ width: "28%", height: "10px", borderRadius: "5px", animationDelay: `${i * 80 + 40}ms` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          /* ================= 1-ON-1 CHAT THREAD VIEW ================= */
          <div
            key={`dm-thread-${partner.username}`}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              animation: viewDirection === "forward" ? "dmThreadSlideIn 0.24s cubic-bezier(0.22, 1, 0.36, 1)" : "none"
            }}
          >
            <div
              ref={threadListRef}
              className="custom-scrollbar"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overscrollBehavior: "contain",
                overscrollBehaviorY: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                padding: "16px 14px 12px 14px",
                display: "flex",
                flexDirection: "column"
              }}
            >
              {loadingThread && messages.length === 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "12px 2px" }}>
                  {[
                    { mine: false, w: "58%", h: "42px" },
                    { mine: false, w: "42%", h: "36px" },
                    { mine: true, w: "64%", h: "48px" },
                    { mine: false, w: "52%", h: "40px" },
                    { mine: true, w: "46%", h: "38px" }
                  ].map((b, idx) => (
                    <div
                      key={`thread-skel-${idx}`}
                      style={{
                        display: "flex",
                        justifyContent: b.mine ? "flex-end" : "flex-start"
                      }}
                    >
                      <div
                        className="dm-skel"
                        style={{
                          width: b.w,
                          height: b.h,
                          borderRadius: b.mine ? "18px 18px 6px 18px" : "18px 18px 18px 6px",
                          backgroundColor: b.mine ? "rgba(13, 79, 67, 0.35)" : "#18181b",
                          animationDelay: `${idx * 85}ms`
                        }}
                      />
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div
                  style={{
                    margin: "auto",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    padding: "28px 20px",
                    maxWidth: "320px",
                    width: "100%",
                    color: "#a1a1aa"
                  }}
                >
                  <div
                    onClick={() => {
                      if (onOpenCreator && partner.username) onOpenCreator(partner.username);
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: onOpenCreator ? "pointer" : "default"
                    }}
                  >
                    <img
                      src={resolveAvatar(partner.avatar_url, partner.username)}
                      onError={(e) => handleAvatarError(e, partner.username)}
                      alt={partner.display_name || partner.username}
                      style={{
                        display: "block",
                        margin: "0 auto 12px auto",
                        width: "68px",
                        height: "68px",
                        borderRadius: "50%",
                        objectFit: "cover",
                        backgroundColor: "#27272a",
                        border: "1px solid rgba(255, 255, 255, 0.08)"
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "5px",
                        marginBottom: "2px"
                      }}
                    >
                      <span
                        style={getCreatorDisplayNameStyle(
                          partner.username,
                          partner.display_name || partner.username,
                          {
                            fontSize: "16px",
                            fontWeight: "700",
                            color: "#f4f4f5",
                            lineHeight: "1.25"
                          }
                        )}
                      >
                        {partner.display_name || partner.username}
                      </span>
                      {partner.is_verified && <TwitterVerifiedBadge size={15} style={{ flexShrink: 0 }} />}
                    </div>
                    <div style={{ fontSize: "13px", color: "#a1a1aa", marginBottom: "10px" }}>
                      @{partner.username}
                    </div>
                  </div>
                  <div style={{ fontSize: "13px", lineHeight: "1.45", maxWidth: "260px", color: "#a1a1aa" }}>
                    {canMessage
                      ? `Send a message to start chatting with @${partner.username}.`
                      : blockReason || `Subscribe to @${partner.username} to unlock direct messages.`}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) => {
                  const isMine = Boolean(m.is_from_me);
                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;
                  const currTs = m.created_at ? new Date(m.created_at).getTime() : 0;
                  const prevTs = prevMsg?.created_at ? new Date(prevMsg.created_at).getTime() : 0;
                  const nextTs = nextMsg?.created_at ? new Date(nextMsg.created_at).getTime() : 0;
                  const groupedWithPrev = Boolean(
                    prevMsg && Boolean(prevMsg.is_from_me) === isMine && Math.abs(currTs - prevTs) < 240000
                  );
                  const groupedWithNext = Boolean(
                    nextMsg && Boolean(nextMsg.is_from_me) === isMine && Math.abs(nextTs - currTs) < 240000
                  );
                  const bubbleRadius = isMine
                    ? `${groupedWithPrev ? "18px" : "18px"} ${groupedWithPrev ? "6px" : "18px"} ${groupedWithNext ? "6px" : "6px"} 18px`
                    : `${groupedWithPrev ? "6px" : "18px"} 18px 18px ${groupedWithNext ? "6px" : "6px"}`;
                  const isSticker = m.media_type === "sticker";
                  const isGift = m.media_type === "gift";
                  const giftPayload = isGift ? parseGiftMessagePayload(m) : null;
                  const isImage = m.media_type === "image" && Boolean(m.media_url);
                  const sharedPost = !isSticker && !isGift && !isImage ? resolveSharedPostData(m) : null;
                  const cleanSharedNote = sharedPost
                    ? stripSharedPostUrlFromBody(m.body, sharedPost.message_id)
                    : "";
                  return (
                    <div
                      key={m.id}
                      className={`dm-msg-row${m._optimistic ? " dm-bubble-enter" : ""}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: isMine ? "flex-end" : "flex-start",
                        marginTop: idx === 0 ? "0px" : groupedWithPrev ? "3px" : "12px"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-end", gap: "6px", maxWidth: "82%" }}>
                        {isMine && !m._optimistic && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(m.id)}
                            title="Delete message"
                            aria-label="Delete message"
                            className="nhm-tactile dm-del-btn"
                            style={{
                              background: "none",
                              border: "none",
                              color: "#71717a",
                              cursor: "pointer",
                              minWidth: "34px",
                              minHeight: "34px",
                              padding: "6px",
                              borderRadius: "50%",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center"
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                        {isSticker ? (
                          <div
                            style={{
                              fontSize: "58px",
                              lineHeight: 1.08,
                              padding: "2px 4px",
                              filter: "drop-shadow(0 3px 10px rgba(0,0,0,0.45))",
                              opacity: m._optimistic ? 0.72 : 1,
                              userSelect: "none"
                            }}
                          >
                            {m.body}
                          </div>
                        ) : giftPayload ? (
                          <div
                            style={{
                              width: "228px",
                              maxWidth: "100%",
                              borderRadius: bubbleRadius,
                              backgroundColor: "#111215",
                              backgroundImage: `radial-gradient(circle at 50% 0%, ${giftPayload.accent || "#e5c16c"}22 0%, transparent 62%)`,
                              border: `1px solid ${giftPayload.accent || "#e5c16c"}34`,
                              padding: "16px 14px 14px",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              textAlign: "center",
                              gap: "8px",
                              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.36)"
                            }}
                          >
                            <div
                              style={{
                                width: "60px",
                                height: "60px",
                                borderRadius: "16px",
                                backgroundColor: "rgba(255,255,255,0.03)",
                                border: "1px solid rgba(255,255,255,0.08)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center"
                              }}
                            >
                              <GiftEmblem giftId={giftPayload.gift_id} size={40} accent={giftPayload.accent} />
                            </div>
                            <div style={{ fontSize: "9.5px", fontWeight: "700", letterSpacing: "0.09em", color: "#71717a", textTransform: "uppercase" }}>
                              Collectible Gift
                            </div>
                            <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5", letterSpacing: "-0.01em", lineHeight: 1.2 }}>
                              {Number(giftPayload.quantity || 1) > 1 ? `${giftPayload.quantity}x ` : ""}{giftPayload.name || "Collectible Gift"}
                            </div>
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "5px",
                                padding: "4px 10px",
                                borderRadius: "999px",
                                backgroundColor: "rgba(255, 255, 255, 0.05)",
                                border: "1px solid rgba(255, 255, 255, 0.09)",
                                fontSize: "11.5px",
                                fontWeight: "700",
                                color: "#e4e4e7"
                              }}
                            >
                              <StarAmount amount={giftPayload.stars} size={11} suffix=" Stars" />
                            </div>
                            {giftPayload.note && (
                              <div
                                style={{
                                  width: "100%",
                                  paddingTop: "8px",
                                  marginTop: "2px",
                                  borderTop: "1px solid rgba(255,255,255,0.07)",
                                  fontSize: "12px",
                                  color: "#d4d4d8",
                                  lineHeight: 1.4
                                }}
                              >
                                "{giftPayload.note}"
                              </div>
                            )}
                          </div>
                        ) : sharedPost ? (
                          <div
                            onClick={() => {
                              trackEvent("dm_shared_post_click", {
                                event_category: "social",
                                target_type: "video",
                                target_id: String(sharedPost.message_id),
                                metadata: { creator: sharedPost.creator_username || "" },
                              });
                              window.dispatchEvent(
                                new CustomEvent("openSharedVideo", {
                                  detail: { message_id: sharedPost.message_id }
                                })
                              );
                            }}
                            style={{
                              width: "242px",
                              maxWidth: "100%",
                              borderRadius: isMine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                              backgroundColor: isMine ? "#0b3f36" : "#18181b",
                              border: "1px solid rgba(255, 255, 255, 0.11)",
                              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.48)",
                              overflow: "hidden",
                              cursor: "pointer",
                              opacity: m._optimistic ? 0.8 : 1
                            }}
                          >
                            {/* Instagram-style Creator Attribution Header */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                padding: "9px 11px",
                                backgroundColor: "rgba(255, 255, 255, 0.03)",
                                borderBottom: "1px solid rgba(255, 255, 255, 0.06)"
                              }}
                            >
                              {sharedPost.creator_username ? (
                                <img
                                  src={resolveAvatar(sharedPost.creator_avatar, sharedPost.creator_username)}
                                  onError={(e) => handleAvatarError(e, sharedPost.creator_username)}
                                  alt={sharedPost.creator_name || sharedPost.creator_username}
                                  style={{
                                    width: "24px",
                                    height: "24px",
                                    borderRadius: "50%",
                                    objectFit: "cover",
                                    backgroundColor: "#27272a",
                                    flexShrink: 0
                                  }}
                                />
                              ) : (
                                <div
                                  style={{
                                    width: "24px",
                                    height: "24px",
                                    borderRadius: "50%",
                                    backgroundColor: "#27272a",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    flexShrink: 0
                                  }}
                                >
                                  <Play size={11} fill="#e4e4e7" color="#e4e4e7" style={{ marginLeft: "1px" }} />
                                </div>
                              )}
                              <div style={{ minWidth: 0, flex: 1, display: "flex", alignItems: "center", gap: "4px" }}>
                                <span
                                  style={{
                                    fontSize: "12.5px",
                                    fontWeight: "700",
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }}
                                >
                                  {sharedPost.creator_name ||
                                    (sharedPost.creator_username ? `@${sharedPost.creator_username}` : "Shared Post")}
                                </span>
                                {sharedPost.creator_verified && (
                                  <TwitterVerifiedBadge size={12} style={{ flexShrink: 0 }} />
                                )}
                              </div>
                              {sharedPost.is_premium && (
                                <span
                                  style={{
                                    fontSize: "10px",
                                    fontWeight: "800",
                                    padding: "2px 6px",
                                    borderRadius: "6px",
                                    backgroundColor: "rgba(255, 255, 255, 0.12)",
                                    color: "#f4f4f5",
                                    flexShrink: 0
                                  }}
                                >
                                  VIP
                                </span>
                              )}
                            </div>

                            {/* Video Thumbnail Area */}
                            <div
                              style={{
                                position: "relative",
                                width: "100%",
                                aspectRatio: "4 / 4.4",
                                maxHeight: "265px",
                                backgroundColor: "#0f1014",
                                overflow: "hidden"
                              }}
                            >
                              <img
                                src={
                                  sharedPost.thumbnail_url ||
                                  `${APP_CONFIG.apiUrl}/og-thumb/${encodeURIComponent(sharedPost.message_id)}.jpg`
                                }
                                alt={sharedPost.caption || "Shared post"}
                                referrerPolicy="origin"
                                decoding="async"
                                loading="eager"
                                onError={(e) => {
                                  if (!e.currentTarget.dataset.fb) {
                                    e.currentTarget.dataset.fb = "1";
                                    e.currentTarget.src = `${APP_CONFIG.apiUrl}/og-thumb/${encodeURIComponent(sharedPost.message_id)}.jpg`;
                                  }
                                }}
                                style={{
                                  display: "block",
                                  width: "100%",
                                  height: "100%",
                                  objectFit: "cover"
                                }}
                              />

                              {/* Centered Frosted Play Badge */}
                              <div
                                style={{
                                  position: "absolute",
                                  inset: 0,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  background:
                                    "linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.06) 55%, rgba(0,0,0,0.74) 100%)"
                                }}
                              >
                                <div
                                  style={{
                                    width: "46px",
                                    height: "46px",
                                    borderRadius: "50%",
                                    backgroundColor: "rgba(9, 9, 11, 0.62)",
                                    backdropFilter: "blur(8px)",
                                    WebkitBackdropFilter: "blur(8px)",
                                    border: "1px solid rgba(255, 255, 255, 0.22)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.5)"
                                  }}
                                >
                                  <Play size={20} fill="#ffffff" color="#ffffff" style={{ marginLeft: "2px" }} />
                                </div>
                              </div>

                              {/* Bottom Caption Overlay on Thumbnail */}
                              {(sharedPost.caption || cleanSharedNote) && (
                                <div
                                  style={{
                                    position: "absolute",
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    padding: "10px 11px 9px 11px",
                                    fontSize: "12.5px",
                                    fontWeight: "600",
                                    lineHeight: "1.35",
                                    color: "#f4f4f5",
                                    display: "-webkit-box",
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: "vertical",
                                    overflow: "hidden",
                                    textShadow: "0 1px 4px rgba(0,0,0,0.85)"
                                  }}
                                >
                                  {sharedPost.caption || cleanSharedNote}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : isImage ? (
                          <div
                            style={{
                              position: "relative",
                              padding: "4px",
                              borderRadius: bubbleRadius,
                              backgroundColor: isMine ? "#0d4f43" : "#18181b",
                              border: isMine
                                ? "1px solid rgba(45, 212, 191, 0.14)"
                                : "1px solid rgba(255, 255, 255, 0.06)",
                              boxShadow: "0 2px 10px rgba(0, 0, 0, 0.28)",
                              opacity: m._optimistic && !m._uploading ? 0.78 : 1,
                              overflow: "hidden"
                            }}
                          >
                            <img
                              src={m.media_url}
                              alt="Attachment"
                              referrerPolicy="origin"
                              decoding="async"
                              loading="eager"
                              onClick={() => openLightbox(m.media_url)}
                              style={{
                                display: "block",
                                width: "100%",
                                maxWidth: "240px",
                                maxHeight: "300px",
                                borderRadius: "14px",
                                objectFit: "cover",
                                cursor: "pointer",
                                backgroundColor: "#111216"
                              }}
                            />
                            {m._uploading && (
                              <div
                                style={{
                                  position: "absolute",
                                  bottom: m.body ? "42px" : "12px",
                                  right: "12px",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  padding: "4px 9px",
                                  borderRadius: "999px",
                                  backgroundColor: "rgba(9, 9, 11, 0.72)",
                                  backdropFilter: "blur(6px)",
                                  WebkitBackdropFilter: "blur(6px)",
                                  fontSize: "11px",
                                  fontWeight: "600",
                                  color: "#e4e4e7"
                                }}
                              >
                                <Loader2 size={11} className="animate-spin" color="#2dd4bf" />
                                <span>Sending</span>
                              </div>
                            )}
                            {m.body && (
                              <div
                                style={{
                                  padding: "7px 10px 5px 10px",
                                  color: "#f4f4f5",
                                  fontSize: "14px",
                                  lineHeight: "1.4",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word"
                                }}
                              >
                                {m.body}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            style={{
                              padding: "10px 14px",
                              borderRadius: bubbleRadius,
                              backgroundColor: isMine ? "#0d4f43" : "#18181b",
                              border: isMine
                                ? "1px solid rgba(45, 212, 191, 0.14)"
                                : "1px solid rgba(255, 255, 255, 0.05)",
                              color: "#f4f4f5",
                              fontSize: "14.5px",
                              lineHeight: "1.45",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                              boxShadow: "0 1px 4px rgba(0, 0, 0, 0.24)",
                              opacity: m._optimistic ? 0.78 : 1,
                              transition: "opacity 0.2s ease"
                            }}
                          >
                            {m.body}
                          </div>
                        )}
                      </div>
                      {!groupedWithNext && (
                        <span style={{ fontSize: "10.5px", color: "#71717a", marginTop: "4px", padding: "0 4px" }}>
                          {formatShortTime(m.created_at)}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* COMPOSER OR SUBSCRIPTION LOCK BAR (floats transparently over full-height wallpaper) */}
            {!loadingThread && !canMessage ? (
              <div
                style={{
                  padding: "10px 14px",
                  backgroundColor: "transparent",
                  paddingBottom: isDesktop ? "14px" : "calc(14px + env(safe-area-inset-bottom))"
                }}
              >
                <div
                  style={{
                    padding: "11px 14px",
                    borderRadius: "18px",
                    backgroundColor: "rgba(24, 24, 27, 0.9)",
                    backdropFilter: "blur(12px)",
                    WebkitBackdropFilter: "blur(12px)",
                    border: "1px solid rgba(255, 255, 255, 0.09)",
                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    <Lock size={16} color="#a1a1aa" style={{ flexShrink: 0 }} />
                    <span style={{ fontSize: "13px", color: "#d4d4d8" }}>
                      {requiresSub
                        ? `Subscribe to @${partner.username} to send messages`
                        : blockReason || "Messaging unavailable"}
                    </span>
                  </div>
                  {requiresSub && onOpenCreator && (
                    <button
                      type="button"
                      onClick={() => {
                        trackEvent("dm_paywall_unlock_click", {
                          event_category: "social",
                          target_type: "creator",
                          target_id: partner?.username || "",
                        });
                        onOpenCreator(partner.username, { autoSubscribe: true });
                      }}
                      style={{
                        padding: "8px 16px",
                        borderRadius: "18px",
                        backgroundColor: "#e4e4e7",
                        color: "#09090b",
                        border: "none",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: "pointer",
                        flexShrink: 0
                      }}
                    >
                      Subscribe
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                style={{
                  backgroundColor: "transparent",
                  paddingBottom: isDesktop
                    ? "12px"
                    : dmViewport.keyboardOpen
                      ? "8px"
                      : "calc(12px + env(safe-area-inset-bottom))"
                }}
              >
                {/* STICKERS & REACTIONS TRAY */}
                {showStickerTray && (
                  <div
                    style={{
                      margin: "0 12px 8px 12px",
                      padding: "12px",
                      borderRadius: "20px",
                      backgroundColor: "rgba(20, 22, 28, 0.94)",
                      backdropFilter: "blur(18px)",
                      WebkitBackdropFilter: "blur(18px)",
                      border: "1px solid rgba(255, 255, 255, 0.07)",
                      boxShadow: "0 12px 32px rgba(0, 0, 0, 0.48)",
                      animation: "dmTrayIn 0.2s cubic-bezier(0.22, 1, 0.36, 1) forwards"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: "8px",
                        padding: "0 2px"
                      }}
                    >
                      <span style={{ fontSize: "12px", fontWeight: "700", color: "#a1a1aa", letterSpacing: "0.04em" }}>
                        STICKERS & REACTIONS
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowStickerTray(false)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#71717a",
                          cursor: "pointer",
                          width: "36px",
                          height: "36px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: 0
                        }}
                        aria-label="Close stickers"
                      >
                        <X size={19} />
                      </button>
                    </div>

                    {/* Quick inline emojis (append to draft) */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "4px",
                        paddingBottom: "10px",
                        marginBottom: "10px",
                        borderBottom: "1px solid rgba(255, 255, 255, 0.08)"
                      }}
                    >
                      {DM_QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            setDraft((prev) => `${prev}${em}`);
                          }}
                          style={{
                            flex: 1,
                            height: "34px",
                            borderRadius: "10px",
                            border: "none",
                            backgroundColor: "rgba(255, 255, 255, 0.05)",
                            fontSize: "19px",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center"
                          }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>

                    {/* Big WhatsApp-style Sticker Grid (tap sends sticker immediately) */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(4, 1fr)",
                        gap: "8px",
                        maxHeight: "170px",
                        overflowY: "auto"
                      }}
                    >
                      {DM_STICKERS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleSendSticker(st)}
                          style={{
                            height: "52px",
                            borderRadius: "14px",
                            border: "none",
                            backgroundColor: "rgba(255, 255, 255, 0.04)",
                            fontSize: "30px",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center"
                          }}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* FAT WHATSAPP-STYLE COMPOSER CAPSULE + SEND CIRCLE */}
                <div
                  style={{
                    padding: "6px 12px 0 12px",
                    display: "flex",
                    alignItems: "flex-end",
                    gap: "8px"
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      minHeight: "54px",
                      borderRadius: "28px",
                      backgroundColor: "rgba(24, 24, 27, 0.88)",
                      backdropFilter: "blur(18px)",
                      WebkitBackdropFilter: "blur(18px)",
                      border: "1px solid rgba(255, 255, 255, 0.07)",
                      boxShadow: "0 4px 18px rgba(0, 0, 0, 0.32)",
                      display: "flex",
                      alignItems: "flex-end",
                      padding: "3px 7px",
                      gap: "4px",
                      boxSizing: "border-box"
                    }}
                  >
                    {/* Stickers / Emoji Toggle Icon Inside Left */}
                    <button
                      type="button"
                      onClick={() => setShowStickerTray((v) => !v)}
                      aria-label="Stickers and emojis"
                      style={{
                        width: "44px",
                        height: "44px",
                        borderRadius: "50%",
                        border: "none",
                        background: "none",
                        color: showStickerTray ? "#2dd4bf" : "#a1a1aa",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        flexShrink: 0,
                        touchAction: "manipulation"
                      }}
                    >
                      <Smile size={24} strokeWidth={2} />
                    </button>

                    {/* Fat Auto-Expanding Textarea */}
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={draft}
                      onPointerDown={() => {
                        if (showStickerTray) setShowStickerTray(false);
                      }}
                      onFocus={() => dmViewport.resync()}
                      onBlur={() => dmViewport.resync()}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        e.target.style.height = "auto";
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                      placeholder="Message"
                      style={{
                        flex: 1,
                        minHeight: "50px",
                        maxHeight: "140px",
                        backgroundColor: "transparent",
                        color: "#f4f4f5",
                        border: "none",
                        padding: "12px 6px",
                        fontSize: "16px",
                        outline: "none",
                        resize: "none",
                        lineHeight: "1.42",
                        fontFamily: "inherit",
                        boxSizing: "border-box"
                      }}
                    />

                    {/* Picture Picker Icon Inside Right */}
                    <button
                      type="button"
                      disabled={uploadingMedia || sending}
                      onClick={() => setShowMediaPicker(true)}
                      aria-label="Add picture"
                      title="Add picture"
                      style={{
                        width: "44px",
                        height: "44px",
                        borderRadius: "50%",
                        border: "none",
                        background: "none",
                        color: uploadingMedia ? "#2dd4bf" : "#a1a1aa",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: uploadingMedia ? "wait" : "pointer",
                        flexShrink: 0,
                        touchAction: "manipulation"
                      }}
                    >
                      {uploadingMedia ? (
                        <Loader2 size={22} className="animate-spin" color="#2dd4bf" />
                      ) : (
                        <ImagePlus size={23} strokeWidth={2} />
                      )}
                    </button>
                  </div>

                  {/* Matched Send Button */}
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!draft.trim() || sending}
                    className="nhm-tactile"
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: draft.trim() ? "none" : "1px solid rgba(255, 255, 255, 0.06)",
                      backgroundColor: draft.trim() ? "#e4e4e7" : "rgba(24, 24, 27, 0.88)",
                      backdropFilter: "blur(16px)",
                      WebkitBackdropFilter: "blur(16px)",
                      boxShadow: "0 4px 16px rgba(0, 0, 0, 0.3)",
                      color: draft.trim() ? "#09090b" : "#71717a",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: draft.trim() ? "pointer" : "default",
                      flexShrink: 0,
                      transition: "background-color 0.2s cubic-bezier(0.22, 1, 0.36, 1), color 0.2s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1)"
                    }}
                    aria-label="Send message"
                  >
                    <Send size={21} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* App-Native Picture Picker Sheet */}
      <MediaPickerSheet
        isOpen={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        mediaType="image"
        title="Send picture"
        subtitle="Choose a photo from your library, camera, or files"
        onSelectFile={handleImagePicked}
      />

      {/* Full-Screen Photo Preview Lightbox */}
      {lightboxImageUrl && (
        <div
          onClick={closeLightbox}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: (zIndex || 1000250) + 10,
            backgroundColor: "rgba(0, 0, 0, 0.92)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px"
          }}
        >
          <button
            type="button"
            onClick={closeLightbox}
            aria-label="Close image preview"
            style={{
              position: "absolute",
              top: "18px",
              right: "18px",
              width: "46px",
              height: "46px",
              borderRadius: "50%",
              backgroundColor: "rgba(39, 39, 42, 0.88)",
              border: "none",
              color: "#f4f4f5",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <X size={24} />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Full view"
            referrerPolicy="origin"
            decoding="async"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: "100%",
              maxHeight: "88dvh",
              borderRadius: "14px",
              objectFit: "contain"
            }}
          />
        </div>
      )}
      <style>{`
        .dm-inbox-row {
          background-color: transparent;
          transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .dm-inbox-row-unread {
          background-color: rgba(255, 255, 255, 0.032);
        }
        .dm-inbox-row:hover {
          background-color: rgba(255, 255, 255, 0.055);
        }
        .dm-icon-btn {
          transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s ease;
        }
        .dm-icon-btn:hover {
          background-color: rgba(255, 255, 255, 0.08) !important;
          color: #f4f4f5 !important;
        }
        .dm-msg-row .dm-del-btn {
          opacity: 0.28;
          transition: opacity 0.18s ease, color 0.18s ease;
        }
        .dm-msg-row:hover .dm-del-btn,
        .dm-msg-row .dm-del-btn:focus-visible {
          opacity: 0.88;
          color: #a1a1aa;
        }
        .dm-skel {
          background-color: #18181b;
          animation: dmSkeletonPulse 1.5s ease-in-out infinite;
        }
        .dm-bubble-enter {
          animation: dmBubbleIn 0.22s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes dmSkeletonPulse {
          0%, 100% { opacity: 0.45; }
          50% { opacity: 0.9; }
        }
        @keyframes dmBubbleIn {
          from {
            opacity: 0;
            transform: translate3d(0, 8px, 0) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dmTrayIn {
          from {
            opacity: 0;
            transform: translate3d(0, 10px, 0) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dmBackdropFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes dmDesktopModalIn {
          from {
            opacity: 0;
            transform: scale(0.97) translate3d(0, 10px, 0);
          }
          to {
            opacity: 1;
            transform: scale(1) translate3d(0, 0, 0);
          }
        }
        @keyframes dmMobileModalIn {
          from {
            opacity: 0;
            transform: translate3d(0, 16px, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        @keyframes dmThreadSlideIn {
          from {
            opacity: 0;
            transform: translate3d(18px, 0, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        @keyframes dmInboxSlideIn {
          from {
            opacity: 0;
            transform: translate3d(-14px, 0, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
      `}</style>
    </div>
  );

  return createPortal(modalContent, document.body);
}
