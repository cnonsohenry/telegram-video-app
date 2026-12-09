import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, CheckCircle2, Loader2, Plus, Minus, ArrowRight } from "lucide-react";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StarStoreModal from "./StarStoreModal";
import { StarMark, StarAmount, GiftEmblem } from "./StarEmblems";
import { APP_CONFIG } from "../config";
import { GIFT_CATALOG, formatStars, starsToUsd, recommendBundleForShortfall } from "../utils/stars";
import { promptLogin, promptEmailVerification, showToast } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useDesktopMiddlePaneRect } from "../utils/desktopSheetAnchor";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { trackEvent } from "../utils/behaviorTracker";

export function CreatorGiftModal({ creator, onClose, onTipSuccess, onSuccess, zIndex = 1000080 }) {
  const handleSafeClose = useModalHistory(true, onClose, "creatorGift");
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const middlePaneRect = useDesktopMiddlePaneRect(Boolean(creator), isDesktop);
  const bodyRef = useRef(null);
  useSmoothWheelScroll(bodyRef, { enabled: isDesktop });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [selectedGift, setSelectedGift] = useState(GIFT_CATALOG[0]);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [balance, setBalance] = useState(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null");
      return Number(u?.stars_balance || 0);
    } catch (_) {
      return 0;
    }
  });
  const [loadingWallet, setLoadingWallet] = useState(true);
  const [sending, setSending] = useState(false);
  const [sentResult, setSentResult] = useState(null);
  const [error, setError] = useState("");
  const [showTopup, setShowTopup] = useState(false);
  const sentRef = useRef(false);
  const creatorHandleRef = useRef(creator?.username || "");
  sentRef.current = Boolean(sentResult);
  creatorHandleRef.current = creator?.username || "";

  useEffect(() => {
    trackEvent("tip_modal_open", {
      event_category: "monetization",
      target_type: "creator_gift",
      target_id: creator?.username || "creator",
      dedupMs: 2500,
    });
    return () => {
      if (!sentRef.current) {
        trackEvent("checkout_abandon", {
          event_category: "monetization",
          target_type: "creator_gift",
          target_id: creatorHandleRef.current || "creator",
        });
      }
    };
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("tip");
      onClose();
      return;
    }
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null");
      if (u && !u.email_verified && u.role !== "admin") {
        promptEmailVerification({ reason: "tip", email: u.email || "" });
        onClose();
        return;
      }
    } catch (_) {}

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

  const cleanHandle = String(creator?.username || "").toLowerCase().replace(/^@/, "").trim();
  const rawAvatarUrl = cleanHandle === "naijaxxx"
    ? "/avatar.jpg?user_id=-1004344719694&v=canonical_v1"
    : (creator?.avatar_url || (cleanHandle ? `/avatar.jpg?username=${encodeURIComponent(cleanHandle)}&v=2` : ""));
  const creatorAvatarSrc = resolveAvatar(rawAvatarUrl, creator?.display_name || cleanHandle, creator?.id || cleanHandle);

  const totalStars = selectedGift.stars * quantity;
  const shortfall = Math.max(0, totalStars - balance);
  const canAfford = balance >= totalStars;

  const handleSendGift = async () => {
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "creator_gift",
      target_id: creator?.username || "creator",
      value_num: totalStars,
      metadata: { gift_id: selectedGift?.id, quantity, can_afford: canAfford, balance },
    });
    if (!canAfford) {
      setShowTopup(true);
      return;
    }
    setSending(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/spend/gift`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          creator_username: creator?.username,
          gift_id: selectedGift.id,
          quantity,
          message: note.trim()
        })
      });
      const data = await res.json();
      if (res.status === 402 && data.code === "INSUFFICIENT_STARS") {
        setBalance(Number(data.current_balance || 0));
        setShowTopup(true);
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not send gift");
      }
      setBalance(Number(data.stars_balance ?? balance - totalStars));
      setSentResult(data.gift || { ...selectedGift, quantity, total_stars: totalStars });
      window.dispatchEvent(new CustomEvent("refreshUser"));
      showToast(`Delivered ${quantity > 1 ? `${quantity}x ` : ""}${selectedGift.name} to @${creator?.username}`, "success");
      if (onTipSuccess) onTipSuccess(totalStars, data.gift);
      if (onSuccess) onSuccess(totalStars, data.gift);
    } catch (err) {
      trackEvent("checkout_error", {
        event_category: "monetization",
        target_type: "creator_gift",
        target_id: creator?.username || "creator",
        metadata: { message: err.message },
      });
      setError(err.message || "Failed to send gift");
    } finally {
      setSending(false);
    }
  };

  if (showTopup) {
    const rec = recommendBundleForShortfall(shortfall || totalStars);
    return (
      <StarStoreModal
        onClose={() => setShowTopup(false)}
        shortfall={shortfall}
        recommendedBundleId={rec.id}
        onSuccess={(newBal) => {
          setBalance(Number(newBal || 0));
          setShowTopup(false);
        }}
        zIndex={zIndex + 10}
      />
    );
  }

  const anchorBoxStyle =
    isDesktop && middlePaneRect
      ? {
          left: `${middlePaneRect.left}px`,
          width: `${middlePaneRect.width}px`,
          right: "auto",
          top: 0,
          bottom: 0,
          padding: 0
        }
      : {};
  const isAnchoredSheet = !isDesktop || Boolean(middlePaneRect);

  return createPortal(
    <div
      data-bottom-sheet-overlay="true"
      style={{
        ...overlayStyle,
        ...anchorBoxStyle,
        alignItems: isAnchoredSheet ? "flex-end" : "center",
        padding: isAnchoredSheet ? 0 : "16px",
        zIndex
      }}
      onClick={(e) => e.target === e.currentTarget && handleSafeClose()}
    >
      <div
        style={{
          ...sheetStyle,
          ...(isDesktop && middlePaneRect
            ? {
                maxWidth: "100%",
                borderRadius: "24px 24px 0 0",
                borderBottom: "none",
                animation: "nhmCommentSheetUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
              }
            : isDesktop
              ? {
                  borderRadius: "24px",
                  maxWidth: "440px",
                  borderTop: "none",
                  boxShadow: "0 18px 48px rgba(0, 0, 0, 0.56)",
                  animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
                }
              : {
                  borderRadius: "24px 24px 0 0",
                  paddingBottom: "env(safe-area-inset-bottom, 0px)",
                  animation: "nhmCommentSheetUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
                })
        }}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", padding: "10px 0 2px" }}>
            <div style={{ width: "36px", height: "4px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.16)" }} />
          </div>
        )}
        <div style={headerStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "11px", minWidth: 0 }}>
            <img
              src={creatorAvatarSrc}
              alt={creator?.display_name || creator?.username || "Creator"}
              crossOrigin="anonymous"
              referrerPolicy="no-referrer-when-downgrade"
              onError={(e) => handleAvatarError(e, creator?.display_name || cleanHandle, creator?.id || cleanHandle)}
              style={avatarStyle}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                <span style={creatorTitleStyle}>
                  Send Gift to {creator?.display_name || `@${creator?.username}`}
                </span>
                {creator?.is_verified && <TwitterVerifiedBadge size={14} />}
              </div>
              <div style={{ fontSize: "11.5px", color: "#71717a", marginTop: "1px" }}>
                Private DM delivery · Instant vault credit
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <button type="button" onClick={() => setShowTopup(true)} style={walletPillStyle} title="Open Stars Balance">
              <StarMark size={12} />
              <span>{loadingWallet ? "—" : formatStars(balance)}</span>
              <Plus size={12} color="#a1a1aa" />
            </button>
            <button type="button" onClick={handleSafeClose} style={closeBtnStyle} aria-label="Close">
              <X size={19} color="#a1a1aa" />
            </button>
          </div>
        </div>

        <div ref={bodyRef} style={bodyStyle}>
          {sentResult ? (
            <div style={sentCardStyle}>
              <div style={sentEmblemPedestalStyle}>
                <GiftEmblem giftId={selectedGift.id} size={46} accent={selectedGift.accent} />
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#10b981", fontSize: "12.5px", fontWeight: "700", marginBottom: "6px" }}>
                <CheckCircle2 size={15} /> Delivered to @{creator?.username}
              </div>
              <h3 style={{ margin: "0 0 6px", fontSize: "19px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.02em" }}>
                {quantity > 1 ? `${quantity}x ` : ""}{selectedGift.name}
              </h3>
              <p style={{ margin: "0 0 20px", fontSize: "13px", color: "#a1a1aa", lineHeight: 1.5 }}>
                Sent to DM chat and credited{" "}
                <strong style={{ color: "#f4f4f5", fontVariantNumeric: "tabular-nums" }}>
                  {formatStars(totalStars)} Stars
                </strong>.
              </p>
              <button type="button" onClick={handleSafeClose} style={doneBtnStyle}>
                Done
              </button>
            </div>
          ) : (
            <>
              <div style={giftGridStyle}>
                {GIFT_CATALOG.map((g) => {
                  const isSel = selectedGift.id === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGift(g)}
                      style={{
                        ...giftTileStyle,
                        background: isSel
                          ? `radial-gradient(circle at 50% 24%, ${g.accent}24 0%, #1b1e26 82%)`
                          : "#14161c",
                        boxShadow: "none"
                      }}
                    >
                      <GiftEmblem giftId={g.id} size={32} accent={g.accent} />
                      <span style={giftNameStyle}>{g.name}</span>
                      <span style={giftCostPillStyle}>
                        <StarMark size={10} />
                        <span>{formatStars(g.stars)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div style={controlsRowStyle}>
                <div>
                  <div style={{ fontSize: "12.5px", fontWeight: "600", color: "#e4e4e7" }}>Quantity</div>
                  <div style={{ fontSize: "11px", color: "#71717a" }}>Up to 20 per gift</div>
                </div>
                <div style={qtyStepperStyle}>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    style={qtyBtnStyle}
                    aria-label="Decrease quantity"
                  >
                    <Minus size={14} />
                  </button>
                  <span style={qtyValueStyle}>{quantity}x</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                    style={qtyBtnStyle}
                    aria-label="Increase quantity"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              <input
                type="text"
                maxLength={220}
                placeholder={`Include a private message for @${creator?.username || "creator"} (optional)`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                style={noteInputStyle}
              />

              {error && <div style={errorStyle}>{error}</div>}

              <div style={summaryBarStyle}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <div style={summaryEmblemWrapStyle}>
                    <GiftEmblem giftId={selectedGift.id} size={24} accent={selectedGift.accent} />
                  </div>
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: "700", color: "#f4f4f5" }}>
                      {quantity > 1 ? `${quantity}x ` : ""}{selectedGift.name}
                    </div>
                    <div style={{ fontSize: "11.5px", color: "#71717a", display: "flex", alignItems: "center", gap: "5px", marginTop: "2px" }}>
                      <StarAmount amount={totalStars} size={11} suffix=" Stars" />
                      <span>· {starsToUsd(totalStars)}</span>
                    </div>
                  </div>
                </div>
                {!canAfford && (
                  <span style={shortfallBadgeStyle}>+{formatStars(shortfall)} needed</span>
                )}
              </div>

              <button
                type="button"
                className="nhm-tactile"
                disabled={sending}
                onClick={handleSendGift}
                style={primaryActionBtnStyle}
              >
                {sending ? (
                  <Loader2 size={17} className="spin" />
                ) : canAfford ? (
                  <>
                    <span>Send Gift ·</span>
                    <StarAmount amount={totalStars} size={14} tone="mono" />
                  </>
                ) : (
                  <>
                    <span>Add {formatStars(shortfall)} Stars to Send</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

export default CreatorGiftModal;

const overlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.44)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  alignItems: "flex-end",
  justifyContent: "center",
  animation: "nhmCommentFadeIn 0.22s ease-out"
};

