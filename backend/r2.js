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
const pendingCodecNormalizations = new Map();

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

async function signR2Url(command, expiresIn = 1800) {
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
export async function generatePresignedUploadUrls(category = "community", originalName = "video.mp4", isPremium = false) {
  const safeCategory = isPremium ? "premium" : (category || "community").toLowerCase().trim();
  const extension = path.extname(originalName).replace(".", "").toLowerCase() || "mp4";
  if (!ALLOWED_VIDEO_EXTENSIONS.includes(extension)) {
    throw new Error(`Unsupported video format: .${extension}. Allowed formats: ${ALLOWED_VIDEO_EXTENSIONS.join(", ")}`);
  }

  const internalId = `${safeCategory}_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
  const r2Key = `${safeCategory}/${internalId}.${extension}`;
  const thumbKey = `thumbs/internal_${internalId}.jpg`;
  const mimeType = getMimeType(extension);

  // Video presigned PUT URL (valid for 2 hours)
  const videoCommand = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: r2Key,
    ContentType: mimeType,
    CacheControl: "public, max-age=31536000, immutable"
  });
  const videoUploadUrl = await signR2Url(videoCommand, 7200);

  // Thumbnail presigned PUT URL (valid for 2 hours)
  const thumbCommand = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: thumbKey,
    ContentType: "image/jpeg",
    CacheControl: "public, max-age=31536000, immutable"
  });
  const thumbUploadUrl = await signR2Url(thumbCommand, 7200);

  return {
    internalId,
    safeCategory,
    r2Key,
    thumbKey,
    videoUploadUrl,
    thumbUploadUrl,
    mimeType,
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
  mimeType: requestedMime = ""
} = {}) {
  const safeUsername = String(username || "creator").trim().toLowerCase().replace(/[^a-z0-9_]/g, "") || "creator";
  const normalizedMediaType = mediaType === "image" ? "image" : "video";
  const extension = path.extname(originalName || "").replace(".", "").toLowerCase()
    || (normalizedMediaType === "image" ? "jpg" : "mp4");

  if (normalizedMediaType === "image") {
    if (!ALLOWED_IMAGE_EXTENSIONS.includes(extension)) {
      throw new Error(`Unsupported story image format: .${extension}. Allowed: ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}`);
    }
  } else {
    if (!ALLOWED_VIDEO_EXTENSIONS.includes(extension)) {
      throw new Error(`Unsupported story video format: .${extension}. Allowed: ${ALLOWED_VIDEO_EXTENSIONS.join(", ")}`);
    }
  }

  const internalId = `story_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
  const r2Key = `stories/${safeUsername}/${internalId}.${extension}`;
  const resolvedMime = normalizedMediaType === "image"
    ? (requestedMime && ["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(requestedMime.toLowerCase())
        ? (requestedMime.toLowerCase() === "image/jpg" ? "image/jpeg" : requestedMime.toLowerCase())
        : getMimeType(extension))
    : getMimeType(extension);

  const mediaCommand = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: r2Key,
    ContentType: resolvedMime,
    CacheControl: "public, max-age=31536000, immutable"
  });
  const mediaUploadUrl = await signR2Url(mediaCommand, 3600);

  let thumbKey = null;
  let thumbUploadUrl = null;
  if (normalizedMediaType === "video") {
    thumbKey = `thumbs/story_${internalId}.jpg`;
    const thumbCommand = new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: thumbKey,
      ContentType: "image/jpeg",
      CacheControl: "public, max-age=31536000, immutable"
    });
    thumbUploadUrl = await signR2Url(thumbCommand, 3600);
  }

  const staticUrl = `${R2_PUBLIC_DOMAIN}/${r2Key}`;
  return {
    internalId,
    mediaType: normalizedMediaType,
    r2Key,
    thumbKey,
    mediaUploadUrl,
    thumbUploadUrl,
    mimeType: resolvedMime,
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
 * Deletes an arbitrary R2 object given either an R2 key or a public R2 URL.
 * Only deletes keys within recognized story/thumb prefixes to avoid unintended deletions.
 */
export async function deleteR2ObjectByUrlOrKey(urlOrKey) {
  if (!urlOrKey || typeof urlOrKey !== "string") return;
  let key = urlOrKey.trim();
  if (key.startsWith("http://") || key.startsWith("https://")) {
    try {
      const parsed = new URL(key);
      key = parsed.pathname.replace(/^\/+/, "");
    } catch (_) {
      return;
    }
  }
  key = key.replace(/^r2:/, "").replace(/^\/+/, "");
  if (!key.startsWith("stories/") && !key.startsWith("thumbs/story_")) return;
  try {
    await r2.send(new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    }));
  } catch (err) {
    console.warn(`⚠️ [R2 DELETE] Could not delete story object ${key}:`, err.message);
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

  if (pendingThumbGenerations.has(cleanThumbKey)) {
    return pendingThumbGenerations.get(cleanThumbKey);
  }

  const job = (async () => {
    const tmpOut = path.join(
      os.tmpdir(),
      `nhm_thumb_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}.jpg`
    );
    try {
      const signedVideoUrl = await signR2Url(
        new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }),
        300
      );

      const extractFrameAt = async (seekSec) => {
        await execFilePromise(
          "ffmpeg",
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            seekSec,
            "-i",
            signedVideoUrl,
            "-vframes",
            "1",
            "-vf",
            "scale='min(720,iw)':-2",
            "-q:v",
            "4",
            "-y",
            tmpOut,
          ],
          { timeout: 25000 }
        );
      };

      try {
        await extractFrameAt("00:00:00.800");
      } catch {
        // Retry at t=0 for very short clips or edge timestamps
        await extractFrameAt("00:00:00.000");
      }

      if (!fs.existsSync(tmpOut)) return { ok: false };
      const thumbBuffer = fs.readFileSync(tmpOut);
      if (!thumbBuffer || thumbBuffer.length < 200) return { ok: false };

      await r2.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: cleanThumbKey,
          Body: thumbBuffer,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=31536000, immutable",
        })
      );
      return { ok: true, generated: true, buffer: thumbBuffer };
    } catch (err) {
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
 * Probes an uploaded web video and normalizes non-H.264 (e.g. iPhone HEVC/hvc1) or .mov clips
 * into universal H.264/AAC faststart MP4 in R2 so all mobile & desktop browsers decode frames properly.
 */
export async function normalizeVideoCodecForWebInR2({ db = null, videoId = null, r2VideoKey, thumbKey = null } = {}) {
  const cleanVideoKey = String(r2VideoKey || "").replace(/^r2:/i, "").replace(/^\/+/, "").trim();
  if (!cleanVideoKey) return { ok: false };
  if (pendingCodecNormalizations.has(cleanVideoKey)) {
    return pendingCodecNormalizations.get(cleanVideoKey);
  }

  const job = (async () => {
    const tmpIn = path.join(os.tmpdir(), `nhm_in_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}${path.extname(cleanVideoKey) || ".mp4"}`);
    const tmpOut = path.join(os.tmpdir(), `nhm_out_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}.mp4`);
    try {
      const head = await verifyR2ObjectExists(cleanVideoKey);
      if (!head.exists || head.contentLength <= 0 || head.contentLength > 150 * 1024 * 1024) {
        return { ok: false, skipped: true };
      }

      const signedUrl = await signR2Url(
        new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }),
        900
      );

      const { stdout: probeOut } = await execFilePromise(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format=format_name,duration:stream=index,codec_type,codec_name,codec_tag_string,pix_fmt",
          "-of",
          "json",
          signedUrl,
        ],
        { timeout: 20000 }
      );

      const probe = JSON.parse(probeOut || "{}");
      const streams = Array.isArray(probe.streams) ? probe.streams : [];
      const vStream = streams.find((s) => s.codec_type === "video");
      const aStream = streams.find((s) => s.codec_type === "audio");
      const vCodec = String(vStream?.codec_name || "").toLowerCase();
      const pixFmt = String(vStream?.pix_fmt || "").toLowerCase();
      const aCodec = String(aStream?.codec_name || "").toLowerCase();
      const isMp4 = /\.mp4$/i.test(cleanVideoKey);
      const isUniversalH264 = vCodec === "h264" && (pixFmt === "yuv420p" || pixFmt === "yuvj420p");
      const isUniversalAudio = !aStream || aCodec === "aac";

      if (isUniversalH264 && isUniversalAudio && isMp4) {
        return { ok: true, skipped: true };
      }

      const obj = await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: cleanVideoKey }));
      const inBytes = Buffer.from(await obj.Body.transformToByteArray());
      fs.writeFileSync(tmpIn, inBytes);

      const videoEncodeArgs = isUniversalH264
        ? ["-c:v", "copy"]
        : ["-vf", "format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p"];
      const audioEncodeArgs = aStream
        ? (aCodec === "aac" ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "128k"])
        : ["-an"];

      await execFilePromise(
        "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          tmpIn,
          "-map",
          "0:v:0",
          ...(aStream ? ["-map", "0:a:0"] : []),
          ...videoEncodeArgs,
          ...audioEncodeArgs,
          "-movflags",
          "+faststart",
          "-y",
          tmpOut,
        ],
        { timeout: 120000 }
      );

      if (!fs.existsSync(tmpOut)) return { ok: false };
      const outStat = fs.statSync(tmpOut);
      if (outStat.size < 1024) return { ok: false };

      const targetMp4Key = isMp4
        ? (cleanVideoKey.endsWith("_h264.mp4") ? cleanVideoKey : cleanVideoKey.replace(/\.mp4$/i, "_h264.mp4"))
        : cleanVideoKey.replace(/\.[^.]+$/i, ".mp4");

      const outStream = fs.createReadStream(tmpOut);
      await r2.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: targetMp4Key,
          Body: outStream,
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
      }

      if (thumbKey) {
        await ensureVideoThumbnailInR2(targetMp4Key, thumbKey);
      }

      return { ok: true, normalized: true, r2Key: targetMp4Key, transcoded: !isUniversalH264 };
    } catch (err) {
      console.warn(`[R2 CODEC NORMALIZE WARN] ${cleanVideoKey}:`, err.message);
      return { ok: false, error: err.message };
    } finally {
      for (const f of [tmpIn, tmpOut]) {
        if (fs.existsSync(f)) {
          try {
            fs.unlinkSync(f);
          } catch {}
        }
      }
      pendingCodecNormalizations.delete(cleanVideoKey);
    }
  })();

  pendingCodecNormalizations.set(cleanVideoKey, job);
  return job;
}
