import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, Flag, AlertTriangle, CheckCircle2, Loader2, ShieldAlert, MailCheck, LogIn, ArrowRight } from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast, promptLogin, promptEmailVerification } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";

export default function ReportModal({ isOpen, onClose, video }) {
  const handleSafeClose = useModalHistory(isOpen && Boolean(video), onClose, "reportModal");
  const [reason, setReason] = useState("inappropriate");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Authentication & Email Verification State
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [isDesktop, setIsDesktop] = useState(typeof window !== "undefined" ? window.innerWidth >= 640 : false);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const token = localStorage.getItem("token");
    if (!token) {
      setCurrentUser(null);
      setCheckingAuth(false);
      return;
    }

    setCheckingAuth(true);
    fetch(`${APP_CONFIG.apiUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setCurrentUser(data);
        setCheckingAuth(false);
      })
      .catch(() => {
        setCurrentUser(null);
        setCheckingAuth(false);
      });
  }, [isOpen]);

  if (!isOpen || !video) return null;

  const reportReasons = [
    { id: "inappropriate", label: "Prohibited / Illegal Content", desc: "Non-consensual media, extreme content, or illegal material" },
    { id: "copyright", label: "Stolen / Copyright Violation", desc: "Content re-uploaded without original creator's consent" },
    { id: "spam", label: "Spam or Scam", desc: "Bot posts, external scam links, or malicious promotion" },
    { id: "harassment", label: "Harassment or Hate Speech", desc: "Targeted harassment, bullying, or abusive behavior" },
    { id: "other", label: "Other Violation", desc: "Other terms of service violation" },
  ];

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason) return;

    const token = localStorage.getItem("token");
    if (!token) {
      handleSafeClose();
      promptLogin("report");
      return;
    }

    if (!currentUser?.email_verified && currentUser?.role !== "admin") {
      promptEmailVerification({
        reason: "report",
        email: currentUser?.email,
        onVerified: () => {
          showToast("Email verified! You can now submit your report.", "success");
        }
      });
      return;
    }

    setSubmitting(true);

    try {
      const messageId = video.message_id || video.id;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/videos/${encodeURIComponent(messageId)}/report`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          reason,
          details: details.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.requires_email_verification) {
          showToast(data.error || "Email verification required to report posts.", "warning");
        } else {
          throw new Error(data.error || "Failed to submit report");
        }
        return;
      }

      setSubmitted(true);
      showToast(data.message || "Report submitted. Thank you for keeping our community safe.", "success");
      setTimeout(() => {
        setSubmitted(false);
        setDetails("");
        setReason("inappropriate");
        handleSafeClose();
      }, 1600);
    } catch (err) {
      showToast(err.message || "Failed to submit report. Please try again.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const isEmailVerified = Boolean(currentUser?.email_verified || currentUser?.role === "admin");

  const modalContent = (
    <div 
      style={{
        ...modalBackdrop,
        alignItems: isDesktop ? "center" : "flex-end"
      }} 
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) handleSafeClose();
      }}
    >
      <div 
        style={{
          ...modalBox,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          border: "none",
          animation: isDesktop ? "promptFadeScale 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards" : "promptSlideUp 0.26s cubic-bezier(0.16, 1, 0.3, 1) forwards"
        }} 
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drag Handle Indicator for Mobile */}
        {!isDesktop && (
          <div style={dragHandleWrapper}>
            <div style={dragHandlePill} />
          </div>
        )}

        {/* Header */}
        <div style={modalHeader}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Flag size={18} strokeWidth={1.8} color="#fb7185" />
            <h3 style={modalTitle}>Report Post</h3>
          </div>
          <button 
            type="button" 
            onClick={handleSafeClose} 
            style={{ ...closeBtn, width: "38px", height: "38px" }}
            aria-label="Close report modal"
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#1f232c"}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#16181e"}
          >
            <X size={19} strokeWidth={1.85} />
          </button>
        </div>

        {checkingAuth ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 20px" }}>
            <Loader2 size={26} color="#d1d5db" className="spin-animation" />
            <p style={{ color: "#9ca3af", fontSize: "13px", marginTop: "12px" }}>Checking status...</p>
          </div>
        ) : !currentUser ? (
          /* 🛑 Guest Prompt: Login Required */
          <div style={authPromptContainer}>
            <div style={iconBadgeSleek}>
              <LogIn size={20} strokeWidth={1.7} color="#e5e7eb" />
            </div>
            <h4 style={authPromptTitle}>Account Required</h4>
            <p style={authPromptDesc}>
              To prevent abuse and maintain community safety, only registered and verified members can submit reports.
            </p>
            <div style={actionRowFull}>
              <button
                type="button"
                onClick={() => {
                  handleSafeClose();
                  promptLogin("report");
                }}
                style={primaryActionBtn}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#ffffff"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#f3f4f6"}
              >
                Log In or Sign Up
                <ArrowRight size={15} style={{ marginLeft: "6px" }} />
              </button>
              <button
                type="button"
                onClick={handleSafeClose}
                style={secondaryActionBtn}
                onMouseEnter={(e) => e.currentTarget.style.color = "#f4f4f5"}
                onMouseLeave={(e) => e.currentTarget.style.color = "#9ca3af"}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : !isEmailVerified ? (
          /* 🛑 Unverified Account: Email Verification Required */
          <div style={authPromptContainer}>
            <div style={iconBadgeAmber}>
              <MailCheck size={20} strokeWidth={1.7} color="#e5e7eb" />
            </div>
            <h4 style={authPromptTitle}>Email Verification Required</h4>
            <p style={authPromptDesc}>
              Please verify your email address to ensure account authenticity before reporting content.
            </p>
            <div style={actionRowFull}>
              <button
                type="button"
                onClick={() => {
                  handleSafeClose();
                  promptEmailVerification({
                    reason: "report",
                    email: currentUser?.email,
                    onVerified: () => {
                      showToast("Email verified! You can now submit your report.", "success");
                    }
                  });
                }}
                style={primaryActionBtn}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "#ffffff"}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "#f3f4f6"}
              >
                Verify Email Now
              </button>
              <button
                type="button"
                onClick={handleSafeClose}
                style={secondaryActionBtn}
                onMouseEnter={(e) => e.currentTarget.style.color = "#f4f4f5"}
                onMouseLeave={(e) => e.currentTarget.style.color = "#9ca3af"}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : submitted ? (
          <div style={successContainer}>
            <CheckCircle2 size={34} strokeWidth={1.7} color="#34d399" />
            <h4 style={{
              fontFamily: "inherit",
              color: "#f4f4f5",
              fontSize: "18px",
              fontWeight: "700",
              letterSpacing: "-0.02em",
              marginTop: "12px",
              marginBottom: "6px"
            }}>
              Report Received
            </h4>
            <p style={{ color: "#9ca3af", fontSize: "12.5px", margin: 0, textAlign: "center", lineHeight: "1.45" }}>
              Thank you. Our moderation team will review this content against our Community Guidelines.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <p style={subText}>
              Why are you reporting this post by <strong style={{ color: "#f4f4f5" }}>@{video.uploader_handle || video.uploader_name || "creator"}</strong>?
            </p>

            {/* Reasons List */}
            <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
              {reportReasons.map((item) => {
                const isSelected = reason === item.id;
                return (
                  <label
                    key={item.id}
                    style={{
                      ...reasonOption,
                      border: "none",
                      background: isSelected ? "#1d212b" : "#16181e"
                    }}
                  >
                    <input
                      type="radio"
                      name="reportReason"
                      value={item.id}
                      checked={isSelected}
                      onChange={() => setReason(item.id)}
                      style={{ accentColor: "#f3f4f6", marginTop: "2px" }}
                    />
                    <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                      <span style={{ fontSize: "13px", fontWeight: isSelected ? "700" : "500", color: "#f4f4f5" }}>
                        {item.label}
                      </span>
                      <span style={{ fontSize: "11.5px", color: "#9ca3af", lineHeight: "1.35" }}>
                        {item.desc}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Additional details */}
            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              <label style={{ fontSize: "11px", color: "#9ca3af", fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                Additional Details (Optional)
              </label>
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value.slice(0, 500))}
                placeholder="Provide timestamps or specific details..."
                rows={2}
                style={detailsTextarea}
              />
            </div>

            {/* Actions */}
            <div style={actionRow}>
              <button
                type="button"
                onClick={handleSafeClose}
                style={cancelBtn}
                disabled={submitting}
                onMouseEnter={(e) => e.currentTarget.style.color = "#f4f4f5"}
                onMouseLeave={(e) => e.currentTarget.style.color = "#9ca3af"}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={submitBtn}
                disabled={submitting}
                onMouseEnter={(e) => {
                  if (!submitting) e.currentTarget.style.backgroundColor = "#ffffff";
                }}
                onMouseLeave={(e) => {
                  if (!submitting) e.currentTarget.style.backgroundColor = "#f3f4f6";
                }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="spin-animation" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <span>Submit Report</span>
                )}
              </button>
            </div>
          </form>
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

const modalBackdrop = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  justifyContent: "center",
  zIndex: 2000160,
  padding: 0
};

const modalBox = {
  background: "#111114",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  width: "100%",
  maxWidth: "420px",
  padding: "16px 20px max(24px, env(safe-area-inset-bottom, 24px))",
  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.32)",
  boxSizing: "border-box",
  maxHeight: "90vh",
  overflowY: "auto"
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingBottom: "12px",
  cursor: "grab"
};

const dragHandlePill = {
  width: "36px",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.18)"
};

