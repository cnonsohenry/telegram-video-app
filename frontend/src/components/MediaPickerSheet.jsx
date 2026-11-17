import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Film, FolderOpen, Image as ImageIcon, X } from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";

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
      style={{
        position: "fixed",
        inset: 0,
        height: "100dvh",
        zIndex: 1000390,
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
          maxWidth: isDesktop ? "420px" : "580px",
          backgroundColor: "#18181b",
          borderRadius: isDesktop ? "22px" : "24px 24px 0 0",
          padding: isDesktop ? "22px" : "10px 18px calc(22px + env(safe-area-inset-bottom)) 18px",
          boxShadow: isDesktop
            ? "0 24px 64px rgba(0, 0, 0, 0.85)"
            : "0 -10px 40px rgba(0, 0, 0, 0.85)",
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
            <div style={{ width: "36px", height: "4px", borderRadius: "2px", backgroundColor: "#3f3f46" }} />
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "800", color: "#f4f4f5" }}>
              {resolvedTitle}
            </h3>
            <p style={{ margin: "3px 0 0 0", fontSize: "12.5px", color: "#a1a1aa" }}>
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
              background: "#27272a",
              border: "none",
              width: "32px",
              height: "32px",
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
            <div style={{ ...iconCircleStyle, backgroundColor: "rgba(225, 29, 72, 0.14)", color: "#f43f5e" }}>
              {isVideo ? <Film size={20} strokeWidth={2.2} /> : <ImageIcon size={20} strokeWidth={2.2} />}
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
            <div style={{ ...iconCircleStyle, backgroundColor: "rgba(255, 255, 255, 0.08)", color: "#f4f4f5" }}>
              <Camera size={20} strokeWidth={2.2} />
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
            <div style={{ ...iconCircleStyle, backgroundColor: "rgba(255, 255, 255, 0.08)", color: "#d4d4d8" }}>
              <FolderOpen size={20} strokeWidth={2.2} />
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
            height: "44px",
            marginTop: "12px",
            borderRadius: "14px",
            border: "none",
            backgroundColor: "#27272a",
            color: "#d4d4d8",
            fontSize: "14px",
            fontWeight: "700",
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
  borderRadius: "16px",
  border: "none",
  backgroundColor: "#27272a",
  cursor: "pointer",
  touchAction: "manipulation"
};

const iconCircleStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const optionTitleStyle = {
  fontSize: "14.5px",
  fontWeight: "700",
  color: "#f4f4f5"
};

const optionSubStyle = {
  fontSize: "12px",
  color: "#a1a1aa",
  marginTop: "2px"
};
