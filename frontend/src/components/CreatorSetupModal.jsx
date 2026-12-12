import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  Mail,
  FileCheck,
  Camera,
  Upload,
  Loader2,
  Lock,
  ChevronDown,
  ChevronUp,
  Edit2,
  Video,
  TrendingUp,
  Clock,
  AlertCircle,
  RefreshCw
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { CREATOR_STAR_PRESETS, MIN_CREATOR_SUB_STARS, MAX_CREATOR_SUB_STARS, getPremiumVideoUnlockStars, formatStars, starsToUsd } from "../utils/stars";
import { showToast, openFeedbackSheet } from "../utils/toast";
import { StarMark, StarAmount } from "./StarEmblems";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import KycMediaImage from "./KycMediaImage";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import MediaPickerSheet from "./MediaPickerSheet";
import { trackEvent } from "../utils/behaviorTracker";

const COUNTRY_PRESETS = ["Nigeria", "Ghana", "United Kingdom", "United States", "South Africa"];

const BANNER_PRESETS = [
  { label: "Luxury Noir", url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80" },
  { label: "Neon Glow", url: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?w=1200&q=80" },
  { label: "Sunset Gold", url: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&q=80" },
  { label: "Cyber Velvet", url: "https://images.unsplash.com/photo-1518770660439-4636190af475?w=1200&q=80" }
];

const CATEGORIES = [
  "Model & Glamour",
  "Fitness & Wellness",
  "Baddies & Lifestyle",
  "VIP Exclusive",
  "Cosplay & Fantasy",
  "Art & Music"
];

const ID_TYPES = [
  { value: "national_id", label: "National ID / NIN" },
  { value: "passport", label: "Passport" },
  { value: "drivers_license", label: "Driver's License" },
  { value: "voters_card", label: "Voter's Card (PVC)" }
];

export default function CreatorSetupModal({ user, onClose, onSetupSuccess }) {
  const handleSafeClose = useModalHistory(true, onClose, "creatorSetup");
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

  useEffect(() => {
    trackEvent("creator_setup_open", {
      event_category: "creator",
      target_type: "creator_onboarding",
      target_id: `step_${step}`,
      value_num: step,
      dedupMs: 2500,
    });
  }, []);

  // Verification State
  const [emailVerified, setEmailVerified] = useState(Boolean(user?.email_verified));
  const [kycStatus, setKycStatus] = useState(user?.kyc_status || (user?.is_verified ? "verified" : "unverified"));
  const [step, setStep] = useState(() => {
    if (!user?.email_verified) return 1;
    if (user?.kyc_status !== "verified" && !user?.is_verified) return 2;
    return 3;
  });

  // Step 1: Email OTP State
  const [step1Email, setStep1Email] = useState(user?.email || "");
  const [isEditingEmail, setIsEditingEmail] = useState(!user?.email);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Step 2: Identity KYC State
  const [fullName, setFullName] = useState(user?.display_name || "");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [country, setCountry] = useState("Nigeria");
  const [showCustomCountry, setShowCustomCountry] = useState(false);
  const [documentType, setDocumentType] = useState("national_id");
  const [documentNumber, setDocumentNumber] = useState("");
  const [idFrontUrl, setIdFrontUrl] = useState("");
  const [idBackUrl, setIdBackUrl] = useState("");
  const [selfieUrl, setSelfieUrl] = useState("");
  const [showKycOptional, setShowKycOptional] = useState(false);
  const [localPreviews, setLocalPreviews] = useState({ id_front: "", id_back: "", selfie: "" });
  const localPreviewsRef = useRef({ id_front: "", id_back: "", selfie: "" });
  const [uploadingField, setUploadingField] = useState(null);
  const [mediaPickerConfig, setMediaPickerConfig] = useState(null); // { folder, fieldKey, title, captureMode }
  const [kycSubmitting, setKycSubmitting] = useState(false);
  const [kycRejectionReason, setKycRejectionReason] = useState(user?.kyc_rejection_reason || "");
  const [kycSubmittedAt, setKycSubmittedAt] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  // Step 3 / Step 4 State
  const [showCustomizeExtras, setShowCustomizeExtras] = useState(false);
  const [launchedUser, setLaunchedUser] = useState(null);

  const maxAdultDob = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    return d.toISOString().split("T")[0];
  }, []);

  const dobAgeStatus = useMemo(() => {
    if (!dateOfBirth) return null;
    const dob = new Date(dateOfBirth);
    if (isNaN(dob.getTime())) return "invalid";
    const ageYears = (Date.now() - dob.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
    return ageYears >= 18 ? "adult" : "minor";
  }, [dateOfBirth]);

  useEffect(() => {
    return () => {
      Object.values(localPreviewsRef.current).forEach((u) => {
        if (u) {
          try { URL.revokeObjectURL(u); } catch (_) {}
        }
      });
    };
  }, []);

  // Step 3: Creator Profile & Monetization State
  const [displayName, setDisplayName] = useState(user?.display_name || user?.username || "");
  const [category, setCategory] = useState(user?.creator_category || "Model & Glamour");
  const [bio, setBio] = useState(
    user?.creator_bio ||
      "Welcome to my official VIP hub. Subscribe for daily exclusive drops and behind-the-scenes content."
  );
  const [subscriptionPrice, setSubscriptionPrice] = useState(
    user?.subscription_price ? String(user.subscription_price) : "1500"
  );
  const [bannerUrl, setBannerUrl] = useState(user?.banner_url || BANNER_PRESETS[0].url);
  const [customBanner, setCustomBanner] = useState("");
  const [location, setLocation] = useState(user?.location || "Lagos, Nigeria");
  const [website, setWebsite] = useState(user?.website || "");
  const [twitter, setTwitter] = useState(user?.social_links?.twitter || "");
  const [instagram, setInstagram] = useState(user?.social_links?.instagram || "");
  const [telegram, setTelegram] = useState(user?.social_links?.telegram || "");

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Sync latest KYC & Email verification status from backend
  const refreshKycStatus = async (isManual = false) => {
    const token = localStorage.getItem("token");
    if (!token) return;
    if (isManual) {
      setCheckingStatus(true);
      setError("");
    }
    try {
      const r = await fetch(`${APP_CONFIG.apiUrl}/api/creator/kyc/status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!r.ok) return;
      const data = await r.json();
      const ev = Boolean(data.email_verified);
      const ks = data.kyc_status || (data.is_verified ? "verified" : "unverified");
      setEmailVerified(ev);
      setKycStatus(ks);
      setKycRejectionReason(data.kyc_rejection_reason || data.request?.rejection_reason || "");
      setKycSubmittedAt(data.request?.updated_at || data.request?.submitted_at || null);

      if (data.email && !step1Email) setStep1Email(data.email);
      if (data.request) {
        if (data.request.full_name) setFullName(data.request.full_name);
        if (data.request.date_of_birth) {
          const parsedDob = String(data.request.date_of_birth).slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(parsedDob)) setDateOfBirth(parsedDob);
        }
        if (data.request.country) {
          setCountry(data.request.country);
          setShowCustomCountry(!COUNTRY_PRESETS.includes(data.request.country));
        }
        if (data.request.document_type) setDocumentType(data.request.document_type);
        if (data.request.document_number) setDocumentNumber(data.request.document_number);
        if (data.request.id_front_url) setIdFrontUrl(data.request.id_front_url);
        if (data.request.id_back_url) setIdBackUrl(data.request.id_back_url);
        if (data.request.selfie_url) setSelfieUrl(data.request.selfie_url);
      }

      if (onSetupSuccess) {
        onSetupSuccess(
          {
            ...user,
            email_verified: ev,
            kyc_status: ks,
            is_verified: Boolean(data.is_verified),
            kyc_verified_at: data.kyc_verified_at || user?.kyc_verified_at || null,
            kyc_rejection_reason: data.kyc_rejection_reason || null
          },
          { completed: false }
        );
      }

      if (!ev) {
        setStep(1);
      } else if (ks !== "verified") {
        setStep(2);
        if (isManual && ks === "pending") {
          setSuccessMsg("Still in moderation review — we'll notify you once approved.");
        } else if (isManual && ks === "rejected") {
          setSuccessMsg("");
        }
      } else {
        setSuccessMsg("");
        setStep(3);
      }
    } catch (_) {
    } finally {
      if (isManual) setCheckingStatus(false);
    }
  };

  useEffect(() => {
    refreshKycStatus(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  // Step 1 Handlers: Send & Verify Email OTP
  const handleSendOtp = async () => {
    setError("");
    setSuccessMsg("");
    const cleanEmail = step1Email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
      setError("Please enter a valid email address.");
      return;
    }
    setOtpLoading(true);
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
      if (!res.ok) throw new Error(data.error || "Failed to send verification code");

      if (data.already_verified) {
        setEmailVerified(true);
        setStep(kycStatus === "verified" ? 3 : 2);
        return;
      }

      setOtpSent(true);
      setIsEditingEmail(false);
      setResendCooldown(60);
      setSuccessMsg(data.message || `6-digit code sent to ${cleanEmail}`);
    } catch (err) {
      trackEvent("otp_send_failed", {
        event_category: "auth",
        target_type: "otp",
        target_id: "creator_setup",
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!otpCode || otpCode.trim().length < 6) {
      setError("Please enter the 6-digit verification code sent to your email.");
      return;
    }

    setError("");
    setSuccessMsg("");
    setOtpLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/verify-email-code`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ code: otpCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Invalid verification code");

      setEmailVerified(true);
      setSuccessMsg("Email verified! Proceeding to Identity KYC verification...");
      if (data.user && onSetupSuccess) {
        onSetupSuccess(data.user, { completed: false });
      }
      setTimeout(() => {
        setSuccessMsg("");
        setStep(kycStatus === "verified" ? 3 : 2);
      }, 600);
    } catch (err) {
      trackEvent("otp_verify_failed", {
        event_category: "auth",
        target_type: "otp",
        target_id: "creator_setup",
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

  // Image Upload Helper for KYC & Banner
  const handleFileUpload = async (file, folder, targetField) => {
    if (!file) return;
    setError("");
    setUploadingField(targetField);

    if (targetField === "id_front" || targetField === "id_back" || targetField === "selfie") {
      try {
        const nextPreview = URL.createObjectURL(file);
        const oldPreview = localPreviewsRef.current[targetField];
        if (oldPreview) {
          try { URL.revokeObjectURL(oldPreview); } catch (_) {}
        }
        localPreviewsRef.current = { ...localPreviewsRef.current, [targetField]: nextPreview };
        setLocalPreviews((prev) => ({ ...prev, [targetField]: nextPreview }));
      } catch (_) {}
    }

    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("image", file);
      formData.append("folder", folder);

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/upload-image`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Image upload failed");

      if (targetField === "id_front") setIdFrontUrl(data.url);
      if (targetField === "id_back") setIdBackUrl(data.url);
      if (targetField === "selfie") setSelfieUrl(data.url);
      if (targetField === "banner") {
        setBannerUrl(data.url);
        setCustomBanner(data.url);
      }
    } catch (err) {
      trackEvent("creator_kyc_error", {
        event_category: "creator",
        target_type: "kyc",
        target_id: `upload_${targetField}`,
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setUploadingField(null);
    }
  };

  // Step 2 Handler: Submit Identity KYC
  const handleKycSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (fullName.trim().length < 3) {
      setError("Please enter your full legal name as shown on your government ID.");
      return;
    }
    if (!dateOfBirth || dobAgeStatus === "invalid") {
      setError("Please select your date of birth (must be 18+).");
      return;
    }
    if (dobAgeStatus === "minor") {
      trackEvent("creator_kyc_error", {
        event_category: "creator",
        target_type: "kyc",
        target_id: "underage",
      });
      setError("You must be at least 18 years old to verify as a Creator.");
      return;
    }
    if (!country.trim()) {
      setError("Please select your country.");
      return;
    }
    if (documentNumber.trim() && documentNumber.trim().length < 4) {
      setError("ID document number must be at least 4 characters (or leave it blank).");
      return;
    }
    if (!idFrontUrl) {
      setError("Please upload a clear photo of the front of your government ID.");
      return;
    }
    if (!selfieUrl) {
      setError("Please upload a quick verification selfie photo.");
      return;
    }

    setKycSubmitting(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/kyc/submit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          full_name: fullName.trim(),
          date_of_birth: dateOfBirth,
          country: country.trim(),
          document_type: documentType,
          document_number: documentNumber.trim() || null,
          id_front_url: idFrontUrl,
          id_back_url: idBackUrl || null,
          selfie_url: selfieUrl
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Identity KYC submission failed");

      const nextStatus = data.user?.kyc_status || data.status || "pending";
      trackEvent("creator_kyc_submit", {
        event_category: "creator",
        target_type: "kyc",
        target_id: nextStatus,
        metadata: { country: country.trim(), document_type: documentType },
      });
      setKycStatus(nextStatus);
      setKycRejectionReason("");
      setKycSubmittedAt(data.kyc?.updated_at || data.kyc?.submitted_at || new Date().toISOString());
      if (data.kyc?.id_front_url) setIdFrontUrl(data.kyc.id_front_url);
      if (data.kyc?.id_back_url) setIdBackUrl(data.kyc.id_back_url);
      if (data.kyc?.selfie_url) setSelfieUrl(data.kyc.selfie_url);

      if (data.user && onSetupSuccess) {
        onSetupSuccess(data.user, { completed: false });
      }

      if (nextStatus === "verified") {
        setSuccessMsg("Identity KYC verified! Now configure your Creator subscription pricing.");
        setTimeout(() => {
          setSuccessMsg("");
          setStep(3);
        }, 700);
      } else {
        setSuccessMsg("");
      }
    } catch (err) {
      trackEvent("creator_kyc_error", {
        event_category: "creator",
        target_type: "kyc",
        target_id: "submit_failed",
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setKycSubmitting(false);
    }
  };

  // Step 3 Handler: Final Creator Upgrade & Monetization Setup
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError("Please enter your Creator Display Name.");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const token = localStorage.getItem("token");
      if (!token) throw new Error("Please log in first");

      const finalBanner = customBanner.trim() ? customBanner.trim() : bannerUrl;

      const payload = {
        display_name: displayName.trim(),
        creator_category: category,
        creator_bio: bio.trim(),
        subscription_price: Number(subscriptionPrice) || 0,
        banner_url: finalBanner,
        location: location.trim(),
        website: website.trim(),
        social_links: {
          twitter: twitter.trim(),
          instagram: instagram.trim(),
          telegram: telegram.trim()
        }
      };

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/upgrade`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.requires_email_verification) {
          setStep(1);
        } else if (data.requires_kyc) {
          setStep(2);
        }
        throw new Error(data.error || "Failed to upgrade to creator");
      }

      setLaunchedUser(data.user);
      if (onSetupSuccess) {
        onSetupSuccess(data.user, { completed: false });
      }
      setSuccessMsg("");
      setStep(4);
    } catch (err) {
      trackEvent("creator_kyc_error", {
        event_category: "creator",
        target_type: "kyc",
        target_id: "upgrade_failed",
        metadata: { message: err.message },
      });
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const finishOnboardingWithAction = (action = "done") => {
    if (onSetupSuccess) {
      onSetupSuccess(launchedUser || user, { completed: true, action });
    } else {
      handleSafeClose();
    }
  };

  const frontPreviewSrc = localPreviews.id_front || idFrontUrl;
  const backPreviewSrc = localPreviews.id_back || idBackUrl;
  const selfiePreviewSrc = localPreviews.selfie || selfieUrl;
  const readyPhotosCount = (idFrontUrl ? 1 : 0) + (selfieUrl ? 1 : 0);

  return createPortal(
    <div style={fullscreenContainerStyle}>
      {/* Top Glassmorphic Navigation Bar */}
      <div style={topNavStyle}>
        <button
          onClick={() => (step === 4 ? finishOnboardingWithAction("done") : handleSafeClose())}
          style={navBackBtnStyle}
          aria-label="Back"
        >
          <ArrowLeft size={22} strokeWidth={2.2} color="#f4f4f5" />
        </button>

        <span style={topNavTitleStyle}>
          {step === 4 ? "Creator Profile Ready" : "Creator Onboarding"}
        </span>

        <div style={{ width: "48px" }} />
      </div>

      {/* Seamless Floating 3-Step Track */}
      {step < 4 && (
        <div style={stepperContainerStyle}>
          <div style={stepperInnerStyle}>
            <button
              type="button"
              onClick={() => setStep(1)}
              style={{
                ...stepPillStyle,
                backgroundColor: step === 1 ? "#1b1e26" : "transparent",
                color: emailVerified ? "#34d399" : step === 1 ? "#f4f4f5" : "#71717a"
              }}
            >
              {emailVerified ? <CheckCircle2 size={13} color="#34d399" /> : <Mail size={13} />}
              <span>1. Email</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (emailVerified) setStep(2);
              }}
              style={{
                ...stepPillStyle,
                cursor: emailVerified ? "pointer" : "not-allowed",
                opacity: emailVerified ? 1 : 0.48,
                backgroundColor: step === 2 ? "#1b1e26" : "transparent",
                color:
                  kycStatus === "verified"
                    ? "#34d399"
                    : kycStatus === "pending"
                      ? "#f59e0b"
                      : kycStatus === "rejected"
                        ? "#fb7185"
                        : step === 2
                          ? "#f4f4f5"
                          : "#71717a"
              }}
            >
              {kycStatus === "verified" ? (
                <CheckCircle2 size={13} color="#34d399" />
              ) : kycStatus === "pending" ? (
                <Clock size={13} color="#f59e0b" />
              ) : kycStatus === "rejected" ? (
                <AlertCircle size={13} color="#fb7185" />
              ) : (
                <FileCheck size={13} />
              )}
              <span>2. 18+ ID</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (emailVerified && kycStatus === "verified") setStep(3);
              }}
              style={{
                ...stepPillStyle,
                cursor: emailVerified && kycStatus === "verified" ? "pointer" : "not-allowed",
                opacity: emailVerified && kycStatus === "verified" ? 1 : 0.48,
                backgroundColor: step === 3 ? "#1b1e26" : "transparent",
                color: step === 3 ? "#e5c16c" : "#71717a"
              }}
            >
              <Sparkles size={13} color={step === 3 ? "#e5c16c" : "currentColor"} />
              <span>3. Monetize</span>
            </button>
          </div>
        </div>
      )}

      <div ref={scrollAreaRef} style={scrollAreaStyle}>
        <div key={`creator-step-${step}`} style={innerContentStyle}>
          {error && (
            <div style={{ ...errorBannerStyle, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
              <span style={{ flex: 1 }}>{error}</span>
              <button
                type="button"
                onClick={() => openFeedbackSheet({ category: "kyc", summary: error })}
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                  color: "#f3f4f6",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "5px 11px",
                  fontSize: "11.5px",
                  fontWeight: "600",
                  cursor: "pointer",
                  flexShrink: 0
                }}
              >
                Report issue
              </button>
            </div>
          )}

          {successMsg && (
            <div style={successBannerStyle}>
              <CheckCircle2 size={16} color="#34d399" style={{ flexShrink: 0 }} />
              <span>{successMsg}</span>
            </div>
          )}

          {/* =====================================================
              STEP 1: EMAIL VERIFICATION
          ===================================================== */}
          {step === 1 && (
            <div style={stepCardStyle}>
              <div style={stepIconCircleStyle}>
                <Mail size={22} color="#e5c16c" strokeWidth={1.85} />
              </div>
              <h3 style={stepHeadingStyle}>Confirm Your Email</h3>
              <p style={stepDescStyle}>
                We send a quick 6-digit code to keep payouts secure and protect your creator profile.
              </p>

              {isEditingEmail ? (
                <div style={{ ...fieldGroupStyle, width: "100%", textAlign: "left" }}>
                  <label style={labelStyle}>Email Address</label>
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={step1Email}
                    onChange={(e) => setStep1Email(e.target.value)}
                    style={inputStyle}
                  />
                </div>
              ) : (
                <div style={emailBadgeBoxRowStyle}>
                  <div style={{ minWidth: 0, textAlign: "left" }}>
                    <span style={{ fontSize: "10.5px", fontWeight: "700", letterSpacing: "0.08em", color: "#71717a", textTransform: "uppercase", display: "block" }}>
                      Account Email
                    </span>
                    <strong style={{ fontSize: "14px", color: "#f4f4f5", fontWeight: "600", wordBreak: "break-all" }}>
                      {step1Email || "No email on file"}
                    </strong>
                  </div>
                  {!emailVerified && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingEmail(true);
                        setOtpSent(false);
                      }}
                      style={inlineEditPillStyle}
                    >
                      <Edit2 size={12} />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
              )}

              {emailVerified ? (
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "12px", marginTop: "6px" }}>
                  <div style={verifiedNoticeStyle}>
                    <CheckCircle2 size={17} color="#34d399" style={{ flexShrink: 0 }} />
                    <span>Your email address is verified.</span>
                  </div>
                  <button
                    type="button"
                    className="nhm-tactile"
                    onClick={() => setStep(kycStatus === "verified" ? 3 : 2)}
                    style={primaryActionBtnStyle}
                  >
                    Continue to 18+ Verification
                  </button>
                </div>
              ) : !otpSent ? (
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={handleSendOtp}
                  disabled={otpLoading}
                  style={primaryActionBtnStyle}
                >
                  {otpLoading ? (
                    <span style={flexCenterGapStyle}>
                      <Loader2 size={17} className="spin" /> Sending Code...
                    </span>
                  ) : (
                    "Send 6-Digit Code"
                  )}
                </button>
              ) : (
                <form onSubmit={handleVerifyOtp} style={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%" }}>
                  <div style={{ ...fieldGroupStyle, textAlign: "left" }}>
                    <label style={labelStyle}>Enter 6-Digit Code</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                      style={{
                        ...inputStyle,
                        textAlign: "center",
                        fontSize: "22px",
                        fontWeight: "800",
                        letterSpacing: "8px",
                        fontVariantNumeric: "tabular-nums"
                      }}
                    />
                  </div>

                  <button type="submit" className="nhm-tactile" disabled={otpLoading || otpCode.length < 6} style={primaryActionBtnStyle}>
                    {otpLoading ? (
                      <span style={flexCenterGapStyle}>
                        <Loader2 size={17} className="spin" /> Verifying...
                      </span>
                    ) : (
                      "Verify & Continue"
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={resendCooldown > 0 || otpLoading}
                    onClick={handleSendOtp}
                    style={secondaryGhostBtnStyle}
                  >
                    {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend Verification Code"}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* =====================================================
              STEP 2: QUICK 18+ IDENTITY KYC (UNDER 60 SECONDS)
          ===================================================== */}
          {step === 2 && (
            <form onSubmit={handleKycSubmit} style={stepCardStyle}>
              <div style={stepIconCircleStyle}>
                {kycStatus === "pending" ? (
                  <Clock size={22} color="#f59e0b" strokeWidth={1.85} />
                ) : kycStatus === "rejected" ? (
                  <AlertCircle size={22} color="#fb7185" strokeWidth={1.85} />
                ) : (
                  <ShieldCheck size={22} color="#e5c16c" strokeWidth={1.85} />
                )}
              </div>
              <h3 style={stepHeadingStyle}>
                {kycStatus === "pending"
                  ? "Identity Under Review"
                  : kycStatus === "rejected"
                    ? "Update Your 18+ Verification"
                    : "Quick 18+ Identity Check"}
              </h3>
              <p style={stepDescStyle}>
                {kycStatus === "pending"
                  ? "Our moderation team is reviewing your ID photo and selfie. We will notify you as soon as monetization unlocks."
                  : kycStatus === "rejected"
                    ? "Update any unclear details or photos below and resubmit in seconds."
                    : "Upload 1 photo of your Government ID and a quick selfie — takes under a minute."}
              </p>

              {kycStatus === "verified" ? (
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "12px", marginTop: "4px" }}>
                  <div style={verifiedNoticeStyle}>
                    <CheckCircle2 size={17} color="#34d399" style={{ flexShrink: 0 }} />
                    <span>Identity Verified. Creator monetization is unlocked.</span>
                  </div>
                  <button type="button" className="nhm-tactile" onClick={() => setStep(3)} style={primaryActionBtnStyle}>
                    Continue to Pricing &amp; Launch
                  </button>
                </div>
              ) : kycStatus === "pending" ? (
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "14px", marginTop: "4px", textAlign: "left" }}>
                  <div style={{
                    width: "100%",
                    backgroundColor: "rgba(245, 158, 11, 0.1)",
                    color: "#fde68a",
                    padding: "12px 14px",
                    borderRadius: "16px",
                    fontSize: "12.5px",
                    fontWeight: "600",
                    display: "flex",
                    alignItems: "center",
                    gap: "9px",
                    boxSizing: "border-box"
                  }}>
                    <Clock size={16} color="#f59e0b" style={{ flexShrink: 0 }} />
                    <span>
                      Submitted for 18+ review
                      {kycSubmittedAt ? ` on ${new Date(kycSubmittedAt).toLocaleDateString()}` : ""}.
                    </span>
                  </div>

                  {(frontPreviewSrc || selfiePreviewSrc) && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      {frontPreviewSrc && (
                        <div style={uploadBoxStyle}>
                          <span style={{ fontSize: "11.5px", fontWeight: "700", color: "#d4d4d8" }}>Front of ID</span>
                          <div style={previewThumbWrapStyle}>
                            <KycMediaImage src={frontPreviewSrc} alt="ID Front" style={previewThumbImgStyle} />
                            <span style={uploadedBadgeStyle}>Submitted</span>
                          </div>
                        </div>
                      )}
                      {selfiePreviewSrc && (
                        <div style={uploadBoxStyle}>
                          <span style={{ fontSize: "11.5px", fontWeight: "700", color: "#d4d4d8" }}>Selfie</span>
                          <div style={previewThumbWrapStyle}>
                            <KycMediaImage src={selfiePreviewSrc} alt="Selfie" style={previewThumbImgStyle} />
                            <span style={uploadedBadgeStyle}>Submitted</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div style={privacyNoteBoxStyle}>
                    <Lock size={14} color="#71717a" style={{ flexShrink: 0 }} />
                    <span>
                      Only moderators reviewing your application can access these private images. You can still publish free community videos while waiting.
                    </span>
                  </div>

                  <button
                    type="button"
                    className="nhm-tactile"
                    disabled={checkingStatus}
                    onClick={() => refreshKycStatus(true)}
                    style={primaryActionBtnStyle}
                  >
                    <span style={flexCenterGapStyle}>
                      <RefreshCw size={15} style={{ animation: checkingStatus ? "spin 1s linear infinite" : "none" }} />
                      {checkingStatus ? "Checking Status..." : "Check Verification Status"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSafeClose}
                    style={secondaryGhostBtnStyle}
                  >
                    Done for now
                  </button>
                </div>
              ) : (
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "15px", textAlign: "left" }}>
                  {kycStatus === "rejected" && (
                    <div style={{
                      width: "100%",
                      backgroundColor: "rgba(244, 63, 94, 0.11)",
                      color: "#fecdd3",
                      padding: "12px 14px",
                      borderRadius: "14px",
                      fontSize: "12.5px",
                      lineHeight: 1.45,
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "9px",
                      boxSizing: "border-box"
                    }}>
                      <AlertCircle size={16} color="#fb7185" style={{ flexShrink: 0, marginTop: "2px" }} />
                      <div>
                        <strong style={{ display: "block", color: "#fda4af", marginBottom: "2px" }}>
                          Previous submission needs an update
                        </strong>
                        <span>{kycRejectionReason || "Please re-upload clearer ID & selfie photos matching your details."}</span>
                      </div>
                    </div>
                  )}
                  {/* 2 Quick Identity Inputs */}
                  <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "10px" }}>
                    <div style={fieldGroupStyle}>
                      <label style={labelStyle}>Full Legal Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="As on your ID"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                    <div style={fieldGroupStyle}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                        <label style={labelStyle}>Date of Birth *</label>
                        {dobAgeStatus === "adult" && (
                          <span style={{ fontSize: "10.5px", fontWeight: "700", color: "#34d399" }}>18+ OK</span>
                        )}
                        {dobAgeStatus === "minor" && (
                          <span style={{ fontSize: "10.5px", fontWeight: "700", color: "#fca5a5" }}>18+ only</span>
                        )}
                      </div>
                      <input
                        type="date"
                        required
                        max={maxAdultDob}
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  {/* Country 1-Tap Pills */}
                  <div style={fieldGroupStyle}>
                    <label style={labelStyle}>Country *</label>
                    <div style={categoryChipsContainer}>
                      {COUNTRY_PRESETS.map((c) => {
                        const selected = !showCustomCountry && country === c;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              setShowCustomCountry(false);
                              setCountry(c);
                            }}
                            style={{
                              ...chipStyle,
                              padding: "7px 12px",
                              backgroundColor: selected ? "#f3f4f6" : "#16181e",
                              color: selected ? "#0a0b0d" : "#a1a1aa"
                            }}
                          >
                            {c}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          setShowCustomCountry(true);
                          if (COUNTRY_PRESETS.includes(country)) setCountry("");
                        }}
                        style={{
                          ...chipStyle,
                          padding: "7px 12px",
                          backgroundColor: showCustomCountry ? "#f3f4f6" : "#16181e",
                          color: showCustomCountry ? "#0a0b0d" : "#a1a1aa"
                        }}
                      >
                        Other
                      </button>
                    </div>
                    {showCustomCountry && (
                      <input
                        type="text"
                        required
                        placeholder="Enter your country"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        style={{ ...inputStyle, marginTop: "4px" }}
                      />
                    )}
                  </div>

                  {/* Government ID Type 2x2 Quick Pills */}
                  <div style={fieldGroupStyle}>
                    <label style={labelStyle}>Government ID Type *</label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                      {ID_TYPES.map((t) => {
                        const active = documentType === t.value;
                        return (
                          <button
                            key={t.value}
                            type="button"
                            onClick={() => setDocumentType(t.value)}
                            style={{
                              padding: "10px 12px",
                              borderRadius: "14px",
                              border: "none",
                              backgroundColor: active ? "#f3f4f6" : "#16181e",
                              color: active ? "#0a0b0d" : "#d4d4d8",
                              fontSize: "12.5px",
                              fontWeight: "600",
                              textAlign: "left",
                              cursor: "pointer",
                              transition: "background-color 0.18s ease, color 0.18s ease"
                            }}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Required 2-Photo Upload Checklist */}
                  <div style={fieldGroupStyle}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <label style={labelStyle}>Photo Verification *</label>
                      <span style={{
                        fontSize: "11px",
                        fontWeight: "700",
                        fontVariantNumeric: "tabular-nums",
                        color: readyPhotosCount === 2 ? "#34d399" : "#a1a1aa"
                      }}>
                        {readyPhotosCount}/2 photos ready
                      </span>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      {/* 1. Front of ID */}
                      <div style={uploadBoxStyle}>
                        <span style={{ fontSize: "12.5px", fontWeight: "700", color: "#f4f4f5" }}>1. Front of ID</span>
                        {frontPreviewSrc ? (
                          <div style={previewThumbWrapStyle}>
                            <KycMediaImage src={frontPreviewSrc} alt="ID Front" style={previewThumbImgStyle} />
                            <span style={uploadedBadgeStyle}>Ready</span>
                          </div>
                        ) : (
                          <span style={{ fontSize: "11px", color: "#71717a", lineHeight: 1.35 }}>
                            Clear photo showing name &amp; photo
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setMediaPickerConfig({
                              folder: "kyc",
                              fieldKey: "id_front",
                              title: "Front of Government ID",
                              captureMode: "environment"
                            })
                          }
                          style={uploadTriggerBtnStyle}
                        >
                          {uploadingField === "id_front" ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Upload size={14} />
                          )}
                          <span>{idFrontUrl ? "Change ID" : "Upload ID"}</span>
                        </button>
                      </div>

                      {/* 2. Quick Verification Selfie */}
                      <div style={uploadBoxStyle}>
                        <span style={{ fontSize: "12.5px", fontWeight: "700", color: "#f4f4f5" }}>2. Quick Selfie</span>
                        {selfiePreviewSrc ? (
                          <div style={previewThumbWrapStyle}>
                            <KycMediaImage src={selfiePreviewSrc} alt="Selfie" style={previewThumbImgStyle} />
                            <span style={uploadedBadgeStyle}>Ready</span>
                          </div>
                        ) : (
                          <span style={{ fontSize: "11px", color: "#71717a", lineHeight: 1.35 }}>
                            Face matching your uploaded ID
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setMediaPickerConfig({
                              folder: "kyc",
                              fieldKey: "selfie",
                              title: "Quick Verification Selfie",
                              captureMode: "user"
                            })
                          }
                          style={uploadTriggerBtnStyle}
                        >
                          {uploadingField === "selfie" ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Camera size={14} />
                          )}
                          <span>{selfieUrl ? "Retake" : "Take Selfie"}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Collapsible Optional KYC Details (Document Number & ID Back) */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowKycOptional((v) => !v)}
                      style={optionalToggleBtnStyle}
                    >
                      <span>Add ID number or back of ID (optional)</span>
                      {showKycOptional ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>

                    {showKycOptional && (
                      <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "10px" }}>
                        <div style={fieldGroupStyle}>
                          <label style={labelStyle}>ID / Document Number (Optional)</label>
                          <input
                            type="text"
                            placeholder="Optional if visible on ID photo"
                            value={documentNumber}
                            onChange={(e) => setDocumentNumber(e.target.value)}
                            style={inputStyle}
                          />
                        </div>

                        <div style={uploadBoxStyle}>
                          <span style={{ fontSize: "12px", fontWeight: "700", color: "#f4f4f5" }}>Back of ID (Optional)</span>
                          {backPreviewSrc ? (
                            <div style={previewThumbWrapStyle}>
                              <KycMediaImage src={backPreviewSrc} alt="ID Back" style={previewThumbImgStyle} />
                              <span style={uploadedBadgeStyle}>Ready</span>
                            </div>
                          ) : (
                            <span style={{ fontSize: "11px", color: "#71717a" }}>Only if relevant details are on the back</span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setMediaPickerConfig({
                                folder: "kyc",
                                fieldKey: "id_back",
                                title: "Back of ID",
                                captureMode: "environment"
                              })
                            }
                            style={uploadTriggerBtnStyle}
                          >
                            {uploadingField === "id_back" ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <Upload size={14} />
                            )}
                            <span>{idBackUrl ? "Change Back Photo" : "Upload Back Photo"}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div style={privacyNoteBoxStyle}>
                    <Lock size={14} color="#71717a" style={{ flexShrink: 0 }} />
                    <span>
                      Documents stay encrypted &amp; private — never visible on your public creator profile.
                    </span>
                  </div>

                  <button
                    type="submit"
                    className="nhm-tactile"
                    disabled={kycSubmitting || Boolean(uploadingField)}
                    style={primaryActionBtnStyle}
                  >
                    {kycSubmitting ? (
                      <span style={flexCenterGapStyle}>
                        <Loader2 size={17} className="spin" /> Submitting for Review...
                      </span>
                    ) : kycStatus === "rejected" ? (
                      "Resubmit for Review"
                    ) : (
                      "Submit for Review"
                    )}
                  </button>
                </div>
              )}
            </form>
          )}

          {/* =====================================================
              STEP 3: STREAMLINED MONETIZATION & PROFILE SETUP
          ===================================================== */}
          {step === 3 && (
            <form onSubmit={handleSubmit} style={formStyle}>
              <div style={verifiedNoticeStyle}>
                <CheckCircle2 size={17} color="#34d399" style={{ flexShrink: 0 }} />
                <span>Email &amp; 18+ Identity Verified — Ready to Launch</span>
              </div>

              {/* Essential 1: Display Name */}
              <div style={fieldGroupStyle}>
                <label style={labelStyle}>Creator / Stage Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Queen Bella"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  style={inputStyle}
                />
              </div>

              {/* Essential 2: Category */}
              <div style={fieldGroupStyle}>
                <label style={labelStyle}>Primary Category / Niche</label>
                <div style={categoryChipsContainer}>
                  {CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => setCategory(cat)}
                        style={{
                          ...chipStyle,
                          backgroundColor: active ? "#f3f4f6" : "#16181e",
                          color: active ? "#0a0b0d" : "#a1a1aa"
                        }}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Essential 3: Monthly VIP Star Rate */}
              <div style={fieldGroupStyle}>
                <label style={labelStyle}>Monthly VIP Price (Stars · 100 Stars = $1)</label>
                <div style={{ position: "relative" }}>
                  <span style={{ ...currencyPrefixStyle, display: "inline-flex", alignItems: "center" }}>
                    <StarMark size={14} tone="gold" />
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    placeholder="1500 (Set 0 for Free Profile)"
                    value={subscriptionPrice}
                    onChange={(e) => setSubscriptionPrice(e.target.value)}
                    style={{ ...inputStyle, paddingLeft: "38px", fontVariantNumeric: "tabular-nums" }}
                  />
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "4px" }}>
                  <button
                    type="button"
                    onClick={() => setSubscriptionPrice("0")}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "9999px",
                      border: "none",
                      backgroundColor: Number(subscriptionPrice) === 0 ? "#f3f4f6" : "#16181e",
                      color: Number(subscriptionPrice) === 0 ? "#0a0b0d" : "#d4d4d8",
                      fontSize: "12px",
                      fontWeight: "700",
                      cursor: "pointer",
                      transition: "background-color 0.18s ease"
                    }}
                  >
                    Free
                  </button>
                  {CREATOR_STAR_PRESETS.map((preset) => {
                    const selected = Number(subscriptionPrice) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSubscriptionPrice(String(preset))}
                        style={{
                          padding: "6px 12px",
                          borderRadius: "9999px",
                          border: "none",
                          backgroundColor: selected ? "#f3f4f6" : "#16181e",
                          color: selected ? "#0a0b0d" : "#d4d4d8",
                          fontSize: "12px",
                          fontWeight: "700",
                          cursor: "pointer",
                          transition: "background-color 0.18s ease"
                        }}
                      >
                        <StarAmount amount={preset} size={11} tone={selected ? "mono" : "muted"} />
                      </button>
                    );
                  })}
                </div>
                <span style={hintStyle}>
                  {Number(subscriptionPrice) > 0
                    ? (Number(subscriptionPrice) < MIN_CREATOR_SUB_STARS || Number(subscriptionPrice) > MAX_CREATOR_SUB_STARS
                        ? `Paid VIP tier must be between ${MIN_CREATOR_SUB_STARS.toLocaleString()} and ${MAX_CREATOR_SUB_STARS.toLocaleString()} Stars/month (or 0 for Free).`
                        : `Fans spend ${formatStars(subscriptionPrice)} Stars/month (${starsToUsd(subscriptionPrice)} USD) for unlimited VIP drops · Single-clip PPV unlock: ${getPremiumVideoUnlockStars(subscriptionPrice)} Stars.`)
                    : "Fans can follow for free and send gifts or unlock individual VIP clips with Stars."}
                </span>
              </div>

              {/* Essential 4: Bio */}
              <div style={fieldGroupStyle}>
                <label style={labelStyle}>Creator Bio</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  placeholder="Tell fans what exclusive content they get..."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  style={textareaStyle}
                />
                <span style={characterCountStyle}>{bio.length}/400</span>
              </div>

              {/* Optional Collapsible Cover Banner & Social Links */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowCustomizeExtras((v) => !v)}
                  style={optionalToggleBtnStyle}
                >
                  <span>Customize cover banner &amp; social links (optional)</span>
                  {showCustomizeExtras ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>

                {showCustomizeExtras && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "14px", marginTop: "12px" }}>
                    <div style={fieldGroupStyle}>
                      <label style={labelStyle}>Profile Cover Banner</label>
                      <div
                        style={{
                          ...bannerPreviewStyle,
                          backgroundImage: `url(${customBanner.trim() || bannerUrl})`
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setMediaPickerConfig({
                              folder: "banners",
                              fieldKey: "banner",
                              title: "Upload Custom Cover",
                              captureMode: "environment"
                            })
                          }
                          style={bannerUploadOverlayBtnStyle}
                        >
                          {uploadingField === "banner" ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <Camera size={13} />
                          )}
                          <span>{uploadingField === "banner" ? "Uploading..." : "Upload Cover"}</span>
                        </button>
                      </div>
                      <div style={presetRowStyle}>
                        {BANNER_PRESETS.map((preset) => {
                          const isSelected = bannerUrl === preset.url && !customBanner;
                          return (
                            <button
                              type="button"
                              key={preset.label}
                              onClick={() => {
                                setBannerUrl(preset.url);
                                setCustomBanner("");
                              }}
                              style={{
                                ...presetBtnStyle,
                                backgroundColor: isSelected ? "#f3f4f6" : "#16181e",
                                color: isSelected ? "#0a0b0d" : "#d4d4d8"
                              }}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div style={fieldGroupStyle}>
                      <label style={labelStyle}>Social Links</label>
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <input
                          type="text"
                          placeholder="Instagram username"
                          value={instagram}
                          onChange={(e) => setInstagram(e.target.value)}
                          style={inputStyle}
                        />
                        <input
                          type="text"
                          placeholder="X / Twitter handle"
                          value={twitter}
                          onChange={(e) => setTwitter(e.target.value)}
                          style={inputStyle}
                        />
                        <input
                          type="text"
                          placeholder="Telegram Channel / Handle"
                          value={telegram}
                          onChange={(e) => setTelegram(e.target.value)}
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <div style={fieldGroupStyle}>
                        <label style={labelStyle}>Location</label>
                        <input
                          type="text"
                          placeholder="Lagos, Nigeria"
                          value={location}
                          onChange={(e) => setLocation(e.target.value)}
                          style={inputStyle}
                        />
                      </div>
                      <div style={fieldGroupStyle}>
                        <label style={labelStyle}>Website / Link</label>
                        <input
                          type="url"
                          placeholder="https://yourlink.com"
                          value={website}
                          onChange={(e) => setWebsite(e.target.value)}
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Perks Summary */}
              <div style={guaranteeCardStyle}>
                <ShieldCheck size={18} color="#e5c16c" style={{ flexShrink: 0 }} />
                <div style={{ fontSize: "12px", color: "#a1a1aa", lineHeight: 1.48 }}>
                  <b style={{ color: "#f4f4f5" }}>Instant Creator Access:</b> Unlocks verified badge, Star VIP subscriptions, collectible fan gifts, and 20 daily video uploads.
                </div>
              </div>

              {/* Submit Button */}
              <button type="submit" className="nhm-tactile" disabled={isLoading} style={submitBtnStyle}>
                {isLoading ? (
                  <div style={flexCenterGapStyle}>
                    <Loader2 size={17} className="spin" />
                    <span>Activating Creator Account...</span>
                  </div>
                ) : (
                  <div style={flexCenterGapStyle}>
                    <Sparkles size={16} />
                    <span>Launch Creator Profile</span>
                  </div>
                )}
              </button>
            </form>
          )}

          {/* =====================================================
              STEP 4: CALM ONBOARDING WELCOME SCREEN
          ===================================================== */}
          {step === 4 && (
            <div style={stepCardStyle}>
              <div style={{ ...stepIconCircleStyle, backgroundColor: "rgba(16, 185, 129, 0.14)", width: "56px", height: "56px", borderRadius: "20px" }}>
                <CheckCircle2 size={28} color="#34d399" strokeWidth={2} />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px", justifyContent: "center" }}>
                <h3 style={stepHeadingStyle}>{displayName || user?.username}</h3>
                <TwitterVerifiedBadge size={17} />
              </div>

              <p style={stepDescStyle}>
                Your verified creator profile and Star monetization tools are now live.
              </p>

              <div style={emailBadgeBoxStyle}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "13px" }}>
                  <span style={{ color: "#a1a1aa" }}>VIP Monthly Tier</span>
                  <span style={{ color: "#f4f4f5", fontWeight: "700" }}>
                    {Number(subscriptionPrice) > 0 ? (
                      <StarAmount amount={subscriptionPrice} size={12} suffix={` Stars (${starsToUsd(subscriptionPrice)})`} />
                    ) : (
                      "Free Public Profile"
                    )}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "13px", marginTop: "6px" }}>
                  <span style={{ color: "#a1a1aa" }}>Daily Upload Limit</span>
                  <span style={{ color: "#34d399", fontWeight: "700" }}>20 videos / 24h</span>
                </div>
              </div>

              <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "10px", marginTop: "4px" }}>
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => finishOnboardingWithAction("upload")}
                  style={primaryActionBtnStyle}
                >
                  <span style={flexCenterGapStyle}>
                    <Video size={16} />
                    <span>Upload Your First Video</span>
                  </span>
                </button>

                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => finishOnboardingWithAction("studio")}
                  style={secondaryGhostBtnStyle}
                >
                  <span style={flexCenterGapStyle}>
                    <TrendingUp size={15} />
                    <span>Open Creator Studio</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => finishOnboardingWithAction("done")}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#71717a",
                    fontSize: "13px",
                    fontWeight: "600",
                    padding: "8px",
                    cursor: "pointer"
                  }}
                >
                  Done, go back to profile
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <MediaPickerSheet
        isOpen={Boolean(mediaPickerConfig)}
        onClose={() => setMediaPickerConfig(null)}
        mediaType="image"
        captureMode={mediaPickerConfig?.captureMode || "environment"}
        title={mediaPickerConfig?.title || "Choose photo"}
        subtitle="Select a photo source from your device"
        onSelectFile={(file) => {
          if (mediaPickerConfig) {
            handleFileUpload(file, mediaPickerConfig.folder, mediaPickerConfig.fieldKey);
          }
        }}
      />
    </div>,
    document.body
  );
}

