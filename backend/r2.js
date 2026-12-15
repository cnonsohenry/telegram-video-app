import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, PutBucketCorsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { promisify } from "util";
import { exec, execFile } from "child_process";
import os from "os";
import "dotenv/config";

const execPromise = promisify(exec);
const execFilePromise = promisify(execFile);
const pendingThumbGenerations = new Map();
const failedThumbGenerations = new Map();
const THUMB_FAIL_CACHE_TTL_MS = 30 * 60 * 1000;
const pendingCodecNormalizations = new Map();
let mediaJobQueueTail = Promise.resolve();

function getMediaScratchDir() {
  const diskDir = "/var/tmp/nhm_media";
  try {
    if (!fs.existsSync(diskDir)) {
      fs.mkdirSync(diskDir, { recursive: true });
    }
    return diskDir;
  } catch {
    return os.tmpdir();
  }
}

function enqueueMediaJob(fn) {
  const run = mediaJobQueueTail.then(fn, fn);
  mediaJobQueueTail = run.catch(() => {});
  return run;
}

export const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "videos-bucket";
export const R2_PUBLIC_DOMAIN = process.env.R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com";
export const R2_ENDPOINT = process.env.R2_ENDPOINT;

export const r2 = new S3Client({
  region: "auto",
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const CLOCK_SYNC_TTL_MS = 5 * 60 * 1000;
const CLOCK_SKEW_THRESHOLD_MS = 30 * 1000;
let clockOffsetMs = 0;
let lastClockSyncAt = 0;
let clockSyncInFlight = null;

/**
 * Probes Cloudflare edge UTC Date header (cached 5m, singleflight) and corrects
 * SigV4 signing timestamps whenever host clock drifts >30s (e.g. after VM pause/resume).
 */
async function syncR2ClockOffset() {
  const now = Date.now();
  if (lastClockSyncAt > 0 && now - lastClockSyncAt < CLOCK_SYNC_TTL_MS) {
    return clockOffsetMs;
  }
  if (clockSyncInFlight) return clockSyncInFlight;

  clockSyncInFlight = (async () => {
    const probeUrl = R2_PUBLIC_DOMAIN || "https://1.1.1.1";
    try {
      const res = await fetch(probeUrl, {
        method: "HEAD",
        signal: AbortSignal.timeout(4000),
      });
      const dateHeader = res.headers.get("date");
      if (dateHeader) {
        const edgeMs = Date.parse(dateHeader);
        if (Number.isFinite(edgeMs)) {
          const driftMs = edgeMs - Date.now();
          const nextOffset = Math.abs(driftMs) >= CLOCK_SKEW_THRESHOLD_MS ? driftMs : 0;
          if (nextOffset !== clockOffsetMs) {
            clockOffsetMs = nextOffset;
            r2.config.systemClockOffset = clockOffsetMs;
            if (clockOffsetMs !== 0) {
              console.warn(
                `⚠️ [R2 CLOCK] Host clock skew detected (${Math.round(clockOffsetMs / 1000)}s); applying SigV4 signing offset.`
              );
            }
          }
        }
      }
    } catch {
      // Keep previous offset if probe fails transiently
    } finally {
      lastClockSyncAt = Date.now();
      clockSyncInFlight = null;
    }
    return clockOffsetMs;
  })();

  return clockSyncInFlight;
}

syncR2ClockOffset().catch(() => {});

export async function signR2Url(command, expiresIn = 1800) {
  const offset = await syncR2ClockOffset();
  const options = offset !== 0
    ? { expiresIn, signingDate: new Date(Date.now() + offset) }
    : { expiresIn };
  return getSignedUrl(r2, command, options);
}

export const ALLOWED_VIDEO_EXTENSIONS = ["mp4", "mov", "webm", "m4v", "mkv"];
export const ALLOWED_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];
export const ALLOWED_VIDEO_MIMES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
  "video/x-matroska"
];

const getMimeType = (extension) => {
  const ext = extension.toLowerCase().replace(".", "");
  const mimeMap = {
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    m4v: "video/x-m4v",
    mkv: "video/x-matroska",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp"
  };
  return mimeMap[ext] || "video/mp4";
};

/**
 * Inspects file magic bytes to confirm actual JPEG, PNG, or WEBP binary signature.
 * Prevents renamed non-image payloads (HTML/SVG/scripts) from entering image or KYC storage.
 * @param {Buffer} buffer
 * @returns {{ valid: boolean, ext: string|null, mimeType: string|null }}
 */
export function inspectImageSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false, ext: null, mimeType: null };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, ext: "jpg", mimeType: "image/jpeg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, ext: "png", mimeType: "image/png" };
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { valid: true, ext: "webp", mimeType: "image/webp" };
  }
  return { valid: false, ext: null, mimeType: null };
}

/**
 * Inspects file magic bytes to confirm actual video container binary signature
 * (ISO BMFF MP4/MOV/M4V, Matroska/WebM EBML, or MPEG-TS).
 * Prevents renamed HTML/SVG/ZIP/PDF/EXE/script payloads from entering public R2 video storage.
 * @param {Buffer} buffer
 * @returns {{ valid: boolean, container: string|null }}
 */
export function inspectVideoSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false, container: null };
  }
  // Reject obvious text/markup/archive/executable headers immediately
  const head4 = buffer.subarray(0, 4).toString("ascii");
  if (
    head4.startsWith("<") ||
    head4 === "%PDF" ||
    head4 === "PK\x03\x04" ||
    head4 === "MZ\x90\x00" ||
    head4 === "\x7fELF"
  ) {
    return { valid: false, container: null };
  }
  // WebM / Matroska (MKV): EBML magic 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { valid: true, container: "ebml" };
  }
  // ISO BMFF (MP4 / MOV / M4V / 3GP): 4-byte size + known top-level box type at offset 4..8
  const boxType = buffer.subarray(4, 8).toString("ascii");
  if (["ftyp", "moov", "mdat", "free", "skip", "wide", "pnot"].includes(boxType)) {
    return { valid: true, container: "isobmff" };
  }
  // AVI / RIFF
  if (head4 === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "AVI ") {
    return { valid: true, container: "avi" };
  }
  // MPEG-TS (0x47 sync byte every 188 bytes)
  if (
    buffer.length >= 377 &&
    buffer[0] === 0x47 &&
    buffer[188] === 0x47 &&
    buffer[376] === 0x47
  ) {
    return { valid: true, container: "mpegts" };
  }
  return { valid: false, container: null };
}

/**
 * Verifies an R2 object's existence, byte bounds, real binary magic bytes, and (for videos)
 * ffprobe stream/duration validity. Deletes invalid objects automatically when requested.
 */
