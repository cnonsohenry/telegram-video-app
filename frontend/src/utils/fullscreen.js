import { useEffect } from "react";

let activeFullscreenClients = 0;
let appEnteredFullscreen = false;
let tmaEnteredFullscreen = false;
let pendingExitFrame = null;

export function isMobileFullscreenEligible() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (window.innerWidth <= 1024) return true;
  try {
    return Boolean(
      window.matchMedia?.("(pointer: coarse)")?.matches &&
      Math.min(window.innerWidth, window.innerHeight) <= 1024
    );
  } catch (_) {
    return false;
  }
}

export function getFullscreenElement() {
  if (typeof document === "undefined") return null;
  return (
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement ||
    null
  );
}

/**
 * Requests document-root fullscreen on mobile so portals (comments, creator profiles,
 * share sheets, stories, and toasts) remain visible in the same top layer while hiding
 * the mobile browser address bar and navigation chrome.
 */
export async function enterMobileFullscreen() {
  if (!isMobileFullscreenEligible()) return false;

  if (pendingExitFrame !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(pendingExitFrame);
    pendingExitFrame = null;
  }

  try {
    const tma = window.Telegram?.WebApp;
    if (tma?.initData) {
      try { tma.expand?.(); } catch (_) {}
      if (typeof tma.requestFullscreen === "function" && !tma.isFullscreen) {
        try {
          tma.requestFullscreen();
          tmaEnteredFullscreen = true;
        } catch (_) {}
      }
    }
  } catch (_) {}

  if (getFullscreenElement()) {
    return true;
  }

  const rootEl = document.documentElement;
  if (!rootEl) return false;

  try {
    if (typeof rootEl.requestFullscreen === "function") {
      try {
        await rootEl.requestFullscreen({ navigationUI: "hide" });
        appEnteredFullscreen = true;
        return true;
      } catch (err) {
        // Fallback for older Chromium / WebKit builds rejecting the options dictionary
        if (err?.name === "TypeError") {
          await rootEl.requestFullscreen();
          appEnteredFullscreen = true;
          return true;
        }
        return false;
      }
    }

    const legacyReq =
      rootEl.webkitRequestFullscreen ||
      rootEl.mozRequestFullScreen ||
      rootEl.msRequestFullscreen;

    if (typeof legacyReq === "function") {
      const maybePromise = legacyReq.call(rootEl);
      if (maybePromise && typeof maybePromise.then === "function") {
        await maybePromise;
      }
      const entered = Boolean(getFullscreenElement());
      appEnteredFullscreen = entered;
      return entered;
    }
  } catch (_) {
    return false;
  }

  return false;
}

export async function exitMobileFullscreen() {
  if (typeof document === "undefined") return;

  if (tmaEnteredFullscreen) {
    tmaEnteredFullscreen = false;
    try {
      const tma = window.Telegram?.WebApp;
      if (tma?.initData && typeof tma.exitFullscreen === "function") {
        tma.exitFullscreen();
      }
    } catch (_) {}
  }

  const fsEl = getFullscreenElement();
  if (!fsEl) {
    appEnteredFullscreen = false;
    return;
  }

  // Only exit if we entered root fullscreen (or our tracked clients closed)
  if (!appEnteredFullscreen && fsEl !== document.documentElement) {
    return;
  }

  appEnteredFullscreen = false;
  try {
    const exitFn =
      document.exitFullscreen ||
      document.webkitExitFullscreen ||
      document.mozCancelFullScreen ||
      document.msExitFullscreen;

    if (typeof exitFn === "function") {
      const maybePromise = exitFn.call(document);
      if (maybePromise && typeof maybePromise.catch === "function") {
        await maybePromise.catch(() => {});
      }
    }
  } catch (_) {}
}

export function exitMobileFullscreenIfIdle() {
  if (activeFullscreenClients === 0) {
    exitMobileFullscreen();
  }
}

/**
 * Keeps mobile browser fullscreen active across nested player overlays cleanly.
 * Automatically installs a one-shot tap fallback on the player container in case
 * the browser rejected async entry (e.g. after network calls, smartlinks, or deep links).
 */
export function useImmersiveFullscreen(isActive, containerRef = null) {
  useEffect(() => {
    if (!isActive || !isMobileFullscreenEligible()) return;

    activeFullscreenClients += 1;
    if (pendingExitFrame !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(pendingExitFrame);
      pendingExitFrame = null;
    }

    let isDisposed = false;
    let enteredInSession = Boolean(getFullscreenElement());
    let needsTapFallback = !enteredInSession;
    let userExitedManually = false;

    enterMobileFullscreen().then((entered) => {
      if (isDisposed) return;
      if (entered || getFullscreenElement()) {
        enteredInSession = true;
        needsTapFallback = false;
      } else {
        needsTapFallback = true;
      }
    });

    const handleFullscreenChange = () => {
      if (isDisposed) return;
      const fsEl = getFullscreenElement();
      if (fsEl) {
        appEnteredFullscreen = fsEl === document.documentElement;
        enteredInSession = true;
        needsTapFallback = false;
        userExitedManually = false;
      } else if (enteredInSession) {
        enteredInSession = false;
        if (document.visibilityState === "visible") {
          // User explicitly dismissed fullscreen while viewing; don't force re-entry on next tap
          userExitedManually = true;
          needsTapFallback = false;
        } else {
          // App backgrounding dropped fullscreen; allow seamless restore on next tap back
          needsTapFallback = true;
        }
      }
    };

    const handleTapFallback = (e) => {
      if (isDisposed || !needsTapFallback || userExitedManually || getFullscreenElement()) return;
      if (e.target instanceof Element && e.target.closest("[data-skip-fullscreen='true']")) {
        return;
      }
      enterMobileFullscreen().then((entered) => {
        if (isDisposed) return;
        if (entered || getFullscreenElement()) {
          enteredInSession = true;
          needsTapFallback = false;
        }
      });
    };

    const targetEl = containerRef?.current || document;
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    targetEl.addEventListener("click", handleTapFallback, { capture: true, passive: true });

    return () => {
      isDisposed = true;
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      targetEl.removeEventListener("click", handleTapFallback, { capture: true });

      activeFullscreenClients = Math.max(0, activeFullscreenClients - 1);
      if (activeFullscreenClients === 0) {
        if (typeof requestAnimationFrame === "function") {
          pendingExitFrame = requestAnimationFrame(() => {
            pendingExitFrame = null;
            if (activeFullscreenClients === 0) {
              exitMobileFullscreen();
            }
          });
        } else {
          exitMobileFullscreen();
        }
      }
    };
  }, [isActive, containerRef]);
}
