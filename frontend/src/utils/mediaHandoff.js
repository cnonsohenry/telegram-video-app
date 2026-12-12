import { pauseMediaElement } from "./viewer";

/**
 * Coordinates zero-copy, zero-frame-switch handoff of a playing feed <video>
 * (and its optional Hls instance) from FeedPost into FullscreenPlayer, and safely
 * returns it back to FeedPost when FullscreenPlayer closes.
 */
let activeHandoff = null;
let handoffSeq = 0;

function disposeHandoffRecord(record) {
  if (!record) return;
  try {
    if (record.hlsInstance) {
      record.hlsInstance.destroy();
    }
  } catch (_) {}
  try {
    pauseMediaElement(record.videoEl, { detach: true });
  } catch (_) {}
}

export function createFeedMediaHandoff({
  messageId,
  videoEl,
  hlsInstance = null,
  videoUrl = null,
  sourceRect = null,
  getReturnRect = null,
  getReturnRadii = null,
  getReturnMuted = null,
  dims = null,
  onReturnToFeed = null,
}) {
  if (!videoEl || messageId === undefined || messageId === null) {
    return null;
  }

  // Dispose any stale un-adopted handoff cleanly before issuing a new one.
  if (activeHandoff) {
    const stale = activeHandoff;
    activeHandoff = null;
    if (!stale.adopted) {
      if (typeof stale.onReturnToFeed === "function") {
        stale.onReturnToFeed(stale.videoEl, stale.hlsInstance, {
          wasPlaying: false,
          aborted: true,
        });
      } else {
        disposeHandoffRecord(stale);
      }
    }
  }

  const handoffId = `hf_${++handoffSeq}_${Date.now()}`;
  activeHandoff = {
    handoffId,
    messageId: String(messageId),
    videoEl,
    hlsInstance: hlsInstance || null,
    videoUrl: videoUrl || videoEl.currentSrc || videoEl.src || null,
    sourceRect: sourceRect
      ? {
          left: Number(sourceRect.left || 0),
          top: Number(sourceRect.top || 0),
          width: Number(sourceRect.width || 0),
          height: Number(sourceRect.height || 0),
        }
      : null,
    getReturnRect: typeof getReturnRect === "function" ? getReturnRect : null,
    getReturnRadii: typeof getReturnRadii === "function" ? getReturnRadii : null,
    getReturnMuted: typeof getReturnMuted === "function" ? getReturnMuted : null,
    dims:
      dims && Number(dims.width) > 0 && Number(dims.height) > 0
        ? { width: Number(dims.width), height: Number(dims.height) }
        : null,
    currentTime: Number(videoEl.currentTime || 0),
    onReturnToFeed: typeof onReturnToFeed === "function" ? onReturnToFeed : null,
    adopted: false,
  };

  return handoffId;
}

export function peekFeedMediaHandoff(handoffId, messageId) {
  if (!handoffId || !activeHandoff) return null;
  if (activeHandoff.handoffId !== handoffId) return null;
  if (messageId !== undefined && messageId !== null && String(messageId) !== activeHandoff.messageId) {
    return null;
  }
  return activeHandoff;
}

export function getActiveHandoffVideoEl(handoffId = null) {
  if (!activeHandoff) return null;
  if (handoffId && activeHandoff.handoffId !== handoffId) return null;
  return activeHandoff.videoEl || null;
}

export function adoptFeedMediaHandoff(handoffId, messageId) {
  const match = peekFeedMediaHandoff(handoffId, messageId);
  if (!match) return null;
  match.adopted = true;
  return match;
}

export function clearUnadoptedFeedMediaHandoff(handoffId) {
  if (!handoffId || !activeHandoff || activeHandoff.handoffId !== handoffId) return;
  if (activeHandoff.adopted) return;
  const record = activeHandoff;
  activeHandoff = null;
  if (typeof record.onReturnToFeed === "function") {
    record.onReturnToFeed(record.videoEl, record.hlsInstance, {
      wasPlaying: false,
      aborted: true,
    });
  } else {
    disposeHandoffRecord(record);
  }
}

export function releaseFeedMediaHandoff(handoffId, options = {}) {
  const {
    returnToFeed = true,
    wasPlaying = false,
    currentTime = null,
    videoUrl = null,
    resumeInFeed = true,
  } = options || {};
  if (!handoffId || !activeHandoff || activeHandoff.handoffId !== handoffId) return;
  const record = activeHandoff;
  activeHandoff = null;
  if (returnToFeed && typeof record.onReturnToFeed === "function") {
    record.onReturnToFeed(record.videoEl, record.hlsInstance, {
      wasPlaying: Boolean(wasPlaying),
      currentTime: Number.isFinite(Number(currentTime)) ? Number(currentTime) : Number(record.videoEl?.currentTime || 0),
      videoUrl: videoUrl || record.videoEl?.currentSrc || record.videoEl?.getAttribute?.("src") || record.videoUrl || null,
      resumeInFeed: Boolean(resumeInFeed),
    });
  } else {
    disposeHandoffRecord(record);
  }
}

/**
 * Broadcasts the latest playback frame/position right as FullscreenPlayer starts closing,
 * so non-adopted FeedPost instances can pre-seek offscreen before revealing instead of
 * flashing an older frame or timestamp.
 */
export function notifyFeedFullscreenReturning({
  messageId,
  currentTime = 0,
  duration = 0,
  videoUrl = null,
  wasPlaying = false,
  isAdopted = false,
}) {
  if (typeof window === "undefined" || messageId === undefined || messageId === null) return;
  try {
    window.dispatchEvent(
      new CustomEvent("fullscreenVideoReturning", {
        detail: {
          messageId: String(messageId),
          currentTime: Number(currentTime || 0),
          duration: Number(duration || 0),
          videoUrl: videoUrl || null,
          wasPlaying: Boolean(wasPlaying),
          isAdopted: Boolean(isAdopted),
        },
      })
    );
  } catch (_) {}
}
