import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft, CheckCircle2, ShieldCheck, Loader2,
  Crown, Plus, ArrowRight, Ban, Sparkles
} from "lucide-react";
import StarStoreModal from "./StarStoreModal";
import { StarMark, StarAmount } from "./StarEmblems";
import { APP_CONFIG } from "../config";
import { VIP_STAR_PACKAGES, formatStars, starsToUsd, buildExactPackForStars } from "../utils/stars";
import { showToast, promptLogin, promptEmailVerification } from "../utils/toast";
import { syncVipAdFreeState } from "../utils/adManager";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import { trackEvent } from "../utils/behaviorTracker";

export default function PaywallModal({ onClose, user, zIndex = 1000070, isActive = true, isExiting = false }) {
  const handleSafeClose = useModalHistory(Boolean(isActive), onClose, "paywall");
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const scrollAreaRef = useRef(null);
  const panelRef = useRef(null);
  useSmoothWheelScroll(scrollAreaRef, { enabled: isDesktop });

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [selectedPkg, setSelectedPkg] = useState(VIP_STAR_PACKAGES[1]);
  const [balance, setBalance] = useState(() => Number(user?.stars_balance || 0));
  const [loadingWallet, setLoadingWallet] = useState(true);
  const [activating, setActivating] = useState(false);
  const [activatedPkg, setActivatedPkg] = useState(null);
  const [showTopup, setShowTopup] = useState(false);

  useSwipeBack({
    ref: panelRef,
    enabled: !isDesktop && Boolean(isActive) && !isExiting && !showTopup,
    keepOffscreenOnCommit: true,
    onBack: handleSafeClose
  });
  const [error, setError] = useState("");
  const activatedRef = useRef(false);
  const selectedPkgRef = useRef(selectedPkg);
  activatedRef.current = Boolean(activatedPkg);
  selectedPkgRef.current = selectedPkg;

  useEffect(() => {
    trackEvent("paywall_view", {
      event_category: "monetization",
      target_type: "vip",
      target_id: selectedPkg?.id || "vip",
      dedupMs: 2500,
    });
    return () => {
      if (!activatedRef.current) {
        trackEvent("paywall_abandon", {
          event_category: "monetization",
          target_type: "vip",
          target_id: selectedPkgRef.current?.id || "vip",
          metadata: { selected_stars: selectedPkgRef.current?.stars },
        });
      }
    };
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!user || !user.id || !token) {
      promptLogin("subscribe");
      handleSafeClose();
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
  }, [user, handleSafeClose]);

  if (!user || !user.id || !localStorage.getItem("token")) {
    return null;
  }

  const shortfall = Math.max(0, Number(selectedPkg?.stars || 0) - balance);
  const canAfford = balance >= Number(selectedPkg?.stars || 0);

  const handleActivateVip = async () => {
    if (!selectedPkg) return;
    if (user && !user.email_verified && user.role !== "admin") {
      promptEmailVerification({ reason: "payment", email: user.email || "" });
      return;
    }
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "vip",
      target_id: selectedPkg.id,
      value_num: selectedPkg.stars,
      metadata: { can_afford: canAfford, balance },
    });
    if (!canAfford) {
      setShowTopup(true);
      return;
    }
    setActivating(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/spend/platform-vip`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ package_id: selectedPkg.id })
      });
      const data = await res.json();
      if (res.status === 402 && data.code === "INSUFFICIENT_STARS") {
        setBalance(Number(data.current_balance || 0));
        setShowTopup(true);
        return;
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to activate VIP");
      }
      setBalance(Number(data.stars_balance ?? balance - selectedPkg.stars));
      setActivatedPkg(selectedPkg);
      syncVipAdFreeState({ ...(user || {}), is_premium: true });
      window.dispatchEvent(new CustomEvent("refreshUser"));
      showToast("VIP Membership active. Ad-free access enabled.", "success");
    } catch (err) {
      trackEvent("checkout_error", {
        event_category: "monetization",
        target_type: "vip",
        target_id: selectedPkg?.id,
        metadata: { message: err.message },
      });
      setError(err.message || "Failed to activate VIP");
    } finally {
      setActivating(false);
    }
  };

  if (showTopup) {
    const exact = buildExactPackForStars(shortfall || selectedPkg.stars);
    return (
      <StarStoreModal
        user={user}
        onClose={() => setShowTopup(false)}
        shortfall={shortfall}
        exactPack={exact}
        autoFulfill={{
          type: "platform_vip",
          package_id: selectedPkg.id,
          label: `All-Access VIP (${selectedPkg.label})`
        }}
        onSuccess={(newBal, autoFulfilled) => {
          setBalance(Number(newBal || 0));
          setShowTopup(false);
          if (autoFulfilled?.fulfilled) {
            setActivatedPkg(selectedPkg);
            syncVipAdFreeState({ ...(user || {}), is_premium: true });
            window.dispatchEvent(new CustomEvent("refreshUser"));
          }
        }}
        zIndex={zIndex + 20}
      />
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      style={{
        ...overlayStyle,
        zIndex,
        pointerEvents: isExiting ? "none" : "auto",
        boxShadow: "-12px 0 32px rgba(0, 0, 0, 0.48)",
        animation: isExiting
          ? "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
    >
      <header style={topNavStyle}>
        <button onClick={handleSafeClose} style={backBtnStyle} aria-label="Back">
          <ArrowLeft size={22} color="#f4f4f5" strokeWidth={2.2} />
        </button>
        <div style={navBrandStyle}>
          <Crown size={16} color="#e5c16c" strokeWidth={2.2} />
          <span>VIP Access</span>
        </div>
        <button type="button" onClick={() => setShowTopup(true)} style={walletChipStyle} title="Open Stars Balance">
          <StarMark size={12} />
          <span>{loadingWallet ? "—" : formatStars(balance)}</span>
          <Plus size={12} color="#a1a1aa" />
        </button>
      </header>

      <div ref={scrollAreaRef} style={scrollAreaStyle}>
        <div style={contentMaxStyle}>
          {activatedPkg ? (
            <div style={successCardStyle}>
              <div style={successIconCircleStyle}>
                <CheckCircle2 size={32} color="#10b981" strokeWidth={2.1} />
              </div>
              <h2 style={{ margin: "0 0 8px", fontSize: "21px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.02em" }}>
                All-Access VIP Activated
              </h2>
              <p style={{ margin: "0 0 20px", fontSize: "13px", color: "#a1a1aa", lineHeight: 1.55 }}>
                Your <strong style={{ color: "#f4f4f5" }}>{activatedPkg.label}</strong> pass is live — all 180+ VIP creators, full-length videos, ad-free playback, and HD downloads are unlocked.
              </p>
              <button type="button" onClick={handleSafeClose} style={primaryActionBtnStyle}>
                Start Watching
              </button>
            </div>
          ) : (
            <>
              <div style={heroCardStyle}>
                <div style={heroAmbientStyle} />
                <div style={{ position: "relative", zIndex: 1 }}>
                  <div style={heroBadgeStyle}>
                    <Sparkles size={11} color="#e5c16c" />
                    <span>ALL-ACCESS VIP PASS</span>
                  </div>
                  <h2 style={{ margin: "8px 0 6px", fontSize: "21px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.02em" }}>
                    Unlock All 180+ VIP Creators
                  </h2>
                  <p style={{ margin: 0, fontSize: "13px", color: "#a1a1aa", lineHeight: 1.5 }}>
                    One pass unlocks every managed VIP creator, 6,600+ full-length drops, HD downloads, and ad-free viewing.
                  </p>

                  <div style={heroPerksGridStyle}>
                    <div style={heroPerkItemStyle}>
                      <Crown size={14} color="#a1a1aa" />
                      <span>All VIP channels & downloads</span>
                    </div>
                    <div style={heroPerkItemStyle}>
                      <Ban size={14} color="#a1a1aa" />
                      <span>Uninterrupted ad-free playback</span>
                    </div>
                  </div>
                </div>
              </div>

              <div style={planGridStyle}>
                {VIP_STAR_PACKAGES.map((pkg) => {
                  const isSelected = selectedPkg?.id === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkg(pkg)}
                      style={{
                        ...planCardStyle,
                        ...(isSelected ? planSelectedStyle : {})
                      }}
                    >
                      {pkg.popular && <span style={popularBadgeStyle}>POPULAR</span>}
                      <div style={{ fontSize: "13px", fontWeight: "600", color: "#d4d4d8" }}>
                        {pkg.label}
                      </div>
                      <div style={planStarsRowStyle}>
                        <StarMark size={15} />
                        <span style={{ fontSize: "19px", fontWeight: "800", color: "#f4f4f5", fontVariantNumeric: "tabular-nums" }}>
                          {formatStars(pkg.stars)}
                        </span>
                      </div>
                      <div style={{ fontSize: "11.5px", color: "#71717a" }}>
                        ${pkg.price_usd} · {pkg.desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div style={balanceCardStyle}>
                <div>
                  <div style={microLabelStyle}>YOUR BALANCE</div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "4px" }}>
                    <StarAmount
                      amount={balance}
                      size={14}
                      suffix=" Stars"
                      style={{ fontSize: "15px", fontWeight: "700", color: canAfford ? "#34d399" : "#f4f4f5" }}
                    />
                    <span style={{ fontSize: "12px", color: "#71717a" }}>({starsToUsd(balance)})</span>
                  </div>
                </div>
                <button type="button" onClick={() => setShowTopup(true)} style={buyMorePillStyle}>
                  Add Stars
                </button>
              </div>

              {error && <div style={errorBoxStyle}>{error}</div>}

              <button
                type="button"
                disabled={activating}
                onClick={handleActivateVip}
                style={primaryActionBtnStyle}
              >
                {activating ? (
                  <Loader2 size={17} className="spin" />
                ) : canAfford ? (
                  <>
                    <span>Activate {selectedPkg.label} ·</span>
                    <StarAmount amount={selectedPkg.stars} size={14} tone="mono" />
                  </>
                ) : (
                  <>
                    <span>Continue to Payment · ${selectedPkg.price_usd}</span>
                    <ArrowRight size={15} />
                  </>
                )}
              </button>

              <div style={securityFooterStyle}>
                <ShieldCheck size={13} color="#71717a" />
                <span>1-Step unlock via Bank Transfer, Telegram Card/Apple Pay, or Crypto</span>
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

const navBrandStyle = {
  display: "flex",
  alignItems: "center",
  gap: "7px",
  fontSize: "15.5px",
  fontWeight: "700",
  letterSpacing: "-0.015em",
  color: "#f4f4f5"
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
  maxWidth: "460px",
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
};

const heroCardStyle = {
  position: "relative",
  overflow: "hidden",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "20px"
};

const heroAmbientStyle = {
  position: "absolute",
  inset: 0,
  background: "radial-gradient(circle at 15% 0%, rgba(229, 193, 108, 0.1) 0%, transparent 60%)",
  pointerEvents: "none"
};

const heroBadgeStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  fontSize: "10px",
  fontWeight: "800",
  letterSpacing: "0.08em",
  color: "#e5c16c",
  backgroundColor: "rgba(229, 193, 108, 0.12)",
  border: "none",
  padding: "4px 10px",
  borderRadius: "9999px"
};

const heroPerksGridStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "12px",
  marginTop: "12px",
  paddingTop: "8px",
  borderTop: "none"
};

const heroPerkItemStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "12px",
  fontWeight: "500",
  color: "#d4d4d8"
};

const planGridStyle = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: "10px"
};

const planCardStyle = {
  position: "relative",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "16px 14px",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "5px",
  cursor: "pointer",
  textAlign: "left",
  transition: "background 0.18s ease, box-shadow 0.2s ease, transform 0.16s ease"
};

const planSelectedStyle = {
  backgroundColor: "#181c26",
  background: "linear-gradient(135deg, #1d222e 0%, #14161c 100%)",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.36)"
};

const popularBadgeStyle = {
  position: "absolute",
  top: "10px",
  right: "10px",
  fontSize: "9px",
  fontWeight: "800",
  letterSpacing: "0.04em",
  backgroundColor: "rgba(229, 193, 108, 0.14)",
  border: "none",
  color: "#e5c16c",
  padding: "3px 8px",
  borderRadius: "9999px"
};

const planStarsRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  marginTop: "2px"
};

const balanceCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "14px 16px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between"
};

const microLabelStyle = {
  fontSize: "10px",
  fontWeight: "700",
  color: "#71717a",
  letterSpacing: "0.08em"
};

const buyMorePillStyle = {
  backgroundColor: "#181a20",
  border: "none",
  color: "#f4f4f5",
  borderRadius: "9999px",
  padding: "8px 15px",
  fontSize: "12px",
  fontWeight: "600",
  cursor: "pointer"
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

const successIconCircleStyle = {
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

const errorBoxStyle = {
  padding: "11px 14px",
  borderRadius: "14px",
  backgroundColor: "rgba(239,68,68,0.12)",
  border: "none",
  color: "#fca5a5",
  fontSize: "12px"
};

const securityFooterStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  fontSize: "11px",
  color: "#71717a"
};
