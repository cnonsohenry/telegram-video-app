import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft, CheckCircle2, Copy, Loader2, ShieldCheck,
  ExternalLink, History, AlertTriangle, Wallet, Bitcoin, ChevronRight,
  Building2, CreditCard, Sparkles, RefreshCw
} from "lucide-react";
import { APP_CONFIG } from "../config";
import {
  STAR_BUNDLES,
  MIN_STAR_DEPOSIT,
  TELEGRAM_XTR_PER_USD,
  formatStars,
  starsToUsd,
  recommendBundleForShortfall
} from "../utils/stars";
import { StarMark, StarAmount } from "./StarEmblems";
import { tg } from "../utils/telegram";
import { showToast, promptLogin, promptEmailVerification } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSwipeBack } from "../hooks/useSwipeGestures";
import { getNetworkBadge, getWalletDeepLink, getQrData, formatCountdown } from "../utils/cryptoHelpers";
import { trackEvent } from "../utils/behaviorTracker";

export default function StarStoreModal({
  user,
  onClose,
  onSuccess,
  shortfall = 0,
  recommendedBundleId = null,
  exactPack = null,
  autoFulfill = null,
  initialTab = "buy",
  zIndex = 1000090,
  isActive = true,
  isExiting = false
}) {
  const handleSafeClose = useModalHistory(Boolean(isActive), onClose, "starStore");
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
  const [activeTab, setActiveTab] = useState(initialTab === "history" ? "history" : "buy");
  const [starsBalance, setStarsBalance] = useState(() => Number(user?.stars_balance || 0));
  const [earnedStars, setEarnedStars] = useState(() => Number(user?.earned_stars || 0));
  const [ledger, setLedger] = useState([]);
  const [loadingWallet, setLoadingWallet] = useState(true);

  const recommended =
    exactPack ||
    (recommendedBundleId && STAR_BUNDLES.find((b) => b.id === recommendedBundleId)) ||
    (shortfall > 0 ? recommendBundleForShortfall(shortfall) : null);

  const [selectedBundle, setSelectedBundle] = useState(recommended || null);
  const [paymentMode, setPaymentMode] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [tgInvoiceLoading, setTgInvoiceLoading] = useState(false);
  const [tgWebOrder, setTgWebOrder] = useState(null);
  const [cryptoDetails, setCryptoDetails] = useState(null);
  const [copiedField, setCopiedField] = useState(null);
  const [pollingStatus, setPollingStatus] = useState("listening");
  const [countdown, setCountdown] = useState(1200);
  const [creditedAmount, setCreditedAmount] = useState(0);
  const [autoFulfilledResult, setAutoFulfilledResult] = useState(null);
  const [error, setError] = useState("");
  const [cryptoMinUsd, setCryptoMinUsd] = useState(null);
  const [coinLimits, setCoinLimits] = useState({});
  const [tgStarsEnabled, setTgStarsEnabled] = useState(true);
  const [xtrPerUsd, setXtrPerUsd] = useState(TELEGRAM_XTR_PER_USD);
  const [bankConfig, setBankConfig] = useState(() => {
    const cfg = APP_CONFIG.bankDetails || {};
    return {
      enabled: Boolean(cfg.accountNumber),
      bank_name: cfg.bankName || "",
      account_number: cfg.accountNumber || "",
      account_name: cfg.accountName || "",
      ngn_per_usd: 1200,
      instructions: "Transfer the exact Naira amount and enter the sender name on your bank account for verification."
    };
  });

  const [senderName, setSenderName] = useState("");
  const [verifyingBank, setVerifyingBank] = useState(false);
  const [pendingBankOrderId, setPendingBankOrderId] = useState(null);
  const [bankPendingMsg, setBankPendingMsg] = useState("");

  const completedTopupRef = useRef(false);
  const latestBundleRef = useRef(selectedBundle);
  const latestCryptoRef = useRef(cryptoDetails);
  const latestModeRef = useRef(paymentMode);
  completedTopupRef.current = pollingStatus === "success";
  latestBundleRef.current = selectedBundle;
  latestCryptoRef.current = cryptoDetails;
  latestModeRef.current = paymentMode;

  useEffect(() => {
    trackEvent("star_store_open", {
      event_category: "monetization",
      target_type: "star_pack",
      target_id: recommended?.id || "store",
      metadata: { shortfall: shortfall || 0 },
      dedupMs: 2500,
    });
    return () => {
      if (!completedTopupRef.current) {
        trackEvent("checkout_abandon", {
          event_category: "monetization",
          target_type: "star_pack",
          target_id: latestBundleRef.current?.id || "none",
          metadata: {
            bundle_selected: Boolean(latestBundleRef.current),
            had_invoice: Boolean(latestCryptoRef.current),
            payment_mode: latestModeRef.current || "none",
          },
        });
      }
    };
  }, []);

  const fetchWallet = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoadingWallet(false);
      return null;
    }
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/wallet`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setStarsBalance(Number(data.stars_balance || 0));
        setEarnedStars(Number(data.earned_stars || 0));
        setLedger(Array.isArray(data.ledger) ? data.ledger : []);
        return data;
      }
    } catch (err) {
      console.error("Failed to fetch Stars wallet:", err);
    } finally {
      setLoadingWallet(false);
    }
    return null;
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      promptLogin("continue");
      onClose();
      return;
    }
    fetchWallet();
    fetch(`${APP_CONFIG.apiUrl}/api/payments/methods`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.success) return;
        if (d.bank_transfer) {
          setBankConfig((prev) => ({
            enabled: Boolean(d.bank_transfer.enabled && d.bank_transfer.account_number),
            bank_name: d.bank_transfer.bank_name || prev.bank_name,
            account_number: d.bank_transfer.account_number || prev.account_number,
            account_name: d.bank_transfer.account_name || prev.account_name,
            ngn_per_usd: Number(d.bank_transfer.ngn_per_usd || 1200),
            instructions: d.bank_transfer.instructions || prev.instructions
          }));
        }
        if (d.telegram_stars) {
          setTgStarsEnabled(Boolean(d.telegram_stars.enabled));
          if (d.telegram_stars.xtr_per_usd) setXtrPerUsd(Number(d.telegram_stars.xtr_per_usd));
        }
        if (d.crypto) {
          if (d.crypto.ceil_usd) setCryptoMinUsd(Number(d.crypto.ceil_usd));
          if (d.crypto.coins && typeof d.crypto.coins === "object") setCoinLimits(d.crypto.coins);
        }
      })
      .catch(() => {
        fetch(`${APP_CONFIG.apiUrl}/api/crypto/limits`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.ceil_usd) setCryptoMinUsd(Number(d.ceil_usd));
            if (d?.coins && typeof d.coins === "object") setCoinLimits(d.coins);
          })
          .catch(() => {});
      });
  }, [fetchWallet, onClose]);

  const ensureEmailVerifiedForPayment = useCallback(() => {
    try {
      const u = user || JSON.parse(localStorage.getItem("user") || "null");
      if (u && !u.email_verified && u.role !== "admin") {
        promptEmailVerification({ reason: "payment", email: u.email || "" });
        return false;
      }
    } catch (_) {}
    return true;
  }, [user]);

  useEffect(() => {
    if (!cryptoDetails || countdown <= 0 || pollingStatus === "success") return;
    const t = setInterval(() => setCountdown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(t);
  }, [cryptoDetails, countdown, pollingStatus]);

  const completeTopupSuccess = useCallback(
    async (addedStars = 0, autoFulfilled = null) => {
      const latest = await fetchWallet();
      const updatedBal = latest ? Number(latest.stars_balance || 0) : starsBalance + addedStars;
      setCreditedAmount(addedStars || Number(selectedBundle?.stars || 0));
      setAutoFulfilledResult(autoFulfilled || null);
      setPollingStatus("success");
      window.dispatchEvent(new CustomEvent("refreshUser"));
      if (autoFulfilled?.fulfilled) {
        showToast(`${autoFulfilled.label} unlocked!`, "success");
      } else {
        showToast(`Added ${formatStars(addedStars || selectedBundle?.stars || 0)} Stars to your wallet.`, "success");
      }
      if (onSuccess) onSuccess(updatedBal, autoFulfilled || null);
    },
    [fetchWallet, onSuccess, selectedBundle, starsBalance]
  );

  useEffect(() => {
    if (!cryptoDetails?.order_id || pollingStatus === "success") return;
    const poll = async () => {
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/crypto/status/${cryptoDetails.order_id}`);
        const data = await res.json();
        if (data.success) {
          const st = String(data.status || "").toUpperCase();
          if (st === "APPROVED" || st === "FINISHED" || st === "CONFIRMED") {
            await completeTopupSuccess(Number(selectedBundle?.stars || 0), data.auto_fulfilled || null);
          } else if (st === "WAITING" || st === "CONFIRMING" || st === "SENDING") {
            setPollingStatus("confirming");
          }
        }
      } catch (_) {}
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, [cryptoDetails, pollingStatus, completeTopupSuccess, selectedBundle]);

  // Poll live order status for Telegram Stars web invoice OR pending Bank Transfer
  useEffect(() => {
    const activeOrderId = tgWebOrder?.order_id || pendingBankOrderId;
    if (!activeOrderId || pollingStatus === "success") return;
    const token = localStorage.getItem("token");
    if (!token) return;
    const pollOrder = async () => {
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/order-status/${activeOrderId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.ok && data.success) {
          const st = String(data.status || "").toUpperCase();
          if (st === "APPROVED") {
            await completeTopupSuccess(Number(data.stars_credited || selectedBundle?.stars || 0), data.auto_fulfilled || null);
          }
        }
      } catch (_) {}
    };
    const id = setInterval(pollOrder, tgWebOrder ? 3000 : 6000);
    return () => clearInterval(id);
  }, [tgWebOrder, pendingBankOrderId, pollingStatus, completeTopupSuccess, selectedBundle]);

  const handleTelegramStarsPay = async () => {
    if (!selectedBundle) return;
    if (!ensureEmailVerifiedForPayment()) return;
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "star_pack",
      target_id: selectedBundle.id,
      value_num: selectedBundle.price_usd,
      metadata: { payment_method: "telegram_stars", stars: selectedBundle.stars, is_mini_app: Boolean(tg?.openInvoice) },
    });
    setTgInvoiceLoading(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/stars/telegram/create-invoice`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          bundle_id: selectedBundle.id,
          stars_amount: selectedBundle.stars,
          amount_usd: selectedBundle.price_usd,
          ...(autoFulfill ? { auto_fulfill: autoFulfill } : {})
        })
      });
      const data = await res.json();
      const invoiceUrl = data.invoice_url || data.invoice_link;
      if (res.status === 403 && data.requires_email_verification) {
        promptEmailVerification({ reason: "payment", email: data.email || user?.email || "" });
        return;
      }
      if (!res.ok || !invoiceUrl) {
        throw new Error(data.error || "Could not create Telegram Stars invoice");
      }

      if (tg?.openInvoice) {
        const prevBal = starsBalance;
        tg.openInvoice(invoiceUrl, async (status) => {
          if (status === "paid") {
            setPollingStatus("confirming");
            for (let i = 0; i < 10; i++) {
              await new Promise((r) => setTimeout(r, 1200));
              if (data.order_id) {
                const stRes = await fetch(`${APP_CONFIG.apiUrl}/api/stars/order-status/${data.order_id}`, {
                  headers: { Authorization: `Bearer ${token}` }
                }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
                if (stRes?.status === "APPROVED") {
                  await completeTopupSuccess(selectedBundle.stars, stRes.auto_fulfilled || null);
                  return;
                }
              }
              const latest = await fetchWallet();
              if (latest && Number(latest.stars_balance || 0) > prevBal) {
                await completeTopupSuccess(selectedBundle.stars);
                return;
              }
            }
            await completeTopupSuccess(selectedBundle.stars);
          } else if (status === "failed") {
            trackEvent("checkout_error", {
              event_category: "monetization",
              target_type: "star_pack",
              target_id: selectedBundle.id,
              metadata: { payment_method: "telegram_stars", status },
            });
            setError("Telegram Stars checkout failed. Please try again.");
          }
        });
      } else {
        // Regular Web / Mobile Browser: open Telegram invoice directly & poll order settlement live!
        setTgWebOrder({
          order_id: data.order_id,
          invoice_url: invoiceUrl,
          xtr_amount: Number(data.xtr_amount || Math.round(selectedBundle.price_usd * xtrPerUsd)),
          stars: selectedBundle.stars
        });
        try {
          window.open(invoiceUrl, "_blank", "noopener,noreferrer");
        } catch (_) {}
      }
    } catch (err) {
      trackEvent("checkout_error", {
        event_category: "monetization",
        target_type: "star_pack",
        target_id: selectedBundle?.id,
        metadata: { payment_method: "telegram_stars", message: err.message },
      });
      setError(err.message || "Telegram checkout unavailable");
    } finally {
      setTgInvoiceLoading(false);
    }
  };

  const handleSelectCoin = async (coinId) => {
    if (!selectedBundle) return;
    if (!ensureEmailVerifiedForPayment()) return;
    const coinMin = Number(coinLimits?.[coinId]?.ceil_usd || 0);
    if (coinMin > 0 && Number(selectedBundle.price_usd) < coinMin) {
      const lowerAlt = APP_CONFIG.cryptoOptions.find(
        (c) => c.id !== coinId && Number(coinLimits?.[c.id]?.ceil_usd || 999) <= Number(selectedBundle.price_usd)
      );
      setError(
        lowerAlt
          ? `${String(coinId).toUpperCase()} requires ~$${coinMin}+ USD. Pick ${lowerAlt.label} instead (lower minimum & fee), or use Telegram / Bank Transfer.`
          : `${String(coinId).toUpperCase()} requires ~$${coinMin}+ USD. Pick a larger bundle or use Telegram / Bank Transfer.`
      );
      return;
    }
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "star_pack",
      target_id: selectedBundle.id,
      value_num: selectedBundle.price_usd,
      metadata: { payment_method: `crypto_${coinId}`, stars: selectedBundle.stars },
    });
    setGenerating(true);
    setError("");
    setCountdown(1200);
    setPollingStatus("listening");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/crypto/create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          payment_type: "star_topup",
          bundle_id: selectedBundle.id,
          stars_amount: selectedBundle.stars,
          amount_usd: selectedBundle.price_usd,
          crypto_currency: coinId,
          ...(autoFulfill ? { auto_fulfill: autoFulfill } : {})
        })
      });
      const data = await res.json();
      if (res.status === 403 && data.requires_email_verification) {
        promptEmailVerification({ reason: "payment", email: data.email || user?.email || "" });
        return;
      }
      if (res.ok && data.success) {
        setCryptoDetails(data);
      } else {
        trackEvent("checkout_error", {
          event_category: "monetization",
          target_type: "star_pack",
          target_id: selectedBundle.id,
          metadata: { payment_method: `crypto_${coinId}`, message: data.error },
        });
        setError(data.error || "Failed to generate deposit address.");
      }
    } catch (_) {
      trackEvent("checkout_error", {
        event_category: "monetization",
        target_type: "star_pack",
        target_id: selectedBundle?.id,
        metadata: { payment_method: `crypto_${coinId}`, message: "Network error" },
      });
      setError("Network error contacting payment gateway.");
    } finally {
      setGenerating(false);
    }
  };

  const getBundleNgnAmount = useCallback(
    (bundle) => {
      if (!bundle) return 0;
      if (bundle.price_ngn) return Math.round(Number(bundle.price_ngn));
      return Math.round(Number(bundle.price_usd || 0) * Number(bankConfig.ngn_per_usd || 1200));
    },
    [bankConfig.ngn_per_usd]
  );

  const handleBankVerify = async (e) => {
    e.preventDefault();
    if (!selectedBundle || !senderName.trim()) return;
    if (!ensureEmailVerifiedForPayment()) return;
    const ngnAmount = getBundleNgnAmount(selectedBundle);
    trackEvent("checkout_start", {
      event_category: "monetization",
      target_type: "star_pack",
      target_id: selectedBundle.id,
      value_num: selectedBundle.price_usd,
      metadata: { payment_method: "bank_transfer", stars: selectedBundle.stars, ngn_amount: ngnAmount },
    });
    setVerifyingBank(true);
    setError("");
    setBankPendingMsg("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/verify-payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          sender_name: senderName.trim(),
          amount: ngnAmount,
          payment_type: "star_topup",
          bundle_id: selectedBundle.id,
          stars_amount: selectedBundle.stars,
          ...(autoFulfill ? { auto_fulfill: autoFulfill } : {})
        })
      });
      const data = await res.json();
      if (res.status === 403 && data.requires_email_verification) {
        promptEmailVerification({ reason: "payment", email: data.email || user?.email || "" });
        return;
      }
      if (data.success) {
        await completeTopupSuccess(selectedBundle.stars, data.auto_fulfilled || null);
      } else {
        if (data.order_id) setPendingBankOrderId(data.order_id);
        setBankPendingMsg(data.message || "Transfer logged! Waiting for your bank alert — we'll auto-unlock once confirmed.");
      }
    } catch (_) {
      setError("Could not reach transfer verification service.");
    } finally {
      setVerifyingBank(false);
    }
  };

  const copyToClipboard = (text, field) => {
    if (!text) return;
    navigator.clipboard.writeText(String(text));
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2200);
  };

  const handleBack = () => {
    if (pollingStatus === "success") return handleSafeClose();
    if (tgWebOrder) return setTgWebOrder(null);
    if (cryptoDetails) return setCryptoDetails(null);
    if (paymentMode) return setPaymentMode(null);
    if (selectedBundle) return setSelectedBundle(null);
    handleSafeClose();
  };

  const panelRef = useRef(null);
  const willCloseOnBack = Boolean(pollingStatus === "success" || (!tgWebOrder && !cryptoDetails && !paymentMode && !selectedBundle));
  useSwipeBack({
    ref: panelRef,
    enabled: !isDesktop && Boolean(isActive) && !isExiting,
    keepOffscreenOnCommit: willCloseOnBack,
    onBack: handleBack
  });

  const networkInfo = cryptoDetails ? getNetworkBadge(cryptoDetails.pay_currency) : null;
  const walletDeepLink = cryptoDetails
    ? getWalletDeepLink(cryptoDetails.pay_currency, cryptoDetails.pay_address, cryptoDetails.pay_amount)
    : "#";
  const qrData = cryptoDetails
    ? getQrData(cryptoDetails.pay_currency, cryptoDetails.pay_address, cryptoDetails.pay_amount)
    : "";
  const hasBankConfigured = Boolean(bankConfig.enabled && bankConfig.account_number);
  const canTelegramStars = Boolean(tgStarsEnabled || tg?.openInvoice);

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
      {/* Glassmorphic Header */}
      <header style={topNavStyle}>
        <button onClick={handleBack} style={backBtnStyle} aria-label="Back">
          <ArrowLeft size={22} color="#f4f4f5" strokeWidth={2.2} />
        </button>
        <div style={navTitleStyle}>
          <StarMark size={16} />
          <span>Stars Balance</span>
        </div>
        <div style={{ width: "48px" }} />
      </header>

      <div ref={scrollAreaRef} style={scrollAreaStyle}>
        <div style={contentMaxStyle}>
          {/* Seamless Obsidian Balance Card */}
          <div style={walletHeroStyle}>
            <div style={walletAmbientGlowStyle} />
            <div style={{ position: "relative", zIndex: 1 }}>
              <div style={walletLabelStyle}>AVAILABLE BALANCE</div>
              <div style={walletBalanceRowStyle}>
                <StarMark size={26} />
                <span style={walletAmountTextStyle}>
                  {loadingWallet ? "—" : formatStars(starsBalance)}
                </span>
                <span style={walletUsdTagStyle}>{starsToUsd(starsBalance)}</span>
              </div>
              {(earnedStars > 0 || user?.is_creator) && (
                <div style={earnedPillStyle}>
                  <span>Creator Vault</span>
                  <span style={{ color: "#52525b" }}>·</span>
                  <StarAmount amount={earnedStars} size={11} suffix=" earned" style={{ color: "#e5e7eb", fontWeight: "700" }} />
                </div>
              )}
            </div>
            <div style={rateBadgeStyle}>
              <span style={{ color: "#8e929c" }}>RATE</span>
              <span style={{ color: "#f4f4f5", fontWeight: "700" }}>100 Stars / $1</span>
            </div>
          </div>

          {autoFulfill?.label && pollingStatus !== "success" && (
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 13px",
              borderRadius: "12px",
              background: "rgba(16, 185, 129, 0.08)",
              border: "1px solid rgba(52, 211, 153, 0.24)",
              fontSize: "12.5px",
              color: "#d1fae5",
              lineHeight: 1.45,
              marginBottom: "12px"
            }}>
              <Sparkles size={15} color="#34d399" style={{ flexShrink: 0 }} />
              <span>
                <strong>1-Step Checkout:</strong> Auto-unlocks <strong>{autoFulfill.label}</strong> immediately on confirmation. Any extra Stars stay in your wallet.
              </span>
            </div>
          )}

          {shortfall > 0 && !autoFulfill?.label && pollingStatus !== "success" && (
            <div style={shortfallBannerStyle}>
              <AlertTriangle size={15} color="#d1d5db" style={{ flexShrink: 0 }} />
              <span>
                Add <strong style={{ color: "#f4f4f5" }}>{formatStars(shortfall)} Stars</strong> to complete your transaction · Starter pack from {formatStars(MIN_STAR_DEPOSIT)} Stars ({starsToUsd(MIN_STAR_DEPOSIT)}).
              </span>
            </div>
          )}

          {!selectedBundle && !cryptoDetails && pollingStatus !== "success" && (
            <div style={tabsWrapStyle}>
              <button
                type="button"
                onClick={() => setActiveTab("buy")}
                style={{ ...tabBtnStyle, ...(activeTab === "buy" ? activeTabBtnStyle : {}) }}
              >
                <Wallet size={14} strokeWidth={2.2} />
                <span>Add Stars</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                style={{ ...tabBtnStyle, ...(activeTab === "history" ? activeTabBtnStyle : {}) }}
              >
                <History size={14} strokeWidth={2.2} />
                <span>Ledger ({ledger.length})</span>
              </button>
            </div>
          )}

          {error && <div style={errorBoxStyle}>{error}</div>}

          {pollingStatus === "success" ? (
            <div style={successCardStyle}>
              <div style={successIconCircleStyle}>
                <CheckCircle2 size={32} color="#10b981" strokeWidth={2.1} />
              </div>
              <h3 style={{ margin: "0 0 6px", fontSize: "19px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.02em" }}>
                {autoFulfilledResult?.fulfilled
                  ? `${autoFulfilledResult.label} Unlocked!`
                  : `+${formatStars(creditedAmount)} Stars Credited`}
              </h3>
              <p style={{ margin: "0 0 20px", fontSize: "13px", color: "#a1a1aa", lineHeight: 1.55 }}>
                {autoFulfilledResult?.fulfilled
                  ? `Payment confirmed and activated automatically. Remaining wallet balance: `
                  : `Updated balance: `}
                <strong style={{ color: "#f4f4f5", fontVariantNumeric: "tabular-nums" }}>
                  {formatStars(starsBalance)} Stars
                </strong>
              </p>
              <button type="button" onClick={handleSafeClose} style={primaryActionBtnStyle}>
                {autoFulfilledResult?.fulfilled ? "Start Watching" : "Done"}
              </button>
            </div>
          ) : activeTab === "history" && !selectedBundle ? (
            <div style={surfaceCardStyle}>
              {loadingWallet ? (
                <div style={emptyHistoryStyle}>
                  <Loader2 size={20} className="spin" color="#a1a1aa" />
                  <span>Loading ledger...</span>
                </div>
              ) : ledger.length === 0 ? (
                <div style={emptyHistoryStyle}>
                  <StarMark size={24} tone="muted" />
                  <span>No Star transactions recorded yet.</span>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column" }}>
                  {ledger.map((row, idx) => {
                    const delta = Number(row.stars_delta || 0);
                    const isCredit = delta >= 0;
                    return (
                      <div
                        key={row.id}
                        style={ledgerRowStyle}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "13px", fontWeight: "600", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {row.title}
                          </div>
                          <div style={{ fontSize: "11px", color: "#71717a", marginTop: "3px", fontVariantNumeric: "tabular-nums" }}>
                            {new Date(row.created_at).toLocaleDateString()} · Balance {formatStars(row.balance_after)}
                          </div>
                        </div>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "13.5px", fontWeight: "700", fontVariantNumeric: "tabular-nums", color: isCredit ? "#34d399" : "#d4d4d8", flexShrink: 0 }}>
                          <span>{isCredit ? `+${formatStars(delta)}` : `-${formatStars(Math.abs(delta))}`}</span>
                          <StarMark size={11} tone={isCredit ? "gold" : "muted"} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : cryptoDetails ? (
            <div style={surfaceCardStyle}>
              <div style={invoiceHeaderStyle}>
                <div>
                  <div style={microLabelStyle}>ORDER PACKAGE</div>
                  <div style={{ fontSize: "16px", fontWeight: "800", color: "#f4f4f5", marginTop: "3px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <StarAmount amount={selectedBundle?.stars} size={15} />
                    <span style={{ color: "#71717a", fontWeight: "500" }}>·</span>
                    <span>${selectedBundle?.price_usd}</span>
                  </div>
                </div>
                <div style={timerBadgeStyle}>{formatCountdown(countdown)}</div>
              </div>

              {networkInfo && (
                <div style={{ ...networkBannerStyle, background: networkInfo.bg, borderColor: `${networkInfo.color}38` }}>
                  <div style={{ fontSize: "11px", fontWeight: "800", color: networkInfo.color, letterSpacing: "0.02em" }}>{networkInfo.name}</div>
                  <div style={{ fontSize: "11.5px", color: "#d4d4d8", marginTop: "2px", lineHeight: 1.4 }}>{networkInfo.warning}</div>
                </div>
              )}

              <div style={detailBoxStyle}>
                <div style={detailRowStyle}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={detailLabelStyle}>EXACT DEPOSIT AMOUNT</div>
                    <div style={detailValueStyle}>
                      {cryptoDetails.pay_amount} {String(cryptoDetails.pay_currency || "").toUpperCase()}
                    </div>
                  </div>
                  <button type="button" onClick={() => copyToClipboard(cryptoDetails.pay_amount, "amt")} style={copyBtnStyle}>
                    <Copy size={13} /> {copiedField === "amt" ? "Copied" : "Copy"}
                  </button>
                </div>

                <div style={{ ...detailRowStyle, paddingTop: "12px", marginTop: "12px" }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={detailLabelStyle}>DESTINATION ADDRESS</div>
                    <div style={addressValueStyle}>{cryptoDetails.pay_address}</div>
                  </div>
                  <button type="button" onClick={() => copyToClipboard(cryptoDetails.pay_address, "addr")} style={copyBtnStyle}>
                    <Copy size={13} /> {copiedField === "addr" ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              {walletDeepLink !== "#" && (
                <a href={walletDeepLink} target="_blank" rel="noopener noreferrer" style={deepLinkBtnStyle}>
                  <ExternalLink size={14} /> Open Wallet App
                </a>
              )}

              <div style={qrWrapStyle}>
                <div style={qrWhiteFrameStyle}>
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=196x196&margin=8&data=${encodeURIComponent(qrData)}&bgcolor=ffffff`}
                    alt="Crypto Deposit QR"
                    style={{ width: "196px", height: "196px", display: "block" }}
                  />
                </div>
              </div>

              <div style={radarStyle}>
                {pollingStatus === "confirming" ? (
                  <Loader2 size={16} className="spin" color="#10b981" />
                ) : (
                  <span style={radarDotStyle} />
                )}
                <div style={{ fontSize: "12px", fontWeight: "600", color: "#d4d4d8" }}>
                  {pollingStatus === "confirming"
                    ? "Confirming on-chain settlement..."
                    : "Listening for incoming transaction..."}
                </div>
              </div>
            </div>
          ) : tgWebOrder ? (
            <div style={surfaceCardStyle}>
              <div style={invoiceHeaderStyle}>
                <div>
                  <div style={microLabelStyle}>TELEGRAM CARD / APPLE PAY / GOOGLE PAY</div>
                  <div style={{ fontSize: "16px", fontWeight: "800", color: "#f4f4f5", marginTop: "3px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <StarAmount amount={tgWebOrder.stars} size={15} />
                    <span style={{ color: "#71717a", fontWeight: "500" }}>·</span>
                    <span>{formatStars(tgWebOrder.xtr_amount)} TG Stars (~${selectedBundle?.price_usd})</span>
                  </div>
                </div>
              </div>

              <p style={{ margin: "0 0 14px", fontSize: "12.5px", color: "#a1a1aa", lineHeight: 1.55 }}>
                Complete payment in Telegram using <strong style={{ color: "#e4e4e7" }}>Card, Apple Pay, or Google Pay</strong>. This screen updates and unlocks automatically the second payment completes.
              </p>

              <a
                href={tgWebOrder.invoice_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ ...primaryActionBtnStyle, textDecoration: "none", marginBottom: "10px" }}
              >
                <ExternalLink size={15} />
                <span>Open Payment in Telegram</span>
              </a>

              <button
                type="button"
                onClick={() => copyToClipboard(tgWebOrder.invoice_url, "tg_inv")}
                style={{ ...secondaryOutlineBtnStyle, width: "100%", marginBottom: "14px" }}
              >
                <Copy size={13} />
                <span>{copiedField === "tg_inv" ? "Invoice Link Copied" : "Copy Telegram Payment Link"}</span>
              </button>

              <div style={radarStyle}>
                <span style={radarDotStyle} />
                <div style={{ fontSize: "12px", fontWeight: "600", color: "#d4d4d8" }}>
                  Listening for Telegram payment confirmation...
                </div>
              </div>
            </div>
          ) : selectedBundle ? (
            <div style={surfaceCardStyle}>
              <div style={selectedSummaryRowStyle}>
                <div>
                  <div style={microLabelStyle}>SELECTED PACKAGE</div>
                  <div style={{ fontSize: "18px", fontWeight: "800", color: "#f4f4f5", marginTop: "4px" }}>
                    <StarAmount amount={selectedBundle.stars} size={17} suffix=" Stars" />
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "18px", fontWeight: "800", color: "#f4f4f5", fontVariantNumeric: "tabular-nums" }}>
                    ${selectedBundle.price_usd}
                  </div>
                  {hasBankConfigured && (
                    <div style={{ fontSize: "11.5px", color: "#a1a1aa", marginTop: "2px", fontVariantNumeric: "tabular-nums" }}>
                      ₦{getBundleNgnAmount(selectedBundle).toLocaleString()}
                    </div>
                  )}
                </div>
              </div>

              {/* RAIL 1: Nigerian Bank Transfer (Highest conversion for local users when configured in Admin) */}
              {hasBankConfigured && (
                <div style={{ marginBottom: "14px" }}>
                  <div style={{ ...subSectionHeadingStyle, marginTop: "2px" }}>
                    <Building2 size={14} color="#34d399" />
                    <span>Bank Transfer (Nigeria · ₦{getBundleNgnAmount(selectedBundle).toLocaleString()})</span>
                  </div>
                  {paymentMode !== "bank" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError("");
                        setBankPendingMsg("");
                        setPaymentMode("bank");
                      }}
                      style={{
                        ...primaryActionBtnStyle,
                        backgroundColor: "#e4e4e7",
                        color: "#09090b"
                      }}
                    >
                      <Building2 size={15} />
                      <span>Pay ₦{getBundleNgnAmount(selectedBundle).toLocaleString()} via Bank Transfer</span>
                    </button>
                  ) : (
                    <form onSubmit={handleBankVerify} style={bankFormStyle}>
                      <div style={detailBoxStyle}>
                        <div style={detailRowStyle}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={detailLabelStyle}>BANK &amp; ACCOUNT NUMBER</div>
                            <div style={{ fontSize: "15px", fontWeight: "800", color: "#f4f4f5", marginTop: "2px", fontVariantNumeric: "tabular-nums" }}>
                              {bankConfig.account_number}
                            </div>
                            <div style={{ fontSize: "12px", color: "#a1a1aa", marginTop: "2px" }}>
                              {bankConfig.bank_name} · {bankConfig.account_name}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(bankConfig.account_number, "bank_acct")}
                            style={copyBtnStyle}
                          >
                            <Copy size={13} /> {copiedField === "bank_acct" ? "Copied" : "Copy"}
                          </button>
                        </div>
                        <div style={{ ...detailRowStyle, paddingTop: "10px", marginTop: "10px" }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={detailLabelStyle}>EXACT NAIRA AMOUNT</div>
                            <div style={{ fontSize: "15px", fontWeight: "800", color: "#34d399", marginTop: "2px", fontVariantNumeric: "tabular-nums" }}>
                              ₦{getBundleNgnAmount(selectedBundle).toLocaleString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(String(getBundleNgnAmount(selectedBundle)), "bank_amt")}
                            style={copyBtnStyle}
                          >
                            <Copy size={13} /> {copiedField === "bank_amt" ? "Copied" : "Copy"}
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        placeholder="Sender Name on your bank account (e.g. Chinedu Okafor)"
                        value={senderName}
                        onChange={(e) => setSenderName(e.target.value)}
                        style={bankInputStyle}
                        required
                      />
                      {bankPendingMsg && (
                        <div style={{
                          padding: "10px 12px",
                          borderRadius: "10px",
                          background: "rgba(251, 191, 36, 0.08)",
                          border: "1px solid rgba(251, 191, 36, 0.25)",
                          fontSize: "12px",
                          color: "#fde68a",
                          lineHeight: 1.45,
                          display: "flex",
                          alignItems: "center",
                          gap: "8px"
                        }}>
                          <RefreshCw size={13} className="spin" style={{ flexShrink: 0 }} />
                          <span>{bankPendingMsg}</span>
                        </div>
                      )}
                      <button type="submit" disabled={verifyingBank} style={primaryActionBtnStyle}>
                        {verifyingBank ? (
                          <Loader2 size={15} className="spin" />
                        ) : (
                          <CheckCircle2 size={15} />
                        )}
                        <span>{verifyingBank ? "Checking Bank Alert..." : (pendingBankOrderId ? "Re-Check Transfer Now" : "I've Sent the Transfer — Verify")}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* RAIL 2: Card / Apple Pay / Google Pay via Telegram Stars (Enabled for ALL Web & Mini App users!) */}
              {canTelegramStars && (
                <div style={{ marginBottom: "14px" }}>
                  <div style={{ ...subSectionHeadingStyle, marginTop: hasBankConfigured ? "6px" : "2px" }}>
                    <CreditCard size={14} color="#78b2e0" />
                    <span>Card / Apple Pay / Google Pay (via Telegram)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTelegramStarsPay}
                    disabled={tgInvoiceLoading}
                    style={hasBankConfigured ? secondaryOutlineBtnStyle : primaryActionBtnStyle}
                  >
                    {tgInvoiceLoading ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <StarMark size={15} tone={hasBankConfigured ? "gold" : "mono"} />
                    )}
                    <span>
                      Pay via Telegram ({formatStars(Math.max(10, Math.round(selectedBundle.price_usd * xtrPerUsd)))} TG Stars)
                    </span>
                  </button>
                </div>
              )}

              {/* RAIL 3: Crypto Settlement (Low-min BSC / TON / LTC first, live per-coin minimums) */}
              <div style={{ ...subSectionHeadingStyle, marginTop: (canTelegramStars || hasBankConfigured) ? "10px" : "2px" }}>
                <Bitcoin size={14} color="#a1a1aa" />
                <span>Crypto Settlement (Instant On-Chain)</span>
              </div>

              <div style={coinGridStyle}>
                {APP_CONFIG.cryptoOptions.map((coin) => {
                  const coinMin = Number(coinLimits?.[coin.id]?.ceil_usd || (coin.id === "usdttrc20" ? (cryptoMinUsd || 18) : 0));
                  const belowCoinMin = coinMin > 0 && Number(selectedBundle.price_usd) < coinMin;
                  return (
                    <button
                      key={coin.id}
                      type="button"
                      disabled={generating}
                      onClick={() => handleSelectCoin(coin.id)}
                      style={{
                        ...coinBtnStyle,
                        gridColumn: coin.span === 2 ? "span 2" : "span 1",
                        opacity: belowCoinMin ? 0.5 : 1,
                      }}
                      title={belowCoinMin ? `Minimum ~$${coinMin} USD on ${coin.label}` : `Pay with ${coin.label}`}
                    >
                      <span style={{ fontSize: "12.5px", fontWeight: "600", color: "#f4f4f5" }}>{coin.label}</span>
                      <span style={coinBadgeStyle}>
                        {belowCoinMin ? `Min $${coinMin}+` : coin.badge}
                      </span>
                    </button>
                  );
                })}
              </div>

              {generating && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", marginTop: "14px", fontSize: "12px", color: "#a1a1aa" }}>
                  <Loader2 size={14} className="spin" /> Creating invoice...
                </div>
              )}
            </div>
          ) : (
            <div style={bundleListStyle}>
              {STAR_BUNDLES.map((b) => {
                const isRec = recommended?.id === b.id;
                const tagText = isRec ? "Recommended" : b.tag;
                const ngnDisplay = getBundleNgnAmount(b);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setError("");
                      setBankPendingMsg("");
                      setPendingBankOrderId(null);
                      setPaymentMode(null);
                      setSelectedBundle(b);
                    }}
                    style={{
                      ...bundleRowCardStyle,
                      ...(isRec ? bundleRecStyle : {})
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                      <div style={bundleIconBoxStyle}>
                        <StarMark size={19} />
                      </div>
                      <div style={{ textAlign: "left" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontSize: "15.5px", fontWeight: "700", color: "#f4f4f5", fontVariantNumeric: "tabular-nums" }}>
                            {formatStars(b.stars)} Stars
                          </span>
                          {tagText && (
                            <span style={isRec ? recBadgeStyle : subtleTagStyle}>
                              {tagText}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "12px", color: "#71717a", marginTop: "2px" }}>
                          {hasBankConfigured ? `₦${ngnDisplay.toLocaleString()} · Bank, Telegram or Crypto` : "Telegram Card/Apple Pay or Crypto"}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={bundlePricePillStyle}>${b.price_usd}</span>
                      <ChevronRight size={16} color="#52525b" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div style={securityFooterStyle}>
            <ShieldCheck size={13} color="#71717a" />
            <span>Min. deposit {formatStars(MIN_STAR_DEPOSIT)} Stars · Instant atomic Star settlement</span>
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
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  borderRadius: "9999px"
};

const navTitleStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  fontSize: "15.5px",
  fontWeight: "700",
  letterSpacing: "-0.015em",
  color: "#f4f4f5"
};

const scrollAreaStyle = {
  flex: 1,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  padding: "14px 14px 40px"
};

const contentMaxStyle = {
  maxWidth: "460px",
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
};

const walletHeroStyle = {
  position: "relative",
  overflow: "hidden",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "20px",
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px"
};

const walletAmbientGlowStyle = {
  position: "absolute",
  inset: 0,
  background: "radial-gradient(circle at 12% 10%, rgba(255,255,255,0.05) 0%, transparent 58%)",
  pointerEvents: "none"
};

const walletLabelStyle = {
  fontSize: "10.5px",
  fontWeight: "700",
  color: "#71717a",
  letterSpacing: "0.08em",
  marginBottom: "6px"
};

const walletBalanceRowStyle = {
  display: "flex",
  alignItems: "baseline",
  gap: "8px"
};

const walletAmountTextStyle = {
  fontSize: "30px",
  fontWeight: "800",
  letterSpacing: "-0.03em",
  color: "#ffffff",
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1
};

const walletUsdTagStyle = {
  fontSize: "13px",
  fontWeight: "600",
  color: "#71717a",
  fontVariantNumeric: "tabular-nums"
};

const earnedPillStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  marginTop: "10px",
  backgroundColor: "#16181e",
  border: "none",
  padding: "5px 11px",
  borderRadius: "9999px",
  fontSize: "11.5px",
  color: "#a1a1aa"
};

const rateBadgeStyle = {
  position: "relative",
  zIndex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: "2px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "14px",
  padding: "8px 12px",
  fontSize: "10.5px",
  whiteSpace: "nowrap"
};

const shortfallBannerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "12px 16px",
  borderRadius: "16px",
  backgroundColor: "#16181e",
  border: "none",
  color: "#e5e7eb",
  fontSize: "12.5px"
};

