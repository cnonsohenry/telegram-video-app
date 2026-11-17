import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Send, Search, Lock, Loader2, X, Trash2 } from "lucide-react";
import { APP_CONFIG } from "../config";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import DirectMessageIcon from "./DirectMessageIcon";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { showToast } from "../utils/toast";
import { useScrollLock } from "../utils/scrollLock";

// Seamless WhatsApp-inspired dark monochrome doodle wallpaper (zero external network request)
const WHATSAPP_DOODLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220" fill="none" stroke="rgba(255,255,255,0.045)" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M18 26c0-5 5-9 11-9h12c6 0 11 4 11 9s-5 9-11 9h-6l-7 5v-5c-6-1-10-4-10-9z"/><path d="M92 22c3-4 9-4 11 0 2-4 8-4 11 0 3 4 1 10-11 17-12-7-14-13-11-17z"/><polygon points="172,18 176,27 186,28 179,35 180,45 172,40 164,45 165,35 158,28 168,27"/><rect x="26" y="76" width="24" height="17" rx="4"/><polygon points="36,81 42,84.5 36,88"/><circle cx="110" cy="84" r="10"/><path d="M106 86c1.5 2 6.5 2 8 0"/><circle cx="106.5" cy="81.5" r="0.8"/><circle cx="113.5" cy="81.5" r="0.8"/><path d="M168 74l13-3v14"/><circle cx="165" cy="88" r="3.5"/><circle cx="178" cy="85" r="3.5"/><path d="M26 144l8-14 4 8 8-3-9 15-4-8z"/><path d="M98 134h18a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5h-5l-5 4v-4h-8a5 5 0 0 1-5-5v-10a5 5 0 0 1 5-5z"/><path d="M174 134v18M165 143h18M168 137l12 12M180 137l-12 12"/><circle cx="38" cy="192" r="9"/><path d="M36 188l6 4-6 4z"/><path d="M106 184l5 9-5 9-5-9z"/><path d="M164 190c3-4 8-4 10 0 2-4 7-4 10 0 2 4 0 9-10 15-10-6-12-11-10-15z"/></svg>`;
const WHATSAPP_CHAT_WALLPAPER = `url("data:image/svg+xml,${encodeURIComponent(WHATSAPP_DOODLE_SVG)}")`;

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
  initialPartner = null,
  currentUser = null,
  onClose,
  onOpenCreator,
  zIndex = 1000250
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useScrollLock(Boolean(isOpen));

  const [isDesktop, setIsDesktop] = useState(
    typeof window !== "undefined" ? window.innerWidth >= 768 : false
  );
  const [activePartner, setActivePartner] = useState(initialPartner);
  const [openedDirectly, setOpenedDirectly] = useState(Boolean(initialPartner?.username));
  const [viewDirection, setViewDirection] = useState("initial"); // "initial" | "forward" | "back"

  // Inbox state
  const [conversations, setConversations] = useState([]);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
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

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const latestMsgIdRef = useRef(0);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Sync incoming partner when modal opens or closes cleanly
  useEffect(() => {
    if (!isOpen) {
      setActivePartner(null);
      setThreadPartner(null);
      setOpenedDirectly(false);
      setMessages([]);
      setSearchQuery("");
      setSearchUsers([]);
      setDraft("");
      latestMsgIdRef.current = 0;
      return;
    }

    setViewDirection("initial");
    if (initialPartner?.username) {
      setActivePartner(initialPartner);
      setThreadPartner(initialPartner);
      setOpenedDirectly(true);
    } else {
      setActivePartner(null);
      setThreadPartner(null);
      setOpenedDirectly(false);
      setMessages([]);
      if (window.history.state?.messagesThread) {
        const cleanedState = { ...(window.history.state || {}) };
        delete cleanedState.messagesThread;
        window.history.replaceState(cleanedState, document.title);
      }
    }
    setSearchQuery("");
    setSearchUsers([]);
    setDraft("");
    latestMsgIdRef.current = 0;
  }, [isOpen, initialPartner]);

  const handleCloseWholeModal = useCallback(() => {
    setActivePartner(null);
    setThreadPartner(null);
    setOpenedDirectly(false);
    setMessages([]);
    const st = window.history.state || {};
    const stepsBack = (st.messagesThread ? 1 : 0) + (st.messagesModal ? 1 : 0);
    if (stepsBack > 0) {
      window.history.go(-stepsBack);
    }
    if (onCloseRef.current) onCloseRef.current();
  }, []);

  // Synchronize browser/hardware back navigation across Inbox <-> Thread and modal dismissal
  useEffect(() => {
    if (!isOpen) return;

    const currentState = window.history.state || {};
    if (!currentState.messagesModal || (!initialPartner?.username && currentState.messagesThread)) {
      const nextState = { ...currentState, messagesModal: true };
      if (!initialPartner?.username) {
        delete nextState.messagesThread;
      }
      if (!currentState.messagesModal) {
        window.history.pushState(nextState, document.title);
      } else {
        window.history.replaceState(nextState, document.title);
      }
    }

    const handlePopState = (e) => {
      const st = e.state || {};
      if (!st.messagesModal) {
        setActivePartner(null);
        setThreadPartner(null);
        setOpenedDirectly(false);
        setMessages([]);
        if (onCloseRef.current) onCloseRef.current();
        return;
      }
      if (!openedDirectly) {
        if (!st.messagesThread) {
          setViewDirection("back");
          setActivePartner(null);
          setThreadPartner(null);
          setMessages([]);
        } else {
          setViewDirection("forward");
          setActivePartner((prev) =>
            prev?.username?.toLowerCase() === String(st.messagesThread).toLowerCase()
              ? prev
              : { username: st.messagesThread }
          );
        }
      }
    };

    const handleExternalClose = () => {
      handleCloseWholeModal();
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        handleCloseWholeModal();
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
  }, [isOpen, initialPartner?.username, openedDirectly, handleCloseWholeModal]);

  const fetchInbox = useCallback(async (silent = false) => {
    const token = localStorage.getItem("token");
    if (!token) return;
    if (!silent) setLoadingInbox(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/messages/conversations`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setConversations(Array.isArray(data.conversations) ? data.conversations : []);
      }
    } catch (err) {
      console.error("Failed to fetch inbox:", err);
    } finally {
      if (!silent) setLoadingInbox(false);
    }
  }, []);

  const fetchThread = useCallback(async (partnerUname, incremental = false) => {
    const token = localStorage.getItem("token");
    if (!token || !partnerUname) return;
    if (!incremental) setLoadingThread(true);
    try {
      const afterParam = incremental && latestMsgIdRef.current > 0 ? `?after_id=${latestMsgIdRef.current}` : "";
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(partnerUname)}${afterParam}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.partner) setThreadPartner(data.partner);
        setCanMessage(Boolean(data.can_message));
        setRequiresSub(Boolean(data.requires_subscription));
        setBlockReason(data.reason || "");

        const incoming = Array.isArray(data.messages) ? data.messages : [];
        if (incremental) {
          if (incoming.length > 0) {
            setMessages((prev) => {
              const seen = new Set(prev.map((m) => m.id));
              const added = incoming.filter((m) => !seen.has(m.id));
              if (added.length === 0) return prev;
              return [...prev, ...added];
            });
            window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
          }
        } else {
          setMessages(incoming);
          window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
        }

        const maxId = incoming.reduce((mx, m) => Math.max(mx, Number(m.id || 0)), latestMsgIdRef.current);
        latestMsgIdRef.current = maxId;
      }
    } catch (err) {
      console.error("Failed to fetch thread:", err);
    } finally {
      if (!incremental) setLoadingThread(false);
    }
  }, []);

  // Load Inbox or Thread when active state changes
  useEffect(() => {
    if (!isOpen) return;
    if (activePartner?.username) {
      latestMsgIdRef.current = 0;
      setMessages([]);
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

  // Auto-scroll thread to newest message
  useEffect(() => {
    if (activePartner?.username && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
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
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery, isOpen, activePartner?.username]);

  const handleSend = async () => {
    const text = draft.trim();
    const targetUname = threadPartner?.username || activePartner?.username;
    if (!text || !targetUname || sending) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    setSending(true);
    setDraft("");

    const tempId = -Date.now();
    const optimistic = {
      id: tempId,
      sender_id: currentUser?.id,
      is_from_me: true,
      body: text,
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
          body: JSON.stringify({ body: text })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? data.message : m))
        );
        latestMsgIdRef.current = Math.max(latestMsgIdRef.current, Number(data.message.id || 0));
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setDraft(text);
        showToast(data.error || "Failed to send message", "error");
        if (data.requires_subscription) {
          setCanMessage(false);
          setRequiresSub(true);
        }
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(text);
      showToast("Connection error while sending message", "error");
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId) => {
    if (!msgId || msgId < 0) return;
    const token = localStorage.getItem("token");
    if (!token) return;
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/messages/${msgId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (_) {}
  };

  const handleSelectPartnerFromInbox = (targetUser) => {
    if (!targetUser?.username) return;
    setViewDirection("forward");
    setActivePartner(targetUser);
    setThreadPartner(targetUser);
    if (!openedDirectly) {
      const current = window.history.state || {};
      if (current.messagesThread !== targetUser.username) {
        window.history.pushState(
          { ...current, messagesModal: true, messagesThread: targetUser.username },
          document.title
        );
      }
    }
  };

  const handleBack = () => {
    if (activePartner && !openedDirectly) {
      if (window.history.state?.messagesThread) {
        window.history.back();
        return;
      }
      setViewDirection("back");
      setActivePartner(null);
      setThreadPartner(null);
      setMessages([]);
      fetchInbox(false);
    } else {
      handleCloseWholeModal();
    }
  };

  if (!isOpen) return null;

  const partner = threadPartner || activePartner;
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

  const modalContent = (
    <div
      style={{
        position: "fixed",
        inset: 0,
        height: isDesktop ? "100%" : "100dvh",
        zIndex,
        backgroundColor: isDesktop ? "rgba(0, 0, 0, 0.72)" : "#09090b",
        backdropFilter: isDesktop ? "blur(10px)" : "none",
        WebkitBackdropFilter: isDesktop ? "blur(10px)" : "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        overscrollBehavior: "contain",
        touchAction: isDesktop ? "auto" : "none",
        animation: isDesktop ? "dmBackdropFadeIn 0.18s ease-out forwards" : "none"
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (isDesktop && e.target === e.currentTarget) handleCloseWholeModal();
      }}
    >
      <div
        style={{
          width: isDesktop ? "500px" : "100%",
          maxWidth: isDesktop ? "94vw" : "100%",
          height: isDesktop ? "min(740px, 88vh)" : "100dvh",
          minHeight: isDesktop ? undefined : "100%",
          backgroundColor: isDesktop ? "#18181b" : "#09090b",
          borderRadius: isDesktop ? "20px" : "0",
          boxShadow: isDesktop ? "0 24px 70px rgba(0, 0, 0, 0.85)" : "none",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          overscrollBehavior: "contain",
          touchAction: "pan-y",
          color: "#f4f4f5",
          animation: isDesktop
            ? "dmDesktopModalIn 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards"
            : "dmMobileModalIn 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP HEADER */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "14px 18px" : "12px 14px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            backgroundColor: isDesktop ? "#18181b" : "#09090b",
            flexShrink: 0,
            gap: "10px"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
            <button
              type="button"
              onClick={handleBack}
              style={{
                background: "none",
                border: "none",
                color: "#f4f4f5",
                cursor: "pointer",
                padding: "6px",
                marginLeft: "-6px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "50%"
              }}
              aria-label="Back"
            >
              <ArrowLeft size={22} />
            </button>

            {partner ? (
              <div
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
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    objectFit: "cover",
                    backgroundColor: "#27272a",
                    flexShrink: 0
                  }}
                />
                <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "2px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                    <span
                      style={getCreatorDisplayNameStyle(
                        partner.username,
                        partner.display_name || partner.username,
                        {
                          fontSize: "15px",
                          fontWeight: "700",
                          lineHeight: "1.2",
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
                <DirectMessageIcon size={20} color="#f4f4f5" strokeWidth={2} />
                <span style={{ fontSize: "17px", fontWeight: "800", color: "#f4f4f5" }}>
                  Messages
                </span>
              </div>
            )}
          </div>

          {isDesktop && (
            <button
              type="button"
              onClick={handleCloseWholeModal}
              style={{
                background: "#27272a",
                border: "none",
                color: "#d4d4d8",
                width: "32px",
                height: "32px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer"
              }}
              aria-label="Close messages"
            >
              <X size={17} />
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
              animation: viewDirection === "back" ? "dmInboxSlideIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)" : "none"
            }}
          >
            <div style={{ padding: "12px 16px 8px 16px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  backgroundColor: "#27272a",
                  borderRadius: "12px",
                  padding: "9px 12px",
                  border: "1px solid rgba(255, 255, 255, 0.06)"
                }}
              >
                <Search size={16} color="#a1a1aa" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations or users..."
                  style={{
                    flex: 1,
                    background: "none",
                    border: "none",
                    outline: "none",
                    color: "#f4f4f5",
                    fontSize: "14px"
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", padding: 0 }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>

            <div
              className="custom-scrollbar"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overscrollBehavior: "contain",
                overscrollBehaviorY: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                padding: "4px 8px 16px 8px"
              }}
            >
              {loadingInbox ? (
                <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
                  <Loader2 size={24} className="animate-spin" color="#e11d48" />
                </div>
              ) : filteredConvs.length === 0 && newSearchPeople.length === 0 && !searchingUsers ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "64px 24px",
                    textAlign: "center",
                    color: "#a1a1aa"
                  }}
                >
                  <div
                    style={{
                      width: "54px",
                      height: "54px",
                      borderRadius: "50%",
                      backgroundColor: "#27272a",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: "12px"
                    }}
                  >
                    <DirectMessageIcon size={24} color="#d4d4d8" strokeWidth={1.9} />
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5", marginBottom: "6px" }}>
                    {searchQuery.trim() ? "No matching users found" : "No messages yet"}
                  </div>
                  <div style={{ fontSize: "13px", maxWidth: "280px", lineHeight: "1.45" }}>
                    {searchQuery.trim()
                      ? "Try searching another username to start a conversation."
                      : "Message any community user directly from their profile, or subscribe to a creator to unlock creator DMs."}
                  </div>
                </div>
              ) : (
                <>
                  {filteredConvs.map((c) => {
                    const p = c.partner;
                    if (!p) return null;
                    return (
                      <button
                        key={p.id || p.username}
                        type="button"
                        onClick={() => handleSelectPartnerFromInbox(p)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          padding: "11px 10px",
                          borderRadius: "12px",
                          background: "none",
                          border: "none",
                          cursor: "pointer",
                          textAlign: "left",
                          transition: "background-color 0.15s"
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.05)")}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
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
                            backgroundColor: "#27272a",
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
                                    fontWeight: "700",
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
                            <span style={{ fontSize: "11.5px", color: c.unread_count > 0 ? "#f43f5e" : "#71717a", flexShrink: 0 }}>
                              {formatShortTime(c.last_message_at)}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "3px" }}>
                            <span
                              style={{
                                fontSize: "13px",
                                color: c.unread_count > 0 ? "#e4e4e7" : "#a1a1aa",
                                fontWeight: c.unread_count > 0 ? "600" : "400",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis"
                              }}
                            >
                              {c.is_from_me ? `You: ${c.last_message}` : c.last_message}
                            </span>
                            {c.unread_count > 0 && (
                              <span
                                style={{
                                  minWidth: "20px",
                                  height: "20px",
                                  padding: "0 6px",
                                  borderRadius: "10px",
                                  backgroundColor: "#e11d48",
                                  color: "#f4f4f5",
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
                    <div style={{ marginTop: "10px" }}>
                      <div style={{ padding: "4px 12px 6px 12px", fontSize: "11.5px", fontWeight: "700", color: "#71717a", letterSpacing: "0.04em" }}>
                        START NEW MESSAGE
                      </div>
                      {newSearchPeople.map((u) => (
                        <button
                          key={u.id || u.username}
                          type="button"
                          onClick={() => handleSelectPartnerFromInbox(u)}
                          style={{
                            width: "100%",
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                            padding: "10px",
                            borderRadius: "12px",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            textAlign: "left"
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.05)")}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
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
                              backgroundColor: "#27272a",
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
                                    fontWeight: "700",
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
                            <span style={{ fontSize: "12.5px", lineHeight: "1.2", color: "#a1a1aa" }}>@{u.username}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchingUsers && (
                    <div style={{ display: "flex", justifyContent: "center", padding: "12px" }}>
                      <Loader2 size={18} className="animate-spin" color="#a1a1aa" />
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
              animation: viewDirection === "forward" ? "dmThreadSlideIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)" : "none"
            }}
          >
            <div
              className="custom-scrollbar"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overscrollBehavior: "contain",
                overscrollBehaviorY: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                backgroundColor: "#0b0c10",
                backgroundImage: WHATSAPP_CHAT_WALLPAPER,
                backgroundRepeat: "repeat",
                backgroundSize: "220px 220px"
              }}
            >
              {loadingThread ? (
                <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
                  <Loader2 size={24} className="animate-spin" color="#e11d48" />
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
                messages.map((m) => {
                  const isMine = Boolean(m.is_from_me);
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: isMine ? "flex-end" : "flex-start"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-end", gap: "6px", maxWidth: "80%" }}>
                        {isMine && !m._optimistic && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(m.id)}
                            title="Delete message"
                            style={{
                              background: "none",
                              border: "none",
                              color: "#52525b",
                              cursor: "pointer",
                              padding: "4px",
                              opacity: 0.65
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                        <div
                          style={{
                            padding: "10px 14px",
                            borderRadius: isMine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                            backgroundColor: isMine ? "#e11d48" : "#202126",
                            color: "#f4f4f5",
                            fontSize: "14px",
                            lineHeight: "1.45",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            boxShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
                            opacity: m._optimistic ? 0.72 : 1
                          }}
                        >
                          {m.body}
                        </div>
                      </div>
                      <span style={{ fontSize: "10.5px", color: "#a1a1aa", marginTop: "3px", padding: "0 4px" }}>
                        {formatShortTime(m.created_at)}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* COMPOSER OR SUBSCRIPTION LOCK BAR */}
            {!loadingThread && !canMessage ? (
              <div
                style={{
                  padding: "14px 16px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                  backgroundColor: isDesktop ? "#18181b" : "#09090b",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  paddingBottom: isDesktop ? "14px" : "calc(14px + env(safe-area-inset-bottom))"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                  <Lock size={16} color="#f43f5e" style={{ flexShrink: 0 }} />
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
                      onOpenCreator(partner.username, { autoSubscribe: true });
                    }}
                    style={{
                      padding: "8px 16px",
                      borderRadius: "18px",
                      backgroundColor: "#e11d48",
                      color: "#f4f4f5",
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
            ) : (
              <div
                style={{
                  padding: "10px 14px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                  backgroundColor: isDesktop ? "#18181b" : "#09090b",
                  display: "flex",
                  alignItems: "flex-end",
                  gap: "8px",
                  paddingBottom: isDesktop ? "12px" : "calc(12px + env(safe-area-inset-bottom))"
                }}
              >
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={`Message ${partner.display_name || `@${partner.username}`}...`}
                  style={{
                    flex: 1,
                    backgroundColor: "#27272a",
                    color: "#f4f4f5",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "20px",
                    padding: "10px 14px",
                    fontSize: "14px",
                    outline: "none",
                    resize: "none",
                    maxHeight: "110px",
                    lineHeight: "1.35",
                    fontFamily: "inherit"
                  }}
                />
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!draft.trim() || sending}
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "50%",
                    border: "none",
                    backgroundColor: draft.trim() ? "#e11d48" : "#27272a",
                    color: draft.trim() ? "#f4f4f5" : "#71717a",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: draft.trim() ? "pointer" : "default",
                    flexShrink: 0,
                    transition: "all 0.15s ease"
                  }}
                  aria-label="Send message"
                >
                  <Send size={17} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <style>{`
        @keyframes dmBackdropFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes dmDesktopModalIn {
          from {
            opacity: 0;
            transform: scale(0.96) translateY(10px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
        @keyframes dmMobileModalIn {
          from {
            opacity: 0;
            transform: translateY(22px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes dmThreadSlideIn {
          from {
            opacity: 0;
            transform: translateX(20px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        @keyframes dmInboxSlideIn {
          from {
            opacity: 0;
            transform: translateX(-16px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
      `}</style>
    </div>
  );

  return createPortal(modalContent, document.body);
}
