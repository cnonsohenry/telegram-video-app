import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, CheckCircle2, Loader2, AlertCircle, ShieldCheck } from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { getNextOverlayZIndex } from "../utils/zIndex";
import { getAuthAndViewerHeaders, getViewerId } from "../utils/viewer";
import { getLastDiagnosticError, getRecentBreadcrumbs } from "../utils/behaviorTracker";

const FEEDBACK_CATEGORIES = [
  { id: "playback", label: "Video won't play" },
  { id: "upload", label: "Upload / Story" },
  { id: "kyc", label: "KYC / Verification" },
  { id: "payment", label: "Payments / Stars" },
  { id: "account", label: "Account / Login" },
  { id: "suggestion", label: "Suggestion" },
  { id: "other", label: "Other" },
];

export default function SupportFeedbackModal({
  isOpen,
  onClose,
  user = null,
  initialCategory = "other",
  initialSummary = "",
  initialContext = null,
}) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "supportFeedback");
  const presence = useMotionPresence(Boolean(isOpen), MOTION_DURATIONS.sheet);
  const [modalZIndex, setModalZIndex] = useState(1000260);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const scrollAreaRef = useRef(null);
  useSmoothWheelScroll(scrollAreaRef, { enabled: Boolean(isOpen && isDesktop) });

  const [category, setCategory] = useState(initialCategory || "other");
  const [message, setMessage] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setModalZIndex(getNextOverlayZIndex());
      setCategory(initialCategory || "other");
      setMessage("");
      setErrorMsg("");
      setSubmitted(false);
      setSubmitting(false);
      const uEmail = user?.email && !user.email.endsWith("@internal.naijahomemade.com") ? user.email : "";
      setContactEmail(uEmail);
    }
  }, [isOpen, initialCategory, user?.email]);

  if (!presence.mounted) return null;

  const trimmedMsg = message.trim();
  const canSubmit = trimmedMsg.length >= 4 && !submitting;
  const lastErr = getLastDiagnosticError();
  const hasRealUserEmail = Boolean(user?.email && !user.email.endsWith("@internal.naijahomemade.com"));

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setErrorMsg("");

    try {
      const breadcrumbs = getRecentBreadcrumbs();
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
      const isTg = Boolean(typeof window !== "undefined" && window.Telegram?.WebApp?.initData);

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/support/feedback`, {
        method: "POST",
        headers: getAuthAndViewerHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          viewer_id: getViewerId(),
          category,
          summary: initialSummary || undefined,
          message: trimmedMsg,
          contact_email: contactEmail.trim() || undefined,
          page_path: `${window.location.pathname || "/"}${window.location.search || ""}`.slice(0, 220),
          breadcrumbs,
          client_context: {
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            telegram_webview: isTg,
            ua_hint: ua.slice(0, 140),
            last_error_kind: lastErr?.kind || undefined,
            last_error_msg: lastErr?.message || undefined,
            last_error_status: lastErr?.status || undefined,
            ...(initialContext && typeof initialContext === "object" ? initialContext : {}),
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not send feedback. Please try again.");
      }

      setSubmitted(true);
      showToast("Feedback sent! Thank you for helping improve the app.", "success");
    } catch (err) {
      setErrorMsg(err.message || "Network error sending feedback.");
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: modalZIndex,
        backgroundColor: "rgba(0, 0, 0, 0.56)",
        display: "flex",
        alignItems: isDesktop ? "center" : "flex-end",
        justifyContent: "center",
        padding: isDesktop ? "18px" : "0",
        boxSizing: "border-box",
        pointerEvents: presence.isExiting ? "none" : "auto",
        animation: presence.isExiting
          ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) handleSafeClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: isDesktop ? "480px" : "580px",
          maxHeight: isDesktop ? "88dvh" : "90dvh",
          backgroundColor: "#0e0f13",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
          borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.07)" : undefined,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          color: "#e5e7eb",
          boxShadow: isDesktop ? "0 18px 44px rgba(0, 0, 0, 0.48)" : "0 -8px 28px rgba(0, 0, 0, 0.38)",
          animation: presence.isExiting
            ? (isDesktop
                ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                : "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
            : (isDesktop
                ? "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                : "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
        }}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: "10px", paddingBottom: "2px", flexShrink: 0 }}>
            <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.16)" }} />
          </div>
        )}

        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "14px 18px 10px 18px" : "8px 16px 10px 16px",
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="nhm-tactile"
            disabled={submitting}
            onClick={handleSafeClose}
            style={{
              background: "transparent",
              border: "none",
              color: "#9ca3af",
              minWidth: "48px",
              minHeight: "48px",
              margin: "-8px 0 -8px -10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: submitting ? "default" : "pointer",
            }}
            aria-label="Close feedback sheet"
          >
            <X size={21} strokeWidth={2} />
          </button>

          <div style={{ fontSize: "15.5px", fontWeight: "700", letterSpacing: "-0.015em", color: "#f3f4f6" }}>
            Report a Problem
          </div>

          <div style={{ width: "38px" }} />
        </div>

        {/* Scroll Body */}
        <div
          ref={scrollAreaRef}
          style={{
            flex: 1,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            padding: isDesktop ? "6px 20px 22px 20px" : "4px 16px calc(22px + env(safe-area-inset-bottom)) 16px",
            boxSizing: "border-box",
          }}
        >
          {submitted ? (
            <div
              style={{
                backgroundColor: "#111215",
                borderRadius: "20px",
                padding: "36px 22px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "12px",
                animation: "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(52, 211, 153, 0.14)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CheckCircle2 size={28} color="#34d399" />
              </div>
              <div style={{ fontSize: "16.5px", fontWeight: "700", color: "#f3f4f6" }}>
                Thanks — we received this
              </div>
              <div style={{ fontSize: "13px", color: "#9ca3af", maxWidth: "300px", lineHeight: "1.48" }}>
                Your report and recent app diagnostics were sent straight to the creator so this can be fixed quickly.
              </div>
              <button
                type="button"
                className="nhm-tactile"
                onClick={handleSafeClose}
                style={{
                  marginTop: "6px",
                  backgroundColor: "#f3f4f6",
                  color: "#0a0b0d",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "11px 28px",
                  fontSize: "13.5px",
                  fontWeight: "700",
                  cursor: "pointer",
                }}
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {errorMsg && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    backgroundColor: "rgba(239, 68, 68, 0.1)",
                    borderRadius: "14px",
                    padding: "11px 14px",
                    fontSize: "12.5px",
                    color: "#fca5a5",
                  }}
                >
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1 }}>{errorMsg}</span>
                </div>
              )}

              {/* Topic Chips */}
              <div style={{ backgroundColor: "#111215", borderRadius: "18px", padding: "14px 16px" }}>
                <div
                  style={{
                    fontSize: "11.5px",
                    fontWeight: "700",
                    color: "#9ca3af",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    marginBottom: "10px",
                  }}
                >
                  What area felt difficult or broken?
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
                  {FEEDBACK_CATEGORIES.map((c) => {
                    const active = category === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="nhm-tactile"
                        onClick={() => setCategory(c.id)}
                        style={{
                          padding: "8px 13px",
                          borderRadius: "9999px",
                          border: "none",
                          backgroundColor: active ? "#f3f4f6" : "#16181e",
                          color: active ? "#0a0b0d" : "#d1d5db",
                          fontSize: "12.5px",
                          fontWeight: active ? "700" : "600",
                          cursor: "pointer",
                          transition: "background-color 0.16s ease, color 0.16s ease",
                        }}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Description Card */}
              <div style={{ backgroundColor: "#111215", borderRadius: "18px", padding: "14px 16px" }}>
                <label
                  style={{
                    display: "block",
                    fontSize: "11.5px",
                    fontWeight: "700",
                    color: "#9ca3af",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    marginBottom: "8px",
                  }}
                >
                  What happened?
                </label>
                {initialSummary && (
                  <div
                    style={{
                      fontSize: "12px",
                      color: "#9ca3af",
                      backgroundColor: "#16181e",
                      borderRadius: "10px",
                      padding: "8px 10px",
                      marginBottom: "10px",
                    }}
                  >
                    Context: {initialSummary}
                  </div>
                )}
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, 1800))}
                  placeholder="Example: Video keeps buffering on iPhone Safari, or KYC photo wouldn't upload..."
                  autoFocus={isDesktop}
                  style={{
                    width: "100%",
                    backgroundColor: "#16181e",
                    border: "none",
                    borderRadius: "12px",
                    padding: "12px 13px",
                    color: "#f3f4f6",
                    fontSize: "14px",
                    lineHeight: "1.45",
                    resize: "vertical",
                    outline: "none",
                    boxSizing: "border-box",
                  }}
                />
              </div>

              {/* Optional Reply Email */}
              {!hasRealUserEmail && (
                <div style={{ backgroundColor: "#111215", borderRadius: "18px", padding: "14px 16px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "11.5px",
                      fontWeight: "700",
                      color: "#9ca3af",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      marginBottom: "8px",
                    }}
                  >
                    Email for updates (Optional)
                  </label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value.slice(0, 150))}
                    placeholder="you@example.com"
                    style={{
                      width: "100%",
                      backgroundColor: "#16181e",
                      border: "none",
                      borderRadius: "12px",
                      padding: "11px 13px",
                      color: "#f3f4f6",
                      fontSize: "13.5px",
                      outline: "none",
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              )}

              {/* Auto Diagnostics Note */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "2px 4px",
                  fontSize: "12px",
                  color: "#71717a",
                  lineHeight: "1.45",
                }}
              >
                <ShieldCheck size={15} color="#6b7280" style={{ flexShrink: 0 }} />
                <span>
                  Device type, current page, and recent error logs attach automatically (no passwords or private tokens).
                </span>
              </div>

              <button
                type="submit"
                className="nhm-tactile"
                disabled={!canSubmit}
                style={{
                  width: "100%",
                  backgroundColor: canSubmit ? "#f3f4f6" : "#16181e",
                  color: canSubmit ? "#0a0b0d" : "#6b7280",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "13px 20px",
                  fontSize: "14px",
                  fontWeight: "700",
                  cursor: canSubmit ? "pointer" : "not-allowed",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  transition: "background-color 0.18s ease, color 0.18s ease",
                }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="nhm-spin" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <span>Send Feedback</span>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
