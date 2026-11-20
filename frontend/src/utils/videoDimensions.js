const MAX_DIMENSION_CACHE_SIZE = 600;
const videoDimensionsCache = new Map();

function buildDimensionKeys(video) {
  if (!video || typeof video !== "object") return [];
  const keys = [];
  if (video.message_id !== undefined && video.message_id !== null && video.message_id !== "") {
    keys.push(`msg:${String(video.message_id)}`);
  }
  if (video.id !== undefined && video.id !== null && video.id !== "") {
    keys.push(`id:${String(video.id)}`);
  }
  if (typeof video.thumbnail_url === "string" && video.thumbnail_url) {
    keys.push(`thumb:${video.thumbnail_url}`);
  }
  if (typeof video.video_url === "string" && video.video_url) {
    keys.push(`vid:${video.video_url}`);
  }
  return keys;
}

export function cacheVideoDimensions(videoOrKey, width, height) {
  const w = Number(width || 0);
  const h = Number(height || 0);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;

  const entry = { width: w, height: h };
  const keys = typeof videoOrKey === "string" ? [`thumb:${videoOrKey}`] : buildDimensionKeys(videoOrKey);
  if (keys.length === 0) return;

  for (const key of keys) {
    if (videoDimensionsCache.size >= MAX_DIMENSION_CACHE_SIZE && !videoDimensionsCache.has(key)) {
      const oldestKey = videoDimensionsCache.keys().next().value;
      if (oldestKey) videoDimensionsCache.delete(oldestKey);
    }
    videoDimensionsCache.set(key, entry);
  }
}

export function getCachedVideoDimensions(video) {
  if (!video || typeof video !== "object") return null;

  const directW = Number(video._naturalWidth || video.width || 0);
  const directH = Number(video._naturalHeight || video.height || 0);
  if (Number.isFinite(directW) && Number.isFinite(directH) && directW > 0 && directH > 0) {
    return { width: directW, height: directH };
  }

  for (const key of buildDimensionKeys(video)) {
    const cached = videoDimensionsCache.get(key);
    if (cached && cached.width > 0 && cached.height > 0) {
      return cached;
    }
  }

  // Synchronous check against browser memory cache for already-painted thumbnails
  if (typeof Image !== "undefined" && typeof video.thumbnail_url === "string" && video.thumbnail_url) {
    try {
      const probe = new Image();
      probe.src = video.thumbnail_url;
      if (probe.complete && probe.naturalWidth > 0 && probe.naturalHeight > 0) {
        const dims = { width: probe.naturalWidth, height: probe.naturalHeight };
        cacheVideoDimensions(video, dims.width, dims.height);
        return dims;
      }
    } catch (_) {}
  }

  return null;
}

function isDevicePortrait() {
  if (typeof window === "undefined") return true;
  const orientType = window.screen?.orientation?.type;
  if (typeof orientType === "string") {
    return orientType.startsWith("portrait");
  }
  if (window.screen?.height > 0 && window.screen?.width > 0) {
    return window.screen.height >= window.screen.width;
  }
  return window.innerHeight >= window.innerWidth;
}

export function shouldMaximizeVideoOnMobile(dims, isDesktop) {
  if (isDesktop || !dims) return false;
  const w = Number(dims.width || 0);
  const h = Number(dims.height || 0);
  if (w <= 0 || h <= 0) return false;
  const isNonLandscape = h >= w;
  return Boolean(isDevicePortrait() && isNonLandscape);
}
