import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import { exec } from "child_process";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { r2, R2_BUCKET_NAME, generateDownloadUrl, verifyR2ObjectExists } from "./r2.js";
import axios from "axios";

const execAsync = promisify(exec);
const activeWatermarkJobs = new Map();
const LOCAL_WATERMARK_TMP_DIR = fs.existsSync("/var/tmp")
  ? "/var/tmp/nhm_watermarks"
  : path.join(os.tmpdir(), "nhm_watermarks");
const DEFAULT_FONT_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
let localFallbackQueue = Promise.resolve();

function cleanupStaleLocalTempFiles(maxAgeMs = 15 * 60 * 1000) {
  try {
    fs.mkdirSync(LOCAL_WATERMARK_TMP_DIR, { recursive: true });
    const now = Date.now();
    for (const file of fs.readdirSync(LOCAL_WATERMARK_TMP_DIR)) {
      const fullPath = path.join(LOCAL_WATERMARK_TMP_DIR, file);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && now - stat.mtimeMs > maxAgeMs) {
          fs.unlinkSync(fullPath);
        }
      } catch (_) {}
    }
  } catch (_) {}
}

cleanupStaleLocalTempFiles();

function getEngineConfig() {
  const baseUrl = (process.env.PYTHON_SERVICE_URL || "").replace(/\/+$/, "");
  const apiKey = process.env.WATERMARK_API_KEY || process.env.API_UPLOAD_KEY || "";
  return { baseUrl, apiKey };
}

async function resolveWatermarkTarget(video, safeFilename, signWorkerUrlHelper, resolveUrls = true) {
  let wmKey = null;
  let r2SourceKey = null;
  let rawSourceUrl = null;

  if (video.cloudflare_id && video.cloudflare_id !== "none") {
    if (video.cloudflare_id.startsWith("r2:")) {
      const cleanKey = video.cloudflare_id.replace("r2:", "");
      wmKey = `watermarked/${cleanKey}`;
      r2SourceKey = cleanKey;
      if (resolveUrls) {
        rawSourceUrl = await generateDownloadUrl(video.cloudflare_id, safeFilename);
      }
    } else {
      const cleanId = video.cloudflare_id.split("?")[0];
      wmKey = `watermarked/stream_${video.message_id || video.id}.mp4`;
      rawSourceUrl = `https://videodelivery.net/${cleanId}/downloads/default.mp4`;
    }
  } else if (video.file_id && video.file_id !== "none") {
    wmKey = `watermarked/tg_${video.message_id || video.id}.mp4`;
    if (resolveUrls) {
      try {
        const TELEGRAM_API = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;
        const tgRes = await axios.get(`${TELEGRAM_API}/getFile`, {
          params: { file_id: video.file_id },
          timeout: 5000
        });
        if (tgRes.data?.result?.file_path) {
          const filePath = tgRes.data.result.file_path;
          if (signWorkerUrlHelper) {
            const { exp, sig } = signWorkerUrlHelper(filePath);
            rawSourceUrl = `${process.env.WORKER_BASE_URL}/?file_path=${encodeURIComponent(filePath)}&exp=${exp}&sig=${sig}`;
          } else {
            rawSourceUrl = `https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${filePath}`;
          }
        }
      } catch (tgErr) {
        console.warn("[WATERMARK-DOWNLOAD] Telegram getFile error:", tgErr.message);
      }
    }
  }

  return { wmKey, r2SourceKey, rawSourceUrl };
}

async function runLocalFallbackWatermark(rawSourceUrl, wmKey, safeFilename) {
  cleanupStaleLocalTempFiles();
  fs.mkdirSync(LOCAL_WATERMARK_TMP_DIR, { recursive: true });
  const tmpOut = path.join(LOCAL_WATERMARK_TMP_DIR, `wm_dl_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`);

  try {
    console.log(`💧 [WATERMARK-FALLBACK] Processing local watermark on disk (${LOCAL_WATERMARK_TMP_DIR}) for ${wmKey}...`);
    const startTime = Date.now();
    const fontPrefix = fs.existsSync(DEFAULT_FONT_PATH) ? `fontfile=${DEFAULT_FONT_PATH}:` : "";
    const vfString = `${fontPrefix}text='naijahomemade.com':fontcolor=white:fontsize=24:x=10:y=h-th-10:box=1:boxcolor=black@0.45:boxborderw=6`;
    const baseCmd = `ffmpeg -y -i "${rawSourceUrl}" -map 0:v:0 -map 0:a? -vf "drawtext=${vfString}" -c:v libx264 -preset ultrafast -crf 23 -pix_fmt yuv420p -movflags +faststart`;

    try {
      await execAsync(`${baseCmd} -c:a copy "${tmpOut}"`, { timeout: 180000 });
    } catch (_) {
      if (fs.existsSync(tmpOut)) {
        try { fs.unlinkSync(tmpOut); } catch (__) {}
      }
      await execAsync(`${baseCmd} -c:a aac -b:a 128k "${tmpOut}"`, { timeout: 180000 });
    }

    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size <= 1000) {
      throw new Error("Watermarked output file is empty or was not created");
    }

    const elapsedMs = Date.now() - startTime;
    const fileSize = fs.statSync(tmpOut).size;
    console.log(`✅ [WATERMARK-FALLBACK] Encoded in ${elapsedMs}ms (${fileSize} bytes). Uploading to R2: ${wmKey}...`);

    const fileStream = fs.createReadStream(tmpOut);
    await r2.send(new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: wmKey,
      Body: fileStream,
      ContentType: "video/mp4"
    }));

    return await generateDownloadUrl(`r2:${wmKey}`, safeFilename);
  } finally {
    if (fs.existsSync(tmpOut)) {
      try { fs.unlinkSync(tmpOut); } catch (_) {}
    }
  }
}

