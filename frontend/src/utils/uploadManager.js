import { APP_CONFIG } from "../config";
import { reportClientIssue, trackEvent } from "./behaviorTracker";
import { promptEmailVerification, showToast } from "./toast";

/**
 * Instagram/TikTok-style background upload manager for Feed Posts and 24h Stories.
 * - Validates & acquires a ContentLength-locked presigned session before closing the composer
 * - Streams direct-to-R2 in the background with live progress %, MB/s, ETA, and 2x auto-retry
 * - Supports 1-tap Cancel (with immediate server-side R2 orphan cleanup) and 1-tap Retry
 * - Broadcasts live feed/story update events so newly published content appears immediately
 */

let jobSeq = 0;
const jobs = [];
const jobRuntime = new Map(); // jobId -> { xhr, aborted, payload, dismissTimer }
const listeners = new Set();

function emit() {
  const snapshot = jobs.map((j) => ({ ...j }));
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (_) {}
  });
}

function updateJob(jobId, patch) {
  const idx = jobs.findIndex((j) => j.id === jobId);
  if (idx === -1) return null;
  jobs[idx] = { ...jobs[idx], ...patch };
  emit();
  return jobs[idx];
}

function scheduleAutoDismiss(jobId, delayMs = 4500) {
  const rt = jobRuntime.get(jobId);
  if (rt?.dismissTimer) clearTimeout(rt.dismissTimer);
  const timer = setTimeout(() => {
    dismissUploadJob(jobId);
  }, delayMs);
  if (rt) rt.dismissTimer = timer;
}

function abortSessionOnServer(internalId, token) {
  if (!internalId || !token) return;
  try {
    fetch(`${APP_CONFIG.apiUrl}/api/creator/upload-sessions/${encodeURIComponent(internalId)}/abort`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true,
    }).catch(() => {});
  } catch (_) {}
}

function uploadFileViaXhr({ url, file, contentType, jobId, maxPct = 92, onProgress }) {
  return new Promise((resolve, reject) => {
    const rt = jobRuntime.get(jobId);
    if (!rt || rt.aborted) {
      const err = new Error("Upload cancelled.");
      err.isCancelled = true;
      reject(err);
      return;
    }

    const xhr = new XMLHttpRequest();
    rt.xhr = xhr;

    const startedAt = Date.now();
    let lastSampleTs = startedAt;
    let lastSampleLoaded = 0;
    let smoothSpeed = 0;

    xhr.upload.addEventListener("progress", (ev) => {
      if (!ev.lengthComputable) return;
      const now = Date.now();
      const dtSec = Math.max(0.05, (now - lastSampleTs) / 1000);
      if (dtSec >= 0.25) {
        const instSpeed = (ev.loaded - lastSampleLoaded) / dtSec;
        smoothSpeed = smoothSpeed > 0 ? smoothSpeed * 0.65 + instSpeed * 0.35 : instSpeed;
        lastSampleTs = now;
        lastSampleLoaded = ev.loaded;
      }
      const remainingBytes = Math.max(0, ev.total - ev.loaded);
      const etaSec = smoothSpeed > 1024 ? Math.ceil(remainingBytes / smoothSpeed) : null;
      const pct = Math.min(maxPct, Math.max(2, Math.round((ev.loaded / ev.total) * maxPct)));
      onProgress?.({
        progress: pct,
        loadedBytes: ev.loaded,
        totalBytes: ev.total,
        speedBps: smoothSpeed,
        etaSec,
      });
    });

    xhr.onload = () => {
      if (rt.xhr === xhr) rt.xhr = null;
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        const err = new Error(`Cloud upload rejected (HTTP ${xhr.status}).`);
        err.statusCode = xhr.status;
        err.retryable = xhr.status >= 500 || xhr.status === 408 || xhr.status === 429;
        reject(err);
      }
    };

    xhr.onerror = () => {
      if (rt.xhr === xhr) rt.xhr = null;
      const err = new Error("Connection interrupted during upload.");
      err.retryable = true;
      reject(err);
    };

    xhr.ontimeout = () => {
      if (rt.xhr === xhr) rt.xhr = null;
      const err = new Error("Upload timed out. Check your connection.");
      err.retryable = true;
      reject(err);
    };

    xhr.onabort = () => {
      if (rt.xhr === xhr) rt.xhr = null;
      const err = new Error("Upload cancelled.");
      err.isCancelled = true;
      reject(err);
    };

    xhr.open("PUT", url);
    if (contentType) {
      xhr.setRequestHeader("Content-Type", contentType);
    }
    xhr.send(file);
  });
}

