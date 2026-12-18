import { useEffect, useRef } from "react";
import { triggerHaptic } from "../utils/haptics";

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Checks whether the touch originated inside a horizontal scroll container (e.g. album carousel,
 * stories bar, highlights strip, category nav) or interactive range/input control that should own
 * horizontal dragging in the given direction (`dx > 0` = swiping right, `dx < 0` = swiping left).
 */
export function hasCompetingHorizontalScroller(target, stopAtEl, dx = 0) {
  if (!target || !(target instanceof Element)) return false;
  if (target.closest('input[type="range"], [data-gesture-ignore="true"]')) {
    return true;
  }
  let el = target;
  while (el && el !== stopAtEl && el !== document.body && el !== document.documentElement) {
    if (el instanceof Element) {
      const style = window.getComputedStyle(el);
      const isScrollableX =
        (style.overflowX === "auto" || style.overflowX === "scroll") &&
        el.scrollWidth > el.clientWidth + 4;
      if (isScrollableX) {
        // Allow swipe-back/prev-tab if swiping right while already at left edge of carousel
        if (dx > 0 && el.scrollLeft <= 2) {
          el = el.parentElement;
          continue;
        }
        // Allow swipe-next-tab if swiping left while already at right edge of carousel
        if (dx < 0 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 2) {
          el = el.parentElement;
          continue;
        }
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Singleton imperative left-edge glass chevron indicator driven purely via GPU styles
 * (0 React renders during touchmove).
 */
let edgePillEl = null;
function getOrCreateEdgePill() {
  if (typeof document === "undefined") return null;
  if (edgePillEl && edgePillEl.isConnected) return edgePillEl;
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("data-swipe-back-pill", "true");
  el.style.cssText = [
    "position:fixed",
    "left:0",
    "top:50%",
    "width:38px",
    "height:52px",
    "margin-top:-26px",
    "border-radius:0 9999px 9999px 0",
    "background:rgba(24,24,27,0.88)",
    "border:1px solid rgba(255,255,255,0.14)",
    "border-left:none",
    "box-shadow:0 8px 24px rgba(0,0,0,0.45)",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "color:#f4f4f5",
    "pointer-events:none",
    "z-index:2147483640",
    "opacity:0",
    "transform:translate3d(-44px,0,0) scale(0.86)",
    "will-change:transform,opacity",
    "transition:none"
  ].join(";");
  el.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>';
  document.body.appendChild(el);
  edgePillEl = el;
  return el;
}

function updateEdgePill(progress, ready) {
  const pill = getOrCreateEdgePill();
  if (!pill) return;
  const clamped = Math.max(0, Math.min(1, progress));
  const tx = -42 + clamped * 44;
  const scale = ready ? 1.06 : 0.86 + clamped * 0.14;
  pill.style.transition = "none";
  pill.style.opacity = String(Math.min(1, clamped * 1.4));
  pill.style.transform = `translate3d(${tx.toFixed(1)}px, 0, 0) scale(${scale.toFixed(3)})`;
  pill.style.background = ready ? "rgba(228,228,231,0.96)" : "rgba(24,24,27,0.88)";
  pill.style.color = ready ? "#09090b" : "#f4f4f5";
}

function hideEdgePill() {
  if (!edgePillEl) return;
  edgePillEl.style.transition = "transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease-out";
  edgePillEl.style.opacity = "0";
  edgePillEl.style.transform = "translate3d(-44px, 0, 0) scale(0.84)";
}

/**
 * iOS / Telegram-style interactive swipe-right-to-go-back hook.
 * Slides the target container smoothly with the user's finger at 60fps (0 React re-renders),
 * shows a frosted left-edge chevron indicator, and commits or springs back based on distance/velocity.
 */
export function useSwipeBack({
  ref,
  onBack,
  enabled = true,
  edgeOnly = false,
  edgeWidth = 44,
  thresholdRatio = 0.27,
  translateContent = true,
  backdropRef = null,
  keepOffscreenOnCommit = false,
  rebindKey = null,
}) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    const el = ref?.current;
    if (!enabled || !el || typeof window === "undefined") return;

    let tracking = false;
    let lockedHorizontal = false;
    let cancelled = false;
    let startX = 0;
    let startY = 0;
    let startTs = 0;
    let lastX = 0;
    let lastTs = 0;
    let velocityX = 0;
    let hapticFired = false;
    let startTarget = null;

    const resetStyles = (animate = true) => {
      hideEdgePill();
      if (!translateContent) return;
      if (animate && !prefersReducedMotion()) {
        el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "translate3d(0, 0, 0)";
        if (backdropRef?.current) {
          backdropRef.current.style.transition = "opacity 200ms ease-out";
          backdropRef.current.style.opacity = "";
        }
        const clearLater = () => {
          if (el) {
            el.style.transition = "";
            el.style.transform = "";
            el.style.willChange = "";
          }
          if (backdropRef?.current) {
            backdropRef.current.style.transition = "";
          }
        };
        setTimeout(clearLater, 230);
      } else {
        el.style.transition = "";
        el.style.transform = "";
        el.style.willChange = "";
        if (backdropRef?.current) {
          backdropRef.current.style.transition = "";
          backdropRef.current.style.opacity = "";
        }
      }
    };

    const onTouchStart = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (edgeOnly && t.clientX > edgeWidth) return;
      // Avoid fighting system OS extreme-edge gesture (<10px on iOS Safari) if non-edgeOnly
      if (!edgeOnly && t.clientX < 8) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"], [data-swipe-back-ignore="true"]')) {
        return;
      }
      tracking = true;
      lockedHorizontal = false;
      cancelled = false;
      hapticFired = false;
      startX = t.clientX;
      startY = t.clientY;
      lastX = t.clientX;
      startTs = performance.now();
      lastTs = startTs;
      velocityX = 0;
      startTarget = e.target;
    };

    const onTouchMove = (e) => {
      if (!tracking || cancelled || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (!lockedHorizontal) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 0.9) {
          cancelled = true;
          return;
        }
        if (dx < -10) {
          cancelled = true;
          return;
        }
        if (dx > 12 && dx > Math.abs(dy) * 1.35) {
          if (hasCompetingHorizontalScroller(startTarget, el, dx)) {
            cancelled = true;
            return;
          }
          lockedHorizontal = true;
          if (translateContent) {
            // Clear completed CSS entrance animation fill-mode ("forwards") so inline transform takes effect
            el.style.animation = "none";
            el.style.transition = "none";
            el.style.willChange = "transform";
            if (backdropRef?.current) {
              backdropRef.current.style.animation = "none";
            }
          }
        } else {
          return;
        }
      }

      const now = performance.now();
      const dt = Math.max(1, now - lastTs);
      velocityX = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastTs = now;

      const vw = window.innerWidth || 390;
      const clampedDx = Math.max(0, Math.min(vw, dx));
      const thresholdPx = Math.max(76, vw * thresholdRatio);
      const progress = Math.min(1, clampedDx / thresholdPx);
      const ready = clampedDx >= thresholdPx || (clampedDx > 48 && velocityX > 0.42);

      if (ready && !hapticFired) {
        hapticFired = true;
        triggerHaptic("light");
      } else if (!ready && hapticFired && clampedDx < thresholdPx * 0.8) {
        hapticFired = false;
      }

      updateEdgePill(progress, ready);

      if (translateContent && !prefersReducedMotion()) {
        el.style.transform = `translate3d(${clampedDx.toFixed(1)}px, 0, 0)`;
        if (backdropRef?.current) {
          const opacity = Math.max(0.08, 1 - (clampedDx / vw) * 0.85);
          backdropRef.current.style.transition = "none";
          backdropRef.current.style.opacity = String(opacity);
        }
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      const wasLocked = lockedHorizontal;
      tracking = false;
      lockedHorizontal = false;
      if (!wasLocked || cancelled) return;

      const vw = window.innerWidth || 390;
      const dx = Math.max(0, lastX - startX);
      const totalDt = Math.max(1, performance.now() - startTs);
      const avgVel = dx / totalDt;
      const thresholdPx = Math.max(76, vw * thresholdRatio);
      const shouldCommit =
        dx >= thresholdPx ||
        (dx >= 52 && (velocityX > 0.38 || avgVel > 0.45));

      if (shouldCommit) {
        hideEdgePill();
        if (translateContent && !prefersReducedMotion()) {
          el.style.animation = "none";
          el.style.transition = "transform 165ms cubic-bezier(0.22, 1, 0.36, 1)";
          el.style.transform = `translate3d(${vw}px, 0, 0)`;
          if (backdropRef?.current) {
            backdropRef.current.style.animation = "none";
            backdropRef.current.style.transition = "opacity 155ms ease-out";
            backdropRef.current.style.opacity = "0";
          }
          setTimeout(() => {
            if (el) {
              if (keepOffscreenOnCommit) {
                el.style.opacity = "0";
                el.style.pointerEvents = "none";
              } else {
                el.style.transition = "";
                el.style.transform = "";
                el.style.willChange = "";
              }
            }
            onBackRef.current?.();
          }, 150);
        } else {
          onBackRef.current?.();
        }
      } else {
        resetStyles(true);
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      hideEdgePill();
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [ref, enabled, edgeOnly, edgeWidth, thresholdRatio, translateContent, backdropRef, keepOffscreenOnCommit, rebindKey]);
}

/**
 * Live fluid horizontal swipe between tabs/categories (Home, Explore, Profile, CreatorProfile, etc.).
 * - Locks vertical drift once horizontal swipe intent is established (passive: false touchmove)
 * - Tracks the user's thumb smoothly with natural rubber-band resistance at boundary tabs
 * - Streams imperative drag progress (0 React re-renders) to keep tab underline indicators synced
 * - Commits with velocity-adaptive momentum glide-out (zero snap-back flash) right into the new tab's entrance
 */
export function useSwipeTabs({
  ref,
  activeIndex,
  count,
  onChange,
  onDragProgress = null,
  enabled = true,
  visualShiftRef = null,
  ignoreRightAtFirst = false,
  leftEdgeExcludePx = 24,
  rebindKey = null,
}) {
  const stateRef = useRef({
    activeIndex,
    count,
    onChange,
    onDragProgress,
    ignoreRightAtFirst,
    leftEdgeExcludePx
  });
  stateRef.current = {
    activeIndex,
    count,
    onChange,
    onDragProgress,
    ignoreRightAtFirst,
    leftEdgeExcludePx
  };

  useEffect(() => {
    const el = ref?.current;
    if (!enabled || !el || typeof window === "undefined") return;

    let tracking = false;
    let lockedHorizontal = false;
    let cancelled = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTs = 0;
    let startTs = 0;
    let velocityX = 0;
    let hapticFired = false;
    let startTarget = null;
    let resetTimer = null;
    let pendingCommit = null;

    const getShiftEl = () => visualShiftRef?.current || el;

    const clearInlineShift = (node) => {
      if (!node) return;
      node.style.transition = "";
      node.style.transform = "";
      node.style.opacity = "";
      node.style.animation = "";
      node.style.willChange = "";
    };

    const flushPendingCommit = () => {
      if (!pendingCommit) return;
      const run = pendingCommit;
      pendingCommit = null;
      run();
    };

    const springReset = () => {
      const target = getShiftEl();
      stateRef.current.onDragProgress?.({ progress: 0, dir: null, phase: "cancel" });
      if (!target) return;
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
      if (prefersReducedMotion()) {
        clearInlineShift(target);
        return;
      }
      target.style.animation = "none";
      target.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out";
      target.style.transform = "translate3d(0, 0, 0)";
      target.style.opacity = "1";
      resetTimer = setTimeout(() => {
        resetTimer = null;
        clearInlineShift(target);
      }, 270);
    };

    const onTouchStart = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      // If user starts a rapid second swipe while the prior exit glide is finishing, flush immediately
      if (pendingCommit) {
        flushPendingCommit();
      }
      const t = e.touches[0];
      // Yield extreme left edge to swipe-back / OS back
      if (t.clientX < (stateRef.current.leftEdgeExcludePx ?? 24)) return;
      if (e.target?.closest?.('input, textarea, select, [data-swipe-tabs-ignore="true"]')) {
        return;
      }
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
      tracking = true;
      lockedHorizontal = false;
      cancelled = false;
      hapticFired = false;
      startX = t.clientX;
      startY = t.clientY;
      lastX = t.clientX;
      startTs = performance.now();
      lastTs = startTs;
      velocityX = 0;
      startTarget = e.target;
    };

    const onTouchMove = (e) => {
      if (!tracking || cancelled || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (!lockedHorizontal) {
        if (Math.abs(dy) > 11 && Math.abs(dy) > Math.abs(dx) * 0.85) {
          cancelled = true;
          return;
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          if (stateRef.current.ignoreRightAtFirst && stateRef.current.activeIndex <= 0 && dx > 0) {
            cancelled = true;
            return;
          }
          if (hasCompetingHorizontalScroller(startTarget, el, dx)) {
            cancelled = true;
            return;
          }
          lockedHorizontal = true;
          const target = getShiftEl();
          if (target && !prefersReducedMotion()) {
            target.style.animation = "none";
            target.style.transition = "none";
            target.style.willChange = "transform, opacity";
          }
        } else {
          return;
        }
      }

      // Lock out diagonal vertical scroll drift once horizontal tab drag is active
      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - lastTs);
      velocityX = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastTs = now;

      const vw = Math.max(320, window.innerWidth || 390);
      const { activeIndex: curIdx, count: total } = stateRef.current;
      const atLeftBoundary = curIdx <= 0 && dx > 0;
      const atRightBoundary = curIdx >= total - 1 && dx < 0;
      const atBoundary = atLeftBoundary || atRightBoundary;

      let visualDx = 0;
      let progress = 0;
      if (atBoundary) {
        // Authentic iOS-style asymptotic rubber-band resistance at first/last tab
        const absDx = Math.abs(dx);
        visualDx = Math.sign(dx) * (1 - 1 / (absDx * 0.011 + 1)) * 46;
        progress = Math.sign(dx) * Math.min(0.18, Math.abs(visualDx) / 240);
      } else {
        // Responsive 0.78x thumb-following drag with soft deceleration near screen edge
        const maxDrag = vw * 0.58;
        const absDx = Math.abs(dx) * 0.78;
        visualDx = Math.sign(dx) * Math.min(maxDrag, absDx);
        progress = Math.max(-1, Math.min(1, dx / (vw * 0.48)));
      }

      const thresholdPx = Math.max(54, vw * 0.16);
      const ready = !atBoundary && (Math.abs(dx) >= thresholdPx || (Math.abs(dx) >= 28 && Math.abs(velocityX) > 0.32));
      if (ready && !hapticFired) {
        hapticFired = true;
        triggerHaptic("light");
      } else if (!ready && hapticFired && Math.abs(dx) < thresholdPx * 0.75) {
        hapticFired = false;
      }

      const dir = dx < 0 ? "forward" : dx > 0 ? "backward" : null;
      stateRef.current.onDragProgress?.({ progress, dir, phase: "drag" });

      const target = getShiftEl();
      if (target && !prefersReducedMotion()) {
        const opacity = atBoundary
          ? 1
          : Math.max(0.66, 1 - Math.min(0.34, Math.abs(progress) * 0.34));
        target.style.transform = `translate3d(${visualDx.toFixed(1)}px, 0, 0)`;
        target.style.opacity = opacity.toFixed(3);
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      const wasLocked = lockedHorizontal;
      tracking = false;
      lockedHorizontal = false;
      if (!wasLocked || cancelled) return;

      const vw = Math.max(320, window.innerWidth || 390);
      const dx = lastX - startX;
      const totalDt = Math.max(1, performance.now() - startTs);
      const avgVel = Math.abs(dx) / totalDt;
      const { activeIndex: curIdx, count: total, onChange: notifyChange } = stateRef.current;

      const thresholdPx = Math.max(54, vw * 0.16);
      const isIntentional =
        Math.abs(dx) >= thresholdPx ||
        (Math.abs(dx) >= 26 && (Math.abs(velocityX) > 0.30 || avgVel > 0.34));

      let nextIndex = -1;
      let dir = null;
      if (isIntentional) {
        if (dx < 0 && curIdx < total - 1) {
          nextIndex = curIdx + 1;
          dir = "forward";
        } else if (dx > 0 && curIdx > 0) {
          nextIndex = curIdx - 1;
          dir = "backward";
        }
      }

      if (nextIndex !== -1 && dir) {
        if (!hapticFired) {
          triggerHaptic("soft");
        }
        const exitTarget = getShiftEl();
        stateRef.current.onDragProgress?.({
          progress: dir === "forward" ? -1 : 1,
          dir,
          phase: "commit"
        });

        if (exitTarget && !prefersReducedMotion()) {
          const speedBoost = Math.min(1, Math.max(Math.abs(velocityX), avgVel) / 1.1);
          const exitMs = Math.round(125 - speedBoost * 35); // 90ms (fast flick) to 125ms (deliberate drag)
          const exitX = dir === "forward"
            ? -Math.min(vw * 0.44, 210)
            : Math.min(vw * 0.44, 210);

          exitTarget.style.animation = "none";
          exitTarget.style.transition = `transform ${exitMs}ms cubic-bezier(0.32, 0.72, 0, 1), opacity ${exitMs}ms ease-out`;
          exitTarget.style.transform = `translate3d(${exitX.toFixed(1)}px, 0, 0)`;
          exitTarget.style.opacity = "0";

          let commitTimer = null;
          const executeCommit = () => {
            if (commitTimer) {
              clearTimeout(commitTimer);
              commitTimer = null;
            }
            pendingCommit = null;
            notifyChange?.(nextIndex, dir);
            // Safety fallback: if React reused the same DOM element instead of remounting a keyed node,
            // clear inline exit styles on the next frame so it never stays invisible offscreen.
            requestAnimationFrame(() => {
              if (exitTarget && exitTarget === getShiftEl() && exitTarget.isConnected) {
                clearInlineShift(exitTarget);
              }
            });
          };

          pendingCommit = executeCommit;
          commitTimer = setTimeout(executeCommit, Math.max(75, exitMs - 8));
        } else {
          clearInlineShift(exitTarget);
          notifyChange?.(nextIndex, dir);
        }
        return;
      }

      springReset();
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      if (resetTimer) clearTimeout(resetTimer);
      if (pendingCommit) {
        pendingCommit = null;
      }
      clearInlineShift(getShiftEl());
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [ref, enabled, visualShiftRef, rebindKey]);
}

/**
 * Interactive drag-down-to-dismiss for mobile bottom sheets (Comments, ShareSheet, StoryComposer, MediaPicker).
 * Works smoothly when dragging the handle/header OR pulling down while the sheet's scroll list is at scrollTop <= 0.
 */
export function useSheetDragDismiss({
  sheetRef,
  backdropRef = null,
  scrollRef = null,
  onDismiss,
  enabled = true,
  thresholdPx = 96,
  keepOffscreenOnCommit = true,
  rebindKey = null,
}) {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    const sheet = sheetRef?.current;
    if (!enabled || !sheet || typeof window === "undefined") return;

    let tracking = false;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastTs = 0;
    let startTs = 0;
    let velocityY = 0;
    let hapticFired = false;

    const resetSheet = (animate = true) => {
      if (!sheet) return;
      if (animate && !prefersReducedMotion()) {
        sheet.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
        sheet.style.transform = "translate3d(0, 0, 0)";
        if (backdropRef?.current) {
          backdropRef.current.style.transition = "opacity 200ms ease-out";
          backdropRef.current.style.opacity = "";
        }
        setTimeout(() => {
          if (sheet) {
            sheet.style.transition = "";
            sheet.style.transform = "";
            sheet.style.willChange = "";
          }
          if (backdropRef?.current) {
            backdropRef.current.style.transition = "";
          }
        }, 230);
      } else {
        sheet.style.transition = "";
        sheet.style.transform = "";
        sheet.style.willChange = "";
      }
    };

    const onTouchStart = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      if (e.target?.closest?.('input, textarea, select, [data-sheet-drag-ignore="true"]')) {
        return;
      }
      const scroller = scrollRef?.current;
      const inScroller = scroller && scroller.contains(e.target);
      if (inScroller && scroller.scrollTop > 2) {
        return;
      }
      const t = e.touches[0];
      tracking = true;
      dragging = false;
      hapticFired = false;
      startX = t.clientX;
      startY = t.clientY;
      lastY = t.clientY;
      startTs = performance.now();
      lastTs = startTs;
      velocityY = 0;
    };

    const onTouchMove = (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (!dragging) {
        if (dy < -8 || (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy))) {
          tracking = false;
          return;
        }
        if (dy > 10 && dy > Math.abs(dx) * 1.2) {
          const scroller = scrollRef?.current;
          if (scroller && scroller.contains(e.target) && scroller.scrollTop > 2) {
            tracking = false;
            return;
          }
          dragging = true;
          sheet.style.animation = "none";
          sheet.style.transition = "none";
          sheet.style.willChange = "transform";
          if (backdropRef?.current) {
            backdropRef.current.style.animation = "none";
          }
        } else {
          return;
        }
      }

      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - lastTs);
      velocityY = (t.clientY - lastY) / dt;
      lastY = t.clientY;
      lastTs = now;

      const clampedDy = Math.max(0, dy);
      const ready = clampedDy >= thresholdPx || (clampedDy > 48 && velocityY > 0.48);
      if (ready && !hapticFired) {
        hapticFired = true;
        triggerHaptic("light");
      } else if (!ready && hapticFired && clampedDy < thresholdPx * 0.75) {
        hapticFired = false;
      }

      if (!prefersReducedMotion()) {
        sheet.style.transform = `translate3d(0, ${clampedDy.toFixed(1)}px, 0)`;
        if (backdropRef?.current) {
          const h = Math.max(240, sheet.offsetHeight || window.innerHeight * 0.65);
          const opacity = Math.max(0.1, 1 - (clampedDy / h) * 0.85);
          backdropRef.current.style.transition = "none";
          backdropRef.current.style.opacity = String(opacity);
        }
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      const wasDragging = dragging;
      tracking = false;
      dragging = false;
      if (!wasDragging) return;

      const dy = Math.max(0, lastY - startY);
      const totalDt = Math.max(1, performance.now() - startTs);
      const avgVel = dy / totalDt;
      const shouldDismiss =
        dy >= thresholdPx || (dy >= 48 && (velocityY > 0.42 || avgVel > 0.48));

      if (shouldDismiss) {
        if (!prefersReducedMotion()) {
          const h = Math.max(sheet.offsetHeight || 400, window.innerHeight * 0.6);
          sheet.style.animation = "none";
          sheet.style.transition = "transform 165ms cubic-bezier(0.32, 0.72, 0, 1)";
          sheet.style.transform = `translate3d(0, ${Math.round(h + 40)}px, 0)`;
          if (backdropRef?.current) {
            backdropRef.current.style.animation = "none";
            backdropRef.current.style.transition = "opacity 155ms ease-out";
            backdropRef.current.style.opacity = "0";
          }
          setTimeout(() => {
            if (sheet) {
              if (keepOffscreenOnCommit) {
                sheet.style.opacity = "0";
                sheet.style.pointerEvents = "none";
              } else {
                sheet.style.transition = "";
                sheet.style.transform = "";
                sheet.style.willChange = "";
              }
            }
            onDismissRef.current?.();
          }, 150);
        } else {
          onDismissRef.current?.();
        }
      } else {
        resetSheet(true);
      }
    };

    sheet.addEventListener("touchstart", onTouchStart, { passive: true });
    sheet.addEventListener("touchmove", onTouchMove, { passive: false });
    sheet.addEventListener("touchend", onTouchEnd, { passive: true });
    sheet.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      sheet.removeEventListener("touchstart", onTouchStart);
      sheet.removeEventListener("touchmove", onTouchMove);
      sheet.removeEventListener("touchend", onTouchEnd);
      sheet.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [sheetRef, backdropRef, scrollRef, enabled, thresholdPx, keepOffscreenOnCommit, rebindKey]);
}
