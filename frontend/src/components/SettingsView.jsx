import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  User,
  Lock,
  Bell,
  LogOut,
  ChevronRight,
  TrendingUp,
  Eye,
  CheckCircle,
  DollarSign,
  ShieldCheck,
  Volume2,
  Trash2,
  HelpCircle,
  ExternalLink,
  Copy,
  Plus,
  CreditCard,
  X,
  Edit3,
  Film,
  Info,
  Smartphone,
  Search,
  Sparkles,
  Clock,
  Star,
  AlertCircle,
  Bot,
  SlidersHorizontal,
  RefreshCw,
  Ban,
  CheckCircle2,
  FileText,
  Camera,
  Activity,
  MessageSquare,
  Users,
  Send,
  Loader2
} from "lucide-react";
import LegalFooter from "./LegalFooter";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { AtelierShareGlyph } from "./AtelierIdentity";
import { showToast, promptEmailVerification, openShareSheet, showConfirm, openFeedbackSheet } from "../utils/toast";
import { trackEvent } from "../utils/behaviorTracker";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import { notifyPlaybackPrefsChanged, getAuthAndViewerHeaders } from "../utils/viewer";
import AccountSecurityModals from "./AccountSecurityModals";
import { formatStars, starsToUsd, openStarStoreModal } from "../utils/stars";

// IMPORT CENTRAL CONFIG
import { APP_CONFIG } from "../config";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";

