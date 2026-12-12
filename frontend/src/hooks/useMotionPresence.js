import { useEffect, useRef, useState } from "react";

export const MOTION_DURATIONS = {
  push: 220,
  pop: 190,
  sheet: 190,
  card: 185,
  playerExit: 185,
};

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Retains mounted state and last truthy payload briefly after closing so exit
 * transitions (slide-right pop, sheet-down, card scale-out) finish cleanly.
 */
export function useMotionPresence(value, durationMs = MOTION_DURATIONS.pop) {
  const isOpen = Boolean(value);
  const [mounted, setMounted] = useState(isOpen);
  const [isExiting, setIsExiting] = useState(false);
  const retainedRef = useRef(value || null);
  const timerRef = useRef(null);

  if (isOpen) {
    retainedRef.current = value;
  }

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isOpen) {
      setMounted(true);
      setIsExiting(false);
      return;
    }

    if (!mounted) {
      retainedRef.current = null;
      return;
    }

    const effectiveDuration = prefersReducedMotion() ? 0 : Math.max(0, Number(durationMs || 0));
    if (effectiveDuration === 0) {
      setIsExiting(false);
      setMounted(false);
      retainedRef.current = null;
      return;
    }

    setIsExiting(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setIsExiting(false);
      setMounted(false);
      retainedRef.current = null;
    }, effectiveDuration);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isOpen, durationMs, mounted]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const effectiveDuration = prefersReducedMotion() ? 0 : Math.max(0, Number(durationMs || 0));
  const immediateExiting = Boolean(!isOpen && mounted && effectiveDuration > 0);

  return {
    mounted: isOpen || mounted,
    isActive: isOpen,
    isExiting: immediateExiting || (!isOpen && isExiting),
    value: isOpen ? value : retainedRef.current,
  };
}

export default useMotionPresence;