const sheetStyle = {
  width: "100%",
  maxWidth: "460px",
  maxHeight: "92vh",
  backgroundColor: "#0e0f13",
  border: "none",
  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "24px 24px 0 0",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  color: "#f4f4f5",
  boxShadow: "0 -14px 44px rgba(0, 0, 0, 0.54)"
};

const headerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "14px 16px",
  borderBottom: "none",
  backgroundColor: "#0e0f13"
};

const avatarStyle = {
  width: "38px",
  height: "38px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
  backgroundColor: "#16181e",
  border: "none"
};

const creatorTitleStyle = {
  fontSize: "14px",
  fontWeight: "700",
  color: "#f4f4f5",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

const walletPillStyle = {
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

const closeBtnStyle = {
  background: "#16181e",
  border: "none",
  borderRadius: "50%",
  width: "40px",
  height: "40px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const bodyStyle = {
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  padding: "8px 16px 20px",
  display: "flex",
  flexDirection: "column",
  gap: "12px"
};

const giftGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: "8px"
};

const giftTileStyle = {
  border: "none",
  borderRadius: "18px",
  padding: "12px 6px 10px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer",
  color: "#f4f4f5",
  transition: "background 0.18s ease"
};

const giftNameStyle = {
  fontSize: "10.5px",
  fontWeight: "600",
  color: "#d4d4d8",
  textAlign: "center",
  lineHeight: 1.2,
  letterSpacing: "-0.01em"
};

const giftCostPillStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "3px",
  fontSize: "11px",
  fontWeight: "700",
  fontVariantNumeric: "tabular-nums",
  color: "#a1a1aa"
};

const controlsRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  backgroundColor: "#14161c",
  border: "none",
  borderRadius: "18px",
  padding: "10px 14px"
};

const qtyStepperStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px"
};

const qtyBtnStyle = {
  width: "34px",
  height: "34px",
  borderRadius: "50%",
  border: "none",
  backgroundColor: "#1e212a",
  color: "#f4f4f5",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const qtyValueStyle = {
  fontSize: "13.5px",
  fontWeight: "700",
  fontVariantNumeric: "tabular-nums",
  minWidth: "28px",
  textAlign: "center",
  color: "#f4f4f5"
};

const noteInputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "12px 16px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#16181e",
  color: "#f4f4f5",
  fontSize: "13px",
  outline: "none"
};

const summaryBarStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "11px 14px",
  borderRadius: "18px",
  backgroundColor: "#14161c",
  border: "none"
};

const summaryEmblemWrapStyle = {
  width: "38px",
  height: "38px",
  borderRadius: "12px",
  backgroundColor: "#1b1e26",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const shortfallBadgeStyle = {
  fontSize: "11px",
  fontWeight: "700",
  color: "#e5e7eb",
  backgroundColor: "#232732",
  border: "none",
  padding: "5px 10px",
  borderRadius: "9999px",
  fontVariantNumeric: "tabular-nums"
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

const sentCardStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  padding: "22px 12px"
};

const sentEmblemPedestalStyle = {
  width: "76px",
  height: "76px",
  borderRadius: "24px",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "14px"
};

const doneBtnStyle = {
  width: "100%",
  padding: "14px 20px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer"
};

const errorStyle = {
  padding: "10px 14px",
  borderRadius: "14px",
  backgroundColor: "rgba(239,68,68,0.12)",
  border: "none",
  color: "#fca5a5",
  fontSize: "12px",
  fontWeight: "600"
};