async function runWithTransientRetry(fn, { jobId, maxRetries = 2 } = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await fn(attempt);
    } catch (err) {
      const rt = jobRuntime.get(jobId);
      if (err?.isCancelled || rt?.aborted || !err?.retryable || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      updateJob(jobId, {
        statusText: `Reconnecting (attempt ${attempt + 1}/${maxRetries + 1})…`,
      });
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }
}

export function subscribeUploads(listener) {
  listeners.add(listener);
  listener(jobs.map((j) => ({ ...j })));
  return () => listeners.delete(listener);
}

export function getUploadJobs() {
  return jobs.map((j) => ({ ...j }));
}

export function dismissUploadJob(jobId) {
  const idx = jobs.findIndex((j) => j.id === jobId);
  if (idx !== -1) {
    const job = jobs[idx];
    if (job.thumbPreviewUrl && job.ownsThumbPreviewUrl) {
      try { URL.revokeObjectURL(job.thumbPreviewUrl); } catch (_) {}
    }
    jobs.splice(idx, 1);
  }
  const rt = jobRuntime.get(jobId);
  if (rt?.dismissTimer) clearTimeout(rt.dismissTimer);
  jobRuntime.delete(jobId);
  emit();
}

export function cancelUploadJob(jobId) {
  const rt = jobRuntime.get(jobId);
  const job = jobs.find((j) => j.id === jobId);
  if (rt) {
    rt.aborted = true;
    if (rt.xhr) {
      try { rt.xhr.abort(); } catch (_) {}
      rt.xhr = null;
    }
    if (rt.dismissTimer) clearTimeout(rt.dismissTimer);
  }
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  if (job?.internalId && token) {
    abortSessionOnServer(job.internalId, token);
  }
  if (job?.startedAt) {
    trackEvent(job.kind === "story" ? "story_upload_cancel" : "creator_upload_cancel", {
      event_category: "creator",
      target_type: job.kind === "story" ? "story_upload" : "video_upload",
      duration_ms: Math.max(0, Date.now() - job.startedAt),
    });
  }
  dismissUploadJob(jobId);
  showToast("Upload cancelled", "info");
}

/**
 * Starts a Feed Post upload:
 * 1. Synchronously awaits server validation & presigned session creation (~120ms)
 * 2. Resolves immediately once accepted so the composer closes smoothly like Instagram/TikTok
 * 3. Streams bytes to R2, uploads cover thumbnail, and finalizes in the background
 */
