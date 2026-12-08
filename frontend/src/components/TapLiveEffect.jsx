import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const MAX_ACTIVE_WASHES = 3;
const MAX_TAP_MOVEMENT_PX = 7;
const MAX_TAP_DURATION_MS = 280;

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
 * Restrained compact-icon tap feedback. Fires only on completed short taps
 * (never during scroll drags) and strictly on compact chrome icon buttons—never
 * across cards, links, rows, feed bars, or pill/text buttons.
 */
export default function TapLiveEffect() {
  const layerRef = useRef(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return undefined;

    let pendingTouch = null;

    const resolveCompactIcon = (target) => {
      if (
        target?.closest?.(
          "input, textarea, select, [contenteditable='true'], [data-tap-none], [data-feed-action-bar], a"
        )
      ) {
        return null;
      }

      const interactive = target?.closest?.(
        "nav button, header button, button[aria-label], [data-tap-icon]"
      );
      if (!interactive) return null;
      if (interactive.matches(":disabled, [aria-disabled='true']")) return null;

      const isNavBtn = Boolean(interactive.closest("nav"));
      const rect = interactive.getBoundingClientRect();
      if (rect.width < 16 || rect.height < 16) return null;

      if (!isNavBtn && (rect.width > 52 || rect.height > 52)) {
        return null;
      }
      if (isNavBtn && rect.height > 64) {
        return null;
      }

      // Allow only pure icon controls (or icons with an unread numeric badge like "3" / "99+")
      const labelText = (interactive.innerText || "").trim();
      if (labelText.length > 0 && !/^\d{1,3}\+?$/.test(labelText)) return null;
      if (!interactive.querySelector("svg, img")) return null;

      return interactive;
    };

    const spawnIconWash = (interactive) => {
      const layer = layerRef.current;
      if (!layer || !interactive.isConnected) return;

      while (layer.childElementCount >= MAX_ACTIVE_WASHES && layer.firstElementChild) {
        layer.firstElementChild.remove();
      }

      const computed = window.getComputedStyle(interactive);
      const isLightSurface = parseRgbBrightness(computed.backgroundColor) > 165;
      const washColor = isLightSurface
        ? "rgba(0, 0, 0, 0.06)"
        : "rgba(255, 255, 255, 0.07)";

      const glyph = interactive.querySelector("svg, img") || interactive;
      const glyphRect = glyph.getBoundingClientRect();
      const baseSize = glyphRect.width > 0 ? Math.min(glyphRect.width, glyphRect.height) : 24;
      const diameter = Math.round(Math.max(26, Math.min(34, baseSize + 6)));
      const cx = Math.round(glyphRect.left + glyphRect.width / 2);
      const cy = Math.round(glyphRect.top + glyphRect.height / 2);

      const el = document.createElement("span");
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
      setTimeout(cleanup, 250);
      layer.appendChild(el);
    };

    const handlePointerDown = (e) => {
      if (e.button && e.button > 0) return;
      const interactive = resolveCompactIcon(e.target);
      if (!interactive) {
        pendingTouch = null;
        return;
      }
      pendingTouch = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        time: performance.now(),
        interactive
      };
    };

    const handlePointerMove = (e) => {
      if (!pendingTouch || e.pointerId !== pendingTouch.pointerId) return;
      if (
        Math.hypot(e.clientX - pendingTouch.x, e.clientY - pendingTouch.y) > MAX_TAP_MOVEMENT_PX
      ) {
        pendingTouch = null;
      }
    };

    const handlePointerCancel = (e) => {
      if (pendingTouch && e.pointerId === pendingTouch.pointerId) {
        pendingTouch = null;
      }
    };

    const handlePointerUp = (e) => {
      if (!pendingTouch || e.pointerId !== pendingTouch.pointerId) return;
      const candidate = pendingTouch;
      pendingTouch = null;

      const moved = Math.hypot(e.clientX - candidate.x, e.clientY - candidate.y);
      const elapsed = performance.now() - candidate.time;
      if (moved > MAX_TAP_MOVEMENT_PX || elapsed > MAX_TAP_DURATION_MS) return;

      spawnIconWash(candidate.interactive);
    };

    document.addEventListener("pointerdown", handlePointerDown, { capture: true, passive: true });
    document.addEventListener("pointermove", handlePointerMove, { capture: true, passive: true });
    document.addEventListener("pointercancel", handlePointerCancel, { capture: true, passive: true });
    document.addEventListener("pointerup", handlePointerUp, { capture: true, passive: true });

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      document.removeEventListener("pointermove", handlePointerMove, { capture: true });
      document.removeEventListener("pointercancel", handlePointerCancel, { capture: true });
      document.removeEventListener("pointerup", handlePointerUp, { capture: true });
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(<div ref={layerRef} className="nhm-tap-layer" aria-hidden="true" />, document.body);
}