export default function SettingsView({
  user,
  creatorStats = {},
  onBack,
  onLogout,
  onOpenEditProfile,
  onOpenCreatorStudio,
  onOpenFanView,
  onOpenBecomeCreator,
  onOpenUpload,
  onOpenPostStory = null,
  onShareProfile,
  onUpdateUser,
  onAccountDeleted = null,
  adminManageMode = false,
  targetUserId = null,
  zIndex = null,
  isActive = true,
  isExiting = false
}) {
  const isAdminTargetMode = Boolean(adminManageMode && targetUserId);
  const baseZ = zIndex || 99999;
  const isCanonicalNaijaxxx = String(user?.id || targetUserId) === "458" || String(user?.username || "").toLowerCase() === "naijaxxx";
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showBanSheet, setShowBanSheet] = useState(false);
  const [banReasonInput, setBanReasonInput] = useState("");
  const [adminActionLoading, setAdminActionLoading] = useState("");
  const [activeSubView, setActiveSubView] = useState(null); // 'account' | 'privacy' | 'notifications' | 'media' | 'subscriptions' | 'about' | 'admin_controls' | 'admin_notes' | 'userbot_activity'
  const [subViewDir, setSubViewDir] = useState("initial");
  const prevSubViewRef = useRef(null);
  const [accountModalType, setAccountModalType] = useState(null); // null | 'username' | 'password'
  const handleCloseAccountModal = useModalHistory(
    Boolean(accountModalType && isActive),
    () => setAccountModalType(null),
    isAdminTargetMode ? "adminSettingsAccountEdit" : "settingsAccountEdit"
  );
  const [showSearchModal, setShowSearchModal] = useState(false);
  const searchPresence = useMotionPresence(Boolean(showSearchModal && isActive), MOTION_DURATIONS.pop);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDesktop, setIsDesktop] = useState(window.innerWidth > 1024);

  // Admin controls form state
  const [adminPriceInput, setAdminPriceInput] = useState(String(user?.subscription_price || 0));
  const [adminSourceChannel, setAdminSourceChannel] = useState(user?.source_channel || "");
  const [adminTelegramId, setAdminTelegramId] = useState(user?.telegram_user_id ? String(user.telegram_user_id) : "");

  // Admin CRM notes state
  const [crmNotes, setCrmNotes] = useState([]);
  const [crmNotesLoading, setCrmNotesLoading] = useState(false);
  const [newNoteText, setNewNoteText] = useState("");
  const [newNoteTag, setNewNoteTag] = useState("general");
  const [savingNote, setSavingNote] = useState(false);

  // Admin Userbot activity dossier state
  const [botActivityTab, setBotActivityTab] = useState("videos"); // 'videos' | 'comments' | 'following'
  const [botActivityData, setBotActivityData] = useState({ videos: [], comments: [], following: [] });
  const [botActivityLoading, setBotActivityLoading] = useState(false);

  const searchInputRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    const prev = prevSubViewRef.current;
    if (prev && !activeSubView) {
      setSubViewDir("backward");
    } else if (!prev && activeSubView) {
      setSubViewDir("forward");
    } else if (prev && activeSubView && prev !== activeSubView) {
      setSubViewDir("forward");
    }
    prevSubViewRef.current = activeSubView;
  }, [activeSubView]);

  // Back Button integration for modals & sub-views in Settings
  const handleCloseLogoutConfirm = useModalHistory(
    Boolean(showLogoutConfirm && isActive && !isAdminTargetMode),
    () => setShowLogoutConfirm(false),
    "logoutConfirm"
  );
  const handleCloseBanSheet = useModalHistory(
    Boolean(showBanSheet && isActive && isAdminTargetMode),
    () => setShowBanSheet(false),
    "adminSettingsBanSheet"
  );
  const handleCloseSubView = useModalHistory(
    Boolean(activeSubView && isActive),
    () => setActiveSubView(null),
    isAdminTargetMode ? "adminSettingsSub" : "settingsModal"
  );
  const handleCloseSearchModal = useModalHistory(
    Boolean(showSearchModal && isActive),
    () => {
      setShowSearchModal(false);
      setSearchQuery("");
    },
    isAdminTargetMode ? "adminSettingsSearch" : "settingsSearch"
  );

  useSwipeBack({
    ref: panelRef,
    enabled: !isDesktop && Boolean(isActive) && !isExiting && !showSearchModal && !showLogoutConfirm && !showBanSheet && !accountModalType,
    keepOffscreenOnCommit: !activeSubView,
    onBack: () => {
      if (activeSubView) handleCloseSubView();
      else onBack?.();
    }
  });

  // Preference Toggles (persisted in localStorage)
  const [autoplayVideos, setAutoplayVideos] = useState(
    localStorage.getItem("autoplay_videos") !== "false"
  );
  const [dataSaver, setDataSaver] = useState(
    localStorage.getItem("data_saver") === "true"
  );
  const [muteOnStart, setMuteOnStart] = useState(
    localStorage.getItem("mute_start") !== "false"
  );

  // Privacy Toggles
  const [privateProfile, setPrivateProfile] = useState(
    Boolean(user?.settings?.private_profile)
  );
  const [hideFollowList, setHideFollowList] = useState(
    Boolean(user?.settings?.hide_follow_list)
  );
  const [showLikes, setShowLikes] = useState(user?.settings?.show_likes !== false);
  const [allowTips, setAllowTips] = useState(user?.settings?.allow_tips !== false);

  // Notification Toggles
  const [notifSubs, setNotifSubs] = useState(user?.settings?.notif_subs !== false);
  const [notifLikes, setNotifLikes] = useState(user?.settings?.notif_likes !== false);
  const [notifDrops, setNotifDrops] = useState(user?.settings?.notif_drops !== false);

  // Keep toggles & admin form fields in sync when target user data updates
  useEffect(() => {
    setPrivateProfile(Boolean(user?.settings?.private_profile));
    setHideFollowList(Boolean(user?.settings?.hide_follow_list));
    setShowLikes(user?.settings?.show_likes !== false);
    setAllowTips(user?.settings?.allow_tips !== false);
    setNotifSubs(user?.settings?.notif_subs !== false);
    setNotifLikes(user?.settings?.notif_likes !== false);
    setNotifDrops(user?.settings?.notif_drops !== false);
  }, [user?.id, user?.settings]);

  useEffect(() => {
    setAdminPriceInput(String(user?.subscription_price || 0));
    setAdminSourceChannel(isCanonicalNaijaxxx ? "-1004344719694" : (user?.source_channel || ""));
    setAdminTelegramId(user?.telegram_user_id ? String(user.telegram_user_id) : "");
  }, [user?.id, user?.subscription_price, user?.source_channel, user?.telegram_user_id, isCanonicalNaijaxxx]);

  // Load CRM notes when entering admin_notes subview
  useEffect(() => {
    if (!isAdminTargetMode || activeSubView !== "admin_notes") return;
    let cancelled = false;
    const loadNotes = async () => {
      setCrmNotesLoading(true);
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/${encodeURIComponent(targetUserId)}/notes`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) {
          setCrmNotes(Array.isArray(data.notes) ? data.notes : []);
        }
      } catch {
        if (!cancelled) showToast("Could not load admin notes", "error");
      } finally {
        if (!cancelled) setCrmNotesLoading(false);
      }
    };
    loadNotes();
    return () => { cancelled = true; };
  }, [isAdminTargetMode, activeSubView, targetUserId]);

  // Load Userbot activity dossier when entering userbot_activity subview
  useEffect(() => {
    if (!isAdminTargetMode || activeSubView !== "userbot_activity") return;
    let cancelled = false;
    const loadActivity = async () => {
      setBotActivityLoading(true);
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/userbots/${encodeURIComponent(targetUserId)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) {
          setBotActivityData({
            videos: data.videos || [],
            comments: data.comments || [],
            following: data.following || []
          });
        }
      } catch {
        if (!cancelled) showToast("Could not load userbot activity", "error");
      } finally {
        if (!cancelled) setBotActivityLoading(false);
      }
    };
    loadActivity();
    return () => { cancelled = true; };
  }, [isAdminTargetMode, activeSubView, targetUserId]);

  // Cache storage state
  const [cacheSize, setCacheSize] = useState("18.4 MB");
  const [isClearingCache, setIsClearingCache] = useState(false);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (showSearchModal) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 90);
      return () => clearTimeout(timer);
    }
  }, [showSearchModal]);

  const syncSettingsToBackend = async (newSettings) => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/settings`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...(isAdminTargetMode ? { target_user_id: targetUserId } : {}),
          settings: newSettings
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.settings && onUpdateUser && user) {
          onUpdateUser({ ...user, settings: data.settings });
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.error || "Failed to save setting", "error");
      }
    } catch (err) {
      console.error("Settings sync failed", err);
    }
  };

  // ==================== ADMIN MANAGEMENT ACTIONS ====================
  const handleAdminCreatorPatch = async (patchPayload, successMsg, loadingKey = "patch") => {
    if (!isAdminTargetMode || adminActionLoading) return false;
    setAdminActionLoading(loadingKey);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creator/${encodeURIComponent(targetUserId)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(patchPayload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update account");
      }
      if (data.creator && onUpdateUser) {
        onUpdateUser({ ...(user || {}), ...data.creator });
      }
      showToast(successMsg || "Account updated", "success");
      return true;
    } catch (err) {
      showToast(err.message || "Update failed", "error");
      return false;
    } finally {
      setAdminActionLoading("");
    }
  };

  const handleAdminSyncTelegram = async () => {
    if (!isAdminTargetMode || adminActionLoading) return;
    setAdminActionLoading("sync_tg");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creator/${encodeURIComponent(targetUserId)}/sync-telegram`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          source_channel: isCanonicalNaijaxxx ? "-1004344719694" : (adminSourceChannel.trim() || undefined)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Telegram sync failed");
      }
      if (data.creator && onUpdateUser) {
        onUpdateUser({ ...(user || {}), ...data.creator });
      }
      showToast(data.notice || "Profile synced from Telegram!", "success");
    } catch (err) {
      showToast(err.message || "Telegram sync failed", "error");
    } finally {
      setAdminActionLoading("");
    }
  };

  const handleAdminToggleBan = async (nextBanned) => {
    if (!isAdminTargetMode || adminActionLoading) return;
    setAdminActionLoading("ban");
    try {
      const token = localStorage.getItem("token");
      const reason = nextBanned ? (banReasonInput.trim() || "Suspended by admin") : "";
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/user/${encodeURIComponent(targetUserId)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          is_banned: Boolean(nextBanned),
          ban_reason: reason
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update account status");
      }
      if (onUpdateUser) {
        onUpdateUser({
          ...(user || {}),
          ...(data.user || {}),
          is_banned: Boolean(nextBanned),
          ban_reason: reason
        });
      }
      showToast(
        nextBanned ? `@${user?.username || "account"} suspended` : `@${user?.username || "account"} restored`,
        nextBanned ? "info" : "success"
      );
      handleCloseBanSheet();
    } catch (err) {
      showToast(err.message || "Failed to update account status", "error");
    } finally {
      setAdminActionLoading("");
    }
  };

  const handleAdminDeleteAccount = async () => {
    if (!isAdminTargetMode || adminActionLoading) return;
    const confirmed = await showConfirm({
      title: `Delete @${user?.username || "account"}?`,
      message: "This permanently removes this account and its interactions. Uploaded videos are detached rather than wiped. This action cannot be undone.",
      confirmText: "Delete account",
      cancelText: "Cancel",
      destructive: true
    });
    if (!confirmed) return;

    setAdminActionLoading("delete");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/user/${encodeURIComponent(targetUserId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete account");
      }
      showToast(`Deleted @${user?.username || "account"}`, "success");
      onAccountDeleted?.(targetUserId);
    } catch (err) {
      showToast(err.message || "Failed to delete account", "error");
    } finally {
      setAdminActionLoading("");
    }
  };

  const handleAddCrmNote = async (e) => {
    e?.preventDefault?.();
    const text = newNoteText.trim();
    if (!text || savingNote || !isAdminTargetMode) return;
    setSavingNote(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/${encodeURIComponent(targetUserId)}/notes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ note_text: text, tag: newNoteTag })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to add note");
      }
      if (data.note) {
        setCrmNotes((prev) => [data.note, ...prev]);
      }
      setNewNoteText("");
      showToast("Note added", "success");
    } catch (err) {
      showToast(err.message || "Failed to add note", "error");
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteCrmNote = async (noteId) => {
    if (!noteId || !isAdminTargetMode) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/notes/${encodeURIComponent(noteId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Failed to delete note");
      setCrmNotes((prev) => prev.filter((n) => n.id !== noteId));
      showToast("Note deleted", "info");
    } catch (err) {
      showToast(err.message || "Failed to delete note", "error");
    }
  };

  const handleDeleteBotComment = async (commentId) => {
    if (!commentId || !isAdminTargetMode) return;
    const ok = await showConfirm({
      title: "Delete comment?",
      message: "Remove this userbot comment permanently?",
      confirmText: "Delete",
      destructive: true
    });
    if (!ok) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engagement/comments/${encodeURIComponent(commentId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Failed to delete comment");
      setBotActivityData((prev) => ({
        ...prev,
        comments: (prev.comments || []).filter((c) => c.id !== commentId)
      }));
      showToast("Comment removed", "info");
    } catch (err) {
      showToast(err.message || "Failed to remove comment", "error");
    }
  };

  const toggleAutoplay = () => {
    const next = !autoplayVideos;
    setAutoplayVideos(next);
    localStorage.setItem("autoplay_videos", String(next));
    notifyPlaybackPrefsChanged();
    syncSettingsToBackend({ autoplay_videos: next });
    showToast(next ? "Autoplay enabled" : "Autoplay disabled", "info");
  };

  const toggleDataSaver = () => {
    const next = !dataSaver;
    setDataSaver(next);
    localStorage.setItem("data_saver", String(next));
    notifyPlaybackPrefsChanged();
    syncSettingsToBackend({ data_saver: next });
    showToast(next ? "Data saver enabled" : "Data saver disabled", "info");
  };

  const toggleMuteOnStart = () => {
    const next = !muteOnStart;
    setMuteOnStart(next);
    localStorage.setItem("mute_start", String(next));
    notifyPlaybackPrefsChanged();
    syncSettingsToBackend({ mute_start: next });
    trackEvent("setting_change", { target_type: "setting", target_id: "mute_start", value_num: next ? 1 : 0 });
    showToast(next ? "Videos start muted" : "Videos start unmuted", "info");
  };

  const handleClearWatchHistory = async () => {
    const ok = await showConfirm({
      title: "Clear watch history?",
      message: "Resetting your watch history clears recently watched clips and resume positions.",
      confirmText: "Clear",
      destructive: true
    });
    if (!ok) return;
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/interactions/history`, {
        method: "DELETE",
        headers: getAuthAndViewerHeaders()
      });
      localStorage.removeItem("nhm_resume_positions");
      window.dispatchEvent(new CustomEvent("watchHistoryCleared"));
      showToast("Watch history cleared", "success");
    } catch {
      showToast("Could not clear watch history", "error");
    }
  };

  const togglePrivateProfile = () => {
    const next = !privateProfile;
    setPrivateProfile(next);
    syncSettingsToBackend({ private_profile: next });
    showToast(
      next
        ? "Private account enabled (followers list hidden)"
        : "Public account enabled",
      "info"
    );
  };

  const toggleHideFollowList = () => {
    const next = !hideFollowList;
    setHideFollowList(next);
    syncSettingsToBackend({ hide_follow_list: next });
    showToast(
      next
        ? "Followers & Following lists set to private"
        : "Followers & Following lists visible",
      "info"
    );
  };

  const toggleShowLikes = () => {
    const next = !showLikes;
    setShowLikes(next);
    syncSettingsToBackend({ show_likes: next });
    showToast(
      next ? "Liked videos visible on profile" : "Liked videos hidden",
      "info"
    );
  };

  const toggleAllowTips = () => {
    const next = !allowTips;
    setAllowTips(next);
    syncSettingsToBackend({ allow_tips: next });
    showToast(next ? "Fan tips enabled" : "Fan tips disabled", "info");
  };

  const handleClearCache = () => {
    setIsClearingCache(true);
    setTimeout(() => {
      const freed = cacheSize;
      setCacheSize("0 MB");
      setIsClearingCache(false);
      showToast(`Cache cleared (${freed} freed)`, "success");
    }, 400);
  };

  const handleShareClick = () => {
    if (onShareProfile) {
      onShareProfile();
    } else {
      const cleanHandle = String(user?.username || "").trim().replace(/^@+/, "");
      const shareUrl = cleanHandle ? `${window.location.origin}/@${encodeURIComponent(cleanHandle)}` : window.location.origin;
      openShareSheet({
        url: shareUrl,
        title: `${user?.display_name || user?.username || APP_CONFIG.appNamePrefix} on ${APP_CONFIG.appNamePrefix}`,
        text: `Check out @${user?.username || ""} on ${APP_CONFIG.appNamePrefix}`,
        avatarUrl: user?.avatar_url,
        subtitle: user?.username ? `@${user.username}` : undefined
      });
    }
  };

  const handleCopyText = (text, label) => {
    navigator.clipboard.writeText(text);
    showToast(`${label} copied to clipboard!`, "success");
  };

  const openSubViewFromSearch = (targetView) => {
    handleCloseSearchModal.transition(isAdminTargetMode ? "adminSettingsSub" : "settingsModal");
    setShowSearchModal(false);
    setSearchQuery("");
    setActiveSubView(targetView);
  };

  const runDirectActionFromSearch = (fn, nextHistoryKey = null) => {
    if (nextHistoryKey) {
      handleCloseSearchModal.transition(nextHistoryKey);
      setShowSearchModal(false);
      setSearchQuery("");
      if (fn) fn();
    } else {
      handleCloseSearchModal();
      if (fn) setTimeout(() => fn(), 60);
    }
  };

  const subscriptionsList = user?.subscriptions || [];

  const searchableSettings = useMemo(() => {
    const acctModalKey = isAdminTargetMode ? "adminSettingsAccountEdit" : "settingsAccountEdit";
    if (isAdminTargetMode) {
      const adminItems = [
        {
          id: "admin_controls",
          title: "Account controls & Telegram sync",
          subtitle: "Verified badge, Creator & Managed status, VIP pricing, Telegram sync",
          keywords: "admin controls verified badge creator managed telegram channel sync pricing vip",
          icon: SlidersHorizontal,
          suggested: true,
          action: () => openSubViewFromSearch("admin_controls")
        },
        {
          id: "edit_profile",
          title: "Edit profile",
          subtitle: `Display name, bio, photo, links & cover for @${user?.username || "account"}`,
          keywords: "edit profile avatar photo bio display name username cover links",
          icon: Edit3,
          suggested: true,
          action: () => runDirectActionFromSearch(onOpenEditProfile, "editProfile")
        },
        ...(user?.is_creator || user?.is_managed
          ? [{
              id: "studio",
              title: "Creator Studio",
              subtitle: `Insights, subscribers, gifts, stories & pricing · ${creatorStats?.subscribers || 0} fans`,
              keywords: "creator studio analytics insights earnings price monetization subscription stories highlights",
              icon: TrendingUp,
              suggested: true,
              action: () => runDirectActionFromSearch(onOpenCreatorStudio, "creatorStudio")
            }]
          : []),
        {
          id: "upload",
          title: "Upload video or reel",
          subtitle: `Publish a feed post or reel as @${user?.username || "account"}`,
          keywords: "upload post video reel publish create",
          icon: Plus,
          suggested: true,
          action: () => runDirectActionFromSearch(onOpenUpload, "creatorUpload")
        },
        ...(onOpenPostStory
          ? [{
              id: "post_story",
              title: "Post 24h Story",
              subtitle: `Share a 24h story or highlight as @${user?.username || "account"}`,
              keywords: "post story 24h highlight camera reel",
              icon: Camera,
              suggested: true,
              action: () => runDirectActionFromSearch(onOpenPostStory, "storyComposer")
            }]
          : []),
        {
          id: "account",
          title: "Account details",
          subtitle: "Username, password reset, email, Telegram ID & source channel",
          keywords: "account details username password reset email telegram id source channel",
          icon: User,
          suggested: true,
          action: () => openSubViewFromSearch("account")
        },
        {
          id: "change_username",
          title: "Change username",
          subtitle: `@${user?.username || "account"} · Rename handle and profile URL`,
          keywords: "change username edit rename handle profile url @",
          icon: Edit3,
          suggested: false,
          action: () => runDirectActionFromSearch(() => setAccountModalType("username"), acctModalKey)
        },
        {
          id: "change_password",
          title: "Set or reset password",
          subtitle: "Update account login password directly (Admin)",
          keywords: "change set reset update password security login auth credentials",
          icon: Lock,
          suggested: false,
          action: () => runDirectActionFromSearch(() => setAccountModalType("password"), acctModalKey)
        },
        {
          id: "admin_notes",
          title: "Creator CRM notes",
          subtitle: "Internal admin notes, tags & operational context",
          keywords: "crm notes internal admin tags remarks",
          icon: FileText,
          suggested: false,
          action: () => openSubViewFromSearch("admin_notes")
        },
        ...(user?.is_userbot
          ? [{
              id: "userbot_activity",
              title: "Userbot activity log",
              subtitle: "Inspect recent posts, AI comments & follows",
              keywords: "userbot bot activity posts comments following fleet log",
              icon: Activity,
              suggested: true,
              action: () => openSubViewFromSearch("userbot_activity")
            }]
          : []),
        {
          id: "privacy",
          title: "Account privacy",
          subtitle: `Private profile, follow lists, liked videos & fan tips · ${privateProfile ? "Private" : "Public"}`,
          keywords: "privacy private account public followers following hidden likes tips",
          icon: Lock,
          suggested: false,
          action: () => openSubViewFromSearch("privacy")
        },
        {
          id: "notifications",
          title: "Notifications",
          subtitle: "Subscribers, likes, comments & drops preferences",
          keywords: "notifications alerts bells subscribers tips likes comments drops",
          icon: Bell,
          suggested: false,
          action: () => openSubViewFromSearch("notifications")
        },
        {
          id: "share_profile",
          title: "Share profile",
          subtitle: "Copy or share profile link",
          keywords: "share link copy url profile",
          icon: AtelierShareGlyph,
          suggested: false,
          action: () => runDirectActionFromSearch(handleShareClick)
        },
        {
          id: "suspend_account",
          title: user?.is_banned ? "Restore suspended account" : "Suspend account",
          subtitle: user?.is_banned ? "Unsuspend and restore public visibility" : "Temporarily ban from feeds and interactions",
          keywords: "suspend ban unban restore moderate status",
          icon: Ban,
          danger: !user?.is_banned,
          suggested: false,
          action: () => {
            handleCloseSearchModal.transition("adminSettingsBanSheet");
            setShowSearchModal(false);
            setSearchQuery("");
            setBanReasonInput(user?.ban_reason || "");
            setShowBanSheet(true);
          }
        },
        {
          id: "delete_account",
          title: "Delete account",
          subtitle: `Permanently delete @${user?.username || "account"}`,
          keywords: "delete remove purge account danger",
          icon: Trash2,
          danger: true,
          suggested: false,
          action: () => runDirectActionFromSearch(handleAdminDeleteAccount)
        }
      ];
      return adminItems;
    }

    const items = [
      {
        id: "privacy",
        title: "Account privacy",
        subtitle: `Who can see your content · ${privateProfile ? "Private" : "Public"}`,
        keywords: "privacy private account public followers following hidden likes tips",
        icon: Lock,
        suggested: true,
        action: () => openSubViewFromSearch("privacy")
      },
      {
        id: "account",
        title: "Account details",
        subtitle: "Your account · Username, password, email verification, user ID",
        keywords: "account details username password email verify telegram id security status",
        icon: User,
        suggested: true,
        action: () => openSubViewFromSearch("account")
      },
      {
        id: "change_username",
        title: "Change username",
        subtitle: `@${user?.username || "user"} · Update your unique @handle and profile link`,
        keywords: "change username edit rename handle profile url @",
        icon: Edit3,
        suggested: false,
        action: () => runDirectActionFromSearch(() => setAccountModalType("username"), acctModalKey)
      },
      {
        id: "change_password",
        title: user?.has_password === false ? "Set account password" : "Change password",
        subtitle:
          user?.has_password === false
            ? "Account security · Add an email login password"
            : "Account security · Update your login password",
        keywords: "change set update password security login auth credentials",
        icon: Lock,
        suggested: false,
        action: () => runDirectActionFromSearch(() => setAccountModalType("password"), acctModalKey)
      },
      {
        id: "notifications",
        title: "Notifications",
        subtitle: "How you use the app · Subscribers, likes, creator drops",
        keywords: "notifications alerts bells subscribers tips likes comments releases drops",
        icon: Bell,
        suggested: true,
        action: () => openSubViewFromSearch("notifications")
      },
      {
        id: "media",
        title: "Playback and media",
        subtitle: "Autoplay, mute on start, data saver, cache",
        keywords: "playback media autoplay mute sound volume data saver storage cache clear",
        icon: Smartphone,
        suggested: true,
        action: () => openSubViewFromSearch("media")
      },
      {
        id: "subscriptions",
        title: "VIP passes and payments",
        subtitle: `${subscriptionsList.length} active · Crypto payments (NOWPayments)`,
        keywords: "vip passes subscriptions crypto payment methods usdt ton btc eth nowpayments",
        icon: CreditCard,
        suggested: true,
        action: () => openSubViewFromSearch("subscriptions")
      },
      user?.is_creator
        ? {
            id: "studio",
            title: "Creator Studio",
            subtitle: `Creator tools · ${creatorStats?.subscribers || 0} fans`,
            keywords: "creator studio analytics insights earnings price monetization subscription",
            icon: TrendingUp,
            suggested: true,
            action: () => runDirectActionFromSearch(onOpenCreatorStudio, "creatorStudio")
          }
        : {
            id: "become_creator",
            title: "Creator and monetization",
            subtitle:
              user?.kyc_status === "verified"
                ? "Activate creator account"
                : user?.kyc_status === "pending"
                  ? "Identity KYC under review"
                  : user?.kyc_status === "rejected"
                    ? "KYC update required"
                    : "Verify email & KYC",
            keywords: "upgrade creator monetize kyc verify earn subscriptions",
            icon: ShieldCheck,
            suggested: true,
            action: () => runDirectActionFromSearch(onOpenBecomeCreator, "creatorSetup")
          },
      {
        id: "edit_profile",
        title: "Edit profile",
        subtitle: "Your account · Display name, bio, photo",
        keywords: "edit profile avatar photo bio display name username",
        icon: Edit3,
        suggested: false,
        action: () => runDirectActionFromSearch(onOpenEditProfile, "editProfile")
      },
      {
        id: "upload",
        title: "Upload video or reel",
        subtitle: "Creator tools · Publish a new post or reel",
        keywords: "upload post video reel publish create",
        icon: Plus,
        suggested: false,
        action: () => runDirectActionFromSearch(onOpenUpload, "creatorUpload")
      },
      {
        id: "fan_view",
        title: "View public profile",
        subtitle: "See how visitors see your profile",
        keywords: "view public profile fan view preview",
        icon: Eye,
        suggested: false,
        action: () => runDirectActionFromSearch(onOpenFanView)
      },
      {
        id: "share_profile",
        title: "Share profile",
        subtitle: "Copy or share your profile link",
        keywords: "share link copy url profile",
        icon: AtelierShareGlyph,
        suggested: false,
        action: () => runDirectActionFromSearch(handleShareClick)
      },
      {
        id: "hide_follow",
        title: "Hide followers and following list",
        subtitle: "Account privacy · Keep your follow lists private",
        keywords: "hide followers following list privacy",
        icon: Lock,
        suggested: false,
        action: () => openSubViewFromSearch("privacy")
      },
      {
        id: "liked_videos",
        title: "Show liked videos",
        subtitle: "Account privacy · Control likes tab visibility",
        keywords: "liked videos tab privacy show hide",
        icon: Lock,
        suggested: false,
        action: () => openSubViewFromSearch("privacy")
      },
      {
        id: "allow_tips",
        title: "Allow fan tips",
        subtitle: "Account privacy · Enable tipping button",
        keywords: "tips tipping donations enable disable",
        icon: DollarSign,
        suggested: false,
        action: () => openSubViewFromSearch("privacy")
      },
      {
        id: "interests",
        title: "Feed interests & personalization",
        subtitle: "Choose categories and creators you want more of",
        keywords: "interests personalization for you categories preferences feed algorithm",
        icon: Sparkles,
        suggested: true,
        action: () => runDirectActionFromSearch(() => {
          onBack?.();
          setTimeout(() => window.dispatchEvent(new CustomEvent("openInterestOnboarding")), 80);
        })
      },
      {
        id: "watch_history",
        title: "Clear watch history",
        subtitle: "Playback and media · Reset recently watched clips",
        keywords: "watch history recently watched resume progress clear",
        icon: Clock,
        suggested: false,
        action: () => openSubViewFromSearch("media")
      },
      {
        id: "clear_cache",
        title: "Clear cache",
        subtitle: `Playback and media · ${cacheSize} cached`,
        keywords: "clear cache storage free space mb",
        icon: Trash2,
        suggested: false,
        action: () => openSubViewFromSearch("media")
      },
      {
        id: "report_problem",
        title: "Report a problem",
        subtitle: "More info and support · Tell us what felt broken or slow",
        keywords: "report bug problem help support issue broken feedback error",
        icon: AlertCircle,
        suggested: false,
        action: () => {
          handleCloseSearchModal.transition("supportFeedback");
          setShowSearchModal(false);
          setSearchQuery("");
          openFeedbackSheet({ category: "other" });
        }
      },
      {
        id: "telegram",
        title: "Telegram community",
        subtitle: "More info and support · Open official group",
        keywords: "telegram community group support help channel",
        icon: HelpCircle,
        suggested: false,
        action: () => {
          handleCloseSearchModal();
          window.open("https://t.me/+z-toLOLI2eVjMmYx", "_blank", "noopener,noreferrer");
        }
      },
      {
        id: "about",
        title: "About and community guidelines",
        subtitle: "Rules, legal pages & version 2.4.0",
        keywords: "about guidelines rules legal terms privacy policy version",
        icon: Info,
        suggested: false,
        action: () => openSubViewFromSearch("about")
      },
      {
        id: "logout",
        title: "Log out",
        subtitle: `Sign out of @${user?.username || "your account"}`,
        keywords: "log out sign out exit account",
        icon: LogOut,
        danger: true,
        suggested: false,
        action: () => {
          handleCloseSearchModal.transition("logoutConfirm");
          setShowSearchModal(false);
          setSearchQuery("");
          setShowLogoutConfirm(true);
        }
      }
    ];
    return items;
  }, [
    isAdminTargetMode,
    privateProfile,
    subscriptionsList.length,
    user?.is_creator,
    user?.is_managed,
    user?.is_userbot,
    user?.is_banned,
    user?.ban_reason,
    user?.kyc_status,
    user?.username,
    user?.has_password,
    creatorStats?.subscribers,
    cacheSize,
    onOpenPostStory
  ]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const filteredSearchItems = useMemo(() => {
    if (!trimmedQuery) {
      return searchableSettings.filter((item) => item.suggested);
    }
    return searchableSettings.filter((item) => {
      const hay = `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase();
      return trimmedQuery.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [searchableSettings, trimmedQuery]);

  const subViewTitles = {
    account: "Account details",
    privacy: "Account privacy",
    notifications: "Notifications",
    media: "Playback and media",
    subscriptions: "VIP passes and payments",
    about: "About and guidelines",
    admin_controls: "Account controls & sync",
    admin_notes: "Creator CRM notes",
    userbot_activity: "Userbot activity"
  };

  return createPortal(
    <div
      ref={panelRef}
      style={{
        ...containerStyle,
        zIndex: baseZ,
        pointerEvents: isExiting ? "none" : "auto",
        boxShadow: "-12px 0 32px rgba(0, 0, 0, 0.48)",
        animation: isExiting
          ? "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
    >
      {/* TOP NAVIGATION HEADER */}
      <div style={navBarStyle}>
        <button
          onClick={activeSubView ? handleCloseSubView : onBack}
          style={navBackBtnStyle}
          aria-label="Back"
        >
          <ArrowLeft size={26} strokeWidth={2.5} color="#f4f4f5" />
        </button>
        <h2 style={headerTitleStyle}>
          {activeSubView
            ? subViewTitles[activeSubView]
            : isAdminTargetMode
              ? "Manage account settings"
              : "Settings and activity"}
        </h2>
      </div>

      <div className="custom-scrollbar" style={scrollAreaStyle}>
        <div style={innerWrapperStyle}>
          {!activeSubView ? (
            /* ==================== MAIN INSTAGRAM SETTINGS VIEW ==================== */
            <div
              key="settings-main"
              style={{
                animation: subViewDir === "backward"
                  ? "nhmSubBackwardIn 200ms cubic-bezier(0.22, 1, 0.36, 1)"
                  : "settingsFadeSlideIn 0.18s ease-out"
              }}
            >
              {/* Search Bar Pill */}
              <div style={{ padding: "6px 16px 14px 16px" }}>
                <button
                  type="button"
                  onClick={() => setShowSearchModal(true)}
                  style={searchTriggerPillStyle}
                >
                  <Search size={18} strokeWidth={2.4} color="#a1a1aa" />
                  <span style={{ fontSize: "15px", fontWeight: "500", color: "#a1a1aa" }}>
                    {isAdminTargetMode ? `Search @${user?.username || "account"} settings` : "Search"}
                  </span>
                </button>
              </div>

              {/* Admin Context Banner */}
              {isAdminTargetMode && (
                <div style={{
                  margin: "0 16px 12px 16px",
                  padding: "12px 14px",
                  borderRadius: "18px",
                  backgroundColor: "#14161b",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px"
                }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
                      <ShieldCheck size={15} color="#f3f4f6" />
                      <span style={{ fontSize: "12.5px", fontWeight: "700", color: "#f4f4f5" }}>
                        Admin Profile Control
                      </span>
                      {user?.is_managed && (
                        <span style={{ fontSize: "10.5px", fontWeight: "700", padding: "2px 8px", borderRadius: "9999px", backgroundColor: "#1f2430", color: "#e4e4e7" }}>
                          Managed Creator
                        </span>
                      )}
                      {user?.is_userbot && (
                        <span style={{ fontSize: "10.5px", fontWeight: "700", padding: "2px 8px", borderRadius: "9999px", backgroundColor: "rgba(56, 189, 248, 0.14)", color: "#7dd3fc" }}>
                          Userbot
                        </span>
                      )}
                    </div>
                    <span style={{
                      fontSize: "10.5px",
                      fontWeight: "700",
                      padding: "2px 8px",
                      borderRadius: "9999px",
                      backgroundColor: user?.is_banned ? "rgba(244, 63, 94, 0.16)" : "rgba(16, 185, 129, 0.14)",
                      color: user?.is_banned ? "#fda4af" : "#34d399"
                    }}>
                      {user?.is_banned ? "Suspended" : "Active"}
                    </span>
                  </div>
                  <div style={{ fontSize: "12px", color: "#9ca3af", lineHeight: "1.4" }}>
                    Managing @{user?.username || "account"} (ID #{user?.id || targetUserId}). Changes apply only to this account.
                  </div>
                </div>
              )}

              {/* Section: Account */}
              <div style={sectionHeaderRowStyle}>
                <span style={sectionTitleStyle}>{isAdminTargetMode ? "Account" : "Your account"}</span>
              </div>

              <div
                style={accountCenterCardStyle}
                onClick={() => setActiveSubView("account")}
                role="button"
                tabIndex={0}
              >
                <div style={avatarCircle}>
                  <img
                    src={resolveAvatar(
                      user?.avatar_url,
                      user?.display_name || user?.username,
                      user?.id || user?.username
                    )}
                    alt=""
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    onError={(e) =>
                      handleAvatarError(
                        e,
                        user?.display_name || user?.username,
                        user?.id || user?.username
                      )
                    }
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0, marginLeft: "14px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span
                      style={{
                        fontSize: "16px",
                        fontWeight: "700",
                        color: "#f4f4f5",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis"
                      }}
                    >
                      {user?.display_name || user?.username || "Member"}
                    </span>
                    {(user?.is_creator || user?.is_verified) && (
                      <TwitterVerifiedBadge size={15} style={{ flexShrink: 0 }} />
                    )}
                  </div>
                  <div style={{ fontSize: "13px", color: "#a1a1aa", marginTop: "2px", fontWeight: "500" }}>
                    @{user?.username || "user"} · Username, password & details
                  </div>
                </div>
                <ChevronRight size={21} strokeWidth={2.2} color="#71717a" />
              </div>

              {isAdminTargetMode ? (
                <div style={{ ...settingsRowStyle, cursor: "default" }}>
                  <Star size={23} strokeWidth={1.75} color="#f3f4f6" />
                  <span style={rowLabelStyle}>Stars & Earned Vault</span>
                  <span className="nhm-tabular" style={{ ...rowValueStyle, color: "#e5e7eb", marginRight: 0 }}>
                    {formatStars(user?.earned_stars || user?.stars_balance || 0)} ⭐ ({starsToUsd(user?.earned_stars || user?.stars_balance || 0)})
                  </span>
                </div>
              ) : (
                <SettingsMenuRow
                  icon={Star}
                  iconColor="#f3f4f6"
                  label="Stars Balance"
                  value={`${formatStars(user?.stars_balance || 0)} Stars (${starsToUsd(user?.stars_balance || 0)})`}
                  valueColor="#e5e7eb"
                  onClick={() => openStarStoreModal()}
                />
              )}

              <div style={sectionSpacerStyle} />

              {/* Section: Creator tools and content */}
              <div style={sectionHeaderRowStyle}>
                <span style={sectionTitleStyle}>Creator tools and content</span>
              </div>

              <SettingsMenuRow
                icon={Edit3}
                label="Edit profile"
                onClick={onOpenEditProfile}
              />
              <SettingsMenuRow
                icon={Plus}
                label="Upload video or reel"
                onClick={onOpenUpload}
              />
              {isAdminTargetMode && onOpenPostStory && (
                <SettingsMenuRow
                  icon={Camera}
                  label="Post 24h Story"
                  onClick={onOpenPostStory}
                />
              )}
              {!isAdminTargetMode && (
                <SettingsMenuRow
                  icon={Eye}
                  label="View public profile"
                  onClick={onOpenFanView}
                />
              )}

              {isAdminTargetMode ? (
                (user?.is_creator || user?.is_managed) && (
                  <SettingsMenuRow
                    icon={TrendingUp}
                    label="Creator Studio"
                    value={`${creatorStats?.subscribers || 0} fans · ${
                      Number(user?.subscription_price) > 0
                        ? `${Number(user.subscription_price).toLocaleString()} Stars/mo`
                        : "Free"
                    }`}
                    onClick={onOpenCreatorStudio}
                  />
                )
              ) : user?.is_creator ? (
                <SettingsMenuRow
                  icon={TrendingUp}
                  label="Creator Studio"
                  value={`${creatorStats?.subscribers || 0} fans · ${
                    Number(user?.subscription_price) > 0
                      ? `${Number(user.subscription_price).toLocaleString()} Stars/mo`
                      : "Free"
                  }`}
                  onClick={onOpenCreatorStudio}
                />
              ) : (
                <SettingsMenuRow
                  icon={ShieldCheck}
                  iconColor="#f3f4f6"
                  label="Creator and monetization"
                  value={
                    user?.kyc_status === "verified"
                      ? "Activate"
                      : user?.kyc_status === "pending"
                        ? "Pending"
                        : user?.kyc_status === "rejected"
                          ? "Resubmit"
                          : "Verify"
                  }
                  valueColor={
                    user?.kyc_status === "pending"
                      ? "#f59e0b"
                      : user?.kyc_status === "rejected"
                        ? "#fb7185"
                        : "#d1d5db"
                  }
                  onClick={onOpenBecomeCreator}
                />
              )}

              <SettingsMenuRow
                icon={AtelierShareGlyph}
                label="Share profile"
                onClick={handleShareClick}
              />

              {isAdminTargetMode && (
                <>
                  <div style={sectionSpacerStyle} />

                  {/* Section: Admin management */}
                  <div style={sectionHeaderRowStyle}>
                    <span style={sectionTitleStyle}>Admin management</span>
                  </div>

                  <SettingsMenuRow
                    icon={SlidersHorizontal}
                    label="Account controls & Telegram sync"
                    value={user?.is_verified ? "Verified" : "Unverified"}
                    valueColor={user?.is_verified ? "#34d399" : "#9ca3af"}
                    onClick={() => setActiveSubView("admin_controls")}
                  />

                  <SettingsMenuRow
                    icon={FileText}
                    label="Creator CRM notes"
                    value={crmNotes.length > 0 ? `${crmNotes.length} notes` : "Manage"}
                    onClick={() => setActiveSubView("admin_notes")}
                  />

                  {user?.is_userbot && (
                    <SettingsMenuRow
                      icon={Bot}
                      label="Userbot activity log"
                      value="Posts & comments"
                      onClick={() => setActiveSubView("userbot_activity")}
                    />
                  )}
                </>
              )}

              <div style={sectionSpacerStyle} />

              {/* Section: App & Notifications */}
              <div style={sectionHeaderRowStyle}>
                <span style={sectionTitleStyle}>{isAdminTargetMode ? "Account preferences" : "How you use the app"}</span>
              </div>

              <SettingsMenuRow
                icon={Bell}
                label="Notifications"
                onClick={() => setActiveSubView("notifications")}
              />

              {!isAdminTargetMode && (
                <>
                  <SettingsMenuRow
                    icon={Sparkles}
                    label="Feed interests & personalization"
                    value={
                      Array.isArray(user?.settings?.preferred_categories) && user.settings.preferred_categories.length > 0
                        ? `${user.settings.preferred_categories.length} topics`
                        : "Customize"
                    }
                    onClick={() => {
                      onBack?.();
                      setTimeout(() => window.dispatchEvent(new CustomEvent("openInterestOnboarding")), 80);
                    }}
                  />
                  <SettingsMenuRow
                    icon={Smartphone}
                    label="Playback and media"
                    value={dataSaver ? "Data saver" : autoplayVideos ? "Autoplay on" : "Paused"}
                    onClick={() => setActiveSubView("media")}
                  />
                  <SettingsMenuRow
                    icon={CreditCard}
                    label="VIP passes and payments"
                    value={
                      subscriptionsList.length > 0
                        ? `${subscriptionsList.length} active`
                        : "None"
                    }
                    onClick={() => setActiveSubView("subscriptions")}
                  />
                </>
              )}

              <div style={sectionSpacerStyle} />

              {/* Section: Who can see content */}
              <div style={sectionHeaderRowStyle}>
                <span style={sectionTitleStyle}>{isAdminTargetMode ? "Visibility & tips" : "Who can see your content"}</span>
              </div>

              <SettingsMenuRow
                icon={Lock}
                label="Account privacy"
                value={privateProfile ? "Private" : "Public"}
                onClick={() => setActiveSubView("privacy")}
              />

              {!isAdminTargetMode ? (
                <>
                  <div style={sectionSpacerStyle} />

                  {/* Section: More info and support */}
                  <div style={sectionHeaderRowStyle}>
                    <span style={sectionTitleStyle}>More info and support</span>
                  </div>

                  <SettingsMenuRow
                    icon={AlertCircle}
                    label="Report a problem"
                    value="Send feedback"
                    onClick={() => openFeedbackSheet({ category: "other" })}
                  />

                  <a
                    href="https://t.me/+z-toLOLI2eVjMmYx"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ ...settingsRowStyle, textDecoration: "none" }}
                  >
                    <HelpCircle size={22} strokeWidth={2.25} color="#f4f4f5" />
                    <span style={rowLabelStyle}>Telegram community</span>
                    <ExternalLink size={17} strokeWidth={2.2} color="#71717a" />
                  </a>

                  <SettingsMenuRow
                    icon={Info}
                    label="About and guidelines"
                    value="v2.4.0"
                    onClick={() => setActiveSubView("about")}
                  />

                  <div style={sectionSpacerStyle} />

                  {/* Section: Login */}
                  <div style={sectionHeaderRowStyle}>
                    <span style={sectionTitleStyle}>Login</span>
                  </div>

                  <div
                    style={settingsRowStyle}
                    onClick={() => setShowLogoutConfirm(true)}
                    role="button"
                    tabIndex={0}
                  >
                    <LogOut size={22} strokeWidth={2.25} color="#f43f5e" />
                    <span style={{ ...rowLabelStyle, color: "#f43f5e", fontWeight: "700" }}>
                      Log out @{user?.username || "account"}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div style={sectionSpacerStyle} />

                  {/* Section: Moderation & Danger Zone */}
                  <div style={sectionHeaderRowStyle}>
                    <span style={sectionTitleStyle}>Moderation</span>
                  </div>

                  <div
                    style={settingsRowStyle}
                    onClick={() => {
                      setBanReasonInput(user?.ban_reason || "");
                      setShowBanSheet(true);
                    }}
                    role="button"
                    tabIndex={0}
                  >
                    {user?.is_banned ? (
                      <CheckCircle2 size={22} strokeWidth={2.1} color="#34d399" />
                    ) : (
                      <Ban size={22} strokeWidth={2.1} color="#fbbf24" />
                    )}
                    <span style={{ ...rowLabelStyle, color: user?.is_banned ? "#34d399" : "#fbbf24", fontWeight: "600" }}>
                      {user?.is_banned ? `Restore @${user?.username || "account"}` : `Suspend @${user?.username || "account"}`}
                    </span>
                    <ChevronRight size={20} strokeWidth={1.75} color="var(--atelier-muted, #8a877f)" />
                  </div>

                  <div
                    style={settingsRowStyle}
                    onClick={handleAdminDeleteAccount}
                    role="button"
                    tabIndex={0}
                  >
                    <Trash2 size={22} strokeWidth={2.1} color="#f43f5e" />
                    <span style={{ ...rowLabelStyle, color: "#f43f5e", fontWeight: "700" }}>
                      {adminActionLoading === "delete" ? "Deleting account..." : `Delete @${user?.username || "account"}`}
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* ==================== INSTAGRAM PUSH SUB-VIEWS ==================== */
            <div
              key={`sub-${activeSubView}`}
              style={{
                padding: "8px 0 36px 0",
                animation: "nhmSubForwardIn 200ms cubic-bezier(0.22, 1, 0.36, 1)"
              }}
            >
              {activeSubView === "account" && (
                <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                  <DetailRow
                    label="Username"
                    value={`@${user?.username || "user"}`}
                    rightIcon={
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => handleCopyText(user?.username || "", "Username")}
                          style={{ background: "none", border: "none", cursor: "pointer", padding: "6px" }}
                          title="Copy username"
                        >
                          <Copy size={16} strokeWidth={2.2} color="#a1a1aa" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountModalType("username")}
                          style={accountInlineActionBtnStyle}
                        >
                          Change
                        </button>
                      </div>
                    }
                  />
                  <DetailRow
                    label="Password"
                    value={user?.has_password === false ? "Not set (Google Sign-In)" : "••••••••"}
                    rightIcon={
                      <button
                        type="button"
                        onClick={() => setAccountModalType("password")}
                        style={accountInlineActionBtnStyle}
                      >
                        {user?.has_password === false ? "Set password" : "Change"}
                      </button>
                    }
                  />
                  <DetailRow
                    label="Display Name"
                    value={user?.display_name || user?.username || "Member"}
                  />
                  <div style={detailCardStyle}>
                    <div style={{ flex: 1, minWidth: 0, marginRight: "8px" }}>
                      <div style={{ fontSize: "11.5px", color: "#a1a1aa", fontWeight: "600" }}>
                        Email Address
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          marginTop: "4px",
                          flexWrap: "wrap"
                        }}
                      >
                        <span
                          style={{
                            fontSize: "14.5px",
                            fontWeight: "600",
                            color: "#f4f4f5",
                            overflow: "hidden",
                            textOverflow: "ellipsis"
                          }}
                        >
                          {user?.email && !user.email.endsWith("@internal.naijahomemade.com")
                            ? user.email
                            : "No email linked"}
                        </span>
                        {user?.email_verified ? (
                          <span
                            style={{
                              fontSize: "11px",
                              color: "#10b981",
                              background: "rgba(16, 185, 129, 0.14)",
                              padding: "2px 8px",
                              borderRadius: "6px",
                              fontWeight: "700"
                            }}
                          >
                            Verified
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: "11px",
                              color: "#e5e7eb",
                              background: "#1b1e26",
                              border: "none",
                              padding: "3px 9px",
                              borderRadius: "9999px",
                              fontWeight: "600"
                            }}
                          >
                            Unverified
                          </span>
                        )}
                      </div>
                    </div>
                    {!user?.email_verified && !isAdminTargetMode ? (
                      <button
                        type="button"
                        onClick={() => {
                          promptEmailVerification({
                            reason: "account",
                            email: user?.email
                          });
                        }}
                        style={{
                          background: "#f3f4f6",
                          border: "none",
                          color: "#0a0b0d",
                          fontSize: "12.5px",
                          fontWeight: "700",
                          padding: "8px 16px",
                          borderRadius: "9999px",
                          cursor: "pointer",
                          whiteSpace: "nowrap"
                        }}
                      >
                        Verify Now
                      </button>
                    ) : (
                      user?.email && (
                        <button
                          onClick={() => handleCopyText(user.email, "Email")}
                          style={{ background: "none", border: "none", cursor: "pointer", padding: "6px" }}
                          title="Copy"
                        >
                          <Copy size={16} strokeWidth={2.2} color="#a1a1aa" />
                        </button>
                      )
                    )}
                  </div>
                  <DetailRow
                    label="Account Type"
                    value={
                      user?.is_userbot && user?.is_managed
                        ? "Managed Creator & Userbot"
                        : user?.is_userbot
                          ? "Autonomous Userbot"
                          : user?.is_managed
                            ? "Managed Creator"
                            : user?.is_creator
                              ? "Creator"
                              : user?.is_premium
                                ? "VIP Passholder"
                                : "Member"
                    }
                  />
                  <DetailRow
                    label="User ID"
                    value={String(user?.id || user?.telegram_user_id || "N/A")}
                    onCopy={() =>
                      handleCopyText(String(user?.id || user?.telegram_user_id || ""), "User ID")
                    }
                  />
                  {isAdminTargetMode && user?.telegram_user_id && (
                    <DetailRow
                      label="Telegram User ID"
                      value={String(user.telegram_user_id)}
                      onCopy={() => handleCopyText(String(user.telegram_user_id), "Telegram ID")}
                    />
                  )}
                  {isAdminTargetMode && user?.source_channel && (
                    <DetailRow
                      label="Telegram Source Channel"
                      value={String(user.source_channel)}
                      onCopy={() => handleCopyText(String(user.source_channel), "Source channel")}
                    />
                  )}
                  <DetailRow
                    label="Authentication"
                    value={isAdminTargetMode ? "Managed / Automated Account" : "Telegram & Email OAuth"}
                    rightIcon={<CheckCircle size={17} strokeWidth={1.75} color="#d1d5db" />}
                  />
                </div>
              )}

              {activeSubView === "privacy" && (
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <SubToggleRow
                    icon={Lock}
                    title="Private account"
                    subtitle="Hide followers, following lists and saved clips from visitors"
                    active={privateProfile}
                    onClick={togglePrivateProfile}
                  />
                  <SubToggleRow
                    icon={User}
                    title="Hide followers and following"
                    subtitle="Only you can view your follower and following lists"
                    active={hideFollowList || privateProfile}
                    onClick={toggleHideFollowList}
                  />
                  <SubToggleRow
                    icon={Eye}
                    title="Show liked videos"
                    subtitle="Allow visitors to view your liked videos tab"
                    active={showLikes}
                    onClick={toggleShowLikes}
                  />
                  <SubToggleRow
                    icon={DollarSign}
                    title="Allow fan tips"
                    subtitle="Show tipping option on your creator profile"
                    active={allowTips}
                    onClick={toggleAllowTips}
                  />
                </div>
              )}

              {activeSubView === "notifications" && (
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <SubToggleRow
                    icon={Bell}
                    title="Subscribers and tips"
                    subtitle="Alerts when fans subscribe or send a tip"
                    active={notifSubs}
                    onClick={() => {
                      const n = !notifSubs;
                      setNotifSubs(n);
                      syncSettingsToBackend({ notif_subs: n });
                    }}
                  />
                  <SubToggleRow
                    icon={Bell}
                    title="Likes and comments"
                    subtitle="Alerts on post reactions and comment replies"
                    active={notifLikes}
                    onClick={() => {
                      const n = !notifLikes;
                      setNotifLikes(n);
                      syncSettingsToBackend({ notif_likes: n });
                    }}
                  />
                  <SubToggleRow
                    icon={Film}
                    title="Creator releases"
                    subtitle="Updates when creators you follow post new drops"
                    active={notifDrops}
                    onClick={() => {
                      const n = !notifDrops;
                      setNotifDrops(n);
                      syncSettingsToBackend({ notif_drops: n });
                    }}
                  />
                </div>
              )}

              {activeSubView === "media" && (
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <SubToggleRow
                    icon={Smartphone}
                    title="Autoplay videos"
                    subtitle="Automatically play reels and feed previews"
                    active={autoplayVideos}
                    onClick={toggleAutoplay}
                  />
                  <SubToggleRow
                    icon={Volume2}
                    title="Mute videos on start"
                    subtitle="Start feed playback muted until tapped"
                    active={muteOnStart}
                    onClick={toggleMuteOnStart}
                  />
                  <SubToggleRow
                    icon={ShieldCheck}
                    title="Data saver"
                    subtitle="Reduce cellular data usage during browsing"
                    active={dataSaver}
                    onClick={toggleDataSaver}
                  />
                  <div style={sectionSpacerStyle} />
                  <SettingsMenuRow
                    icon={Clock}
                    label="Clear watch history"
                    onClick={handleClearWatchHistory}
                  />
                  <SettingsMenuRow
                    icon={Trash2}
                    label="Clear app cache"
                    value={isClearingCache ? "Clearing..." : cacheSize}
                    onClick={handleClearCache}
                  />
                </div>
              )}

              {activeSubView === "subscriptions" && (
                <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: "14px" }}>
                  <div style={detailCardStyle}>
                    <div style={{ width: "100%" }}>
                      <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5" }}>
                        Crypto Payments (NOWPayments)
                      </div>
                      <p style={{ margin: "6px 0 10px 0", fontSize: "13px", color: "#a1a1aa", lineHeight: "1.45" }}>
                        VIP passes and creator tips settle automatically on-chain for instant unlock.
                      </p>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        {["USDT", "TON", "BTC", "ETH", "LTC"].map((c) => (
                          <span key={c} style={cryptoChip}>
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div style={{ fontSize: "13px", fontWeight: "700", color: "#a1a1aa", marginTop: "4px" }}>
                    Active VIP Passes ({subscriptionsList.length})
                  </div>

                  {subscriptionsList.length === 0 ? (
                    <div style={{
                      textAlign: "center",
                      padding: "32px 16px",
                      color: "#9ca3af",
                      backgroundColor: "#111215",
                      border: "none",
                      borderRadius: "20px"
                    }}>
                      <div style={{
                        fontFamily: "inherit",
                        fontSize: "18px",
                        fontWeight: "700",
                        letterSpacing: "-0.02em",
                        color: "#f4f4f5"
                      }}>
                        No active subscriptions
                      </div>
                      <p style={{ fontSize: "13px", marginTop: "6px", marginBottom: 0 }}>
                        Subscribe to a creator to unlock their VIP exclusive drops and DMs.
                      </p>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      {subscriptionsList.map((sub, idx) => (
                        <div key={idx} style={subItemCard}>
                          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                            <div
                              style={{
                                width: "40px",
                                height: "40px",
                                borderRadius: "50%",
                                overflow: "hidden",
                                backgroundColor: "#27272a",
                                flexShrink: 0
                              }}
                            >
                              <img
                                src={`/avatar.jpg?user_id=${sub.creator_id}`}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                                onError={(e) =>
                                  handleAvatarError(
                                    e,
                                    sub.creator_display_name || sub.creator_username,
                                    sub.creator_id
                                  )
                                }
                              />
                            </div>
                            <div>
                              <div style={{ fontSize: "14.5px", fontWeight: "700", color: "#f4f4f5" }}>
                                {sub.creator_display_name || sub.creator_username || "Creator"}
                              </div>
                              <div style={{ fontSize: "12.5px", color: "#a1a1aa" }}>
                                @{sub.creator_username || "creator"}
                              </div>
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              handleCloseSubView();
                              onBack();
                              window.dispatchEvent(
                                new CustomEvent("openCreatorProfile", {
                                  detail: { username: sub.creator_username }
                                })
                              );
                            }}
                            style={viewChannelBtn}
                          >
                            View
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeSubView === "about" && (
                <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: "14px" }}>
                  <div style={detailCardStyle}>
                    <div style={{ fontSize: "13.5px", color: "#d4d4d8", lineHeight: "1.6" }}>
                      <div style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", marginBottom: "8px" }}>
                        Community Guidelines
                      </div>
                      <p style={{ margin: "0 0 8px 0" }}>
                        <strong>1. Age:</strong> All participants must be 18 years or older.
                      </p>
                      <p style={{ margin: "0 0 8px 0" }}>
                        <strong>2. Consent:</strong> All published media must be non-infringing and consensual.
                      </p>
                      <p style={{ margin: 0, color: "#a1a1aa" }}>
                        Violations result in account suspension and revocation of creator access.
                      </p>
                    </div>
                  </div>
                  <DetailRow label="App Version" value="2.4.0" />
                  <LegalFooter />
                </div>
              )}

              {activeSubView === "admin_controls" && isAdminTargetMode && (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <SubToggleRow
                    icon={ShieldCheck}
                    title="Verified badge"
                    subtitle="Show verified checkmark and mark KYC verified"
                    active={Boolean(user?.is_verified)}
                    onClick={() =>
                      handleAdminCreatorPatch(
                        { is_verified: !user?.is_verified },
                        !user?.is_verified ? "Verified badge granted" : "Verified badge removed",
                        "verified"
                      )
                    }
                  />
                  <SubToggleRow
                    icon={TrendingUp}
                    title="Creator account"
                    subtitle="Enable creator tabs, monetization, and VIP archive"
                    active={Boolean(user?.is_creator)}
                    onClick={() =>
                      handleAdminCreatorPatch(
                        { is_creator: !user?.is_creator },
                        !user?.is_creator ? "Creator mode enabled" : "Creator mode disabled",
                        "creator"
                      )
                    }
                  />
                  <SubToggleRow
                    icon={Sparkles}
                    title="Managed creator flag"
                    subtitle="Route >90s clips to VIP and enable automated managed pipelines"
                    active={Boolean(user?.is_managed)}
                    onClick={async () => {
                      const nextManaged = !user?.is_managed;
                      if (!nextManaged && !user?.is_userbot) {
                        const ok = await showConfirm({
                          title: "Disable Managed Creator flag?",
                          message: "Turning off Managed Creator on a non-userbot account removes it from managed pipelines and profile Settings access.",
                          confirmText: "Disable",
                          destructive: true
                        });
                        if (!ok) return;
                      }
                      await handleAdminCreatorPatch(
                        { is_managed: nextManaged },
                        nextManaged ? "Managed creator flag enabled" : "Managed creator flag disabled",
                        "managed"
                      );
                    }}
                  />

                  {/* Monthly VIP Pricing Card */}
                  <div style={{ padding: "0 16px" }}>
                    <div style={{ ...detailCardStyle, flexDirection: "column", alignItems: "stretch", gap: "12px" }}>
                      <div>
                        <div style={{ fontSize: "14.5px", fontWeight: "700", color: "#f4f4f5" }}>
                          Monthly VIP Subscription Rate
                        </div>
                        <div style={{ fontSize: "12.5px", color: "#9ca3af", marginTop: "2px" }}>
                          Set 0 for Free, or 500–10,000 Stars/month (100 Stars = $1).
                        </div>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        {[0, 1000, 1500, 2000, 3000, 5000].map((preset) => {
                          const selected = Number(adminPriceInput) === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setAdminPriceInput(String(preset))}
                              style={{
                                padding: "6px 12px",
                                borderRadius: "9999px",
                                border: "none",
                                backgroundColor: selected ? "#f3f4f6" : "#1b1e26",
                                color: selected ? "#0a0b0d" : "#e4e4e7",
                                fontSize: "12px",
                                fontWeight: "700",
                                cursor: "pointer"
                              }}
                            >
                              {preset === 0 ? "Free" : `${preset.toLocaleString()} ⭐`}
                            </button>
                          );
                        })}
                      </div>
                      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          step={100}
                          value={adminPriceInput}
                          onChange={(e) => setAdminPriceInput(e.target.value)}
                          placeholder="0 or 500-10000"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: "42px",
                            borderRadius: "12px",
                            border: "none",
                            backgroundColor: "#16181e",
                            color: "#f4f4f5",
                            padding: "0 14px",
                            fontSize: "14px",
                            fontWeight: "600",
                            outline: "none"
                          }}
                        />
                        <button
                          type="button"
                          disabled={adminActionLoading === "price"}
                          onClick={() =>
                            handleAdminCreatorPatch(
                              { subscription_price: Number(adminPriceInput) || 0 },
                              "VIP subscription rate updated",
                              "price"
                            )
                          }
                          style={{
                            height: "42px",
                            padding: "0 18px",
                            borderRadius: "9999px",
                            border: "none",
                            backgroundColor: "#f3f4f6",
                            color: "#0a0b0d",
                            fontSize: "13px",
                            fontWeight: "700",
                            cursor: "pointer",
                            opacity: adminActionLoading === "price" ? 0.6 : 1
                          }}
                        >
                          {adminActionLoading === "price" ? "Saving..." : "Save"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Telegram Source & Sync Card */}
                  <div style={{ padding: "0 16px" }}>
                    <div style={{ ...detailCardStyle, flexDirection: "column", alignItems: "stretch", gap: "12px" }}>
                      <div>
                        <div style={{ fontSize: "14.5px", fontWeight: "700", color: "#f4f4f5" }}>
                          Telegram Source & Sync
                        </div>
                        <div style={{ fontSize: "12.5px", color: "#9ca3af", marginTop: "2px" }}>
                          Link a Telegram channel or ID and refresh avatar & bio on demand.
                        </div>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <label style={{ fontSize: "11px", fontWeight: "600", color: "#8e929c", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                          Source channel {isCanonicalNaijaxxx ? "(Canonical locked)" : ""}
                        </label>
                        <input
                          type="text"
                          value={adminSourceChannel}
                          disabled={isCanonicalNaijaxxx}
                          onChange={(e) => setAdminSourceChannel(e.target.value)}
                          placeholder="@channel_handle or -100xxxxxxxxxx"
                          style={{
                            height: "42px",
                            borderRadius: "12px",
                            border: "none",
                            backgroundColor: "#16181e",
                            color: isCanonicalNaijaxxx ? "#71717a" : "#f4f4f5",
                            padding: "0 14px",
                            fontSize: "14px",
                            outline: "none"
                          }}
                        />

                        <label style={{ fontSize: "11px", fontWeight: "600", color: "#8e929c", textTransform: "uppercase", letterSpacing: "0.06em", marginTop: "4px" }}>
                          Telegram user ID
                        </label>
                        <input
                          type="text"
                          value={adminTelegramId}
                          onChange={(e) => setAdminTelegramId(e.target.value.replace(/[^0-9-]/g, ""))}
                          placeholder="Numeric Telegram ID (optional)"
                          style={{
                            height: "42px",
                            borderRadius: "12px",
                            border: "none",
                            backgroundColor: "#16181e",
                            color: "#f4f4f5",
                            padding: "0 14px",
                            fontSize: "14px",
                            outline: "none"
                          }}
                        />
                      </div>

                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={Boolean(adminActionLoading)}
                          onClick={() =>
                            handleAdminCreatorPatch(
                              {
                                source_channel: isCanonicalNaijaxxx ? "-1004344719694" : (adminSourceChannel.trim() || null),
                                telegram_user_id: adminTelegramId.trim() ? Number(adminTelegramId.trim()) : null
                              },
                              "Telegram configuration saved",
                              "tg_save"
                            )
                          }
                          style={{
                            flex: 1,
                            minWidth: "130px",
                            height: "42px",
                            borderRadius: "9999px",
                            border: "none",
                            backgroundColor: "#1b1e26",
                            color: "#f4f4f5",
                            fontSize: "13px",
                            fontWeight: "600",
                            cursor: "pointer"
                          }}
                        >
                          {adminActionLoading === "tg_save" ? "Saving..." : "Save Telegram ID"}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(adminActionLoading)}
                          onClick={handleAdminSyncTelegram}
                          style={{
                            flex: 1.2,
                            minWidth: "150px",
                            height: "42px",
                            borderRadius: "9999px",
                            border: "none",
                            backgroundColor: "#f3f4f6",
                            color: "#0a0b0d",
                            fontSize: "13px",
                            fontWeight: "700",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "6px"
                          }}
                        >
                          <RefreshCw size={14} className={adminActionLoading === "sync_tg" ? "animate-spin" : ""} />
                          <span>{adminActionLoading === "sync_tg" ? "Syncing..." : "Sync from Telegram"}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeSubView === "admin_notes" && isAdminTargetMode && (
                <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: "14px" }}>
                  <form
                    onSubmit={handleAddCrmNote}
                    style={{ ...detailCardStyle, flexDirection: "column", alignItems: "stretch", gap: "10px" }}
                  >
                    <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5" }}>
                      Add internal note for @{user?.username}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {["general", "vip", "outreach", "payout", "warning"].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setNewNoteTag(t)}
                          style={{
                            padding: "5px 11px",
                            borderRadius: "9999px",
                            border: "none",
                            backgroundColor: newNoteTag === t ? "#f3f4f6" : "#1b1e26",
                            color: newNoteTag === t ? "#0a0b0d" : "#a1a1aa",
                            fontSize: "11.5px",
                            fontWeight: "700",
                            textTransform: "uppercase",
                            cursor: "pointer"
                          }}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={newNoteText}
                      onChange={(e) => setNewNoteText(e.target.value)}
                      placeholder="Write a private admin note..."
                      style={{
                        width: "100%",
                        boxSizing: "border-box",
                        borderRadius: "14px",
                        border: "none",
                        backgroundColor: "#16181e",
                        color: "#f4f4f5",
                        padding: "11px 14px",
                        fontSize: "14px",
                        outline: "none",
                        resize: "none",
                        lineHeight: "1.45"
                      }}
                    />
                    <button
                      type="submit"
                      disabled={savingNote || !newNoteText.trim()}
                      style={{
                        height: "42px",
                        borderRadius: "9999px",
                        border: "none",
                        backgroundColor: "#f3f4f6",
                        color: "#0a0b0d",
                        fontSize: "13.5px",
                        fontWeight: "700",
                        cursor: savingNote || !newNoteText.trim() ? "not-allowed" : "pointer",
                        opacity: savingNote || !newNoteText.trim() ? 0.5 : 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px"
                      }}
                    >
                      <Send size={14} />
                      <span>{savingNote ? "Saving..." : "Save note"}</span>
                    </button>
                  </form>

                  {crmNotesLoading ? (
                    <div style={{ display: "flex", justifyContent: "center", padding: "32px 0" }}>
                      <Loader2 size={24} className="animate-spin" color="#9ca3af" />
                    </div>
                  ) : crmNotes.length === 0 ? (
                    <div style={{ ...detailCardStyle, justifyContent: "center", padding: "28px 16px", color: "#9ca3af", fontSize: "13.5px" }}>
                      No admin notes recorded yet.
                    </div>
                  ) : (
                    crmNotes.map((note) => (
                      <div key={note.id} style={{ ...detailCardStyle, flexDirection: "column", alignItems: "stretch", gap: "8px" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span style={{
                              fontSize: "10.5px",
                              fontWeight: "700",
                              textTransform: "uppercase",
                              padding: "2px 8px",
                              borderRadius: "9999px",
                              backgroundColor: "#1b1e26",
                              color: "#e4e4e7"
                            }}>
                              {note.tag || "general"}
                            </span>
                            <span style={{ fontSize: "12px", color: "#9ca3af" }}>
                              @{note.admin_username || "Admin"} · {note.created_at ? new Date(note.created_at).toLocaleDateString() : ""}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCrmNote(note.id)}
                            style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", color: "#f43f5e" }}
                            title="Delete note"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        <div style={{ fontSize: "14px", color: "#e4e4e7", lineHeight: "1.45", whiteSpace: "pre-wrap" }}>
                          {note.note_text}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeSubView === "userbot_activity" && isAdminTargetMode && (
                <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ display: "flex", gap: "6px", backgroundColor: "#111215", padding: "4px", borderRadius: "9999px" }}>
                    {[
                      { id: "videos", label: `Posts (${botActivityData.videos.length})` },
                      { id: "comments", label: `Comments (${botActivityData.comments.length})` },
                      { id: "following", label: `Following (${botActivityData.following.length})` }
                    ].map((tabItem) => (
                      <button
                        key={tabItem.id}
                        type="button"
                        onClick={() => setBotActivityTab(tabItem.id)}
                        style={{
                          flex: 1,
                          height: "36px",
                          borderRadius: "9999px",
                          border: "none",
                          backgroundColor: botActivityTab === tabItem.id ? "#f3f4f6" : "transparent",
                          color: botActivityTab === tabItem.id ? "#0a0b0d" : "#9ca3af",
                          fontSize: "12.5px",
                          fontWeight: "700",
                          cursor: "pointer"
                        }}
                      >
                        {tabItem.label}
                      </button>
                    ))}
                  </div>

                  {botActivityLoading ? (
                    <div style={{ display: "flex", justifyContent: "center", padding: "36px 0" }}>
                      <Loader2 size={24} className="animate-spin" color="#9ca3af" />
                    </div>
                  ) : botActivityTab === "videos" ? (
                    botActivityData.videos.length === 0 ? (
                      <div style={{ ...detailCardStyle, justifyContent: "center", padding: "28px 16px", color: "#9ca3af", fontSize: "13.5px" }}>
                        No community posts from this userbot yet.
                      </div>
                    ) : (
                      botActivityData.videos.map((v) => (
                        <div key={v.id || v.message_id} style={{ ...detailCardStyle, gap: "12px" }}>
                          <img
                            src={v.thumbnail_url || "/assets/default-avatar.png"}
                            alt=""
                            style={{ width: "48px", height: "64px", borderRadius: "10px", objectFit: "cover", backgroundColor: "#16181e", flexShrink: 0 }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: "13.5px", fontWeight: "600", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {v.caption || "Untitled post"}
                            </div>
                            <div style={{ fontSize: "12px", color: "#9ca3af", marginTop: "4px" }}>
                              {Number(v.views || 0).toLocaleString()} views · {Number(v.likes_count || 0)} likes · {Number(v.comments_count || 0)} comments
                            </div>
                            <div style={{ fontSize: "11px", color: "#71717a", marginTop: "2px" }}>
                              {v.category || "community"} · {v.created_at ? new Date(v.created_at).toLocaleDateString() : ""}
                            </div>
                          </div>
                        </div>
                      ))
                    )
                  ) : botActivityTab === "comments" ? (
                    botActivityData.comments.length === 0 ? (
                      <div style={{ ...detailCardStyle, justifyContent: "center", padding: "28px 16px", color: "#9ca3af", fontSize: "13.5px" }}>
                        No comments posted by this userbot yet.
                      </div>
                    ) : (
                      botActivityData.comments.map((c) => (
                        <div key={c.id} style={{ ...detailCardStyle, alignItems: "flex-start", gap: "10px" }}>
                          <MessageSquare size={16} color="#9ca3af" style={{ marginTop: "3px", flexShrink: 0 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: "13.5px", color: "#f4f4f5", lineHeight: "1.4" }}>
                              {c.content}
                            </div>
                            <div style={{ fontSize: "11.5px", color: "#9ca3af", marginTop: "4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              On: {c.video_caption || `Video #${c.message_id}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteBotComment(c.id)}
                            style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", color: "#f43f5e", flexShrink: 0 }}
                            title="Delete comment"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ))
                    )
                  ) : botActivityData.following.length === 0 ? (
                    <div style={{ ...detailCardStyle, justifyContent: "center", padding: "28px 16px", color: "#9ca3af", fontSize: "13.5px" }}>
                      This userbot is not following any accounts yet.
                    </div>
                  ) : (
                    botActivityData.following.map((f) => (
                      <div key={f.id} style={detailCardStyle}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5" }}>
                            {f.target_display_name || f.target_username || "Account"}
                          </div>
                          <div style={{ fontSize: "12px", color: "#9ca3af", marginTop: "2px" }}>
                            @{f.target_username || "user"} {f.target_is_userbot ? "· Bot" : f.target_is_creator ? "· Creator" : ""}
                          </div>
                        </div>
                        {f.target_username && (
                          <button
                            type="button"
                            onClick={() => {
                              handleCloseSubView();
                              onBack?.();
                              window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: { username: f.target_username } }));
                            }}
                            style={viewChannelBtn}
                          >
                            View
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ==================== INSTAGRAM-STYLE SEARCH SETTINGS MODAL ==================== */}
      {searchPresence.mounted && (
        <div
          style={{
            ...searchModalBackdropStyle,
            zIndex: baseZ + 2,
            backgroundColor: isDesktop ? "rgba(0, 0, 0, 0.36)" : "transparent",
            backdropFilter: "none",
            WebkitBackdropFilter: "none",
            pointerEvents: searchPresence.isExiting ? "none" : "auto",
            animation: isDesktop
              ? (searchPresence.isExiting ? "nhmBackdropOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards" : "nhmBackdropIn 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
              : "none"
          }}
          onClick={() => {
            if (isDesktop) handleCloseSearchModal();
          }}
        >
          <div
            style={{
              width: isDesktop ? "540px" : "100%",
              maxWidth: isDesktop ? "94vw" : "100%",
              height: isDesktop ? "min(720px, 86vh)" : "100%",
              backgroundColor: isDesktop ? "#0e0f13" : "#0a0b0d",
              border: "none",
              borderRadius: isDesktop ? "24px" : "0",
              boxShadow: isDesktop ? "0 28px 80px rgba(0, 0, 0, 0.88)" : "-12px 0 32px rgba(0, 0, 0, 0.48)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              animation: searchPresence.isExiting
                ? (isDesktop
                    ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                    : "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
                : (isDesktop
                    ? "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                    : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Modal Top Input Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: isDesktop ? "14px 16px" : "10px 14px"
              }}
            >
              <button
                type="button"
                onClick={handleCloseSearchModal}
                style={{
                  background: "none",
                  border: "none",
                  color: "#f4f4f5",
                  cursor: "pointer",
                  width: "48px",
                  height: "48px",
                  borderRadius: "50%",
                  padding: 0,
                  marginLeft: "-6px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
                aria-label="Close search"
              >
                <ArrowLeft size={24} strokeWidth={2} color="#f4f4f5" />
              </button>

              <div
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  backgroundColor: "#16181e",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "10px 16px"
                }}
              >
                <Search size={19} strokeWidth={1.8} color="var(--atelier-muted, #8a877f)" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search settings"
                  style={{
                    flex: 1,
                    background: "none",
                    border: "none",
                    outline: "none",
                    color: "#f4f4f5",
                    fontSize: "15px",
                    fontWeight: "500"
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    style={{
                      background: "rgba(255,255,255,0.12)",
                      border: "none",
                      borderRadius: "50%",
                      width: "28px",
                      height: "28px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#e4e4e7",
                      cursor: "pointer",
                      padding: 0
                    }}
                    aria-label="Clear search"
                  >
                    <X size={16} strokeWidth={2.4} />
                  </button>
                )}
              </div>
            </div>

            {/* Suggested / Filtered List */}
            <div className="custom-scrollbar" style={{ flex: 1, overflowY: "auto", paddingBottom: "24px" }}>
              <div style={{ padding: "8px 18px 6px 18px", fontSize: "13.5px", fontWeight: "700", color: "#a1a1aa" }}>
                {trimmedQuery ? "Results" : "Suggested"}
              </div>

              {filteredSearchItems.length === 0 ? (
                <div style={{ textAlign: "center", padding: "56px 24px", color: "#a1a1aa" }}>
                  <div style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", marginBottom: "6px" }}>
                    No matching settings
                  </div>
                  <div style={{ fontSize: "13.5px" }}>
                    Try searching for privacy, notifications, autoplay, VIP passes, or cache.
                  </div>
                </div>
              ) : (
                filteredSearchItems.map((item) => {
                  const IconComp = item.icon;
                  return (
                    <div
                      key={item.id}
                      onClick={item.action}
                      role="button"
                      tabIndex={0}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "14px",
                        padding: "13px 18px",
                        cursor: "pointer"
                      }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.05)")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.backgroundColor = "transparent")
                      }
                    >
                      <IconComp
                        size={24}
                        strokeWidth={2.15}
                        color={item.danger ? "#f43f5e" : "#f4f4f5"}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: "15.5px",
                            fontWeight: "600",
                            color: item.danger ? "#f43f5e" : "#f4f4f5",
                            lineHeight: "1.25"
                          }}
                        >
                          {item.title}
                        </div>
                        <div
                          style={{
                            fontSize: "13px",
                            color: "#a1a1aa",
                            marginTop: "2px",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis"
                          }}
                        >
                          {item.subtitle}
                        </div>
                      </div>
                      <ChevronRight size={20} strokeWidth={2.2} color="#71717a" />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* LOGOUT BOTTOM SHEET */}
      {showLogoutConfirm && !isAdminTargetMode && (
        <div style={{ ...modalOverlayStyle, zIndex: baseZ + 3 }} onClick={handleCloseLogoutConfirm}>
          <div style={logoutSheetStyle} onClick={(e) => e.stopPropagation()}>
            <div style={dragHandleWrapper}>
              <div style={dragHandlePill} />
            </div>
            <h3 style={logoutSheetTitle}>
              Log out of @{user?.username || "your account"}?
            </h3>
            <p style={logoutSheetSub}>
              You can always log back in at any time. Your profile and VIP passes are safely preserved.
            </p>
            <div style={logoutSheetActionCol}>
              <button
                style={logoutSheetConfirmBtn}
                onClick={onLogout}
                onMouseEnter={(e) => (e.currentTarget.style.opacity = "0.9")}
                onMouseLeave={(e) => (e.currentTarget.style.opacity = "1")}
              >
                Log out
              </button>
              <button
                style={logoutSheetCancelBtn}
                onClick={handleCloseLogoutConfirm}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#323236")}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#27272a")}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN SUSPEND / RESTORE ACCOUNT BOTTOM SHEET */}
      {showBanSheet && isAdminTargetMode && (
        <div style={{ ...modalOverlayStyle, zIndex: baseZ + 3 }} onClick={handleCloseBanSheet}>
          <div style={logoutSheetStyle} onClick={(e) => e.stopPropagation()}>
            <div style={dragHandleWrapper}>
              <div style={dragHandlePill} />
            </div>
            <h3 style={logoutSheetTitle}>
              {user?.is_banned
                ? `Restore @${user?.username || "account"}?`
                : `Suspend @${user?.username || "account"}?`}
            </h3>
            <p style={logoutSheetSub}>
              {user?.is_banned
                ? `Current suspension reason: "${user?.ban_reason || "Suspended by admin"}". Restoring makes this profile and its posts visible again.`
                : "Suspended accounts are hidden from public feeds and cannot post or interact until restored."}
            </p>
            {!user?.is_banned && (
              <div style={{ marginBottom: "16px", textAlign: "left" }}>
                <input
                  type="text"
                  value={banReasonInput}
                  onChange={(e) => setBanReasonInput(e.target.value)}
                  placeholder="Suspension reason (optional)"
                  maxLength={160}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    height: "44px",
                    borderRadius: "14px",
                    border: "none",
                    backgroundColor: "#16181e",
                    color: "#f4f4f5",
                    padding: "0 14px",
                    fontSize: "14px",
                    outline: "none"
                  }}
                />
              </div>
            )}
            <div style={logoutSheetActionCol}>
              <button
                type="button"
                disabled={adminActionLoading === "ban"}
                style={{
                  ...logoutSheetConfirmBtn,
                  backgroundColor: user?.is_banned ? "#10b981" : "#e11d48",
                  opacity: adminActionLoading === "ban" ? 0.6 : 1
                }}
                onClick={() => handleAdminToggleBan(!user?.is_banned)}
              >
                {adminActionLoading === "ban"
                  ? "Updating..."
                  : user?.is_banned
                    ? "Restore account"
                    : "Suspend account"}
              </button>
              <button
                type="button"
                style={logoutSheetCancelBtn}
                onClick={handleCloseBanSheet}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <AccountSecurityModals
        mode={accountModalType}
        user={user}
        isDesktop={isDesktop}
        targetUserId={isAdminTargetMode ? targetUserId : null}
        adminManageMode={isAdminTargetMode}
        zIndex={baseZ + 4}
        onClose={handleCloseAccountModal}
        onUpdateUser={onUpdateUser}
      />

      <style>{`
        @keyframes slideUpSheet {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        @keyframes settingsPushIn {
          from { opacity: 0; transform: translateX(18px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes settingsFadeSlideIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes settingsSearchPopIn {
          from { opacity: 0; transform: scale(0.96) translateY(8px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
    </div>,
    document.body
  );
}

// SUB-COMPONENTS
const SettingsMenuRow = ({
  icon: Icon,
  iconColor = "var(--atelier-ivory, #f2efe9)",
  label,
  value = "",
  valueColor = "var(--atelier-muted, #8a877f)",
  onClick
}) => (
  <div
    style={settingsRowStyle}
    onClick={onClick}
    role="button"
    tabIndex={0}
    onMouseEnter={(e) =>
      (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.04)")
    }
    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
  >
    <Icon size={23} strokeWidth={1.75} color={iconColor} />
    <span style={rowLabelStyle}>{label}</span>
    {value ? (
      <span className="nhm-tabular" style={{ ...rowValueStyle, color: valueColor }}>{value}</span>
    ) : null}
    <ChevronRight size={20} strokeWidth={1.75} color="var(--atelier-muted, #8a877f)" />
  </div>
);

const SubToggleRow = ({ icon: Icon, title, subtitle, active, onClick }) => (
  <div style={subToggleRowStyle} onClick={onClick} role="button" tabIndex={0}>
    <Icon size={23} strokeWidth={1.75} color="var(--atelier-ivory, #f2efe9)" />
    <div style={{ flex: 1, minWidth: 0, marginLeft: "14px", marginRight: "12px" }}>
      <div style={{ fontSize: "15px", fontWeight: "600", color: "var(--atelier-ivory, #f2efe9)" }}>
        {title}
      </div>
      {subtitle && (
        <div style={{ fontSize: "13px", color: "var(--atelier-muted, #8a877f)", marginTop: "2px", lineHeight: "1.4" }}>
          {subtitle}
        </div>
      )}
    </div>
    <ToggleSwitch active={active} onClick={(e) => { e.stopPropagation(); onClick(); }} />
  </div>
);

const ToggleSwitch = ({ active, onClick }) => (
  <div
    style={{
      width: "46px",
      height: "26px",
      backgroundColor: active ? "#f3f4f6" : "#1b1e26",
      border: "none",
      borderRadius: "9999px",
      position: "relative",
      cursor: "pointer",
      transition: "background-color 0.2s ease",
      flexShrink: 0,
      boxSizing: "border-box"
    }}
    onClick={onClick}
  >
    <div
      style={{
        width: "20px",
        height: "20px",
        borderRadius: "50%",
        backgroundColor: active ? "#0a0b0d" : "#8e929c",
        position: "absolute",
        top: "3px",
        left: active ? "23px" : "3px",
        transition: "left 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)"
      }}
    />
  </div>
);

const DetailRow = ({ label, value, onCopy, rightIcon = null }) => (
  <div style={detailCardStyle}>
    <div>
      <div style={{ fontSize: "11px", color: "var(--atelier-muted, #8a877f)", fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {label}
      </div>
      <div style={{ fontSize: "14.5px", fontWeight: "600", color: "var(--atelier-ivory, #f2efe9)", marginTop: "3px" }}>
        {value}
      </div>
    </div>
    {rightIcon || (onCopy && (
      <button
        onClick={onCopy}
        style={{ background: "none", border: "none", cursor: "pointer", width: "38px", height: "38px", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}
        title="Copy"
      >
        <Copy size={19} strokeWidth={1.75} color="var(--atelier-muted, #8a877f)" />
      </button>
    ))}
  </div>
);

const accountInlineActionBtnStyle = {
  padding: "7px 14px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#1b1e26",
  color: "#f4f4f5",
  fontSize: "12.5px",
  fontWeight: "600",
  cursor: "pointer",
  flexShrink: 0
};
const containerStyle = {
  position: "fixed",
  inset: 0,
  width: "100%",
  height: "100%",
  backgroundColor: "#0a0b0d",
  color: "#f4f4f5",
  zIndex: 99999,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  animation: "fadeIn 0.15s ease-out"
};

const navBarStyle = {
  height: "52px",
  display: "flex",
  alignItems: "center",
  padding: "0 16px",
  backgroundColor: "rgba(10, 11, 13, 0.92)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  borderBottom: "none",
  position: "sticky",
  top: 0,
  zIndex: 50,
  flexShrink: 0,
  gap: "6px"
};

const navBackBtnStyle = {
  background: "none",
  border: "none",
  color: "#f4f4f5",
  cursor: "pointer",
  minWidth: "48px",
  minHeight: "48px",
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  marginLeft: "-10px",
  outline: "none",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const headerTitleStyle = {
  fontFamily: "inherit",
  fontSize: "19px",
  fontWeight: "700",
  letterSpacing: "-0.02em",
  color: "#f4f4f5",
  margin: 0
};

const scrollAreaStyle = {
  flex: 1,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  display: "flex",
  flexDirection: "column"
};

const innerWrapperStyle = {
  width: "100%",
  maxWidth: "600px",
  margin: "0 auto",
  boxSizing: "border-box",
  paddingBottom: "48px"
};

const searchTriggerPillStyle = {
  width: "100%",
  height: "44px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "0 16px",
  cursor: "pointer",
  textAlign: "left"
};

const sectionHeaderRowStyle = {
  padding: "16px 18px 6px 18px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between"
};

const sectionTitleStyle = {
  fontSize: "11px",
  color: "#8e929c",
  fontWeight: "600",
  letterSpacing: "0.09em",
  textTransform: "uppercase"
};

const accountCenterCardStyle = {
  display: "flex",
  alignItems: "center",
  padding: "14px 16px",
  margin: "4px 16px 8px 16px",
  borderRadius: "20px",
  backgroundColor: "#111215",
  border: "none",
  cursor: "pointer"
};

const avatarCircle = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  overflow: "hidden",
  backgroundColor: "#16181e",
  border: "none",
  flexShrink: 0
};

const settingsRowStyle = {
  display: "flex",
  alignItems: "center",
  padding: "13.5px 18px",
  cursor: "pointer",
  transition: "background-color 0.15s ease"
};

const subToggleRowStyle = {
  display: "flex",
  alignItems: "center",
  padding: "15px 18px",
  cursor: "pointer"
};

const rowLabelStyle = {
  flex: 1,
  marginLeft: "16px",
  fontSize: "15px",
  fontWeight: "500",
  color: "#f4f4f5"
};

const rowValueStyle = {
  fontSize: "13px",
  fontWeight: "600",
  marginRight: "8px"
};

const sectionSpacerStyle = {
  height: "0px",
  backgroundColor: "transparent",
  margin: "8px 18px 4px 18px"
};

const detailCardStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "14px 16px",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "18px"
};

const searchModalBackdropStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 100001,
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const modalOverlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  alignItems: "center",
  zIndex: 100002,
  animation: "fadeIn 0.2s ease"
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingTop: "2px",
  paddingBottom: "10px",
  cursor: "grab"
};

const dragHandlePill = {
  width: "36px",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.18)"
};

const subItemCard = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "12px 14px",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "18px"
};

const viewChannelBtn = {
  padding: "7px 14px",
  borderRadius: "9999px",
  backgroundColor: "#1b1e26",
  border: "none",
  color: "#f4f4f5",
  fontSize: "12.5px",
  fontWeight: "600",
  cursor: "pointer"
};

const cryptoChip = {
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "5px 12px",
  fontSize: "12px",
  color: "#f4f4f5",
  fontWeight: "600"
};

const logoutSheetStyle = {
  width: "100%",
  maxWidth: "460px",
  backgroundColor: "#0e0f13",
  borderTop: "none",
  borderRadius: "24px 24px 0 0",
  padding: "10px 18px max(24px, env(safe-area-inset-bottom, 24px))",
  textAlign: "center",
  boxSizing: "border-box",
  boxShadow: "0 -6px 24px rgba(0, 0, 0, 0.28)",
  animation: "slideUpSheet 0.28s cubic-bezier(0.16, 1, 0.3, 1)"
};

const logoutSheetTitle = {
  fontFamily: "inherit",
  fontSize: "19px",
  fontWeight: "700",
  marginBottom: "8px",
  color: "#f4f4f5",
  letterSpacing: "-0.02em"
};

const logoutSheetSub = {
  fontSize: "13.5px",
  color: "#9ca3af",
  marginBottom: "20px",
  lineHeight: "1.45",
  padding: "0 10px"
};

const logoutSheetActionCol = {
  display: "flex",
  flexDirection: "column",
  gap: "10px"
};

const logoutSheetConfirmBtn = {
  width: "100%",
  padding: "14px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#e11d48",
  color: "#ffffff",
  fontWeight: "700",
  fontSize: "15px",
  cursor: "pointer",
  transition: "opacity 0.15s ease"
};

const logoutSheetCancelBtn = {
  width: "100%",
  padding: "14px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#16181e",
  color: "#e5e7eb",
  fontWeight: "600",
  fontSize: "15px",
  cursor: "pointer",
  transition: "background-color 0.15s ease"
};
