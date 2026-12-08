import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, X } from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";

export default function NativeSelectSheet({
  value,
  onChange,
  options = [],
  title = "Select option",
  label,
  floatingLabel = false,
  triggerStyle = {},
  disabled = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleSafeClose = useModalHistory(isOpen, () => setIsOpen(false), `selectSheet_${title}`);

  const normalizedOptions = (options || []).map((opt) =>
    typeof opt === "object" ? opt : { value: opt, label: String(opt) }
  );

  const selectedOpt = normalizedOptions.find((o) => String(o.value) === String(value));
  const displayLabel = selectedOpt ? selectedOpt.label : String(value || "");

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setIsOpen(true);
        }}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          textAlign: "left",
          cursor: disabled ? "not-allowed" : "pointer",
          touchAction: "manipulation",
          position: "relative",
          ...triggerStyle
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {floatingLabel && label ? (
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "11px", color: "#8e8e93", fontWeight: "700", marginBottom: "2px" }}>
                {label}
              </span>
              <span style={{ fontSize: "15px", color: "#d4d4d8", fontWeight: "500" }}>
                {displayLabel}
              </span>
            </span>
          ) : (
            displayLabel
          )}
        </span>
        <ChevronDown size={16} color="#a1a1aa" style={{ flexShrink: 0, marginLeft: "8px" }} />
      </button>

      {isOpen &&
        createPortal(
          <div
            style={{
              position: "fixed",
              inset: 0,
              height: "100dvh",
              zIndex: 2000230,
              backgroundColor: "rgba(0, 0, 0, 0.34)",
              backdropFilter: "none",
              WebkitBackdropFilter: "none",
              display: "flex",
              alignItems: isDesktop ? "center" : "flex-end",
              justifyContent: "center",
              overscrollBehavior: "contain",
              touchAction: "none"
            }}
            onClick={(e) => {
              e.stopPropagation();
              handleSafeClose();
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: isDesktop ? "400px" : "560px",
                maxHeight: "75dvh",
                backgroundColor: "#0e0f13",
                border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
                borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : undefined,
                borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
                padding: isDesktop
                  ? "20px"
                  : "10px 18px calc(22px + env(safe-area-inset-bottom)) 18px",
                boxShadow: isDesktop
                  ? "0 12px 34px rgba(0, 0, 0, 0.34)"
                  : "0 -6px 24px rgba(0, 0, 0, 0.28)",
                display: "flex",
                flexDirection: "column",
                color: "#f4f4f5",
                boxSizing: "border-box"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {!isDesktop && (
                <div style={{ display: "flex", justifyContent: "center", paddingBottom: "10px" }}>
                  <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.18)" }} />
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "12px",
                  flexShrink: 0
                }}
              >
                <h3 style={{
                  margin: 0,
                  fontFamily: "inherit",
                  fontSize: "17px",
                  fontWeight: "700",
                  letterSpacing: "-0.02em",
                  color: "#f4f4f5"
                }}>
                  {title || label || "Select"}
                </h3>
                <button
                  type="button"
                  onClick={handleSafeClose}
                  aria-label="Close"
                  style={{
                    background: "#16181e",
                    border: "none",
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#9ca3af",
                    cursor: "pointer"
                  }}
                >
                  <X size={16} strokeWidth={1.8} />
                </button>
              </div>

              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: "auto",
                  WebkitOverflowScrolling: "touch",
                  overscrollBehaviorY: "contain",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px"
                }}
              >
                {normalizedOptions.map((opt) => {
                  const isSelected = String(opt.value) === String(value);
                  return (
                    <button
                      type="button"
                      key={String(opt.value)}
                      onClick={() => {
                        if (onChange) onChange(opt.value);
                        handleSafeClose();
                      }}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "13px 16px",
                        borderRadius: "9999px",
                        border: "none",
                        backgroundColor: isSelected ? "#1d212b" : "#16181e",
                        color: isSelected ? "#ffffff" : "#e5e7eb",
                        fontSize: "14.5px",
                        fontWeight: isSelected ? "700" : "500",
                        cursor: "pointer",
                        textAlign: "left"
                      }}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check size={16} color="#f3f4f6" strokeWidth={2.1} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
