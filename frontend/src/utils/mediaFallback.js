import { APP_CONFIG } from "../config";
import { getAuthAndViewerHeaders } from "./viewer";

const FALLBACK_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes (server signs for 30m)
const resolvedFallbackCache = new Map();
const inFlightFallbackRequests = new Map();

/**
 * Safely calls HTMLMediaElement.play() across older Safari/WebViews where play()
 * may return undefined instead of a Promise (preventing TypeError on .play().catch()).
 */
export function safePlay(mediaEl, onReject) {
  if (!mediaEl || typeof mediaEl.play !== "function") return;
  try {
    const maybePromise = mediaEl.play();
    if (maybePromise && typeof maybePromise.catch === "function") {
      maybePromise.catch(typeof onReject === "function" ? onReject : () => {});
    }
  } catch (err) {
    if (typeof onReject === "function") onReject(err);
  }
}

export function stripMediaQuery(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url.split(/[?#]/)[0];
  }
}

export function isBucketR2Url(url) {
  if (!url || typeof url !== "string") return false;
  if (url.includes("X-Amz-Signature=")) return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname.toLowerCase() === "bucket.naijahomemade.com";
  } catch {
    return false;
  }
}

function readCachedFallback(cacheKey) {
  const entry = resolvedFallbackCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resolvedFallbackCache.delete(cacheKey);
    return null;
  }
  return entry.url;
}

function writeCachedFallback(cacheKey, signedUrl) {
  if (!cacheKey || !signedUrl) return;
  if (resolvedFallbackCache.size > 300) {
    const oldestKey = resolvedFallbackCache.keys().next().value;
    if (oldestKey) resolvedFallbackCache.delete(oldestKey);
  }
  resolvedFallbackCache.set(cacheKey, {
    url: signedUrl,
    expiresAt: Date.now() + FALLBACK_CACHE_TTL_MS,
  });
}

async function fetchAuthorizedVideoFallback(chatId, messageId) {
  const headers = getAuthAndViewerHeaders();
  const res = await fetch(
    `${APP_CONFIG.apiUrl}/api/video?chat_id=${encodeURIComponent(chatId)}&message_id=${encodeURIComponent(messageId)}&noview=1&fallback=1`,
    { headers }
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.video_url && data.video_url !== stripMediaQuery(data.video_url)
    ? data.video_url
    : data?.fallback
      ? data.video_url
      : null;
}

async function fetchPublicMediaFallback(cleanUrl) {
  const res = await fetch(
    `${APP_CONFIG.apiUrl}/api/media-fallback?url=${encodeURIComponent(cleanUrl)}`
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.url || data?.fallback_url || null;
}

/**
 * Resolves a presigned R2 fallback URL when bucket.naijahomemade.com returns 403
 * (e.g. mobile browsers / WebViews stripping Referer against Cloudflare Hotlink Protection).
 * Uses GET /api/media-fallback for public clips and GET /api/video?...&fallback=1 for VIP clips.
 */
export async function requestMediaFallbackUrl({ currentUrl, chatId, messageId } = {}) {
  const cleanUrl = stripMediaQuery(currentUrl);
  const bucketUrl = isBucketR2Url(cleanUrl);
  const hasVideoIds = Boolean(chatId && messageId);
  if (!bucketUrl && !hasVideoIds) return null;

  const isPremiumPath = cleanUrl.toLowerCase().includes("/premium/");
  const cacheKey = hasVideoIds && (isPremiumPath || !bucketUrl)
    ? `video:${chatId}:${messageId}`
    : `url:${cleanUrl}`;

  const cached = readCachedFallback(cacheKey);
  if (cached) return cached;

  if (inFlightFallbackRequests.has(cacheKey)) {
    return inFlightFallbackRequests.get(cacheKey);
  }

  const reqPromise = (async () => {
    try {
      let signedUrl = null;
      if (hasVideoIds && (isPremiumPath || !bucketUrl)) {
        signedUrl = await fetchAuthorizedVideoFallback(chatId, messageId);
      } else if (bucketUrl) {
        signedUrl = await fetchPublicMediaFallback(cleanUrl);
        if (!signedUrl && hasVideoIds) {
          signedUrl = await fetchAuthorizedVideoFallback(chatId, messageId);
        }
      }
      if (signedUrl) {
        writeCachedFallback(cacheKey, signedUrl);
      }
      return signedUrl || null;
    } catch {
      return null;
    } finally {
      inFlightFallbackRequests.delete(cacheKey);
    }
  })();

  inFlightFallbackRequests.set(cacheKey, reqPromise);
  return reqPromise;
}

/**
 * Attempts 1-shot presigned R2 fallback on a failing <video> or <img> element.
 * Marks dataset.r2FallbackAttemptedFor with the failed canonical URL to prevent retry loops.
 */
export async function recoverMediaElementWithR2Fallback({
  element,
  currentUrl,
  chatId,
  messageId,
  onRecovered,
} = {}) {
  const failedSrc = currentUrl || element?.currentSrc || element?.getAttribute?.("src") || "";
  if (!isBucketR2Url(failedSrc)) return false;

  const cleanFailed = stripMediaQuery(failedSrc);
  if (!cleanFailed) return false;
  if (element?.dataset?.r2FallbackAttemptedFor === cleanFailed) {
    return false;
  }
  if (element?.dataset) {
    element.dataset.r2FallbackAttemptedFor = cleanFailed;
  }

  const fallbackUrl = await requestMediaFallbackUrl({
    currentUrl: cleanFailed,
    chatId,
    messageId,
  });
  if (!fallbackUrl) return false;

  if (typeof onRecovered === "function") {
    onRecovered(fallbackUrl, cleanFailed);
    return true;
  }

  if (element) {
    const activeSrc = stripMediaQuery(element.currentSrc || element.getAttribute?.("src") || "");
    if (!activeSrc || activeSrc === cleanFailed) {
      element.src = fallbackUrl;
      if (typeof element.load === "function") {
        element.load();
      }
      safePlay(element);
      return true;
    }
  }
  return false;
}

/**
 * Builds a 1-shot server repair thumbnail URL (/api/thumbnail?...&repair=1)
 * when a direct bucket.naijahomemade.com thumbnail fails with 404 or 403.
 */
export function buildRepairThumbnailUrl(video, currentThumbSrc = "") {
  if (!video?.chat_id || !video?.message_id) return null;
  if (currentThumbSrc.includes("/api/thumbnail") && currentThumbSrc.includes("repair=1")) {
    return null;
  }
  return `${APP_CONFIG.apiUrl}/api/thumbnail?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&repair=1`;
}
