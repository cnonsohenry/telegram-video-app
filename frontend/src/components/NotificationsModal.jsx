import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Bell,
  Heart,
  MessageCircle,
  Sparkles,
  UserPlus,
  Film,
  CheckCheck,
  Repeat2,
  Gift,
  Star,
  ShieldCheck,
  AlertCircle,
  X,
  ChevronDown,
  ChevronRight,
  Users,
  ExternalLink,
  Loader2,
  Compass
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StoryAvatar from "./StoryAvatar";
import { prefetchFeaturedCreators } from "./DiscoverCreatorsSection";
import { getGlobalFollow, setGlobalFollow } from "../utils/creatorProfileCache";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { showToast, promptLogin, promptEmailVerification } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useScrollLock } from "../utils/scrollLock";
import { useSwipeBack } from "../hooks/useSwipeGestures";

// Stale-while-revalidate cache per filter so switching pills or reopening feels 0ms instant
const notifFilterCache = new Map();

const FILTER_TABS = [
  { key: "all", label: "All" },
  { key: "follows", label: "Follows" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "drops", label: "Drops" },
  { key: "vip", label: "VIP" }
];

const BUCKET_META = [
  { key: "new", label: "New" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "Last 7 days" },
  { key: "month", label: "Last 30 days" },
  { key: "older", label: "Older" }
];

const DAY_MS = 24 * 60 * 60 * 1000;

function formatCompactTime(dateStr) {
  if (!dateStr) return "";
  const ts = new Date(dateStr).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return "now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d`;
  if (diffSec < 30 * 86400) return `${Math.floor(diffSec / (7 * 86400))}w`;
  try {
    return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } catch {
    return `${Math.floor(diffSec / (30 * 86400))}mo`;
  }
}