export async function startPostUpload({
  file,
  thumbBlob = null,
  thumbCapturePromise = null,
  caption = "",
  isVip = false,
  duration = 0,
  user = null,
  targetUserId = null,
  studioEdits = null,
  overlayBlob = null,
  onSuccess = null,
  existingJobId = null,
}) {
  const token = localStorage.getItem("token");
  if (!token) {
    const err = new Error("You must be logged in to post.");
    err.isUserValidation = true;
    throw err;
  }
  if (!targetUserId && user && !user.email_verified && user.role !== "admin") {
    promptEmailVerification({ reason: "upload", email: user.email || "" });
    const err = new Error("Please verify your email address before uploading.");
    err.isUserValidation = true;
    err.requiresEmailVerification = true;
    throw err;
  }

  let resolvedThumbBlob = thumbBlob;
  if (!resolvedThumbBlob && thumbCapturePromise) {
    try {
      resolvedThumbBlob = await Promise.race([
        thumbCapturePromise,
        new Promise((r) => setTimeout(() => r(null), 900)),
      ]);
    } catch {
      resolvedThumbBlob = null;
    }
  }

  const hasStudioEdits = Boolean(studioEdits || overlayBlob);
  const presignedRes = await fetch(`${APP_CONFIG.apiUrl}/api/creator/presigned-url`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      filename: file.name,
      filetype: file.type || "video/mp4",
      fileSize: file.size,
      ...(resolvedThumbBlob?.size ? { thumbSize: resolvedThumbBlob.size } : {}),
      ...(overlayBlob?.size ? { has_overlay: true, overlaySize: overlayBlob.size } : {}),
      ...(hasStudioEdits ? { has_studio_edits: true } : {}),
      category: isVip ? "premium" : "community",
      is_premium: isVip,
      ...(targetUserId ? { target_user_id: targetUserId } : {}),
    }),
  });

  const preData = await presignedRes.json().catch(() => ({}));
  if (!presignedRes.ok) {
    if (preData.requires_email_verification) {
      promptEmailVerification({ reason: "upload", email: preData.email || user?.email || "" });
    }
    const err = new Error(preData.error || "Failed to initialize cloud upload.");
    if (presignedRes.status >= 400 && presignedRes.status < 500) err.isUserValidation = true;
    err.statusCode = presignedRes.status;
    throw err;
  }

  const {
    videoUploadUrl,
    thumbUploadUrl,
    overlayUploadUrl,
    internalId,
    safeCategory,
    r2Key,
    sourceKey,
    thumbKey,
    overlayKey,
    mimeType,
    sourceMimeType,
  } = preData;

  const jobId = existingJobId || `up_${++jobSeq}_${Date.now()}`;
  const thumbPreviewUrl = resolvedThumbBlob ? URL.createObjectURL(resolvedThumbBlob) : null;
  const startedAt = Date.now();

  const jobRecord = {
    id: jobId,
    kind: "post",
    internalId,
    status: "uploading", // uploading | processing | success | error
    statusText: "Uploading video…",
    progress: 2,
    loadedBytes: 0,
    totalBytes: file.size,
    speedBps: 0,
    etaSec: null,
    isVip: Boolean(isVip),
    caption: caption.trim(),
    thumbPreviewUrl,
    ownsThumbPreviewUrl: Boolean(thumbPreviewUrl),
    startedAt,
    error: null,
    result: null,
  };

  if (existingJobId) {
    updateJob(existingJobId, jobRecord);
  } else {
    jobs.unshift(jobRecord);
    emit();
  }

  jobRuntime.set(jobId, {
    xhr: null,
    aborted: false,
    dismissTimer: null,
    payload: {
      kind: "post",
      file,
      thumbBlob: resolvedThumbBlob,
      caption,
      isVip,
      duration,
      user,
      targetUserId,
      studioEdits,
      overlayBlob,
      onSuccess,
    },
  });

  trackEvent("creator_upload_start", {
    event_category: "creator",
    target_type: "video_upload",
    target_id: isVip ? "premium" : "community",
    value_num: Math.max(1, Math.round(file.size / 1048576)),
  });

  // Fire-and-forget background pipeline so composer can close smoothly right away
  (async () => {
    try {
      const thumbUploadPromise = (async () => {
        let finalThumb = resolvedThumbBlob;
        if (!finalThumb && thumbCapturePromise) {
          try {
            finalThumb = await Promise.race([
              thumbCapturePromise,
              new Promise((r) => setTimeout(() => r(null), 2000)),
            ]);
          } catch {
            finalThumb = null;
          }
        }
        if (finalThumb && thumbUploadUrl) {
          await fetch(thumbUploadUrl, {
            method: "PUT",
            headers: { "Content-Type": "image/jpeg" },
            body: finalThumb,
          }).catch(() => {});
        }
      })();

      const overlayUploadPromise = (async () => {
        if (overlayBlob && overlayUploadUrl) {
          const ovRes = await fetch(overlayUploadUrl, {
            method: "PUT",
            headers: { "Content-Type": "image/png" },
            body: overlayBlob,
          });
          if (!ovRes.ok) {
            throw new Error("Could not upload studio text & sticker overlay.");
          }
        }
      })();

      await runWithTransientRetry(
        () =>
          uploadFileViaXhr({
            url: videoUploadUrl,
            file,
            contentType: sourceMimeType || mimeType || file.type || "video/mp4",
            jobId,
            maxPct: 88,
            onProgress: (p) => {
              updateJob(jobId, {
                ...p,
                status: p.progress >= 86 ? "processing" : "uploading",
                statusText: p.progress >= 86
                  ? (hasStudioEdits ? "Preparing studio render…" : "Finishing transfer…")
                  : "Uploading video…",
              });
            },
          }),
        { jobId, maxRetries: 2 }
      );

      await Promise.all([thumbUploadPromise, overlayUploadPromise]);

      const rt = jobRuntime.get(jobId);
      if (!rt || rt.aborted) return;

      updateJob(jobId, {
        status: "processing",
        progress: 93,
        statusText: hasStudioEdits ? "Applying studio edits…" : "Verifying & publishing…",
      });

      const completeRes = await fetch(`${APP_CONFIG.apiUrl}/api/creator/complete-upload`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          internalId,
          category: safeCategory,
          is_premium: isVip,
          duration,
          caption: caption.trim(),
          r2Key,
          thumbKey,
          ...(sourceKey ? { sourceKey } : {}),
          ...(overlayKey ? { overlayKey } : {}),
          ...(studioEdits ? { studio_edits: studioEdits } : {}),
          ...(targetUserId ? { target_user_id: targetUserId } : {}),
        }),
      });

      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok) {
        const regErr = new Error(completeErrMsg(completeData, "Could not publish video."));
        if (completeRes.status >= 400 && completeRes.status < 500) regErr.isUserValidation = true;
        throw regErr;
      }

      trackEvent("creator_upload_complete", {
        event_category: "creator",
        target_type: "video_upload",
        target_id: safeCategory || (isVip ? "premium" : "community"),
        duration_ms: Math.max(0, Date.now() - startedAt),
        value_num: Math.max(1, Math.round(file.size / 1048576)),
      });

      updateJob(jobId, {
        status: "success",
        progress: 100,
        statusText: isVip ? "VIP post is live!" : "Post is live!",
        result: completeData.video,
        error: null,
      });

      window.dispatchEvent(
        new CustomEvent("creatorPostCreated", {
          detail: { video: completeData.video, isVip: Boolean(isVip), targetUserId: targetUserId || null },
        })
      );
      if (typeof onSuccess === "function") {
        try { onSuccess(completeData.video); } catch (_) {}
      }

      scheduleAutoDismiss(jobId, 4800);
    } catch (err) {
      const rt = jobRuntime.get(jobId);
      if (err?.isCancelled || rt?.aborted) return;

      // Clean up abandoned R2 object if upload/verification failed
      abortSessionOnServer(internalId, token);

      const errMsg = err?.message || "Failed to publish post.";
      trackEvent("creator_upload_error", {
        event_category: "creator",
        target_type: "video_upload",
        target_id: isVip ? "premium" : "community",
        duration_ms: Math.max(0, Date.now() - startedAt),
        metadata: {
          message: errMsg.slice(0, 200),
          is_validation: Boolean(err?.isUserValidation),
        },
      });
      if (!err?.isUserValidation) {
        reportClientIssue("upload_error", {
          component: "uploadManager",
          target_type: "video_upload",
          message: errMsg,
          dedupMs: 8000,
          immediate: true,
        });
      }

      updateJob(jobId, {
        status: "error",
        statusText: "Upload failed",
        error: errMsg,
        canRetry: !err?.isUserValidation,
      });
    }
  })();

  return { accepted: true, jobId, internalId };
}

