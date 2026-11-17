import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, PutBucketCorsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { promisify } from "util";
import { exec } from "child_process";
import "dotenv/config";

const execPromise = promisify(exec);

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
 * Uploads an image file (avatar, banner, KYC document/selfie) to Cloudflare R2.
 * @param {string} filePath - Local path to the uploaded image file
 * @param {string} folder - Folder prefix (e.g. 'profiles', 'kyc')
 * @param {string} originalName - Original filename to preserve extension
 * @returns {Promise<{ r2Key: string, staticUrl: string }>}
 */
export async function uploadImageToR2(filePath, folder = "profiles", originalName = "image.jpg") {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Upload file not found: ${filePath}`);
  }

  const safeFolder = (folder || "profiles").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "profiles";
  const extension = path.extname(originalName).replace(".", "").toLowerCase() || "jpg";
  if (!ALLOWED_IMAGE_EXTENSIONS.includes(extension)) {
    throw new Error(`Unsupported image format: .${extension}. Allowed formats: ${ALLOWED_IMAGE_EXTENSIONS.join(", ").toUpperCase()}`);
  }

  // 🛡️ SECURITY: Cryptographically secure unguessable random tokens
  const entropyToken = safeFolder === "kyc" 
    ? crypto.randomBytes(32).toString("hex") 
    : `${Date.now()}_${crypto.randomBytes(16).toString("hex")}`;
  const r2Key = `${safeFolder}/${entropyToken}.${extension}`;
  const mimeType = getMimeType(extension);

  const fileBuffer = fs.readFileSync(filePath);
  await r2.send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: r2Key,
    Body: fileBuffer,
    ContentType: mimeType,
    CacheControl: "public, max-age=31536000, immutable",
  }));

  const apiBaseUrl = (process.env.API_BASE_URL || "https://naijahomemade.com").replace(/\/+$/, "");
  const directUrl = safeFolder === "avatars" ? `${apiBaseUrl}/${r2Key}` : `${R2_PUBLIC_DOMAIN}/${r2Key}`;

  return {
    r2Key,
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
  const videoUploadUrl = await getSignedUrl(r2, videoCommand, { expiresIn: 7200 });

  // Thumbnail presigned PUT URL (valid for 2 hours)
  const thumbCommand = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: thumbKey,
    ContentType: "image/jpeg",
    CacheControl: "public, max-age=31536000, immutable"
  });
  const thumbUploadUrl = await getSignedUrl(r2, thumbCommand, { expiresIn: 7200 });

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
    const signedUrl = await getSignedUrl(r2, command, { expiresIn: 1800 });
    return signedUrl;
  } catch (err) {
    console.warn(`[R2 DOWNLOAD SIGN ERROR] ${cleanKey}:`, err.message);
    const publicDomain = process.env.R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com";
    return `${publicDomain}/${cleanKey}`;
  }
}
