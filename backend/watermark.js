import fs from "fs";
import path from "path";
import { promisify } from "util";
import { exec } from "child_process";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { r2, R2_BUCKET_NAME, generateDownloadUrl, verifyR2ObjectExists } from "./r2.js";
import axios from "axios";

const execAsync = promisify(exec);
const activeWatermarkJobs = new Map();

/**
 * Generates or retrieves a watermarked version of a catalog video for user download.
 * Caches the watermarked MP4 in Cloudflare R2 ('watermarked/...') so subsequent downloads
 * are served with zero-delay CDN presigned URLs.
 *
 * @param {object} video - Video record from database
 * @param {string} safeFilename - Attachment download filename
 * @param {function} signWorkerUrlHelper - Helper to sign Telegram worker URLs
 * @returns {Promise<string|null>} Presigned download URL for the watermarked video
 */
export async function getWatermarkedDownloadUrl(video, safeFilename, signWorkerUrlHelper) {
  let wmKey = null;
  let rawSourceUrl = null;

  if (video.cloudflare_id && video.cloudflare_id !== "none") {
    if (video.cloudflare_id.startsWith("r2:")) {
      const cleanKey = video.cloudflare_id.replace("r2:", "");
      wmKey = `watermarked/${cleanKey}`;
      rawSourceUrl = await generateDownloadUrl(video.cloudflare_id, safeFilename);
    } else {
      const cleanId = video.cloudflare_id.split('?')[0];
      wmKey = `watermarked/stream_${video.message_id || video.id}.mp4`;
      rawSourceUrl = `https://videodelivery.net/${cleanId}/downloads/default.mp4`;
    }
  } else if (video.file_id && video.file_id !== "none") {
    wmKey = `watermarked/tg_${video.message_id || video.id}.mp4`;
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

  if (!rawSourceUrl || !wmKey) {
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
    } catch (e) {
      // In-flight job failed; fall through to retry
    }
  }

  // 3. Process video via FFmpeg and upload to R2
  const jobPromise = (async () => {
    const tmpOut = path.join("/tmp", `wm_dl_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`);
    try {
      console.log(`💧 [WATERMARK-DOWNLOAD] Processing watermark for video ${video.id || video.message_id}...`);
      const startTime = Date.now();

      // Drawtext filter: naijahomemade.com in bottom-left with semi-transparent background box
      const vfString = "drawtext=text='naijahomemade.com':fontcolor=white:fontsize=24:x=10:y=h-th-10:box=1:boxcolor=black@0.4:boxborderw=5";
      const ffmpegCmd = `ffmpeg -i "${rawSourceUrl}" -vf "${vfString}" -c:v libx264 -preset ultrafast -crf 23 -c:a copy -movflags +faststart "${tmpOut}" -y`;

      await execAsync(ffmpegCmd, { timeout: 180000 });

      if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        throw new Error("Watermarked output file is empty or was not created");
      }

      const elapsedMs = Date.now() - startTime;
      const fileSize = fs.statSync(tmpOut).size;
      console.log(`✅ [WATERMARK-DOWNLOAD] Encoded in ${elapsedMs}ms (${fileSize} bytes). Uploading to R2: ${wmKey}...`);

      const fileStream = fs.createReadStream(tmpOut);
      await r2.send(new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: wmKey,
        Body: fileStream,
        ContentType: "video/mp4",
      }));

      console.log(`🚀 [WATERMARK-DOWNLOAD] Successfully stored watermarked copy in R2: ${wmKey}`);
      return await generateDownloadUrl(`r2:${wmKey}`, safeFilename);
    } finally {
      if (fs.existsSync(tmpOut)) {
        try { fs.unlinkSync(tmpOut); } catch (e) {}
      }
      activeWatermarkJobs.delete(wmKey);
    }
  })();

  activeWatermarkJobs.set(wmKey, jobPromise);
  return await jobPromise;
}
