import { useEffect } from "react";

/**
 * Adds silky exponential-decay momentum inertia (gradual TikTok-style deceleration)
 * to desktop overflow containers while leaving touch, nested scrollable regions,
 * and native scrollbar dragging completely intact.
 */
export default function useSmoothWheelScroll(
  scrollRef,
  { enabled = true, damping = 4.8 } = {}
) {
  useEffect(() => {
    const el = scrollRef?.current;
    if (!enabled || !el || typeof window === "undefined") return undefined;

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      return undefined;
    }

    let currentTop = el.scrollTop || 0;
    let targetTop = currentTop;
    let lastWrittenTop = currentTop;
    let activeDamping = damping;
    let rafId = 0;
    let lastTs = 0;
    let lastWheelTs = 0;
    let lastWheelDir = 0;
    let streakBoost = 1;

    const stopGlide = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
      currentTop = el.scrollTop;
      targetTop = el.scrollTop;
      lastWrittenTop = el.scrollTop;
    };

    const hasScrollableChild = (target, deltaY) => {
      let node = target;
      while (node && node !== el && node instanceof Element) {
        const overflowY = window.getComputedStyle(node).overflowY;
        if (overflowY === "auto" || overflowY === "scroll") {
          const max = node.scrollHeight - node.clientHeight;
          if (max > 2) {
            if (deltaY > 0 && node.scrollTop < max - 1) return true;
            if (deltaY < 0 && node.scrollTop > 1) return true;
          }
        }
        node = node.parentElement;
      }
      return false;
    };

    const step = (now) => {
      if (!lastTs) lastTs = now;
      const dt = Math.min(Math.max((now - lastTs) / 1000, 0.001), 0.05);
      lastTs = now;

      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (targetTop > maxScroll) targetTop = maxScroll;
      if (targetTop < 0) targetTop = 0;

      const diff = targetTop - currentTop;
      // Feather all the way down to 0.12px so the scroll eases out gently with no sharp stop
      if (Math.abs(diff) < 0.12) {
        currentTop = targetTop;
        el.scrollTop = targetTop;
        lastWrittenTop = el.scrollTop;
        rafId = 0;
        lastTs = 0;
        return;
      }

      const factor = 1 - Math.exp(-activeDamping * dt);
      currentTop += diff * factor;
      el.scrollTop = currentTop;
      lastWrittenTop = el.scrollTop;
      rafId = window.requestAnimationFrame(step);
    };

    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      let delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 20;
      else if (e.deltaMode === 2) delta *= el.clientHeight;
      if (Math.abs(delta) < 0.01) return;

      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (maxScroll <= 1) return;
      if (hasScrollableChild(e.target, delta)) return;

      e.preventDefault();

      if (!rafId) {
        currentTop = el.scrollTop;
        targetTop = el.scrollTop;
        lastWrittenTop = el.scrollTop;
      }

      const now = performance.now();
      const dir = Math.sign(delta);
      const isCoarseWheel = Math.abs(delta) >= 32;

      if (isCoarseWheel && dir === lastWheelDir && now - lastWheelTs < 110) {
        streakBoost = Math.min(1.52, streakBoost + 0.09);
      } else if (dir !== lastWheelDir) {
        // Instantly pivot direction without sluggish overshoot
        targetTop = currentTop;
        streakBoost = 1;
      } else {
        streakBoost = Math.max(1, streakBoost * 0.92);
      }
      lastWheelTs = now;
      lastWheelDir = dir;

      // Coarse mouse wheel gets deeper, silky coast; precision trackpad micro-deltas stay faithful
      activeDamping = isCoarseWheel ? damping : Math.max(damping, 6.2);
      const impulse = isCoarseWheel ? delta * 1.24 * streakBoost : delta * 1.02;
      targetTop = Math.max(0, Math.min(maxScroll, targetTop + impulse));

      if (!rafId) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(step);
      }
    };

    const onScroll = () => {
      if (rafId) {
        // Allow subpixel rounding tolerance (6px) so DPR rounding never aborts the deceleration tail
        if (Math.abs(el.scrollTop - lastWrittenTop) > 6) {
          stopGlide();
        }
      } else {
        currentTop = el.scrollTop;
        targetTop = el.scrollTop;
        lastWrittenTop = el.scrollTop;
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", stopGlide, { passive: true });

    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", stopGlide);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [scrollRef, enabled, damping]);
}