export async function verifyR2MediaPayload(
  r2Key,
  {
    expectedKind = "video", // "video" | "image"
    minBytes = 1024,
    maxBytes = 500 * 1024 * 1024,
    minDuration = 1,
    maxDuration = 3600,
    probeVideo = true,
  } = {}
) {
  const head = await verifyR2ObjectExists(r2Key);
  if (!head.exists) {
    return { ok: false, statusCode: 400, reason: "missing", error: "Uploaded file could not be verified in cloud storage. Please try uploading again." };
  }
  if (head.contentLength < minBytes) {
    return { ok: false, statusCode: 400, reason: "too_small", contentLength: head.contentLength, error: "Uploaded file is empty or corrupted." };
  }
  if (head.contentLength > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, statusCode: 400, reason: "too_large", contentLength: head.contentLength, error: `Uploaded file exceeds the maximum allowed ${maxMb}MB limit.` };
  }

  let signedUrl = null;
  let headerBuffer = null;
  try {
    signedUrl = await signR2Url(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: r2Key }), 600);
    const rangeEnd = expectedKind === "image" ? 8191 : 65535;
    const rangeRes = await fetch(signedUrl, {
      headers: { Range: `bytes=0-${rangeEnd}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!rangeRes.ok) {
      return { ok: false, statusCode: 400, reason: "range_read_failed", contentLength: head.contentLength, error: "Could not inspect uploaded file integrity." };
    }
    headerBuffer = Buffer.from(await rangeRes.arrayBuffer());
  } catch (err) {
    return { ok: false, statusCode: 400, reason: "range_read_error", contentLength: head.contentLength, error: "Failed to verify uploaded media file." };
  }

  if (expectedKind === "image") {
    const sig = inspectImageSignature(headerBuffer);
    if (!sig.valid) {
      return {
        ok: false,
        statusCode: 400,
        reason: "invalid_image_signature",
        contentLength: head.contentLength,
        error: "Uploaded file is not a valid JPG, PNG, or WEBP image.",
      };
    }
    return {
      ok: true,
      contentLength: head.contentLength,
      contentType: sig.mimeType,
      detectedExt: sig.ext,
      headerBuffer,
    };
  }

  const vidSig = inspectVideoSignature(headerBuffer);
  if (!vidSig.valid) {
    return {
      ok: false,
      statusCode: 400,
      reason: "invalid_video_signature",
      contentLength: head.contentLength,
      error: "Uploaded file is not a valid MP4, MOV, WebM, M4V, or MKV video.",
    };
  }

  if (!probeVideo) {
    return {
      ok: true,
      contentLength: head.contentLength,
      contentType: head.contentType,
      container: vidSig.container,
      headerBuffer,
    };
  }

  let probe;
  try {
    probe = await probeVideoStreamInfo(signedUrl, {
      headerBuffer,
      originalName: r2Key,
      checkBitstream: false,
      threads: 1,
    });
  } catch (probeErr) {
    return {
      ok: false,
      statusCode: 400,
      reason: "ffprobe_failed",
      contentLength: head.contentLength,
      error: "Uploaded video could not be decoded. Please upload a valid playable video.",
    };
  }

  if (!probe || !probe.valid) {
    return {
      ok: false,
      statusCode: 400,
      reason: probe?.reason || "no_video_stream",
      contentLength: head.contentLength,
      error: "Uploaded file does not contain a valid video stream.",
    };
  }

  const probedDuration = Number(probe.duration || 0);
  if (probedDuration > 0 && probedDuration < minDuration) {
    return {
      ok: false,
      statusCode: 400,
      reason: "duration_too_short",
      duration: probedDuration,
      contentLength: head.contentLength,
      error: `Video is too short (minimum duration is ${minDuration} second${minDuration === 1 ? "" : "s"}).`,
    };
  }
  if (probedDuration > maxDuration) {
    const label = maxDuration <= 120 ? `${maxDuration} seconds` : `${Math.round(maxDuration / 60)} minutes`;
    return {
      ok: false,
      statusCode: 400,
      reason: "duration_too_long",
      duration: probedDuration,
      contentLength: head.contentLength,
      error: `Video exceeds the maximum allowed duration of ${label}.`,
    };
  }

  return {
    ok: true,
    contentLength: head.contentLength,
    contentType: head.contentType,
    container: vidSig.container,
    duration: probedDuration,
    width: probe.width,
    height: probe.height,
    probe,
    headerBuffer,
  };
}

/**
 * Extracts a validated KYC hex filename from proxy paths or legacy R2 URLs.
 * Returns null if the URL does not point to an allowed KYC path/domain.
 * @param {string} rawUrl
 * @returns {string|null}
 */
export function extractKycFilename(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  const cleanUrl = rawUrl.trim();
  const extractFromPath = (pathname) => {
    const cleanPath = String(pathname || "").split("?")[0];
    if (!cleanPath.startsWith("/api/creator/kyc/media/") && !cleanPath.startsWith("/kyc/")) {
      return null;
    }
    const base = path.basename(cleanPath).trim();
    return /^[a-f0-9]+\.(jpg|jpeg|png|webp)$/i.test(base) ? base : null;
  };
  if (cleanUrl.startsWith("/api/creator/kyc/media/") || cleanUrl.startsWith("/kyc/")) {
    return extractFromPath(cleanUrl);
  }
  try {
    const parsed = new URL(cleanUrl);
    const allowedHosts = [
      "videos.naijahomemade.com",
      "bucket.naijahomemade.com",
      "naijahomemade.com"
    ];
    if (R2_PUBLIC_DOMAIN) {
      try {
        allowedHosts.push(new URL(R2_PUBLIC_DOMAIN).hostname);
      } catch (_) {}
    }
    const isAllowedHost = allowedHosts.includes(parsed.hostname) || parsed.hostname.endsWith(".r2.cloudflarestorage.com");
    if (!isAllowedHost) return null;
    return extractFromPath(parsed.pathname);
  } catch (_) {
    return null;
  }
}

/**
 * Normalizes any stored KYC URL (legacy R2 URL or proxy path) to the private proxy path.
 * @param {string|null} rawUrl
 * @returns {string|null}
 */
export function toKycProxyUrl(rawUrl) {
  const filename = extractKycFilename(rawUrl);
  return filename ? `/api/creator/kyc/media/${filename}` : null;
}

/**
 * Uploads an image file (avatar, banner, KYC document/selfie) to Cloudflare R2.
 * @param {string} filePath - Local path to the uploaded image file
 * @param {string} folder - Folder prefix (e.g. 'profiles', 'kyc')
 * @param {string} originalName - Original filename to preserve extension
 * @returns {Promise<{ r2Key: string, filename: string, sha256Hash: string, mimeType: string, sizeBytes: number, staticUrl: string, url: string }>}
 */
export async function uploadImageToR2(filePath, folder = "profiles", originalName = "image.jpg") {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Upload file not found: ${filePath}`);
  }

  const safeFolder = (folder || "profiles").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "profiles";
  const claimedExt = path.extname(originalName).replace(".", "").toLowerCase();
  if (claimedExt && !ALLOWED_IMAGE_EXTENSIONS.includes(claimedExt)) {
    throw new Error(`Unsupported image format: .${claimedExt}. Allowed formats: ${ALLOWED_IMAGE_EXTENSIONS.join(", ").toUpperCase()}`);
  }

  const fileBuffer = fs.readFileSync(filePath);
  const sig = inspectImageSignature(fileBuffer);
  if (!sig.valid) {
    throw new Error("Uploaded file is not a valid JPG, PNG, or WEBP image.");
  }

  const extension = sig.ext;
  const mimeType = sig.mimeType;
  const sha256Hash = crypto.createHash("sha256").update(fileBuffer).digest("hex");

  // 🛡️ SECURITY: Cryptographically secure unguessable random tokens
  const entropyToken = safeFolder === "kyc"
    ? crypto.randomBytes(32).toString("hex")
    : `${Date.now()}_${crypto.randomBytes(16).toString("hex")}`;
  const filename = `${entropyToken}.${extension}`;
  const r2Key = `${safeFolder}/${filename}`;

  await r2.send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: r2Key,
    Body: fileBuffer,
    ContentType: mimeType,
    CacheControl: safeFolder === "kyc" ? "private, no-store" : "public, max-age=31536000, immutable",
  }));

  const apiBaseUrl = (process.env.API_BASE_URL || "https://naijahomemade.com").replace(/\/+$/, "");
  let directUrl = `${R2_PUBLIC_DOMAIN}/${r2Key}`;
  if (safeFolder === "avatars") {
    directUrl = `${apiBaseUrl}/${r2Key}`;
  } else if (safeFolder === "kyc") {
    directUrl = `/api/creator/kyc/media/${filename}`;
  }

  return {
    r2Key,
    filename,
    sha256Hash,
    mimeType,
    sizeBytes: fileBuffer.length,
    staticUrl: directUrl,
    url: directUrl
  };
}

