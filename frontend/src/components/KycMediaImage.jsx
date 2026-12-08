import React, { useEffect, useState } from "react";
import { Loader2, ImageOff } from "lucide-react";
import { APP_CONFIG } from "../config";

/**
 * Renders either local object/data URLs directly or fetches protected KYC proxy media
 * (`/api/creator/kyc/media/:filename`) with the active Bearer token so document URLs
 * never require public bucket exposure or token query parameters.
 */
export default function KycMediaImage({
  src,
  alt = "KYC Media",
  style = {},
  className = "",
  fallbackText = "Unavailable"
}) {
  const [resolvedSrc, setResolvedSrc] = useState(() => {
    if (!src) return "";
    if (src.startsWith("blob:") || src.startsWith("data:")) return src;
    return "";
  });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setResolvedSrc("");
      setLoading(false);
      setFailed(false);
      return;
    }

    if (src.startsWith("blob:") || src.startsWith("data:")) {
      setResolvedSrc(src);
      setLoading(false);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let createdObjectUrl = "";
    const controller = new AbortController();

    const loadProtectedImage = async () => {
      setLoading(true);
      setFailed(false);
      try {
        const token = localStorage.getItem("token");
        const targetUrl = src.startsWith("/") ? `${APP_CONFIG.apiUrl}${src}` : src;
        const isProtectedProxy = targetUrl.includes("/api/creator/kyc/media/");
        if (!isProtectedProxy) {
          if (!cancelled) {
            setResolvedSrc(targetUrl);
            setLoading(false);
          }
          return;
        }

        const res = await fetch(targetUrl, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        createdObjectUrl = URL.createObjectURL(blob);
        if (!cancelled) {
          setResolvedSrc(createdObjectUrl);
          setLoading(false);
        }
      } catch (err) {
        if (err.name === "AbortError") return;
        if (!cancelled) {
          setFailed(true);
          setResolvedSrc("");
          setLoading(false);
        }
      }
    };

    loadProtectedImage();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) {
        try {
          URL.revokeObjectURL(createdObjectUrl);
        } catch (err) {
          console.debug("Revoke object URL notice:", err);
        }
      }
    };
  }, [src]);

  if (!src) return null;

  if (loading && !resolvedSrc) {
    return (
      <div
        className={className}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#14161c",
          color: "#71717a",
          ...style
        }}
      >
        <Loader2 size={16} className="spin" />
      </div>
    );
  }

  if (failed || !resolvedSrc) {
    return (
      <div
        className={className}
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "4px",
          backgroundColor: "#14161c",
          color: "#71717a",
          fontSize: "10.5px",
          ...style
        }}
      >
        <ImageOff size={14} />
        <span>{fallbackText}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}
