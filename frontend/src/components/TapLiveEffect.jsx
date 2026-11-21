import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const MAX_ACTIVE_NODES = 24;

/**
 * Global non-blocking live tap & vanishing ripple/spark overlay.
 * Observes passive capture-phase pointerdown events without intercepting clicks or scrolling.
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
      if (!e.clientX && !e.clientY) return;

      const target = e.target;
      if (
        target?.closest?.("input, textarea, select, [contenteditable='true'], [data-tap-none]")
      ) {
        return;
      }

      const layer = layerRef.current;
      if (!layer) return;

      // Bound active particle nodes to guarantee 60fps under rapid multi-taps
      while (layer.childElementCount > MAX_ACTIVE_NODES && layer.firstElementChild) {
        layer.firstElementChild.remove();
      }

      const interactiveEl = target?.closest?.("button, a, [role='button'], [data-tap-accent]");
      const accentAttr =
        target?.closest?.("[data-tap-accent]")?.getAttribute?.("data-tap-accent") || "";
      const isCrimson =
        accentAttr === "crimson" ||
        Boolean(target?.closest?.(".nhm-heart-btn"));
      const isInteractive = Boolean(interactiveEl);

      const tapColor = isCrimson
        ? "rgba(244, 63, 94, 0.78)"
        : isInteractive
          ? "rgba(244, 244, 245, 0.56)"
          : "rgba(255, 255, 255, 0.28)";
      const tapGlow = isCrimson
        ? "rgba(225, 29, 72, 0.34)"
        : isInteractive
          ? "rgba(255, 255, 255, 0.2)"
          : "rgba(255, 255, 255, 0.1)";

      const x = Math.round(e.clientX);
      const y = Math.round(e.clientY);

      const spawn = (className, extraStyles = {}, timeoutMs = 520) => {
        const el = document.createElement("span");
        el.className = className;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        el.style.setProperty("--tap-color", tapColor);
        el.style.setProperty("--tap-glow", tapGlow);
        for (const [k, v] of Object.entries(extraStyles)) {
          if (k.startsWith("--")) el.style.setProperty(k, v);
          else el.style[k] = v;
        }
        const cleanup = () => {
          if (el.isConnected) el.remove();
        };
        el.addEventListener("animationend", cleanup, { once: true });
        setTimeout(cleanup, timeoutMs);
        layer.appendChild(el);
      };

      spawn("nhm-tap-ring", {}, 520);

      if (isInteractive) {
        spawn("nhm-tap-glow", {}, 420);
        const sparkCount = isCrimson ? 6 : 4;
        const baseAngle = Math.random() * Math.PI * 2;
        for (let i = 0; i < sparkCount; i += 1) {
          const angle = baseAngle + (i * (Math.PI * 2)) / sparkCount + (Math.random() * 0.35 - 0.17);
          const dist = (isCrimson ? 18 : 14) + Math.random() * 10;
          spawn(
            "nhm-tap-spark",
            {
              "--dx": `${(Math.cos(angle) * dist).toFixed(1)}px`,
              "--dy": `${(Math.sin(angle) * dist).toFixed(1)}px`
            },
            500
          );
        }
      }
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
