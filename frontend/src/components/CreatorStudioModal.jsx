import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Users,
  Heart,
  Eye,
  Film,
  ChevronRight,
  Plus,
  ExternalLink,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Trash2,
  Star,
  Gift,
  Sparkles,
  Camera,
  Pencil,
  Clock
} from "lucide-react";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { APP_CONFIG } from "../config";
import CreatorUploadModal from "./CreatorUploadModal";
import StoryComposerModal from "./StoryComposerModal";
import StoryArchiveModal from "./StoryArchiveModal";
import NativeSelectSheet from "./NativeSelectSheet";
import { showToast, showConfirm, promptEmailVerification } from "../utils/toast";
import { pickVideoFileDirectly, pickStoryMediaDirectly } from "../utils/directMediaPicker";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { CREATOR_STAR_PRESETS, MIN_CREATOR_SUB_STARS, MAX_CREATOR_SUB_STARS, getPremiumVideoUnlockStars, formatStars, starsToUsd } from "../utils/stars";
import { StarMark, StarAmount, GiftEmblem } from "./StarEmblems";

function formatCompact(num) {
  const n = Number(num || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return n.toLocaleString();
}

export default function CreatorStudioModal({
  isOpen,
  onClose,
  user,
  onUpdateUser,
  targetUserId = null,
  adminManageMode = false,
  onReturnToProfile = null,
  zIndex = null
}) {
  const isAdminTargetMode = Boolean(adminManageMode || targetUserId);
  const targetQuery = targetUserId ? `?target_user_id=${encodeURIComponent(targetUserId)}` : "";
  const handleSafeClose = useModalHistory(isOpen, onClose, "creatorStudio");
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const scrollAreaRef = useRef(null);
  useSmoothWheelScroll(scrollAreaRef, { enabled: isDesktop });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const [activeSubView, setActiveSubView] = useState(null); // null | 'subscribers' | 'tips' | 'videos' | 'pricing'
  const handleCloseSubView = useModalHistory(
    Boolean(isOpen && activeSubView),
    () => setActiveSubView(null),
    "creatorStudioSub"
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  // Upload & Delete modal state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [pendingUploadFile, setPendingUploadFile] = useState(null);
  const [uploadDefaultCategory, setUploadDefaultCategory] = useState("community");
  const [confirmDeleteVideo, setConfirmDeleteVideo] = useState(null);
  const [deletingMessageId, setDeletingMessageId] = useState(null);

  // Stories & Highlights Manager state
  const [storyManageData, setStoryManageData] = useState({ active_stories: [], archived_count: 0, highlights: [] });
  const [storyManageLoading, setStoryManageLoading] = useState(false);
  const [showStoryComposer, setShowStoryComposer] = useState(false);
  const [pendingStoryFile, setPendingStoryFile] = useState(null);

  const launchDirectPostUpload = (cat = "community") => {
    setUploadDefaultCategory(cat);
    if (!targetUserId && user && !user.email_verified && user.role !== "admin") {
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
    if (!targetUserId && user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "story", email: user.email || "" });
      return;
    }
    const opened = pickStoryMediaDirectly((file) => {
      setPendingStoryFile(file);
      setShowStoryComposer(true);
    });
    if (!opened) setShowStoryComposer(true);
  };
  const [showHighlightArchive, setShowHighlightArchive] = useState(false);
  const [editingHighlight, setEditingHighlight] = useState(null);
  const [deletingStoryId, setDeletingStoryId] = useState(null);

  // Pricing & Profile form state
  const [editPrice, setEditPrice] = useState(0);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editCategory, setEditCategory] = useState("Creator");
  const [editBio, setEditBio] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState(false);

  const fetchStudioInsights = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      if (!token) throw new Error("Authentication required");

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/studio/insights${targetQuery}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to load studio data");
      }

      const json = await res.json();
      setData(json);

      if (json.creator) {
        setEditPrice(json.creator.subscription_price || 0);
        setEditDisplayName(json.creator.display_name || "");
        setEditCategory(json.creator.creator_category || "Creator");
        setEditBio(json.creator.creator_bio || "");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [targetQuery]);

  const fetchStoryManage = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) return;
    setStoryManageLoading(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories/manage${targetQuery}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const json = await res.json();
        setStoryManageData({
          active_stories: json.active_stories || [],
          archived_count: Number(json.archived_count || 0),
          highlights: json.highlights || []
        });
      }
    } catch (_) {}
    finally {
      setStoryManageLoading(false);
    }
  }, [targetQuery]);

  useEffect(() => {
    if (!isOpen) {
      setActiveSubView(null);
      setConfirmDeleteVideo(null);
      setShowStoryComposer(false);
      setShowHighlightArchive(false);
      setEditingHighlight(null);
      return;
    }
    fetchStudioInsights();
    fetchStoryManage();
  }, [isOpen, fetchStudioInsights, fetchStoryManage]);

  useEffect(() => {
    if (!isOpen) return;
    const onStoryOrHlChange = () => fetchStoryManage();
    window.addEventListener("storiesUpdated", onStoryOrHlChange);
    window.addEventListener("highlightsUpdated", onStoryOrHlChange);
    return () => {
      window.removeEventListener("storiesUpdated", onStoryOrHlChange);
      window.removeEventListener("highlightsUpdated", onStoryOrHlChange);
    };
  }, [isOpen, fetchStoryManage]);

  const handleDeleteStudioStory = async (storyItem) => {
    if (!storyItem?.id || deletingStoryId) return;
    const ok = await showConfirm({
      title: "Delete story slide?",
      message: "Remove this story slide from your live 24h story and any Highlights?",
      confirmText: "Delete",
      destructive: true
    });
    if (!ok) return;
    setDeletingStoryId(storyItem.id);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories/${storyItem.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Failed to delete story");
      showToast("Story deleted", "info");
      window.dispatchEvent(new CustomEvent("storiesUpdated", { detail: { action: "deleted", deletedId: storyItem.id, username: user?.username } }));
      fetchStoryManage();
    } catch (err) {
      showToast(err.message || "Failed to delete story", "error");
    } finally {
      setDeletingStoryId(null);
    }
  };

  const handleDeleteStudioHighlight = async (hl) => {
    const uname = data?.creator?.username || user?.username;
    if (!hl?.id || !uname) return;
    const ok = await showConfirm({
      title: "Delete highlight?",
      message: `Remove "${hl.title}" from your profile highlights?`,
      confirmText: "Delete",
      destructive: true
    });
    if (!ok) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(uname)}/highlights/${hl.id}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) throw new Error("Failed to delete highlight");
      showToast("Highlight removed", "info");
      window.dispatchEvent(new CustomEvent("highlightsUpdated", { detail: { action: "deleted", deletedId: hl.id, username: uname } }));
      fetchStoryManage();
    } catch (err) {
      showToast(err.message || "Failed to delete highlight", "error");
    }
  };

  const handleConfirmDeleteVideo = async () => {
    if (!confirmDeleteVideo) return;
    const messageId = confirmDeleteVideo.message_id || confirmDeleteVideo.id;
    setDeletingMessageId(messageId);
    try {
      const token = localStorage.getItem("token");
      let res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/videos/${encodeURIComponent(messageId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        }
      );
      if (!res.ok) {
        res = await fetch(
          `${APP_CONFIG.apiUrl}/api/admin/video/${encodeURIComponent(messageId)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` }
          }
        );
      }
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.error || "Failed to delete video");
      }
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          top_videos: (prev.top_videos || []).filter(
            (v) => String(v.message_id || v.id) !== String(messageId)
          ),
          stats: {
            ...prev.stats,
            posts_count: Math.max(0, (prev.stats?.posts_count || 1) - 1)
          }
        };
      });
      window.dispatchEvent(new CustomEvent("videoDeleted", { detail: messageId }));
      showToast(resData.message || "Video deleted successfully", "success");
      setConfirmDeleteVideo(null);
    } catch (err) {
      showToast(err.message || "Failed to delete video", "error");
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSuccess(false);
    setError("");

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...(targetUserId ? { target_user_id: targetUserId } : {}),
          display_name: editDisplayName,
          creator_category: editCategory,
          subscription_price: Number(editPrice),
          creator_bio: editBio
        })
      });

      const updated = await res.json().catch(() => ({}));
      if (!res.ok || !updated.success) {
        throw new Error(updated.error || "Failed to update settings");
      }

      setSettingsSuccess(true);
      showToast("Creator settings updated", "success");
      if (onUpdateUser) {
        onUpdateUser(updated.user);
      }
      fetchStudioInsights();
      setTimeout(() => setSettingsSuccess(false), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  if (!isOpen) return null;

  const stats = data?.stats || {};
  const creator = data?.creator || user || {};
  const subscribersList = data?.subscribers || [];
  const tipsList = data?.tips || [];
  const videosList = data?.top_videos || [];

  const mrrValue = Number(stats.estimated_mrr_stars ?? stats.estimated_mrr ?? stats.estimated_mrr_ngn ?? 0);
  const tipsTotal = Number(stats.gifts_total_stars ?? stats.tips_total_stars ?? stats.tips_total ?? stats.tips_total_ngn ?? 0);
  const subRevenueStars = Number(stats.subscription_revenue_stars ?? Math.round(Number(stats.subscription_revenue_usd || 0) * 100));
  const earnedStars = Number(stats.earned_stars ?? creator.earned_stars ?? 0);
  const monthlyRate = Number(creator.subscription_price || 0);

  const subViewTitles = {
    subscribers: "VIP subscribers",
    tips: "Fan gifts & Stars",
    videos: "Content performance",
    stories: "Stories & Highlights",
    pricing: "Monetization and pricing"
  };

  const handleBackNavigation = () => {
    if (activeSubView) {
      handleCloseSubView();
    } else {
      handleSafeClose();
    }
  };

  const handleOpenPublicProfile = () => {
    const uname = creator.username;
    const steps = (window.history.state?.creatorStudioSub ? 1 : 0) + (window.history.state?.creatorStudio ? 1 : 0);
    setActiveSubView(null);
    if (steps > 1) {
      window.history.go(-steps);
      onClose();
    } else {
      handleSafeClose();
    }
    if (isAdminTargetMode) {
      onReturnToProfile?.();
      return;
    }
    if (uname) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
      }, 70);
    }
  };

  const resolvedZIndex = zIndex || 100003;

  return createPortal(
    <div style={{ ...fullscreenContainerStyle, zIndex: resolvedZIndex }}>
      {/* TOP NAVIGATION HEADER */}
      <div style={navBarStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: 0, flex: 1 }}>
          <button onClick={handleBackNavigation} style={navBackBtnStyle} aria-label="Back">
            <ArrowLeft size={22} strokeWidth={2.2} color="#f4f4f5" />
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <h2 style={headerTitleStyle}>
                {activeSubView ? subViewTitles[activeSubView] : "Creator Studio"}
              </h2>
              {!activeSubView && creator.is_verified && (
                <TwitterVerifiedBadge size={15} style={{ flexShrink: 0 }} />
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
          <button
            type="button"
            className="nhm-tactile"
            onClick={() => launchDirectPostUpload("community")}
            style={headerActionPillStyle}
            title="Upload video or reel"
          >
            <Plus size={16} strokeWidth={2.4} color="#0a0b0d" />
            <span>Create</span>
          </button>

          <button
            type="button"
            className="nhm-tactile"
            onClick={handleOpenPublicProfile}
            style={headerIconCircleStyle}
            title="View public profile"
            aria-label="View public profile"
          >
            <ExternalLink size={16} strokeWidth={2} color="#d4d4d8" />
          </button>
        </div>
      </div>

      {/* SCROLLABLE BODY */}
      <div ref={scrollAreaRef} className="custom-scrollbar" style={scrollAreaStyle}>
        <div style={innerWrapperStyle}>
          {loading ? (
            <div style={loaderCenterStyle}>
              <Loader2 size={28} className="spin" color="#e5c16c" />
              <span style={{ marginTop: "12px", color: "#71717a", fontSize: "13.5px", fontWeight: "500" }}>
                Loading insights...
              </span>
            </div>
          ) : error && !data ? (
            <div style={errorCenterStyle}>
              <AlertCircle size={30} color="#fca5a5" />
              <p style={{ color: "#f4f4f5", marginTop: "10px", fontSize: "14.5px", fontWeight: "600" }}>
                {error}
              </p>
              <button onClick={fetchStudioInsights} style={retryBtnStyle}>
                Try again
              </button>
            </div>
          ) : !activeSubView ? (
            /* ==================== MAIN STUDIO OVERVIEW ==================== */
            <div key="studio-overview" style={{ animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)" }}>
              {/* Creator Identity Row */}
              <div style={creatorIdentityRowStyle} onClick={handleOpenPublicProfile} role="button" tabIndex={0}>
                <img
                  src={resolveAvatar(
                    creator.avatar_url,
                    creator.display_name || creator.username,
                    creator.id || creator.username
                  )}
                  onError={(e) =>
                    handleAvatarError(
                      e,
                      creator.display_name || creator.username,
                      creator.id || creator.username
                    )
                  }
                  alt=""
                  style={identityAvatarStyle}
                />
                <div style={{ flex: 1, minWidth: 0, marginLeft: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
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
                      {creator.display_name || creator.username}
                    </span>
                    {creator.is_verified && <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />}
                  </div>
                  <div style={{ fontSize: "13px", color: "#a1a1aa", marginTop: "2px", fontWeight: "500" }}>
                    @{creator.username} · {creator.creator_category || "Creator"}
                  </div>
                </div>
                <span style={rateChipStyle}>
                  {monthlyRate > 0 ? <StarAmount amount={monthlyRate} size={11} suffix="/mo" /> : "Free"}
                </span>
              </div>

              {/* Insights Summary Card */}
              <div style={{ padding: "4px 16px 12px 16px" }}>
                <div style={insightsCardStyle}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                    <div>
                      <div style={{ fontSize: "16px", fontWeight: "800", color: "#f4f4f5" }}>
                        Insights
                      </div>
                      <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "3px", display: "flex", alignItems: "center", gap: "5px" }}>
                        <span>Earned Vault:</span>
                        <StarAmount amount={earnedStars} size={12} style={{ color: "#e4e4e7", fontWeight: "700" }} />
                        <span>({starsToUsd(earnedStars)})</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSubView("pricing")}
                      style={inlineActionPillStyle}
                    >
                      Edit pricing
                    </button>
                  </div>

                  {/* 2x2 Clean Insights Grid */}
                  <div style={insightsGridStyle}>
                    <div
                      style={insightCellStyle}
                      onClick={() => setActiveSubView("pricing")}
                      role="button"
                      tabIndex={0}
                    >
                      <span style={insightLabelStyle}>Monthly run rate</span>
                      <span style={{ ...insightNumberStyle, color: "#f4f4f5" }}>
                        <StarAmount amount={mrrValue} size={17} />
                      </span>
                      <span style={insightMetaStyle}>
                        {subRevenueStars.toLocaleString()} Stars earned subs
                      </span>
                    </div>

                    <div
                      style={insightCellStyle}
                      onClick={() => setActiveSubView("subscribers")}
                      role="button"
                      tabIndex={0}
                    >
                      <span style={insightLabelStyle}>VIP fans</span>
                      <span style={insightNumberStyle}>
                        {formatCompact(stats.active_subscribers || 0)}
                      </span>
                      <span style={insightMetaStyle}>
                        {monthlyRate > 0 ? `${monthlyRate.toLocaleString()} Stars/mo` : "Free tier"}
                      </span>
                    </div>

                    <div
                      style={insightCellStyle}
                      onClick={() => setActiveSubView("tips")}
                      role="button"
                      tabIndex={0}
                    >
                      <span style={insightLabelStyle}>Fan gifts</span>
                      <span style={{ ...insightNumberStyle, color: "#f4f4f5" }}>
                        <StarAmount amount={tipsTotal} size={17} />
                      </span>
                      <span style={insightMetaStyle}>
                        {stats.gifts_count ?? stats.tips_count ?? 0} gifts received
                      </span>
                    </div>

                    <div
                      style={insightCellStyle}
                      onClick={() => setActiveSubView("videos")}
                      role="button"
                      tabIndex={0}
                    >
                      <span style={insightLabelStyle}>Total views</span>
                      <span style={insightNumberStyle}>
                        {formatCompact(stats.total_views || 0)}
                      </span>
                      <span style={insightMetaStyle}>
                        {formatCompact(stats.total_likes || 0)} likes · {stats.posts_count || 0} posts
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div style={sectionSpacerStyle} />

              {/* Section: Your tools (Instagram Bold Rows, Zero Row Lines) */}
              <div style={sectionHeaderStyle}>Your tools</div>

              <StudioMenuRow
                icon={Star}
                label="Monetization and VIP pricing"
                value={monthlyRate > 0 ? `${monthlyRate.toLocaleString()} Stars/mo` : "Free"}
                valueColor={monthlyRate > 0 ? "#f4f4f5" : "#9ca3af"}
                onClick={() => setActiveSubView("pricing")}
              />
              <StudioMenuRow
                icon={Users}
                label="VIP subscribers"
                value={`${stats.active_subscribers || 0} active`}
                onClick={() => setActiveSubView("subscribers")}
              />
              <StudioMenuRow
                icon={Gift}
                label="Fan gifts"
                value={`${tipsTotal.toLocaleString()} Stars`}
                valueColor="#f4f4f5"
                onClick={() => setActiveSubView("tips")}
              />
              <StudioMenuRow
                icon={Film}
                label="Content performance"
                value={`${stats.posts_count || 0} posts`}
                onClick={() => setActiveSubView("videos")}
              />
              <StudioMenuRow
                icon={Sparkles}
                label="Stories & Highlights"
                value={`${(storyManageData.active_stories || []).length} live · ${(storyManageData.highlights || []).length} reels`}
                onClick={() => setActiveSubView("stories")}
              />
              <StudioMenuRow
                icon={Plus}
                label="Post 24h Story"
                onClick={launchDirectStoryUpload}
              />
              <StudioMenuRow
                icon={Plus}
                label="Upload video or reel"
                onClick={() => launchDirectPostUpload("community")}
              />

              {/* Recent Tips / Activity Preview if present */}
              {(tipsList.length > 0 || subscribersList.length > 0) && (
                <>
                  <div style={sectionSpacerStyle} />
                  <div
                    style={{
                      ...sectionHeaderStyle,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingRight: "18px"
                    }}
                  >
                    <span>Recent activity</span>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSubView(tipsList.length > 0 ? "tips" : "subscribers")
                      }
                      style={{
                        background: "none",
                        border: "none",
                        color: "#f4f4f5",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: "pointer",
                        padding: 0
                      }}
                    >
                      See all
                    </button>
                  </div>

                  <div style={{ padding: "4px 16px 8px 16px", display: "flex", flexDirection: "column", gap: "8px" }}>
                    {tipsList.slice(0, 2).map((t) => (
                      <div key={`tip-${t.id}`} style={activityRowCardStyle}>
                        <img
                          src={resolveAvatar(
                            t.sender_avatar,
                            t.sender_username,
                            t.sender_user_id || t.sender_username
                          )}
                          onError={(e) =>
                            handleAvatarError(
                              e,
                              t.sender_username,
                              t.sender_user_id || t.sender_username
                            )
                          }
                          alt=""
                          style={rowAvatarStyle}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5", display: "flex", alignItems: "center", gap: "6px" }}>
                            <GiftEmblem giftId={t.gift_id || "rose"} size={16} />
                            <span>@{t.sender_username || "Anonymous"} · {Number(t.quantity || 1) > 1 ? `${t.quantity}x ` : ""}{t.gift_name || "Gift"}</span>
                          </div>
                          <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {t.message ? `"${t.message}"` : new Date(t.created_at).toLocaleDateString()}
                          </div>
                        </div>
                        <span style={{ fontSize: "14px", fontWeight: "700", color: "#e4e4e7", flexShrink: 0 }}>
                          <StarAmount amount={t.stars_amount ?? t.amount ?? 0} size={12} prefix="+" />
                        </span>
                      </div>
                    ))}

                    {subscribersList.slice(0, 2).map((s) => (
                      <div key={`sub-${s.id}`} style={activityRowCardStyle}>
                        <img
                          src={resolveAvatar(
                            s.subscriber_avatar,
                            s.subscriber_display_name || s.subscriber_username,
                            s.subscriber_user_id || s.subscriber_username
                          )}
                          onError={(e) =>
                            handleAvatarError(
                              e,
                              s.subscriber_display_name || s.subscriber_username,
                              s.subscriber_user_id || s.subscriber_username
                            )
                          }
                          alt=""
                          style={rowAvatarStyle}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5" }}>
                            @{s.subscriber_username} subscribed
                          </div>
                          <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "2px" }}>
                            Joined {new Date(s.created_at).toLocaleDateString()}
                          </div>
                        </div>
                        <span style={activeStatusPillStyle}>Active</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            /* ==================== PUSH SUB-VIEWS ==================== */
            <div
              key={`studio-sub-${activeSubView}`}
              style={{
                padding: "8px 16px 36px 16px",
                animation: "studioPushIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              {/* SUB-VIEW 1: VIP SUBSCRIBERS */}
              {activeSubView === "subscribers" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ fontSize: "13px", color: "#a1a1aa", fontWeight: "600", marginBottom: "4px" }}>
                    {subscribersList.length} active {subscribersList.length === 1 ? "subscriber" : "subscribers"}
                  </div>

                  {subscribersList.length === 0 ? (
                    <div style={emptyCardStyle}>
                      <Users size={30} strokeWidth={2} color="#71717a" />
                      <div style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", marginTop: "12px" }}>
                        No VIP subscribers yet
                      </div>
                      <p style={{ fontSize: "13px", color: "#a1a1aa", marginTop: "6px", marginBottom: 0, maxWidth: "280px", lineHeight: "1.45" }}>
                        When fans subscribe to your VIP tier, their pass details will appear here.
                      </p>
                    </div>
                  ) : (
                    subscribersList.map((sub) => (
                      <div key={sub.id} style={listCardStyle}>
                        <img
                          src={resolveAvatar(
                            sub.subscriber_avatar,
                            sub.subscriber_display_name || sub.subscriber_username,
                            sub.subscriber_user_id || sub.subscriber_username
                          )}
                          onError={(e) =>
                            handleAvatarError(
                              e,
                              sub.subscriber_display_name || sub.subscriber_username,
                              sub.subscriber_user_id || sub.subscriber_username
                            )
                          }
                          alt=""
                          style={rowAvatarStyle}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {sub.subscriber_display_name || sub.subscriber_username}
                          </div>
                          <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "2px" }}>
                            @{sub.subscriber_username} · Joined{" "}
                            {new Date(sub.created_at).toLocaleDateString()}
                          </div>
                          <div style={{ fontSize: "11.5px", color: "#71717a", marginTop: "2px" }}>
                            {sub.expires_at
                              ? `Renews / expires ${new Date(sub.expires_at).toLocaleDateString()}`
                              : "Lifetime pass"}
                          </div>
                        </div>
                        <span style={activeStatusPillStyle}>Active</span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* SUB-VIEW 2: FAN GIFTS */}
              {activeSubView === "tips" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ fontSize: "13px", color: "#a1a1aa", fontWeight: "600", marginBottom: "4px" }}>
                    Total earned: {tipsTotal.toLocaleString()} Stars ({starsToUsd(tipsTotal)}) · {tipsList.length} {tipsList.length === 1 ? "gift" : "gifts"}
                  </div>

                  {tipsList.length === 0 ? (
                    <div style={emptyCardStyle}>
                      <Gift size={28} strokeWidth={1.8} color="#a1a1aa" />
                      <div style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", marginTop: "12px" }}>
                        No fan gifts yet
                      </div>
                      <p style={{ fontSize: "13px", color: "#a1a1aa", marginTop: "6px", marginBottom: 0, maxWidth: "280px", lineHeight: "1.45" }}>
                        Fans can send collectible Star gifts directly from your profile with personal DM notes.
                      </p>
                    </div>
                  ) : (
                    tipsList.map((t) => (
                      <div key={t.id} style={{ ...listCardStyle, flexDirection: "column", alignItems: "stretch", gap: "10px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                          <img
                            src={resolveAvatar(
                              t.sender_avatar,
                              t.sender_username,
                              t.sender_user_id || t.sender_username
                            )}
                            onError={(e) =>
                              handleAvatarError(
                                e,
                                t.sender_username,
                                t.sender_user_id || t.sender_username
                              )
                            }
                            alt=""
                            style={rowAvatarStyle}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: "14.5px", fontWeight: "700", color: "#f4f4f5", display: "flex", alignItems: "center", gap: "6px" }}>
                              <GiftEmblem giftId={t.gift_id || "rose"} size={18} />
                              <span>@{t.sender_username || "Anonymous"} · {Number(t.quantity || 1) > 1 ? `${t.quantity}x ` : ""}{t.gift_name || "Gift"}</span>
                            </div>
                            <div style={{ fontSize: "12px", color: "#71717a", marginTop: "2px" }}>
                              {new Date(t.created_at).toLocaleString()}
                            </div>
                          </div>
                          <div style={{ fontSize: "15px", fontWeight: "700", color: "#e4e4e7", flexShrink: 0 }}>
                            <StarAmount amount={t.stars_amount ?? t.amount ?? 0} size={13} prefix="+" />
                          </div>
                        </div>
                        {t.message && (
                          <div style={tipMessageBubbleStyle}>"{t.message}"</div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* SUB-VIEW 3: CONTENT PERFORMANCE (Mobile & Desktop Native List Cards) */}
              {activeSubView === "videos" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: "13px", color: "#a1a1aa", fontWeight: "600" }}>
                      {videosList.length} {videosList.length === 1 ? "post" : "posts"} ranked by engagement
                    </span>
                    <button
                      type="button"
                      onClick={() => launchDirectPostUpload("community")}
                      style={inlineActionPillStyle}
                    >
                      + Upload
                    </button>
                  </div>

                  {videosList.length === 0 ? (
                    <div style={emptyCardStyle}>
                      <Film size={30} strokeWidth={2} color="#71717a" />
                      <div style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", marginTop: "12px" }}>
                        No posts yet
                      </div>
                      <p style={{ fontSize: "13px", color: "#a1a1aa", marginTop: "6px", marginBottom: "16px", maxWidth: "280px", lineHeight: "1.45" }}>
                        Publish your first public reel or VIP exclusive drop directly from Studio.
                      </p>
                      <button
                        type="button"
                        onClick={() => launchDirectPostUpload("community")}
                        style={primaryLightBtnStyle}
                      >
                        Upload video
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      {videosList.map((vid) => {
                        const isVipPost = vid.category === "premium" || Boolean(vid.is_premium);
                        return (
                          <div key={vid.id} style={listCardStyle}>
                            <div style={videoBadgeBoxStyle(isVipPost)}>
                              {isVipPost ? (
                                <StarMark size={18} tone="gold" />
                              ) : (
                                <Film size={19} strokeWidth={2} color="#d4d4d8" />
                              )}
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: "14.5px",
                                  fontWeight: "600",
                                  color: "#f4f4f5",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis"
                                }}
                              >
                                {vid.caption || "Untitled Post"}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px", marginTop: "5px" }}>
                                <span style={postCategoryTagStyle(isVipPost)}>
                                  {isVipPost ? "VIP" : (vid.category || "Public")}
                                </span>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "12.5px", color: "#a1a1aa", fontWeight: "600" }}>
                                  <Eye size={13} strokeWidth={2.2} />
                                  {formatCompact(vid.views || 0)}
                                </span>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "12.5px", color: "#a1a1aa", fontWeight: "600" }}>
                                  <Heart size={13} strokeWidth={2.2} />
                                  {formatCompact(vid.likes_count || 0)}
                                </span>
                                <span style={{ fontSize: "12px", color: "#71717a" }}>
                                  {new Date(vid.created_at).toLocaleDateString()}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteVideo(vid)}
                              disabled={deletingMessageId === vid.message_id}
                              style={{
                                backgroundColor: "#16181e",
                                border: "none",
                                color: "#a1a1aa",
                                width: "36px",
                                height: "36px",
                                borderRadius: "50%",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: "pointer",
                                flexShrink: 0,
                                transition: "background-color 0.18s ease"
                              }}
                              title="Delete post"
                              aria-label="Delete post"
                            >
                              {deletingMessageId === vid.message_id ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <Trash2 size={15} strokeWidth={2.2} />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* SUB-VIEW 3B: STORIES & HIGHLIGHTS MANAGER */}
              {activeSubView === "stories" && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "20px",
                    animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
                  }}
                >
                  {/* Active 24h Stories */}
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                      <span style={{ fontSize: "12.5px", color: "#9ca3af", fontWeight: "600", letterSpacing: "0.01em" }}>
                        Active 24h Stories ({storyManageData.active_stories.length})
                      </span>
                      <button
                        type="button"
                        className="nhm-tactile"
                        onClick={launchDirectStoryUpload}
                        style={inlineActionPillStyle}
                      >
                        + Post Story
                      </button>
                    </div>

                    {storyManageLoading && storyManageData.active_stories.length === 0 ? (
                      <div style={emptyCardStyle}>
                        <Loader2 size={22} className="nhm-spin" color="#9ca3af" />
                      </div>
                    ) : storyManageData.active_stories.length === 0 ? (
                      <div style={emptyCardStyle}>
                        <Camera size={28} strokeWidth={1.7} color="#71717a" />
                        <div style={{ fontSize: "15px", fontWeight: "700", color: "#f3f4f6", marginTop: "10px" }}>
                          No live stories right now
                        </div>
                        <p style={{ fontSize: "12.5px", color: "#9ca3af", marginTop: "5px", marginBottom: "14px", maxWidth: "280px", lineHeight: "1.48" }}>
                          Post a quick photo or clip up to 90s to appear on the Explore stories bar for 24 hours.
                        </p>
                        <button
                          type="button"
                          className="nhm-tactile"
                          onClick={launchDirectStoryUpload}
                          style={primaryLightBtnStyle}
                        >
                          Post 24h Story
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        {storyManageData.active_stories.map((st) => {
                          const hrsLeft = st.expires_at
                            ? Math.max(1, Math.ceil((new Date(st.expires_at).getTime() - Date.now()) / 3600000))
                            : 24;
                          return (
                            <div
                              key={st.id}
                              className="nhm-tactile"
                              style={{ ...listCardStyle, cursor: "pointer" }}
                              onClick={() =>
                                window.dispatchEvent(
                                  new CustomEvent("openStoryPlayer", {
                                    detail: {
                                      stories: storyManageData.active_stories,
                                      story: st,
                                      creator
                                    }
                                  })
                                )
                              }
                            >
                              <img
                                src={st.thumbnail_url || "/assets/default-avatar.png"}
                                alt=""
                                style={{
                                  width: "42px",
                                  height: "58px",
                                  borderRadius: "10px",
                                  objectFit: "cover",
                                  backgroundColor: "#16181e",
                                  flexShrink: 0
                                }}
                              />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: "14px", fontWeight: "600", color: "#f3f4f6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {st.caption || st.sound_title || (st.media_type === "image" ? "Photo Story" : "Video Story")}
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "4px", fontSize: "12px", color: "#9ca3af" }}>
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                    <Eye size={13} /> {st.views_count || 0} views
                                  </span>
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                    <Clock size={12} /> {hrsLeft}h left
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                className="nhm-tactile"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteStudioStory(st);
                                }}
                                disabled={deletingStoryId === st.id}
                                style={{
                                  backgroundColor: "#16181e",
                                  border: "none",
                                  color: "#fca5a5",
                                  width: "34px",
                                  height: "34px",
                                  borderRadius: "50%",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  cursor: "pointer",
                                  flexShrink: 0
                                }}
                                title="Delete story"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Permanent Profile Highlights */}
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                      <span style={{ fontSize: "12.5px", color: "#9ca3af", fontWeight: "600", letterSpacing: "0.01em" }}>
                        Profile Highlights ({storyManageData.highlights.length})
                      </span>
                      <button
                        type="button"
                        className="nhm-tactile"
                        onClick={() => {
                          setEditingHighlight(null);
                          setShowHighlightArchive(true);
                        }}
                        style={inlineActionPillStyle}
                      >
                        + New Highlight
                      </button>
                    </div>

                    {storyManageData.highlights.length === 0 ? (
                      <div style={{ ...emptyCardStyle, padding: "24px 16px" }}>
                        <Sparkles size={26} strokeWidth={1.7} color="#71717a" />
                        <div style={{ fontSize: "14.5px", fontWeight: "700", color: "#f3f4f6", marginTop: "8px" }}>
                          No curated Highlights yet
                        </div>
                        <p style={{ fontSize: "12.5px", color: "#9ca3af", marginTop: "4px", marginBottom: "12px", maxWidth: "280px", lineHeight: "1.45" }}>
                          Keep your best stories permanently pinned at the top of your profile ({storyManageData.archived_count} saved in archive).
                        </p>
                        <button
                          type="button"
                          className="nhm-tactile"
                          onClick={() => {
                            setEditingHighlight(null);
                            setShowHighlightArchive(true);
                          }}
                          style={primaryLightBtnStyle}
                        >
                          Curate Highlight
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        {storyManageData.highlights.map((hl) => (
                          <div
                            key={hl.id}
                            className="nhm-tactile"
                            style={{ ...listCardStyle, cursor: "pointer" }}
                            onClick={() =>
                              window.dispatchEvent(
                                new CustomEvent("openStoryPlayer", {
                                  detail: { stories: hl.stories || [], creator }
                                })
                              )
                            }
                          >
                            <img
                              src={hl.cover_url || hl.stories?.[0]?.thumbnail_url || "/assets/default-avatar.png"}
                              alt=""
                              style={{
                                width: "44px",
                                height: "44px",
                                borderRadius: "50%",
                                objectFit: "cover",
                                border: "1.5px solid rgba(255,255,255,0.12)",
                                backgroundColor: "#16181e",
                                flexShrink: 0
                              }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: "14.5px", fontWeight: "700", color: "#f3f4f6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {hl.title}
                              </div>
                              <div style={{ fontSize: "12px", color: "#9ca3af", marginTop: "2px" }}>
                                {hl.story_count || hl.stories?.length || 0} {(hl.story_count || hl.stories?.length || 0) === 1 ? "slide" : "slides"}
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                              <button
                                type="button"
                                className="nhm-tactile"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingHighlight(hl);
                                  setShowHighlightArchive(true);
                                }}
                                style={{
                                  backgroundColor: "#16181e",
                                  border: "none",
                                  color: "#e5e7eb",
                                  width: "34px",
                                  height: "34px",
                                  borderRadius: "50%",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  cursor: "pointer"
                                }}
                                title="Edit highlight"
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                className="nhm-tactile"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteStudioHighlight(hl);
                                }}
                                style={{
                                  backgroundColor: "#16181e",
                                  border: "none",
                                  color: "#fca5a5",
                                  width: "34px",
                                  height: "34px",
                                  borderRadius: "50%",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  cursor: "pointer"
                                }}
                                title="Delete highlight"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-VIEW 4: MONETIZATION & PRICING SETTINGS */}
              {activeSubView === "pricing" && (
                <form onSubmit={handleSaveSettings} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  {settingsSuccess && (
                    <div style={successBannerStyle}>
                      <CheckCircle2 size={17} color="#10b981" />
                      <span>Creator settings updated!</span>
                    </div>
                  )}

                  {error && <div style={errorBannerStyle}>{error}</div>}

                  <div style={formCardStyle}>
                    <label style={fieldLabelStyle}>Monthly VIP price (Stars · 100 Stars = $1)</label>
                    <div style={{ position: "relative", marginTop: "8px" }}>
                      <span style={{ ...priceSymbolStyle, display: "inline-flex", alignItems: "center" }}>
                        <StarMark size={14} />
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        style={{ ...inputStyle, paddingLeft: "36px" }}
                        placeholder="0"
                      />
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "10px" }}>
                      {CREATOR_STAR_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setEditPrice(preset)}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "9999px",
                            border: "none",
                            backgroundColor: Number(editPrice) === preset ? "#f3f4f6" : "#16181e",
                            color: Number(editPrice) === preset ? "#0a0b0d" : "#d4d4d8",
                            fontSize: "12px",
                            fontWeight: "700",
                            cursor: "pointer"
                          }}
                        >
                          <StarAmount amount={preset} size={11} tone={Number(editPrice) === preset ? "mono" : "muted"} />
                        </button>
                      ))}
                    </div>
                    <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "8px", lineHeight: "1.4" }}>
                      {Number(editPrice) > 0
                        ? (Number(editPrice) < MIN_CREATOR_SUB_STARS || Number(editPrice) > MAX_CREATOR_SUB_STARS
                            ? `Paid VIP rate must be between ${MIN_CREATOR_SUB_STARS.toLocaleString()} and ${MAX_CREATOR_SUB_STARS.toLocaleString()} Stars/month (or 0 for Free).`
                            : `Fans spend ${Number(editPrice).toLocaleString()} Stars/month (${starsToUsd(editPrice)} USD) for unlimited VIP drops · Single-clip PPV unlock: ${getPremiumVideoUnlockStars(editPrice)} Stars.`)
                        : "Set to 0 for free access, or choose a monthly Star tier (500–10,000 Stars)."}
                    </div>
                  </div>

                  <div style={formCardStyle}>
                    <label style={fieldLabelStyle}>Display name</label>
                    <input
                      type="text"
                      maxLength={60}
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      style={{ ...inputStyle, marginTop: "8px" }}
                      placeholder="Your creator name"
                    />
                  </div>

                  <div style={formCardStyle}>
                    <label style={fieldLabelStyle}>Category</label>
                    <NativeSelectSheet
                      title="Creator category"
                      value={editCategory}
                      onChange={setEditCategory}
                      options={[
                        { value: "Creator", label: "General Creator" },
                        { value: "Model", label: "Model & Visuals" },
                        { value: "Influencer", label: "Influencer" },
                        { value: "Dancer", label: "Dancer" },
                        { value: "Fitness", label: "Fitness & Wellness" },
                        { value: "Blogger", label: "Blogger / Vlogger" },
                        { value: "Musician", label: "Musician / Artist" }
                      ]}
                      triggerStyle={{ ...inputStyle, marginTop: "8px" }}
                    />
                  </div>

                  <div style={formCardStyle}>
                    <label style={fieldLabelStyle}>Bio</label>
                    <textarea
                      rows={3}
                      maxLength={300}
                      value={editBio}
                      onChange={(e) => setEditBio(e.target.value)}
                      style={{ ...textareaStyle, marginTop: "8px" }}
                      placeholder="Describe what VIP subscribers receive..."
                    />
                  </div>

                  <button type="submit" className="nhm-tactile" disabled={savingSettings} style={primarySaveBtnStyle}>
                    {savingSettings ? "Saving..." : "Save changes"}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* DELETE CONFIRMATION BOTTOM SHEET (Calm Obsidian Drawer) */}
      {confirmDeleteVideo && (
        <div
          style={{ ...sheetOverlayStyle, zIndex: resolvedZIndex + 2 }}
          onClick={() => !deletingMessageId && setConfirmDeleteVideo(null)}
        >
          <div style={sheetCardStyle} onClick={(e) => e.stopPropagation()}>
            <div style={dragHandleWrapper}>
              <div style={dragHandlePill} />
            </div>
            <h3 style={{ margin: "0 0 8px 0", fontSize: "17.5px", fontWeight: "700", color: "#f4f4f5", letterSpacing: "-0.015em" }}>
              Delete this post?
            </h3>
            <p style={{ margin: "0 0 20px 0", fontSize: "13px", color: "#a1a1aa", lineHeight: "1.48" }}>
              "{confirmDeleteVideo.caption || "Untitled Post"}" will be permanently removed from your profile and feed.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <button
                type="button"
                className="nhm-tactile"
                disabled={Boolean(deletingMessageId)}
                onClick={handleConfirmDeleteVideo}
                style={{
                  width: "100%",
                  padding: "13px 18px",
                  borderRadius: "9999px",
                  border: "none",
                  backgroundColor: "rgba(239, 68, 68, 0.16)",
                  color: "#fca5a5",
                  fontWeight: "700",
                  fontSize: "14px",
                  cursor: "pointer",
                  opacity: deletingMessageId ? 0.6 : 1,
                  transition: "background-color 0.18s ease"
                }}
              >
                {deletingMessageId ? "Deleting..." : "Delete post"}
              </button>
              <button
                type="button"
                className="nhm-tactile"
                disabled={Boolean(deletingMessageId)}
                onClick={() => setConfirmDeleteVideo(null)}
                style={{
                  width: "100%",
                  padding: "13px 18px",
                  borderRadius: "9999px",
                  border: "none",
                  backgroundColor: "#16181e",
                  color: "#f4f4f5",
                  fontWeight: "600",
                  fontSize: "14px",
                  cursor: "pointer",
                  transition: "background-color 0.18s ease"
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Creator Video Upload Modal */}
      {showUploadModal && (
        <CreatorUploadModal
          isOpen={showUploadModal}
          onClose={() => {
            setShowUploadModal(false);
            setPendingUploadFile(null);
          }}
          onSuccess={(newVideo) => {
            fetchStudioInsights();
            if (newVideo) {
              window.dispatchEvent(new CustomEvent("creatorVideoUploaded", { detail: newVideo }));
            }
          }}
          defaultCategory={uploadDefaultCategory}
          user={creator}
          targetUserId={targetUserId}
          onUpdateUser={onUpdateUser}
          zIndex={resolvedZIndex + 4}
          initialFile={pendingUploadFile}
        />
      )}

      {/* Creator 24h Story Composer Modal */}
      {showStoryComposer && (
        <StoryComposerModal
          isOpen={showStoryComposer}
          onClose={() => {
            setShowStoryComposer(false);
            setPendingStoryFile(null);
          }}
          user={creator}
          targetUserId={targetUserId}
          onSuccess={() => fetchStoryManage()}
          initialFile={pendingStoryFile}
        />
      )}

      {/* Creator Story Highlight Archive / Editor Modal */}
      {showHighlightArchive && (
        <StoryArchiveModal
          isOpen={showHighlightArchive}
          onClose={() => {
            setShowHighlightArchive(false);
            setEditingHighlight(null);
          }}
          username={data?.creator?.username || user?.username}
          user={creator}
          targetUserId={targetUserId}
          editingHighlight={editingHighlight}
          onPostStory={launchDirectStoryUpload}
          onHighlightCreated={() => fetchStoryManage()}
          onHighlightUpdated={() => fetchStoryManage()}
        />
      )}

      <style>{`
        @keyframes studioFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes studioPushIn {
          from { opacity: 0; transform: translateX(18px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes studioSheetUp {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
      `}</style>
    </div>,
    document.body
  );
}

// SUB-COMPONENT: Bold Instagram Menu Row
const StudioMenuRow = ({
  icon: Icon,
  label,
  value = "",
  valueColor = "#a1a1aa",
  onClick
}) => (
  <div
    style={menuRowStyle}
    onClick={onClick}
    role="button"
    tabIndex={0}
    onMouseEnter={(e) =>
      (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.04)")
    }
    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
  >
    <Icon size={22} strokeWidth={2.25} color="#f4f4f5" />
    <span style={menuRowLabelStyle}>{label}</span>
    {value ? (
      <span style={{ fontSize: "13.5px", fontWeight: "600", color: valueColor, marginRight: "8px" }}>
        {value}
      </span>
    ) : null}
    <ChevronRight size={18} strokeWidth={2.2} color="#71717a" />
  </div>
);

// STYLES (Calm Fluid Obsidian Hierarchy)
const fullscreenContainerStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 100003,
  backgroundColor: "#0a0b0d",
  color: "#f4f4f5",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  animation: "nhmCommentFadeIn 0.2s ease-out"
};

const navBarStyle = {
  height: "54px",
  padding: "0 14px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  backgroundColor: "rgba(10, 11, 13, 0.88)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  flexShrink: 0,
  gap: "10px"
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
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  marginLeft: "-6px",
  borderRadius: "9999px",
  outline: "none",
  touchAction: "manipulation"
};

const headerTitleStyle = {
  margin: 0,
  fontSize: "17px",
  fontWeight: "700",
  letterSpacing: "-0.02em",
  color: "#f4f4f5",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis"
};

const headerActionPillStyle = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "8px 14px",
  fontSize: "12.5px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const headerIconCircleStyle = {
  width: "38px",
  height: "38px",
  borderRadius: "50%",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "background-color 0.18s ease"
};

const scrollAreaStyle = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  overscrollBehavior: "contain",
  overscrollBehaviorY: "contain",
  WebkitOverflowScrolling: "touch",
  touchAction: "pan-y",
  display: "flex",
  flexDirection: "column"
};

const innerWrapperStyle = {
  width: "100%",
  maxWidth: "560px",
  margin: "0 auto",
  boxSizing: "border-box",
  paddingBottom: "48px"
};

const creatorIdentityRowStyle = {
  display: "flex",
  alignItems: "center",
  padding: "10px 18px 14px 18px",
  cursor: "pointer"
};

const identityAvatarStyle = {
  width: "46px",
  height: "46px",
  borderRadius: "50%",
  objectFit: "cover",
  backgroundColor: "#16181e",
  flexShrink: 0
};

const rateChipStyle = {
  padding: "6px 12px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  color: "#f4f4f5",
  fontSize: "12px",
  fontWeight: "700",
  flexShrink: 0
};

const insightsCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "16px"
};

