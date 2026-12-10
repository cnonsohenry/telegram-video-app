/**
 * frontend/src/utils/adManager.js
 * Centralized Ad & Smartlink Management System
 * 
 * Features:
 * 1. Reduced Frequency: Triggers on positive multiples of AD_FREQUENCY (default: every 6th video).
 * 2. Delay: First 5 videos are 100% ad-free to hook the user.
 * 3. Cooldown: Enforces a minimum time interval between ad triggers (default: 8 mins).
 * 4. VIP / Member Exemption: Completely skips ads for paying subscribers, creators, and admins.
 * 5. Safe Return Watcher: Resumes playback quickly upon tab return, or after a safe fallback timeout.
 */

import { APP_CONFIG } from "../config";
import { isUserAdExempt, isSessionAdExempt } from "./subscription";
import { adReturnWatcher } from "./adReturnWatcher";
import { trackEvent } from "./behaviorTracker";

const DEFAULT_SMARTLINK_URL = "https://auctionr.org/4/4ed8b051fe5dded5ce7bfe8c6bcda90f";

export function getSmartlinkUrl() {
  return APP_CONFIG?.ads?.smartlinkUrl || DEFAULT_SMARTLINK_URL;
}

export function getAdFrequency() {
  return Number(APP_CONFIG?.ads?.adFrequency) || 6;
}

export function getMinCooldownMs() {
  const minutes = Number(APP_CONFIG?.ads?.minMinutesBetweenAds) || 8;
  return minutes * 60 * 1000;
}

/**
 * Checks user + localStorage auth exemption state cleanly while /api/auth/me may still be hydrating.
 */
function hasPendingAuthExemption(user) {
  return isSessionAdExempt(user);
}

/**
 * Evaluates pre-open external ad triggers synchronously on tap so video opens with zero
 * microtask delay when no Smartlink/Popunder opened.
 * Returns { opened: boolean, waitPromise: Promise<boolean> | null }.
 */
export function evaluateAndTriggerPreOpenAd(user, clickEvent = null) {
  // 1. VIP / Subscriber / Creator / Admin Exemption
  if (hasPendingAuthExemption(user)) {
    return { opened: false, waitPromise: null };
  }

  // 2. Increment global video watch count
  const rawCount = parseInt(localStorage.getItem("ad_frequency_counter") || "0", 10);
  const currentCount = isNaN(rawCount) ? 0 : rawCount;
  const nextCount = currentCount + 1;
  localStorage.setItem("ad_frequency_counter", nextCount.toString());

  // 3. Respect initial ad-free grace period (first N videos free)
  const initialFree = Number(APP_CONFIG?.ads?.initialFreeVideos) || 2;
  if (nextCount <= initialFree) {
    return { opened: false, waitPromise: null };
  }

  // 4. Shared Cooldown time check (prevents rapid-fire popups if browsing quickly)
  const lastSmartlinkTime = parseInt(localStorage.getItem("last_smartlink_timestamp") || "0", 10);
  const lastGlobalAdTime = parseInt(localStorage.getItem("last_ad_timestamp") || "0", 10);
  const lastAdTime = Math.max(lastSmartlinkTime, lastGlobalAdTime);
  const now = Date.now();
  const cooldownMs = getMinCooldownMs();
  if (!isNaN(lastAdTime) && lastAdTime > 0 && (now - lastAdTime) < cooldownMs) {
    return { opened: false, waitPromise: null };
  }

  // 5. Adsterra Smartlink Frequency check (e.g. video #6, #12, #18)
  const frequency = getAdFrequency();
  if (nextCount >= frequency && nextCount % frequency === 0) {
    localStorage.setItem("last_smartlink_timestamp", now.toString());
    localStorage.setItem("last_ad_timestamp", now.toString());
    sessionStorage.setItem("just_saw_smartlink", "true");

    try {
      const openedAt = Date.now();
      trackEvent("ad_trigger", {
        event_category: "ads",
        target_type: "smartlink",
        target_id: `freq_${nextCount}`,
        metadata: { video_count: nextCount },
      });
      openSmartlink();
      const waitPromise = adReturnWatcher().then(() => {
        trackEvent("ad_return", {
          event_category: "ads",
          target_type: "smartlink",
          target_id: `freq_${nextCount}`,
          duration_ms: Math.max(0, Date.now() - openedAt),
        });
        return true;
      });
      return { opened: true, waitPromise };
    } catch (err) {
      console.warn("[AD MANAGER] Error during ad display:", err);
      return { opened: false, waitPromise: null };
    }
  }

  // 6. Otherwise allow ExoClick Popunder ONLY on this video-open tap (subject to its 60-min cookie cap)
  if (typeof window !== "undefined" && typeof window.triggerExoClickPopunder === "function") {
    try {
      const opened = window.triggerExoClickPopunder(clickEvent);
      if (opened) {
        const openedAt = Date.now();
        trackEvent("ad_trigger", {
          event_category: "ads",
          target_type: "popunder",
          target_id: "exoclick",
          metadata: { video_count: nextCount },
        });
        localStorage.setItem("last_ad_timestamp", now.toString());
        sessionStorage.setItem("just_saw_smartlink", "true");
        const waitPromise = adReturnWatcher().then(() => {
          trackEvent("ad_return", {
            event_category: "ads",
            target_type: "popunder",
            target_id: "exoclick",
            duration_ms: Math.max(0, Date.now() - openedAt),
          });
          return true;
        });
        return { opened: true, waitPromise };
      }
    } catch (err) {
      console.warn("[AD MANAGER] ExoClick popunder error:", err);
    }
  }

  return { opened: false, waitPromise: null };
}

