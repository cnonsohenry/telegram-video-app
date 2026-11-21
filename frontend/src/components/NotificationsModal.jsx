import React, { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Bell, Heart, MessageCircle, Sparkles, UserPlus, Film, CheckCheck, Loader2, Repeat2 } from "lucide-react";
import { APP_CONFIG } from "../config";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { formatTwitterDate } from "../utils/date";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import useModalHistory from "../hooks/useModalHistory";

export default function NotificationsModal({
  isOpen,
  onClose,
  zIndex = 1000180
}) {
  const handleSafeClose = useModalHistory(Boolean(isOpen), onClose, "notificationsModal");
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
    if (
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
        return <Heart size={13} color="#f43f5e" fill="#f43f5e" />;
      case "repost":
        return <Repeat2 size={13} color="#10b981" />;
      case "comment":
      case "comment_reply":
        return <MessageCircle size={13} color="#38bdf8" />;
      case "subscribe":
      case "tip":
        return <Sparkles size={13} color="#f59e0b" />;
      case "follow":
        return <UserPlus size={13} color="#a78bfa" />;
      default:
        return <Film size={13} color="#e4e4e7" />;
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex,
        backgroundColor: "#09090b",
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
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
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
              width: "44px",
              height: "44px",
              marginLeft: "-8px",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <ArrowLeft size={25} strokeWidth={2.5} />
          </button>
          <span style={{ fontSize: "19px", fontWeight: "800", letterSpacing: "-0.2px" }}>
            Notifications
          </span>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            style={{
              background: "#27272a",
              color: "#e4e4e7",
              border: "none",
              borderRadius: "9999px",
              padding: "7px 12px",
              fontSize: "12px",
              fontWeight: "700",
              display: "flex",
              alignItems: "center",
              gap: "5px",
              cursor: "pointer"
            }}
          >
            <CheckCheck size={14} />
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
          { key: "vip", label: "VIP & Tips" }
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
                background: active ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.04)",
                color: active ? "#f4f4f5" : "#a1a1aa",
                border: `1px solid ${active ? "rgba(255, 255, 255, 0.18)" : "rgba(255, 255, 255, 0.08)"}`,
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
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          overscrollBehaviorY: "contain",
          width: "100%",
          maxWidth: "600px",
          margin: "0 auto",
          paddingBottom: "40px"
        }}
      >
        {loading ? (
          <div style={{ padding: "50px 0", display: "flex", justifyContent: "center", color: "#a1a1aa" }}>
            <Loader2 className="animate-spin" size={26} />
          </div>
        ) : notifications.length === 0 ? (
          <div style={{ textAlign: "center", padding: "64px 24px", color: "#a1a1aa" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                backgroundColor: "#18181b",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 14px auto"
              }}
            >
              <Bell size={24} color="#71717a" />
            </div>
            <div style={{ fontSize: "16px", fontWeight: "700", color: "#f4f4f5" }}>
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
                  backgroundColor: n.is_read ? "transparent" : "rgba(24, 24, 27, 0.9)",
                  borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
                  cursor: "pointer"
                }}
              >
                <div style={{ position: "relative", flexShrink: 0 }}>
                  <img
                    src={resolveAvatar(n.actor_avatar_url, actorName, n.actor_id || actorName)}
                    onError={(e) => handleAvatarError(e, actorName, n.actor_id || actorName)}
                    alt=""
                    style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover" }}
                  />
                  <div
                    style={{
                      position: "absolute",
                      right: "-2px",
                      bottom: "-2px",
                      width: "20px",
                      height: "20px",
                      borderRadius: "50%",
                      backgroundColor: "#18181b",
                      border: "2px solid #09090b",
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
                    <span style={{ fontSize: "13.5px", fontWeight: n.is_read ? "600" : "700", color: "#f4f4f5" }}>
                      {n.title}
                    </span>
                    {n.actor_is_verified && <TwitterVerifiedBadge size={13} />}
                  </div>
                  {n.body && (
                    <div
                      style={{
                        fontSize: "12.5px",
                        color: "#a1a1aa",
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
                      borderRadius: "8px",
                      objectFit: "cover",
                      flexShrink: 0,
                      background: "#18181b"
                    }}
                  />
                ) : !n.is_read ? (
                  <div
                    style={{
                      width: "8px",
                      height: "8px",
                      borderRadius: "50%",
                      backgroundColor: "#f43f5e",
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