// 🖌 Calm Fluid Obsidian Styles (Borderless Tiered Hierarchy)
const fullscreenContainerStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 1000220,
  backgroundColor: "#0a0b0d",
  color: "#f4f4f5",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  animation: "nhmCommentFadeIn 0.2s ease-out"
};

const topNavStyle = {
  height: "54px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "0 12px",
  borderBottom: "none",
  backgroundColor: "rgba(10, 11, 13, 0.88)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  flexShrink: 0
};

const navBackBtnStyle = {
  background: "none",
  border: "none",
  color: "#f4f4f5",
  cursor: "pointer",
  minWidth: "48px",
  minHeight: "48px",
  width: "48px",
  height: "48px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "0",
  borderRadius: "9999px",
  outline: "none",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const topNavTitleStyle = {
  fontSize: "15.5px",
  fontWeight: "700",
  color: "#f4f4f5",
  letterSpacing: "-0.015em"
};

const stepperContainerStyle = {
  backgroundColor: "#0a0b0d",
  borderBottom: "none",
  padding: "6px 16px 10px",
  display: "flex",
  justifyContent: "center",
  flexShrink: 0
};

const stepperInnerStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "4px",
  width: "100%",
  maxWidth: "460px",
  backgroundColor: "#111215",
  padding: "4px",
  borderRadius: "9999px"
};

const stepPillStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  padding: "8px 10px",
  borderRadius: "9999px",
  border: "none",
  fontSize: "12px",
  fontWeight: "700",
  cursor: "pointer",
  whiteSpace: "nowrap",
  transition: "background-color 0.18s ease, color 0.18s ease, opacity 0.18s ease"
};

const scrollAreaStyle = {
  flex: 1,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  padding: "12px 14px 48px",
  boxSizing: "border-box"
};

const innerContentStyle = {
  width: "100%",
  maxWidth: "460px",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
};

const stepCardStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "24px 18px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  gap: "12px"
};

const stepIconCircleStyle = {
  width: "48px",
  height: "48px",
  borderRadius: "16px",
  backgroundColor: "#16181e",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "2px"
};

const stepHeadingStyle = {
  margin: 0,
  fontSize: "18.5px",
  fontWeight: "800",
  color: "#f4f4f5",
  letterSpacing: "-0.02em"
};

const stepDescStyle = {
  margin: 0,
  fontSize: "13px",
  color: "#71717a",
  lineHeight: 1.5
};

const emailBadgeBoxStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "16px",
  padding: "13px 16px",
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  margin: "4px 0",
  boxSizing: "border-box"
};

const emailBadgeBoxRowStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "16px",
  padding: "12px 14px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  margin: "4px 0",
  boxSizing: "border-box"
};

const inlineEditPillStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  backgroundColor: "#1e212a",
  color: "#e4e4e7",
  border: "none",
  borderRadius: "9999px",
  padding: "7px 12px",
  fontSize: "12px",
  fontWeight: "600",
  cursor: "pointer",
  flexShrink: 0
};

const optionalToggleBtnStyle = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "11px 14px",
  borderRadius: "14px",
  border: "none",
  backgroundColor: "#14161c",
  color: "#a1a1aa",
  fontSize: "12.5px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background-color 0.18s ease"
};

const verifiedNoticeStyle = {
  width: "100%",
  backgroundColor: "rgba(16, 185, 129, 0.1)",
  border: "none",
  color: "#d1fae5",
  padding: "12px 14px",
  borderRadius: "16px",
  fontSize: "13px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "8px",
  boxSizing: "border-box"
};

const uploadBoxStyle = {
  backgroundColor: "#14161c",
  borderRadius: "16px",
  padding: "12px",
  border: "none",
  display: "flex",
  flexDirection: "column",
  gap: "8px"
};

const previewThumbWrapStyle = {
  position: "relative",
  width: "100%",
  height: "88px",
  borderRadius: "12px",
  overflow: "hidden",
  backgroundColor: "#0a0b0d"
};

const previewThumbImgStyle = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block"
};

