import React, { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Users,
  DollarSign,
  Heart,
  Eye,
  Film,
  ChevronRight,
  Plus,
  ExternalLink,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Trash2
} from "lucide-react";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { APP_CONFIG } from "../config";
import CreatorUploadModal from "./CreatorUploadModal";
import NativeSelectSheet from "./NativeSelectSheet";
import { showToast } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";

function formatCompact(num) {
  const n = Number(num || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return n.toLocaleString();
}

export default function CreatorStudioModal({ isOpen, onClose, user, onUpdateUser }) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "creatorStudio");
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
  const [uploadDefaultCategory, setUploadDefaultCategory] = useState("community");
  const [confirmDeleteVideo, setConfirmDeleteVideo] = useState(null);
  const [deletingMessageId, setDeletingMessageId] = useState(null);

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

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/studio/insights`, {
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
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setActiveSubView(null);
      setConfirmDeleteVideo(null);
      return;
    }
    fetchStudioInsights();
  }, [isOpen, fetchStudioInsights]);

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

  const mrrValue = Number(stats.estimated_mrr ?? stats.estimated_mrr_ngn ?? 0);
  const tipsTotal = Number(stats.tips_total ?? stats.tips_total_ngn ?? 0);
  const subRevenue = Number(stats.subscription_revenue_usd || 0);
  const monthlyRate = Number(creator.subscription_price || 0);

  const subViewTitles = {
    subscribers: "VIP subscribers",
    tips: "Fan tips and gifts",
    videos: "Content performance",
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
    if (uname) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
      }, 70);
    }
  };

  return createPortal(
    <div style={fullscreenContainerStyle}>
      {/* TOP NAVIGATION HEADER (Instagram Professional Dashboard Style) */}
      <div style={navBarStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0, flex: 1 }}>
          <button onClick={handleBackNavigation} style={navBackBtnStyle} aria-label="Back">
            <ArrowLeft size={26} strokeWidth={2.5} color="#f4f4f5" />
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <h2 style={headerTitleStyle}>
                {activeSubView ? subViewTitles[activeSubView] : "Professional dashboard"}
              </h2>
              {!activeSubView && creator.is_verified && (
                <TwitterVerifiedBadge size={16} style={{ flexShrink: 0 }} />
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => {
              setUploadDefaultCategory("community");
              setShowUploadModal(true);
            }}
            style={headerActionPillStyle}
            title="Upload video or reel"
          >
            <Plus size={18} strokeWidth={2.5} color="#09090b" />
            <span>Create</span>
          </button>

          <button
            type="button"
            onClick={handleOpenPublicProfile}
            style={headerIconCircleStyle}
            title="View public profile"
            aria-label="View public profile"
          >
            <ExternalLink size={18} strokeWidth={2.2} color="#f4f4f5" />
          </button>
        </div>
      </div>

      {/* SCROLLABLE BODY */}
      <div className="custom-scrollbar" style={scrollAreaStyle}>
        <div style={innerWrapperStyle}>
          {loading ? (
            <div style={loaderCenterStyle}>
              <Loader2 size={32} className="animate-spin" color="#e11d48" />
              <span style={{ marginTop: "12px", color: "#a1a1aa", fontSize: "14px", fontWeight: "500" }}>
                Loading insights...
              </span>
            </div>
          ) : error && !data ? (
            <div style={errorCenterStyle}>
              <AlertCircle size={34} color="#f43f5e" />
              <p style={{ color: "#f4f4f5", marginTop: "10px", fontSize: "14.5px", fontWeight: "600" }}>
                {error}
              </p>
              <button onClick={fetchStudioInsights} style={retryBtnStyle}>
                Try again
              </button>
            </div>
          ) : !activeSubView ? (
            /* ==================== MAIN INSTAGRAM DASHBOARD OVERVIEW ==================== */
            <div key="studio-overview" style={{ animation: "studioFadeIn 0.18s ease-out" }}>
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
                  {monthlyRate > 0 ? `$${monthlyRate.toLocaleString()}/mo` : "Free"}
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
                      <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "2px" }}>
                        Revenue & audience overview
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
                      <span style={{ ...insightNumberStyle, color: "#f43f5e" }}>
                        ${mrrValue.toLocaleString()}
                      </span>
                      <span style={insightMetaStyle}>
                        ${subRevenue.toFixed(0)} active subs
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
                        {monthlyRate > 0 ? `$${monthlyRate}/mo pass` : "Free tier"}
                      </span>
                    </div>

                    <div
                      style={insightCellStyle}
                      onClick={() => setActiveSubView("tips")}
                      role="button"
                      tabIndex={0}
                    >
                      <span style={insightLabelStyle}>Fan tips</span>
                      <span style={insightNumberStyle}>
                        ${tipsTotal.toLocaleString()}
                      </span>
                      <span style={insightMetaStyle}>
                        {stats.tips_count || 0} tips sent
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
                icon={DollarSign}
                label="Monetization and VIP pricing"
                value={monthlyRate > 0 ? `$${monthlyRate.toLocaleString()}/mo` : "Free"}
                valueColor={monthlyRate > 0 ? "#f43f5e" : "#a1a1aa"}
                onClick={() => setActiveSubView("pricing")}
              />
              <StudioMenuRow
                icon={Users}
                label="VIP subscribers"
                value={`${stats.active_subscribers || 0} active`}
                onClick={() => setActiveSubView("subscribers")}
              />
              <StudioMenuRow
                icon={Heart}
                label="Fan tips and gifts"
                value={`$${tipsTotal.toLocaleString()}`}
                onClick={() => setActiveSubView("tips")}
              />
              <StudioMenuRow
                icon={Film}
                label="Content performance"
                value={`${stats.posts_count || 0} posts`}
                onClick={() => setActiveSubView("videos")}
              />
              <StudioMenuRow
                icon={Plus}
                label="Upload video or reel"
                onClick={() => {
                  setUploadDefaultCategory("community");
                  setShowUploadModal(true);
                }}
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
                          <div style={{ fontSize: "14px", fontWeight: "700", color: "#f4f4f5" }}>
                            @{t.sender_username || "Anonymous"} tipped you
                          </div>
                          <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {t.message ? `"${t.message}"` : new Date(t.created_at).toLocaleDateString()}
                          </div>
                        </div>
                        <span style={{ fontSize: "14.5px", fontWeight: "800", color: "#f43f5e", flexShrink: 0 }}>
                          +${Number(t.amount || 0).toLocaleString()}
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

              {/* SUB-VIEW 2: FAN TIPS */}
              {activeSubView === "tips" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ fontSize: "13px", color: "#a1a1aa", fontWeight: "600", marginBottom: "4px" }}>
                    Total earned: ${tipsTotal.toLocaleString()} ({tipsList.length} tips)
                  </div>

                  {tipsList.length === 0 ? (
                    <div style={emptyCardStyle}>
                      <Heart size={30} strokeWidth={2} color="#71717a" />
                      <div style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", marginTop: "12px" }}>
                        No fan tips yet
                      </div>
                      <p style={{ fontSize: "13px", color: "#a1a1aa", marginTop: "6px", marginBottom: 0, maxWidth: "280px", lineHeight: "1.45" }}>
                        Fans can send tips directly from your profile with optional support notes.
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
                            <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5" }}>
                              @{t.sender_username || "Anonymous"}
                            </div>
                            <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "2px" }}>
                              {new Date(t.created_at).toLocaleString()}
                            </div>
                          </div>
                          <div style={{ fontSize: "16px", fontWeight: "800", color: "#f43f5e", flexShrink: 0 }}>
                            +${Number(t.amount || 0).toLocaleString()}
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
                      onClick={() => {
                        setUploadDefaultCategory("community");
                        setShowUploadModal(true);
                      }}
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
                        onClick={() => {
                          setUploadDefaultCategory("community");
                          setShowUploadModal(true);
                        }}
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
                              <Film size={20} strokeWidth={2.2} color={isVipPost ? "#f43f5e" : "#f4f4f5"} />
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
                                background: "#27272a",
                                border: "none",
                                color: "#a1a1aa",
                                width: "34px",
                                height: "34px",
                                borderRadius: "50%",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: "pointer",
                                flexShrink: 0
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
                    <label style={fieldLabelStyle}>Monthly VIP price (USD)</label>
                    <div style={{ position: "relative", marginTop: "8px" }}>
                      <span style={priceSymbolStyle}>$</span>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        style={{ ...inputStyle, paddingLeft: "34px" }}
                        placeholder="0"
                      />
                    </div>
                    <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "6px", lineHeight: "1.4" }}>
                      Set to 0 for free access, or set a monthly USD rate for crypto VIP unlock.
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

                  <button type="submit" disabled={savingSettings} style={primarySaveBtnStyle}>
                    {savingSettings ? "Saving..." : "Save changes"}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* DELETE CONFIRMATION BOTTOM SHEET (Calm Dark Zinc Modal) */}
      {confirmDeleteVideo && (
        <div
          style={sheetOverlayStyle}
          onClick={() => !deletingMessageId && setConfirmDeleteVideo(null)}
        >
          <div style={sheetCardStyle} onClick={(e) => e.stopPropagation()}>
            <div style={dragHandleWrapper}>
              <div style={dragHandlePill} />
            </div>
            <h3 style={{ margin: "0 0 8px 0", fontSize: "18px", fontWeight: "800", color: "#f4f4f5" }}>
              Delete this post?
            </h3>
            <p style={{ margin: "0 0 20px 0", fontSize: "13.5px", color: "#a1a1aa", lineHeight: "1.45" }}>
              "{confirmDeleteVideo.caption || "Untitled Post"}" will be permanently removed from your profile and feed.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <button
                type="button"
                disabled={Boolean(deletingMessageId)}
                onClick={handleConfirmDeleteVideo}
                style={{
                  width: "100%",
                  padding: "13px",
                  borderRadius: "9999px",
                  border: "none",
                  backgroundColor: "#e11d48",
                  color: "#ffffff",
                  fontWeight: "800",
                  fontSize: "15px",
                  cursor: "pointer",
                  opacity: deletingMessageId ? 0.6 : 1
                }}
              >
                {deletingMessageId ? "Deleting..." : "Delete post"}
              </button>
              <button
                type="button"
                disabled={Boolean(deletingMessageId)}
                onClick={() => setConfirmDeleteVideo(null)}
                style={{
                  width: "100%",
                  padding: "13px",
                  borderRadius: "9999px",
                  border: "none",
                  backgroundColor: "#27272a",
                  color: "#f4f4f5",
                  fontWeight: "700",
                  fontSize: "15px",
                  cursor: "pointer"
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
          onClose={() => setShowUploadModal(false)}
          onSuccess={(newVideo) => {
            fetchStudioInsights();
            if (newVideo) {
              window.dispatchEvent(new CustomEvent("creatorVideoUploaded", { detail: newVideo }));
            }
          }}
          defaultCategory={uploadDefaultCategory}
          user={user}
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

// STYLES (Calm Black #09090b / Elevated #18181b / Surface #27272a / Accent #e11d48)
const fullscreenContainerStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 100003,
  backgroundColor: "#09090b",
  color: "#f4f4f5",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  animation: "studioFadeIn 0.16s ease-out"
};

const navBarStyle = {
  height: "54px",
  padding: "0 16px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  backgroundColor: "#09090b",
  flexShrink: 0,
  gap: "10px"
};

const navBackBtnStyle = {
  background: "none",
  border: "none",
  color: "#f4f4f5",
  cursor: "pointer",
  minWidth: "42px",
  minHeight: "42px",
  width: "42px",
  height: "42px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  marginLeft: "-10px",
  outline: "none",
  touchAction: "manipulation"
};

const headerTitleStyle = {
  margin: 0,
  fontSize: "19.5px",
  fontWeight: "800",
  letterSpacing: "-0.35px",
  color: "#f4f4f5",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis"
};

const headerActionPillStyle = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  backgroundColor: "#e4e4e7",
  color: "#09090b",
  border: "none",
  borderRadius: "18px",
  padding: "7px 13px",
  fontSize: "13px",
  fontWeight: "800",
  cursor: "pointer"
};

const headerIconCircleStyle = {
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  backgroundColor: "#27272a",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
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
  maxWidth: "600px",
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
  backgroundColor: "#27272a",
  flexShrink: 0
};

const rateChipStyle = {
  padding: "5px 12px",
  borderRadius: "14px",
  backgroundColor: "#27272a",
  color: "#f4f4f5",
  fontSize: "12.5px",
  fontWeight: "700",
  flexShrink: 0
};

const insightsCardStyle = {
  backgroundColor: "#18181b",
  borderRadius: "18px",
  padding: "16px"
};

const inlineActionPillStyle = {
  padding: "6px 12px",
  borderRadius: "14px",
  backgroundColor: "#27272a",
  border: "none",
  color: "#f4f4f5",
  fontSize: "12.5px",
  fontWeight: "700",
  cursor: "pointer"
};

const insightsGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px"
};

const insightCellStyle = {
  backgroundColor: "#27272a",
  borderRadius: "14px",
  padding: "13px 14px",
  display: "flex",
  flexDirection: "column",
  cursor: "pointer"
};

const insightLabelStyle = {
  fontSize: "12.5px",
  fontWeight: "600",
  color: "#a1a1aa"
};

const insightNumberStyle = {
  fontSize: "21px",
  fontWeight: "800",
  color: "#f4f4f5",
  marginTop: "4px",
  letterSpacing: "-0.3px"
};

const insightMetaStyle = {
  fontSize: "11.5px",
  color: "#71717a",
  marginTop: "3px",
  fontWeight: "500"
};

const sectionSpacerStyle = {
  height: "6px",
  backgroundColor: "#141417",
  marginTop: "6px"
};

const sectionHeaderStyle = {
  padding: "14px 18px 6px 18px",
  fontSize: "13.5px",
  fontWeight: "700",
  color: "#a1a1aa"
};

const menuRowStyle = {
  display: "flex",
  alignItems: "center",
  padding: "14px 18px",
  cursor: "pointer",
  transition: "background-color 0.15s ease"
};

const menuRowLabelStyle = {
  flex: 1,
  marginLeft: "16px",
  fontSize: "15.5px",
  fontWeight: "600",
  color: "#f4f4f5"
};

const activityRowCardStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "12px 14px",
  backgroundColor: "#18181b",
  borderRadius: "14px"
};

const listCardStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "13px 14px",
  backgroundColor: "#18181b",
  borderRadius: "16px"
};

const rowAvatarStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "50%",
  objectFit: "cover",
  backgroundColor: "#27272a",
  flexShrink: 0
};

const activeStatusPillStyle = {
  backgroundColor: "rgba(225, 29, 72, 0.14)",
  color: "#f43f5e",
  borderRadius: "12px",
  padding: "4px 10px",
  fontSize: "12px",
  fontWeight: "700",
  flexShrink: 0
};

const tipMessageBubbleStyle = {
  backgroundColor: "#27272a",
  borderRadius: "12px",
  padding: "10px 12px",
  fontSize: "13px",
  color: "#e4e4e7",
  lineHeight: "1.4"
};

const videoBadgeBoxStyle = (isVip) => ({
  width: "44px",
  height: "44px",
  borderRadius: "12px",
  backgroundColor: isVip ? "rgba(225, 29, 72, 0.14)" : "#27272a",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
});

const postCategoryTagStyle = (isVip) => ({
  backgroundColor: isVip ? "rgba(225, 29, 72, 0.14)" : "#27272a",
  color: isVip ? "#f43f5e" : "#d4d4d8",
  borderRadius: "8px",
  padding: "2px 8px",
  fontSize: "11px",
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
  backgroundColor: "#18181b",
  borderRadius: "18px"
};

const primaryLightBtnStyle = {
  backgroundColor: "#e4e4e7",
  color: "#09090b",
  border: "none",
  borderRadius: "18px",
  padding: "10px 20px",
  fontSize: "14px",
  fontWeight: "800",
  cursor: "pointer"
};

const formCardStyle = {
  backgroundColor: "#18181b",
  borderRadius: "16px",
  padding: "14px 16px"
};

const fieldLabelStyle = {
  fontSize: "13.5px",
  fontWeight: "700",
  color: "#f4f4f5",
  display: "block"
};

const priceSymbolStyle = {
  position: "absolute",
  left: "14px",
  top: "50%",
  transform: "translateY(-50%)",
  color: "#a1a1aa",
  fontWeight: "700",
  fontSize: "15px"
};

const inputStyle = {
  width: "100%",
  backgroundColor: "#27272a",
  border: "1px solid rgba(255, 255, 255, 0.06)",
  borderRadius: "12px",
  padding: "11px 14px",
  color: "#f4f4f5",
  fontSize: "14.5px",
  outline: "none",
  boxSizing: "border-box"
};

const textareaStyle = {
  width: "100%",
  backgroundColor: "#27272a",
  border: "1px solid rgba(255, 255, 255, 0.06)",
  borderRadius: "12px",
  padding: "11px 14px",
  color: "#f4f4f5",
  fontSize: "14px",
  outline: "none",
  boxSizing: "border-box",
  resize: "none",
  fontFamily: "inherit"
};

const primarySaveBtnStyle = {
  width: "100%",
  backgroundColor: "#e4e4e7",
  color: "#09090b",
  border: "none",
  borderRadius: "18px",
  padding: "13px",
  fontWeight: "800",
  fontSize: "15px",
  cursor: "pointer",
  marginTop: "4px"
};

const successBannerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  padding: "12px 14px",
  backgroundColor: "rgba(16, 185, 129, 0.14)",
  borderRadius: "14px",
  color: "#f4f4f5",
  fontSize: "13.5px",
  fontWeight: "600"
};

const errorBannerStyle = {
  padding: "12px 14px",
  backgroundColor: "rgba(225, 29, 72, 0.14)",
  borderRadius: "14px",
  color: "#f43f5e",
  fontSize: "13.5px",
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
  padding: "9px 18px",
  borderRadius: "16px",
  border: "none",
  backgroundColor: "#27272a",
  color: "#f4f4f5",
  fontSize: "13.5px",
  fontWeight: "700",
  cursor: "pointer"
};

const sheetOverlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.72)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  alignItems: "center",
  zIndex: 100005,
  animation: "studioFadeIn 0.18s ease"
};

const sheetCardStyle = {
  width: "100%",
  maxWidth: "460px",
  backgroundColor: "#18181b",
  borderRadius: "24px 24px 0 0",
  padding: "10px 18px max(24px, env(safe-area-inset-bottom, 24px))",
  textAlign: "center",
  boxSizing: "border-box",
  boxShadow: "0 -10px 40px rgba(0, 0, 0, 0.85)",
  animation: "studioSheetUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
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