function formatCompactCount(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

function getNotificationBucket(notif, nowMs, sessionUnreadIds) {
  const ts = new Date(notif?.created_at || 0).getTime();
  const ageMs = Number.isFinite(ts) ? Math.max(0, nowMs - ts) : DAY_MS * 60;
  const wasSessionUnread = !notif.is_read || sessionUnreadIds.has(notif.id);
  if (wasSessionUnread && ageMs < DAY_MS) return "new";
  if (ageMs < DAY_MS) return "today";
  if (ageMs < 2 * DAY_MS) return "yesterday";
  if (ageMs < 7 * DAY_MS) return "week";
  if (ageMs < 30 * DAY_MS) return "month";
  return "older";
}

function getActorInfo(notif) {
  const rawUsername = String(notif?.actor_username || notif?.creator_username || "")
    .replace(/^@/, "")
    .trim();
  const displayName = String(
    notif?.actor_display_name || rawUsername || "Member"
  ).trim();
  return {
    id: notif?.actor_id || null,
    username: rawUsername,
    displayName,
    avatarUrl: notif?.actor_avatar_url || "",
    isVerified: Boolean(notif?.actor_is_verified),
    viewerFollows: Boolean(notif?.viewer_follows_actor)
  };
}

function getActionCopyForSingle(notif) {
  switch (notif.type) {
    case "follow":
      return "started following you.";
    case "like":
      return "liked your post.";
    case "repost":
      return "reposted your post.";
    case "comment":
      return notif.body ? `commented: ${notif.body}` : "commented on your post.";
    case "comment_reply":
      return notif.body ? `replied: ${notif.body}` : "replied to your comment.";
    case "new_drop":
      return notif.title && notif.title.toLowerCase().includes("vip")
        ? "shared a new VIP drop."
        : "posted a new drop.";
    case "subscribe":
      return "subscribed to your VIP.";
    case "tip":
    case "gift":
      return notif.body || "sent you a gift.";
    case "star_topup":
      return notif.title || "Stars added to your balance.";
    case "kyc_approved":
      return notif.title || "Your Creator verification was approved.";
    case "kyc_rejected":
      return notif.title || "Creator verification needs attention.";
    case "system_alert":
    case "feedback_update":
      return notif.title || "Update from Naija Homemade.";
    default:
      return notif.title || "interacted with you.";
  }
}

function getGroupBucketKey(notif, bucketKey) {
  const type = notif.type;
  if (type === "comment" || type === "comment_reply") {
    return `${bucketKey}::comment`;
  }
  if (type === "tip" || type === "gift") {
    return `${bucketKey}::gift`;
  }
  if (["follow", "like", "repost", "new_drop", "subscribe", "star_topup", "system_alert"].includes(type)) {
    return `${bucketKey}::${type}`;
  }
  return `${bucketKey}::${type || "other"}`;
}

function buildGroupedBuckets(notifications, sessionUnreadIds) {
  const nowMs = Date.now();
  const bucketMap = new Map();
  BUCKET_META.forEach((b) => bucketMap.set(b.key, []));

  for (const n of notifications || []) {
    const bKey = getNotificationBucket(n, nowMs, sessionUnreadIds);
    bucketMap.get(bKey).push(n);
  }

  const sections = [];
  for (const meta of BUCKET_META) {
    const bucketItems = bucketMap.get(meta.key) || [];
    if (bucketItems.length === 0) continue;

    // Group matching events within the same time bucket while preserving newest-first order
    const groupOrder = [];
    const groupsByKey = new Map();

    for (const item of bucketItems) {
      const gKey = getGroupBucketKey(item, meta.key);
      if (!groupsByKey.has(gKey)) {
        const entry = {
          groupKey: gKey,
          bucketKey: meta.key,
          kind:
            item.type === "comment" || item.type === "comment_reply"
              ? "comment"
              : item.type === "tip" || item.type === "gift"
                ? "gift"
                : item.type,
          items: [item]
        };
        groupsByKey.set(gKey, entry);
        groupOrder.push(entry);
      } else {
        groupsByKey.get(gKey).items.push(item);
      }
    }

    const entries = groupOrder.map((g) => {
      const latest = g.items[0];
      const isGroup = g.items.length >= 2;

      // Deduplicate actors (newest first) for clean stacked avatars & headline copy
      const seenActors = new Set();
      const uniqueActors = [];
      for (const it of g.items) {
        const actor = getActorInfo(it);
        const aKey = String(actor.id || actor.username || it.id).toLowerCase();
        if (!seenActors.has(aKey)) {
          seenActors.add(aKey);
          uniqueActors.push({ ...actor, notif: it });
        }
      }

      const thumbs = [];
      const seenThumbs = new Set();
      const uniqueEntities = new Set();
      for (const it of g.items) {
        if (it.entity_id) uniqueEntities.add(String(it.entity_id));
        if (it.thumbnail_url && !seenThumbs.has(it.thumbnail_url)) {
          seenThumbs.add(it.thumbnail_url);
          thumbs.push(it.thumbnail_url);
          if (thumbs.length >= 3) break;
        }
      }

      const unreadIds = g.items.filter((it) => !it.is_read).map((it) => it.id);
      return {
        ...g,
        isGroup,
        latest,
        uniqueActors,
        uniqueEntityCount: uniqueEntities.size,
        thumbnails: thumbs,
        primaryThumb: thumbs[0] || null,
        unreadIds,
        hasUnread: unreadIds.length > 0,
        allIds: g.items.map((it) => it.id)
      };
    });

    sections.push({
      key: meta.key,
      label: meta.label,
      totalNotifications: bucketItems.length,
      entries
    });
  }

  return sections;
}

export default function NotificationsModal({
  isOpen,
  isExiting = false,
  onClose,
  zIndex = 1000180,
  user = null
}) {
  const handleSafeClose = useModalHistory(Boolean(isOpen && !isExiting), onClose, "notificationsModal");
  useScrollLock(Boolean(isOpen && !isExiting));

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : false
  );
  const listRef = useRef(null);
  const panelRef = useRef(null);
  const backdropRef = useRef(null);
  const sessionUnreadIdsRef = useRef(new Set());

  useSmoothWheelScroll(listRef, { enabled: isDesktop && Boolean(isOpen) });
  useSwipeBack({
    ref: panelRef,
    backdropRef,
    enabled: !isDesktop && Boolean(isOpen) && !isExiting,
    keepOffscreenOnCommit: true,
    onBack: handleSafeClose
  });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleSafeClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleSafeClose]);

  const [filter, setFilter] = useState("all");
  const [notifications, setNotifications] = useState(() => notifFilterCache.get("all")?.items || []);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(() => Boolean(notifFilterCache.get("all")?.hasMore));
  const [loading, setLoading] = useState(() => !notifFilterCache.has("all"));
  const [loadingMore, setLoadingMore] = useState(false);
  const [unreadCount, setUnreadCount] = useState(() => Number(window.__unreadNotificationsCount || 0));
  const [unreadByFilter, setUnreadByFilter] = useState(() => notifFilterCache.get("all")?.unreadByFilter || {});

  // Interactive UI state: expanded groups, expanded "Older" section, expanded group pagination
  const [expandedGroups, setExpandedGroups] = useState({});
  const [expandedGroupShowAll, setExpandedGroupShowAll] = useState({});
  const [olderExpanded, setOlderExpanded] = useState(true);

  // Follow-back & suggestions state
  const [followingMap, setFollowingMap] = useState({});
  const [followLoadingMap, setFollowLoadingMap] = useState({});
  const [suggestedCreators, setSuggestedCreators] = useState([]);
  const [dismissedSuggestions, setDismissedSuggestions] = useState(() => new Set());
  const [showMoreSuggestions, setShowMoreSuggestions] = useState(false);

  const syncUnreadGlobal = useCallback((count, breakdown = null) => {
    const safeCount = Math.max(0, Number(count || 0));
    setUnreadCount(safeCount);
    if (breakdown && typeof breakdown === "object") {
      setUnreadByFilter(breakdown);
    }
    window.__unreadNotificationsCount = safeCount;
    window.dispatchEvent(new CustomEvent("notificationsUnreadChanged", { detail: { unreadCount: safeCount } }));
  }, []);

  const fetchNotifications = useCallback(async (selectedFilter = filter, targetPage = 1, append = false) => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }

    if (!append) {
      const cached = notifFilterCache.get(selectedFilter);
      if (cached?.items) {
        setNotifications(cached.items);
        setHasMore(Boolean(cached.hasMore));
        if (cached.unreadByFilter) setUnreadByFilter(cached.unreadByFilter);
        setLoading(false);
      } else {
        setLoading(true);
      }
    } else {
      setLoadingMore(true);
    }

    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/notifications?filter=${encodeURIComponent(selectedFilter)}&page=${targetPage}&limit=60`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        const incoming = Array.isArray(data.notifications) ? data.notifications : [];

        // Capture unread IDs for stable session bucketing in "New"
        incoming.forEach((it) => {
          if (!it.is_read) sessionUnreadIdsRef.current.add(it.id);
        });

        // Seed follow states cleanly from server enrichment
        const followSeed = {};
        incoming.forEach((it) => {
          const uname = String(it.actor_username || it.creator_username || "").replace(/^@/, "").trim().toLowerCase();
          if (uname && it.viewer_follows_actor !== undefined) {
            followSeed[uname] = Boolean(it.viewer_follows_actor);
          }
        });
        if (Object.keys(followSeed).length > 0) {
          setFollowingMap((prev) => ({ ...followSeed, ...prev }));
        }

        setNotifications((prev) => {
          const next = append
            ? [...prev, ...incoming.filter((x) => !prev.some((p) => p.id === x.id))]
            : incoming;
          notifFilterCache.set(selectedFilter, {
            items: next,
            hasMore: Boolean(data.hasMore),
            unreadByFilter: data.unread_by_filter || null
          });
          return next;
        });
        setPage(targetPage);
        setHasMore(Boolean(data.hasMore));
        syncUnreadGlobal(data.unread_count, data.unread_by_filter);
      }
    } catch {
      /* ignore network transient */
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [filter, syncUnreadGlobal]);

  // Load notifications & suggested creators when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setExpandedGroups({});
    fetchNotifications(filter, 1, false);
  }, [isOpen, filter, fetchNotifications]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    prefetchFeaturedCreators(false).then((list) => {
      if (active && Array.isArray(list) && list.length > 0) {
        setSuggestedCreators(list);
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Listen to global follow changes so buttons stay synced with Profile / Explore
  useEffect(() => {
    const onGlobalFollow = (e) => {
      const uname = String(e.detail?.username || "").replace(/^@/, "").trim().toLowerCase();
      if (!uname) return;
      if (typeof e.detail?.following === "boolean") {
        setFollowingMap((prev) => ({ ...prev, [uname]: e.detail.following }));
      }
    };
    window.addEventListener("creatorFollowChanged", onGlobalFollow);
    return () => window.removeEventListener("creatorFollowChanged", onGlobalFollow);
  }, []);

  const markIdsRead = useCallback(async (ids) => {
    const cleanIds = (Array.isArray(ids) ? ids : [ids]).map(Number).filter((x) => Number.isFinite(x) && x > 0);
    if (cleanIds.length === 0) return;
    const idSet = new Set(cleanIds);

    const token = localStorage.getItem("token");
    setNotifications((prev) => {
      const next = prev.map((n) => (idSet.has(n.id) ? { ...n, is_read: true } : n));
      const existingCache = notifFilterCache.get(filter);
      if (existingCache) notifFilterCache.set(filter, { ...existingCache, items: next });
      return next;
    });
    notifFilterCache.forEach((entry, k) => {
      if (entry?.items) {
        notifFilterCache.set(k, {
          ...entry,
          items: entry.items.map((n) => (idSet.has(n.id) ? { ...n, is_read: true } : n))
        });
      }
    });
    setUnreadCount((c) => Math.max(0, c - cleanIds.length));

    if (!token) return;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(cleanIds.length === 1 ? { id: cleanIds[0] } : { ids: cleanIds })
      });
      if (res.ok) {
        const d = await res.json();
        syncUnreadGlobal(d.unread_count, d.unread_by_filter);
      }
    } catch {
      /* ignore */
    }
  }, [filter, syncUnreadGlobal]);

  const handleMarkAllRead = async () => {
    const token = localStorage.getItem("token");
    if (!token) return;
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, is_read: true }));
      const existingCache = notifFilterCache.get(filter);
      if (existingCache) notifFilterCache.set(filter, { ...existingCache, items: next });
      return next;
    });
    notifFilterCache.forEach((entry, k) => {
      if (entry?.items) {
        notifFilterCache.set(k, {
          ...entry,
          items: entry.items.map((n) => ({ ...n, is_read: true }))
        });
      }
    });
    syncUnreadGlobal(0, { all: 0, follows: 0, likes: 0, comments: 0, drops: 0, vip: 0 });
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({})
      });
    } catch {
      /* ignore */
    }
  };

  const handleDismissNotifications = async (e, ids) => {
    e?.stopPropagation?.();
    const cleanIds = (Array.isArray(ids) ? ids : [ids]).map(Number).filter((x) => Number.isFinite(x) && x > 0);
    if (cleanIds.length === 0) return;
    const idSet = new Set(cleanIds);

    setNotifications((prev) => {
      const next = prev.filter((n) => !idSet.has(n.id));
      const existingCache = notifFilterCache.get(filter);
      if (existingCache) notifFilterCache.set(filter, { ...existingCache, items: next });
      return next;
    });
    notifFilterCache.forEach((entry, k) => {
      if (entry?.items) {
        notifFilterCache.set(k, {
          ...entry,
          items: entry.items.filter((n) => !idSet.has(n.id))
        });
      }
    });

    const token = localStorage.getItem("token");
    if (!token) return;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/notifications/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: cleanIds })
      });
      if (res.ok) {
        const d = await res.json();
        syncUnreadGlobal(d.unread_count, d.unread_by_filter);
      }
    } catch {
      /* ignore */
    }
  };

  const navigateFromNotification = useCallback((notif, { forceProfile = false } = {}) => {
    if (!notif) return;
    if (!notif.is_read) {
      markIdsRead([notif.id]);
    }
    handleSafeClose();

    if (forceProfile) {
      const uname = notif.actor_username || notif.creator_username;
      if (uname) {
        window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
        return;
      }
    }

    if (notif.type === "system_alert") {
      window.dispatchEvent(new CustomEvent("navigateToTab", { detail: { tab: "admin", adminTab: "support" } }));
    } else if (
      ["new_drop", "like", "repost", "comment", "comment_reply"].includes(notif.type) &&
      notif.entity_id
    ) {
      window.dispatchEvent(
        new CustomEvent("openSharedVideo", { detail: { message_id: notif.entity_id } })
      );
    } else if (notif.actor_username || notif.creator_username) {
      window.dispatchEvent(
        new CustomEvent("openCreatorProfile", { detail: notif.actor_username || notif.creator_username })
      );
    }
  }, [handleSafeClose, markIdsRead]);

  const handleOpenProfile = useCallback((username) => {
    const clean = String(username || "").replace(/^@/, "").trim();
    if (!clean) return;
    handleSafeClose();
    window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: clean }));
  }, [handleSafeClose]);

  const getFollowState = useCallback((username, fallback = false) => {
    const key = String(username || "").replace(/^@/, "").trim().toLowerCase();
    if (!key) return false;
    if (followingMap[key] !== undefined) return Boolean(followingMap[key]);
    return getGlobalFollow(key, Boolean(fallback));
  }, [followingMap]);

  const handleFollowToggle = useCallback(async (e, username, initialFallback = false) => {
    e?.stopPropagation?.();
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("follow");
      return;
    }
    if (user && user.email_verified === false && user.role !== "admin") {
      promptEmailVerification({ reason: "follow", email: user.email || "" });
      return;
    }
    const clean = String(username || "").replace(/^@/, "").trim();
    const key = clean.toLowerCase();
    if (!clean || followLoadingMap[key]) return;

    const cur = getFollowState(clean, initialFallback);
    const next = !cur;

    setFollowingMap((prev) => ({ ...prev, [key]: next }));
    setFollowLoadingMap((prev) => ({ ...prev, [key]: true }));
    setGlobalFollow(clean, next);

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(clean)}/follow`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (data.requires_email_verification) {
          promptEmailVerification({ reason: "follow", email: data.email || user?.email || "" });
        }
        throw new Error(data.error || "Could not update follow");
      }
      const confirmed = Boolean(data.following);
      setFollowingMap((prev) => ({ ...prev, [key]: confirmed }));
      setGlobalFollow(clean, confirmed);
      window.dispatchEvent(new CustomEvent("creatorFollowChanged", { detail: { username: clean, following: confirmed } }));
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (err) {
      setFollowingMap((prev) => ({ ...prev, [key]: cur }));
      setGlobalFollow(clean, cur);
      showToast(err.message || "Could not update follow", "error");
    } finally {
      setFollowLoadingMap((prev) => ({ ...prev, [key]: false }));
    }
  }, [user, followLoadingMap, getFollowState]);

  const toggleGroupExpand = useCallback((entry) => {
    const key = entry.groupKey;
    setExpandedGroups((prev) => {
      const willOpen = !prev[key];
      if (willOpen && entry.unreadIds.length > 0) {
        markIdsRead(entry.unreadIds);
      }
      return { ...prev, [key]: willOpen };
    });
  }, [markIdsRead]);

  // Build chronological grouped buckets
  const sections = useMemo(
    () => buildGroupedBuckets(notifications, sessionUnreadIdsRef.current),
    [notifications]
  );

  // Build filtered "Suggested for you" creators list
  const myUsernameLower = String(user?.username || "").replace(/^@/, "").trim().toLowerCase();
  const visibleSuggestions = useMemo(() => {
    return (suggestedCreators || []).filter((c) => {
      const u = String(c?.username || "").replace(/^@/, "").trim().toLowerCase();
      if (!u) return false;
      if (myUsernameLower && u === myUsernameLower) return false;
      if (dismissedSuggestions.has(u)) return false;
      // Hide creators already followed before opening modal (keep ones just followed inside this modal so user sees "Following")
      if (followingMap[u] === undefined && getGlobalFollow(u, Boolean(c.is_following))) {
        return false;
      }
      return true;
    });
  }, [suggestedCreators, myUsernameLower, dismissedSuggestions, followingMap]);

  const displayedSuggestions = showMoreSuggestions
    ? visibleSuggestions.slice(0, 12)
    : visibleSuggestions.slice(0, 5);

  const renderTypeBadge = (type, bgRing) => {
    let icon = <Film size={11} strokeWidth={2} color="#f4f4f5" />;
    let bg = "#18181b";
    switch (type) {
      case "like":
        icon = <Heart size={10} strokeWidth={2.2} color="#ffffff" fill="#ffffff" />;
        bg = "#e11d48";
        break;
      case "repost":
        icon = <Repeat2 size={11} strokeWidth={2.2} color="#052e16" />;
        bg = "#34d399";
        break;
      case "comment":
      case "comment_reply":
        icon = <MessageCircle size={10} strokeWidth={2.2} color="#ffffff" fill="#ffffff" />;
        bg = "#2563eb";
        break;
      case "follow":
        icon = <UserPlus size={10} strokeWidth={2.2} color="#09090b" />;
        bg = "#e4e4e7";
        break;
      case "subscribe":
        icon = <Sparkles size={10} strokeWidth={2.2} color="#ffffff" />;
        bg = "#e11d48";
        break;
      case "gift":
      case "tip":
        icon = <Gift size={10} strokeWidth={2.2} color="#ffffff" />;
        bg = "#db2777";
        break;
      case "star_topup":
        icon = <Star size={10} strokeWidth={2.2} color="#09090b" fill="#09090b" />;
        bg = "#facc15";
        break;
      case "kyc_approved":
        icon = <ShieldCheck size={11} strokeWidth={2.2} color="#052e16" />;
        bg = "#34d399";
        break;
      case "kyc_rejected":
        icon = <AlertCircle size={11} strokeWidth={2.2} color="#ffffff" />;
        bg = "#e11d48";
        break;
      case "system_alert":
        icon = <AlertCircle size={11} strokeWidth={2.2} color="#09090b" />;
        bg = "#fbbf24";
        break;
      case "feedback_update":
        icon = <CheckCheck size={11} strokeWidth={2.2} color="#052e16" />;
        bg = "#34d399";
        break;
      case "new_drop":
      default:
        icon = <Film size={10} strokeWidth={2.1} color="#f4f4f5" />;
        bg = "#27272a";
        break;
    }

    return (
      <div
        style={{
          position: "absolute",
          right: "-3px",
          bottom: "-2px",
          width: "19px",
          height: "19px",
          borderRadius: "50%",
          backgroundColor: bg,
          border: `2px solid ${bgRing}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "none",
          zIndex: 4
        }}
      >
        {icon}
      </div>
    );
  };

  const renderGroupHeadline = (entry) => {
    const actors = entry.uniqueActors;
    const first = actors[0];
    const second = actors[1];
    const remainingCount = Math.max(0, actors.length - 2);
    const totalItems = entry.items.length;
    const isMultiPost = Number(entry.uniqueEntityCount || 0) > 1;
    const surfaceTime = formatCompactTime(entry.latest?.created_at);

    if (entry.kind === "system_alert") {
      return (
        <>
          <span style={{ fontWeight: 700, color: "#f4f4f5" }}>System alerts</span>{" "}
          <span style={{ color: "#d4d4d8" }}>
            · <strong style={{ color: "#f4f4f5", fontWeight: 600 }}>{totalItems} updates</strong> to review.
          </span>{" "}
          <span style={{ color: "#71717a", fontSize: "12px" }}>{surfaceTime}</span>
        </>
      );
    }

    if (entry.kind === "star_topup") {
      return (
        <>
          <span style={{ fontWeight: 700, color: "#f4f4f5" }}>Star balance</span>{" "}
          <span style={{ color: "#d4d4d8" }}>
            · <strong style={{ color: "#f4f4f5", fontWeight: 600 }}>{totalItems} top-ups</strong> completed.
          </span>{" "}
          <span style={{ color: "#71717a", fontSize: "12px" }}>{surfaceTime}</span>
        </>
      );
    }

    if (entry.kind === "new_drop") {
      return (
        <>
          <span style={{ fontWeight: 700, color: "#f4f4f5" }}>{first?.displayName || "Creator"}</span>
          {first?.isVerified && (
            <span style={{ display: "inline-flex", verticalAlign: "-2px", marginLeft: "3px" }}>
              <TwitterVerifiedBadge size={12.5} />
            </span>
          )}
          {second && remainingCount === 0 && (
            <>
              <span style={{ color: "#a1a1aa" }}> and </span>
              <span style={{ fontWeight: 700, color: "#f4f4f5" }}>{second.displayName}</span>
            </>
          )}
          {second && remainingCount > 0 && (
            <>
              <span style={{ color: "#a1a1aa" }}>, </span>
              <span style={{ fontWeight: 700, color: "#f4f4f5" }}>{second.displayName}</span>
              <span style={{ color: "#a1a1aa" }}> and </span>
              <span style={{ fontWeight: 700, color: "#f4f4f5" }}>
                {remainingCount} {remainingCount === 1 ? "other" : "others"}
              </span>
            </>
          )}{" "}
          <span style={{ color: "#d4d4d8" }}>
            posted <strong style={{ color: "#f4f4f5", fontWeight: 600 }}>{totalItems} new drops</strong>.
          </span>{" "}
          <span style={{ color: "#71717a", fontSize: "12px" }}>{surfaceTime}</span>
        </>
      );
    }

    const actionVerb =
      entry.kind === "follow"
        ? "started following you."
        : entry.kind === "like"
          ? isMultiPost ? "liked your posts." : "liked your post."
          : entry.kind === "repost"
            ? isMultiPost ? "reposted your posts." : "reposted your post."
            : entry.kind === "comment"
              ? isMultiPost ? "commented on your posts." : "commented on your post."
              : entry.kind === "subscribe"
                ? "subscribed to your VIP."
                : "sent you gifts.";

    return (
      <>
        <span style={{ fontWeight: 700, color: "#f4f4f5" }}>{first?.displayName || "Member"}</span>
        {first?.isVerified && (
          <span style={{ display: "inline-flex", verticalAlign: "-2px", marginLeft: "3px" }}>
            <TwitterVerifiedBadge size={12.5} />
          </span>
        )}
        {second && remainingCount === 0 && (
          <>
            <span style={{ color: "#a1a1aa" }}> and </span>
            <span style={{ fontWeight: 700, color: "#f4f4f5" }}>{second.displayName}</span>
          </>
        )}
        {second && remainingCount > 0 && (
          <>
            <span style={{ color: "#a1a1aa" }}>, </span>
            <span style={{ fontWeight: 700, color: "#f4f4f5" }}>{second.displayName}</span>
            <span style={{ color: "#a1a1aa" }}> and </span>
            <span style={{ fontWeight: 700, color: "#f4f4f5" }}>
              {remainingCount} {remainingCount === 1 ? "other" : "others"}
            </span>
          </>
        )}
        {!second && totalItems > 1 && (
          <span style={{ color: "#a1a1aa" }}> ({totalItems}×)</span>
        )}{" "}
        <span style={{ color: "#d4d4d8" }}>{actionVerb}</span>{" "}
        <span style={{ color: "#71717a", fontSize: "12px" }}>{surfaceTime}</span>
      </>
    );
  };

  const renderFollowPill = (username, initialFallback = false, isFollower = false) => {
    const clean = String(username || "").replace(/^@/, "").trim();
    const key = clean.toLowerCase();
    if (!clean || (myUsernameLower && key === myUsernameLower)) return null;
    const isFollowing = getFollowState(clean, initialFallback);
    const isBusy = Boolean(followLoadingMap[key]);

    return (
      <button
        type="button"
        disabled={isBusy}
        onClick={(e) => handleFollowToggle(e, clean, initialFallback)}
        className="nhm-tactile"
        style={{
          padding: "7px 14px",
          borderRadius: "999px",
          border: isFollowing ? "1px solid rgba(255, 255, 255, 0.1)" : "1px solid transparent",
          background: isFollowing ? "#18181b" : "#e4e4e7",
          color: isFollowing ? "#d4d4d8" : "#09090b",
          fontSize: "12px",
          fontWeight: 600,
          cursor: isBusy ? "wait" : "pointer",
          whiteSpace: "nowrap",
          flexShrink: 0,
          minWidth: "78px",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "4px",
          transition: "background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease"
        }}
      >
        {isBusy ? (
          <Loader2 size={12} className="spin-animation" />
        ) : isFollowing ? (
          "Following"
        ) : isFollower ? (
          "Follow back"
        ) : (
          "Follow"
        )}
      </button>
    );
  };

  const panelBg = isDesktop ? "#111215" : "#09090b";

  if (!isOpen && !isExiting) return null;

  return createPortal(
    <div
      ref={backdropRef}
      style={{
        position: "fixed",
        inset: 0,
        height: isDesktop ? "100%" : "100dvh",
        zIndex,
        backgroundColor: isDesktop ? "rgba(5, 6, 8, 0.62)" : "transparent",
        backdropFilter: isDesktop ? "blur(8px)" : "none",
        WebkitBackdropFilter: isDesktop ? "blur(8px)" : "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        overscrollBehavior: "contain",
        pointerEvents: isExiting ? "none" : "auto",
        animation: isDesktop
          ? (isExiting
              ? "nhmBackdropOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
              : "nhmBackdropIn 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
          : "none"
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (isDesktop && e.target === e.currentTarget) handleSafeClose();
      }}
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: isDesktop ? "540px" : "100%",
          maxWidth: isDesktop ? "94vw" : "100%",
          height: isDesktop ? "min(780px, 90vh)" : "100%",
          backgroundColor: panelBg,
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
          borderRadius: isDesktop ? "22px" : "0",
          boxShadow: isDesktop ? "0 24px 64px rgba(0, 0, 0, 0.56)" : "-12px 0 32px rgba(0, 0, 0, 0.48)",
          color: "#f4f4f5",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          overscrollBehavior: "contain",
          animation: isExiting
            ? (isDesktop
                ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                : "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
            : (isDesktop
                ? "nhmCardIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
        }}
      >
        {/* Top Bar */}
        <div
          style={{
            width: "100%",
            padding: isDesktop ? "12px 16px" : "calc(8px + env(safe-area-inset-top)) 14px 10px 14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: isDesktop ? "rgba(17, 18, 21, 0.9)" : "rgba(9, 9, 11, 0.9)",
            backdropFilter: "blur(20px)",
            WebkitBackdropFilter: "blur(20px)",
            borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
            boxSizing: "border-box",
            flexShrink: 0,
            gap: "10px"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <button
              type="button"
              onClick={handleSafeClose}
              aria-label="Back"
              className="nhm-tactile notif-icon-btn"
              style={{
                background: "transparent",
                border: "none",
                color: "#f4f4f5",
                width: "48px",
                height: "48px",
                minWidth: "48px",
                minHeight: "48px",
                marginLeft: "-8px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0
              }}
            >
              <ArrowLeft size={22} strokeWidth={1.9} />
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
              <span
                style={{
                  fontFamily: "inherit",
                  fontSize: "19px",
                  fontWeight: "700",
                  letterSpacing: "-0.02em",
                  color: "#f4f4f5"
                }}
              >
                Notifications
              </span>
              {unreadCount > 0 && (
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "#042f2e",
                    background: "#2dd4bf",
                    padding: "2px 7px",
                    borderRadius: "999px",
                    fontVariantNumeric: "tabular-nums"
                  }}
                >
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="nhm-tactile"
                style={{
                  background: "#18181b",
                  color: "#e4e4e7",
                  border: "1px solid rgba(255, 255, 255, 0.07)",
                  borderRadius: "9999px",
                  padding: "7px 12px",
                  fontSize: "12px",
                  fontWeight: "600",
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  cursor: "pointer"
                }}
              >
                <CheckCheck size={14} strokeWidth={1.9} color="#2dd4bf" />
                <span>Mark read</span>
              </button>
            )}
            {isDesktop && (
              <button
                type="button"
                onClick={handleSafeClose}
                className="nhm-tactile notif-icon-btn"
                style={{
                  background: "rgba(255, 255, 255, 0.05)",
                  border: "none",
                  color: "#a1a1aa",
                  width: "38px",
                  height: "38px",
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer"
                }}
                aria-label="Close notifications"
              >
                <X size={18} strokeWidth={1.9} />
              </button>
            )}
          </div>
        </div>

        {/* Filter Pills with live unread counters */}
        <div
          className="no-scrollbar"
          style={{
            width: "100%",
            padding: "10px 14px 8px 14px",
            display: "flex",
            alignItems: "center",
            gap: "7px",
            overflowX: "auto",
            boxSizing: "border-box",
            flexShrink: 0,
            borderBottom: "1px solid rgba(255, 255, 255, 0.04)"
          }}
        >
          {FILTER_TABS.map((item) => {
            const active = filter === item.key;
            const tabUnread = Number(unreadByFilter?.[item.key] || 0);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className="nhm-tactile"
                style={{
                  padding: "7px 13px",
                  borderRadius: "9999px",
                  fontSize: "12.5px",
                  fontWeight: active ? "700" : "500",
                  background: active ? "#e4e4e7" : "#18181b",
                  color: active ? "#09090b" : "#a1a1aa",
                  border: active ? "1px solid transparent" : "1px solid rgba(255, 255, 255, 0.06)",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  transition: "background-color 0.2s cubic-bezier(0.22, 1, 0.36, 1), color 0.2s ease"
                }}
              >
                <span>{item.label}</span>
                {tabUnread > 0 && item.key !== "all" && (
                  <span
                    style={{
                      fontSize: "10.5px",
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: "999px",
                      background: active ? "rgba(9, 9, 11, 0.14)" : "rgba(45, 212, 191, 0.18)",
                      color: active ? "#09090b" : "#2dd4bf",
                      fontVariantNumeric: "tabular-nums"
                    }}
                  >
                    {tabUnread > 99 ? "99+" : tabUnread}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Activity Feed + Suggestions */}
        <div
          ref={listRef}
          className="custom-scrollbar"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            overscrollBehaviorY: "contain",
            width: "100%",
            padding: "6px 10px calc(32px + env(safe-area-inset-bottom)) 10px",
            boxSizing: "border-box"
          }}
        >
          {/* Loading Skeleton */}
          {loading && notifications.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "8px 4px" }}>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={`notif-skel-${i}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    padding: "10px 10px",
                    borderRadius: "16px"
                  }}
                >
                  <div
                    className="notif-skel"
                    style={{
                      width: "44px",
                      height: "44px",
                      borderRadius: "50%",
                      flexShrink: 0,
                      animationDelay: `${i * 75}ms`
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "7px" }}>
                    <div
                      className="notif-skel"
                      style={{ width: `${56 + (i % 3) * 14}%`, height: "13px", borderRadius: "6px", animationDelay: `${i * 75}ms` }}
                    />
                    <div
                      className="notif-skel"
                      style={{ width: `${42 + (i % 2) * 20}%`, height: "11px", borderRadius: "6px", animationDelay: `${i * 75 + 40}ms` }}
                    />
                  </div>
                  <div
                    className="notif-skel"
                    style={{ width: "42px", height: "42px", borderRadius: "10px", flexShrink: 0, animationDelay: `${i * 75 + 60}ms` }}
                  />
                </div>
              ))}
            </div>
          ) : sections.length === 0 ? (
            /* Empty Activity State */
            <div style={{ textAlign: "center", padding: "44px 20px 28px 20px", color: "#a1a1aa" }}>
              <div
                style={{
                  width: "54px",
                  height: "54px",
                  borderRadius: "50%",
                  backgroundColor: "#18181b",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 14px auto"
                }}
              >
                <Bell size={22} strokeWidth={1.7} color="#a1a1aa" />
              </div>
              <div style={{ fontSize: "16px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f4f4f5" }}>
                {filter === "all" ? "All caught up" : `No ${FILTER_TABS.find((t) => t.key === filter)?.label.toLowerCase()} yet`}
              </div>
              <p style={{ margin: "6px auto 0 auto", fontSize: "13px", lineHeight: "1.5", maxWidth: "280px", color: "#71717a" }}>
                When creators drop new videos or fans interact with your posts, everything shows up neatly grouped here.
              </p>
            </div>
          ) : (
            /* Chronological Time Bucket Sections */
            sections.map((section, sectionIdx) => {
              const isOlderBucket = section.key === "older";
              const isSectionVisible = !isOlderBucket || olderExpanded;

              return (
                <div
                  key={section.key}
                  style={{
                    marginTop: sectionIdx === 0 ? "4px" : "14px",
                    paddingTop: sectionIdx === 0 ? "0" : "10px",
                    borderTop: sectionIdx === 0 ? "none" : "1px solid rgba(255, 255, 255, 0.045)"
                  }}
                >
                  {/* Section Bucket Header */}
                  <div
                    onClick={isOlderBucket ? () => setOlderExpanded((v) => !v) : undefined}
                    role={isOlderBucket ? "button" : undefined}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "4px 10px 8px 10px",
                      cursor: isOlderBucket ? "pointer" : "default"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                      <span
                        style={{
                          fontSize: "13.5px",
                          fontWeight: 700,
                          color: "#f4f4f5",
                          letterSpacing: "-0.01em"
                        }}
                      >
                        {section.label}
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#71717a",
                          fontVariantNumeric: "tabular-nums"
                        }}
                      >
                        {section.totalNotifications}
                      </span>
                    </div>

                    {isOlderBucket && (
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "#a1a1aa"
                        }}
                      >
                        <span>{olderExpanded ? "Hide" : "Show"}</span>
                        <ChevronDown
                          size={15}
                          strokeWidth={2}
                          style={{
                            transform: olderExpanded ? "rotate(180deg)" : "rotate(0deg)",
                            transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)"
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Section Items */}
                  {isSectionVisible &&
                    section.entries.map((entry) => {
                      if (!entry.isGroup) {
                        /* ---------- SINGLE NOTIFICATION ROW ---------- */
                        const n = entry.latest;
                        const actor = getActorInfo(n);
                        const isSystemCard = ["kyc_approved", "kyc_rejected", "system_alert", "feedback_update", "star_topup"].includes(n.type);
                        const showFollowBackBtn = n.type === "follow" && Boolean(actor.username);
                        const compactTime = formatCompactTime(n.created_at);

                        return (
                          <div
                            key={n.id}
                            onClick={() => navigateFromNotification(n)}
                            role="button"
                            tabIndex={0}
                            className={`nhm-tactile notif-row${n.is_read ? "" : " notif-row-unread"}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                              padding: "10px 10px",
                              borderRadius: "16px",
                              marginBottom: "2px",
                              cursor: "pointer",
                              position: "relative"
                            }}
                          >
                            {/* Avatar + Type Badge */}
                            <div style={{ position: "relative", flexShrink: 0 }}>
                              {isSystemCard ? (
                                <div
                                  style={{
                                    width: "44px",
                                    height: "44px",
                                    borderRadius: "50%",
                                    backgroundColor:
                                      n.type === "kyc_approved" || n.type === "feedback_update"
                                        ? "rgba(16, 185, 129, 0.14)"
                                        : n.type === "star_topup"
                                          ? "rgba(250, 204, 21, 0.14)"
                                          : n.type === "system_alert"
                                            ? "rgba(251, 191, 36, 0.14)"
                                            : "rgba(244, 63, 94, 0.14)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center"
                                  }}
                                >
                                  {n.type === "kyc_approved" ? (
                                    <ShieldCheck size={20} color="#34d399" />
                                  ) : n.type === "star_topup" ? (
                                    <Star size={19} color="#facc15" fill="#facc15" />
                                  ) : n.type === "feedback_update" ? (
                                    <CheckCheck size={20} color="#34d399" />
                                  ) : (
                                    <AlertCircle size={20} color={n.type === "system_alert" ? "#fbbf24" : "#fb7185"} />
                                  )}
                                </div>
                              ) : actor.username ? (
                                <StoryAvatar
                                  username={actor.username}
                                  avatarUrl={actor.avatarUrl}
                                  displayName={actor.displayName}
                                  size={44}
                                  calmBlend={true}
                                  onClick={() => handleOpenProfile(actor.username)}
                                />
                              ) : (
                                <img
                                  src={resolveAvatar(actor.avatarUrl, actor.displayName, actor.id || actor.displayName)}
                                  onError={(e) => handleAvatarError(e, actor.displayName, actor.id || actor.displayName)}
                                  alt=""
                                  style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#18181b" }}
                                />
                              )}
                              {renderTypeBadge(n.type, panelBg)}
                            </div>

                            {/* Copy */}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: "13.5px", lineHeight: "1.38", color: "#e4e4e7", wordBreak: "break-word" }}>
                                {!isSystemCard && (
                                  <>
                                    <span style={{ fontWeight: 700, color: "#f4f4f5" }}>
                                      {actor.displayName}
                                    </span>
                                    {actor.isVerified && (
                                      <span style={{ display: "inline-flex", verticalAlign: "-2px", marginLeft: "3px" }}>
                                        <TwitterVerifiedBadge size={12.5} />
                                      </span>
                                    )}{" "}
                                  </>
                                )}
                                <span style={{ color: n.is_read ? "#d4d4d8" : "#f4f4f5" }}>
                                  {getActionCopyForSingle(n)}
                                </span>{" "}
                                <span style={{ color: "#71717a", fontSize: "12px" }}>{compactTime}</span>
                              </div>

                              {/* Optional Secondary Context Line */}
                              {n.body && !["comment", "comment_reply", "follow", "gift", "tip"].includes(n.type) && (
                                <div
                                  style={{
                                    fontSize: "12px",
                                    color: "#71717a",
                                    marginTop: "2px",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap"
                                  }}
                                >
                                  {n.body}
                                </div>
                              )}
                            </div>

                            {/* Right Side: Follow Back Pill / Post Thumbnail / Unread Dot + Subtle Dismiss */}
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                              {!n.is_read && !showFollowBackBtn && !n.thumbnail_url && (
                                <div
                                  style={{
                                    width: "7px",
                                    height: "7px",
                                    borderRadius: "50%",
                                    backgroundColor: "#2dd4bf",
                                    flexShrink: 0
                                  }}
                                />
                              )}

                              {showFollowBackBtn ? (
                                renderFollowPill(actor.username, actor.viewerFollows, true)
                              ) : n.thumbnail_url ? (
                                <div style={{ position: "relative" }}>
                                  <img
                                    src={n.thumbnail_url}
                                    alt=""
                                    loading="lazy"
                                    style={{
                                      width: "42px",
                                      height: "52px",
                                      borderRadius: "10px",
                                      objectFit: "cover",
                                      display: "block",
                                      background: "#18181b",
                                      border: "1px solid rgba(255,255,255,0.07)"
                                    }}
                                  />
                                  {!n.is_read && (
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "-2px",
                                        right: "-2px",
                                        width: "8px",
                                        height: "8px",
                                        borderRadius: "50%",
                                        backgroundColor: "#2dd4bf",
                                        border: `1.5px solid ${panelBg}`
                                      }}
                                    />
                                  )}
                                </div>
                              ) : null}

                              <button
                                type="button"
                                aria-label="Remove notification"
                                title="Remove"
                                className="notif-dismiss-btn"
                                onClick={(e) => handleDismissNotifications(e, [n.id])}
                                style={{
                                  width: "26px",
                                  height: "26px",
                                  borderRadius: "50%",
                                  border: "none",
                                  background: "transparent",
                                  color: "#71717a",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  cursor: "pointer",
                                  flexShrink: 0
                                }}
                              >
                                <X size={14} strokeWidth={1.9} />
                              </button>
                            </div>
                          </div>
                        );
                      }

                      /* ---------- GROUPED EXPANDABLE NOTIFICATION BUNDLE ---------- */
                      const isExpanded = Boolean(expandedGroups[entry.groupKey]);
                      const firstActor = entry.uniqueActors[0];
                      const secondActor = entry.uniqueActors[1] || entry.uniqueActors[0];
                      const isSingleCreatorGroup = entry.uniqueActors.length === 1;
                      const isMultiPostGroup = Number(entry.uniqueEntityCount || 0) > 1;
                      const showAllInGroup = Boolean(expandedGroupShowAll[entry.groupKey]);
                      const visibleGroupItems = showAllInGroup ? entry.items : entry.items.slice(0, 10);
                      const isPostGroup = ["like", "repost", "comment"].includes(entry.kind) && Boolean(entry.latest?.entity_id);
                      const isDropGroup = entry.kind === "new_drop";
                      const isSystemGroup = ["system_alert", "star_topup"].includes(entry.kind);

                      return (
                        <div
                          key={entry.groupKey}
                          style={{
                            borderRadius: "16px",
                            marginBottom: "4px",
                            background: isExpanded ? "rgba(255, 255, 255, 0.028)" : "transparent",
                            border: isExpanded ? "1px solid rgba(255, 255, 255, 0.06)" : "1px solid transparent",
                            overflow: "hidden",
                            transition: "background-color 0.2s ease, border-color 0.2s ease"
                          }}
                        >
                          {/* Grouped Summary Row (Tap to Expand) */}
                          <div
                            onClick={() => toggleGroupExpand(entry)}
                            role="button"
                            tabIndex={0}
                            className={`nhm-tactile notif-row${entry.hasUnread && !isExpanded ? " notif-row-unread" : ""}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                              padding: "10px 10px",
                              borderRadius: "16px",
                              cursor: "pointer"
                            }}
                          >
                            {/* Stacked Dual Avatars (or Creator StoryAvatar when single actor, or system badge) */}
                            <div style={{ position: "relative", width: "46px", height: "46px", flexShrink: 0 }}>
                              {isSystemGroup ? (
                                <div
                                  style={{
                                    width: "44px",
                                    height: "44px",
                                    borderRadius: "50%",
                                    backgroundColor: entry.kind === "star_topup" ? "rgba(250, 204, 21, 0.14)" : "rgba(251, 191, 36, 0.14)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center"
                                  }}
                                >
                                  {entry.kind === "star_topup" ? (
                                    <Star size={19} color="#facc15" fill="#facc15" />
                                  ) : (
                                    <AlertCircle size={20} color="#fbbf24" />
                                  )}
                                </div>
                              ) : isSingleCreatorGroup && firstActor?.username ? (
                                <StoryAvatar
                                  username={firstActor.username}
                                  avatarUrl={firstActor.avatarUrl}
                                  displayName={firstActor.displayName}
                                  size={44}
                                  calmBlend={true}
                                  onClick={() => handleOpenProfile(firstActor.username)}
                                />
                              ) : (
                                <>
                                  <img
                                    src={resolveAvatar(secondActor?.avatarUrl, secondActor?.displayName, secondActor?.id || secondActor?.displayName)}
                                    onError={(e) => handleAvatarError(e, secondActor?.displayName, secondActor?.id || secondActor?.displayName)}
                                    alt=""
                                    style={{
                                      position: "absolute",
                                      top: "0",
                                      left: "0",
                                      width: "31px",
                                      height: "31px",
                                      borderRadius: "50%",
                                      objectFit: "cover",
                                      backgroundColor: "#18181b",
                                      border: `1.5px solid ${panelBg}`
                                    }}
                                  />
                                  <img
                                    src={resolveAvatar(firstActor?.avatarUrl, firstActor?.displayName, firstActor?.id || firstActor?.displayName)}
                                    onError={(e) => handleAvatarError(e, firstActor?.displayName, firstActor?.id || firstActor?.displayName)}
                                    alt=""
                                    style={{
                                      position: "absolute",
                                      bottom: "0",
                                      right: "2px",
                                      width: "33px",
                                      height: "33px",
                                      borderRadius: "50%",
                                      objectFit: "cover",
                                      backgroundColor: "#18181b",
                                      border: `2px solid ${panelBg}`,
                                      zIndex: 2
                                    }}
                                  />
                                </>
                              )}
                              {renderTypeBadge(entry.kind, panelBg)}
                            </div>

                            {/* Group Headline + Expand Pill */}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: "13.5px", lineHeight: "1.38", color: "#e4e4e7", wordBreak: "break-word" }}>
                                {renderGroupHeadline(entry)}
                              </div>

                              {/* Preview snippet for comment or system alert bundle */}
                              {entry.kind === "comment" && entry.latest?.body && !isExpanded && (
                                <div
                                  style={{
                                    fontSize: "12px",
                                    color: "#a1a1aa",
                                    marginTop: "2px",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap"
                                  }}
                                >
                                  “{entry.latest.body}”
                                </div>
                              )}

                              <div
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  marginTop: "5px",
                                  padding: "2px 8px 2px 7px",
                                  borderRadius: "999px",
                                  background: isExpanded ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.045)",
                                  border: "1px solid rgba(255,255,255,0.06)",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  color: "#d4d4d8"
                                }}
                              >
                                <span>
                                  {isExpanded
                                    ? "Hide list"
                                    : isDropGroup
                                      ? `View all ${entry.items.length} drops`
                                      : `Tap to view all ${entry.items.length}`}
                                </span>
                                <ChevronDown
                                  size={12}
                                  strokeWidth={2.2}
                                  style={{
                                    transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                                    transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)"
                                  }}
                                />
                              </div>
                            </div>

                            {/* Right Side: Stacked Multi-Thumb (multi-drop or multi-post) OR Single Post Thumb OR Unread Dot */}
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                              {entry.thumbnails.length > 1 ? (
                                <div style={{ position: "relative", width: "48px", height: "52px" }}>
                                  {entry.thumbnails[1] && (
                                    <img
                                      src={entry.thumbnails[1]}
                                      alt=""
                                      loading="lazy"
                                      style={{
                                        position: "absolute",
                                        top: "2px",
                                        right: "0",
                                        width: "36px",
                                        height: "46px",
                                        borderRadius: "9px",
                                        objectFit: "cover",
                                        opacity: 0.62,
                                        transform: "rotate(5deg)",
                                        background: "#18181b",
                                        border: "1px solid rgba(255,255,255,0.08)"
                                      }}
                                    />
                                  )}
                                  <img
                                    src={entry.thumbnails[0]}
                                    alt=""
                                    loading="lazy"
                                    style={{
                                      position: "absolute",
                                      top: "2px",
                                      left: "0",
                                      width: "38px",
                                      height: "48px",
                                      borderRadius: "9px",
                                      objectFit: "cover",
                                      background: "#18181b",
                                      border: `1.5px solid ${panelBg}`,
                                      boxShadow: "0 4px 12px rgba(0,0,0,0.4)"
                                    }}
                                  />
                                  {entry.hasUnread && (
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "-1px",
                                        right: "-1px",
                                        width: "8px",
                                        height: "8px",
                                        borderRadius: "50%",
                                        backgroundColor: "#2dd4bf",
                                        border: `1.5px solid ${panelBg}`
                                      }}
                                    />
                                  )}
                                </div>
                              ) : entry.primaryThumb ? (
                                <button
                                  type="button"
                                  title="Open post"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigateFromNotification(entry.latest);
                                  }}
                                  style={{
                                    position: "relative",
                                    padding: 0,
                                    border: "none",
                                    background: "transparent",
                                    cursor: "pointer"
                                  }}
                                >
                                  <img
                                    src={entry.primaryThumb}
                                    alt=""
                                    loading="lazy"
                                    style={{
                                      width: "42px",
                                      height: "52px",
                                      borderRadius: "10px",
                                      objectFit: "cover",
                                      display: "block",
                                      background: "#18181b",
                                      border: "1px solid rgba(255,255,255,0.08)"
                                    }}
                                  />
                                  {entry.hasUnread && (
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "-2px",
                                        right: "-2px",
                                        width: "8px",
                                        height: "8px",
                                        borderRadius: "50%",
                                        backgroundColor: "#2dd4bf",
                                        border: `1.5px solid ${panelBg}`
                                      }}
                                    />
                                  )}
                                </button>
                              ) : entry.hasUnread ? (
                                <span
                                  style={{
                                    width: "7px",
                                    height: "7px",
                                    borderRadius: "50%",
                                    backgroundColor: "#2dd4bf",
                                    flexShrink: 0
                                  }}
                                />
                              ) : null}
                            </div>
                          </div>

                          {/* EXPANDED GROUP DRAWER */}
                          {isExpanded && (
                            <div
                              style={{
                                borderTop: "1px solid rgba(255, 255, 255, 0.055)",
                                padding: "6px 8px 10px 8px",
                                animation: "nhmNotifExpand 200ms cubic-bezier(0.22, 1, 0.36, 1) both"
                              }}
                            >
                              {/* Contextual Quick Action Strip */}
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  padding: "4px 6px 8px 6px",
                                  gap: "8px"
                                }}
                              >
                                <span style={{ fontSize: "11.5px", fontWeight: 600, color: "#71717a" }}>
                                  {entry.kind === "follow"
                                    ? `${entry.items.length} new followers`
                                    : isDropGroup
                                      ? isSingleCreatorGroup
                                        ? `${entry.items.length} drops from @${firstActor?.username || "creator"}`
                                        : `${entry.items.length} new drops from ${entry.uniqueActors.length} creators`
                                      : entry.kind === "comment"
                                        ? `${entry.items.length} comments`
                                        : entry.kind === "repost"
                                          ? `${entry.items.length} reposts`
                                          : entry.kind === "subscribe"
                                            ? `${entry.items.length} VIP subscriptions`
                                            : entry.kind === "gift"
                                              ? `${entry.items.length} gifts received`
                                              : entry.kind === "system_alert"
                                                ? `${entry.items.length} system alerts`
                                                : entry.kind === "star_topup"
                                                  ? `${entry.items.length} star top-ups`
                                                  : `${entry.items.length} likes`}
                                </span>

                                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                  {isPostGroup && !isMultiPostGroup && (
                                    <button
                                      type="button"
                                      onClick={() => navigateFromNotification(entry.latest)}
                                      style={{
                                        background: "rgba(255,255,255,0.06)",
                                        border: "1px solid rgba(255,255,255,0.08)",
                                        color: "#e4e4e7",
                                        borderRadius: "999px",
                                        padding: "4px 10px",
                                        fontSize: "11.5px",
                                        fontWeight: 600,
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                        cursor: "pointer"
                                      }}
                                    >
                                      <span>Open post</span>
                                      <ExternalLink size={11} />
                                    </button>
                                  )}
                                  {isDropGroup && isSingleCreatorGroup && firstActor?.username && (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenProfile(firstActor.username)}
                                      style={{
                                        background: "rgba(255,255,255,0.06)",
                                        border: "1px solid rgba(255,255,255,0.08)",
                                        color: "#e4e4e7",
                                        borderRadius: "999px",
                                        padding: "4px 10px",
                                        fontSize: "11.5px",
                                        fontWeight: 600,
                                        cursor: "pointer"
                                      }}
                                    >
                                      Profile
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => handleDismissNotifications(e, entry.allIds)}
                                    title="Remove group"
                                    style={{
                                      background: "transparent",
                                      border: "none",
                                      color: "#71717a",
                                      fontSize: "11.5px",
                                      fontWeight: 500,
                                      cursor: "pointer",
                                      padding: "4px 4px"
                                    }}
                                  >
                                    Clear
                                  </button>
                                </div>
                              </div>

                              {/* Individual Nested Rows */}
                              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                                {visibleGroupItems.map((sub) => {
                                  const subActor = getActorInfo(sub);
                                  const subTime = formatCompactTime(sub.created_at);

                                  if (isSystemGroup) {
                                    return (
                                      <div
                                        key={sub.id}
                                        onClick={() => navigateFromNotification(sub)}
                                        role="button"
                                        tabIndex={0}
                                        className="nhm-tactile notif-sub-row"
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: "10px",
                                          padding: "7px 8px",
                                          borderRadius: "12px",
                                          cursor: "pointer"
                                        }}
                                      >
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                          <div style={{ fontSize: "13px", fontWeight: 600, color: "#f4f4f5" }}>
                                            {sub.title} <span style={{ fontSize: "11.5px", color: "#71717a", fontWeight: 500 }}>· {subTime}</span>
                                          </div>
                                          {sub.body && (
                                            <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                              {sub.body}
                                            </div>
                                          )}
                                        </div>
                                        <ChevronRight size={15} color="#71717a" style={{ flexShrink: 0 }} />
                                      </div>
                                    );
                                  }

                                  if (isDropGroup) {
                                    return (
                                      <div
                                        key={sub.id}
                                        onClick={() => navigateFromNotification(sub)}
                                        role="button"
                                        tabIndex={0}
                                        className="nhm-tactile notif-sub-row"
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: "10px",
                                          padding: "7px 8px",
                                          borderRadius: "12px",
                                          cursor: "pointer"
                                        }}
                                      >
                                        {!isSingleCreatorGroup && subActor.username ? (
                                          <StoryAvatar
                                            username={subActor.username}
                                            avatarUrl={subActor.avatarUrl}
                                            displayName={subActor.displayName}
                                            size={34}
                                            calmBlend={true}
                                            onClick={() => handleOpenProfile(subActor.username)}
                                          />
                                        ) : null}
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                          <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: 0 }}>
                                            {!isSingleCreatorGroup && (
                                              <>
                                                <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                  {subActor.displayName}
                                                </span>
                                                {subActor.isVerified && <TwitterVerifiedBadge size={11.5} />}
                                              </>
                                            )}
                                            <span style={{ fontSize: "11.5px", color: "#71717a", flexShrink: 0 }}>
                                              {!isSingleCreatorGroup ? "· " : ""}
                                              {sub.title?.toLowerCase().includes("vip") ? "VIP · " : ""}
                                              {subTime}
                                            </span>
                                          </div>
                                          <div
                                            style={{
                                              fontSize: "12.5px",
                                              fontWeight: isSingleCreatorGroup ? 600 : 400,
                                              color: isSingleCreatorGroup ? "#f4f4f5" : "#d4d4d8",
                                              marginTop: "2px",
                                              overflow: "hidden",
                                              textOverflow: "ellipsis",
                                              whiteSpace: "nowrap"
                                            }}
                                          >
                                            {sub.body && sub.body !== "Tap to watch now" ? sub.body : sub.title}
                                          </div>
                                        </div>
                                        {sub.thumbnail_url ? (
                                          <img
                                            src={sub.thumbnail_url}
                                            alt=""
                                            loading="lazy"
                                            style={{
                                              width: "36px",
                                              height: "46px",
                                              borderRadius: "8px",
                                              objectFit: "cover",
                                              background: "#18181b",
                                              flexShrink: 0,
                                              border: "1px solid rgba(255,255,255,0.07)"
                                            }}
                                          />
                                        ) : (
                                          <ChevronRight size={15} color="#71717a" style={{ flexShrink: 0 }} />
                                        )}
                                      </div>
                                    );
                                  }

                                  return (
                                    <div
                                      key={sub.id}
                                      onClick={() =>
                                        entry.kind === "comment" || isMultiPostGroup
                                          ? navigateFromNotification(sub)
                                          : subActor.username
                                            ? handleOpenProfile(subActor.username)
                                            : navigateFromNotification(sub)
                                      }
                                      role="button"
                                      tabIndex={0}
                                      className="nhm-tactile notif-sub-row"
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: "10px",
                                        padding: "7px 8px",
                                        borderRadius: "12px",
                                        cursor: "pointer"
                                      }}
                                    >
                                      {subActor.username ? (
                                        <StoryAvatar
                                          username={subActor.username}
                                          avatarUrl={subActor.avatarUrl}
                                          displayName={subActor.displayName}
                                          size={36}
                                          calmBlend={true}
                                          onClick={() => handleOpenProfile(subActor.username)}
                                        />
                                      ) : (
                                        <img
                                          src={resolveAvatar(subActor.avatarUrl, subActor.displayName, subActor.id || subActor.displayName)}
                                          onError={(e) => handleAvatarError(e, subActor.displayName, subActor.id || subActor.displayName)}
                                          alt=""
                                          style={{ width: "36px", height: "36px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#18181b", flexShrink: 0 }}
                                        />
                                      )}

                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: 0 }}>
                                          <span
                                            style={{
                                              fontSize: "13px",
                                              fontWeight: 600,
                                              color: "#f4f4f5",
                                              overflow: "hidden",
                                              textOverflow: "ellipsis",
                                              whiteSpace: "nowrap"
                                            }}
                                          >
                                            {subActor.displayName}
                                          </span>
                                          {subActor.isVerified && <TwitterVerifiedBadge size={12} />}
                                          <span style={{ fontSize: "11.5px", color: "#71717a", flexShrink: 0 }}>
                                            · {subTime}
                                          </span>
                                        </div>
                                        {entry.kind === "comment" && sub.body ? (
                                          <div
                                            style={{
                                              fontSize: "12.5px",
                                              color: "#d4d4d8",
                                              marginTop: "2px",
                                              overflow: "hidden",
                                              textOverflow: "ellipsis",
                                              whiteSpace: "nowrap"
                                            }}
                                          >
                                            {sub.body}
                                          </div>
                                        ) : subActor.username ? (
                                          <div style={{ fontSize: "11.5px", color: "#71717a" }}>
                                            @{subActor.username}
                                          </div>
                                        ) : null}
                                      </div>

                                      {isMultiPostGroup && sub.thumbnail_url ? (
                                        <img
                                          src={sub.thumbnail_url}
                                          alt=""
                                          loading="lazy"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            navigateFromNotification(sub);
                                          }}
                                          style={{
                                            width: "34px",
                                            height: "44px",
                                            borderRadius: "8px",
                                            objectFit: "cover",
                                            background: "#18181b",
                                            flexShrink: 0,
                                            border: "1px solid rgba(255,255,255,0.07)"
                                          }}
                                        />
                                      ) : subActor.username ? (
                                        renderFollowPill(
                                          subActor.username,
                                          subActor.viewerFollows,
                                          entry.kind === "follow"
                                        )
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>

                              {entry.items.length > 10 && !showAllInGroup && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedGroupShowAll((prev) => ({ ...prev, [entry.groupKey]: true }))
                                  }
                                  style={{
                                    width: "100%",
                                    marginTop: "6px",
                                    padding: "7px 10px",
                                    borderRadius: "10px",
                                    border: "1px solid rgba(255,255,255,0.06)",
                                    background: "rgba(255,255,255,0.03)",
                                    color: "#d4d4d8",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer"
                                  }}
                                >
                                  Show all {entry.items.length}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })
          )}

          {/* Pagination: Load Older Notifications */}
          {hasMore && !loading && (
            <div style={{ padding: "12px 6px 6px 6px", display: "flex", justifyContent: "center" }}>
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => fetchNotifications(filter, page + 1, true)}
                className="nhm-tactile"
                style={{
                  width: "100%",
                  padding: "10px 16px",
                  borderRadius: "14px",
                  border: "1px solid rgba(255, 255, 255, 0.07)",
                  background: "#18181b",
                  color: "#e4e4e7",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: loadingMore ? "wait" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px"
                }}
              >
                {loadingMore ? (
                  <>
                    <Loader2 size={14} className="spin-animation" />
                    <span>Loading older activity…</span>
                  </>
                ) : (
                  <span>Load older notifications</span>
                )}
              </button>
            </div>
          )}

          {/* ===================================================
              INSTAGRAM-STYLE "SUGGESTED FOR YOU" CREATORS SECTION
          =================================================== */}
          {displayedSuggestions.length > 0 && (
            <div
              style={{
                marginTop: "18px",
                paddingTop: "16px",
                borderTop: "1px solid rgba(255, 255, 255, 0.06)"
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "0 10px 10px 10px"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                  <Users size={15} strokeWidth={1.9} color="#a1a1aa" />
                  <span style={{ fontSize: "14px", fontWeight: 700, color: "#f4f4f5", letterSpacing: "-0.01em" }}>
                    Suggested for you
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleSafeClose();
                    window.dispatchEvent(new CustomEvent("openDiscoverCreators"));
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#a1a1aa",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "2px",
                    padding: "4px 2px"
                  }}
                >
                  <span>See all</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                {displayedSuggestions.map((creator) => {
                  const uname = String(creator.username || "").replace(/^@/, "").trim();
                  const unameLower = uname.toLowerCase();
                  const displayName = creator.display_name || uname;
                  const fans = formatCompactCount(creator.followers_count || creator.fans_count || 0);
                  const subtitle = fans
                    ? `Popular · ${fans} fans`
                    : creator.has_active_story
                      ? "Active 24h story"
                      : "Suggested for you";

                  return (
                    <div
                      key={unameLower}
                      onClick={() => handleOpenProfile(uname)}
                      role="button"
                      tabIndex={0}
                      className="nhm-tactile notif-row"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        padding: "9px 10px",
                        borderRadius: "16px",
                        cursor: "pointer"
                      }}
                    >
                      <StoryAvatar
                        username={uname}
                        avatarUrl={creator.avatar_url}
                        displayName={displayName}
                        size={44}
                        calmBlend={true}
                        onClick={() => handleOpenProfile(uname)}
                      />

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                          <span
                            style={{
                              fontSize: "13.5px",
                              fontWeight: 700,
                              color: "#f4f4f5",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              ...getCreatorDisplayNameStyle(uname)
                            }}
                          >
                            {displayName}
                          </span>
                          {creator.is_verified && <TwitterVerifiedBadge size={13} />}
                        </div>
                        <div
                          style={{
                            fontSize: "12px",
                            color: "#71717a",
                            marginTop: "1px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap"
                          }}
                        >
                          @{uname} · {subtitle}
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
                        {renderFollowPill(uname, Boolean(creator.is_following), false)}
                        <button
                          type="button"
                          aria-label={`Dismiss ${displayName}`}
                          title="Dismiss"
                          className="notif-dismiss-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDismissedSuggestions((prev) => {
                              const next = new Set(prev);
                              next.add(unameLower);
                              return next;
                            });
                          }}
                          style={{
                            width: "28px",
                            height: "28px",
                            borderRadius: "50%",
                            border: "none",
                            background: "transparent",
                            color: "#71717a",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer"
                          }}
                        >
                          <X size={14} strokeWidth={1.9} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", gap: "8px", padding: "10px 8px 0 8px" }}>
                {!showMoreSuggestions && visibleSuggestions.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowMoreSuggestions(true)}
                    className="nhm-tactile"
                    style={{
                      flex: 1,
                      padding: "9px 12px",
                      borderRadius: "12px",
                      border: "1px solid rgba(255, 255, 255, 0.06)",
                      background: "#18181b",
                      color: "#d4d4d8",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      cursor: "pointer"
                    }}
                  >
                    Show more
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    handleSafeClose();
                    window.dispatchEvent(new CustomEvent("openDiscoverCreators"));
                  }}
                  className="nhm-tactile"
                  style={{
                    flex: 1,
                    padding: "9px 12px",
                    borderRadius: "12px",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    background: "rgba(255, 255, 255, 0.03)",
                    color: "#e4e4e7",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px"
                  }}
                >
                  <Compass size={14} strokeWidth={1.9} />
                  <span>Explore creators</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .notif-row {
          background-color: transparent;
          transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .notif-row-unread {
          background-color: rgba(45, 212, 191, 0.045);
        }
        .notif-row:hover {
          background-color: rgba(255, 255, 255, 0.05);
        }
        .notif-sub-row {
          background-color: transparent;
          transition: background-color 0.16s ease;
        }
        .notif-sub-row:hover {
          background-color: rgba(255, 255, 255, 0.055);
        }
        .notif-dismiss-btn {
          opacity: 0.55;
          transition: opacity 0.16s ease, background-color 0.16s ease, color 0.16s ease;
        }
        .notif-row:hover .notif-dismiss-btn,
        .notif-dismiss-btn:hover {
          opacity: 1;
        }
        .notif-dismiss-btn:hover {
          background-color: rgba(255, 255, 255, 0.08) !important;
          color: #e4e4e7 !important;
        }
        .notif-icon-btn {
          transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s ease;
        }
        .notif-icon-btn:hover {
          background-color: rgba(255, 255, 255, 0.08) !important;
          color: #f4f4f5 !important;
        }
        .notif-skel {
          background-color: #18181b;
          animation: notifSkeletonPulse 1.5s ease-in-out infinite;
        }
        @keyframes notifSkeletonPulse {
          0%, 100% { opacity: 0.45; }
          50% { opacity: 0.9; }
        }
        @keyframes nhmNotifExpand {
          from {
            opacity: 0;
            transform: translateY(-6px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>,
    document.body
  );
}
