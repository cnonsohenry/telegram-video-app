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
              zIndex: 1000395,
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
              handleSafeClose();
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: isDesktop ? "400px" : "560px",
                maxHeight: "75dvh",
                backgroundColor: "#18181b",
                borderRadius: isDesktop ? "22px" : "24px 24px 0 0",
                padding: isDesktop
                  ? "20px"
                  : "10px 18px calc(22px + env(safe-area-inset-bottom)) 18px",
                boxShadow: isDesktop
                  ? "0 24px 64px rgba(0, 0, 0, 0.85)"
                  : "0 -10px 40px rgba(0, 0, 0, 0.85)",
                display: "flex",
                flexDirection: "column",
                color: "#f4f4f5",
                boxSizing: "border-box"
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {!isDesktop && (
                <div style={{ display: "flex", justifyContent: "center", paddingBottom: "10px" }}>
                  <div style={{ width: "36px", height: "4px", borderRadius: "2px", backgroundColor: "#3f3f46" }} />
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
                <h3 style={{ margin: 0, fontSize: "16.5px", fontWeight: "800", color: "#f4f4f5" }}>
                  {title || label || "Select"}
                </h3>
                <button
                  type="button"
                  onClick={handleSafeClose}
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
                    cursor: "pointer"
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: "auto",
                  overscrollBehaviorY: "contain",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px"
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
                        padding: "13px 14px",
                        borderRadius: "14px",
                        border: "none",
                        backgroundColor: isSelected ? "rgba(225, 29, 72, 0.14)" : "#27272a",
                        color: isSelected ? "#f43f5e" : "#f4f4f5",
                        fontSize: "14.5px",
                        fontWeight: isSelected ? "700" : "600",
                        cursor: "pointer",
                        textAlign: "left"
                      }}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check size={17} color="#f43f5e" strokeWidth={2.5} />}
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
