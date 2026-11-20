import { useState, useEffect, useRef, useCallback } from "react";

function readVisualViewport() {
  if (typeof window === "undefined") {
    return { top: 0, left: 0, width: 0, height: 0 };
  }
  const vv = window.visualViewport;
  return {
    top: Math.max(0, Math.round(vv?.offsetTop || 0)),
    left: Math.max(0, Math.round(vv?.offsetLeft || 0)),
    width: Math.round(vv?.width || window.innerWidth || 0),
    height: Math.round(vv?.height || window.innerHeight || 0)
  };
}

/**
 * Tracks the active mobile visual viewport (above soft keyboard) across both
 * interactive-widget=resizes-content (Android Chrome) and resizes-visual (iOS Safari).
 */
export function useVisualViewport(enabled = true) {
  const initial = readVisualViewport();
  const baseHeightRef = useRef(initial.height);
  const lastWidthRef = useRef(initial.width);
  const timersRef = useRef([]);

  const [state, setState] = useState(() => ({
    ...initial,
    keyboardOpen: false
  }));

  const update = useCallback(() => {
    if (!enabled || typeof window === "undefined") return;
    const next = readVisualViewport();
    if (next.height <= 0) return;

    // Reset baseline screen height on orientation / width changes
    if (Math.abs(next.width - lastWidthRef.current) > 40) {
      lastWidthRef.current = next.width;
      baseHeightRef.current = next.height;
    } else if (next.height > baseHeightRef.current) {
      baseHeightRef.current = next.height;
    }

    const keyboardOpen = baseHeightRef.current - next.height > 100;

    setState((prev) => {
      if (
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.keyboardOpen === keyboardOpen
      ) {
        return prev;
      }
      return {
        ...next,
        keyboardOpen
      };
    });
  }, [enabled]);

  const clearScheduled = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  }, []);

  const resync = useCallback(() => {
    if (!enabled || typeof window === "undefined") return;
    clearScheduled();
    update();
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(update);
    }
    [60, 180, 340].forEach((ms) => {
      const t = setTimeout(update, ms);
      timersRef.current.push(t);
    });
  }, [enabled, update, clearScheduled]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      clearScheduled();
      return;
    }

    const initialSync = readVisualViewport();
    lastWidthRef.current = initialSync.width;
    baseHeightRef.current = Math.max(initialSync.height, window.innerHeight || 0);
    update();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener("resize", update);
      vv.addEventListener("scroll", update);
    }
    window.addEventListener("resize", update);

    return () => {
      clearScheduled();
      if (vv) {
        vv.removeEventListener("resize", update);
        vv.removeEventListener("scroll", update);
      }
      window.removeEventListener("resize", update);
    };
  }, [enabled, update, clearScheduled]);

  return {
    ...state,
    resync
  };
}

export default useVisualViewport;
