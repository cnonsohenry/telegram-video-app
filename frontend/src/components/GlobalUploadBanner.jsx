import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, AlertCircle, RotateCcw, X, Film, Sparkles, Loader2 } from "lucide-react";
import {
  subscribeUploads,
  cancelUploadJob,
  retryUploadJob,
  dismissUploadJob
} from "../utils/uploadManager";

function formatBytesMb(bytes) {
  const n = Number(bytes || 0);
  if (n <= 0) return "0 MB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSpeed(bps) {
  const n = Number(bps || 0);
  if (n < 1024) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB/s`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB/s`;
}

/**
 * Floating Instagram/TikTok-style upload status dock.
 * Renders smoothly near top of screen without blocking browsing, scroll, or taps underneath.
 */
export default function GlobalUploadBanner({ onOpenVideo = null }) {
  const [jobs, setJobs] = useState([]);

  useEffect(() => subscribeUploads(setJobs), []);

  if (!jobs || jobs.length === 0 || typeof document === "undefined") return null;

  return createPortal(
    <div
      data-global-upload-banner="true"
      style={{
        position: "fixed",
        top: "max(12px, env(safe-area-inset-top))",
        left: "50%",
        transform: "translateX(-50%)",
        width: "min(440px, calc(100vw - 24px))",
        zIndex: 1000260,
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        pointerEvents: "none"
      }}
    >
      {jobs.slice(0, 2).map((job) => {
        const isUploading = job.status === "uploading" || job.status === "processing";
        const isSuccess = job.status === "success";
        const isError = job.status === "error";
        const speedText = formatSpeed(job.speedBps);
        const subMeta = isUploading
          ? job.status === "processing"
            ? `${formatBytesMb(job.totalBytes)} · Finalizing media`
            : [
                `${formatBytesMb(job.loadedBytes)} / ${formatBytesMb(job.totalBytes)}`,
                speedText,
                job.etaSec && job.etaSec < 600 ? `~${job.etaSec}s left` : ""
              ]
                .filter(Boolean)
                .join(" · ")
          : isError
            ? job.error || "Check your connection and try again."
            : job.kind === "story"
              ? "Visible for 24h in Stories"
              : job.isVip
                ? "Published to VIP Subscribers"
                : "Published to Community";

        return (
          <div
            key={job.id}
            style={{
              pointerEvents: "auto",
              backgroundColor: "rgba(24, 24, 27, 0.96)",
              backdropFilter: "blur(14px)",
              WebkitBackdropFilter: "blur(14px)",
              border: isError
                ? "1px solid rgba(244, 63, 94, 0.32)"
                : isSuccess
                  ? "1px solid rgba(52, 211, 153, 0.28)"
                  : "1px solid rgba(255, 255, 255, 0.1)",
              borderRadius: "16px",
              overflow: "hidden",
              boxShadow: "0 14px 36px rgba(0, 0, 0, 0.52)",
              color: "#f4f4f5",
              animation: "nhmAuthFadeUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                padding: "10px 12px"
              }}
            >
              {/* Cover thumbnail preview */}
              <div
                style={{
                  width: "40px",
                  height: "40px",
                  borderRadius: "10px",
                  overflow: "hidden",
                  backgroundColor: "#27272a",
                  flexShrink: 0,
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center"
                }}
              >
                {job.thumbPreviewUrl ? (
                  <img
                    src={job.thumbPreviewUrl}
                    alt=""
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                ) : job.kind === "story" ? (
                  <Sparkles size={16} color="#a1a1aa" />
                ) : (
                  <Film size={16} color="#a1a1aa" />
                )}
                {isUploading && (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      backgroundColor: "rgba(9, 9, 11, 0.45)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center"
                    }}
                  >
                    <Loader2 size={15} color="#f4f4f5" className="spin-animation" />
                  </div>
                )}
              </div>

              {/* Status text & telemetry */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "13px",
                    fontWeight: "700",
                    color: "#f4f4f5",
                    lineHeight: "1.25"
                  }}
                >
                  {isSuccess && <CheckCircle2 size={14} color="#34d399" style={{ flexShrink: 0 }} />}
                  {isError && <AlertCircle size={14} color="#fb7185" style={{ flexShrink: 0 }} />}
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {job.statusText}
                  </span>
                  {isUploading && (
                    <span
                      style={{
                        marginLeft: "auto",
                        fontSize: "11.5px",
                        fontWeight: "700",
                        color: "#d4d4d8",
                        fontVariantNumeric: "tabular-nums",
                        flexShrink: 0
                      }}
                    >
                      {job.progress}%
                    </span>
                  )}
                </div>
                <div
                  style={{
                    fontSize: "11.5px",
                    color: isError ? "#fda4af" : "#a1a1aa",
                    marginTop: "2px",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontVariantNumeric: "tabular-nums"
                  }}
                >
                  {subMeta}
                </div>
              </div>

              {/* Contextual Controls */}
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                {isUploading && (
                  <button
                    type="button"
                    onClick={() => cancelUploadJob(job.id)}
                    aria-label="Cancel upload"
                    title="Cancel upload"
                    style={{
                      backgroundColor: "#27272a",
                      color: "#e4e4e7",
                      border: "none",
                      borderRadius: "9999px",
                      padding: "6px 10px",
                      fontSize: "11.5px",
                      fontWeight: "600",
                      cursor: "pointer"
                    }}
                  >
                    Cancel
                  </button>
                )}

                {isError && job.canRetry && (
                  <button
                    type="button"
                    onClick={() => retryUploadJob(job.id)}
                    style={{
                      backgroundColor: "#e4e4e7",
                      color: "#09090b",
                      border: "none",
                      borderRadius: "9999px",
                      padding: "6px 11px",
                      fontSize: "11.5px",
                      fontWeight: "700",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px"
                    }}
                  >
                    <RotateCcw size={12} />
                    <span>Retry</span>
                  </button>
                )}

                {isSuccess && job.kind === "post" && job.result && onOpenVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      const v = job.result;
                      dismissUploadJob(job.id);
                      onOpenVideo(v);
                    }}
                    style={{
                      backgroundColor: "#e4e4e7",
                      color: "#09090b",
                      border: "none",
                      borderRadius: "9999px",
                      padding: "6px 12px",
                      fontSize: "11.5px",
                      fontWeight: "700",
                      cursor: "pointer"
                    }}
                  >
                    View
                  </button>
                )}

                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => dismissUploadJob(job.id)}
                    aria-label="Dismiss"
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "#a1a1aa",
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer"
                    }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>

            {/* Smooth bottom progress strip */}
            {isUploading && (
              <div style={{ width: "100%", height: "3px", backgroundColor: "#27272a" }}>
                <div
                  style={{
                    width: `${Math.max(4, Math.min(100, job.progress))}%`,
                    height: "100%",
                    backgroundColor: job.isVip ? "#f43f5e" : "#e4e4e7",
                    transition: "width 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>,
    document.body
  );
}
