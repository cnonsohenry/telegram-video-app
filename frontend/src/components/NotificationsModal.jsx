import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Bell, Heart, MessageCircle, Sparkles, UserPlus, Film, CheckCheck, Repeat2, Gift, Star, ShieldCheck, AlertCircle, X } from "lucide-react";
import { APP_CONFIG } from "../config";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { formatTwitterDate } from "../utils/date";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useScrollLock } from "../utils/scrollLock";
import { useSwipeBack } from "../hooks/useSwipeGestures";

// Fast in-memory stale-while-revalidate cache per filter so switching tabs or reopening feels instant
const notifFilterCache = new Map();

export default function NotificationsModal({
  isOpen,
  isExiting = false,
  onClose,
  zIndex = 1000180
}) {
  const handleSafeClose = useModalHistory(Boolean(isOpen && !isExiting), onClose, "notificationsModal");
  useScrollLock(Boolean(isOpen && !isExiting));
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : false
  );
  const listRef = useRef(null);
  const panelRef = useRef(null);
  const backdropRef = useRef(null);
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
  const [notifications, setNotifications] = useState(() => notifFilterCache.get("all") || []);
  const [loading, setLoading] = useState(() => !notifFilterCache.has("all"));
  const [unreadCount, setUnreadCount] = useState(() => Number(window.__unreadNotificationsCount || 0));

  const fetchNotifications = useCallback(async (selectedFilter = filter) => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }
    const cached = notifFilterCache.get(selectedFilter);
    if (cached) {
      setNotifications(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/notifications?filter=${encodeURIComponent(selectedFilter)}&limit=40`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data.notifications) ? data.notifications : [];
        notifFilterCache.set(selectedFilter, list);
        setNotifications(list);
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
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, is_read: true }));
      notifFilterCache.set(filter, next);
      return next;
    });
    notifFilterCache.forEach((list, k) => {
      notifFilterCache.set(k, list.map((n) => ({ ...n, is_read: true })));
    });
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
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n));
        notifFilterCache.set(filter, next);
        return next;
      });
      notifFilterCache.forEach((list, k) => {
        notifFilterCache.set(k, list.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n)));
      });
      setUnreadCount((c) => Math.max(0, c - 1));
      fetch(`${APP_CONFIG.apiUrl}/api/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: notif.id })
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && d.unread_count !== undefined) {
            setUnreadCount(Number(d.unread_count || 0));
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

  if (!isOpen && !isExiting) return null;

  return createPortal(
    <div
      ref={backdropRef}
      style={{
        position: "fixed",
        inset: 0,
        height: isDesktop ? "100%" : "100dvh",
        zIndex,
        backgroundColor: isDesktop ? "rgba(5, 6, 8, 0.58)" : "transparent",
        backdropFilter: isDesktop ? "blur(6px)" : "none",
        WebkitBackdropFilter: isDesktop ? "blur(6px)" : "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        overscrollBehavior: "contain",
        pointerEvents: isExiting ? "none" : "auto",
        animation: isDesktop
          ? (isExiting ? "nhmBackdropOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards" : "nhmBackdropIn 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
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
          width: isDesktop ? "500px" : "100%",
          maxWidth: isDesktop ? "94vw" : "100%",
          height: isDesktop ? "min(740px, 88vh)" : "100%",
          backgroundColor: isDesktop ? "#111215" : "#09090b",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
          borderRadius: isDesktop ? "22px" : "0",
          boxShadow: isDesktop ? "0 20px 56px rgba(0, 0, 0, 0.52)" : "-12px 0 32px rgba(0, 0, 0, 0.48)",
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
            padding: isDesktop ? "12px 16px" : "10px 14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: isDesktop ? "rgba(17, 18, 21, 0.88)" : "rgba(9, 9, 11, 0.88)",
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
                marginLeft: "-8px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0
              }}
            >
              <ArrowLeft size={23} strokeWidth={2.1} />
            </button>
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
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  borderRadius: "9999px",
                  padding: "7px 13px",
                  fontSize: "12px",
                  fontWeight: "600",
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  cursor: "pointer",
                  transition: "background-color 0.18s ease"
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
                  width: "40px",
                  height: "40px",
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer"
                }}
                aria-label="Close notifications"
              >
                <X size={19} />
              </button>
            )}
          </div>
        </div>

        {/* Filter Pills */}
        <div
          className="no-scrollbar"
          style={{
            width: "100%",
            padding: "10px 14px 8px 14px",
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
                className="nhm-tactile"
                style={{
                  padding: "7px 14px",
                  borderRadius: "9999px",
                  fontSize: "12.5px",
                  fontWeight: active ? "700" : "500",
                  background: active ? "#e4e4e7" : "#18181b",
                  color: active ? "#09090b" : "#a1a1aa",
                  border: active ? "1px solid transparent" : "1px solid rgba(255, 255, 255, 0.05)",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  transition: "background-color 0.2s cubic-bezier(0.22, 1, 0.36, 1), color 0.2s ease"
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
          className="custom-scrollbar"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            overscrollBehaviorY: "contain",
            width: "100%",
            padding: "4px 10px 28px 10px",
            boxSizing: "border-box"
          }}
        >
          {loading && notifications.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "4px", padding: "4px 2px" }}>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={`notif-skel-${i}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    padding: "12px 12px",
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
                      style={{ width: `${52 + (i % 3) * 14}%`, height: "13px", borderRadius: "6px", animationDelay: `${i * 75}ms` }}
                    />
                    <div
                      className="notif-skel"
                      style={{ width: `${68 - (i % 2) * 18}%`, height: "11px", borderRadius: "6px", animationDelay: `${i * 75 + 40}ms` }}
                    />
                    <div
                      className="notif-skel"
                      style={{ width: "44px", height: "9px", borderRadius: "5px", animationDelay: `${i * 75 + 80}ms` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div style={{ textAlign: "center", padding: "72px 24px", color: "#a1a1aa" }}>
              <div
                style={{
                  width: "56px",
                  height: "56px",
                  borderRadius: "50%",
                  backgroundColor: "#18181b",
                  border: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 14px auto"
                }}
              >
                <Bell size={22} strokeWidth={1.7} color="#a1a1aa" />
              </div>
              <div
                style={{
                  fontFamily: "inherit",
                  fontSize: "16px",
                  fontWeight: "700",
                  letterSpacing: "-0.015em",
                  color: "#f4f4f5"
                }}
              >
                All caught up
              </div>
              <p style={{ margin: "6px auto 0 auto", fontSize: "13px", lineHeight: "1.5", maxWidth: "268px", color: "#71717a" }}>
                Follow creators to get notified softly when they share new drops or reply to you.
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
                  className={`nhm-tactile notif-row${n.is_read ? "" : " notif-row-unread"}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    padding: "12px 12px",
                    borderRadius: "16px",
                    marginBottom: "2px",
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
                        style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover", backgroundColor: "#18181b" }}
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
                        backgroundColor: "#18181b",
                        border: `2px solid ${isDesktop ? "#111215" : "#09090b"}`,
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
                      <span style={{ fontSize: "13.5px", fontWeight: n.is_read ? "500" : "600", color: "#f4f4f5", lineHeight: "1.35" }}>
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
                        borderRadius: "10px",
                        objectFit: "cover",
                        flexShrink: 0,
                        background: "#18181b"
                      }}
                    />
                  ) : !n.is_read ? (
                    <div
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
              );
            })
          )}
        </div>
      </div>
      <style>{`
        .notif-row {
          background-color: transparent;
          transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .notif-row-unread {
          background-color: rgba(255, 255, 255, 0.032);
        }
        .notif-row:hover {
          background-color: rgba(255, 255, 255, 0.055);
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
        @keyframes notifBackdropIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes notifDesktopIn {
          from {
            opacity: 0;
            transform: scale(0.97) translate3d(0, 10px, 0);
          }
          to {
            opacity: 1;
            transform: scale(1) translate3d(0, 0, 0);
          }
        }
        @keyframes notifMobileIn {
          from {
            opacity: 0;
            transform: translate3d(0, 16px, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
      `}</style>
    </div>,
    document.body
  );
}
