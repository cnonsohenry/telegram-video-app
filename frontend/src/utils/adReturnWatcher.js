/**
 * adReturnWatcher
 * A robust watcher that resolves when the user returns to the app.
 * Uses multiple event listeners to ensure compatibility across iOS/Android,
 * with a quick unblocked/background check and a 4.5s safety fallback timeout
 * so video playback never hangs.
 */
export function adReturnWatcher() {
  return new Promise((resolve) => {
    let fallbackTimer = null;
    let stayOnPageTimer = null;
    let leftPage =
      document.visibilityState !== "visible" ||
      (typeof document.hasFocus === "function" && !document.hasFocus());

    const cleanup = () => {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (stayOnPageTimer) {
        clearTimeout(stayOnPageTimer);
        stayOnPageTimer = null;
      }
      window.removeEventListener("blur", handleLeave);
      window.removeEventListener("focus", handleReturn);
      window.removeEventListener("pageshow", handleReturn);
      document.removeEventListener("visibilitychange", handleVisibility);
    };

    const handleLeave = () => {
      leftPage = true;
    };

    const handleReturn = () => {
      // Check if the page is actually visible to avoid false positives
      if (document.visibilityState === "visible") {
        cleanup();
        resolve();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        leftPage = true;
      } else {
        handleReturn();
      }
    };

    window.addEventListener("blur", handleLeave);

    // 1. Most reliable for modern browsers/Android
    document.addEventListener("visibilitychange", handleVisibility);

    // 2. Best for iOS Safari and returning from background
    window.addEventListener("pageshow", handleReturn);

    // 3. Backup for specific WebView environments
    window.addEventListener("focus", handleReturn);

    // 4. If popup was blocked or stayed silently in background, avoid stalling playback for 4.5s
    stayOnPageTimer = setTimeout(() => {
      if (
        !leftPage &&
        document.visibilityState === "visible" &&
        (typeof document.hasFocus !== "function" || document.hasFocus())
      ) {
        cleanup();
        resolve();
      }
    }, 900);

    // 5. Safety timeout: If user never switches back, resolve after 4.5s
    fallbackTimer = setTimeout(() => {
      cleanup();
      resolve();
    }, 4500);
  });
}