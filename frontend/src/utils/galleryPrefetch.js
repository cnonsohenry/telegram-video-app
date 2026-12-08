import { getPlaybackPrefs } from "./viewer";

const MAX_CACHED_THUMBS = 600;
const MAX_CONCURRENT_WARMS = 4;

/**
 * Shared set of thumbnail URLs already fetched & decoded in browser memory.
 * Allows VideoCard and feed media elements to mount at opacity: 1 immediately
 * with zero fade-in flash or placeholder delay.
 */
export const decodedThumbnailsCache = new Set();

const queuedUrlSet = new Set();
const warmQueue = [];
let activeWarmCount = 0;

function isBandwidthConstrained() {
  try {
    if (getPlaybackPrefs().dataSaver) return true;
    const conn = typeof navigator !== "undefined" ? navigator.connection || navigator.mozConnection || navigator.webkitConnection : null;
    if (conn?.saveData) return true;
    if (conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g") return true;
  } catch {
    // Ignore unsupported Network Information API
  }
  return false;
}

export function markThumbnailDecoded(url) {
  if (!url || typeof url !== "string") return;
  if (decodedThumbnailsCache.size >= MAX_CACHED_THUMBS) {
    const oldest = decodedThumbnailsCache.keys().next().value;
    if (oldest) decodedThumbnailsCache.delete(oldest);
  }
  decodedThumbnailsCache.add(url);
}

export function isThumbnailDecoded(url) {
  return Boolean(url && decodedThumbnailsCache.has(url));
}

function drainWarmQueue() {
  if (typeof window === "undefined" || typeof Image === "undefined") return;
  while (activeWarmCount < MAX_CONCURRENT_WARMS && warmQueue.length > 0) {
    const url = warmQueue.shift();
    if (!url || decodedThumbnailsCache.has(url)) {
      queuedUrlSet.delete(url);
      continue;
    }

    activeWarmCount += 1;
    const img = new Image();
    img.decoding = "async";
    img.referrerPolicy = "no-referrer-when-downgrade";

    let finished = false;
    const finish = (decoded) => {
      if (finished) return;
      finished = true;
      if (decoded) markThumbnailDecoded(url);
      queuedUrlSet.delete(url);
      activeWarmCount = Math.max(0, activeWarmCount - 1);
      drainWarmQueue();
    };

    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().then(() => finish(true)).catch(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;
  }
}

/**
 * Extracts and background-decodes upcoming video thumbnail URLs with a polite
 * concurrency limit so cards paint instantaneously when scrolled into view.
 */
export function warmGalleryThumbnails(videos, { limit = 24 } = {}) {
  if (typeof window === "undefined" || !Array.isArray(videos) || videos.length === 0) return;
  if (isBandwidthConstrained()) return;

  let added = 0;
  for (const item of videos) {
    if (added >= limit) break;
    const url = item?.thumbnail_url || item?.poster_url || item?.thumb_url || "";
    if (!url || typeof url !== "string") continue;
    if (decodedThumbnailsCache.has(url) || queuedUrlSet.has(url)) continue;

    queuedUrlSet.add(url);
    warmQueue.push(url);
    added += 1;
  }

  if (added > 0) {
    drainWarmQueue();
  }
}

/**
 * Schedules low-priority background work during browser idle slices so
 * read-ahead pagination never competes with active touch scrolling.
 */
export function scheduleIdlePrefetch(fn, timeoutMs = 450) {
  if (typeof window === "undefined") return () => {};
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(() => fn(), { timeout: timeoutMs });
    return () => {
      try {
        window.cancelIdleCallback(id);
      } catch {
        // Ignore
      }
    };
  }
  const timer = setTimeout(fn, Math.min(220, timeoutMs));
  return () => clearTimeout(timer);
}