/**
 * Starts a 24h Story upload (video or photo) with immediate composer dismissal + background banner.
 */
export async function startStoryUpload({
  file,
  mediaType = "video",
  thumbBlob = null,
  thumbCapturePromise = null,
  duration = 6,
  soundTitle = "",
  caption = "",
  pinMode = "none",
  selectedHighlightId = null,
  newHighlightTitle = "",
  user = null,
  targetUserId = null,
  studioEdits = null,
  overlayBlob = null,
  renderPhotoToVideo = false,
  onSuccess = null,
  existingJobId = null,
}) {
  const token = localStorage.getItem("token");
  if (!token) {
    const err = new Error("Please sign in to share a Story.");
    err.isUserValidation = true;
    throw err;
  }
  if (!targetUserId && user && !user.email_verified && user.role !== "admin") {
    promptEmailVerification({ reason: "story", email: user.email || "" });
    const err = new Error("Please verify your email address before sharing a Story.");
    err.isUserValidation = true;
    err.requiresEmailVerification = true;
    throw err;
  }

  let resolvedThumbBlob = mediaType === "video" ? thumbBlob : null;
  if (mediaType === "video" && !resolvedThumbBlob && thumbCapturePromise) {
    try {
      resolvedThumbBlob = await Promise.race([
        thumbCapturePromise,
        new Promise((r) => setTimeout(() => r(null), 900)),
      ]);
    } catch {
      resolvedThumbBlob = null;
    }
  }

  const hasStudioEdits = Boolean(studioEdits || overlayBlob || renderPhotoToVideo);
  const preRes = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories/presigned-url`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      filename: file.name,
      filetype: file.type || (mediaType === "image" ? "image/jpeg" : "video/mp4"),
      fileSize: file.size,
      ...(resolvedThumbBlob?.size ? { thumbSize: resolvedThumbBlob.size } : {}),
      ...(overlayBlob?.size ? { has_overlay: true, overlaySize: overlayBlob.size } : {}),
      ...(hasStudioEdits ? { has_studio_edits: true } : {}),
      ...(renderPhotoToVideo ? { render_photo_to_video: true } : {}),
      media_type: mediaType,
      ...(targetUserId ? { target_user_id: targetUserId } : {}),
    }),
  });

  const preData = await preRes.json().catch(() => ({}));
  if (!preRes.ok) {
    if (preData.requires_email_verification) {
      promptEmailVerification({ reason: "story", email: preData.email || user?.email || "" });
    }
    const err = new Error(preData.error || "Failed to initialize story upload.");
    if (preRes.status >= 400 && preRes.status < 500) err.isUserValidation = true;
    err.statusCode = preRes.status;
    throw err;
  }

  const {
    internalId,
    r2Key,
    sourceKey,
    thumbKey,
    overlayKey,
    mediaUploadUrl,
    thumbUploadUrl,
    overlayUploadUrl,
    mimeType,
    sourceMimeType,
    mediaType: finalStoryMediaType,
  } = preData;
  const resolvedFinalMediaType = finalStoryMediaType || (renderPhotoToVideo ? "video" : mediaType);
  const jobId = existingJobId || `st_${++jobSeq}_${Date.now()}`;
  const thumbPreviewUrl =
    mediaType === "image"
      ? URL.createObjectURL(file)
      : resolvedThumbBlob
        ? URL.createObjectURL(resolvedThumbBlob)
        : null;
  const startedAt = Date.now();

  const jobRecord = {
    id: jobId,
    kind: "story",
    mediaType,
    internalId,
    status: "uploading",
    statusText: mediaType === "image" ? "Sharing photo story…" : "Sharing story…",
    progress: 4,
    loadedBytes: 0,
    totalBytes: file.size,
    speedBps: 0,
    etaSec: null,
    caption: caption.trim(),
    thumbPreviewUrl,
    ownsThumbPreviewUrl: Boolean(thumbPreviewUrl),
    startedAt,
    error: null,
    result: null,
  };

  if (existingJobId) {
    updateJob(existingJobId, jobRecord);
  } else {
    jobs.unshift(jobRecord);
    emit();
  }

  jobRuntime.set(jobId, {
    xhr: null,
    aborted: false,
    dismissTimer: null,
    payload: {
      kind: "story",
      file,
      mediaType,
      thumbBlob: resolvedThumbBlob,
      duration,
      soundTitle,
      caption,
      pinMode,
      selectedHighlightId,
      newHighlightTitle,
      user,
      targetUserId,
      studioEdits,
      overlayBlob,
      renderPhotoToVideo,
      onSuccess,
    },
  });

  (async () => {
    try {
      const thumbUploadPromise = (async () => {
        if (mediaType !== "video" || !thumbUploadUrl) return;
        let finalThumb = resolvedThumbBlob;
        if (!finalThumb && thumbCapturePromise) {
          try {
            finalThumb = await Promise.race([
              thumbCapturePromise,
              new Promise((r) => setTimeout(() => r(null), 1800)),
            ]);
          } catch {
            finalThumb = null;
          }
        }
        if (finalThumb) {
          await fetch(thumbUploadUrl, {
            method: "PUT",
            headers: { "Content-Type": "image/jpeg" },
            body: finalThumb,
          }).catch(() => {});
        }
      })();

      const overlayUploadPromise = (async () => {
        if (overlayBlob && overlayUploadUrl) {
          const ovRes = await fetch(overlayUploadUrl, {
            method: "PUT",
            headers: { "Content-Type": "image/png" },
            body: overlayBlob,
          });
          if (!ovRes.ok) {
            throw new Error("Could not upload studio text & sticker overlay.");
          }
        }
      })();

      await runWithTransientRetry(
        () =>
          uploadFileViaXhr({
            url: mediaUploadUrl,
            file,
            contentType: sourceMimeType || mimeType || file.type || "application/octet-stream",
            jobId,
            maxPct: 88,
            onProgress: (p) => {
              updateJob(jobId, {
                ...p,
                status: p.progress >= 86 ? "processing" : "uploading",
                statusText: p.progress >= 86
                  ? (hasStudioEdits ? "Rendering story studio…" : "Finishing story…")
                  : "Sharing story…",
              });
            },
          }),
        { jobId, maxRetries: 2 }
      );

      await Promise.all([thumbUploadPromise, overlayUploadPromise]);

      const rt = jobRuntime.get(jobId);
      if (!rt || rt.aborted) return;

      updateJob(jobId, {
        status: "processing",
        progress: 93,
        statusText: hasStudioEdits ? "Applying studio edits…" : "Verifying story…",
      });

      const completeRes = await fetch(`${APP_CONFIG.apiUrl}/api/creator/stories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          internalId,
          r2Key,
          thumbKey,
          ...(sourceKey ? { sourceKey } : {}),
          ...(overlayKey ? { overlayKey } : {}),
          ...(renderPhotoToVideo ? { source_kind: "image" } : {}),
          ...(studioEdits ? { studio_edits: studioEdits } : {}),
          media_type: resolvedFinalMediaType,
          duration,
          sound_title: soundTitle.trim(),
          caption: caption.trim(),
          ...(pinMode === "existing" && selectedHighlightId ? { highlight_id: selectedHighlightId } : {}),
          ...(pinMode === "new" && newHighlightTitle.trim() ? { new_highlight_title: newHighlightTitle.trim() } : {}),
          ...(targetUserId ? { target_user_id: targetUserId } : {}),
        }),
      });

      const completeData = await completeRes.json().catch(() => ({}));
      if (!completeRes.ok) {
        const compErr = new Error(completeErrMsg(completeData, "Could not publish story."));
        if (completeRes.status >= 400 && completeRes.status < 500) compErr.isUserValidation = true;
        throw compErr;
      }

      updateJob(jobId, {
        status: "success",
        progress: 100,
        statusText: completeData.highlight
          ? `Live & pinned to "${completeData.highlight.title}"`
          : "Your 24h story is live!",
        result: completeData,
        error: null,
      });

      window.dispatchEvent(
        new CustomEvent("storiesUpdated", {
          detail: {
            action: "created",
            story: completeData.story,
            username: user?.username,
          },
        })
      );
      if (completeData.highlight) {
        window.dispatchEvent(
          new CustomEvent("highlightsUpdated", {
            detail: {
              action: "updated",
              highlight: completeData.highlight,
              username: user?.username,
            },
          })
        );
      }

      if (typeof onSuccess === "function") {
        try { onSuccess(completeData); } catch (_) {}
      }

      scheduleAutoDismiss(jobId, 4500);
    } catch (err) {
      const rt = jobRuntime.get(jobId);
      if (err?.isCancelled || rt?.aborted) return;

      abortSessionOnServer(internalId, token);

      const errMsg = err?.message || "Failed to publish story.";
      if (!err?.isUserValidation) {
        reportClientIssue("upload_error", {
          component: "uploadManager",
          target_type: "story_upload",
          message: errMsg,
          dedupMs: 8000,
          immediate: true,
        });
      }

      updateJob(jobId, {
        status: "error",
        statusText: "Story upload failed",
        error: errMsg,
        canRetry: !err?.isUserValidation,
      });
    }
  })();

  return { accepted: true, jobId, internalId };
}

export async function retryUploadJob(jobId) {
  const rt = jobRuntime.get(jobId);
  if (!rt?.payload) {
    dismissUploadJob(jobId);
    return;
  }
  const p = rt.payload;
  try {
    if (p.kind === "story") {
      await startStoryUpload({ ...p, existingJobId: jobId });
    } else {
      await startPostUpload({ ...p, existingJobId: jobId });
    }
  } catch (err) {
    updateJob(jobId, {
      status: "error",
      statusText: "Retry failed",
      error: err?.message || "Could not restart upload.",
    });
  }
}

function completeErrMsg(data, fallback) {
  return (data && typeof data.error === "string" && data.error.trim()) ? data.error.trim() : fallback;
}
