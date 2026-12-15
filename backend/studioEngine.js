/* =======================================================
   Backend: Media Studio Engine Client (Audio + FFmpeg Render)
   File: backend/studioEngine.js
======================================================= */
import axios from "axios";

const CATALOG_CACHE_TTL_MS = 3 * 60 * 1000;
let cachedCatalog = { loadedAt: 0, tracks: [] };
let catalogInFlight = null;

function getStudioEngineConfig() {
  const baseUrl = (process.env.PYTHON_SERVICE_URL || "").replace(/\/+$/, "");
  const apiKey = process.env.WATERMARK_API_KEY || process.env.API_UPLOAD_KEY || "";
  return { baseUrl, apiKey };
}

/**
 * Checks whether a studio edits payload actually modifies the media
 * (so raw unedited videos stay on the zero-overhead fast path).
 */
export function hasMeaningfulStudioEdits(edits, { hasOverlay = false, isPhotoToVideo = false } = {}) {
  if (isPhotoToVideo || hasOverlay) return true;
  if (!edits || typeof edits !== "object") return false;

  const trimStart = Number(edits.trimStart || 0);
  const trimEnd = edits.trimEnd !== null && edits.trimEnd !== undefined ? Number(edits.trimEnd) : null;
  const srcDuration = Number(edits.sourceDuration || 0);
  if (trimStart > 0.15) return true;
  if (trimEnd !== null && Number.isFinite(trimEnd) && srcDuration > 0 && trimEnd < srcDuration - 0.2) return true;

  const speed = Number(edits.speed || 1);
  if (Number.isFinite(speed) && Math.abs(speed - 1) >= 0.04) return true;

  const rotate = Number(edits.rotate || 0) % 360;
  if (rotate !== 0) return true;
  if (edits.flipH) return true;

  const aspect = String(edits.aspect || "original").trim().toLowerCase();
  if (aspect && aspect !== "original") return true;

  const preset = String(edits.filterPreset || "none").trim().toLowerCase();
  if (preset && preset !== "none") return true;

  const adj = edits.adjustments;
  if (adj && typeof adj === "object") {
    if (
      Math.abs(Number(adj.brightness || 0)) >= 2 ||
      Math.abs(Number(adj.contrast || 0)) >= 2 ||
      Math.abs(Number(adj.saturation || 0)) >= 2 ||
      Math.abs(Number(adj.warmth || 0)) >= 2 ||
      Math.abs(Number(adj.vignette || 0)) >= 2
    ) {
      return true;
    }
  }

  const audio = edits.audio;
  if (audio && typeof audio === "object") {
    if (audio.trackId && String(audio.trackId).trim()) return true;
    if (audio.muteOriginal) return true;
    if (audio.originalVolume !== undefined && Math.abs(Number(audio.originalVolume) - 1) >= 0.05) return true;
  }

  if (Array.isArray(edits.captions) && edits.captions.some((c) => c && String(c.text || "").trim())) {
    return true;
  }

  return false;
}

/**
 * Fetches and caches the Afrobeat music catalog from engine.naijahomemade.com.
 */