/**
 * Uploads a video file and generates its thumbnail, storing both in Cloudflare R2.
 * @param {string} filePath - Local path to the uploaded video file
 * @param {string} category - Category (e.g. 'premium', 'hotties', 'amateur', etc.)
 * @param {string} internalId - Unique message ID for the video
 * @param {string} originalName - Original filename to preserve extension
 * @returns {Promise<{ r2Key: string, cloudflareId: string, thumbKey: string, staticUrl: string }>}
 */
export async function uploadVideoToR2(filePath, category, internalId, originalName = "video.mp4") {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Upload file not found: ${filePath}`);
  }

  const safeCategory = (category || "community").toLowerCase().trim();
  const extension = path.extname(originalName).replace(".", "").toLowerCase() || "mp4";
  if (!ALLOWED_VIDEO_EXTENSIONS.includes(extension)) {
    throw new Error(`Unsupported video format: .${extension}. Allowed formats: ${ALLOWED_VIDEO_EXTENSIONS.join(", ")}`);
  }

  const r2Key = `${safeCategory}/${internalId}.${extension}`;
  const mimeType = getMimeType(extension);

  console.log(`🚀 [R2 UPLOAD] Uploading video to R2: ${r2Key} (${(fs.statSync(filePath).size / (1024 * 1024)).toFixed(2)} MB)`);

  // 1. Stream video file to Cloudflare R2
  const fileStream = fs.createReadStream(filePath);
  await r2.send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: r2Key,
    Body: fileStream,
    ContentType: mimeType,
  }));

  console.log(`✅ [R2 UPLOAD] Video uploaded successfully: ${r2Key}`);

  // 2. Generate and upload thumbnail to R2
  const thumbKey = `thumbs/internal_${internalId}.jpg`;
  const tempThumbPath = `${filePath}_thumb.jpg`;

  try {
    // Extract crisp 640px wide thumbnail at 1s timestamp
    await execPromise(`ffmpeg -i "${filePath}" -ss 00:00:01.000 -vframes 1 -vf scale=640:-1 -q:v 4 "${tempThumbPath}" -y`);
    
    if (fs.existsSync(tempThumbPath)) {
      const thumbBuffer = fs.readFileSync(tempThumbPath);
      await r2.send(new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: thumbKey,
        Body: thumbBuffer,
        ContentType: "image/jpeg",
      }));
      fs.unlinkSync(tempThumbPath);
      console.log(`🖼️ [R2 UPLOAD] Thumbnail saved to R2: ${thumbKey}`);
    }
  } catch (ffmpegErr) {
    console.warn(`⚠️ [R2 UPLOAD] FFmpeg thumbnail generation warning:`, ffmpegErr.message);
    if (fs.existsSync(tempThumbPath)) {
      try { fs.unlinkSync(tempThumbPath); } catch (e) {}
    }
  }

  return {
    r2Key,
    cloudflareId: `r2:${r2Key}`,
    thumbKey,
    staticUrl: `${R2_PUBLIC_DOMAIN}/${r2Key}`
  };
}

/**
 * Generates presigned PUT URLs for direct browser-to-R2 upload (video and thumbnail).
 * Completely bypasses the VPS middleman for 5x-10x faster uploads worldwide.
 * @param {string} category - Category (e.g. 'community', 'premium')
 * @param {string} originalName - Original filename to preserve extension
 * @param {boolean} isPremium - Whether this is VIP exclusive content
 * @returns {Promise<{ internalId, safeCategory, r2Key, thumbKey, videoUploadUrl, thumbUploadUrl, mimeType, staticUrl, thumbnailUrl }>}
 */
export async function generatePresignedUploadUrls(
  category = "community",
  originalName = "video.mp4",
  isPremium = false,
  {
    fileSize = null,
    thumbSize = null,
    overlaySize = null,
    includeOverlay = false,
    hasStudioEdits = false,
    expiresInSeconds = 900
  } = {}
) {
  const safeCategory = isPremium ? "premium" : (category || "community").toLowerCase().trim();
  const sourceExt = path.extname(originalName).replace(".", "").toLowerCase() || "mp4";
  if (!ALLOWED_VIDEO_EXTENSIONS.includes(sourceExt)) {
    throw new Error(`Unsupported video format: .${sourceExt}. Allowed formats: ${ALLOWED_VIDEO_EXTENSIONS.join(", ")}`);
  }

  const internalId = `${safeCategory}_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
  const finalExt = hasStudioEdits ? "mp4" : sourceExt;
  const r2Key = `${safeCategory}/${internalId}.${finalExt}`;
  const thumbKey = `thumbs/internal_${internalId}.jpg`;
  const sourceMimeType = getMimeType(sourceExt);
  const finalMimeType = hasStudioEdits ? "video/mp4" : sourceMimeType;
  const ttlSec = Math.max(300, Math.min(1800, Number(expiresInSeconds) || 900));

  // When studio edits are active, upload raw source to tmp/studio_src_* so FFmpeg renders cleanly into final .mp4 r2Key
  const uploadTargetKey = hasStudioEdits ? `tmp/studio_src_${internalId}.${sourceExt}` : r2Key;
  const videoPutParams = {
    Bucket: R2_BUCKET_NAME,
    Key: uploadTargetKey,
    ContentType: sourceMimeType,
    CacheControl: hasStudioEdits ? "private, max-age=3600" : "public, max-age=31536000, immutable"
  };
  if (Number.isInteger(fileSize) && fileSize > 0) {
    videoPutParams.ContentLength = fileSize;
  }
  const videoCommand = new PutObjectCommand(videoPutParams);
  const videoUploadUrl = await signR2Url(videoCommand, ttlSec);

  // Thumbnail presigned PUT URL (strictly JPEG, 15m TTL)
  const thumbPutParams = {
    Bucket: R2_BUCKET_NAME,
    Key: thumbKey,
    ContentType: "image/jpeg",
    CacheControl: "public, max-age=31536000, immutable"
  };
  if (Number.isInteger(thumbSize) && thumbSize > 0) {
    thumbPutParams.ContentLength = thumbSize;
  }
  const thumbCommand = new PutObjectCommand(thumbPutParams);
  const thumbUploadUrl = await signR2Url(thumbCommand, ttlSec);

  let overlayKey = null;
  let overlayUploadUrl = null;
  if (includeOverlay) {
    overlayKey = `tmp/studio_ov_${internalId}.png`;
    const overlayPutParams = {
      Bucket: R2_BUCKET_NAME,
      Key: overlayKey,
      ContentType: "image/png",
      CacheControl: "private, max-age=3600"
    };
    if (Number.isInteger(overlaySize) && overlaySize > 0) {
      overlayPutParams.ContentLength = overlaySize;
    }
    overlayUploadUrl = await signR2Url(new PutObjectCommand(overlayPutParams), ttlSec);
  }

  return {
    internalId,
    safeCategory,
    r2Key,
    sourceKey: hasStudioEdits ? uploadTargetKey : null,
    thumbKey,
    overlayKey,
    videoUploadUrl,
    thumbUploadUrl,
    overlayUploadUrl,
    mimeType: finalMimeType,
    sourceMimeType,
    expiresIn: ttlSec,
    expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString(),
    staticUrl: `${R2_PUBLIC_DOMAIN}/${r2Key}`,
    thumbnailUrl: `${R2_PUBLIC_DOMAIN}/${thumbKey}`
  };
}

