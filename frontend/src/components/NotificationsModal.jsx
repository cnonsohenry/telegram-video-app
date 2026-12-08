import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Bell, Heart, MessageCircle, Sparkles, UserPlus, Film, CheckCheck, Loader2, Repeat2, Gift, Star, ShieldCheck, AlertCircle } from "lucide-react";
import { APP_CONFIG } from "../config";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { formatTwitterDate } from "../utils/date";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";

export default function NotificationsModal({
  isOpen,
  onClose,
  zIndex = 1000180
}) {
  const handleSafeClose = useModalHistory(Boolean(isOpen), onClose, "notificationsModal");
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const listRef = useRef(null);
  useSmoothWheelScroll(listRef, { enabled: isDesktop });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [filter, setFilter] = useState("all");
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchNotifications = useCallback(async (selectedFilter = filter) => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/notifications?filter=${encodeURIComponent(selectedFilter)}&limit=40`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        const count = Number(data.unread_count || 0);
        setUnreadCount(count);
        window.__unreadNotificationsCount = count;
        window.dispatchEvent(new CustomEvent("notificationsUnreadChanged", { detail: { unreadCount: count } }));
      }
    } catch { /* ignore */ } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    if (isOpen) {
      fetchNotifications(filter);
    }
  }, [isOpen, filter, fetchNotifications]);

  const handleMarkAllRead = async () => {
    const token = localStorage.getItem("token");
    if (!token) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
    window.__unreadNotificationsCount = 0;
    window.dispatchEvent(new CustomEvent("notificationsUnreadChanged", { detail: { unreadCount: 0 } }));
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({})
      });
    } catch { /* ignore */ }
  };

  const handleNotificationTap = async (notif) => {
    const token = localStorage.getItem("token");
    if (!notif.is_read && token) {
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n)));
      fetch(`${APP_CONFIG.apiUrl}/api/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: notif.id })
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && d.unread_count !== undefined) {
            window.__unreadNotificationsCount = d.unread_count;
            window.dispatchEvent(
              new CustomEvent("notificationsUnreadChanged", { detail: { unreadCount: d.unread_count } })
            );
          }
        })
        .catch(() => {});
    }

    handleSafeClose();
    if (notif.type === "system_alert") {
      window.dispatchEvent(new CustomEvent("navigateToTab", { detail: { tab: "admin", adminTab: "support" } }));
    } else if (
      ["new_drop", "like", "repost", "comment", "comment_reply"].includes(notif.type) &&
      notif.entity_id
    ) {
      window.dispatchEvent(
        new CustomEvent("openSharedVideo", { detail: { message_id: notif.entity_id } })
      );
    } else if (notif.creator_username || notif.actor_username) {
      window.dispatchEvent(
        new CustomEvent("openCreatorProfile", { detail: notif.creator_username || notif.actor_username })
      );
    }
  };

  const renderTypeIcon = (type) => {
    switch (type) {
      case "like":
        return <Heart size={12} strokeWidth={1.8} color="#fb7185" fill="#fb7185" />;
      case "repost":
        return <Repeat2 size={12} strokeWidth={1.8} color="#34d399" />;
      case "comment":
      case "comment_reply":
        return <MessageCircle size={12} strokeWidth={1.85} color="#d1d5db" />;
      case "subscribe":
        return <Sparkles size={12} strokeWidth={1.85} color="#f3f4f6" />;
      case "gift":
      case "tip":
        return <Gift size={12} strokeWidth={1.85} color="#fda4af" />;
      case "star_topup":
        return <Star size={12} strokeWidth={1.85} color="#f3f4f6" fill="#f3f4f6" />;
      case "follow":
        return <UserPlus size={12} strokeWidth={1.85} color="#d1d5db" />;
      case "kyc_approved":
        return <ShieldCheck size={12} strokeWidth={1.85} color="#34d399" />;
      case "kyc_rejected":
        return <AlertCircle size={12} strokeWidth={1.85} color="#fb7185" />;
      case "system_alert":
        return <AlertCircle size={12} strokeWidth={1.85} color="#fbbf24" />;
      case "feedback_update":
        return <CheckCheck size={12} strokeWidth={1.85} color="#34d399" />;
      default:
        return <Film size={12} strokeWidth={1.85} color="#f4f4f5" />;
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex,
        backgroundColor: "#0a0b0d",
        color: "#f4f4f5",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden"
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          width: "100%",
          maxWidth: "600px",
          margin: "0 auto",
          padding: "10px 14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "none",
          boxSizing: "border-box",
          flexShrink: 0
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Back"
            style={{
              background: "none",
              border: "none",
              color: "#f4f4f5",
              width: "48px",
              height: "48px",
              marginLeft: "-8px",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <ArrowLeft size={24} strokeWidth={2.1} />
          </button>
          <span style={{
            fontFamily: "inherit",
            fontSize: "19px",
            fontWeight: "700",
            letterSpacing: "-0.02em",
            color: "#f4f4f5"
          }}>
            Notifications
          </span>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            style={{
              background: "#16181e",
              color: "#f4f4f5",
              border: "none",
              borderRadius: "9999px",
              padding: "7px 14px",
              fontSize: "12px",
              fontWeight: "600",
              display: "flex",
              alignItems: "center",
              gap: "5px",
              cursor: "pointer"
            }}
          >
            <CheckCheck size={14} strokeWidth={1.8} />
            <span>Mark read</span>
          </button>
        )}
      </div>

      {/* Filter Pills */}
      <div
        style={{
          width: "100%",
          maxWidth: "600px",
          margin: "0 auto",
          padding: "10px 14px",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          overflowX: "auto",
          boxSizing: "border-box",
          flexShrink: 0
        }}
      >
        {[
          { key: "all", label: "All" },
          { key: "drops", label: "New Drops" },
          { key: "interactions", label: "Activity" },
          { key: "vip", label: "VIP & Gifts" }
        ].map((item) => {
          const active = filter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              style={{
                padding: "7px 14px",
                borderRadius: "9999px",
                fontSize: "12.5px",
                fontWeight: active ? "700" : "500",
                background: active ? "#f3f4f6" : "#16181e",
                color: active ? "#0a0b0d" : "#9ca3af",
                border: "none",
                cursor: "pointer",
                whiteSpace: "nowrap"
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Notifications List */}
      <div
        ref={listRef}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          WebkitOverflowScrolling: "touch",
          overscrollBehaviorY: "contain",
          width: "100%",
          maxWidth: "600px",
          margin: "0 auto",
          paddingBottom: "40px"
        }}
      >
        {loading ? (
          <div style={{ padding: "50px 0", display: "flex", justifyContent: "center", color: "#d1d5db" }}>
            <Loader2 className="animate-spin" size={24} />
          </div>
        ) : notifications.length === 0 ? (
          <div style={{ textAlign: "center", padding: "64px 24px", color: "#9ca3af" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                backgroundColor: "#16181e",
                border: "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 14px auto"
              }}
            >
              <Bell size={22} strokeWidth={1.6} color="#9ca3af" />
            </div>
            <div style={{
              fontFamily: "inherit",
              fontSize: "18px",
              fontWeight: "700",
              letterSpacing: "-0.02em",
              color: "#f4f4f5"
            }}>
              No notifications yet
            </div>
            <p style={{ margin: "6px 0 0 0", fontSize: "13px", lineHeight: "1.45" }}>
              Follow creators to get alerted when they post new drops or reply to you.
            </p>
          </div>
        ) : (
          notifications.map((n) => {
            const actorName = n.actor_display_name || n.actor_username || n.creator_username || "Member";
            return (
              <div
                key={n.id}
                onClick={() => handleNotificationTap(n)}
                role="button"
                tabIndex={0}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "13px 16px",
                  borderRadius: "16px",
                  margin: "2px 10px",
                  backgroundColor: n.is_read ? "transparent" : "#111215",
                  borderBottom: "none",
                  cursor: "pointer"
                }}
              >
                <div style={{ position: "relative", flexShrink: 0 }}>
                  {n.type === "kyc_approved" || n.type === "kyc_rejected" ? (
                    <div
                      style={{
                        width: "44px",
                        height: "44px",
                        borderRadius: "50%",
                        backgroundColor: n.type === "kyc_approved" ? "rgba(16, 185, 129, 0.14)" : "rgba(244, 63, 94, 0.14)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      {n.type === "kyc_approved" ? (
                        <ShieldCheck size={20} color="#34d399" />
                      ) : (
                        <AlertCircle size={20} color="#fb7185" />
                      )}
                    </div>
                  ) : (
                    <img
                      src={resolveAvatar(n.actor_avatar_url, actorName, n.actor_id || actorName)}
                      onError={(e) => handleAvatarError(e, actorName, n.actor_id || actorName)}
                      alt=""
                      style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover" }}
                    />
                  )}
                  <div
                    style={{
                      position: "absolute",
                      right: "-2px",
                      bottom: "-2px",
                      width: "20px",
                      height: "20px",
                      borderRadius: "50%",
                      backgroundColor: "#16181e",
                      border: "2px solid #0a0b0d",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center"
                    }}
                  >
                    {renderTypeIcon(n.type)}
                  </div>
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "13.5px", fontWeight: n.is_read ? "500" : "600", color: "#f4f4f5" }}>
                      {n.title}
                    </span>
                    {n.actor_is_verified && <TwitterVerifiedBadge size={13} />}
                  </div>
                  {n.body && (
                    <div
                      style={{
                        fontSize: "12.5px",
                        color: "#9ca3af",
                        marginTop: "2px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap"
                      }}
                    >
                      {n.body}
                    </div>
                  )}
                  <div style={{ fontSize: "11px", color: "#71717a", marginTop: "3px" }}>
                    {formatTwitterDate(n.created_at)}
                  </div>
                </div>

                {n.thumbnail_url ? (
                  <img
                    src={n.thumbnail_url}
                    alt=""
                    style={{
                      width: "40px",
                      height: "54px",
                      borderRadius: "10px",
                      objectFit: "cover",
                      flexShrink: 0,
                      background: "#16181e"
                    }}
                  />
                ) : !n.is_read ? (
                  <div
                    style={{
                      width: "7px",
                      height: "7px",
                      borderRadius: "50%",
                      backgroundColor: "#f3f4f6",
                      flexShrink: 0
                    }}
                  />
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>,
    document.body
  );
}