const tabsWrapStyle = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: "4px",
  backgroundColor: "#111215",
  padding: "4px",
  borderRadius: "9999px",
  border: "none"
};

const tabBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "7px",
  padding: "9px 12px",
  borderRadius: "9999px",
  border: "none",
  background: "transparent",
  color: "#71717a",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer"
};

const activeTabBtnStyle = {
  backgroundColor: "#1b1e26",
  color: "#f4f4f5"
};

const surfaceCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "18px"
};

const bundleListStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "10px"
};

const bundleRowCardStyle = {
  width: "100%",
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "18px",
  padding: "14px 16px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  cursor: "pointer",
  color: "#f4f4f5",
  transition: "background 0.18s ease, transform 0.16s ease"
};

const bundleRecStyle = {
  backgroundColor: "#171a22",
  background: "linear-gradient(135deg, #1b1f29 0%, #111215 100%)"
};

const bundleIconBoxStyle = {
  width: "40px",
  height: "40px",
  borderRadius: "14px",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const subtleTagStyle = {
  fontSize: "10px",
  fontWeight: "700",
  padding: "2px 8px",
  borderRadius: "9999px",
  backgroundColor: "#1a1d24",
  color: "#a1a1aa",
  letterSpacing: "0.02em"
};

const recBadgeStyle = {
  ...subtleTagStyle,
  backgroundColor: "#252936",
  color: "#f4f4f5",
  border: "none"
};

const bundlePricePillStyle = {
  backgroundColor: "#181a20",
  border: "none",
  borderRadius: "9999px",
  padding: "6px 14px",
  fontSize: "13px",
  fontWeight: "700",
  color: "#f4f4f5",
  fontVariantNumeric: "tabular-nums"
};

const selectedSummaryRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  paddingBottom: "8px",
  borderBottom: "none",
  marginBottom: "14px"
};