const uploadedBadgeStyle = {
  position: "absolute",
  bottom: "6px",
  right: "6px",
  backgroundColor: "rgba(10, 11, 13, 0.78)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  color: "#34d399",
  fontSize: "10px",
  fontWeight: "700",
  padding: "3px 8px",
  borderRadius: "9999px"
};

const uploadTriggerBtnStyle = {
  width: "100%",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  backgroundColor: "#1b1e26",
  color: "#f4f4f5",
  border: "none",
  borderRadius: "9999px",
  padding: "9px 12px",
  fontSize: "12px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background-color 0.18s ease"
};

const privacyNoteBoxStyle = {
  display: "flex",
  alignItems: "center",
  gap: "9px",
  backgroundColor: "#14161c",
  border: "none",
  padding: "11px 14px",
  borderRadius: "14px",
  fontSize: "11.5px",
  color: "#71717a",
  lineHeight: 1.45
};

const primaryActionBtnStyle = {
  width: "100%",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "14px 20px",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer",
  marginTop: "4px",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};

const secondaryGhostBtnStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  color: "#d4d4d8",
  border: "none",
  borderRadius: "9999px",
  padding: "11px 16px",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background-color 0.18s ease"
};

const flexCenterGapStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px"
};

const formStyle = {
  backgroundColor: "#111215",
  border: "none",
  borderRadius: "20px",
  padding: "18px",
  display: "flex",
  flexDirection: "column",
  gap: "16px"
};

