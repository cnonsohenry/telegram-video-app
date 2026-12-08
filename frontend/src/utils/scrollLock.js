import { useEffect, useRef } from "react";

let activeLockCount = 0;
let lockedScrollY = 0;
let lastPendingRestoreY = 0;
let pendingUnlockWindow = false;

function notifyScrollLockChange(locked) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("scrollLockChange", { detail: { locked } }));
  } catch { /* ignore */ }
}

export function getLockedScrollY() {
  return lockedScrollY;
}

export function updateLockedScrollY(nextY) {
  const safeY = Math.max(0, Math.round(Number(nextY) || 0));
  lockedScrollY = safeY;
  if (activeLockCount > 0 && typeof window !== "undefined" && typeof document !== "undefined" && window.innerWidth <= 1024) {
    document.documentElement.style.setProperty("--scroll-lock-top", `-${safeY}px`);
  }
}

export function isBackgroundScrollLocked() {
  if (typeof document === "undefined") return false;
  return (
    activeLockCount > 0 ||
    pendingUnlockWindow ||
    document.documentElement.classList.contains("overlay-scroll-locked")
  );
}

export function acquireScrollLock() {
  activeLockCount += 1;

  if (activeLockCount === 1 && typeof window !== "undefined" && typeof document !== "undefined") {
    const isMobile = window.innerWidth <= 1024;
    const rawWindowY = window.scrollY || document.documentElement.scrollTop || 0;
    lockedScrollY = isMobile
      ? (pendingUnlockWindow && rawWindowY < 4 && lastPendingRestoreY > 0 ? lastPendingRestoreY : rawWindowY)
      : 0;
    pendingUnlockWindow = false;
    lastPendingRestoreY = 0;

    if (isMobile) {
      document.documentElement.style.setProperty("--scroll-lock-top", `-${lockedScrollY}px`);
    } else {
      document.documentElement.style.removeProperty("--scroll-lock-top");
    }

    document.documentElement.classList.add("overlay-scroll-locked");
    document.body.classList.add("overlay-scroll-locked");
    notifyScrollLockChange(true);
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeLockCount = Math.max(0, activeLockCount - 1);

    if (activeLockCount === 0 && typeof window !== "undefined" && typeof document !== "undefined") {
      const restoreY = lockedScrollY;
      const isMobile = window.innerWidth <= 1024;

      pendingUnlockWindow = true;
      lastPendingRestoreY = restoreY;
      document.documentElement.classList.remove("overlay-scroll-locked");
      document.body.classList.remove("overlay-scroll-locked");
      document.documentElement.style.removeProperty("--scroll-lock-top");
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";

      const applyWindowRestore = () => {
        if (!isMobile || restoreY <= 0) return;
        try {
          window.scrollTo({ top: restoreY, behavior: "instant" });
        } catch {
          window.scrollTo(0, restoreY);
        }
      };

      applyWindowRestore();
      lockedScrollY = 0;

      // Re-check once after layout unlock before releasing the suppression guard so browsers
      // never record a transient scroll=0 right after removing body.overlay-scroll-locked.
      requestAnimationFrame(() => {
        if (activeLockCount === 0 && isMobile && restoreY > 0 && Math.abs((window.scrollY || 0) - restoreY) > 4) {
          applyWindowRestore();
        }
        requestAnimationFrame(() => {
          pendingUnlockWindow = false;
          lastPendingRestoreY = 0;
          if (activeLockCount === 0) {
            notifyScrollLockChange(false);
          }
        });
      });
    }
  };
}

export function useScrollLock(isLocked = true) {
  useEffect(() => {
    if (!isLocked) return;
    const release = acquireScrollLock();
    return () => {
      release();
    };
  }, [isLocked]);
}

/**
 * Safeguard & restore feed scroll position after an overlay closes or a tab reactivates.
 */
export function useRestoreScrollAfterOverlay({
  isActive = true,
  isBlocked = false,
  isDesktop = false,
  getSavedY,
  getScrollY,
  setScrollY
}) {
  const wasBlockedRef = useRef(isBlocked);

  useEffect(() => {
    const wasBlocked = wasBlockedRef.current;
    wasBlockedRef.current = isBlocked;
    if (!wasBlocked || isBlocked || !isActive) return;

    const savedY = Number(getSavedY?.() || 0);
    if (isDesktop) {
      if (savedY <= 0) return undefined;
      const rafId = requestAnimationFrame(() => {
        if (Math.abs((getScrollY?.() || 0) - savedY) > 4) {
          setScrollY?.(savedY);
        }
      });
      return () => cancelAnimationFrame(rafId);
    }

    if (savedY <= 12) return undefined;
    let cancelled = false;
    const ensureMobileScrollRestored = () => {
      if (cancelled || isBackgroundScrollLocked()) return;
      const curY = Number(getScrollY?.() || 0);
      if (Math.abs(curY - savedY) > 12 && curY < 20) {
        setScrollY?.(savedY);
      }
    };
    const onUnlock = (e) => {
      if (!e?.detail?.locked) {
        requestAnimationFrame(ensureMobileScrollRestored);
      }
    };
    window.addEventListener("scrollLockChange", onUnlock);
    const rafId = requestAnimationFrame(ensureMobileScrollRestored);
    const timerId = setTimeout(ensureMobileScrollRestored, 80);
    return () => {
      cancelled = true;
      window.removeEventListener("scrollLockChange", onUnlock);
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
    };
  }, [isActive, isBlocked, isDesktop, getSavedY, getScrollY, setScrollY]);
}
