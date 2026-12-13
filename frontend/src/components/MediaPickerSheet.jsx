import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Film, FolderOpen, Image as ImageIcon, X } from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";
import { useSheetDragDismiss } from "../hooks/useSwipeGestures";

export default function MediaPickerSheet({
  isOpen,
  onClose,
  onSelectFile,
  mediaType = "video", // "video" | "image"
  title,
  subtitle,
  captureMode = "environment"
}) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );

  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const filesRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleSafeClose = useModalHistory(Boolean(isOpen), onClose, `mediaPicker_${mediaType}`);
  const sheetRef = useRef(null);
  const backdropRef = useRef(null);

  useSheetDragDismiss({
    sheetRef,
    backdropRef,
    enabled: Boolean(!isDesktop && isOpen),
    onDismiss: handleSafeClose
  });

  if (!isOpen) return null;

  const isVideo = mediaType === "video";
  const resolvedTitle = title || (isVideo ? "Upload video" : "Choose photo");
  const resolvedSubtitle =
    subtitle || (isVideo ? "Select a video source from your device" : "Select an image source from your device");

  const handleChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      handleSafeClose();
      if (onSelectFile) onSelectFile(file);
    }
  };

  return createPortal(
    <div
      ref={backdropRef}
      style={{
        position: "fixed",
        inset: 0,
        height: "100dvh",
        zIndex: 2000220,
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
        ref={sheetRef}
        style={{
          width: "100%",
          maxWidth: isDesktop ? "420px" : "580px",
          backgroundColor: "#0e0f13",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
          borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : undefined,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          padding: isDesktop ? "22px" : "10px 18px calc(22px + env(safe-area-inset-bottom)) 18px",
          boxShadow: isDesktop
            ? "0 12px 34px rgba(0, 0, 0, 0.34)"
            : "0 -6px 24px rgba(0, 0, 0, 0.28)",
          color: "#f4f4f5",
          boxSizing: "border-box",
          animation: isDesktop
            ? "mediaPickerScaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
            : "mediaPickerSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingBottom: "10px" }}>
            <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.18)" }} />
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
          <div>
            <h3 style={{
              margin: 0,
              fontFamily: "inherit",
              fontSize: "17px",
              fontWeight: "700",
              letterSpacing: "-0.02em",
              color: "#f4f4f5"
            }}>
              {resolvedTitle}
            </h3>
            <p style={{ margin: "3px 0 0 0", fontSize: "12.5px", color: "#9ca3af" }}>
              {resolvedSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleSafeClose();
            }}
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

        {/* Hidden native inputs triggered directly inside trusted button clicks */}
        <input
          ref={galleryRef}
          type="file"
          accept={isVideo ? "video/*" : "image/*"}
          style={{ display: "none" }}
          onChange={handleChange}
        />
        <input
          ref={cameraRef}
          type="file"
          accept={isVideo ? "video/*" : "image/*"}
          capture={captureMode}
          style={{ display: "none" }}
          onChange={handleChange}
        />
        <input
          ref={filesRef}
          type="file"
          accept={
            isVideo
              ? ".mp4,.mov,.webm,.m4v,video/mp4,video/quicktime,video/webm"
              : "image/jpeg,image/png,image/webp"
          }
          style={{ display: "none" }}
          onChange={handleChange}
        />

        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            style={optionRowStyle}
          >
            <div style={{ ...iconCircleStyle, backgroundColor: "#1d2028", border: "none", color: "#f3f4f6" }}>
              {isVideo ? <Film size={19} strokeWidth={1.75} /> : <ImageIcon size={19} strokeWidth={1.75} />}
            </div>
            <div style={{ textAlign: "left", flex: 1 }}>
              <div style={optionTitleStyle}>
                {isVideo ? "Photo & Video Library" : "Photo Library"}
              </div>
              <div style={optionSubStyle}>
                {isVideo ? "Choose a video from your gallery" : "Choose a photo from your gallery"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            style={optionRowStyle}
          >
            <div style={{ ...iconCircleStyle, backgroundColor: "#1d2028", border: "none", color: "#e5e7eb" }}>
              <Camera size={19} strokeWidth={1.75} />
            </div>
            <div style={{ textAlign: "left", flex: 1 }}>
              <div style={optionTitleStyle}>
                {isVideo ? "Record Video" : "Take Photo"}
              </div>
              <div style={optionSubStyle}>
                {isVideo ? "Capture a clip with your camera" : "Use your device camera"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => filesRef.current?.click()}
            style={optionRowStyle}
          >
            <div style={{ ...iconCircleStyle, backgroundColor: "#1d2028", border: "none", color: "#9ca3af" }}>
              <FolderOpen size={19} strokeWidth={1.75} />
            </div>
            <div style={{ textAlign: "left", flex: 1 }}>
              <div style={optionTitleStyle}>Browse Files</div>
              <div style={optionSubStyle}>
                {isVideo ? "Pick MP4, MOV or WebM from storage" : "Pick JPG, PNG or WebP from storage"}
              </div>
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleSafeClose();
          }}
          style={{
            width: "100%",
            height: "46px",
            marginTop: "14px",
            borderRadius: "9999px",
            border: "none",
            backgroundColor: "#16181e",
            color: "#d1d5db",
            fontSize: "14px",
            fontWeight: "600",
            cursor: "pointer"
          }}
        >
          Cancel
        </button>

        <style>{`
          @keyframes mediaPickerScaleIn {
            from { opacity: 0; transform: scale(0.95); }
            to { opacity: 1; transform: scale(1); }
          }
          @keyframes mediaPickerSlideUp {
            from { transform: translateY(100%); }
            to { transform: translateY(0); }
          }
        `}</style>
      </div>
    </div>,
    document.body
  );
}

const optionRowStyle = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: "14px",
  padding: "13px 14px",
  borderRadius: "18px",
  border: "none",
  backgroundColor: "#16181e",
  cursor: "pointer",
  touchAction: "manipulation"
};

const iconCircleStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const optionTitleStyle = {
  fontSize: "14.5px",
  fontWeight: "600",
  color: "#f4f4f5"
};

const optionSubStyle = {
  fontSize: "12px",
  color: "#9ca3af",
  marginTop: "2px"
};