/**
 * Check if the user is eligible for an ad and triggers either Adsterra Smartlink
 * or ExoClick Popunder (both strictly gated to video-open taps and bypassed for
 * VIP / Subscriber / Creator / Admin accounts).
 * Returns true if an ad was displayed, false if skipped.
 */
export async function triggerSmartlinkIfEligible(user, clickEvent = null) {
  const { waitPromise } = evaluateAndTriggerPreOpenAd(user, clickEvent);
  if (!waitPromise) return false;
  try {
    return await waitPromise;
  } catch (err) {
    console.warn("[AD MANAGER] Error waiting for ad return:", err);
    return false;
  }
}

/**
 * Checks if the current user and session are eligible to play a VAST video pre-roll ad.
 * Ensures strict mutual exclusion with Smartlink (never both on the same video play).
 */
export function shouldPlayVastAd(user) {
  // 1. VIP / Subscriber / Creator / Admin Exemption
  if (hasPendingAuthExemption(user)) {
    return false;
  }

  // 2. Strict Mutual Exclusion: If a Smartlink just opened on this video click, skip VAST!
  if (sessionStorage.getItem("just_saw_smartlink") === "true") {
    sessionStorage.removeItem("just_saw_smartlink");
    return false;
  }

  // 3. Grace period check: hook users with initial free videos
  const rawCount = parseInt(localStorage.getItem("ad_frequency_counter") || "0", 10);
  const currentCount = isNaN(rawCount) ? 0 : rawCount;
  const initialFree = Number(APP_CONFIG?.ads?.initialFreeVideos) || 2;
  if (currentCount <= initialFree) {
    return false;
  }

  // 4. Shared Cooldown check: enforce minimum interval between ANY ad
  const lastAdTime = parseInt(localStorage.getItem("last_ad_timestamp") || "0", 10);
  const now = Date.now();
  const cooldownMs = getMinCooldownMs();
  if (!isNaN(lastAdTime) && lastAdTime > 0 && (now - lastAdTime) < cooldownMs) {
    return false;
  }

  // 5. VAST Frequency check (e.g. every 3rd video)
  const vastFrequency = Number(APP_CONFIG?.ads?.vastFrequency) || 3;
  if (currentCount % vastFrequency !== 0) {
    return false;
  }

  return true;
}

/**
 * Record that a VAST ad was displayed to enforce shared cooldown
 */
export function recordVastAdPlayed() {
  const now = Date.now().toString();
  localStorage.setItem("last_ad_timestamp", now);
  localStorage.setItem("last_vast_timestamp", now);
  trackEvent("ad_trigger", {
    event_category: "ads",
    target_type: "vast",
    target_id: "preroll",
  });
}

/**
 * Get VAST Tag URL and skip duration configuration
 */
export function getVastConfig() {
  return {
    vastTag: APP_CONFIG?.ads?.vastTag || "https://s.magsrv.com/v1/vast.php?idzone=5880122",
    skipSeconds: Number(APP_CONFIG?.ads?.vastSkipSeconds) || 5
  };
}

/**
 * Directly opens the smartlink in a new tab or via Telegram WebApp
 */
export function openSmartlink() {
  const adUrl = getSmartlinkUrl();

  if (window.Telegram?.WebApp?.openLink) {
    window.Telegram.WebApp.openLink(adUrl, {
      try_instant_view: false,
    });
  } else {
    try {
      return window.open(adUrl, "_blank", "noopener");
    } catch (e) {
      console.warn("[AD MANAGER] openSmartlink error:", e);
    }
  }
}

/**
 * Backward compatibility alias
 */
export const openRewardedAd = openSmartlink;

/**
 * Syncs user VIP / Admin / Creator / Subscriber ad-free state to localStorage and ExoClick popMagic
 */
export function syncVipAdFreeState(user, { isHydrating = false } = {}) {
  try {
    localStorage.removeItem("post_login_ad_free");
    localStorage.removeItem("last_login_timestamp");
  } catch (e) {}

  if (!user && isHydrating) {
    const stillExempt = hasPendingAuthExemption(null);
    if (typeof window !== "undefined") {
      window.__isAdExemptUser = stillExempt;
    }
    return stillExempt;
  }

  const isExempt = isUserAdExempt(user);
  if (typeof window !== "undefined") {
    window.__isAdExemptUser = isExempt;
  }

  if (isExempt) {
    try {
      localStorage.setItem("vip_ad_free", "true");
    } catch (_) {}
    if (window.popMagic) {
      try {
        window.popMagic.config.capping_enabled = true;
        window.popMagic.open_count = 999999;
      } catch (e) {}
    }
  } else {
    try {
      localStorage.removeItem("vip_ad_free");
    } catch (_) {}
    if (window.popMagic && window.popMagic.open_count === 999999) {
      try {
        window.popMagic.open_count = window.popMagic.getCountFromCookie();
      } catch (_) {}
    }
  }
  return isExempt;
}
