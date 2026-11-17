import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";

export default function ConfirmDialogModal() {
  const [dialog, setDialog] = useState(null);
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

  if (!dialog) return null;

  const isDestructive = Boolean(dialog.destructive);

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        height: "100dvh",
        zIndex: 1000420,
        backgroundColor: "rgba(0, 0, 0, 0.72)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex",
        alignItems: isDesktop ? "center" : "flex-end",
        justifyContent: "center",
        overscrollBehavior: "contain",
        touchAction: "none"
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
          backgroundColor: "#18181b",
          borderRadius: isDesktop ? "22px" : "24px 24px 0 0",
          padding: isDesktop ? "24px" : "10px 20px calc(24px + env(safe-area-inset-bottom)) 20px",
          boxShadow: isDesktop
            ? "0 24px 64px rgba(0, 0, 0, 0.85)"
            : "0 -10px 40px rgba(0, 0, 0, 0.85)",
          color: "#f4f4f5",
          boxSizing: "border-box",
          animation: isDesktop
            ? "confirmFadeScale 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
            : "slideUpModal 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingBottom: "12px" }}>
            <div style={{ width: "36px", height: "4px", borderRadius: "2px", backgroundColor: "#3f3f46" }} />
          </div>
        )}

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {isDestructive && (
              <div
                style={{
                  width: "38px",
                  height: "38px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(225, 29, 72, 0.14)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0
                }}
              >
                <AlertTriangle size={19} color="#f43f5e" />
              </div>
            )}
            <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "800", color: "#f4f4f5", lineHeight: 1.3 }}>
              {dialog.title || "Confirm"}
            </h3>
          </div>

          {isDesktop && (
            <button
              type="button"
              onClick={handleSafeCancel}
              aria-label="Close"
              style={{
                background: "#27272a",
                border: "none",
                width: "30px",
                height: "30px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#a1a1aa",
                cursor: "pointer",
                flexShrink: 0
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {dialog.message && (
          <p
            style={{
              margin: "12px 0 0 0",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "#a1a1aa",
              fontWeight: "400"
            }}
          >
            {dialog.message}
          </p>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "22px" }}>
          <button
            type="button"
            onClick={() => {
              const resolver = dialog?.resolve;
              setDialog(null);
              if (!resolvedRef.current && typeof resolver === "function") {
                resolvedRef.current = true;
                resolver(true);
              }
            }}
            style={{
              width: "100%",
              height: "46px",
              borderRadius: "14px",
              border: "none",
              backgroundColor: isDestructive ? "#e11d48" : "#e4e4e7",
              color: isDestructive ? "#ffffff" : "#09090b",
              fontSize: "14.5px",
              fontWeight: "800",
              cursor: "pointer",
              touchAction: "manipulation"
            }}
          >
            {dialog.confirmText || "Confirm"}
          </button>

          <button
            type="button"
            onClick={handleSafeCancel}
            style={{
              width: "100%",
              height: "46px",
              borderRadius: "14px",
              border: "none",
              backgroundColor: "#27272a",
              color: "#f4f4f5",
              fontSize: "14.5px",
              fontWeight: "700",
              cursor: "pointer",
              touchAction: "manipulation"
            }}
          >
            {dialog.cancelText || "Cancel"}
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