const modalHeader = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginBottom: "12px",
  paddingBottom: "4px",
  borderBottom: "none"
};

const modalTitle = {
  fontFamily: "inherit",
  fontSize: "17px",
  fontWeight: "700",
  color: "#f4f4f5",
  margin: 0,
  letterSpacing: "-0.02em"
};

const closeBtn = {
  background: "#16181e",
  border: "none",
  color: "#9ca3af",
  cursor: "pointer",
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "all 0.15s ease"
};

const subText = {
  color: "#9ca3af",
  fontSize: "13px",
  margin: "0 0 2px 0",
  lineHeight: "1.45"
};

const reasonOption = {
  display: "flex",
  alignItems: "flex-start",
  gap: "10px",
  padding: "11px 14px",
  borderRadius: "16px",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const detailsTextarea = {
  width: "100%",
  background: "#16181e",
  border: "none",
  borderRadius: "16px",
  padding: "11px 14px",
  color: "#f4f4f5",
  fontSize: "13px",
  resize: "none",
  outline: "none",
  boxSizing: "border-box",
  fontFamily: "inherit",
  transition: "background 0.15s ease"
};

const actionRow = {
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "10px",
  marginTop: "4px"
};

const cancelBtn = {
  background: "transparent",
  border: "none",
  color: "#9ca3af",
  padding: "10px 16px",
  borderRadius: "9999px",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "color 0.15s ease"
};

const submitBtn = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  background: "#f3f4f6",
  border: "none",
  color: "#0a0b0d",
  padding: "11px 22px",
  borderRadius: "9999px",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const successContainer = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  padding: "24px 16px"
};

const authPromptContainer = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  padding: "16px 8px 8px 8px"
};

const authPromptTitle = {
  margin: "0 0 6px 0",
  fontFamily: "inherit",
  color: "#f4f4f5",
  fontSize: "18px",
  fontWeight: "700",
  letterSpacing: "-0.02em"
};

const authPromptDesc = {
  margin: "0 0 16px 0",
  color: "#9ca3af",
  fontSize: "13px",
  lineHeight: "1.45",
  maxWidth: "340px"
};

const iconBadgeSleek = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  background: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "12px"
};

const iconBadgeAmber = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  background: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "12px"
};

const actionRowFull = {
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  width: "100%",
  marginTop: "4px"
};

const primaryActionBtn = {
  width: "100%",
  padding: "13px",
  background: "#f3f4f6",
  border: "none",
  borderRadius: "9999px",
  color: "#0a0b0d",
  fontWeight: "700",
  fontSize: "13.5px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const secondaryActionBtn = {
  width: "100%",
  padding: "10px",
  background: "transparent",
  border: "none",
  borderRadius: "9999px",
  color: "#9ca3af",
  fontWeight: "600",
  fontSize: "13px",
  cursor: "pointer",
  transition: "color 0.15s ease"
};
