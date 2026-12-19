import React, { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  X, Lock, Play, Crown, Plus, ShieldCheck, Loader2, ArrowRight
} from "lucide-react";
import StarStoreModal from "./StarStoreModal";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { StarMark, StarAmount } from "./StarEmblems";
import { APP_CONFIG } from "../config";
import {
  formatStars,
  starsToUsd,
  getPremiumVideoUnlockStars,
  recommendBundleForShortfall,
  openPaywallModal
} from "../utils/stars";
import {
  getVideoCreatorHandle,
  markVideoUnlockedLocally
} from "../utils/subscription";
import { getPostDisplayName } from "../utils/date";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { showToast, promptLogin, promptEmailVerification } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useDesktopMiddlePaneRect } from "../utils/desktopSheetAnchor";
import { trackEvent } from "../utils/behaviorTracker";

export default function PremiumUnlockModal({
  video,
  user,
  onClose,
  onUnlocked,
  onOpenCreator,
  zIndex = 1000085,
  isActive = true,
  isExiting = false
}) {
  const handleSafeClose = useModalHistory(Boolean(video && isActive), onClose, "premiumUnlock");
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const middlePaneRect = useDesktopMiddlePaneRect(Boolean(video), isDesktop);
  const bodyRef = useRef(null);
  useSmoothWheelScroll(bodyRef, { enabled: isDesktop });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const [balance, setBalance] = useState(() => Number(user?.stars_balance || 0));
  const [loadingWallet, setLoadingWallet] = useState(true);
  const [unlocking, setUnlocking] = useState(false);
  const [showTopup, setShowTopup] = useState(false);
  const [error, setError] = useState("");
  const unlockedRef = useRef(false);
  const videoMsgIdRef = useRef(String(video?.message_id || video?.id || ""));
  videoMsgIdRef.current = String(video?.message_id || video?.id || "");

  useEffect(() => {
    if (!video) return;
    trackEvent("ppv_modal_open", {
      event_category: "monetization",
      target_type: "video",
      target_id: String(video.message_id || video.id || ""),
      value_num: getPremiumVideoUnlockStars(video),
      dedupMs: 2500,
    });
    return () => {
      if (!unlockedRef.current && videoMsgIdRef.current) {
        trackEvent("checkout_abandon", {
          event_category: "monetization",
          target_type: "ppv",
          target_id: videoMsgIdRef.current,
        });
      }
    };
  }, [video?.message_id, video?.id]);

  useEffect(() => {
    if (!video) return;
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("subscribe");
      onClose?.();
      return;
    }

    let cancelled = false;
    setLoadingWallet(true);
    fetch(`${APP_CONFIG.apiUrl}/api/stars/wallet`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.stars_balance === "number") {
          setBalance(Number(data.stars_balance));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingWallet(false);
      });

    return () => {
      cancelled = true;
    };
  }, [video, user, onClose]);

  useEffect(() => {
    if (!video) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        handleSafeClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [video, handleSafeClose]);

  const thumbUrl = useMemo(() => {
    if (!video) return "";
    let url = video.thumbnail_url || "";
    if (!url && video.chat_id && video.message_id) {
      url =
        video.chat_id === "internal"
          ? `https://bucket.naijahomemade.com/thumbs/internal_${video.message_id}.jpg`
          : `/api/thumbnail?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}`;
    }
    if (url.startsWith("/")) {
      url = `${APP_CONFIG.apiUrl}${url}`;
    }
    return url;
  }, [video]);

  if (!video) return null;

  const creatorHandle = getVideoCreatorHandle(video);
  const displayName = getPostDisplayName(video);
  const creatorAvatar = resolveAvatar(
    video.avatar_url ||
      (video.uploader_id
        ? `${APP_CONFIG.apiUrl}/avatar.jpg?user_id=${video.uploader_id}&v=2`
        : `${APP_CONFIG.apiUrl}/avatar.jpg?username=${encodeURIComponent(creatorHandle)}&v=2`),
    displayName,
    video.uploader_id || creatorHandle
  );
  const creatorSubPrice = Math.max(0, Math.round(Number(video.subscription_price || 0)));
  const unlockStars = getPremiumVideoUnlockStars(video);
  const shortfall = Math.max(0, unlockStars - balance);
  const canAfford = balance >= unlockStars;
  const isAlbum = Boolean(video.is_group && Number(video.group_count || 1) > 1);

  const handleUnlockVideo = async () => {
    if (user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "subscribe", email: user.email || "" });
      return;
    }
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "ppv",
      target_id: String(video.message_id || video.id),
      value_num: unlockStars,
      metadata: { can_afford: canAfford, balance },
    });
    if (!canAfford) {
      setShowTopup(true);
      return;
    }
    setUnlocking(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/spend/video-unlock`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          message_id: String(video.message_id || video.id)
        })
      });
      const data = await res.json();
      if (res.status === 402 && data.code === "INSUFFICIENT_STARS") {
        setBalance(Number(data.current_balance || 0));
        setShowTopup(true);
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not unlock video");
      }

      const nextBalance = Number(data.stars_balance ?? Math.max(0, balance - unlockStars));
      setBalance(nextBalance);
      markVideoUnlockedLocally({
        message_id: data.message_id || video.message_id,
        media_group_id: data.media_group_id || video.media_group_id,
        stars_balance: nextBalance,
        unlocked_video_ids: data.unlocked_video_ids,
        unlocked_group_ids: data.unlocked_group_ids
      });
      window.dispatchEvent(new CustomEvent("refreshUser"));

      if (data.stars_spent > 0) {
        showToast(`Unlocked for ${data.stars_spent} ⭐`, "success");
      }

      const unlockedVideo = {
        ...video,
        is_unlocked: true,
        has_access: true,
        video_url: data.video_url || video.video_url || null
      };

      handleSafeClose.transition("videoPlayer");
      unlockedRef.current = true;
      onClose?.();
      if (onUnlocked) {
        onUnlocked(unlockedVideo);
      }
    } catch (err) {
      trackEvent("checkout_error", {
        event_category: "monetization",
        target_type: "ppv",
        target_id: String(video?.message_id || video?.id || ""),
        metadata: { message: err.message },
      });
      setError(err.message || "Failed to unlock video");
    } finally {
      setUnlocking(false);
    }
  };

  const handleSubscribeCreator = () => {
    handleSafeClose.transition("creatorProfilePending");
    onClose?.();
    if (onOpenCreator) {
      onOpenCreator(creatorHandle, { autoSubscribe: true });
    } else {
      window.dispatchEvent(
        new CustomEvent("openCreatorProfile", {
          detail: { username: creatorHandle, autoSubscribe: true }
        })
      );
    }
  };

  if (showTopup) {
    const rec = recommendBundleForShortfall(shortfall || unlockStars);
    return (
      <StarStoreModal
        user={user}
        onClose={() => setShowTopup(false)}
        shortfall={shortfall}
        recommendedBundleId={rec.id}
        autoFulfill={{
          type: "ppv",
          message_id: String(video.message_id || video.id),
          label: `VIP ${isAlbum ? "Album" : "Video"} Unlock`
        }}
        onSuccess={(newBal, autoFulfilled) => {
          setBalance(Number(newBal || 0));
          setShowTopup(false);
          if (autoFulfilled?.fulfilled) {
            markVideoUnlockedLocally({
              message_id: autoFulfilled.message_id || video.message_id,
              media_group_id: autoFulfilled.media_group_id || video.media_group_id,
              stars_balance: Number(newBal || 0)
            });
            window.dispatchEvent(new CustomEvent("refreshUser"));
            unlockedRef.current = true;
            onClose?.();
            if (onUnlocked) {
              onUnlocked({ ...video, is_unlocked: true, has_access: true });
            }
          }
        }}
        zIndex={zIndex + 20}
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
      onClick={(e) => {
        if (e.target === e.currentTarget) handleSafeClose();
      }}
      style={{
        ...overlayStyle,
        ...anchorBoxStyle,
        alignItems: isAnchoredSheet ? "flex-end" : "center",
        padding: isAnchoredSheet ? 0 : "16px",
        zIndex,
        pointerEvents: isExiting ? "none" : "auto",
        animation: isExiting
          ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
    >
      <div
        style={{
          ...sheetStyle,
          ...(isDesktop && middlePaneRect
            ? {
                maxWidth: "100%",
                borderRadius: "24px 24px 0 0",
                borderBottom: "none",
                animation: isExiting
                  ? "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                  : "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
              }
            : isDesktop
              ? {
                  borderRadius: "24px",
                  maxWidth: "440px",
                  borderTop: "none",
                  boxShadow: "0 18px 48px rgba(0, 0, 0, 0.56)",
                  animation: isExiting
                    ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                    : "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                }
              : {
                  borderRadius: "24px 24px 0 0",
                  paddingBottom: "env(safe-area-inset-bottom, 0px)",
                  animation: isExiting
                    ? "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                    : "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                })
        }}
      >
        {!isDesktop && (
          <div style={dragHandleRowStyle}>
            <div style={dragHandlePillStyle} />
          </div>
        )}

        <div style={headerStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            <div style={lockIconPillStyle}>
              <StarMark size={16} tone="gold" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5", letterSpacing: "-0.015em" }}>
                Unlock VIP {isAlbum ? "Album" : "Video"}
              </div>
              <div style={{ fontSize: "11.5px", color: "#71717a", marginTop: "1px" }}>
                Pay once with Stars · Permanent access
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setShowTopup(true)}
              style={walletPillStyle}
              title="Top Up Stars"
            >
              <StarMark size={12} />
              <span>{loadingWallet ? "—" : formatStars(balance)}</span>
              <Plus size={12} color="#a1a1aa" />
            </button>
            <button
              type="button"
              onClick={handleSafeClose}
              style={closeBtnStyle}
              aria-label="Close"
            >
              <X size={17} color="#d4d4d8" />
            </button>
          </div>
        </div>

        <div ref={bodyRef} style={bodyStyle}>
          {/* Video Preview Card */}
          <div style={previewCardStyle}>
            <div style={previewThumbWrapStyle}>
              {thumbUrl ? (
                <img src={thumbUrl} alt="" style={previewThumbImgStyle} />
              ) : (
                <div style={{ width: "100%", height: "100%", background: "#16181e" }} />
              )}
              <div style={previewPlayBadgeStyle}>
                <Lock size={12} color="#f4f4f5" />
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "2px 0" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <img
                    src={creatorAvatar}
                    alt={displayName}
                    onError={(e) => handleAvatarError(e, displayName, video.uploader_id || creatorHandle)}
                    style={miniAvatarStyle}
                  />
                  <span style={creatorNameStyle}>{displayName}</span>
                  {Boolean(video.is_verified) && <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />}
                </div>
                <div style={{ fontSize: "11.5px", color: "#71717a", marginTop: "2px" }}>
                  @{creatorHandle}
                </div>
                <p style={previewCaptionStyle}>
                  {video.caption || "Exclusive creator VIP drop"}
                </p>
              </div>

              <div style={tierBadgeRowStyle}>
                <StarMark size={11} tone="gold" />
                <span>
                  {isAlbum ? `${video.group_count} clips in album` : "Single VIP drop"} · {creatorSubPrice > 0 ? `${formatStars(creatorSubPrice)} ⭐/mo tier` : "VIP archive"}
                </span>
              </div>
            </div>
          </div>

          {/* Breakdown Card */}
          <div style={breakdownCardStyle}>
            <div style={breakdownRowStyle}>
              <span style={{ color: "#a1a1aa" }}>Unlock price</span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <StarAmount amount={unlockStars} size={13} suffix=" Stars" style={{ color: "#f4f4f5", fontWeight: "700" }} />
                <span style={{ fontSize: "12px", color: "#71717a" }}>({starsToUsd(unlockStars)})</span>
              </div>
            </div>
            <div style={breakdownRowStyle}>
              <span style={{ color: "#a1a1aa" }}>Your balance</span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <StarAmount
                  amount={balance}
                  size={13}
                  suffix=" Stars"
                  style={{ color: canAfford ? "#34d399" : "#f4f4f5", fontWeight: "700" }}
                />
                {!canAfford && (
                  <span style={shortfallBadgeStyle}>+{formatStars(shortfall)} needed</span>
                )}
              </div>
            </div>
          </div>

          {error && <div style={errorBannerStyle}>{error}</div>}

          <button
            type="button"
            className="nhm-tactile"
            disabled={unlocking}
            onClick={handleUnlockVideo}
            style={primaryUnlockBtnStyle}
          >
            {unlocking ? (
              <Loader2 size={17} className="spin" />
            ) : canAfford ? (
              <>
                <Play size={14} fill="#0a0b0d" color="#0a0b0d" />
                <span>Unlock &amp; Watch ·</span>
                <StarAmount amount={unlockStars} size={14} tone="mono" />
              </>
            ) : (
              <>
                <span>Get Starter Pack ($3) &amp; Unlock Now</span>
                <ArrowRight size={15} />
              </>
            )}
          </button>

          {creatorSubPrice > 0 && (
            <button
              type="button"
              className="nhm-tactile"
              onClick={handleSubscribeCreator}
              style={secondarySubscribeBtnStyle}
            >
              <Crown size={14} color="#e5c16c" />
              <span>
                All @{creatorHandle} drops · {formatStars(creatorSubPrice)} ⭐/mo ({starsToUsd(creatorSubPrice)})
              </span>
            </button>
          )}

          <button
            type="button"
            className="nhm-tactile"
            onClick={() => {
              handleSafeClose();
              setTimeout(() => openPaywallModal(), 80);
            }}
            style={{
              ...secondarySubscribeBtnStyle,
              marginTop: "8px",
              background: "rgba(229, 193, 108, 0.09)",
              borderColor: "rgba(229, 193, 108, 0.25)",
              color: "#fef3c7"
            }}
          >
            <Crown size={14} color="#e5c16c" />
            <span>All-Access VIP · Unlock ALL 180+ Creators ($12/mo)</span>
          </button>

          <div style={securityFooterStyle}>
            <ShieldCheck size={13} color="#71717a" />
            <span>Starter Pack ($3 / ₦3,500) unlocks 3–6 full VIP videos · Bank, Telegram or Crypto</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.44)",
  display: "flex",
  justifyContent: "center",
  animation: "nhmCommentFadeIn 0.22s ease-out"
};

const sheetStyle = {
  width: "100%",
  maxWidth: "460px",
  maxHeight: "90vh",
  backgroundColor: "#0e0f13",
  border: "none",
  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  color: "#f4f4f5",
  boxShadow: "0 -14px 44px rgba(0, 0, 0, 0.54)"
};

const dragHandleRowStyle = {
  display: "flex",
  justifyContent: "center",
  padding: "10px 0 2px"
};

const dragHandlePillStyle = {
  width: "36px",
  height: "4px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.16)"
};

const headerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "12px 16px 10px",
  backgroundColor: "#0e0f13"
};

const lockIconPillStyle = {
  width: "36px",
  height: "36px",
  borderRadius: "12px",
  backgroundColor: "#14161c",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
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
  cursor: "pointer",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const closeBtnStyle = {
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "50%",
  width: "40px",
  height: "40px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const bodyStyle = {
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  padding: "6px 16px 22px",
  display: "flex",
  flexDirection: "column",
  gap: "12px"
};

const previewCardStyle = {
  display: "flex",
  gap: "12px",
  backgroundColor: "#14161c",
  borderRadius: "20px",
  padding: "12px",
  border: "none"
};

const previewThumbWrapStyle = {
  position: "relative",
  width: "68px",
  height: "92px",
  borderRadius: "12px",
  overflow: "hidden",
  flexShrink: 0,
  backgroundColor: "#1b1e26"
};

const previewThumbImgStyle = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block"
};

const previewPlayBadgeStyle = {
  position: "absolute",
  inset: 0,
  background: "rgba(10, 11, 13, 0.42)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const miniAvatarStyle = {
  width: "20px",
  height: "20px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0
};

const creatorNameStyle = {
  fontSize: "13px",
  fontWeight: "700",
  color: "#f4f4f5",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

const previewCaptionStyle = {
  margin: "5px 0 0",
  fontSize: "12.5px",
  color: "#d4d4d8",
  lineHeight: 1.38,
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden"
};

const tierBadgeRowStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  fontSize: "11px",
  color: "#a1a1aa",
  marginTop: "6px"
};

const breakdownCardStyle = {
  backgroundColor: "#14161c",
  borderRadius: "20px",
  padding: "14px 16px",
  border: "none",
  display: "flex",
  flexDirection: "column",
  gap: "10px"
};

const breakdownRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  fontSize: "13px"
};

const shortfallBadgeStyle = {
  fontSize: "11px",
  fontWeight: "700",
  color: "#e5e7eb",
  backgroundColor: "#232732",
  border: "none",
  padding: "4px 9px",
  borderRadius: "9999px",
  fontVariantNumeric: "tabular-nums"
};

const errorBannerStyle = {
  backgroundColor: "rgba(239, 68, 68, 0.12)",
  color: "#fca5a5",
  border: "none",
  borderRadius: "14px",
  padding: "10px 14px",
  fontSize: "12px",
  fontWeight: "600"
};

const primaryUnlockBtnStyle = {
  width: "100%",
  padding: "14px 20px",
  borderRadius: "9999px",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  fontSize: "14px",
  fontWeight: "700",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "7px",
  cursor: "pointer",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const secondarySubscribeBtnStyle = {
  width: "100%",
  minHeight: "46px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  color: "#e4e4e7",
  border: "none",
  fontSize: "12.5px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "7px",
  cursor: "pointer",
  padding: "0 16px",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const securityFooterStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  fontSize: "11px",
  color: "#71717a",
  marginTop: "2px",
  textAlign: "center"
};