const microLabelStyle = {
  fontSize: "10px",
  fontWeight: "700",
  color: "#71717a",
  letterSpacing: "0.08em"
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
  gap: "8px",
  cursor: "pointer"
};

const subSectionHeadingStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "12px",
  fontWeight: "600",
  color: "#a1a1aa",
  marginBottom: "10px"
};

const coinGridStyle = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: "8px"
};

const coinBtnStyle = {
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "11px 14px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "6px",
  cursor: "pointer"
};

const coinBadgeStyle = {
  fontSize: "10px",
  fontWeight: "700",
  color: "#9ca3af",
  backgroundColor: "#20232c",
  padding: "2px 8px",
  borderRadius: "9999px"
};

const secondaryOutlineBtnStyle = {
  width: "100%",
  padding: "12px 16px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#16181e",
  color: "#e5e7eb",
  fontSize: "12.5px",
  fontWeight: "600",
  cursor: "pointer"
};

const bankFormStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "14px",
  borderRadius: "18px",
  backgroundColor: "#16181e",
  border: "none"
};

const bankInputStyle = {
  padding: "12px 16px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#0e0f13",
  color: "#f4f4f5",
  fontSize: "13px",
  outline: "none"
};

const invoiceHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginBottom: "14px"
};

const timerBadgeStyle = {
  backgroundColor: "#1b1e26",
  padding: "5px 12px",
  borderRadius: "9999px",
  fontSize: "11.5px",
  fontWeight: "700",
  fontVariantNumeric: "tabular-nums",
  color: "#d4d4d8"
};