/**
 * Generates presigned PUT URLs for direct browser-to-R2 upload of a 24h Story (video or image).
 * Keys live cleanly under stories/<username>/story_<ts>_<rand>.<ext> (+ thumbs/story_<internalId>.jpg for videos).
 */
export async function generateStoryPresignedUploadUrls({
  username = "creator",
  originalName = "story.mp4",
  mediaType = "video",
  mimeType: requestedMime = "",
  fileSize = null,
  thumbSize = null,
  overlaySize = null,
  includeOverlay = false,
  hasStudioEdits = false,
  renderPhotoToVideo = false,
  expiresInSeconds = 900
} = {}) {
  const safeUsername = String(username || "creator").trim().toLowerCase().replace(/[^a-z0-9_]/g, "") || "creator";
  const sourceIsImage = mediaType === "image" || renderPhotoToVideo;
  const finalMediaType = renderPhotoToVideo ? "video" : (mediaType === "image" ? "image" : "video");
  const sourceExt = path.extname(originalName || "").replace(".", "").toLowerCase()
    || (sourceIsImage ? "jpg" : "mp4");

  if (sourceIsImage) {
    if (!ALLOWED_IMAGE_EXTENSIONS.includes(sourceExt)) {
      throw new Error(`Unsupported story image format: .${sourceExt}. Allowed: ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}`);
    }
  } else {
    if (!ALLOWED_VIDEO_EXTENSIONS.includes(sourceExt)) {
      throw new Error(`Unsupported story video format: .${sourceExt}. Allowed: ${ALLOWED_VIDEO_EXTENSIONS.join(", ")}`);
    }
  }

  const internalId = `story_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
  const needsStudioStaging = Boolean(renderPhotoToVideo || (finalMediaType === "video" && hasStudioEdits));
  const finalExt = needsStudioStaging ? "mp4" : sourceExt;
  const r2Key = `stories/${safeUsername}/${internalId}.${finalExt}`;
  const sourceMime = sourceIsImage
    ? (requestedMime && ["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(requestedMime.toLowerCase())
        ? (requestedMime.toLowerCase() === "image/jpg" ? "image/jpeg" : requestedMime.toLowerCase())
        : getMimeType(sourceExt))
    : getMimeType(sourceExt);
  const resolvedMime = needsStudioStaging ? "video/mp4" : sourceMime;
  const ttlSec = Math.max(300, Math.min(1800, Number(expiresInSeconds) || 900));

  const uploadTargetKey = needsStudioStaging ? `tmp/studio_src_${internalId}.${sourceExt}` : r2Key;
  const mediaPutParams = {
    Bucket: R2_BUCKET_NAME,
    Key: uploadTargetKey,
    ContentType: sourceMime,
    CacheControl: needsStudioStaging ? "private, max-age=3600" : "public, max-age=31536000, immutable"
  };
  if (Number.isInteger(fileSize) && fileSize > 0) {
    mediaPutParams.ContentLength = fileSize;
  }
  const mediaCommand = new PutObjectCommand(mediaPutParams);
  const mediaUploadUrl = await signR2Url(mediaCommand, ttlSec);

  let thumbKey = null;
  let thumbUploadUrl = null;
  if (finalMediaType === "video") {
    thumbKey = `thumbs/story_${internalId}.jpg`;
    const thumbPutParams = {
      Bucket: R2_BUCKET_NAME,
      Key: thumbKey,
      ContentType: "image/jpeg",
      CacheControl: "public, max-age=31536000, immutable"
    };
    if (Number.isInteger(thumbSize) && thumbSize > 0) {
      thumbPutParams.ContentLength = thumbSize;
    }
    const thumbCommand = new PutObjectCommand(thumbPutParams);
    thumbUploadUrl = await signR2Url(thumbCommand, ttlSec);
  }

  let overlayKey = null;
  let overlayUploadUrl = null;
  if (includeOverlay) {
    overlayKey = `tmp/studio_ov_${internalId}.png`;
    const overlayPutParams = {
      Bucket: R2_BUCKET_NAME,
      Key: overlayKey,
      ContentType: "image/png",
      CacheControl: "private, max-age=3600"
    };
    if (Number.isInteger(overlaySize) && overlaySize > 0) {
      overlayPutParams.ContentLength = overlaySize;
    }
    overlayUploadUrl = await signR2Url(new PutObjectCommand(overlayPutParams), ttlSec);
  }

  const staticUrl = `${R2_PUBLIC_DOMAIN}/${r2Key}`;
  return {
    internalId,
    mediaType: finalMediaType,
    r2Key,
    sourceKey: needsStudioStaging ? uploadTargetKey : null,
    thumbKey,
    overlayKey,
    mediaUploadUrl,
    thumbUploadUrl,
    overlayUploadUrl,
    mimeType: resolvedMime,
    sourceMimeType: sourceMime,
    expiresIn: ttlSec,
    expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString(),
    staticUrl,
    thumbnailUrl: thumbKey ? `${R2_PUBLIC_DOMAIN}/${thumbKey}` : staticUrl
  };
}

/**
 * Verifies that an uploaded video object exists in Cloudflare R2 and meets size requirements.
 * Prevents phantom / ghost video records.
 * @param {string} r2Key - Object key in R2 (e.g. 'community/video_123.mp4')
 * @returns {Promise<{ exists: boolean, contentLength: number, contentType: string }>}
 */
export async function verifyR2ObjectExists(r2Key) {
  if (!r2Key) return { exists: false, contentLength: 0, contentType: "" };
  try {
    const head = await r2.send(new HeadObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: r2Key,
    }));
    return {
      exists: true,
      contentLength: head.ContentLength || 0,
      contentType: head.ContentType || "",
    };
  } catch (err) {
    if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) {
      return { exists: false, contentLength: 0, contentType: "" };
    }
    console.warn(`[R2 HEAD ERROR] Could not verify ${r2Key}:`, err.message);
    return { exists: false, contentLength: 0, contentType: "" };
  }
}

/**
 * Deletes a video file and its associated thumbnail from Cloudflare R2.
 * @param {string} cloudflareId - e.g. 'r2:premium/internal_123.mp4'
 * @param {string} messageId - e.g. 'premium_123'
 */
export async function deleteMediaFromR2(cloudflareId, messageId) {
  if (!cloudflareId || !cloudflareId.startsWith("r2:")) return;

  const r2Key = cloudflareId.replace("r2:", "");
  try {
    await r2.send(new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: r2Key,
    }));
    console.log(`🗑️ [R2 DELETE] Video deleted from R2: ${r2Key}`);
  } catch (err) {
    console.warn(`⚠️ [R2 DELETE] Could not delete video ${r2Key}:`, err.message);
  }

  // Also delete thumbnail
  if (messageId) {
    const thumbKey = `thumbs/internal_${messageId}.jpg`;
    try {
      await r2.send(new DeleteObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: thumbKey,
      }));
      console.log(`🗑️ [R2 DELETE] Thumbnail deleted from R2: ${thumbKey}`);
    } catch (err) {
      console.warn(`⚠️ [R2 DELETE] Could not delete thumbnail ${thumbKey}:`, err.message);
    }
  }
}

/**
 * Deletes an R2 object given either an R2 key or a public R2 URL.
 * Scoped strictly to recognized upload prefixes (stories, post videos, thumbnails) to avoid unintended deletions.
 */
export async function deleteR2ObjectByUrlOrKey(urlOrKey) {
  if (!urlOrKey || typeof urlOrKey !== "string") return false;
  let key = urlOrKey.trim();
  if (key.startsWith("http://") || key.startsWith("https://")) {
    try {
      const parsed = new URL(key);
      key = parsed.pathname.replace(/^\/+/, "");
    } catch (_) {
      return false;
    }
  }
  key = key.replace(/^r2:/, "").replace(/^\/+/, "");
  const allowedPrefixes = [
    "stories/",
    "thumbs/story_",
    "thumbs/internal_",
    "community/",
    "premium/",
  ];
  if (!allowedPrefixes.some((p) => key.startsWith(p))) return false;
  try {
    await r2.send(new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    }));
    return true;
  } catch (err) {
    console.warn(`⚠️ [R2 DELETE] Could not delete object ${key}:`, err.message);
    return false;
  }
}

/**
 * Generate a secure, presigned Cloudflare R2 download URL with attachment Content-Disposition
 * Only accessible to authenticated and email-verified users.
 */
export async function generateDownloadUrl(cloudflareId, filename = "video.mp4") {
  if (!cloudflareId) return null;
  const cleanKey = cloudflareId.replace("r2:", "");
  const safeFilename = filename.replace(/[^a-zA-Z0-9_\-\.]/g, "_");

  try {
    const command = new GetObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: cleanKey,
      ResponseContentDisposition: `attachment; filename="${safeFilename}"`
    });
    // Valid for 30 minutes (1800 seconds)
    const signedUrl = await signR2Url(command, 1800);
    return signedUrl;
  } catch (err) {
    console.warn(`[R2 DOWNLOAD SIGN ERROR] ${cleanKey}:`, err.message);
    const publicDomain = process.env.R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com";
    return `${publicDomain}/${cleanKey}`;
  }
}

const PUBLIC_MEDIA_FALLBACK_PREFIXES = [
  "baddies/",
  "hotties/",
  "knacks/",
  "amateurs/",
  "amateur/",
  "shots/",
  "college/",
  "community/",
  "creator_uploads/",
  "stories/",
  "videos/",
  "trends/",
];

const FALLBACK_VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv)$/i;
const FALLBACK_STORY_IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp)$/i;

/**
 * Normalizes and strictly validates a public R2 video or story media key/URL.
 * Explicitly blocks private buckets/prefixes (kyc/, kyc_documents/, dm/, database_backups/, etc.).
 * @param {string} urlOrKey
 * @param {{ allowPremium?: boolean }} [options]
 * @returns {string|null}
 */
export function extractPublicMediaFallbackKey(urlOrKey, { allowPremium = false } = {}) {
  if (!urlOrKey || typeof urlOrKey !== "string") return null;
  let key = urlOrKey.trim();
  if (!key) return null;

  if (key.startsWith("http://") || key.startsWith("https://")) {
    try {
      const parsed = new URL(key);
      const allowedHosts = new Set(["bucket.naijahomemade.com"]);
      if (R2_PUBLIC_DOMAIN) {
        try {
          allowedHosts.add(new URL(R2_PUBLIC_DOMAIN).hostname.toLowerCase());
        } catch {}
      }
      if (!allowedHosts.has(parsed.hostname.toLowerCase())) {
        return null;
      }
      key = decodeURIComponent(parsed.pathname || "");
    } catch {
      return null;
    }
  } else {
    key = key.replace(/^r2:/i, "").split(/[?#]/)[0];
  }

  key = key.replace(/^\/+/, "");
  if (!key || key.includes("..") || key.includes("\\") || /[\x00-\x1f\s]/.test(key)) {
    return null;
  }

  const lower = key.toLowerCase();
  const hasPublicPrefix = PUBLIC_MEDIA_FALLBACK_PREFIXES.some((prefix) => lower.startsWith(prefix));
  const hasPremiumPrefix = allowPremium && lower.startsWith("premium/");
  if (!hasPublicPrefix && !hasPremiumPrefix) {
    return null;
  }

  if (FALLBACK_VIDEO_EXT_RE.test(lower)) {
    return key;
  }
  if (lower.startsWith("stories/") && FALLBACK_STORY_IMAGE_EXT_RE.test(lower)) {
    return key;
  }
  return null;
}

/**
 * Generates a short-lived presigned R2 GetObject URL for inline playback recovery
 * when mobile browsers strip Referer headers and Cloudflare Hotlink Protection returns 403.
 * @param {string} urlOrKey
 * @param {{ allowPremium?: boolean }} [options]
 * @returns {Promise<string|null>}
 */
export async function getSignedMediaFallbackUrl(urlOrKey, { allowPremium = false } = {}) {
  const cleanKey = extractPublicMediaFallbackKey(urlOrKey, { allowPremium });
  if (!cleanKey) return null;

  try {
    const command = new GetObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: cleanKey,
    });
    return await signR2Url(command, 1800);
  } catch (err) {
    console.warn(`[R2 FALLBACK SIGN ERROR] ${cleanKey}:`, err.message);
    return null;
  }
}

/**
 * Extracts a single JPEG frame from a local path or URL using execFile (avoids shell filter quoting bugs).
 */
export async function extractThumbnailFromSource(
  sourcePathOrUrl,
  outThumbPath,
  { threads = 1, timeoutMs = 25000 } = {}
) {
  const runAt = async (seekSec) => {
    await execFilePromise(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        String(threads),
        "-ss",
        seekSec,
        "-i",
        sourcePathOrUrl,
        "-vframes",
        "1",
        "-vf",
        "scale='min(720,iw)':-2",
        "-q:v",
        "4",
        "-y",
        outThumbPath,
      ],
      { timeout: timeoutMs }
    );
  };

  try {
    await runAt("00:00:00.800");
  } catch {
    await runAt("00:00:00.000");
  }
}

/**
 * Ensures a JPEG thumbnail exists in R2 for an R2-stored video.
 * If missing, extracts a crisp frame via FFmpeg directly from a short-lived presigned R2 GET URL.
 */
export async function ensureVideoThumbnailInR2(r2VideoKey, thumbKey) {
  const cleanVideoKey = String(r2VideoKey || "").replace(/^r2:/i, "").replace(/^\/+/, "").trim();
  const cleanThumbKey = String(thumbKey || "").replace(/^\/+/, "").trim();
  if (!cleanVideoKey || !cleanThumbKey) return { ok: false };

  const existing = await verifyR2ObjectExists(cleanThumbKey);
  if (existing.exists && existing.contentLength > 200) {
    return { ok: true, existed: true, buffer: null };
  }

  const failedUntil = failedThumbGenerations.get(cleanThumbKey);
  if (failedUntil && Date.now() < failedUntil) {
    return { ok: false, cachedFailure: true };
  }

  if (pendingThumbGenerations.has(cleanThumbKey)) {
    return pendingThumbGenerations.get(cleanThumbKey);
  }

  const job = (async () => {
    const tmpOut = path.join(
      getMediaScratchDir(),
      `nhm_thumb_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.jpg`
    );
    try {
      const signedVideoUrl = await signR2Url(
        new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }),
        300
      );

      await extractThumbnailFromSource(signedVideoUrl, tmpOut, { threads: 1, timeoutMs: 25000 });

      if (!fs.existsSync(tmpOut)) {
        failedThumbGenerations.set(cleanThumbKey, Date.now() + THUMB_FAIL_CACHE_TTL_MS);
        return { ok: false };
      }
      const thumbBuffer = fs.readFileSync(tmpOut);
      if (!thumbBuffer || thumbBuffer.length < 200) {
        failedThumbGenerations.set(cleanThumbKey, Date.now() + THUMB_FAIL_CACHE_TTL_MS);
        return { ok: false };
      }

      await r2.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: cleanThumbKey,
          Body: thumbBuffer,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=31536000, immutable",
        })
      );
      failedThumbGenerations.delete(cleanThumbKey);
      return { ok: true, generated: true, buffer: thumbBuffer };
    } catch (err) {
      failedThumbGenerations.set(cleanThumbKey, Date.now() + THUMB_FAIL_CACHE_TTL_MS);
      console.warn(`[R2 THUMB REPAIR WARN] ${cleanVideoKey} -> ${cleanThumbKey}:`, err.message);
      return { ok: false, error: err.message };
    } finally {
      if (fs.existsSync(tmpOut)) {
        try {
          fs.unlinkSync(tmpOut);
        } catch {}
      }
      pendingThumbGenerations.delete(cleanThumbKey);
    }
  })();

  pendingThumbGenerations.set(cleanThumbKey, job);
  return job;
}

/**
 * Inspects top-level ISO BMFF (MP4/MOV) boxes in a header slice to determine if `moov`
 * appears before `mdat` (+faststart). Returns null for moovBeforeMdat if indeterminate.
 */
export function inspectMp4AtomOrder(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return { isIsoBmff: false, moovBeforeMdat: null, firstAtoms: [] };
  }
  const firstAtoms = [];
  let offset = 0;
  let sawFtyp = false;
  let moovIdx = -1;
  let mdatIdx = -1;

  while (offset + 8 <= buffer.length && firstAtoms.length < 16) {
    const size32 = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    if (!/^[\x20-\x7e]{4}$/.test(type)) break;

    let boxSize = size32;
    if (size32 === 1) {
      if (offset + 16 > buffer.length) break;
      const big = Number(buffer.readBigUInt64BE(offset + 8));
      boxSize = Number.isFinite(big) && big >= 16 ? big : 0;
    } else if (size32 === 0) {
      boxSize = buffer.length - offset;
    }

    if (type === "ftyp") sawFtyp = true;
    if (type === "moov" && moovIdx === -1) moovIdx = firstAtoms.length;
    if (type === "mdat" && mdatIdx === -1) mdatIdx = firstAtoms.length;
    firstAtoms.push(type);

    if (boxSize < 8) break;
    if (moovIdx !== -1 || mdatIdx !== -1) break;
    offset += boxSize;
  }

  let moovBeforeMdat = null;
  if (moovIdx !== -1 && (mdatIdx === -1 || moovIdx < mdatIdx)) {
    moovBeforeMdat = true;
  } else if (mdatIdx !== -1 && (moovIdx === -1 || mdatIdx < moovIdx)) {
    moovBeforeMdat = false;
  }

  return { isIsoBmff: sawFtyp, moovBeforeMdat, firstAtoms };
}

export async function probeBitstreamHealthy(sourcePathOrUrl, { threads = 1 } = {}) {
  try {
    await execFilePromise(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-xerror",
        "-threads",
        String(threads),
        "-t",
        "4",
        "-i",
        sourcePathOrUrl,
        "-f",
        "null",
        "-",
      ],
      { timeout: 20000 }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.stderr || err?.message || "decode_error" };
  }
}

/**
 * Probes a local video path or remote URL and determines compatibility + faststart status.
 * Rejects video-less/corrupt streams and flags mpegts, late moov, >1080p, H.264 L5+, >4.5Mbps, or broken bitstreams.
 */
export async function probeVideoStreamInfo(
  sourcePathOrUrl,
  { headerBuffer = null, originalName = "", checkBitstream = false, threads = 1 } = {}
) {
  const { stdout: probeOut } = await execFilePromise(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=format_name,duration,bit_rate,size:stream=index,codec_type,codec_name,profile,pix_fmt,width,height,level",
      "-of",
      "json",
      sourcePathOrUrl,
    ],
    { timeout: 25000 }
  );

  const probe = JSON.parse(probeOut || "{}");
  const format = probe.format || {};
  const streams = Array.isArray(probe.streams) ? probe.streams : [];
  const vStream = streams.find((s) => s.codec_type === "video");
  const aStream = streams.find((s) => s.codec_type === "audio");

  const width = Number(vStream?.width || 0);
  const height = Number(vStream?.height || 0);
  const duration = Number(format.duration || vStream?.duration || 0);
  if (!vStream || width <= 0 || height <= 0) {
    return { valid: false, reason: "no_video_stream", duration, width, height };
  }

  const formatName = String(format.format_name || "").toLowerCase();
  const sizeBytes = Number(format.size || 0);
  const bitRateBps = Number(format.bit_rate || 0) || (duration > 0 && sizeBytes > 0 ? Math.round((sizeBytes * 8) / duration) : 0);
  const mbps = bitRateBps > 0 ? bitRateBps / 1_000_000 : 0;

  const vCodec = String(vStream.codec_name || "").toLowerCase();
  const profile = String(vStream.profile || "");
  const pixFmt = String(vStream.pix_fmt || "").toLowerCase();
  const level = Number(vStream.level || 0);
  const aCodec = String(aStream?.codec_name || "").toLowerCase();

  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  const isMpegTs = formatName.includes("mpegts");
  const isMp4Format = (formatName.includes("mp4") || formatName.includes("mov")) && !isMpegTs;
  const targetName = originalName || sourcePathOrUrl;
  const isMp4Ext = /\.mp4($|\?)/i.test(targetName);

  const is10Bit = /high 10|422|444|main 10/i.test(profile) || /10le|10be/i.test(pixFmt);
  const isUniversalVideo =
    vCodec === "h264" &&
    (pixFmt === "yuv420p" || pixFmt === "yuvj420p") &&
    !is10Bit &&
    maxDim <= 1920 &&
    minDim <= 1080 &&
    (level <= 0 || level <= 42) &&
    mbps <= 4.5;
  const isUniversalAudio = !aStream || aCodec === "aac";

  let hdr = headerBuffer;
  if (!hdr && !/^https?:\/\//i.test(sourcePathOrUrl) && fs.existsSync(sourcePathOrUrl)) {
    const fd = fs.openSync(sourcePathOrUrl, "r");
    try {
      const buf = Buffer.alloc(65536);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      hdr = buf.subarray(0, bytesRead);
    } finally {
      fs.closeSync(fd);
    }
  }

  let hasFaststart = true;
  if (isMp4Format && hdr) {
    const atomInfo = inspectMp4AtomOrder(hdr);
    if (atomInfo.moovBeforeMdat === false) {
      hasFaststart = false;
    }
  }

  let action = "none";
  const reasons = [];
  if (!isUniversalVideo) {
    action = "transcode";
    if (vCodec !== "h264") reasons.push(`vcodec:${vCodec}`);
    if (pixFmt !== "yuv420p" && pixFmt !== "yuvj420p") reasons.push(`pix:${pixFmt}`);
    if (is10Bit) reasons.push("10bit");
    if (maxDim > 1920 || minDim > 1080) reasons.push(`res:${width}x${height}`);
    if (level > 42) reasons.push(`level:${level}`);
    if (mbps > 4.5) reasons.push(`mbps:${mbps.toFixed(1)}`);
  } else if (!isMp4Format || !isMp4Ext || !isUniversalAudio || !hasFaststart) {
    action = "remux";
    if (isMpegTs) reasons.push("mpegts_in_mp4");
    else if (!isMp4Format || !isMp4Ext) reasons.push(`container:${formatName}`);
    if (!isUniversalAudio) reasons.push(`acodec:${aCodec}`);
    if (!hasFaststart) reasons.push("late_moov");
  }

  if (checkBitstream && action !== "transcode") {
    const bitstream = await probeBitstreamHealthy(sourcePathOrUrl, { threads });
    if (!bitstream.ok) {
      action = "transcode";
      reasons.push("corrupt_bitstream");
    }
  }

  return {
    valid: true,
    action,
    reasons,
    formatName,
    duration,
    width,
    height,
    level,
    mbps,
    vCodec,
    aCodec,
    hasAudio: Boolean(aStream),
    isMpegTs,
    isUniversalVideo,
    isUniversalAudio,
    hasFaststart,
  };
}

/**
 * Validates and normalizes a local video file before uploading to R2.
 * Uses zero-quality-loss fast remux (-c:v copy +faststart) when possible, or caps
 * >1080p / High Level >=5.0 / high-bitrate / HEVC clips to mobile H.264 High@L4.1 yuv420p.
 */
export async function normalizeLocalVideoFile(
  inputPath,
  { originalName = "video.mp4", threads = 1, checkBitstream = true } = {}
) {
  let probe;
  try {
    probe = await probeVideoStreamInfo(inputPath, { originalName, checkBitstream, threads });
  } catch (err) {
    return { valid: false, reason: `ffprobe_failed:${err.message}` };
  }

  if (!probe.valid) {
    return { valid: false, reason: probe.reason, probe };
  }

  if (probe.action === "none") {
    return { valid: true, path: inputPath, transformed: false, action: "none", cleanupOutput: false, probe };
  }

  const tmpOut = path.join(
    getMediaScratchDir(),
    `nhm_norm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.mp4`
  );

  const runTranscode = async () => {
    const scaleFilter =
      "scale='if(gte(iw,ih),min(1920,iw),min(1080,iw))':'if(gte(iw,ih),min(1080,ih),min(1920,ih))':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p";
    await execFilePromise(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        String(threads),
        "-i",
        inputPath,
        "-map",
        "0:v:0",
        ...(probe.hasAudio ? ["-map", "0:a:0"] : []),
        "-vf",
        scaleFilter,
        "-c:v",
        "libx264",
        "-profile:v",
        "high",
        "-level:v",
        "4.1",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-maxrate",
        "2500k",
        "-bufsize",
        "5000k",
        "-g",
        "60",
        "-pix_fmt",
        "yuv420p",
        ...(probe.hasAudio ? ["-c:a", "aac", "-b:a", "128k", "-ac", "2"] : ["-an"]),
        "-movflags",
        "+faststart",
        "-y",
        tmpOut,
      ],
      { timeout: 240000 }
    );
  };

  try {
    if (probe.action === "remux") {
      try {
        const audioArgs = !probe.hasAudio
          ? ["-an"]
          : probe.isUniversalAudio
            ? (probe.isMpegTs ? ["-c:a", "copy", "-bsf:a", "aac_adtstoasc"] : ["-c:a", "copy"])
            : ["-c:a", "aac", "-b:a", "128k", "-ac", "2"];
        await execFilePromise(
          "ffmpeg",
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-threads",
            String(threads),
            "-i",
            inputPath,
            "-map",
            "0:v:0",
            ...(probe.hasAudio ? ["-map", "0:a:0"] : []),
            "-c:v",
            "copy",
            ...audioArgs,
            "-movflags",
            "+faststart",
            "-y",
            tmpOut,
          ],
          { timeout: 90000 }
        );
      } catch (remuxErr) {
        if (fs.existsSync(tmpOut)) {
          try { fs.unlinkSync(tmpOut); } catch {}
        }
        await runTranscode();
      }
    } else {
      await runTranscode();
    }

    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size < 1024) {
      if (fs.existsSync(tmpOut)) {
        try { fs.unlinkSync(tmpOut); } catch {}
      }
      return { valid: true, path: inputPath, transformed: false, action: "fallback_original", cleanupOutput: false, probe };
    }

    return {
      valid: true,
      path: tmpOut,
      transformed: true,
      action: probe.action,
      cleanupOutput: true,
      probe,
    };
  } catch (err) {
    if (fs.existsSync(tmpOut)) {
      try { fs.unlinkSync(tmpOut); } catch {}
    }
    return {
      valid: probe.isMpegTs ? false : true,
      path: inputPath,
      transformed: false,
      action: "error",
      error: err.message,
      cleanupOutput: false,
      probe,
    };
  }
}

/**
 * Probes an R2 video object and normalizes container (e.g. mpegts -> mp4), late moov atom (+faststart),
 * non-H.264 codecs (HEVC/10-bit), >1080p dimensions, High Level >=5.0, or excessive bitrates (>4.5Mbps).
 */
export async function normalizeVideoCodecForWebInR2({
  db = null,
  videoId = null,
  storyId = null,
  r2VideoKey,
  thumbKey = null,
  threads = 1,
  useQueue = true,
  checkBitstream = false,
  maxBytes = 250 * 1024 * 1024,
} = {}) {
  const cleanVideoKey = String(r2VideoKey || "").replace(/^r2:/i, "").replace(/^\/+/, "").trim();
  if (!cleanVideoKey) return { ok: false };
  if (pendingCodecNormalizations.has(cleanVideoKey)) {
    return pendingCodecNormalizations.get(cleanVideoKey);
  }

  const runJob = async () => {
    const scratchDir = getMediaScratchDir();
    const tmpIn = path.join(scratchDir, `nhm_in_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${path.extname(cleanVideoKey) || ".mp4"}`);
    let normOut = null;
    try {
      const head = await verifyR2ObjectExists(cleanVideoKey);
      if (!head.exists || head.contentLength <= 0 || head.contentLength > maxBytes) {
        return { ok: false, skipped: true, reason: !head.exists ? "missing" : "size_out_of_bounds" };
      }

      const signedUrl = await signR2Url(
        new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }),
        900
      );

      let headerBuffer = null;
      try {
        const rangeRes = await fetch(signedUrl, {
          headers: { Range: "bytes=0-65535" },
          signal: AbortSignal.timeout(8000),
        });
        if (rangeRes.ok) {
          headerBuffer = Buffer.from(await rangeRes.arrayBuffer());
        }
      } catch {}

      let probe;
      try {
        probe = await probeVideoStreamInfo(signedUrl, {
          headerBuffer,
          originalName: cleanVideoKey,
          checkBitstream,
          threads,
        });
      } catch (probeErr) {
        return { ok: false, corrupt: true, reason: `ffprobe_failed:${probeErr.message}` };
      }

      if (!probe.valid) {
        return { ok: false, corrupt: true, reason: probe.reason };
      }
      if (probe.action === "none") {
        return { ok: true, skipped: true, probe };
      }

      const obj = await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }));
      const inBytes = Buffer.from(await obj.Body.transformToByteArray());
      fs.writeFileSync(tmpIn, inBytes);

      normOut = await normalizeLocalVideoFile(tmpIn, {
        originalName: cleanVideoKey,
        threads,
        checkBitstream: true,
      });
      if (!normOut.valid || !normOut.transformed || !normOut.path) {
        return { ok: false, corrupt: !normOut.valid, reason: normOut.reason || normOut.error || "normalize_noop" };
      }

      const isMp4 = /\.mp4$/i.test(cleanVideoKey);
      const targetMp4Key = isMp4
        ? (/_h264_v(\d+)\.mp4$/i.test(cleanVideoKey)
          ? cleanVideoKey.replace(/_h264_v(\d+)\.mp4$/i, (_m, n) => `_h264_v${Number(n) + 1}.mp4`)
          : /_h264\.mp4$/i.test(cleanVideoKey)
            ? cleanVideoKey.replace(/_h264\.mp4$/i, "_h264_v2.mp4")
            : cleanVideoKey.replace(/\.mp4$/i, "_h264.mp4"))
        : cleanVideoKey.replace(/\.[^.]+$/i, ".mp4");

      const outStat = fs.statSync(normOut.path);
      const outStream = fs.createReadStream(normOut.path);
      await r2.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: targetMp4Key,
          Body: outStream,
          ContentLength: outStat.size,
          ContentType: "video/mp4",
          CacheControl: "public, max-age=31536000, immutable",
        })
      );

      if (db && videoId && targetMp4Key !== cleanVideoKey) {
        await db.query(
          "UPDATE videos SET cloudflare_id = $1 WHERE id = $2",
          [`r2:${targetMp4Key}`, videoId]
        );
        try {
          await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }));
        } catch {}
      } else if (db && storyId && targetMp4Key !== cleanVideoKey) {
        const nextUrl = `${R2_PUBLIC_DOMAIN}/${targetMp4Key}`;
        await db.query(
          "UPDATE creator_stories SET video_url = $1 WHERE id = $2",
          [nextUrl, storyId]
        );
        try {
          await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }));
        } catch {}
      }

      if (thumbKey) {
        failedThumbGenerations.delete(String(thumbKey).replace(/^\/+/, ""));
        await ensureVideoThumbnailInR2(targetMp4Key, thumbKey);
      }

      return {
        ok: true,
        normalized: true,
        action: normOut.action,
        reasons: probe.reasons,
        r2Key: targetMp4Key,
        transcoded: normOut.action === "transcode",
        duration: normOut.probe?.duration || probe.duration,
      };
    } catch (err) {
      console.warn(`[R2 CODEC NORMALIZE WARN] ${cleanVideoKey}:`, err.message);
      return { ok: false, error: err.message };
    } finally {
      if (normOut?.cleanupOutput && normOut.path && fs.existsSync(normOut.path)) {
        try { fs.unlinkSync(normOut.path); } catch {}
      }
      if (fs.existsSync(tmpIn)) {
        try { fs.unlinkSync(tmpIn); } catch {}
      }
      pendingCodecNormalizations.delete(cleanVideoKey);
    }
  };

  const job = useQueue ? enqueueMediaJob(runJob) : runJob();
  pendingCodecNormalizations.set(cleanVideoKey, job);
  return job;
}