export async function fetchStudioAudioCatalog({ q = "", limit = 60, offset = 0 } = {}) {
  const { baseUrl } = getStudioEngineConfig();
  if (!baseUrl) {
    return { total: 0, tracks: [] };
  }

  const now = Date.now();
  if (!cachedCatalog.tracks.length || now - cachedCatalog.loadedAt > CATALOG_CACHE_TTL_MS) {
    if (!catalogInFlight) {
      catalogInFlight = (async () => {
        try {
          // Fetch full catalog in chunks of 200 (currently ~485 tracks) so searching is instant in-memory
          const all = [];
          let curOffset = 0;
          let total = 1;
          while (curOffset < total && curOffset < 1200) {
            const resp = await axios.get(`${baseUrl}/api/studio/audio/catalog`, {
              params: { limit: 200, offset: curOffset },
              timeout: 10000,
            });
            const data = resp.data || {};
            const batch = Array.isArray(data.tracks) ? data.tracks : [];
            total = Number(data.total || batch.length);
            all.push(...batch);
            if (batch.length < 200) break;
            curOffset += batch.length;
          }
          cachedCatalog = { loadedAt: Date.now(), tracks: all };
        } catch (err) {
          console.warn("⚠️ [STUDIO-AUDIO] Catalog fetch error:", err.message);
        } finally {
          catalogInFlight = null;
        }
        return cachedCatalog.tracks;
      })();
    }
    await catalogInFlight;
  }

  const query = String(q || "").trim().toLowerCase();
  const filtered = query
    ? cachedCatalog.tracks.filter((t) => {
        const hay = `${t.title || ""} ${t.artist || ""} ${t.genre || ""}`.toLowerCase();
        return query.split(/\s+/).every((tok) => hay.includes(tok));
      })
    : cachedCatalog.tracks;

  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));
  return {
    total: filtered.length,
    offset: safeOffset,
    limit: safeLimit,
    tracks: filtered.slice(safeOffset, safeOffset + safeLimit),
  };
}

/**
 * Streams an Afrobeat MP3 from the engine server to the client with full HTTP Range support.
 */
export async function proxyStudioAudioStream(trackId, req, res) {
  const { baseUrl } = getStudioEngineConfig();
  if (!baseUrl) {
    return res.status(503).json({ error: "Studio audio service is not configured." });
  }
  const cleanId = String(trackId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  if (!cleanId) {
    return res.status(400).json({ error: "Invalid audio track ID." });
  }

  const headers = {};
  if (req.headers.range) {
    headers.Range = req.headers.range;
  }

  const upstream = await axios.get(`${baseUrl}/api/studio/audio/stream/${encodeURIComponent(cleanId)}`, {
    headers,
    responseType: "stream",
    timeout: 20000,
    validateStatus: (s) => s >= 200 && s < 500,
  });

  if (upstream.status >= 400) {
    upstream.data?.destroy?.();
    return res.status(upstream.status).json({ error: "Audio track unavailable." });
  }

  res.status(upstream.status);
  const forwardHeaders = ["content-type", "content-length", "content-range", "accept-ranges", "cache-control"];
  for (const h of forwardHeaders) {
    if (upstream.headers[h]) {
      res.setHeader(h, upstream.headers[h]);
    }
  }
  if (!upstream.headers["content-type"]) {
    res.setHeader("Content-Type", "audio/mpeg");
  }
  if (!upstream.headers["accept-ranges"]) {
    res.setHeader("Accept-Ranges", "bytes");
  }

  upstream.data.on("error", () => {
    if (!res.headersSent) res.status(502).end();
    else res.end();
  });
  req.on("close", () => {
    upstream.data?.destroy?.();
  });
  upstream.data.pipe(res);
}

/**
 * Dispatches a media studio render job to engine.naijahomemade.com (/api/studio/render).
 */
export async function callEngineStudioRender({
  sourceR2Key,
  outputR2Key,
  thumbR2Key = null,
  overlayR2Key = null,
  sourceKind = "video",
  edits = {},
}) {
  const { baseUrl, apiKey } = getStudioEngineConfig();
  if (!baseUrl || !apiKey) {
    throw new Error("Media studio engine is not configured.");
  }

  const response = await axios.post(
    `${baseUrl}/api/studio/render`,
    {
      source_r2_key: sourceR2Key,
      output_r2_key: outputR2Key,
      thumb_r2_key: thumbR2Key || null,
      overlay_r2_key: overlayR2Key || null,
      source_kind: sourceKind === "image" ? "image" : "video",
      edits: edits || {},
    },
    {
      headers: {
        "Content-Type": "application/json",
        "X-Watermark-Key": apiKey,
      },
      timeout: 240000,
    }
  );

  if (!response.data?.success) {
    throw new Error(response.data?.detail || response.data?.error || "Studio render failed");
  }
  return response.data;
}
