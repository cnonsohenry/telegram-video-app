import React, { useEffect, useLayoutEffect, useRef, useState, useImperativeHandle, forwardRef } from "react";
import { hasCompetingHorizontalScroller } from "../hooks/useSwipeGestures";
import { triggerHaptic } from "../utils/haptics";

function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/**
 * TikTok / Instagram-style interactive side-by-side tab pager.
 *
 * - Keeps ONLY the active tab in normal document flow so native mobile vertical scroll
 *   and sticky headers work identically to standard pages (no tall-tab stretch).
 * - Renders adjacent tabs (`prev` and `next`) offscreen to the left (-100%) and right (+100%).
 * - As the user drags horizontally, tracks their thumb 1:1 while revealing the real
 *   adjacent tab right beside the current tab (aligned pixel-for-pixel below any sticky header).
 * - On release past threshold / flick velocity, glides the track smoothly to ±100% and
 *   hands off seamlessly inside `useLayoutEffect` so there is ZERO blank screen or flash.
 * - Supports imperative `slideTo(targetIndex)` so tapping tab headers also glides side-by-side!
 */
const SwipeTabPager = forwardRef(function SwipeTabPager(
  {
    activeIndex = 0,
    count = 1,
    onChange,
    onDragProgress = null,
    renderPane,
    enabled = true,
    gestureTargetRef = null,
    stickyAnchorRef = null,
    stickyTopOffset = 0,
    getPaneScrollY = null,
    ignoreRightAtFirst = false,
    leftEdgeExcludePx = 24,
    rebindKey = null,
    style = null,
    className = ""
  },
  ref
) {
  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const prevPaneRef = useRef(null);
  const nextPaneRef = useRef(null);
  const prevInnerRef = useRef(null);
  const nextInnerRef = useRef(null);

  // When tapping a non-adjacent tab (e.g. tab 0 -> tab 3), temporarily place that target
  // into the appropriate adjacent slot so even multi-tab jumps slide side-by-side cleanly!
  const [tapOverride, setTapOverride] = useState(null); // { side: "prev" | "next", index: number }

  const pendingHandoffRef = useRef(false);
  const commitTimerRef = useRef(null);
  const resetTimerRef = useRef(null);
  const pendingCommitFnRef = useRef(null);
  const pendingTapSlideRef = useRef(null);

  const stateRef = useRef({
    activeIndex,
    count,
    onChange,
    onDragProgress,
    stickyTopOffset,
    getPaneScrollY,
    ignoreRightAtFirst,
    leftEdgeExcludePx
  });
  stateRef.current = {
    activeIndex,
    count,
    onChange,
    onDragProgress,
    stickyTopOffset,
    getPaneScrollY,
    ignoreRightAtFirst,
    leftEdgeExcludePx
  };

  const prevIndex =
    tapOverride?.side === "prev"
      ? tapOverride.index
      : activeIndex > 0
        ? activeIndex - 1
        : -1;

  const nextIndex =
    tapOverride?.side === "next"
      ? tapOverride.index
      : activeIndex < count - 1
        ? activeIndex + 1
        : -1;

  const hideAdjacentPanes = () => {
    const hidePane = (paneEl, innerEl) => {
      if (paneEl) {
        paneEl.style.visibility = "hidden";
        paneEl.style.height = "0px";
        paneEl.style.top = "0px";
      }
      if (innerEl) {
        innerEl.style.transform = "";
      }
    };
    hidePane(prevPaneRef.current, prevInnerRef.current);
    hidePane(nextPaneRef.current, nextInnerRef.current);
  };

  const resetTrackImmediate = () => {
    if (trackRef.current) {
      trackRef.current.style.transition = "none";
      trackRef.current.style.transform = "translate3d(0, 0, 0)";
      trackRef.current.style.willChange = "";
    }
    hideAdjacentPanes();
  };

  const positionAdjacentPane = (side, targetIndex) => {
    const paneEl = side === "prev" ? prevPaneRef.current : nextPaneRef.current;
    const innerEl = side === "prev" ? prevInnerRef.current : nextInnerRef.current;
    const vpEl = viewportRef.current;
    if (!paneEl || !vpEl || targetIndex < 0) return;

    const vpRect = vpEl.getBoundingClientRect();
    let anchorBottom = Number(stateRef.current.stickyTopOffset || 0);
    if (stickyAnchorRef?.current) {
      const aRect = stickyAnchorRef.current.getBoundingClientRect();
      if (Number.isFinite(aRect.bottom)) {
        anchorBottom = Math.max(0, aRect.bottom);
      }
    }
    const alignTop = Math.max(0, Math.round(anchorBottom - vpRect.top));
    const paneHeight = Math.max(window.innerHeight || 720, Math.ceil((window.innerHeight || 720) - Math.min(anchorBottom, 160)) + 120);

    paneEl.style.top = `${alignTop}px`;
    paneEl.style.height = `${paneHeight}px`;
    paneEl.style.visibility = "visible";

    if (innerEl) {
      const savedScrollY = Math.max(0, Math.round(Number(stateRef.current.getPaneScrollY?.(targetIndex) || 0)));
      innerEl.style.transform = savedScrollY > 0 ? `translate3d(0, -${savedScrollY}px, 0)` : "";
    }
  };

  const flushPendingCommit = () => {
    if (pendingCommitFnRef.current) {
      const fn = pendingCommitFnRef.current;
      pendingCommitFnRef.current = null;
      fn();
    }
  };

  // Run a smooth side-by-side slide on tab header tap (works for both adjacent and non-adjacent tabs!)
  const runTapSlide = (targetIndex, dir) => {
    const track = trackRef.current;
    const vp = viewportRef.current;
    if (!track || !vp || prefersReducedMotion()) {
      setTapOverride(null);
      stateRef.current.onChange?.(targetIndex, dir);
      return;
    }

    const vw = Math.max(280, vp.clientWidth || window.innerWidth || 390);
    const side = dir === "forward" ? "next" : "prev";
    positionAdjacentPane(side, targetIndex);

    track.style.willChange = "transform";
    track.style.transition = "none";
    track.style.transform = "translate3d(0, 0, 0)";
    // Force layout flush so the starting transform (0) registers before animating to ±vw
    void track.offsetWidth;

    const durationMs = 265;
    const targetX = dir === "forward" ? -vw : vw;
    track.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    track.style.transform = `translate3d(${targetX}px, 0, 0)`;

    stateRef.current.onDragProgress?.({
      progress: dir === "forward" ? -1 : 1,
      dir,
      phase: "commit",
      targetIndex
    });

    const finalize = () => {
      if (commitTimerRef.current) {
        clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
      pendingCommitFnRef.current = null;
      pendingHandoffRef.current = true;
      stateRef.current.onChange?.(targetIndex, dir);
    };

    pendingCommitFnRef.current = finalize;
    commitTimerRef.current = setTimeout(finalize, durationMs + 12);
  };

  // Trigger non-adjacent tap slide right after `tapOverride` renders the destination pane
  useLayoutEffect(() => {
    if (!pendingTapSlideRef.current) return;
    const { targetIndex, dir, side } = pendingTapSlideRef.current;
    if (tapOverride && tapOverride.index === targetIndex && tapOverride.side === side) {
      pendingTapSlideRef.current = null;
      runTapSlide(targetIndex, dir);
    }
  }, [tapOverride]);

  useImperativeHandle(
    ref,
    () => ({
      slideTo(targetIndex) {
        const curIdx = stateRef.current.activeIndex;
        const total = stateRef.current.count;
        if (targetIndex < 0 || targetIndex >= total || targetIndex === curIdx) return;

        if (pendingCommitFnRef.current) {
          flushPendingCommit();
        }
        if (resetTimerRef.current) {
          clearTimeout(resetTimerRef.current);
          resetTimerRef.current = null;
        }

        const dir = targetIndex > curIdx ? "forward" : "backward";
        const side = dir === "forward" ? "next" : "prev";
        const isImmediateNeighbor =
          (dir === "forward" && targetIndex === curIdx + 1) ||
          (dir === "backward" && targetIndex === curIdx - 1);

        if (isImmediateNeighbor && !tapOverride) {
          runTapSlide(targetIndex, dir);
        } else {
          pendingTapSlideRef.current = { targetIndex, dir, side };
          setTapOverride({ side, index: targetIndex });
        }
      }
    }),
    [tapOverride]
  );

  // Seamless zero-flash handoff: fires synchronously after React commits the new `activeIndex`
  // BEFORE the browser paints the next frame!
  useLayoutEffect(() => {
    if (pendingHandoffRef.current) {
      pendingHandoffRef.current = false;
      resetTrackImmediate();
      if (tapOverride) setTapOverride(null);
    } else if (tapOverride) {
      setTapOverride(null);
    }
  }, [activeIndex]);

  useEffect(() => {
    const touchHost = gestureTargetRef?.current || viewportRef.current;
    if (!enabled || !touchHost || typeof window === "undefined") return;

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
    let revealedSide = null;

    const springCancel = () => {
      const track = trackRef.current;
      stateRef.current.onDragProgress?.({ progress: 0, dir: null, phase: "cancel" });
      if (!track) {
        hideAdjacentPanes();
        return;
      }
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
      if (prefersReducedMotion()) {
        resetTrackImmediate();
        return;
      }
      track.style.transition = "transform 250ms cubic-bezier(0.22, 1, 0.36, 1)";
      track.style.transform = "translate3d(0, 0, 0)";
      resetTimerRef.current = setTimeout(() => {
        resetTimerRef.current = null;
        resetTrackImmediate();
      }, 265);
    };

    const onTouchStart = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      if (pendingCommitFnRef.current) {
        flushPendingCommit();
      }
      const t = e.touches[0];
      if (t.clientX < (stateRef.current.leftEdgeExcludePx ?? 24)) return;
      if (e.target?.closest?.('input, textarea, select, [data-swipe-tabs-ignore="true"]')) {
        return;
      }
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
        resetTrackImmediate();
      }
      tracking = true;
      lockedHorizontal = false;
      cancelled = false;
      hapticFired = false;
      revealedSide = null;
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
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 0.85) {
          cancelled = true;
          return;
        }
        if (Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (stateRef.current.ignoreRightAtFirst && stateRef.current.activeIndex <= 0 && dx > 0) {
            cancelled = true;
            return;
          }
          if (hasCompetingHorizontalScroller(startTarget, touchHost, dx)) {
            cancelled = true;
            return;
          }
          lockedHorizontal = true;
          if (trackRef.current && !prefersReducedMotion()) {
            trackRef.current.style.transition = "none";
            trackRef.current.style.willChange = "transform";
          }
        } else {
          return;
        }
      }

      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - lastTs);
      velocityX = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastTs = now;

      const vpEl = viewportRef.current;
      const vw = Math.max(280, vpEl?.clientWidth || window.innerWidth || 390);
      const { activeIndex: curIdx, count: total } = stateRef.current;
      const atLeftBoundary = curIdx <= 0 && dx > 0;
      const atRightBoundary = curIdx >= total - 1 && dx < 0;
      const atBoundary = atLeftBoundary || atRightBoundary;

      // Reveal the real adjacent pane right beside the current pane as soon as user drags in that direction
      const wantSide = dx < 0 ? (curIdx < total - 1 ? "next" : null) : dx > 0 ? (curIdx > 0 ? "prev" : null) : null;
      if (wantSide !== revealedSide) {
        hideAdjacentPanes();
        if (wantSide === "next") {
          positionAdjacentPane("next", curIdx + 1);
        } else if (wantSide === "prev") {
          positionAdjacentPane("prev", curIdx - 1);
        }
        revealedSide = wantSide;
      }

      let visualDx = 0;
      let progress = 0;
      if (atBoundary) {
        // Elastic iOS-style rubber-band resistance at first / last tab
        const absDx = Math.abs(dx);
        visualDx = Math.sign(dx) * (1 - 1 / (absDx * 0.009 + 1)) * 54;
        progress = Math.sign(dx) * Math.min(0.14, Math.abs(visualDx) / vw);
      } else {
        // True 1:1 finger tracking so current and adjacent tabs glide side-by-side under your thumb!
        visualDx = Math.max(-vw, Math.min(vw, dx));
        progress = visualDx / vw;
      }

      const thresholdPx = Math.max(64, vw * 0.24);
      const ready = !atBoundary && (Math.abs(dx) >= thresholdPx || (Math.abs(dx) >= 24 && Math.abs(velocityX) > 0.34));
      if (ready && !hapticFired) {
        hapticFired = true;
        triggerHaptic("light");
      } else if (!ready && hapticFired && Math.abs(dx) < thresholdPx * 0.72) {
        hapticFired = false;
      }

      const dir = dx < 0 ? "forward" : dx > 0 ? "backward" : null;
      stateRef.current.onDragProgress?.({ progress, dir, phase: "drag" });

      if (trackRef.current && !prefersReducedMotion()) {
        trackRef.current.style.transform = `translate3d(${visualDx.toFixed(1)}px, 0, 0)`;
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      const wasLocked = lockedHorizontal;
      tracking = false;
      lockedHorizontal = false;
      if (!wasLocked || cancelled) return;

      const vpEl = viewportRef.current;
      const vw = Math.max(280, vpEl?.clientWidth || window.innerWidth || 390);
      const dx = lastX - startX;
      const totalDt = Math.max(1, performance.now() - startTs);
      const avgVel = Math.abs(dx) / totalDt;
      const { activeIndex: curIdx, count: total, onChange: notifyChange } = stateRef.current;

      const thresholdPx = Math.max(64, vw * 0.24);
      const isIntentional =
        Math.abs(dx) >= thresholdPx ||
        (Math.abs(dx) >= 24 && (Math.abs(velocityX) > 0.30 || avgVel > 0.34));

      let nextTarget = -1;
      let dir = null;
      if (isIntentional) {
        if (dx < 0 && curIdx < total - 1) {
          nextTarget = curIdx + 1;
          dir = "forward";
        } else if (dx > 0 && curIdx > 0) {
          nextTarget = curIdx - 1;
          dir = "backward";
        }
      }

      if (nextTarget !== -1 && dir) {
        if (!hapticFired) triggerHaptic("soft");
        const side = dir === "forward" ? "next" : "prev";
        if (revealedSide !== side) {
          hideAdjacentPanes();
          positionAdjacentPane(side, nextTarget);
          revealedSide = side;
        }

        stateRef.current.onDragProgress?.({
          progress: dir === "forward" ? -1 : 1,
          dir,
          phase: "commit",
          targetIndex: nextTarget
        });

        const track = trackRef.current;
        if (track && !prefersReducedMotion()) {
          const remainingRatio = Math.max(0.12, 1 - Math.min(1, Math.abs(dx) / vw));
          const velBoost = Math.min(1, Math.max(Math.abs(velocityX), avgVel) / 1.2);
          const settleMs = Math.round(Math.max(150, Math.min(285, (270 * remainingRatio + 85) * (1 - velBoost * 0.28))));
          const targetX = dir === "forward" ? -vw : vw;

          track.style.transition = `transform ${settleMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          track.style.transform = `translate3d(${targetX}px, 0, 0)`;

          const finalizeCommit = () => {
            if (commitTimerRef.current) {
              clearTimeout(commitTimerRef.current);
              commitTimerRef.current = null;
            }
            pendingCommitFnRef.current = null;
            pendingHandoffRef.current = true;
            notifyChange?.(nextTarget, dir);
            // Safety fallback in case parent rejects or keeps activeIndex identical
            requestAnimationFrame(() => {
              if (pendingHandoffRef.current) {
                pendingHandoffRef.current = false;
                resetTrackImmediate();
              }
            });
          };

          pendingCommitFnRef.current = finalizeCommit;
          commitTimerRef.current = setTimeout(finalizeCommit, settleMs + 10);
        } else {
          resetTrackImmediate();
          notifyChange?.(nextTarget, dir);
        }
        return;
      }

      springCancel();
    };

    touchHost.addEventListener("touchstart", onTouchStart, { passive: true });
    touchHost.addEventListener("touchmove", onTouchMove, { passive: false });
    touchHost.addEventListener("touchend", onTouchEnd, { passive: true });
    touchHost.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      if (commitTimerRef.current) {
        clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
      pendingCommitFnRef.current = null;
      pendingHandoffRef.current = false;
      resetTrackImmediate();
      touchHost.removeEventListener("touchstart", onTouchStart);
      touchHost.removeEventListener("touchmove", onTouchMove);
      touchHost.removeEventListener("touchend", onTouchEnd);
      touchHost.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [enabled, gestureTargetRef, rebindKey]);

  return (
    <div
      ref={viewportRef}
      className={className || undefined}
      style={{
        position: "relative",
        width: "100%",
        minHeight: "65svh",
        overflowX: "clip",
        ...style
      }}
    >
      <div
        ref={trackRef}
        style={{
          position: "relative",
          width: "100%",
          transform: "translate3d(0, 0, 0)"
        }}
      >
        {prevIndex >= 0 && (
          <div
            ref={prevPaneRef}
            aria-hidden="true"
            style={{
              position: "absolute",
              top: 0,
              left: "-100%",
              width: "100%",
              height: "0px",
              overflow: "hidden",
              visibility: "hidden",
              pointerEvents: "none",
              contain: "layout paint"
            }}
          >
            <div ref={prevInnerRef} style={{ width: "100%" }}>
              {renderPane(prevIndex, { isActive: false, isAdjacent: true })}
            </div>
          </div>
        )}

        <div style={{ width: "100%", minWidth: 0 }}>
          {renderPane(activeIndex, { isActive: true, isAdjacent: false })}
        </div>

        {nextIndex >= 0 && nextIndex < count && (
          <div
            ref={nextPaneRef}
            aria-hidden="true"
            style={{
              position: "absolute",
              top: 0,
              left: "100%",
              width: "100%",
              height: "0px",
              overflow: "hidden",
              visibility: "hidden",
              pointerEvents: "none",
              contain: "layout paint"
            }}
          >
            <div ref={nextInnerRef} style={{ width: "100%" }}>
              {renderPane(nextIndex, { isActive: false, isAdjacent: true })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default SwipeTabPager;
