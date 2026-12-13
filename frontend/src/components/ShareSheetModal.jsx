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
  X
} from "lucide-react";
import { FaFacebookF, FaTelegram, FaWhatsapp, FaXTwitter } from "react-icons/fa6";
import { AtelierShareGlyph } from "./AtelierIdentity";
import { APP_CONFIG } from "../config";
import { copyToClipboard, promptLogin, showToast } from "../utils/toast";
import { buildExternalShareTargets } from "../utils/shareChannels";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import { trackEvent } from "../utils/behaviorTracker";
import { useDesktopMiddlePaneRect } from "../utils/desktopSheetAnchor";
import { useSheetDragDismiss } from "../hooks/useSwipeGestures";

export default function ShareSheetModal() {
  const [payload, setPayload] = useState(null);
  const sharePresence = useMotionPresence(payload, MOTION_DURATIONS.sheet);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const middlePaneRect = useDesktopMiddlePaneRect(Boolean(sharePresence.mounted), isDesktop);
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
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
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
  const sheetRef = useRef(null);
  const backdropRef = useRef(null);
  useSheetDragDismiss({
    sheetRef,
    backdropRef,
    enabled: Boolean(!isDesktop && sharePresence.mounted && !sharePresence.isExiting),
    onDismiss: handleSafeClose
  });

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

  if (!sharePresence.mounted || !sharePresence.value) return null;
  const activePayload = sharePresence.value;

  const shareUrl = activePayload.url || (typeof window !== "undefined" ? window.location.href : "https://naijahomemade.com");
  const shareTitle = activePayload.title || `${APP_CONFIG.appNamePrefix} ${APP_CONFIG.appNameSuffix}`;
  const shareText = activePayload.text || shareTitle;

  const notifyShared = (channel) => {
    if (!activePayload.messageId) {
      trackEvent("share", {
        target_type: activePayload.targetType || "content",
        target_id: String(activePayload.targetId || shareUrl).slice(0, 140),
        category: channel || "native",
        metadata: { channel: channel || "native", url: shareUrl }
      });
    }
    if (typeof activePayload.onShared === "function") {
      try {
        activePayload.onShared(channel);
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
      const isSharedPost = Boolean(activePayload.messageId || (postMatch && postMatch[1]));
      const cleanNote =
        activePayload.title &&
        activePayload.title !== shareUrl &&
        !String(activePayload.title).startsWith("http")
          ? String(activePayload.title).trim()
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
  const {
    whatsappUrl,
    xUrl,
    telegramUrl,
    facebookUrl,
    mailtoUrl
  } = buildExternalShareTargets({ url: shareUrl, title: shareTitle, text: shareText });

  const shareChannels = [
    {
      key: "copy",
      label: copied ? "Copied" : "Copy link",
      bg: copied ? "#f3f4f6" : "#16181e",
      border: "transparent",
      color: copied ? "#0a0b0d" : "#f4f4f5",
      icon: copied ? <Check size={22} strokeWidth={2.1} /> : <Link2 size={22} strokeWidth={1.75} />,
      onClick: handleCopy
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      bg: "#16181e",
      border: "transparent",
      color: "#7cc89c",
      icon: <FaWhatsapp size={23} />,
      onClick: () => handleOpenExternal(whatsappUrl, "whatsapp")
    },
    {
      key: "x",
      label: "X",
      bg: "#16181e",
      border: "transparent",
      color: "#f4f4f5",
      icon: <FaXTwitter size={21} />,
      onClick: () => handleOpenExternal(xUrl, "x")
    },
    {
      key: "telegram",
      label: "Telegram",
      bg: "#16181e",
      border: "transparent",
      color: "#9bc4e2",
      icon: <FaTelegram size={22} />,
      onClick: () => handleOpenExternal(telegramUrl, "telegram")
    },
    {
      key: "facebook",
      label: "Facebook",
      bg: "#16181e",
      border: "transparent",
      color: "#9ab3dd",
      icon: <FaFacebookF size={20} />,
      onClick: () => handleOpenExternal(facebookUrl, "facebook")
    },
    {
      key: "email",
      label: "Email",
      bg: "#16181e",
      border: "transparent",
      color: "#d1d5db",
      icon: <Mail size={21} strokeWidth={1.75} />,
      onClick: () => {
        notifyShared("email");
        window.location.href = mailtoUrl;
      }
    },
    ...(typeof navigator !== "undefined" && navigator.share
      ? [
          {
            key: "more",
            label: "More",
            bg: "#16181e",
            border: "transparent",
            color: "#d1d5db",
            icon: <MoreHorizontal size={22} strokeWidth={1.75} />,
            onClick: handleSystemMore
          }
        ]
      : [])
  ];

  const isPlayerSideAnchor = Boolean(isDesktop && middlePaneRect?.isPlayerSidePane);
  const desktopShareWidth = isDesktop
    ? (middlePaneRect ? `${middlePaneRect.width}px` : "620px")
    : undefined;

  const shareSheetCard = (
    <div
      ref={sheetRef}
      style={{
        width: isPlayerSideAnchor ? "100%" : (isDesktop && middlePaneRect ? desktopShareWidth : "100%"),
        maxWidth: isPlayerSideAnchor ? "100%" : (isDesktop ? desktopShareWidth : "600px"),
        marginLeft: isPlayerSideAnchor ? 0 : (isDesktop && middlePaneRect ? `${middlePaneRect.left}px` : undefined),
        maxHeight: isPlayerSideAnchor ? "calc(100% - 20px)" : undefined,
        overflowY: isPlayerSideAnchor ? "auto" : undefined,
        position: "relative",
        zIndex: 1,
        backgroundColor: isPlayerSideAnchor ? "rgba(14, 15, 19, 0.96)" : "#0e0f13",
        border: isDesktop && !isPlayerSideAnchor ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
        borderTop: "1px solid rgba(255, 255, 255, 0.08)",
        borderBottom: "none",
        borderRadius: isPlayerSideAnchor ? "20px 20px 0 0" : "24px 24px 0 0",
        padding: isDesktop
          ? (isPlayerSideAnchor ? "18px 20px 20px 20px" : "20px 24px 24px 24px")
          : "10px 18px calc(20px + env(safe-area-inset-bottom)) 18px",
        boxShadow: isDesktop
          ? "0 -10px 32px rgba(0, 0, 0, 0.42)"
          : "0 -6px 24px rgba(0, 0, 0, 0.28)",
        color: "#f4f4f5",
        boxSizing: "border-box",
        animation: sharePresence.isExiting
          ? "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
      onClick={(e) => e.stopPropagation()}
    >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingBottom: "8px" }}>
            <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.18)" }} />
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
            <AtelierShareGlyph size={18} color="#d1d5db" />
            <h3 style={{
              margin: 0,
              fontFamily: "inherit",
              fontSize: "17px",
              fontWeight: "700",
              letterSpacing: "-0.02em",
              color: "#f4f4f5"
            }}>
              Share
            </h3>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            aria-label="Close"
            style={{
              background: "#16181e",
              border: "none",
              width: "38px",
              height: "38px",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#9ca3af",
              cursor: "pointer"
            }}
          >
            <X size={19} strokeWidth={1.85} />
          </button>
        </div>

        {/* Shared Item Preview Strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            padding: "11px 13px",
            backgroundColor: "#14161b",
            border: "none",
            borderRadius: "18px",
            marginBottom: "14px"
          }}
        >
          {(activePayload.thumbnailUrl || activePayload.avatarUrl) && (
            <img
              src={activePayload.thumbnailUrl || activePayload.avatarUrl}
              alt=""
              style={{
                width: "44px",
                height: "44px",
                borderRadius: activePayload.avatarUrl && !activePayload.thumbnailUrl ? "50%" : "10px",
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
                fontWeight: "600",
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
                color: "#9ca3af",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: "2px"
              }}
            >
              {activePayload.subtitle ? `${activePayload.subtitle} • ` : ""}
              {shareUrl.replace(/^https?:\/\//, "")}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            style={{
              backgroundColor: copied ? "#232732" : "#f3f4f6",
              color: copied ? "#34d399" : "#0a0b0d",
              border: "none",
              borderRadius: "9999px",
              padding: "7px 13px",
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
                backgroundColor: "#16181e",
                border: "none",
                borderRadius: "9999px",
                padding: "0 14px",
                height: "40px",
                marginBottom: "12px"
              }}
            >
              <Search size={16} strokeWidth={1.8} color="#8e929c" />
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
                  style={{ background: "none", border: "none", color: "#9ca3af", cursor: "pointer", width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}
                >
                  <X size={17} />
                </button>
              )}
            </div>

            {loadingContacts ? (
              <div style={{ display: "flex", justifyContent: "center", padding: "12px 0" }}>
                <Loader2 size={18} className="animate-spin" color="#d1d5db" />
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
                            border: isSent ? "2px solid #34d399" : "none"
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
                            backgroundColor: isSent ? "#34d399" : "#f3f4f6",
                            border: "2px solid #0e0f13",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: "#0a0b0d"
                          }}
                        >
                          {isSending ? (
                            <Loader2 size={10} className="animate-spin" />
                          ) : isSent ? (
                            <Check size={11} strokeWidth={3} />
                          ) : (
                            <Send size={9} strokeWidth={2.2} />
                          )}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: "11px",
                          color: isSent ? "#34d399" : "#d1d5db",
                          fontWeight: isSent ? "600" : "500",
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
              <div style={{ fontSize: "12.5px", color: "#9ca3af", textAlign: "center", padding: "8px 0" }}>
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
                  height: "44px",
                  borderRadius: "9999px",
                  border: "none",
                  backgroundColor: "#16181e",
                  color: "#f4f4f5",
                  fontSize: "13px",
                  fontWeight: "600",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  cursor: "pointer"
                }}
              >
                <MessageCircle size={15} strokeWidth={1.75} color="#d1d5db" />
                <span>Send via Direct Message</span>
              </button>
            )}
          </div>
        )}

        {/* Horizontal External Share Channels */}
        <div
          style={{
            borderTop: "none",
            paddingTop: "6px",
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
                  width: "54px",
                  height: "54px",
                  borderRadius: "50%",
                  backgroundColor: ch.bg,
                  border: "none",
                  color: ch.color,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                {ch.icon}
              </div>
              <span style={{ fontSize: "11.5px", fontWeight: "500", color: "#d1d5db" }}>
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
  );

  return createPortal(
    <div
      ref={backdropRef}
      data-bottom-sheet-overlay="true"
      style={{
        position: "fixed",
        inset: 0,
        height: "100dvh",
        zIndex: 2000200,
        backgroundColor: isPlayerSideAnchor ? "transparent" : "rgba(0, 0, 0, 0.34)",
        backdropFilter: "none",
        WebkitBackdropFilter: "none",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: isPlayerSideAnchor ? "center" : (isDesktop && middlePaneRect ? "flex-start" : "center"),
        overscrollBehavior: "contain",
        touchAction: "none",
        pointerEvents: sharePresence.isExiting ? "none" : "auto",
        animation: !isPlayerSideAnchor
          ? (sharePresence.isExiting
              ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
              : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
          : "none"
      }}
      onClick={(e) => {
        e.stopPropagation();
        handleSafeClose();
      }}
    >
      {isPlayerSideAnchor ? (
        <div
          style={{
            position: "fixed",
            top: `${middlePaneRect.top ?? 0}px`,
            left: `${middlePaneRect.left}px`,
            width: `${middlePaneRect.width}px`,
            height: `${middlePaneRect.height ?? "100%"}px`,
            borderRadius: "0 20px 20px 0",
            overflow: "hidden",
            backgroundColor: "rgba(9, 10, 14, 0.34)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            pointerEvents: "auto"
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) handleSafeClose();
          }}
        >
          {shareSheetCard}
        </div>
      ) : shareSheetCard}
    </div>,
    document.body
  );
}
