import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";

export default function ConfirmDialogModal() {
  const [dialog, setDialog] = useState(null);
  const presence = useMotionPresence(dialog, MOTION_DURATIONS.sheet);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const resolvedRef = useRef(false);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const handleOpen = (e) => {
      const detail = e.detail || {};
      resolvedRef.current = false;
      setDialog(detail);
    };
    window.addEventListener("openConfirmDialog", handleOpen);
    return () => window.removeEventListener("openConfirmDialog", handleOpen);
  }, []);

  const finish = (result) => {
    const resolver = dialog?.resolve;
    setDialog(null);
    if (!resolvedRef.current && typeof resolver === "function") {
      resolvedRef.current = true;
      resolver(Boolean(result));
    }
  };

  const handleSafeCancel = useModalHistory(
    Boolean(dialog),
    () => finish(false),
    "confirmDialog"
  );

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e) => {
      if (e.key === "Escape") handleSafeCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, handleSafeCancel]);

  if (!presence.mounted || !presence.value) return null;
  const activeDialog = presence.value;
  const isDestructive = Boolean(activeDialog.destructive);

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        height: "100dvh",
        zIndex: 2000300,
        backgroundColor: "rgba(0, 0, 0, 0.34)",
        backdropFilter: "none",
        WebkitBackdropFilter: "none",
        display: "flex",
        alignItems: isDesktop ? "center" : "flex-end",
        justifyContent: "center",
        overscrollBehavior: "contain",
        touchAction: "none",
        pointerEvents: presence.isExiting ? "none" : "auto",
        animation: presence.isExiting
          ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
      onClick={(e) => {
        e.stopPropagation();
        handleSafeCancel();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: isDesktop ? "400px" : "560px",
          backgroundColor: "#0e0f13",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
          borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : undefined,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          padding: isDesktop ? "24px" : "10px 20px calc(24px + env(safe-area-inset-bottom)) 20px",
          boxShadow: isDesktop
            ? "0 12px 34px rgba(0, 0, 0, 0.34)"
            : "0 -6px 24px rgba(0, 0, 0, 0.28)",
          color: "#f4f4f5",
          boxSizing: "border-box",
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
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingBottom: "12px" }}>
            <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.18)" }} />
          </div>
        )}

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {isDestructive && (
              <div
                style={{
                  width: "40px",
                  height: "40px",
                  borderRadius: "50%",
                  backgroundColor: "rgba(225, 29, 72, 0.14)",
                  border: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0
                }}
              >
                <AlertTriangle size={18} strokeWidth={1.75} color="#fb7185" />
              </div>
            )}
            <h3 style={{
              margin: 0,
              fontFamily: "inherit",
              fontSize: "18px",
              fontWeight: "700",
              letterSpacing: "-0.02em",
              color: "#f4f4f5",
              lineHeight: 1.25
            }}>
              {activeDialog.title || "Confirm"}
            </h3>
          </div>

          {isDesktop && (
            <button
              type="button"
              onClick={handleSafeCancel}
              aria-label="Close"
              style={{
                background: "#16181e",
                border: "none",
                width: "34px",
                height: "34px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#9ca3af",
                cursor: "pointer",
                flexShrink: 0
              }}
            >
              <X size={16} strokeWidth={1.8} />
            </button>
          )}
        </div>

        {activeDialog.message && (
          <p
            style={{
              margin: "12px 0 0 0",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "#9ca3af",
              fontWeight: "400"
            }}
          >
            {activeDialog.message}
          </p>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "22px" }}>
          <button
            type="button"
            onClick={() => {
              const resolver = activeDialog?.resolve;
              setDialog(null);
              if (!resolvedRef.current && typeof resolver === "function") {
                resolvedRef.current = true;
                resolver(true);
              }
            }}
            style={{
              width: "100%",
              height: "48px",
              borderRadius: "9999px",
              border: "none",
              backgroundColor: isDestructive ? "#e11d48" : "#f3f4f6",
              color: isDestructive ? "#ffffff" : "#0a0b0d",
              fontSize: "14.5px",
              fontWeight: "700",
              cursor: "pointer",
              touchAction: "manipulation"
            }}
          >
            {activeDialog.confirmText || "Confirm"}
          </button>

          <button
            type="button"
            onClick={handleSafeCancel}
            style={{
              width: "100%",
              height: "48px",
              borderRadius: "9999px",
              border: "none",
              backgroundColor: "#16181e",
              color: "#e5e7eb",
              fontSize: "14.5px",
              fontWeight: "600",
              cursor: "pointer",
              touchAction: "manipulation"
            }}
          >
            {activeDialog.cancelText || "Cancel"}
          </button>
        </div>

        <style>{`
          @keyframes confirmFadeScale {
            from { opacity: 0; transform: scale(0.95); }
            to { opacity: 1; transform: scale(1); }
          }
          @keyframes slideUpModal {
            from { transform: translateY(100%); }
            to { transform: translateY(0); }
          }
        `}</style>
      </div>
    </div>,
    document.body
  );
}