const inlineActionPillStyle = {
  padding: "7px 13px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none",
  color: "#f4f4f5",
  fontSize: "12px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background-color 0.18s ease"
};

const insightsGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px"
};

const insightCellStyle = {
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "16px",
  padding: "13px 14px",
  display: "flex",
  flexDirection: "column",
  cursor: "pointer",
  transition: "background-color 0.18s ease"
};

const insightLabelStyle = {
  fontSize: "12px",
  fontWeight: "600",
  color: "#a1a1aa"
};

const insightNumberStyle = {
  fontSize: "20px",
  fontWeight: "800",
  color: "#f4f4f5",
  marginTop: "4px",
  letterSpacing: "-0.02em",
  fontVariantNumeric: "tabular-nums"
};

const insightMetaStyle = {
  fontSize: "11.5px",
  color: "#71717a",
  marginTop: "3px",
  fontWeight: "500"
};

const sectionSpacerStyle = {
  height: "6px",
  backgroundColor: "transparent",
  marginTop: "4px"
};

const sectionHeaderStyle = {
  padding: "12px 18px 6px 18px",
  fontSize: "12.5px",
  fontWeight: "700",
  letterSpacing: "0.02em",
  color: "#71717a"
};

const menuRowStyle = {
  display: "flex",
  alignItems: "center",
  padding: "14px 18px",
  cursor: "pointer",
  borderRadius: "14px",
  transition: "background-color 0.16s ease"
};

