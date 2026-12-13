import React, { useState, useRef } from 'react';
import { RefreshCcw } from 'lucide-react';
import { triggerHaptic } from '../utils/haptics';

export default function PullToRefresh({ onRefresh, children, scrollRef, useWindowScroll = false }) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const containerRef = useRef(null);
  const indicatorRef = useRef(null);
  const iconRef = useRef(null);

  const startY = useRef(0);
  const startX = useRef(0);
  const canPullRef = useRef(false);
  const isPullingRef = useRef(false);
  const activeScrollElRef = useRef(null);
  const pullDistanceRef = useRef(0);
  const hapticFiredRef = useRef(false);

  // Constants for gesture tuning
  const PULL_DEADZONE = 25; // Ignore micro-movements <25px to prevent accidental triggers
  const PULL_THRESHOLD = 75; // Pixels of pull distance needed to activate refresh
  const MAX_PULL = 100; // Cap visual displacement

  // Imperatively drive pull indicator via GPU transform so touchmove triggers 0 React renders
  const syncIndicatorDOM = (dist, refreshing = false) => {
    const el = indicatorRef.current;
    const icon = iconRef.current;
    if (!el) return;
    const visible = dist > 0 || refreshing;
    const overThreshold = dist >= PULL_THRESHOLD;
    if (overThreshold && !hapticFiredRef.current && !refreshing) {
      hapticFiredRef.current = true;
      triggerHaptic("light");
    } else if (!overThreshold && hapticFiredRef.current) {
      hapticFiredRef.current = false;
    }
    el.style.display = visible ? 'flex' : 'none';
    if (!visible) return;
    el.style.transform = `translate3d(-50%, ${dist - 45}px, 0) scale(${overThreshold ? 1.12 : 1})`;
    el.style.opacity = (dist > 15 || refreshing) ? '1' : '0';
    el.style.border = overThreshold ? '1.5px solid var(--primary-color, #ff3b30)' : '1px solid rgba(255,255,255,0.1)';
    if (icon && !refreshing) {
      icon.style.transform = `rotate(${dist * 4.5}deg)`;
    }
  };

  const updatePullDistance = (next, refreshing = false) => {
    if (pullDistanceRef.current !== next || refreshing) {
      pullDistanceRef.current = next;
      syncIndicatorDOM(next, refreshing);
    }
  };

  // Helper to reliably locate the scrollable container element
  const getScrollContainer = () => {
    if (useWindowScroll) return null;
    if (scrollRef && scrollRef.current) return scrollRef.current;
    if (!containerRef.current) return null;

    // 1. Check child elements (e.g. Home.jsx where scroll container is inside PullToRefresh)
    const child = containerRef.current.querySelector?.(
      '[style*="overflow-y: auto"], [style*="overflow-y: scroll"], [style*="overflow: auto"], [style*="overflow: scroll"]'
    ) || containerRef.current.firstElementChild;
    if (child && child.scrollHeight > child.clientHeight) {
      const style = window.getComputedStyle(child);
      if (['auto', 'scroll'].includes(style.overflowY)) return child;
    }

    // 2. Check parent/ancestor elements (e.g. Explore.jsx where PullToRefresh is inside scroll container)
    let parent = containerRef.current.parentElement;
    while (parent && parent !== document.body) {
      const style = window.getComputedStyle(parent);
      if (['auto', 'scroll'].includes(style.overflowY)) {
        return parent;
      }
      parent = parent.parentElement;
    }

    return null;
  };

  const getScrollTop = (cachedEl) => {
    const el = cachedEl !== undefined ? cachedEl : getScrollContainer();
    if (el) return el.scrollTop;
    return window.scrollY || document.documentElement.scrollTop || 0;
  };

  const handleTouchStart = (e) => {
    if (isRefreshing) return;

    // Resolve scroll container once per touch gesture (never call getComputedStyle on touchmove)
    const scrollEl = getScrollContainer();
    activeScrollElRef.current = scrollEl;

    // Pull to refresh is STRICTLY permitted only if touch begins while already at the top
    const scrollTop = getScrollTop(scrollEl);
    if (scrollTop <= 1) {
      canPullRef.current = true;
      startY.current = e.touches[0].pageY;
      startX.current = e.touches[0].pageX;
      isPullingRef.current = false;
    } else {
      canPullRef.current = false;
      startY.current = 0;
      startX.current = 0;
      isPullingRef.current = false;
    }
  };

  const handleTouchMove = (e) => {
    if (!canPullRef.current || isRefreshing || startY.current === 0) return;

    const currentY = e.touches[0].pageY;
    const currentX = e.touches[0].pageX;
    const diffY = currentY - startY.current;
    const diffX = Math.abs(currentX - startX.current);

    // User is moving finger upwards (scrolling down into content) - release gesture immediately
    if (diffY <= -2) {
      canPullRef.current = false;
      isPullingRef.current = false;
      updatePullDistance(0);
      return;
    }

    // Cancel if container has scrolled down during touch
    if (getScrollTop(activeScrollElRef.current) > 1) {
      canPullRef.current = false;
      isPullingRef.current = false;
      updatePullDistance(0);
      return;
    }

    // Cancel if user is swiping horizontally
    if (diffX > Math.abs(diffY)) {
      canPullRef.current = false;
      isPullingRef.current = false;
      updatePullDistance(0);
      return;
    }

    if (diffY <= 0) {
      isPullingRef.current = false;
      updatePullDistance(0);
      return;
    }

    // Deadzone: minor finger drag (< 25px) does not engage pull-to-refresh
    if (diffY < PULL_DEADZONE) {
      isPullingRef.current = false;
      updatePullDistance(0);
      return;
    }

    // Deliberate downward pull detected past deadzone
    isPullingRef.current = true;

    // Apply smooth resistance damping
    const effectiveDiff = diffY - PULL_DEADZONE;
    const pull = Math.min(MAX_PULL, effectiveDiff * 0.38);
    updatePullDistance(pull);
  };

  const handleTouchEnd = async () => {
    if (!canPullRef.current || isRefreshing) {
      canPullRef.current = false;
      isPullingRef.current = false;
      updatePullDistance(0);
      startY.current = 0;
      return;
    }

    const shouldRefresh = pullDistanceRef.current >= PULL_THRESHOLD;

    if (shouldRefresh) {
      setIsRefreshing(true);
      updatePullDistance(55, true); // Resting loading position
      try {
        if (typeof onRefresh === 'function') {
          await onRefresh();
        }
      } catch (err) {
        console.error("Pull to refresh failed", err);
      } finally {
        setIsRefreshing(false);
        updatePullDistance(0, false);
      }
    } else {
      updatePullDistance(0, false);
    }

    canPullRef.current = false;
    isPullingRef.current = false;
    startY.current = 0;
  };

  const handleTouchCancel = () => {
    canPullRef.current = false;
    isPullingRef.current = false;
    updatePullDistance(0, false);
    startY.current = 0;
  };

  return (
    <div 
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      style={{
        position: 'relative',
        width: '100%',
        flex: '1 0 auto',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      {/* 🟢 THE REFRESH INDICATOR (GPU-driven transform without React re-renders) */}
      <div
        ref={indicatorRef}
        style={{
          position: 'absolute',
          top: 0,
          left: '50%',
          transform: 'translate3d(-50%, -45px, 0)',
          willChange: 'transform, opacity',
          zIndex: 1500,
          background: '#1c1c1e',
          padding: '10px',
          borderRadius: '50%',
          boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
          border: '1px solid rgba(255,255,255,0.1)',
          display: isRefreshing ? 'flex' : 'none',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: isRefreshing ? 1 : 0,
          pointerEvents: 'none'
        }}
      >
        <span
          ref={iconRef}
          className={isRefreshing ? 'nhm-spin' : undefined}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <RefreshCcw
            size={20}
            color={isRefreshing ? "var(--primary-color, #ff3b30)" : "#999"}
          />
        </span>
      </div>

      {children}
    </div>
  );
}