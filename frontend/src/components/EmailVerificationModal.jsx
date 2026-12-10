import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { 
  X, Mail, CheckCircle2, AlertCircle, Loader2, ArrowRight, RefreshCw, Edit2, ShieldCheck, Download,
  Film, MessageSquare, Heart, Bookmark, UserPlus, CreditCard
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import { syncVipAdFreeState } from "../utils/adManager";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import { trackEvent } from "../utils/behaviorTracker";

export default function EmailVerificationModal({
  isOpen,
  initialEmail = "",
  reason = "download",
  currentUser = null,
  onClose,
  onVerified
}) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "emailVerification");
  const presence = useMotionPresence(Boolean(isOpen), MOTION_DURATIONS.sheet);

  const [email, setEmail] = useState("");
  const [isEditingEmail, setIsEditingEmail] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [isDesktop, setIsDesktop] = useState(typeof window !== "undefined" ? window.innerWidth >= 640 : false);

  const otpInputRef = useRef(null);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const wasOpenRef = useRef(false);
  const isVerifiedRef = useRef(false);
  const otpSentRef = useRef(false);
  isVerifiedRef.current = isVerified;
  otpSentRef.current = otpSent;

  useEffect(() => {
    if (isOpen) {
      trackEvent("otp_modal_open", {
        event_category: "auth",
        target_type: "otp",
        target_id: reason,
        metadata: { has_email: Boolean(initialEmail || currentUser?.email) },
        dedupMs: 2000,
      });
    } else if (wasOpenRef.current && !isVerifiedRef.current) {
      trackEvent("otp_modal_abandon", {
        event_category: "auth",
        target_type: "otp",
        target_id: reason,
        metadata: { otp_sent: otpSentRef.current },
      });
    }
  }, [isOpen, reason, initialEmail, currentUser?.email]);

  // Initialize email from props/currentUser or restore active pending session
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      let restored = false;
      try {
        const savedStr = sessionStorage.getItem("pending_email_verification");
        if (savedStr) {
          const saved = JSON.parse(savedStr);
          const now = Date.now();
          if (saved && saved.email && (now - saved.sentAt < 15 * 60 * 1000)) {
            setEmail(saved.email);
            setIsEditingEmail(false);
            setOtpSent(true);
            setSuccessMsg(`We sent a 6-digit code to ${saved.email}`);
            const rem = Math.max(0, Math.ceil(((saved.cooldownExpiresAt || (saved.sentAt + 60000)) - now) / 1000));
            setResendCooldown(rem);
            restored = true;
          } else {
            sessionStorage.removeItem("pending_email_verification");
          }
        }
      } catch (e) {}

      if (!restored) {
        const defaultEmail = initialEmail || currentUser?.email || "";
        const isSynthetic = defaultEmail.endsWith("@internal.naijahomemade.com");
        setEmail(isSynthetic ? "" : defaultEmail);
        setIsEditingEmail(isSynthetic || !defaultEmail);
        setOtpCode("");
        setOtpSent(false);
        setError("");
        setSuccessMsg("");
        setIsVerified(false);
      }
    } else if (!isOpen) {
      wasOpenRef.current = false;
    }
  }, [isOpen, initialEmail]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Auto-focus OTP input when sent
  useEffect(() => {
    if (otpSent && otpInputRef.current) {
      otpInputRef.current.focus();
    }
  }, [otpSent]);

  if (!presence.mounted) return null;

  const getReasonConfig = () => {
    switch (reason) {
      case "story":
        return {
          title: "Verify to Watch Stories",
          subtitle: "Confirm your email address once to unlock 24-hour creator status stories.",
          badgeIcon: Film
        };
      case "comment":
        return {
          title: "Verify to Comment",
          subtitle: "Confirm your email address once to join discussions and post replies.",
          badgeIcon: MessageSquare
        };
      case "like":
        return {
          title: "Verify to Like",
          subtitle: "Confirm your email address once to like videos and comments.",
          badgeIcon: Heart
        };
      case "save":
        return {
          title: "Verify to Bookmark",
          subtitle: "Confirm your email address once to save your favorite clips to your profile.",
          badgeIcon: Bookmark
        };
      case "follow":
        return {
          title: "Verify to Follow",
          subtitle: "Confirm your email address once to follow your favorite creators.",
          badgeIcon: UserPlus
        };
      case "payment":
      case "subscribe":
      case "tip":
        return {
          title: "Verify for VIP & Payments",
          subtitle: "Confirm your email address to unlock creator subscriptions, VIP passes, and fan tipping.",
          badgeIcon: CreditCard
        };
      case "download":
        return {
          title: "Verify to Download",
          subtitle: "Confirm your email address once to unlock fast video downloads and offline clips.",
          badgeIcon: Download
        };
      case "report":
        return {
          title: "Verify to Report",
          subtitle: "Confirm your email to submit content feedback and help keep our community safe.",
          badgeIcon: ShieldCheck
        };
      default:
        return {
          title: "Email Verification",
          subtitle: "Verify your email address with a 6-digit verification code.",
          badgeIcon: Mail
        };
    }
  };

  const reasonConfig = getReasonConfig();
  const BadgeIcon = reasonConfig.badgeIcon;

  const handleSendCode = async (e) => {
    if (e) e.preventDefault();
    setError("");
    setSuccessMsg("");

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
      setError("Please enter a valid email address.");
      return;
    }

    setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/send-email-verification`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ email: cleanEmail })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send verification code");
      }

      if (data.already_verified) {
        setIsVerified(true);
        setSuccessMsg("Your email is already verified!");
        try {
          const cached = JSON.parse(localStorage.getItem("user") || "null");
          if (cached && typeof cached === "object") {
            const nextCached = { ...cached, email_verified: true };
            localStorage.setItem("user", JSON.stringify(nextCached));
            syncVipAdFreeState(nextCached);
          }
        } catch (_) {}
        window.dispatchEvent(new CustomEvent("refreshUser"));
        setTimeout(() => {
          if (onVerified) onVerified();
          handleSafeClose();
        }, 800);
        return;
      }

      setOtpSent(true);
      setIsEditingEmail(false);
      setResendCooldown(60);
      setSuccessMsg(`We sent a 6-digit code to ${cleanEmail}`);
      trackEvent("otp_code_sent", {
        event_category: "auth",
        target_type: "otp",
        target_id: reason,
        metadata: { is_resend: otpSent },
      });

      // Persist active pending verification to survive tab switching & background sleeping
      try {
        sessionStorage.setItem("pending_email_verification", JSON.stringify({
          email: cleanEmail,
          sentAt: Date.now(),
          cooldownExpiresAt: Date.now() + 60000,
          reason
        }));
      } catch (e) {}
    } catch (err) {
      trackEvent("otp_send_failed", {
        event_category: "auth",
        target_type: "otp",
        target_id: reason,
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    if (e) e.preventDefault();
    const cleanCode = otpCode.trim();
    if (!cleanCode || cleanCode.length < 6) {
      setError("Please enter the complete 6-digit code.");
      return;
    }

    setError("");
    setSuccessMsg("");
    setLoading(true);

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/verify-email-code`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ code: cleanCode })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Invalid verification code");
      }

      setIsVerified(true);
      setSuccessMsg("Email successfully verified!");
      showToast("Email verified! Ads are now disabled for your account.", "success");

      try {
        sessionStorage.removeItem("pending_email_verification");
      } catch (e) {}

      // Synchronize global user state & immediately disable ads
      if (data.user) {
        try {
          localStorage.setItem("user", JSON.stringify(data.user));
        } catch (_) {}
        syncVipAdFreeState(data.user);
        window.dispatchEvent(new CustomEvent("refreshUser", { detail: data.user }));
      } else {
        window.dispatchEvent(new CustomEvent("refreshUser"));
      }

      setTimeout(() => {
        if (onVerified) onVerified(data.user);
        handleSafeClose();
      }, 700);
    } catch (err) {
      trackEvent("otp_verify_failed", {
        event_category: "auth",
        target_type: "otp",
        target_id: reason,
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const modalContent = (
    <div 
      style={{
        ...overlayStyle,
        alignItems: isDesktop ? "center" : "flex-end",
        pointerEvents: presence.isExiting ? "none" : "auto",
        animation: presence.isExiting
          ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }} 
      onClick={handleSafeClose}
    >
      <div 
        style={{
          ...cardStyle,
          borderRadius: isDesktop ? "22px" : "24px 24px 0 0",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
          animation: presence.isExiting
            ? (isDesktop
                ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                : "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
            : (isDesktop
                ? "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                : "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
        }} 
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Top Drag Handle Indicator */}
        {!isDesktop && (
          <div style={dragHandleWrapper}>
            <div style={dragHandlePill} />
          </div>
        )}

        {/* Close Button */}
        <button 
          onClick={handleSafeClose}
          style={closeBtnStyle}
          aria-label="Close"
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.12)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.06)"}
        >
          <X size={17} color="#a1a1aa" />
        </button>

        {/* Icon & Title */}
        <div style={headerSection}>
          <div style={isVerified ? iconBadgeEmerald : iconBadgeSleek}>
            {isVerified ? (
              <CheckCircle2 size={24} color="#34d399" />
            ) : (
              <BadgeIcon size={21} strokeWidth={1.7} color="#e5e7eb" />
            )}
          </div>
          <h2 style={modalTitle}>{isVerified ? "Email Verified" : reasonConfig.title}</h2>
          <p style={modalSubtitle}>
            {isVerified 
              ? "Your account is verified. You can now download clips freely." 
              : reasonConfig.subtitle}
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div style={errorBanner}>
            <AlertCircle size={15} color="#f87171" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Success Alert */}
        {successMsg && !isVerified && (
          <div style={successBanner}>
            <CheckCircle2 size={15} color="#34d399" style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* STEP 1: Enter / Confirm Email */}
        {!otpSent && !isVerified && (
          <form onSubmit={handleSendCode} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {isEditingEmail ? (
              <div>
                <label style={labelStyle}>Email Address</label>
                <div style={inputWrapper}>
                  <Mail size={16} color="#71717a" style={inputIconStyle} />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    autoFocus
                    required
                    style={textInputStyle}
                  />
                </div>
              </div>
            ) : (
              <div style={emailPreviewCard}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: 0 }}>
                  <Mail size={16} strokeWidth={1.7} color="#d1d5db" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: "13.5px", fontWeight: "600", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingEmail(true)}
                  style={changeBtnStyle}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#232732"}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#1b1e26"}
                >
                  <Edit2 size={12} style={{ marginRight: "4px" }} />
                  Change
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                ...primaryActionBtn,
                opacity: loading ? 0.6 : 1,
                cursor: loading ? "not-allowed" : "pointer"
              }}
              onMouseEnter={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = "#ffffff";
              }}
              onMouseLeave={(e) => {
                if (!loading) e.currentTarget.style.backgroundColor = "#f4f4f5";
              }}
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="spin-animation" style={{ marginRight: "8px" }} />
                  Sending code...
                </>
              ) : (
                <>
                  Send Verification Code
                  <ArrowRight size={15} style={{ marginLeft: "8px" }} />
                </>
              )}
            </button>
          </form>
        )}

        {/* STEP 2: Enter 6-Digit Code */}
        {otpSent && !isVerified && (
          <form onSubmit={handleVerifyCode} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <label style={labelStyle}>6-Digit Verification Code</label>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sessionStorage.removeItem("pending_email_verification");
                    } catch (e) {}
                    setOtpSent(false);
                    setIsEditingEmail(true);
                    setOtpCode("");
                    setError("");
                    setSuccessMsg("");
                  }}
                  style={{ background: "none", border: "none", color: "#71717a", fontSize: "12px", cursor: "pointer", textDecoration: "underline" }}
                >
                  Change email
                </button>
              </div>
              <input
                ref={otpInputRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={otpCode}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setOtpCode(val);
                }}
                placeholder="0 0 0 0 0 0"
                style={otpInputStyle}
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading || otpCode.length < 6}
              style={{
                ...primaryActionBtn,
                opacity: loading || otpCode.length < 6 ? 0.45 : 1,
                cursor: loading || otpCode.length < 6 ? "not-allowed" : "pointer"
              }}
              onMouseEnter={(e) => {
                if (!loading && otpCode.length >= 6) e.currentTarget.style.backgroundColor = "#ffffff";
              }}
              onMouseLeave={(e) => {
                if (!loading && otpCode.length >= 6) e.currentTarget.style.backgroundColor = "#f4f4f5";
              }}
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="spin-animation" style={{ marginRight: "8px" }} />
                  Verifying...
                </>
              ) : (
                "Verify & Continue"
              )}
            </button>

            {/* Resend Cooldown */}
            <div style={{ textAlign: "center", marginTop: "2px" }}>
              {resendCooldown > 0 ? (
                <span style={{ fontSize: "12.5px", color: "#71717a" }}>
                  Resend code in <strong style={{ color: "#a1a1aa" }}>{resendCooldown}s</strong>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleSendCode}
                  disabled={loading}
                  style={resendBtnStyle}
                >
                  <RefreshCw size={12} style={{ marginRight: "5px" }} />
                  Resend verification code
                </button>
              )}
            </div>
          </form>
        )}

        {/* STEP 3: Verified Checkmark Screen */}
        {isVerified && (
          <div style={{ textAlign: "center", padding: "12px 0 6px 0" }}>
            <div style={{ fontSize: "13.5px", color: "#34d399", fontWeight: "600", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
              <CheckCircle2 size={16} />
              Unlocked! Ready to continue...
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes promptSlideUp {
          from { transform: translateY(100%); opacity: 0.9; }
          to { transform: translateY(0); opacity: 1; }
        }
        @keyframes promptFadeScale {
          from { transform: scale(0.96); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .spin-animation {
          animation: spin 1s linear infinite;
        }
      `}</style>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}

// 🖌 SLEEK, LIGHT, AIRY STYLING (Calm Black #09090b, elevated #18181b, clean zinc surfaces, soft sky accent)
const overlayStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 2000120,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  justifyContent: "center",
  padding: "0"
};

const cardStyle = {
  width: "100%",
  maxWidth: "420px",
  backgroundColor: "#0e0f13",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.32)",
  padding: "16px 20px 24px 20px",
  position: "relative",
  boxSizing: "border-box",
  color: "#f4f4f5",
  marginBottom: "env(safe-area-inset-bottom, 0px)"
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingBottom: "14px"
};

const dragHandlePill = {
  width: "36px",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.18)"
};

const closeBtnStyle = {
  position: "absolute",
  top: "14px",
  right: "14px",
  background: "#16181e",
  border: "none",
  borderRadius: "50%",
  width: "36px",
  height: "36px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const headerSection = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  marginBottom: "18px"
};

const iconBadgeSleek = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "12px"
};

const iconBadgeEmerald = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  backgroundColor: "rgba(16, 185, 129, 0.12)",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "12px"
};

const modalTitle = {
  fontFamily: "inherit",
  fontSize: "19px",
  fontWeight: "700",
  color: "#f4f4f5",
  margin: "0 0 5px 0",
  letterSpacing: "-0.02em"
};

const modalSubtitle = {
  fontSize: "13px",
  color: "#9ca3af",
  margin: 0,
  lineHeight: "1.5",
  maxWidth: "340px"
};

const labelStyle = {
  display: "block",
  fontSize: "11px",
  fontWeight: "600",
  color: "#71717a",
  marginBottom: "6px",
  textTransform: "uppercase",
  letterSpacing: "0.05em"
};

const inputWrapper = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  width: "100%"
};

const inputIconStyle = {
  position: "absolute",
  left: "16px",
  pointerEvents: "none"
};

const textInputStyle = {
  width: "100%",
  padding: "12px 16px 12px 42px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  color: "#f4f4f5",
  fontSize: "14px",
  outline: "none",
  boxSizing: "border-box"
};

const emailPreviewCard = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "11px 16px",
  backgroundColor: "#14161b",
  border: "none",
  borderRadius: "18px",
  width: "100%",
  boxSizing: "border-box"
};

const changeBtnStyle = {
  background: "#1b1e26",
  border: "none",
  color: "#e5e7eb",
  fontSize: "12px",
  fontWeight: "600",
  padding: "6px 12px",
  borderRadius: "9999px",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  transition: "all 0.15s ease"
};

const otpInputStyle = {
  width: "100%",
  padding: "13px 16px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "18px",
  color: "#f4f4f5",
  fontSize: "20px",
  fontWeight: "700",
  letterSpacing: "10px",
  textAlign: "center",
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  outline: "none",
  boxSizing: "border-box"
};

const primaryActionBtn = {
  width: "100%",
  padding: "13px 18px",
  backgroundColor: "#f3f4f6",
  border: "none",
  borderRadius: "9999px",
  color: "#0a0b0d",
  fontWeight: "700",
  fontSize: "14px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "all 0.15s ease"
};

const resendBtnStyle = {
  background: "none",
  border: "none",
  color: "#e5e7eb",
  fontSize: "12.5px",
  fontWeight: "600",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  padding: "4px",
  transition: "opacity 0.15s ease"
};

const errorBanner = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  backgroundColor: "rgba(239, 68, 68, 0.12)",
  border: "none",
  borderRadius: "14px",
  padding: "10px 14px",
  color: "#fca5a5",
  fontSize: "12.5px",
  marginBottom: "12px"
};

const successBanner = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  backgroundColor: "rgba(16, 185, 129, 0.12)",
  border: "none",
  borderRadius: "14px",
  padding: "10px 14px",
  color: "#6ee7b7",
  fontSize: "12.5px",
  marginBottom: "12px"
};