const menuRowLabelStyle = {
  flex: 1,
  marginLeft: "16px",
  fontSize: "15px",
  fontWeight: "600",
  color: "#f4f4f5"
};

const activityRowCardStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "12px 14px",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "18px"
};

const listCardStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "13px 14px",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "18px"
};

const rowAvatarStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "50%",
  objectFit: "cover",
  backgroundColor: "#16181e",
  flexShrink: 0
};

const activeStatusPillStyle = {
  backgroundColor: "rgba(16, 185, 129, 0.14)",
  color: "#34d399",
  border: "none",
  borderRadius: "9999px",
  padding: "4px 10px",
  fontSize: "11.5px",
  fontWeight: "700",
  flexShrink: 0
};

const tipMessageBubbleStyle = {
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "14px",
  padding: "10px 12px",
  fontSize: "13px",
  color: "#e4e4e7",
  lineHeight: "1.45"
};

const videoBadgeBoxStyle = (isVip) => ({
  width: "44px",
  height: "44px",
  borderRadius: "14px",
  backgroundColor: isVip ? "rgba(229, 193, 108, 0.14)" : "#16181e",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
});

const postCategoryTagStyle = (isVip) => ({
  backgroundColor: isVip ? "rgba(229, 193, 108, 0.14)" : "#16181e",
  color: isVip ? "#e5c16c" : "#d4d4d8",
  borderRadius: "9999px",
  padding: "2px 9px",
  fontSize: "10.5px",
  fontWeight: "700",
  textTransform: isVip ? "uppercase" : "capitalize"
});

const emptyCardStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  padding: "44px 20px",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px"
};

const primaryLightBtnStyle = {
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "11px 22px",
  fontSize: "13.5px",
  fontWeight: "700",
  cursor: "pointer"
};

const formCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "15px 16px"
};

const fieldLabelStyle = {
  fontSize: "12.5px",
  fontWeight: "600",
  color: "#a1a1aa",
  display: "block"
};

const priceSymbolStyle = {
  position: "absolute",
  left: "14px",
  top: "50%",
  transform: "translateY(-50%)",
  color: "#e5c16c",
  fontWeight: "700",
  fontSize: "15px"
};

const inputStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "14px",
  padding: "12px 14px",
  color: "#f4f4f5",
  fontSize: "14.5px",
  outline: "none",
  boxSizing: "border-box"
};

const textareaStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "14px",
  padding: "12px 14px",
  color: "#f4f4f5",
  fontSize: "14px",
  outline: "none",
  boxSizing: "border-box",
  resize: "none",
  fontFamily: "inherit"
};

const primarySaveBtnStyle = {
  width: "100%",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "14px 20px",
  fontWeight: "700",
  fontSize: "14px",
  cursor: "pointer",
  marginTop: "4px",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const successBannerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  padding: "12px 14px",
  backgroundColor: "rgba(16, 185, 129, 0.12)",
  border: "none",
  borderRadius: "14px",
  color: "#d1fae5",
  fontSize: "13px",
  fontWeight: "600"
};

