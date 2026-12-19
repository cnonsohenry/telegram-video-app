import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2, ShieldCheck, Loader2, ArrowLeft,
  MessageCircle, Video, Plus, ArrowRight, Ban, Crown
} from "lucide-react";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StarStoreModal from "./StarStoreModal";
import { StarMark, StarAmount } from "./StarEmblems";
import { APP_CONFIG } from "../config";
import { formatStars, starsToUsd, buildExactPackForStars, openPaywallModal } from "../utils/stars";
import { promptLogin, promptEmailVerification, showToast } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { trackEvent } from "../utils/behaviorTracker";

export default function CreatorSubscribeModal({ creator, onClose, onSubscribeSuccess, zIndex = 1000080 }) {
  const handleSafeClose = useModalHistory(true, onClose, "creatorSubscribe");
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
  const [balance, setBalance] = useState(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null");
      return Number(u?.stars_balance || 0);
    } catch (_) {
      return 0;
    }
  });
  const [loadingWallet, setLoadingWallet] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState("");
  const [showTopup, setShowTopup] = useState(false);
  const unlockedRef = useRef(false);
  const creatorHandleRef = useRef(creator?.username || "");
  unlockedRef.current = unlocked;
  creatorHandleRef.current = creator?.username || "";

  useEffect(() => {
    trackEvent("subscribe_modal_open", {
      event_category: "monetization",
      target_type: "creator_sub",
      target_id: creator?.username || "creator",
      value_num: Number(creator?.subscription_price || 0),
      dedupMs: 2500,
    });
    return () => {
      if (!unlockedRef.current) {
        trackEvent("checkout_abandon", {
          event_category: "monetization",
          target_type: "creator_sub",
          target_id: creatorHandleRef.current || "creator",
        });
      }
    };
  }, []);

  const cleanHandle = String(creator?.username || "").toLowerCase().replace(/^@/, "").trim();
  const rawAvatarUrl = cleanHandle === "naijaxxx"
    ? "/avatar.jpg?user_id=-1004344719694&v=canonical_v1"
    : (creator?.avatar_url || (cleanHandle ? `/avatar.jpg?username=${encodeURIComponent(cleanHandle)}&v=2` : ""));
  const creatorAvatarSrc = resolveAvatar(rawAvatarUrl, creator?.display_name || cleanHandle, creator?.id || cleanHandle);

  const starPrice = Math.max(0, Math.round(Number(creator?.subscription_price || 0)));
  const shortfall = Math.max(0, starPrice - balance);
  const canAfford = balance >= starPrice;

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("subscribe");
      onClose();
      return;
    }

    fetch(`${APP_CONFIG.apiUrl}/api/stars/wallet`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.stars_balance === "number") {
          setBalance(Number(data.stars_balance));
        }
      })
      .catch(() => {})
      .finally(() => setLoadingWallet(false));
  }, [onClose]);

  const handleConfirmSubscribe = async () => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null");
      if (u && !u.email_verified && u.role !== "admin") {
        promptEmailVerification({ reason: "subscribe", email: u.email || "" });
        return;
      }
    } catch (_) {}
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "creator_sub",
      target_id: creator?.username || "creator",
      value_num: starPrice,
      metadata: { can_afford: canAfford, balance },
    });
    if (!canAfford) {
      setShowTopup(true);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/spend/creator-sub`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ creator_username: creator?.username })
      });
      const data = await res.json();
      if (res.status === 402 && data.code === "INSUFFICIENT_STARS") {
        setBalance(Number(data.current_balance || 0));
        setShowTopup(true);
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not unlock creator VIP");
      }
      setBalance(Number(data.stars_balance ?? balance - starPrice));
      setUnlocked(true);
      window.dispatchEvent(new CustomEvent("refreshUser"));
      showToast(`Membership active for @${creator?.username}.`, "success");
      if (onSubscribeSuccess) onSubscribeSuccess();
    } catch (err) {
      trackEvent("checkout_error", {
        event_category: "monetization",
        target_type: "creator_sub",
        target_id: creator?.username || "creator",
        metadata: { message: err.message },
      });
      setError(err.message || "Failed to unlock VIP");
    } finally {
      setSubmitting(false);
    }
  };

  if (showTopup) {
    const exact = buildExactPackForStars(shortfall || starPrice);
    return (
      <StarStoreModal
        onClose={() => setShowTopup(false)}
        shortfall={shortfall}
        exactPack={exact}
        autoFulfill={{
          type: "creator_sub",
          creator_username: creator?.username,
          label: `@${creator?.username} VIP`
        }}
        onSuccess={(newBal, autoFulfilled) => {
          setBalance(Number(newBal || 0));
          setShowTopup(false);
          if (autoFulfilled?.fulfilled) {
            setUnlocked(true);
            window.dispatchEvent(new CustomEvent("refreshUser"));
            if (onSubscribeSuccess) onSubscribeSuccess();
          }
        }}
        zIndex={zIndex + 10}
      />
    );
  }

  return createPortal(
    <div style={{ ...overlayStyle, zIndex }}>
      <header style={topNavStyle}>
        <button onClick={handleSafeClose} style={backBtnStyle} aria-label="Back">
          <ArrowLeft size={22} color="#f4f4f5" strokeWidth={2.2} />
        </button>
        <div style={{ fontSize: "15.5px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f4f4f5" }}>
          VIP Membership
        </div>
        <button type="button" onClick={() => setShowTopup(true)} style={walletChipStyle} title="Open Stars Balance">
          <StarMark size={12} />
          <span>{loadingWallet ? "—" : formatStars(balance)}</span>
          <Plus size={12} color="#a1a1aa" />
        </button>
      </header>

      <div ref={scrollAreaRef} style={scrollAreaStyle}>
        <div style={contentMaxStyle}>
          {unlocked ? (
            <div style={successCardStyle}>
              <div style={successCircleStyle}>
                <CheckCircle2 size={32} color="#10b981" strokeWidth={2.1} />
              </div>
              <h2 style={{ margin: "0 0 6px", fontSize: "20px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.02em" }}>
                Membership Active
              </h2>
              <p style={{ margin: "0 0 20px", fontSize: "13px", color: "#a1a1aa", lineHeight: 1.55 }}>
                All private releases and direct messages with{" "}
                <strong style={{ color: "#f4f4f5" }}>@{creator?.username}</strong> are unlocked for 30 days.
              </p>
              <button type="button" onClick={handleSafeClose} style={primaryActionBtnStyle}>
                Start Watching
              </button>
            </div>
          ) : (
            <>
              <div style={creatorHeroCardStyle}>
                <img
                  src={creatorAvatarSrc}
                  alt={creator?.display_name || creator?.username || "Creator"}
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer-when-downgrade"
                  onError={(e) => handleAvatarError(e, creator?.display_name || cleanHandle, creator?.id || cleanHandle)}
                  style={heroAvatarStyle}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                    <span style={{ fontSize: "16.5px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.01em" }}>
                      {creator?.display_name || `@${creator?.username}`}
                    </span>
                    {creator?.is_verified && <TwitterVerifiedBadge size={15} />}
                  </div>
                  <div style={{ fontSize: "12.5px", color: "#71717a", marginTop: "2px" }}>@{creator?.username}</div>
                  <div style={priceBadgeStyle}>
                    <StarAmount amount={starPrice} size={12} suffix=" Stars / 30 days" style={{ color: "#f4f4f5", fontWeight: "700" }} />
                    <span style={{ color: "#71717a", fontWeight: "500" }}>({starsToUsd(starPrice)})</span>
                  </div>
                </div>
              </div>

              <div style={perksCardStyle}>
                <div style={perkTitleStyle}>MEMBERSHIP BENEFITS</div>
                <div style={perkRowStyle}>
                  <Video size={15} color="#a1a1aa" />
                  <span>Full library of creator VIP releases</span>
                </div>
                <div style={perkRowStyle}>
                  <MessageCircle size={15} color="#a1a1aa" />
                  <span>Direct 1-on-1 messaging access</span>
                </div>
                <div style={perkRowStyle}>
                  <Ban size={15} color="#a1a1aa" />
                  <span>Zero ads during creator playback</span>
                </div>
              </div>

              <div style={walletBreakdownStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
                  <span style={{ color: "#a1a1aa" }}>30-Day Pass</span>
                  <StarAmount amount={starPrice} size={12} suffix=" Stars" style={{ color: "#f4f4f5", fontWeight: "700" }} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px", marginTop: "10px" }}>
                  <span style={{ color: "#a1a1aa" }}>Your Balance</span>
                  <StarAmount
                    amount={balance}
                    size={12}
                    suffix=" Stars"
                    style={{ color: canAfford ? "#34d399" : "#f4f4f5", fontWeight: "700" }}
                  />
                </div>
              </div>

              {error && <div style={errorStyle}>{error}</div>}

              <button
                type="button"
                className="nhm-tactile"
                disabled={submitting}
                onClick={handleConfirmSubscribe}
                style={primaryActionBtnStyle}
              >
                {submitting ? (
                  <Loader2 size={17} className="spin" />
                ) : canAfford ? (
                  <>
                    <span>Unlock Membership ·</span>
                    <StarAmount amount={starPrice} size={14} tone="mono" />
                  </>
                ) : (
                  <>
                    <span>Continue to Payment · {starsToUsd(shortfall)}</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>

              {Boolean(creator?.is_managed || cleanHandle === "naijaxxx") && (
                <button
                  type="button"
                  onClick={() => {
                    handleSafeClose();
                    setTimeout(() => openPaywallModal(), 80);
                  }}
                  style={{
                    width: "100%",
                    marginTop: "10px",
                    padding: "12px 14px",
                    borderRadius: "12px",
                    background: "rgba(229, 193, 108, 0.08)",
                    border: "1px solid rgba(229, 193, 108, 0.24)",
                    color: "#f4f4f5",
                    fontSize: "12.5px",
                    fontWeight: "600",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    cursor: "pointer"
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "7px", textAlign: "left" }}>
                    <Crown size={14} color="#e5c16c" style={{ flexShrink: 0 }} />
                    <span>Or unlock <strong>ALL 180+ VIP Creators</strong> + Ad-Free ($12/mo)</span>
                  </span>
                  <ArrowRight size={14} color="#e5c16c" style={{ flexShrink: 0 }} />
                </button>
              )}

              <div style={footerNoteStyle}>
                <ShieldCheck size={13} color="#71717a" />
                <span>1-Step unlock · Bank Transfer, Telegram Card/Apple Pay, or Crypto</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "#0a0b0d",
  display: "flex",
  flexDirection: "column",
  color: "#f4f4f5",
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  animation: "nhmCommentFadeIn 0.2s ease-out"
};

const topNavStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 12px",
  borderBottom: "none",
  backgroundColor: "rgba(10, 11, 13, 0.88)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)"
};

const backBtnStyle = {
  background: "none",
  border: "none",
  minWidth: "48px",
  height: "48px",
  borderRadius: "9999px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const walletChipStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "7px 12px",
  fontSize: "12px",
  fontWeight: "700",
  fontVariantNumeric: "tabular-nums",
  color: "#f4f4f5",
  cursor: "pointer"
};

const scrollAreaStyle = {
  flex: 1,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  padding: "14px 14px 36px"
};

const contentMaxStyle = {
  maxWidth: "440px",
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
};

const creatorHeroCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "18px",
  display: "flex",
  alignItems: "center",
  gap: "14px"
};

const heroAvatarStyle = {
  width: "60px",
  height: "60px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
  backgroundColor: "#16181e",
  border: "none"
};

const priceBadgeStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  marginTop: "8px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "5px 11px",
  fontSize: "12px"
};

const perksCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "18px",
  display: "flex",
  flexDirection: "column",
  gap: "12px"
};

const perkTitleStyle = {
  fontSize: "10.5px",
  fontWeight: "700",
  letterSpacing: "0.08em",
  color: "#71717a"
};

const perkRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  fontSize: "13px",
  color: "#d4d4d8",
  fontWeight: "500"
};

const walletBreakdownStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "16px 18px"
};

const primaryActionBtnStyle = {
  width: "100%",
  padding: "14px 20px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  fontSize: "14px",
  fontWeight: "700",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  cursor: "pointer",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const successCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "28px 18px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center"
};

const successCircleStyle = {
  width: "56px",
  height: "56px",
  borderRadius: "50%",
  backgroundColor: "rgba(16,185,129,0.12)",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "14px"
};

const errorStyle = {
  padding: "11px 14px",
  borderRadius: "14px",
  backgroundColor: "rgba(239,68,68,0.12)",
  border: "none",
  color: "#fca5a5",
  fontSize: "12px"
};

const footerNoteStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  fontSize: "11px",
  color: "#71717a"
};
