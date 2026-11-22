import { useEffect } from "react";

let activeLockCount = 0;
let lockedScrollY = 0;
let pendingUnlockWindow = false;

function notifyScrollLockChange(locked) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("scrollLockChange", { detail: { locked } }));
  } catch (_) {}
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
    pendingUnlockWindow = false;
    const isMobile = window.innerWidth <= 1024;
    lockedScrollY = isMobile ? (window.scrollY || document.documentElement.scrollTop || 0) : 0;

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
      document.documentElement.classList.remove("overlay-scroll-locked");
      document.body.classList.remove("overlay-scroll-locked");
      document.documentElement.style.removeProperty("--scroll-lock-top");
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";

      if (isMobile && restoreY > 0) {
        try {
          window.scrollTo({ top: restoreY, behavior: "instant" });
        } catch (_) {
          window.scrollTo(0, restoreY);
        }
      }

      lockedScrollY = 0;

      // Keep pendingUnlockWindow active across the layout/scroll restoration frame so background
      // scroll listeners do not overwrite saved scroll positions with 0 mid-transition.
      requestAnimationFrame(() => {
        if (activeLockCount === 0 && isMobile && restoreY > 0 && Math.abs((window.scrollY || document.documentElement.scrollTop || 0) - restoreY) > 2) {
          try {
            window.scrollTo({ top: restoreY, behavior: "instant" });
          } catch (_) {
            window.scrollTo(0, restoreY);
          }
        }
        pendingUnlockWindow = false;
        if (activeLockCount === 0) {
          notifyScrollLockChange(false);
        }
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
