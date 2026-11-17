import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Search,
  Send,
  Share2,
  X
} from "lucide-react";
import { FaFacebookF, FaTelegram, FaWhatsapp, FaXTwitter } from "react-icons/fa6";
import { APP_CONFIG } from "../config";
import { copyToClipboard, promptLogin, showToast } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import useModalHistory from "../hooks/useModalHistory";

export default function ShareSheetModal() {
  const [payload, setPayload] = useState(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const [copied, setCopied] = useState(false);

  // Quick DM share state
  const [dmContacts, setDmContacts] = useState([]);
  const [dmSearch, setDmSearch] = useState("");
  const [dmSearchResults, setDmSearchResults] = useState([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [sendingTo, setSendingTo] = useState({});
  const [sentTo, setSentTo] = useState({});

  const searchTimeoutRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const handleOpen = (e) => {
      const detail = e.detail || {};
      if (!detail.url && typeof window !== "undefined") {
        detail.url = window.location.href;
      }
      setCopied(false);
      setDmSearch("");
      setDmSearchResults([]);
      setSendingTo({});
      setSentTo({});
      setPayload(detail);
    };
    window.addEventListener("openShareSheet", handleOpen);
    return () => window.removeEventListener("openShareSheet", handleOpen);
  }, []);

  const handleClose = useCallback(() => {
    setPayload(null);
  }, []);

  const handleSafeClose = useModalHistory(Boolean(payload), handleClose, "shareSheet");

  // Load recent DM partners when sheet opens for logged-in user
  useEffect(() => {
    if (!payload) return;
    const token = localStorage.getItem("token");
    if (!token) {
      setDmContacts([]);
      return;
    }

    let cancelled = false;
    setLoadingContacts(true);
    fetch(`${APP_CONFIG.apiUrl}/api/messages/conversations`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((res) => (res.ok ? res.json() : { conversations: [] }))
      .then((data) => {
        if (cancelled) return;
        const partners = (data.conversations || [])
          .map((c) => c.partner)
          .filter((p) => p && p.username);
        setDmContacts(partners.slice(0, 12));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingContacts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [payload]);

  // Search people for DM quick share
  useEffect(() => {
    if (!payload) return;
    const token = localStorage.getItem("token");
    const clean = dmSearch.trim();
    if (!token || !clean) {
      setDmSearchResults([]);
      return;
    }

    clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/messages/search?q=${encodeURIComponent(clean)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          const data = await res.json();
          setDmSearchResults(data.users || []);
        }
      } catch (_) {}
    }, 260);

    return () => clearTimeout(searchTimeoutRef.current);
  }, [dmSearch, payload]);

  if (!payload) return null;

  const shareUrl = payload.url || (typeof window !== "undefined" ? window.location.href : "https://naijahomemade.com");
  const shareTitle = payload.title || `${APP_CONFIG.appNamePrefix} ${APP_CONFIG.appNameSuffix}`;
  const shareText = payload.text || shareTitle;

  const notifyShared = (channel) => {
    if (typeof payload.onShared === "function") {
      try {
        payload.onShared(channel);
      } catch (_) {}
    }
  };

  const handleCopy = async () => {
    const ok = await copyToClipboard(shareUrl, "Link copied!");
    if (ok) {
      setCopied(true);
      notifyShared("copy");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSendInDm = async (person) => {
    const token = localStorage.getItem("token");
    if (!token) {
      handleSafeClose();
      promptLogin("message");
      return;
    }
    const uname = person?.username;
    if (!uname || sendingTo[uname] || sentTo[uname]) return;

    setSendingTo((prev) => ({ ...prev, [uname]: true }));
    try {
      const postMatch = String(shareUrl || "").match(/\/v\/([A-Za-z0-9_-]+)/);
      const isSharedPost = Boolean(payload.messageId || (postMatch && postMatch[1]));
      const cleanNote =
        payload.title &&
        payload.title !== shareUrl &&
        !String(payload.title).startsWith("http")
          ? String(payload.title).trim()
          : "";

      const payloadBody = isSharedPost
        ? {
            body: cleanNote,
            media_url: shareUrl,
            media_type: "post"
          }
        : {
            body: cleanNote ? `${cleanNote}\n${shareUrl}` : shareUrl
          };

      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(uname)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(payloadBody)
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.requires_subscription) {
          showToast(`Subscribe to @${uname} to send them messages`, "info");
        } else {
          showToast(data.error || "Could not send message", "error");
        }
        return;
      }

      setSentTo((prev) => ({ ...prev, [uname]: true }));
      notifyShared("dm");
      showToast(`Sent to @${uname}`, "success");
    } catch (_) {
      showToast("Network error while sending", "error");
    } finally {
      setSendingTo((prev) => ({ ...prev, [uname]: false }));
    }
  };

  const handleOpenExternal = (targetUrl, channel) => {
    notifyShared(channel);
    window.open(targetUrl, "_blank", "noopener,noreferrer");
  };

  const handleSystemMore = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl
        });
        notifyShared("native");
        handleSafeClose();
      } catch (err) {
        if (err?.name !== "AbortError") {
          handleCopy();
        }
      }
    } else {
      handleCopy();
    }
  };

  const peopleToShow = dmSearch.trim() ? dmSearchResults : dmContacts;
  const isLoggedIn = typeof window !== "undefined" && Boolean(localStorage.getItem("token"));
  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(`${shareText}\n${shareUrl}`);
  const encodedTitle = encodeURIComponent(shareText);

  const shareChannels = [
    {
      key: "copy",
      label: copied ? "Copied" : "Copy link",
      bg: "#27272a",
      color: copied ? "#10b981" : "#f4f4f5",
      icon: copied ? <Check size={20} strokeWidth={2.4} /> : <Link2 size={20} strokeWidth={2.2} />,
      onClick: handleCopy
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      bg: "#1f3a2a",
      color: "#25D366",
      icon: <FaWhatsapp size={21} />,
      onClick: () => handleOpenExternal(`https://wa.me/?text=${encodedText}`, "whatsapp")
    },
    {
      key: "x",
      label: "X",
      bg: "#27272a",
      color: "#f4f4f5",
      icon: <FaXTwitter size={19} />,
      onClick: () =>
        handleOpenExternal(`https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`, "x")
    },
    {
      key: "telegram",
      label: "Telegram",
      bg: "#172d3d",
      color: "#38bdf8",
      icon: <FaTelegram size={20} />,
      onClick: () =>
        handleOpenExternal(`https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`, "telegram")
    },
    {
      key: "facebook",
      label: "Facebook",
      bg: "#1b2b48",
      color: "#60a5fa",
      icon: <FaFacebookF size={18} />,
      onClick: () =>
        handleOpenExternal(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`, "facebook")
    },
    {
      key: "email",
      label: "Email",
      bg: "#27272a",
      color: "#d4d4d8",
      icon: <Mail size={19} />,
      onClick: () => {
        notifyShared("email");
        window.location.href = `mailto:?subject=${encodedTitle}&body=${encodedText}`;
      }
    },
    ...(typeof navigator !== "undefined" && navigator.share
      ? [
          {
            key: "more",
            label: "More",
            bg: "#27272a",
            color: "#d4d4d8",
            icon: <MoreHorizontal size={20} />,
            onClick: handleSystemMore
          }
        ]
      : [])
  ];

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        height: "100dvh",
        zIndex: 1000380,
        backgroundColor: "rgba(0, 0, 0, 0.72)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex",
        alignItems: isDesktop ? "center" : "flex-end",
        justifyContent: "center",
        overscrollBehavior: "contain",
        touchAction: "none"
      }}
      onClick={(e) => {
        e.stopPropagation();
        handleSafeClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: isDesktop ? "460px" : "600px",
          backgroundColor: "#18181b",
          borderRadius: isDesktop ? "22px" : "24px 24px 0 0",
          padding: isDesktop
            ? "20px 20px 22px 20px"
            : "10px 18px calc(20px + env(safe-area-inset-bottom)) 18px",
          boxShadow: isDesktop
            ? "0 24px 64px rgba(0, 0, 0, 0.85)"
            : "0 -10px 40px rgba(0, 0, 0, 0.85)",
          color: "#f4f4f5",
          boxSizing: "border-box",
          animation: isDesktop
            ? "shareSheetScaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
            : "shareSheetSlideUp 0.26s cubic-bezier(0.16, 1, 0.3, 1)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingBottom: "8px" }}>
            <div style={{ width: "36px", height: "4px", borderRadius: "2px", backgroundColor: "#3f3f46" }} />
          </div>
        )}

        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "14px"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Share2 size={18} color="#f4f4f5" strokeWidth={2.2} />
            <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "800", color: "#f4f4f5" }}>
              Share
            </h3>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Close"
            style={{
              background: "#27272a",
              border: "none",
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#a1a1aa",
              cursor: "pointer"
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Shared Item Preview Strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            padding: "10px 12px",
            backgroundColor: "#27272a",
            borderRadius: "14px",
            marginBottom: "14px"
          }}
        >
          {(payload.thumbnailUrl || payload.avatarUrl) && (
            <img
              src={payload.thumbnailUrl || payload.avatarUrl}
              alt=""
              style={{
                width: "44px",
                height: "44px",
                borderRadius: payload.avatarUrl && !payload.thumbnailUrl ? "50%" : "10px",
                objectFit: "cover",
                flexShrink: 0,
                backgroundColor: "#09090b"
              }}
            />
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: "13.5px",
                fontWeight: "700",
                color: "#f4f4f5",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {shareTitle}
            </div>
            <div
              style={{
                fontSize: "11.5px",
                color: "#a1a1aa",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: "2px"
              }}
            >
              {payload.subtitle ? `${payload.subtitle} • ` : ""}
              {shareUrl.replace(/^https?:\/\//, "")}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            style={{
              backgroundColor: copied ? "rgba(16, 185, 129, 0.16)" : "#3f3f46",
              color: copied ? "#10b981" : "#f4f4f5",
              border: "none",
              borderRadius: "10px",
              padding: "7px 11px",
              fontSize: "12px",
              fontWeight: "700",
              display: "flex",
              alignItems: "center",
              gap: "5px",
              cursor: "pointer",
              flexShrink: 0
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>

        {/* Send in Direct Message Row */}
        {isLoggedIn && (
          <div style={{ marginBottom: "16px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                backgroundColor: "#27272a",
                borderRadius: "12px",
                padding: "0 12px",
                height: "38px",
                marginBottom: "12px"
              }}
            >
              <Search size={14} color="#71717a" />
              <input
                type="text"
                value={dmSearch}
                onChange={(e) => setDmSearch(e.target.value)}
                placeholder="Send to someone in Messages..."
                style={{
                  flex: 1,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: "#f4f4f5",
                  fontSize: "13px"
                }}
              />
              {dmSearch && (
                <button
                  type="button"
                  onClick={() => setDmSearch("")}
                  style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", padding: 0 }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {loadingContacts ? (
              <div style={{ display: "flex", justifyContent: "center", padding: "12px 0" }}>
                <Loader2 size={18} className="animate-spin" color="#71717a" />
              </div>
            ) : peopleToShow.length > 0 ? (
              <div
                style={{
                  display: "flex",
                  gap: "12px",
                  overflowX: "auto",
                  paddingBottom: "4px",
                  WebkitOverflowScrolling: "touch"
                }}
              >
                {peopleToShow.map((person) => {
                  const uname = person.username;
                  const isSending = Boolean(sendingTo[uname]);
                  const isSent = Boolean(sentTo[uname]);
                  return (
                    <button
                      type="button"
                      key={uname}
                      onClick={() => handleSendInDm(person)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "6px",
                        width: "66px",
                        flexShrink: 0,
                        cursor: "pointer"
                      }}
                    >
                      <div style={{ position: "relative" }}>
                        <img
                          src={resolveAvatar(person.avatar_url, uname)}
                          onError={(e) => handleAvatarError(e, uname, person.display_name)}
                          alt={uname}
                          style={{
                            width: "52px",
                            height: "52px",
                            borderRadius: "50%",
                            objectFit: "cover",
                            border: isSent ? "2px solid #10b981" : "1.5px solid rgba(255,255,255,0.12)"
                          }}
                        />
                        <span
                          style={{
                            position: "absolute",
                            right: "-2px",
                            bottom: "-2px",
                            width: "20px",
                            height: "20px",
                            borderRadius: "50%",
                            backgroundColor: isSent ? "#10b981" : "#e11d48",
                            border: "2px solid #18181b",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#fff"
                          }}
                        >
                          {isSending ? (
                            <Loader2 size={10} className="animate-spin" />
                          ) : isSent ? (
                            <Check size={11} strokeWidth={3} />
                          ) : (
                            <Send size={9} />
                          )}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: "11px",
                          color: isSent ? "#10b981" : "#d4d4d8",
                          fontWeight: isSent ? "700" : "500",
                          width: "100%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          textAlign: "center"
                        }}
                      >
                        {isSent ? "Sent" : person.display_name || uname}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : dmSearch.trim() ? (
              <div style={{ fontSize: "12.5px", color: "#71717a", textAlign: "center", padding: "8px 0" }}>
                No matching accounts available to message
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleSafeClose();
                  window.dispatchEvent(new CustomEvent("openMessages", { detail: null }));
                }}
                style={{
                  width: "100%",
                  height: "40px",
                  borderRadius: "12px",
                  border: "none",
                  backgroundColor: "#27272a",
                  color: "#d4d4d8",
                  fontSize: "13px",
                  fontWeight: "600",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  cursor: "pointer"
                }}
              >
                <MessageCircle size={15} />
                <span>Send via Direct Message</span>
              </button>
            )}
          </div>
        )}

        {/* Horizontal External Share Channels */}
        <div
          style={{
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            paddingTop: "14px",
            display: "flex",
            gap: "12px",
            overflowX: "auto",
            WebkitOverflowScrolling: "touch",
            paddingBottom: "2px"
          }}
        >
          {shareChannels.map((ch) => (
            <button
              type="button"
              key={ch.key}
              onClick={ch.onClick}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "7px",
                minWidth: "60px",
                flexShrink: 0,
                cursor: "pointer",
                touchAction: "manipulation"
              }}
            >
              <div
                style={{
                  width: "50px",
                  height: "50px",
                  borderRadius: "50%",
                  backgroundColor: ch.bg,
                  color: ch.color,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                {ch.icon}
              </div>
              <span style={{ fontSize: "11.5px", fontWeight: "600", color: "#d4d4d8" }}>
                {ch.label}
              </span>
            </button>
          ))}
        </div>

        <style>{`
          @keyframes shareSheetScaleIn {
            from { opacity: 0; transform: scale(0.95); }
            to { opacity: 1; transform: scale(1); }
          }
          @keyframes shareSheetSlideUp {
            from { transform: translateY(100%); }
            to { transform: translateY(0); }
          }
        `}</style>
      </div>
    </div>,
    document.body
  );
}