const networkBannerStyle = {
  border: "none",
  borderRadius: "14px",
  padding: "10px 14px",
  marginBottom: "12px"
};

const detailBoxStyle = {
  backgroundColor: "#16181e",
  borderRadius: "16px",
  padding: "14px",
  border: "none",
  marginBottom: "12px"
};

const detailRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px"
};

const detailLabelStyle = {
  fontSize: "10px",
  fontWeight: "700",
  color: "#71717a",
  letterSpacing: "0.06em"
};

const detailValueStyle = {
  fontSize: "14.5px",
  fontWeight: "700",
  color: "#f4f4f5",
  marginTop: "3px",
  fontVariantNumeric: "tabular-nums"
};

const addressValueStyle = {
  fontSize: "12px",
  fontWeight: "600",
  color: "#d4d4d8",
  wordBreak: "break-all",
  marginTop: "3px"
};

const copyBtnStyle = {
  backgroundColor: "#20232c",
  border: "none",
  borderRadius: "9999px",
  padding: "7px 12px",
  color: "#f4f4f5",
  fontSize: "11px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "5px",
  cursor: "pointer",
  flexShrink: 0
};

const deepLinkBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "7px",
  padding: "11px 16px",
  borderRadius: "9999px",
  backgroundColor: "#1b1e26",
  color: "#f4f4f5",
  fontSize: "12.5px",
  fontWeight: "600",
  textDecoration: "none",
  marginBottom: "12px"
};

const qrWrapStyle = {
  display: "flex",
  justifyContent: "center",
  marginBottom: "12px"
};

const qrWhiteFrameStyle = {
  backgroundColor: "#ffffff",
  padding: "10px",
  borderRadius: "16px"
};

const radarStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "11px 14px",
  borderRadius: "14px",
  backgroundColor: "rgba(16,185,129,0.09)",
  border: "none"
};

const radarDotStyle = {
  width: "8px",
  height: "8px",
  borderRadius: "50%",
  backgroundColor: "#10b981",
  boxShadow: "0 0 8px #10b981",
  flexShrink: 0
};

const ledgerRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  padding: "11px 2px"
};

const emptyHistoryStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "10px",
  padding: "32px 12px",
  color: "#71717a",
  fontSize: "13px",
  textAlign: "center"
};

const successCardStyle = {
  ...surfaceCardStyle,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  padding: "28px 18px"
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
  backgroundColor: "rgba(239,68,68,0.12)",
  border: "none",
  borderRadius: "14px",
  padding: "11px 14px",
  color: "#fca5a5",
  fontSize: "12px",
  fontWeight: "600"
};

const securityFooterStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  fontSize: "11px",
  color: "#71717a",
  marginTop: "4px"
};
