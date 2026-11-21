import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const MAX_ACTIVE_RIPPLES = 10;

const parseRgbBrightness = (bgColor) => {
  if (!bgColor || bgColor === "transparent" || bgColor === "rgba(0, 0, 0, 0)") return 0;
  const match = bgColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!match) return 0;
  const alpha = match[4] !== undefined ? Number(match[4]) : 1;
  if (alpha < 0.25) return 0;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  return (r * 299 + g * 587 + b * 114) / 1000;
};

/**
 * Android-style translucent vanishing gray tap highlight bounded strictly to interactive
 * buttons, icons, links, and rows. Never fires on empty space or non-interactive surfaces.
 */
export default function TapLiveEffect() {
  const layerRef = useRef(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return undefined;

    const handlePointerDown = (e) => {
      if (e.button && e.button > 0) return;

      const target = e.target;
      if (
        target?.closest?.("input, textarea, select, [contenteditable='true'], [data-tap-none]")
      ) {
        return;
      }

      const interactive = target?.closest?.(
        "button, a, [role='button'], .nhm-tactile, .comment-action-btn"
      );
      if (!interactive) return;
      if (interactive.matches(":disabled, [aria-disabled='true']")) return;

      const rect = interactive.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      // Ignore oversized backdrop or full-card containers so only crisp UI controls ripple
      if (
        rect.height > window.innerHeight * 0.45 ||
        (rect.width > window.innerWidth * 0.9 && rect.height > 150)
      ) {
        return;
      }

      const layer = layerRef.current;
      if (!layer) return;

      while (layer.childElementCount > MAX_ACTIVE_RIPPLES && layer.firstElementChild) {
        layer.firstElementChild.remove();
      }

      const computed = window.getComputedStyle(interactive);
      const isLightSurface = parseRgbBrightness(computed.backgroundColor) > 165;
      const washColor = isLightSurface
        ? "rgba(0, 0, 0, 0.13)"
        : "rgba(255, 255, 255, 0.16)";

      const isFooterTab = Boolean(interactive.closest("nav"));
      const hasOnlySmallText = (interactive.innerText || "").trim().length <= 4;
      const isCompactIconControl =
        isFooterTab ||
        Math.max(rect.width, rect.height) <= 56 ||
        (interactive.querySelector("svg") && hasOnlySmallText && rect.width <= 76);

      if (isCompactIconControl) {
        const el = document.createElement("span");
        const diameter = Math.round(
          Math.max(40, Math.min(54, Math.max(rect.width, rect.height, 42)))
        );
        const cx = Math.round(rect.left + rect.width / 2);
        const cy = Math.round(rect.top + rect.height / 2);

        el.className = "nhm-android-icon-wash";
        el.style.left = `${cx}px`;
        el.style.top = `${cy}px`;
        el.style.width = `${diameter}px`;
        el.style.height = `${diameter}px`;
        el.style.setProperty("--tap-wash", washColor);

        const cleanup = () => {
          if (el.isConnected) el.remove();
        };
        el.addEventListener("animationend", cleanup, { once: true });
        setTimeout(cleanup, 460);
        layer.appendChild(el);
        return;
      }

      // Bounded Android surface ripple clipped cleanly to the tapped row/pill/card geometry
      const clip = document.createElement("span");
      clip.className = "nhm-android-surface-clip";
      clip.style.left = `${rect.left}px`;
      clip.style.top = `${rect.top}px`;
      clip.style.width = `${rect.width}px`;
      clip.style.height = `${rect.height}px`;
      clip.style.borderRadius = computed.borderRadius || "12px";

      const localX =
        typeof e.clientX === "number" && e.clientX > 0
          ? e.clientX - rect.left
          : rect.width / 2;
      const localY =
        typeof e.clientY === "number" && e.clientY > 0
          ? e.clientY - rect.top
          : rect.height / 2;

      const maxDx = Math.max(localX, rect.width - localX);
      const maxDy = Math.max(localY, rect.height - localY);
      const rippleDiameter = Math.ceil(Math.hypot(maxDx, maxDy) * 2.1);

      const wave = document.createElement("span");
      wave.className = "nhm-android-surface-ripple";
      wave.style.left = `${localX}px`;
      wave.style.top = `${localY}px`;
      wave.style.width = `${rippleDiameter}px`;
      wave.style.height = `${rippleDiameter}px`;
      wave.style.setProperty("--tap-wash", washColor);

      const cleanup = () => {
        if (clip.isConnected) clip.remove();
      };
      wave.addEventListener("animationend", cleanup, { once: true });
      setTimeout(cleanup, 520);

      clip.appendChild(wave);
      layer.appendChild(clip);
    };

    document.addEventListener("pointerdown", handlePointerDown, {
      capture: true,
      passive: true
    });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, { capture: true });
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(<div ref={layerRef} className="nhm-tap-layer" aria-hidden="true" />, document.body);
}