/**
 * Generates or retrieves a watermarked version of a catalog video for user download.
 * Checks R2 cache first, delegates encoding to the Python engine server on cache miss,
 * and stores the result in R2 ('watermarked/...') for instant future CDN downloads.
 *
 * @param {object} video - Video record from database
 * @param {string} safeFilename - Attachment download filename
 * @param {function} signWorkerUrlHelper - Helper to sign Telegram worker URLs
 * @returns {Promise<string|null>} Presigned download URL for the watermarked video
 */
export async function getWatermarkedDownloadUrl(video, safeFilename, signWorkerUrlHelper) {
  const { wmKey, r2SourceKey, rawSourceUrl } = await resolveWatermarkTarget(video, safeFilename, signWorkerUrlHelper, true);
  if (!wmKey || (!r2SourceKey && !rawSourceUrl)) {
    return null;
  }

  // 1. Check if watermarked version already exists in R2
  try {
    const cached = await verifyR2ObjectExists(wmKey);
    if (cached.exists && cached.contentLength > 1000) {
      console.log(`⚡ [WATERMARK-DOWNLOAD] Instant cache hit for ${wmKey}`);
      return await generateDownloadUrl(`r2:${wmKey}`, safeFilename);
    }
  } catch (checkErr) {
    console.warn("[WATERMARK-DOWNLOAD] Cache check notice:", checkErr.message);
  }

  // 2. Prevent concurrent duplicate watermarking jobs for the same video
  if (activeWatermarkJobs.has(wmKey)) {
    console.log(`⏳ [WATERMARK-DOWNLOAD] Attaching to in-flight watermark job for ${wmKey}`);
    try {
      return await activeWatermarkJobs.get(wmKey);
    } catch (_) {
      // In-flight job failed; fall through to retry
    }
  }

  // 3. Offload FFmpeg encoding to Python Engine Server (with disk-backed single-lane fallback)
  const jobPromise = (async () => {
    try {
      const { baseUrl, apiKey } = getEngineConfig();
      if (baseUrl) {
        try {
          console.log(`💧 [WATERMARK-DOWNLOAD] Offloading watermark to engine server for ${wmKey}...`);
          const engineRes = await axios.post(
            `${baseUrl}/api/watermark/process`,
            {
              wm_key: wmKey,
              r2_source_key: r2SourceKey,
              source_url: r2SourceKey ? null : rawSourceUrl,
              watermark_text: "naijahomemade.com"
            },
            {
              timeout: 150000,
              headers: apiKey ? { "X-Watermark-Key": apiKey } : {}
            }
          );

          if (engineRes.data?.success) {
            console.log(`🚀 [WATERMARK-DOWNLOAD] Engine ready (${engineRes.data.elapsed_ms ?? 0}ms): ${wmKey}`);
            return await generateDownloadUrl(`r2:${wmKey}`, safeFilename);
          }
        } catch (engineErr) {
          console.warn(
            `⚠️ [WATERMARK-DOWNLOAD] Engine offload failed for ${wmKey} (${engineErr.response?.status || engineErr.message}), attempting disk-backed local fallback`
          );
        }
      }

      if (!rawSourceUrl) {
        throw new Error("No raw source URL available for local watermark fallback");
      }

      const nextTask = localFallbackQueue.then(() =>
        runLocalFallbackWatermark(rawSourceUrl, wmKey, safeFilename)
      );
      localFallbackQueue = nextTask.catch(() => {});
      return await nextTask;
    } finally {
      activeWatermarkJobs.delete(wmKey);
    }
  })();

  activeWatermarkJobs.set(wmKey, jobPromise);
  return await jobPromise;
}

/**
 * Fires a non-blocking pre-watermark request to the Python engine server right after video upload.
 * Disabled by default (ENABLE_PREWATERMARK !== "true") to avoid doubling Cloudflare R2 storage for
 * videos before any user downloads them; watermarks are generated on-demand during download instead.
 */
export function queueBackgroundPrewatermark(video) {
  if (process.env.ENABLE_PREWATERMARK !== "true") return;
  const { baseUrl, apiKey } = getEngineConfig();
  if (!baseUrl || !video) return;

  setImmediate(async () => {
    try {
      const { wmKey, r2SourceKey, rawSourceUrl } = await resolveWatermarkTarget(video, "video.mp4", null, false);
      if (!wmKey || (!r2SourceKey && !rawSourceUrl)) return;

      await axios.post(
        `${baseUrl}/api/watermark/prewarm`,
        {
          wm_key: wmKey,
          r2_source_key: r2SourceKey,
          source_url: r2SourceKey ? null : rawSourceUrl,
          watermark_text: "naijahomemade.com"
        },
        {
          timeout: 8000,
          headers: apiKey ? { "X-Watermark-Key": apiKey } : {}
        }
      );
    } catch (_) {}
  });
}