const fieldGroupStyle = { display: "flex", flexDirection: "column", gap: "7px" };
const labelStyle = { fontSize: "12.5px", fontWeight: "600", color: "#a1a1aa" };
const inputStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "14px",
  padding: "12px 14px",
  color: "#f4f4f5",
  fontSize: "14px",
  outline: "none",
  boxSizing: "border-box"
};
const textareaStyle = {
  width: "100%",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "14px",
  padding: "12px 14px",
  color: "#f4f4f5",
  fontSize: "14px",
  outline: "none",
  boxSizing: "border-box",
  resize: "none",
  fontFamily: "inherit"
};
const characterCountStyle = { fontSize: "11px", color: "#71717a", alignSelf: "flex-end", marginTop: "1px", fontVariantNumeric: "tabular-nums" };
const hintStyle = { fontSize: "11.5px", color: "#71717a", marginTop: "2px", lineHeight: 1.45 };

const bannerPreviewStyle = {
  width: "100%",
  height: "110px",
  borderRadius: "16px",
  backgroundSize: "cover",
  backgroundPosition: "center",
  position: "relative",
  overflow: "hidden",
  border: "none"
};

const bannerUploadOverlayBtnStyle = {
  position: "absolute",
  bottom: "8px",
  right: "8px",
  backgroundColor: "rgba(10, 11, 13, 0.72)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  padding: "6px 12px",
  borderRadius: "9999px",
  fontSize: "11px",
  color: "#f4f4f5",
  fontWeight: "600",
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  cursor: "pointer",
  border: "none"
};

