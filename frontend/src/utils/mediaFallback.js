import { APP_CONFIG } from "../config";
import { getAuthAndViewerHeaders } from "./viewer";

const FALLBACK_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes (well within 30m R2 expiry)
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

export function isSignedR2Url(url) {
  if (!url || typeof url !== "string") return false;
  return url.includes("X-Amz-Signature=") || url.includes(".r2.cloudflarestorage.com");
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

function canonicalizeBucketUrl(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === "bucket.naijahomemade.com" || host.endsWith(".r2.cloudflarestorage.com")) {
      return `https://bucket.naijahomemade.com${parsed.pathname}`;
    }
  } catch {}
  return stripMediaQuery(url);
}

function buildFallbackCacheKey({ currentUrl, chatId, messageId } = {}) {
  const canonicalUrl = canonicalizeBucketUrl(currentUrl);
  const bucketUrl = isBucketR2Url(canonicalUrl);
  const hasVideoIds = Boolean(chatId && messageId);
  if (!bucketUrl && !hasVideoIds) return null;
  const isPremiumPath = canonicalUrl.toLowerCase().includes("/premium/");
  return hasVideoIds && (isPremiumPath || !bucketUrl)
    ? `video:${chatId}:${messageId}`
    : `url:${canonicalUrl}`;
}

export function invalidateMediaFallbackUrl({ currentUrl, chatId, messageId } = {}) {
  const key = buildFallbackCacheKey({ currentUrl, chatId, messageId });
  if (key) resolvedFallbackCache.delete(key);
  const canonicalUrl = canonicalizeBucketUrl(currentUrl);
  if (canonicalUrl) resolvedFallbackCache.delete(`url:${canonicalUrl}`);
  if (chatId && messageId) resolvedFallbackCache.delete(`video:${chatId}:${messageId}`);
}

export function clearElementFallbackState(element) {
  if (!element?.dataset) return;
  delete element.dataset.r2FallbackAttemptedFor;
  delete element.dataset.r2SignedRetryCount;
  delete element.dataset.r2CanonicalUrl;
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
 * Resolves a presigned R2 fallback URL when bucket.naijahomemade.com returns 403 or stalls
 * (e.g. mobile browsers / WebViews stripping Referer against Cloudflare Hotlink Protection).
 * Uses GET /api/media-fallback for public clips and GET /api/video?...&fallback=1 for VIP clips.
 */
export async function requestMediaFallbackUrl({ currentUrl, chatId, messageId, forceRefresh = false } = {}) {
  const canonicalUrl = canonicalizeBucketUrl(currentUrl);
  const bucketUrl = isBucketR2Url(canonicalUrl);
  const hasVideoIds = Boolean(chatId && messageId);
  if (!bucketUrl && !hasVideoIds) return null;

  const isPremiumPath = canonicalUrl.toLowerCase().includes("/premium/");
  const cacheKey = buildFallbackCacheKey({ currentUrl: canonicalUrl, chatId, messageId });
  if (!cacheKey) return null;

  if (forceRefresh) {
    invalidateMediaFallbackUrl({ currentUrl: canonicalUrl, chatId, messageId });
  } else {
    const cached = readCachedFallback(cacheKey);
    if (cached) return cached;
  }

  if (inFlightFallbackRequests.has(cacheKey)) {
    return inFlightFallbackRequests.get(cacheKey);
  }

  const reqPromise = (async () => {
    try {
      let signedUrl = null;
      if (hasVideoIds && (isPremiumPath || !bucketUrl)) {
        signedUrl = await fetchAuthorizedVideoFallback(chatId, messageId);
      } else if (bucketUrl) {
        signedUrl = await fetchPublicMediaFallback(canonicalUrl);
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
 * Attempts R2 presigned fallback on a failing/stalling <video> or <img> element, including 1 clean
 * cache-evicted refresh if an active signed R2 URL experiences a transient network/expiry failure.
 */
export async function recoverMediaElementWithR2Fallback({
  element,
  currentUrl,
  chatId,
  messageId,
  forceRefresh = false,
  errCode = null,
  reason = "error",
  onRecovered,
} = {}) {
  const failedSrc = currentUrl || element?.currentSrc || element?.getAttribute?.("src") || "";
  if (!failedSrc) return false;

  const signedFailure = isSignedR2Url(failedSrc);
  const bucketFailure = !signedFailure && isBucketR2Url(failedSrc);
  const canonicalBucketUrl = element?.dataset?.r2CanonicalUrl || canonicalizeBucketUrl(failedSrc);

  if (signedFailure) {
    const numericCode = errCode ?? element?.error?.code ?? null;
    // Do not retry a fatal decode failure unless explicitly requested by user retry
    if (Number(numericCode) === 3 && !forceRefresh) {
      return false;
    }
    const retryCount = Number(element?.dataset?.r2SignedRetryCount || 0);
    if (!forceRefresh && retryCount >= 1) {
      return false;
    }
    if (element?.dataset) {
      element.dataset.r2SignedRetryCount = String(forceRefresh ? 0 : retryCount + 1);
      if (canonicalBucketUrl) element.dataset.r2CanonicalUrl = canonicalBucketUrl;
    }
    const freshUrl = await requestMediaFallbackUrl({
      currentUrl: canonicalBucketUrl,
      chatId,
      messageId,
      forceRefresh: true,
    });
    if (!freshUrl) return false;

    const cleanFailed = stripMediaQuery(failedSrc);
    if (typeof onRecovered === "function") {
      onRecovered(freshUrl, cleanFailed);
      return true;
    }
    if (element) {
      element.src = freshUrl;
      if (typeof element.load === "function") element.load();
      safePlay(element);
      return true;
    }
    return false;
  }

  if (!bucketFailure) return false;

  const cleanFailed = stripMediaQuery(failedSrc);
  if (!cleanFailed) return false;
  if (!forceRefresh && element?.dataset?.r2FallbackAttemptedFor === cleanFailed) {
    return false;
  }
  if (element?.dataset) {
    element.dataset.r2CanonicalUrl = cleanFailed;
    element.dataset.r2FallbackAttemptedFor = cleanFailed;
  }

  const fallbackUrl = await requestMediaFallbackUrl({
    currentUrl: cleanFailed,
    chatId,
    messageId,
    forceRefresh: Boolean(forceRefresh),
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