const errorBannerStyle = {
  padding: "12px 14px",
  backgroundColor: "rgba(239, 68, 68, 0.12)",
  border: "none",
  borderRadius: "14px",
  color: "#fca5a5",
  fontSize: "13px",
  fontWeight: "600"
};

const loaderCenterStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "280px"
};

const errorCenterStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "240px",
  textAlign: "center",
  padding: "24px"
};

const retryBtnStyle = {
  marginTop: "14px",
  padding: "10px 20px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#16181e",
  color: "#f4f4f5",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer"
};

const sheetOverlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.44)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  alignItems: "center",
  zIndex: 100005,
  animation: "nhmCommentFadeIn 0.2s ease-out"
};

const sheetCardStyle = {
  width: "100%",
  maxWidth: "460px",
  backgroundColor: "#0e0f13",
  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "24px 24px 0 0",
  padding: "10px 18px max(24px, env(safe-area-inset-bottom, 24px))",
  textAlign: "center",
  boxSizing: "border-box",
  boxShadow: "0 -14px 44px rgba(0, 0, 0, 0.54)",
  animation: "nhmCommentSheetUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingTop: "2px",
  paddingBottom: "10px"
};

const dragHandlePill = {
  width: "36px",
  height: "4px",
  borderRadius: "2px",
  backgroundColor: "#3e4144"
};