const presetRowStyle = { display: "flex", gap: "6px", marginTop: "4px", flexWrap: "wrap" };
const presetBtnStyle = {
  flex: 1,
  minWidth: "84px",
  border: "none",
  borderRadius: "9999px",
  padding: "7px 11px",
  fontSize: "11.5px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background-color 0.18s ease, color 0.18s ease"
};

const categoryChipsContainer = { display: "flex", flexWrap: "wrap", gap: "7px" };
const chipStyle = {
  padding: "8px 13px",
  borderRadius: "9999px",
  border: "none",
  fontSize: "12px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "background-color 0.18s ease, color 0.18s ease"
};

const currencyPrefixStyle = {
  position: "absolute",
  left: "14px",
  top: "50%",
  transform: "translateY(-50%)",
  color: "#e5c16c",
  fontWeight: "700",
  fontSize: "14px"
};

const guaranteeCardStyle = {
  backgroundColor: "#14161c",
  border: "none",
  borderRadius: "16px",
  padding: "13px 14px",
  display: "flex",
  alignItems: "center",
  gap: "12px"
};

const errorBannerStyle = {
  backgroundColor: "rgba(239, 68, 68, 0.12)",
  border: "none",
  color: "#fca5a5",
  padding: "11px 14px",
  borderRadius: "14px",
  fontSize: "12.5px",
  fontWeight: "600"
};

const successBannerStyle = {
  backgroundColor: "rgba(16, 185, 129, 0.12)",
  border: "none",
  color: "#d1fae5",
  padding: "11px 14px",
  borderRadius: "14px",
  fontSize: "12.5px",
  fontWeight: "600",
  display: "flex",
  alignItems: "center",
  gap: "8px"
};

const submitBtnStyle = {
  width: "100%",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "14px 20px",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer",
  marginTop: "4px",
  transition: "background-color 0.18s ease, transform 0.16s ease"
};
