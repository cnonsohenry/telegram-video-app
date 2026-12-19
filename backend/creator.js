/* =======================================================
   Backend: Creator Routes & Creator Monetization
   File: backend/creator.js
======================================================= */
import express from "express";
import fs from "fs";
import path from "path";
import multer from "multer";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { execFile } from "child_process";
import { promisify } from "util";
import pool from "./db.js";

const execFilePromise = promisify(execFile);
import { authenticateToken, requireEmailVerified, resolveEffectiveTargetUser, JWT_SECRET } from "./auth.js";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { 
  r2,
  R2_BUCKET_NAME,
  uploadVideoToR2, 
  uploadImageToR2,
  generatePresignedUploadUrls, 
  generateStoryPresignedUploadUrls,
  deleteMediaFromR2, 
  deleteR2ObjectByUrlOrKey,
  verifyR2ObjectExists,
  verifyR2MediaPayload,
  ensureVideoThumbnailInR2,
  normalizeVideoCodecForWebInR2,
  probeVideoStreamInfo,
  inspectImageSignature,
  inspectVideoSignature,
  extractKycFilename,
  toKycProxyUrl,
  ALLOWED_VIDEO_EXTENSIONS, 
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_VIDEO_MIMES, 
  R2_PUBLIC_DOMAIN 
} from "./r2.js";
import { syncTelegramCreatorProfile } from "./telegramCreatorSync.js";
import { purgeVideoAndInteractions } from "./admin.js";
import { isAiRefusal, sanitizeAiCaption } from "./sanitizer.js";
import { purgeAvatarCache } from "./avatarCache.js";
import { queueBackgroundPrewatermark } from "./watermark.js";
import axios from "axios";
import {
  hasMeaningfulStudioEdits,
  fetchStudioAudioCatalog,
  proxyStudioAudioStream,
  callEngineStudioRender
} from "./studioEngine.js";
import { createNotification, notifyFollowersOfNewDrop } from "./notifications.js";
import { resolveViewerIdentity, getUserAffinityProfile, invalidateForYouCacheForViewer, attachWatchStateToVideos } from "./personalization.js";
import { recordServerBehaviorEvent } from "./behaviorAnalytics.js";
import { STARS_PER_USD, isCreatorMonetizationEligible, validateCreatorSubscriptionPrice } from "./stars.js";

const router = express.Router();

let invalidateActiveStoriesCache = () => {};
export function setStoriesCacheInvalidator(fn) {
  if (typeof fn === "function") invalidateActiveStoriesCache = fn;
}

function mapStoryRow(s, { canAccessVideo = true, includeViewState = false, requiresAuth = false, requiresEmailVerification = false } = {}) {
  const mediaType = s.media_type === "image" ? "image" : "video";
  const mapped = {
    id: s.id,
    creator_id: s.creator_id,
    username: s.username,
    ...(s.display_name ? { display_name: s.display_name } : {}),
    ...(s.avatar_url ? { avatar_url: s.avatar_url } : {}),
    video_url: canAccessVideo ? s.video_url : null,
    thumbnail_url: s.thumbnail_url || (mediaType === "image" && canAccessVideo ? s.video_url : null),
    media_type: mediaType,
    caption: s.caption || "",
    duration: Number(s.duration || (mediaType === "image" ? 6.0 : 10.0)),
    sound_title: s.sound_title || "Original Sound",
    created_at: s.created_at,
    expires_at: s.expires_at,
    is_active: Boolean(s.is_active && (!s.expires_at || new Date(s.expires_at).getTime() > Date.now())),
    requires_auth: Boolean(requiresAuth)
  };
  if (requiresEmailVerification) mapped.requires_email_verification = true;
  if (includeViewState) mapped.has_viewed = canAccessVideo ? Boolean(s.has_viewed) : false;
  if (s.views_count !== undefined) mapped.views_count = Number(s.views_count || 0);
  if (s.is_archived !== undefined) mapped.is_archived = Boolean(s.is_archived);
  return mapped;
}

const MAX_POST_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_STORY_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_STORY_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const MIN_VIDEO_BYTES = 1024;
const MIN_IMAGE_BYTES = 512;
const MAX_PENDING_UPLOAD_SESSIONS = 3;
const MAX_MANUAL_HIGHLIGHTS_PER_CREATOR = 20;
const MAX_STORIES_PER_HIGHLIGHT = 25;

function isSafeInternalCoverUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const allowedHosts = new Set([
      "bucket.naijahomemade.com",
      "videos.naijahomemade.com",
      "naijahomemade.com",
      "www.naijahomemade.com"
    ]);
    if (R2_PUBLIC_DOMAIN) {
      try {
        allowedHosts.add(new URL(R2_PUBLIC_DOMAIN).hostname);
      } catch (_) {}
    }
    return allowedHosts.has(parsed.hostname);
  } catch (_) {
    return false;
  }
}

async function resolveStoryCreatorAndQuota(userId, dbClient = pool, { actorIsAdmin = false } = {}) {
  const userRes = await dbClient.query(
    `SELECT id, username, display_name, avatar_url, is_creator, role, is_verified, is_managed,
            COALESCE(is_userbot, FALSE) AS is_userbot,
            COALESCE(email_verified, FALSE) AS email_verified,
            COALESCE(is_banned, FALSE) AS is_banned, ban_reason
     FROM app_users WHERE id = $1`,
    [userId]
  );
  if (userRes.rows.length === 0) {
    const err = new Error("User account not found.");
    err.statusCode = 404;
    throw err;
  }
  const creator = userRes.rows[0];
  if (creator.is_banned) {
    const err = new Error(creator.ban_reason || "Your account has been suspended.");
    err.statusCode = 403;
    throw err;
  }
  const isCreatorAllowed = Boolean(
    actorIsAdmin ||
    creator.role === "admin" ||
    creator.is_managed ||
    creator.is_creator ||
    creator.role === "creator"
  );
  if (!isCreatorAllowed) {
    const err = new Error("Verified Creator status is required to publish 24h Stories & Highlights.");
    err.statusCode = 403;
    err.requires_creator = true;
    throw err;
  }

  if (!actorIsAdmin && creator.role !== "admin") {
    const [latestRes, dailyRes, sessRes] = await Promise.all([
      dbClient.query(
        `SELECT created_at FROM creator_stories WHERE creator_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [userId]
      ),
      dbClient.query(
        `SELECT COUNT(*)::int AS cnt FROM creator_stories WHERE creator_id = $1 AND created_at > NOW() - INTERVAL '24 hours'`,
        [userId]
      ),
      dbClient.query(
        `SELECT COUNT(*)::int AS completed_cnt, MAX(completed_at) AS last_completed
         FROM media_upload_sessions
         WHERE user_id = $1 AND kind = 'story' AND status = 'completed'
           AND completed_at > NOW() - INTERVAL '24 hours'`,
        [userId]
      ).catch(() => ({ rows: [{ completed_cnt: 0, last_completed: null }] }))
    ]);
    const lastStoryTs = Math.max(
      latestRes.rows[0]?.created_at ? new Date(latestRes.rows[0].created_at).getTime() : 0,
      sessRes.rows[0]?.last_completed ? new Date(sessRes.rows[0].last_completed).getTime() : 0
    );
    if (lastStoryTs > 0) {
      const elapsedSec = (Date.now() - lastStoryTs) / 1000;
      if (elapsedSec < 15) {
        const waitSec = Math.ceil(15 - elapsedSec);
        const err = new Error(`Please wait ${waitSec}s before publishing another story.`);
        err.statusCode = 429;
        err.retryAfterSec = waitSec;
        throw err;
      }
    }
    const dailyCount = Math.max(
      Number(dailyRes.rows[0]?.cnt || 0),
      Number(sessRes.rows[0]?.completed_cnt || 0)
    );
    const dailyCap = creator.is_managed ? 50 : 25;
    if (dailyCount >= dailyCap) {
      const err = new Error(`Daily story limit reached (${dailyCount}/${dailyCap} stories in 24h).`);
      err.statusCode = 429;
      throw err;
    }
  }

  return creator;
}

const kycUserKeyGenerator = (req) =>
  req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip || "0.0.0.0");

const imageUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyGenerator: kycUserKeyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many image upload attempts. Please wait a few minutes." }
});

const uploadPresignLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: kycUserKeyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many upload initializations. Please wait a few minutes before uploading again." }
});

const uploadCompleteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyGenerator: kycUserKeyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many publish attempts. Please wait a few minutes." }
});

const highlightMutateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: kycUserKeyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many highlight updates. Please slow down." }
});

const kycSubmitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: kycUserKeyGenerator,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many KYC verification attempts. Please try again later." }
});

/**
 * Enforces presigned-session abuse ceilings:
 * - Limits simultaneous active pending sessions per user (stops parallel presign bombing)
 * - Caps 24h issued presigns & 24h cumulative bytes (stops abandoned-R2 storage billing attacks)
 */
async function checkUploadSessionBudget(userId, creator, { kind = "post", requestedBytes = 0, actorIsAdmin = false } = {}) {
  if (actorIsAdmin || creator.role === "admin") return;

  const isVerified = Boolean(creator.is_verified || creator.is_managed);
  const maxPresigns24h = isVerified ? 60 : 18;
  const maxDailyBytes = isVerified ? 5 * 1024 * 1024 * 1024 : 1500 * 1024 * 1024;

  const statsRes = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending' AND expires_at > NOW())::int AS active_pending,
       COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS issued_24h,
       COALESCE(SUM(COALESCE(actual_bytes, expected_bytes)) FILTER (
         WHERE created_at > NOW() - INTERVAL '24 hours'
           AND status IN ('completed', 'pending')
       ), 0)::bigint AS bytes_24h
     FROM media_upload_sessions
     WHERE user_id = $1`,
    [userId]
  ).catch(() => ({ rows: [{ active_pending: 0, issued_24h: 0, bytes_24h: 0 }] }));

  const row = statsRes.rows[0] || {};
  const activePending = Number(row.active_pending || 0);
  const issued24h = Number(row.issued_24h || 0);
  const bytes24h = Number(row.bytes_24h || 0);

  if (activePending >= MAX_PENDING_UPLOAD_SESSIONS) {
    const err = new Error("You already have uploads in progress. Wait for them to finish or cancel an active upload first.");
    err.statusCode = 429;
    throw err;
  }
  if (issued24h >= maxPresigns24h) {
    const err = new Error(`Upload attempt limit reached for the past 24 hours (${issued24h}/${maxPresigns24h}). Please try again later.`);
    err.statusCode = 429;
    throw err;
  }
  if (requestedBytes > 0 && bytes24h + requestedBytes > maxDailyBytes) {
    const capGb = (maxDailyBytes / (1024 * 1024 * 1024)).toFixed(1);
    const err = new Error(`Daily upload storage limit (${capGb} GB/24h) reached. Try a smaller file or wait until tomorrow.`);
    err.statusCode = 429;
    throw err;
  }
}

async function rejectUploadSessionAndPurgeR2(sessionId, r2Key, thumbKey, reason) {
  if (r2Key) await deleteR2ObjectByUrlOrKey(r2Key).catch(() => {});
  if (thumbKey && thumbKey !== r2Key) await deleteR2ObjectByUrlOrKey(thumbKey).catch(() => {});
  if (sessionId) {
    await pool.query(
      `UPDATE media_upload_sessions
       SET status = 'rejected', reject_reason = $1, cleaned_at = NOW(), updated_at = NOW()
       WHERE id = $2`,
      [String(reason || "validation_failed").slice(0, 240), sessionId]
    ).catch(() => {});
  }
}

function normalizeIdNumber(raw) {
  return String(raw || "").trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 100);
}

/**
 * Shared guard ensuring only verified creators (Email + Identity KYC verified, or admin/managed)
 * with an active VIP price > 0 can publish VIP Exclusive content.
 */
function assertVipPublishAllowed(creator) {
  if (!isCreatorMonetizationEligible(creator)) {
    const err = new Error("Only verified Creators (Email + Identity KYC approved) can publish VIP Exclusive monetized videos.");
    err.statusCode = 403;
    throw err;
  }
  if (Number(creator.subscription_price || 0) <= 0) {
    const err = new Error("Please set your monthly VIP subscription price in Creator Studio before publishing VIP Exclusive content.");
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Enforces upload abuse protection:
 * 1. Checks if creator is banned.
 * 2. Enforces a 60-second cooldown between consecutive uploads (against both live videos & upload sessions).
 * 3. Enforces daily 24-hour quota (5 for unverified creators, 20 for verified creators, unlimited for admin)
 *    using MAX(live videos, completed upload sessions) so delete-and-reupload cannot bypass quotas.
 */
async function checkCreatorUploadQuota(userId, creator, dbClient = pool, { actorIsAdmin = false } = {}) {
  if (creator.is_banned) {
    const err = new Error(creator.ban_reason || "Your account has been suspended from publishing content.");
    err.statusCode = 403;
    throw err;
  }

  // Admins are exempt from rate limits and daily quotas
  if (actorIsAdmin || creator.role === "admin") return;

  const [lastVidRes, dailyRes, sessRes] = await Promise.all([
    dbClient.query(
      `SELECT created_at FROM videos WHERE uploader_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    ),
    dbClient.query(
      `SELECT COUNT(*)::int AS cnt FROM videos 
       WHERE uploader_id = $1 
         AND created_at > NOW() - INTERVAL '24 hours'`,
      [userId]
    ),
    dbClient.query(
      `SELECT COUNT(*)::int AS completed_cnt, MAX(completed_at) AS last_completed
       FROM media_upload_sessions
       WHERE user_id = $1 AND kind = 'post' AND status = 'completed'
         AND completed_at > NOW() - INTERVAL '24 hours'`,
      [userId]
    ).catch(() => ({ rows: [{ completed_cnt: 0, last_completed: null }] }))
  ]);

  // 1. Cooldown check: 60 seconds
  const lastPostTs = Math.max(
    lastVidRes.rows[0]?.created_at ? new Date(lastVidRes.rows[0].created_at).getTime() : 0,
    sessRes.rows[0]?.last_completed ? new Date(sessRes.rows[0].last_completed).getTime() : 0
  );
  if (lastPostTs > 0) {
    const elapsedSec = (Date.now() - lastPostTs) / 1000;
    if (elapsedSec < 60) {
      const waitSec = Math.ceil(60 - elapsedSec);
      const err = new Error(`Please wait ${waitSec} second${waitSec === 1 ? '' : 's'} before publishing another video.`);
      err.statusCode = 429;
      err.retryAfterSec = waitSec;
      throw err;
    }
  }

  // 2. 24-hour daily quota (delete-resistant)
  const dailyCount = Math.max(
    Number(dailyRes.rows[0]?.cnt || 0),
    Number(sessRes.rows[0]?.completed_cnt || 0)
  );
  const dailyLimit = creator.is_verified ? 20 : 5;

  if (dailyCount >= dailyLimit) {
    const err = new Error(
      `Daily upload limit reached (${dailyCount}/${dailyLimit} videos in 24 hours). ` +
      (creator.is_verified 
        ? "Please wait until tomorrow to post more videos." 
        : "Complete Creator Verification in settings to increase your daily limit to 20 videos.")
    );
    err.statusCode = 429;
    throw err;
  }
}

// Automatically strip leading @ from :username param across all creator routes
router.param("username", (req, res, next, val) => {
  req.params.username = val ? String(val).replace(/^@/, "").trim() : val;
  next();
});

const upload = multer({ 
  dest: "uploads/",
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB
  }
});

// Optional authentication middleware (doesn't reject if not logged in, but sets req.user if token is valid)
const optionalAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.split(" ")[1];
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = { id: decoded.id };
    } catch (e) {}
  }
  next();
};

const formatThumbnailUrl = (v, apiBaseUrl) => {
  if (v.cloudflare_id && v.cloudflare_id !== "none" && !v.cloudflare_id.startsWith("r2:")) {
    const cleanId = v.cloudflare_id.split("?")[0];
    return `https://videodelivery.net/${cleanId}/thumbnails/thumbnail.jpg?time=1s&height=600`;
  }
  if (v.chat_id === "internal") {
    return `https://bucket.naijahomemade.com/thumbs/internal_${v.message_id}.jpg`;
  }
  return `${apiBaseUrl}/api/thumbnail?chat_id=${encodeURIComponent(v.chat_id)}&message_id=${encodeURIComponent(v.message_id)}`;
};

const mapCreatorVideoRow = (v, { creatorId = null, creatorDisplayName, creatorUsername, creatorAvatarUrl, creatorSubPrice, creatorIsVerified = false, creatorIsManaged = false, apiBaseUrl, isGroupOverride = null, groupCountOverride = null }) => {
  const isRepost = Boolean(v.is_repost_entry);
  let displayName = creatorDisplayName || v.uploader_name || creatorUsername;
  let handle = creatorUsername;
  let avatarUrl = creatorAvatarUrl;
  let subPrice = creatorSubPrice;
  let isVerified = Boolean(creatorIsVerified);

  if (isRepost) {
    handle = v.orig_uploader_handle || "creator";
    displayName = v.orig_uploader_name || v.orig_uploader_handle || "Creator";
    subPrice = Number(v.orig_sub_price || 0);
    isVerified = v.orig_is_verified !== undefined ? Boolean(v.orig_is_verified) : true;
    const rawOrigAvatar = v.orig_avatar_url && typeof v.orig_avatar_url === "string" ? v.orig_avatar_url.trim() : "";
    if (handle === "naijaxxx" || String(v.uploader_id) === "458") {
      avatarUrl = "/api/avatar?user_id=-1004344719694&v=canonical_v1";
    } else if (rawOrigAvatar && !rawOrigAvatar.includes("default-avatar")) {
      avatarUrl = rawOrigAvatar.includes("bucket.naijahomemade.com/avatars/")
        ? rawOrigAvatar.replace("https://bucket.naijahomemade.com/avatars/", `${(apiBaseUrl || "https://naijahomemade.com").replace(/\/+$/, "")}/avatars/`)
        : rawOrigAvatar;
    } else {
      avatarUrl = null;
    }
  }

  const isPremiumVideo = String(v.category || "").toLowerCase().trim() === "premium";
  let publicVideoUrl = null;
  if (!isPremiumVideo && v.cloudflare_id && v.cloudflare_id !== "none") {
    if (v.cloudflare_id.startsWith("r2:")) {
      const publicDomain = process.env.R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com";
      publicVideoUrl = `${publicDomain}/${v.cloudflare_id.replace("r2:", "")}`;
    } else {
      const cleanId = v.cloudflare_id.split("?")[0];
      publicVideoUrl = `https://videodelivery.net/${cleanId}/manifest/video.m3u8`;
    }
  }

  return {
    id: v.id,
    chat_id: v.chat_id,
    message_id: v.message_id,
    media_group_id: v.media_group_id || null,
    uploader_id: v.uploader_id,
    uploader_name: displayName,
    display_name: displayName,
    uploader_handle: handle,
    avatar_url: avatarUrl,
    subscription_price: subPrice,
    is_verified: isVerified,
    is_managed: Boolean(creatorIsManaged || v.is_managed),
    is_premium: isPremiumVideo,
    category: v.category,
    caption: v.caption,
    views: Number(v.views || 0),
    likes_count: Number(v.likes_count || 0),
    comments_count: Number(v.comments_count || 0),
    shares_count: Number(v.shares_count || 0),
    saves_count: Number(v.saves_count || 0),
    reposts_count: Number(v.reposts_count || 0),
    ...(isRepost ? {
      reposted_at: v.reposted_at,
      reposted_by: {
        id: creatorId ? Number(creatorId) : null,
        username: creatorUsername,
        display_name: creatorDisplayName || creatorUsername,
        is_verified: Boolean(creatorIsVerified)
      }
    } : {}),
    duration: v.duration ? Number(v.duration) : null,
    thumbnail_url: formatThumbnailUrl(v, apiBaseUrl),
    video_url: publicVideoUrl,
    is_group: isGroupOverride !== null ? isGroupOverride : Number(v.group_count || 1) > 1,
    group_count: groupCountOverride !== null ? groupCountOverride : Number(v.group_count || 1),
    created_at: v.created_at
  };
};

async function attachAlbumSiblingsToCreatorVideos(mappedVideos, meta) {
  const groupIds = Array.from(new Set(
    mappedVideos
      .filter((v) => v.media_group_id && v.media_group_id !== "none")
      .map((v) => v.media_group_id)
  ));
  if (groupIds.length === 0) return mappedVideos;

  try {
    const siblingsRes = await pool.query(
      `SELECT * FROM videos
       WHERE media_group_id = ANY($1::text[])
         AND (status = 'ready' OR status IS NULL)
         AND (status != 'flagged' AND status != 'deleted')
         AND (flags_count < 5 OR flags_count IS NULL)
       ORDER BY created_at ASC`,
      [groupIds]
    );
    const rowsByGroup = new Map();
    for (const row of siblingsRes.rows) {
      const gid = row.media_group_id;
      if (!rowsByGroup.has(gid)) rowsByGroup.set(gid, []);
      rowsByGroup.get(gid).push(row);
    }
    return mappedVideos.map((v) => {
      if (!v.media_group_id || !rowsByGroup.has(v.media_group_id)) return v;
      const groupRows = rowsByGroup.get(v.media_group_id);
      if (groupRows.length <= 1) return v;
      const itemMeta = v.reposted_by
        ? {
            ...meta,
            creatorDisplayName: v.uploader_name,
            creatorUsername: v.uploader_handle,
            creatorAvatarUrl: v.avatar_url,
            creatorSubPrice: v.subscription_price,
            creatorIsVerified: v.is_verified,
            isGroupOverride: false,
            groupCountOverride: 1
          }
        : { ...meta, isGroupOverride: false, groupCountOverride: 1 };
      const mappedSiblings = groupRows.map((row) => mapCreatorVideoRow({ ...row, is_repost_entry: false }, itemMeta));
      return {
        ...v,
        is_group: true,
        group_count: mappedSiblings.length,
        group_videos: mappedSiblings
      };
    });
  } catch (err) {
    console.warn("[CREATOR ALBUM SIBLINGS NOTICE]", err.message);
    return mappedVideos;
  }
}

/* =======================================================
   0A. UPLOAD IMAGE TO R2 (Avatars, Banners, KYC Documents)
   POST /api/creator/upload-image
======================================================= */
router.post("/upload-image", authenticateToken, imageUploadLimiter, upload.single("image"), async (req, res) => {
  const imageFile = req.file;
  const rawFolder = String(req.body.folder || "avatars").toLowerCase().trim();
  const allowedFolders = ["avatars", "banners", "kyc"];
  const folder = allowedFolders.includes(rawFolder) ? rawFolder : "avatars";

  const cleanupTemp = () => {
    if (imageFile?.path && fs.existsSync(imageFile.path)) {
      try { fs.unlinkSync(imageFile.path); } catch (_) {}
    }
  };

  if (!imageFile) {
    return res.status(400).json({ error: "Please select an image file to upload." });
  }

  try {
    // 🛑 KYC UPLOAD GUARD: Require verified email before accepting identity document uploads
    if (folder === "kyc") {
      const userRes = await pool.query("SELECT email_verified FROM app_users WHERE id = $1", [req.user.id]);
      if (!userRes.rows[0]?.email_verified) {
        cleanupTemp();
        return res.status(403).json({ error: "Please verify your email address before uploading Identity KYC documents." });
      }
    }

    const claimedExt = path.extname(imageFile.originalname || "").toLowerCase().replace(".", "");
    if (claimedExt && !ALLOWED_IMAGE_EXTENSIONS.includes(claimedExt)) {
      cleanupTemp();
      return res.status(400).json({
        error: `Unsupported image format: .${claimedExt}. Allowed: JPG, PNG, WEBP.`
      });
    }

    if (imageFile.size > 15 * 1024 * 1024) {
      cleanupTemp();
      return res.status(400).json({ error: "Image file size must be under 15MB." });
    }

    // Validate binary magic bytes so spoofed non-image files cannot bypass extension checks
    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(imageFile.path, "r");
    try {
      fs.readSync(fd, headerBuf, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (!inspectImageSignature(headerBuf).valid) {
      cleanupTemp();
      return res.status(400).json({ error: "Uploaded file is not a valid JPG, PNG, or WEBP image." });
    }

    const r2Res = await uploadImageToR2(imageFile.path, folder, imageFile.originalname);
    cleanupTemp();

    // Bind KYC upload ownership + SHA-256 hash in PostgreSQL
    if (folder === "kyc") {
      await pool.query(
        `INSERT INTO kyc_uploaded_files (user_id, filename, r2_key, sha256_hash, mime_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (filename) DO NOTHING`,
        [req.user.id, r2Res.filename, r2Res.r2Key, r2Res.sha256Hash, r2Res.mimeType, r2Res.sizeBytes]
      );
    }

    // 🟢 AUTO-PERSIST AVATAR: Immediately persist profile photo to app_users.avatar_url
    let updatedUser = null;
    if (folder === "avatars") {
      const { effectiveUserId } = await resolveEffectiveTargetUser(req);
      const uRes = await pool.query(
        `UPDATE app_users 
         SET avatar_url = $1 
         WHERE id = $2 
         RETURNING id, email, username, avatar_url, role, settings, is_premium,
                   is_creator, COALESCE(is_managed, FALSE) AS is_managed,
                   COALESCE(is_userbot, FALSE) AS is_userbot, source_channel, telegram_user_id,
                   COALESCE(is_banned, FALSE) AS is_banned, ban_reason,
                   display_name, creator_bio, banner_url, creator_category, 
                   subscription_price, social_links, is_verified, location, website,
                   public_telegram_username, public_telegram_url, public_telegram_created_at,
                   email_verified, kyc_status, kyc_verified_at`,
        [r2Res.url, effectiveUserId]
      );
      if (uRes.rows.length > 0) {
        updatedUser = uRes.rows[0];
      }
      purgeAvatarCache([effectiveUserId, updatedUser?.username, updatedUser?.source_channel, updatedUser?.telegram_user_id]);
    }

    return res.json({
      success: true,
      url: r2Res.url,
      r2Key: r2Res.r2Key,
      filename: r2Res.filename,
      user: updatedUser
    });
  } catch (err) {
    console.error("[IMAGE UPLOAD ERROR]", err);
    cleanupTemp();
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to upload image" });
  }
});

/* =======================================================
   0B. GET KYC & EMAIL VERIFICATION STATUS
   GET /api/creator/kyc/status
======================================================= */
router.get("/kyc/status", authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const userRes = await pool.query(
      `SELECT id, email, username, COALESCE(email_verified, FALSE) as email_verified,
              COALESCE(kyc_status, 'unverified') as kyc_status, kyc_rejection_reason, kyc_verified_at,
              is_creator, is_verified
       FROM app_users WHERE id = $1`,
      [userId]
    );
    if (userRes.rows.length === 0) return res.status(404).json({ error: "User not found" });

    const kycReqRes = await pool.query(
      `SELECT id,
              full_legal_name,
              full_legal_name AS full_name,
              date_of_birth,
              country,
              id_type,
              id_type AS document_type,
              id_number,
              id_number AS document_number,
              id_front_url,
              id_back_url,
              selfie_url,
              status,
              rejection_reason,
              created_at,
              created_at AS submitted_at,
              updated_at,
              reviewed_at
       FROM creator_kyc_requests
       WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    const u = userRes.rows[0];
    const reqRow = kycReqRes.rows[0]
      ? {
          ...kycReqRes.rows[0],
          id_front_url: toKycProxyUrl(kycReqRes.rows[0].id_front_url),
          id_back_url: toKycProxyUrl(kycReqRes.rows[0].id_back_url),
          selfie_url: toKycProxyUrl(kycReqRes.rows[0].selfie_url)
        }
      : null;

    return res.json({
      email: u.email,
      email_verified: Boolean(u.email_verified),
      kyc_status: u.kyc_status || "unverified",
      kyc_rejection_reason: u.kyc_rejection_reason || reqRow?.rejection_reason || null,
      kyc_verified_at: u.kyc_verified_at || null,
      is_creator: Boolean(u.is_creator),
      is_verified: Boolean(u.is_verified),
      request: reqRow
    });
  } catch (err) {
    console.error("[KYC STATUS ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch KYC status" });
  }
});

/* =======================================================
   0B-2. PRIVATE AUTHENTICATED KYC DOCUMENT PREVIEW PROXY
   GET /api/creator/kyc/media/:filename
======================================================= */
router.get("/kyc/media/:filename", authenticateToken, async (req, res) => {
  try {
    const filename = path.basename(String(req.params.filename || "")).trim();
    if (!filename || !/^[a-f0-9]+\.(jpg|jpeg|png|webp)$/i.test(filename)) {
      return res.status(400).json({ error: "Invalid KYC media filename" });
    }

    const isAdmin = req.user?.role === "admin";
    if (!isAdmin) {
      const [uploadOwnRes, reqOwnRes] = await Promise.all([
        pool.query(
          `SELECT 1 FROM kyc_uploaded_files WHERE user_id = $1 AND filename = $2 LIMIT 1`,
          [req.user.id, filename]
        ),
        pool.query(
          `SELECT 1 FROM creator_kyc_requests
           WHERE user_id = $1
             AND (id_front_url LIKE $2 OR id_back_url LIKE $2 OR selfie_url LIKE $2)
           LIMIT 1`,
          [req.user.id, `%${filename}`]
        )
      ]);
      if (uploadOwnRes.rows.length === 0 && reqOwnRes.rows.length === 0) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const getObj = await r2.send(
      new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: `kyc/${filename}`
      })
    );
    const chunks = [];
    for await (const chunk of getObj.Body) chunks.push(chunk);
    res.set({
      "Content-Type": getObj.ContentType || "image/jpeg",
      "Cache-Control": "private, no-store"
    });
    return res.send(Buffer.concat(chunks));
  } catch (err) {
    console.error("[KYC MEDIA PROXY ERROR]", err.message);
    return res.status(404).json({ error: "KYC document preview not found" });
  }
});

/**
 * Resolves a submitted KYC image filename to the caller's owned upload record and SHA-256 hash.
 * Supports newly uploaded files (`kyc_uploaded_files`) or unchanged files on the caller's own previous KYC request.
 */
async function resolveOwnedKycMedia(userId, rawUrl) {
  const filename = extractKycFilename(rawUrl);
  if (!filename) return null;

  const uploadRes = await pool.query(
    `SELECT filename, r2_key, sha256_hash
     FROM kyc_uploaded_files
     WHERE user_id = $1 AND filename = $2
     LIMIT 1`,
    [userId, filename]
  );
  if (uploadRes.rows.length > 0) {
    return {
      filename,
      r2Key: uploadRes.rows[0].r2_key,
      sha256Hash: uploadRes.rows[0].sha256_hash,
      proxyUrl: `/api/creator/kyc/media/${filename}`
    };
  }

  // Fallback for unchanged files on a user's own previous (e.g. rejected) KYC submission
  const prevRes = await pool.query(
    `SELECT id_front_url, id_back_url, selfie_url, id_front_hash, id_back_hash, selfie_hash
     FROM creator_kyc_requests
     WHERE user_id = $1
       AND (id_front_url LIKE $2 OR id_back_url LIKE $2 OR selfie_url LIKE $2)
     LIMIT 1`,
    [userId, `%${filename}`]
  );
  if (prevRes.rows.length === 0) return null;

  const prev = prevRes.rows[0];
  let storedHash = null;
  if (prev.id_front_url?.endsWith(filename)) storedHash = prev.id_front_hash;
  else if (prev.id_back_url?.endsWith(filename)) storedHash = prev.id_back_hash;
  else if (prev.selfie_url?.endsWith(filename)) storedHash = prev.selfie_hash;

  const r2Key = `kyc/${filename}`;
  if (!storedHash) {
    try {
      const obj = await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: r2Key }));
      const chunks = [];
      for await (const c of obj.Body) chunks.push(c);
      const buf = Buffer.concat(chunks);
      storedHash = crypto.createHash("sha256").update(buf).digest("hex");
    } catch (_) {
      return null;
    }
  }

  await pool.query(
    `INSERT INTO kyc_uploaded_files (user_id, filename, r2_key, sha256_hash, mime_type, size_bytes)
     VALUES ($1, $2, $3, $4, 'image/jpeg', 0)
     ON CONFLICT (filename) DO NOTHING`,
    [userId, filename, r2Key, storedHash]
  );

  return {
    filename,
    r2Key,
    sha256Hash: storedHash,
    proxyUrl: `/api/creator/kyc/media/${filename}`
  };
}

/* =======================================================
   0C. SUBMIT IDENTITY KYC FOR CREATOR MONETIZATION
   POST /api/creator/kyc/submit
======================================================= */
router.post("/kyc/submit", authenticateToken, kycSubmitLimiter, async (req, res) => {
  const userId = req.user.id;
  const {
    full_name,
    date_of_birth,
    country,
    document_type,
    document_number,
    id_front_url,
    id_back_url,
    selfie_url
  } = req.body;

  try {
    const userRes = await pool.query(
      `SELECT id, username, email, display_name, role, is_managed, is_verified,
              COALESCE(email_verified, FALSE) as email_verified,
              COALESCE(kyc_status, 'unverified') as kyc_status
       FROM app_users WHERE id = $1`,
      [userId]
    );
    if (userRes.rows.length === 0) return res.status(404).json({ error: "User not found" });
    const user = userRes.rows[0];

    if (!user.email_verified) {
      return res.status(403).json({
        error: "Please verify your email address first before submitting Identity KYC.",
        requires_email_verification: true
      });
    }

    if (user.kyc_status === "verified") {
      return res.status(400).json({ error: "Identity KYC is already verified for this account." });
    }

    if (user.kyc_status === "pending") {
      return res.status(409).json({
        error: "Your KYC verification is currently under review. We will notify you once reviewed."
      });
    }

    // Prevent duplicate non-rejected submissions within 5 minutes
    const recentSub = await pool.query(
      `SELECT id FROM creator_kyc_requests
       WHERE user_id = $1 AND status != 'rejected' AND updated_at > NOW() - INTERVAL '5 minutes'`,
      [userId]
    );
    if (recentSub.rows.length > 0) {
      return res.status(429).json({ error: "A KYC verification was recently submitted. Please wait before submitting again." });
    }

    const cleanName = String(full_name || "").trim();
    if (cleanName.length < 3 || cleanName.length > 150) {
      return res.status(400).json({ error: "Please enter your full legal name as shown on your ID." });
    }

    if (!date_of_birth) {
      return res.status(400).json({ error: "Date of birth is required (must be 18+)." });
    }
    const dobDate = new Date(date_of_birth);
    if (isNaN(dobDate.getTime())) {
      return res.status(400).json({ error: "Invalid date of birth." });
    }
    const ageDiffMs = Date.now() - dobDate.getTime();
    const ageYears = ageDiffMs / (1000 * 60 * 60 * 24 * 365.25);
    if (ageYears < 18) {
      return res.status(400).json({ error: "You must be at least 18 years old to verify as a Creator." });
    }
    if (ageYears > 115) {
      return res.status(400).json({ error: "Please enter a valid date of birth." });
    }

    const allowedDocs = ["national_id", "passport", "drivers_license", "voters_card"];
    const cleanDocType = String(document_type || "national_id").toLowerCase().trim();
    if (!allowedDocs.includes(cleanDocType)) {
      return res.status(400).json({ error: "Invalid ID document type selected." });
    }

    const rawDocNumber = String(document_number || "").trim().slice(0, 100);
    if (rawDocNumber && rawDocNumber.length < 4) {
      return res.status(400).json({ error: "ID document number must be at least 4 characters (or leave it blank)." });
    }
    const cleanDocNumber = rawDocNumber || null;
    const normalizedDocNumber = cleanDocNumber ? normalizeIdNumber(cleanDocNumber) : null;

    if (normalizedDocNumber && normalizedDocNumber.length >= 4) {
      const dupIdRes = await pool.query(
        `SELECT id FROM creator_kyc_requests
         WHERE user_id != $1
           AND status IN ('pending', 'verified')
           AND id_type = $2
           AND id_number_normalized = $3
         LIMIT 1`,
        [userId, cleanDocType, normalizedDocNumber]
      );
      if (dupIdRes.rows.length > 0) {
        return res.status(409).json({ error: "This government ID number is already linked to another account." });
      }
    }

    // 🛡️ SECURITY: Verify caller uploaded & owns every KYC file and that files exist in R2
    const [frontMedia, selfieMedia, backMedia] = await Promise.all([
      resolveOwnedKycMedia(userId, id_front_url),
      resolveOwnedKycMedia(userId, selfie_url),
      id_back_url ? resolveOwnedKycMedia(userId, id_back_url) : Promise.resolve(null)
    ]);

    if (!frontMedia) {
      return res.status(400).json({ error: "Please upload a valid front photo of your government ID." });
    }
    if (!selfieMedia) {
      return res.status(400).json({ error: "Please upload a valid verification selfie photo." });
    }
    if (id_back_url && !backMedia) {
      return res.status(400).json({ error: "Invalid document back photo provided." });
    }

    if (frontMedia.sha256Hash === selfieMedia.sha256Hash) {
      return res.status(400).json({ error: "Your verification selfie must be a separate photo from your government ID." });
    }
    if (backMedia && (backMedia.sha256Hash === frontMedia.sha256Hash || backMedia.sha256Hash === selfieMedia.sha256Hash)) {
      return res.status(400).json({ error: "Back of ID must be a separate photo from the front ID and selfie." });
    }

    const mediaToVerify = [frontMedia.r2Key, selfieMedia.r2Key, ...(backMedia ? [backMedia.r2Key] : [])];
    const r2Checks = await Promise.all(mediaToVerify.map((k) => verifyR2ObjectExists(k)));
    if (r2Checks.some((c) => !c.exists || c.contentLength < 100)) {
      return res.status(400).json({ error: "One or more verification photos could not be verified in secure storage. Please re-upload." });
    }

    // Prevent cross-account reuse of the same KYC document or selfie images
    const submittedHashes = [frontMedia.sha256Hash, selfieMedia.sha256Hash, ...(backMedia ? [backMedia.sha256Hash] : [])];
    const dupPhotoRes = await pool.query(
      `SELECT id FROM creator_kyc_requests
       WHERE user_id != $1
         AND status IN ('pending', 'verified')
         AND (
           id_front_hash = ANY($2::varchar[])
           OR selfie_hash = ANY($2::varchar[])
           OR id_back_hash = ANY($2::varchar[])
         )
       LIMIT 1`,
      [userId, submittedHashes]
    );
    if (dupPhotoRes.rows.length > 0) {
      return res.status(409).json({ error: "These verification photos cannot be reused across multiple accounts." });
    }

    const cleanCountry = String(country || "Nigeria").trim().slice(0, 100);

    const kycInsert = await pool.query(
      `INSERT INTO creator_kyc_requests (
         user_id, full_legal_name, date_of_birth, country, id_type, id_number,
         id_number_normalized, id_front_url, id_back_url, selfie_url,
         id_front_hash, id_back_hash, selfie_hash,
         status, rejection_reason, reviewed_by, reviewed_at, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending', NULL, NULL, NULL, NOW(), NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         full_legal_name = EXCLUDED.full_legal_name,
         date_of_birth = EXCLUDED.date_of_birth,
         country = EXCLUDED.country,
         id_type = EXCLUDED.id_type,
         id_number = EXCLUDED.id_number,
         id_number_normalized = EXCLUDED.id_number_normalized,
         id_front_url = EXCLUDED.id_front_url,
         id_back_url = EXCLUDED.id_back_url,
         selfie_url = EXCLUDED.selfie_url,
         id_front_hash = EXCLUDED.id_front_hash,
         id_back_hash = EXCLUDED.id_back_hash,
         selfie_hash = EXCLUDED.selfie_hash,
         status = 'pending',
         rejection_reason = NULL,
         reviewed_by = NULL,
         reviewed_at = NULL,
         updated_at = NOW()
       RETURNING id, user_id,
                 full_legal_name, full_legal_name AS full_name,
                 date_of_birth, country,
                 id_type, id_type AS document_type,
                 id_number, id_number AS document_number,
                 id_front_url, id_back_url, selfie_url,
                 status, rejection_reason,
                 created_at, created_at AS submitted_at,
                 updated_at, reviewed_at`,
      [
        userId,
        cleanName,
        date_of_birth,
        cleanCountry,
        cleanDocType,
        cleanDocNumber,
        normalizedDocNumber,
        frontMedia.proxyUrl,
        backMedia ? backMedia.proxyUrl : null,
        selfieMedia.proxyUrl,
        frontMedia.sha256Hash,
        backMedia ? backMedia.sha256Hash : null,
        selfieMedia.sha256Hash
      ]
    );

    const updatedUserRes = await pool.query(
      `UPDATE app_users
       SET kyc_status = 'pending',
           kyc_rejection_reason = NULL,
           kyc_verified_at = CASE WHEN role = 'admin' OR is_managed = TRUE THEN kyc_verified_at ELSE NULL END,
           is_verified = CASE WHEN role = 'admin' OR is_managed = TRUE THEN is_verified ELSE FALSE END
       WHERE id = $1
       RETURNING id, email, username, avatar_url, role, settings, is_premium,
                 is_creator, display_name, creator_bio, banner_url, creator_category,
                 subscription_price, social_links, is_verified, location, website,
                 public_telegram_username, public_telegram_url, public_telegram_created_at,
                 COALESCE(stars_balance, 0)::int as stars_balance,
                 COALESCE(earned_stars, 0)::int as earned_stars,
                 email_verified, kyc_status, kyc_rejection_reason, kyc_verified_at`,
      [userId]
    );

    console.log(`[CREATOR KYC] User @${user.username} (ID ${userId}) submitted Identity KYC for review.`);

    return res.json({
      success: true,
      status: "pending",
      message: "Identity documents submitted! Our moderation team is reviewing your KYC verification.",
      kyc: kycInsert.rows[0],
      user: updatedUserRes.rows[0]
    });
  } catch (err) {
    console.error("[KYC SUBMIT ERROR]", err);
    return res.status(500).json({ error: "Failed to submit Identity KYC verification" });
  }
});

/* =======================================================
   0D. REMOVE A FOLLOWER (Profile Owner Action)
   DELETE /api/creator/followers/:followerId
======================================================= */
router.delete("/followers/:followerId", authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const followerId = Number(req.params.followerId);
  if (!followerId || isNaN(followerId)) {
    return res.status(400).json({ error: "Invalid follower ID" });
  }

  try {
    await pool.query(
      `DELETE FROM creator_follows WHERE creator_id = $1 AND follower_id = $2`,
      [userId, followerId]
    );

    const totalRes = await pool.query(
      `SELECT COUNT(*) FROM creator_follows WHERE creator_id = $1`,
      [userId]
    );

    return res.json({
      success: true,
      removed_follower_id: followerId,
      followers_count: Number(totalRes.rows[0]?.count || 0)
    });
  } catch (err) {
    console.error("[REMOVE FOLLOWER ERROR]", err);
    return res.status(500).json({ error: "Failed to remove follower" });
  }
});

/* =======================================================
   1. UPGRADE USER TO CREATOR (Requires Email + Identity KYC)
   POST /api/creator/upgrade
======================================================= */
router.post("/upgrade", authenticateToken, async (req, res) => {
  const {
    display_name,
    creator_bio,
    creator_category,
    subscription_price,
    banner_url,
    social_links,
    location,
    website
  } = req.body;

  try {
    const userId = req.user.id;

    // Check user exists
    const userCheck = await pool.query("SELECT * FROM app_users WHERE id = $1", [userId]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const existing = userCheck.rows[0];
    const isExempt = existing.role === "admin" || existing.is_managed === true;

    if (!isExempt && !existing.email_verified) {
      return res.status(403).json({
        error: "You must verify your email address before upgrading to a Creator account.",
        requires_email_verification: true
      });
    }

    if (!isExempt && (existing.kyc_status !== "verified" || !existing.is_verified)) {
      return res.status(403).json({
        error: "Identity KYC verification is required to upgrade to Creator and monetize your profile.",
        requires_kyc: true
      });
    }

    const finalDisplayName = (display_name ? String(display_name).trim().slice(0, 100) : null) || existing.display_name || existing.username;
    const finalCategory = (creator_category ? String(creator_category).trim().slice(0, 50) : null) || existing.creator_category || "Model & Creator";
    let finalBio = creator_bio !== undefined ? String(creator_bio).trim().slice(0, 500) : (existing.creator_bio || "");
    if (isAiRefusal(finalBio)) {
      finalBio = "Official creator channel. Catch all exclusive drops and daily previews here.";
    }
    const rawFinalPrice = subscription_price !== undefined ? subscription_price : (Number(existing.subscription_price) || 0);
    const priceCheck = validateCreatorSubscriptionPrice(rawFinalPrice);
    if (!priceCheck.ok) {
      return res.status(400).json({ error: priceCheck.error });
    }
    const finalPrice = priceCheck.price;
    const finalBanner = banner_url && typeof banner_url === "string" && (banner_url.startsWith("http://") || banner_url.startsWith("https://") || banner_url.startsWith("/"))
      ? banner_url.slice(0, 500)
      : (existing.banner_url || "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80");
    const finalSocials = social_links && typeof social_links === "object" ? social_links : (existing.social_links || {});
    const finalLocation = location !== undefined ? String(location).trim().slice(0, 100) : (existing.location || "");
    let cleanWebsite = website !== undefined ? String(website).trim().slice(0, 200) : (existing.website || "");
    if (cleanWebsite.toLowerCase().startsWith("javascript:")) cleanWebsite = "";

    const updateQuery = `
      UPDATE app_users 
      SET is_creator = TRUE,
          role = CASE WHEN role = 'admin' THEN 'admin' ELSE 'creator' END,
          is_verified = TRUE,
          display_name = $1,
          creator_category = $2,
          creator_bio = $3,
          subscription_price = $4,
          banner_url = $5,
          social_links = $6,
          location = $7,
          website = $8
      WHERE id = $9
      RETURNING id, email, username, avatar_url, role, settings, is_premium,
                is_creator, display_name, creator_bio, banner_url, creator_category, 
                subscription_price, social_links, is_verified, location, website,
                public_telegram_username, public_telegram_url, public_telegram_created_at,
                COALESCE(stars_balance, 0)::int as stars_balance,
                COALESCE(earned_stars, 0)::int as earned_stars,
                email_verified, kyc_status, kyc_verified_at;
    `;

    const result = await pool.query(updateQuery, [
      finalDisplayName,
      finalCategory,
      finalBio,
      finalPrice,
      finalBanner,
      JSON.stringify(finalSocials),
      finalLocation,
      cleanWebsite,
      userId
    ]);

    console.log(`[CREATOR] User @${existing.username} (ID ${userId}) upgraded to verified Creator!`);
    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    console.error("[CREATOR UPGRADE ERROR]", err);
    res.status(500).json({ error: "Failed to upgrade to creator account" });
  }
});

/* =======================================================
   2. UPDATE USER / CREATOR PROFILE
   PATCH & PUT /api/creator/profile
======================================================= */
const handleUpdateProfile = async (req, res) => {
  const {
    display_name,
    creator_bio,
    creator_category,
    subscription_price,
    avatar_url,
    banner_url,
    social_links,
    location,
    website
  } = req.body;

  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req);

    const userCheck = await pool.query("SELECT * FROM app_users WHERE id = $1", [userId]);
    if (userCheck.rows.length === 0) return res.status(404).json({ error: "User not found" });
    const existing = userCheck.rows[0];

    const cleanDisplayName = display_name !== undefined ? String(display_name).trim().slice(0, 100) : null;
    let cleanBio = creator_bio !== undefined ? String(creator_bio).trim().slice(0, 500) : null;
    if (cleanBio && isAiRefusal(cleanBio)) {
      cleanBio = null;
    }
    const cleanCategory = creator_category !== undefined ? String(creator_category).trim().slice(0, 50) : null;
    let cleanPrice = null;
    if (subscription_price !== undefined) {
      const priceCheck = validateCreatorSubscriptionPrice(subscription_price);
      if (!priceCheck.ok) {
        return res.status(400).json({ error: priceCheck.error });
      }
      cleanPrice = priceCheck.price;
    }

    // 🛑 Enforce Email + KYC verification if attempting to set a non-zero subscription price
    if (cleanPrice !== null && cleanPrice > 0) {
      const isExempt = isAdminActing || existing.role === "admin" || existing.is_managed === true;
      if (!isExempt && (!existing.email_verified || existing.kyc_status !== "verified" || !existing.is_verified)) {
        return res.status(403).json({
          error: "You must verify your email and complete Identity KYC before setting a subscription price to monetize.",
          requires_kyc: true
        });
      }
    }

    const cleanAvatar = avatar_url && typeof avatar_url === "string" && (avatar_url.startsWith("http://") || avatar_url.startsWith("https://") || avatar_url.startsWith("/")) ? avatar_url.slice(0, 500) : null;
    const cleanBanner = banner_url && typeof banner_url === "string" && (banner_url.startsWith("http://") || banner_url.startsWith("https://") || banner_url.startsWith("/")) ? banner_url.slice(0, 500) : null;
    const cleanSocials = social_links && typeof social_links === "object" ? JSON.stringify(social_links) : null;
    const cleanLocation = location !== undefined ? String(location).trim().slice(0, 100) : null;
    let cleanWebsite = website !== undefined ? String(website).trim().slice(0, 200) : null;
    if (cleanWebsite && cleanWebsite.toLowerCase().startsWith("javascript:")) cleanWebsite = "";

    const updateQuery = `
      UPDATE app_users
      SET display_name = COALESCE($1, display_name),
          creator_bio = COALESCE($2, creator_bio),
          creator_category = COALESCE($3, creator_category),
          subscription_price = COALESCE($4, subscription_price),
          avatar_url = COALESCE($5, avatar_url),
          banner_url = COALESCE($6, banner_url),
          social_links = COALESCE($7, social_links),
          location = COALESCE($8, location),
          website = COALESCE($9, website)
      WHERE id = $10
      RETURNING id, email, username, avatar_url, role, settings, is_premium,
                is_creator, COALESCE(is_managed, FALSE) as is_managed,
                COALESCE(is_userbot, FALSE) as is_userbot, source_channel, telegram_user_id,
                COALESCE(is_banned, FALSE) as is_banned, ban_reason,
                display_name, creator_bio, banner_url, creator_category, 
                subscription_price, social_links, is_verified, location, website,
                public_telegram_username, public_telegram_url, public_telegram_created_at,
                COALESCE(stars_balance, 0)::int as stars_balance,
                COALESCE(earned_stars, 0)::int as earned_stars,
                email_verified, kyc_status, kyc_verified_at;
    `;

    const result = await pool.query(updateQuery, [
      cleanDisplayName,
      cleanBio,
      cleanCategory,
      cleanPrice,
      cleanAvatar,
      cleanBanner,
      cleanSocials,
      cleanLocation,
      cleanWebsite,
      userId
    ]);

    if (cleanAvatar) {
      purgeAvatarCache([userId, existing.username, existing.source_channel, existing.telegram_user_id]);
    }

    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    console.error("[CREATOR PROFILE UPDATE ERROR]", err);
    res.status(err.statusCode || 500).json({ error: err.message || "Failed to update profile" });
  }
};

router.patch("/profile", authenticateToken, handleUpdateProfile);
router.put("/profile", authenticateToken, handleUpdateProfile);

/* =======================================================
   2B. CREATOR STUDIO INSIGHTS & ANALYTICS
   GET /api/creator/studio/insights
======================================================= */
router.get("/studio/insights", authenticateToken, async (req, res) => {
  try {
    const { effectiveUserId: userId } = await resolveEffectiveTargetUser(req);
    const userRes = await pool.query(
      `SELECT id, username, email, display_name, avatar_url, banner_url,
              creator_bio, creator_category, subscription_price, is_verified, is_creator,
              COALESCE(is_managed, FALSE) AS is_managed,
              COALESCE(is_userbot, FALSE) AS is_userbot,
              telegram_user_id, source_channel,
              COALESCE(stars_balance, 0)::int as stars_balance,
              COALESCE(earned_stars, 0)::int as earned_stars,
              created_at
       FROM app_users WHERE id = $1`,
      [userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const creator = userRes.rows[0];
    const creatorTgId = creator.telegram_user_id || null;

    // 1. Active subscribers count & list
    const subscribersRes = await pool.query(
      `SELECT cs.id, cs.subscriber_id, cs.amount_paid,
              COALESCE(NULLIF(cs.stars_paid, 0), ROUND(COALESCE(cs.amount_paid, 0) * ${STARS_PER_USD}))::int as stars_paid,
              cs.status, cs.expires_at, cs.created_at,
              u.username as subscriber_username, u.display_name as subscriber_display_name, u.avatar_url as subscriber_avatar
       FROM creator_subscriptions cs
       JOIN app_users u ON cs.subscriber_id = u.id
       WHERE (cs.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cs.creator_id = $2::BIGINT))
         AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
       ORDER BY cs.created_at DESC
       LIMIT 50`,
      [userId, creatorTgId]
    );

    const subCountRes = await pool.query(
      `SELECT COUNT(*) FROM creator_subscriptions 
       WHERE (creator_id = $1 OR ($2::BIGINT IS NOT NULL AND creator_id = $2::BIGINT))
         AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())`,
      [userId, creatorTgId]
    );
    const activeSubscribers = Number(subCountRes.rows[0]?.count || 0);

    // 2. Subscription Revenue (USD + Stars)
    const subRevRes = await pool.query(
      `SELECT COALESCE(SUM(expected_amount), 0) as total_usd,
              COALESCE(SUM(COALESCE((metadata->>'stars')::numeric, ROUND(expected_amount * ${STARS_PER_USD}))), 0) as total_stars,
              COUNT(*) as tx_count
       FROM transactions
       WHERE creator_id = $1 AND transaction_type = 'creator_sub' AND status = 'APPROVED'`,
      [userId]
    );
    const subscriptionRevenueUsd = Number(subRevRes.rows[0]?.total_usd || 0);
    const subscriptionRevenueStars = Math.round(Number(subRevRes.rows[0]?.total_stars || 0));

    // 3. Collectible Gifts received (list + sum)
    const tipsRes = await pool.query(
      `SELECT ct.id, ct.amount,
              COALESCE(NULLIF(ct.stars_amount, 0), ROUND(COALESCE(ct.amount, 0) * ${STARS_PER_USD}))::int as stars_amount,
              COALESCE(NULLIF(ct.usd_value, 0), ROUND(COALESCE(ct.stars_amount, 0) / ${STARS_PER_USD}.0, 2)) as usd_value,
              COALESCE(NULLIF(ct.gift_id, ''), 'rose') as gift_id,
              COALESCE(NULLIF(ct.gift_name, ''), 'Star Gift') as gift_name,
              COALESCE(NULLIF(ct.gift_emoji, ''), '🎁') as gift_emoji,
              COALESCE(NULLIF(ct.quantity, 0), 1)::int as quantity,
              ct.message, ct.created_at,
              u.username as sender_username, u.display_name as sender_display_name, u.avatar_url as sender_avatar
       FROM creator_tips ct
       LEFT JOIN app_users u ON ct.sender_id = u.id
       WHERE ct.creator_id = $1
       ORDER BY ct.created_at DESC
       LIMIT 50`,
      [userId]
    );

    const tipsTotalRes = await pool.query(
      `SELECT COALESCE(SUM(COALESCE(NULLIF(stars_amount, 0), ROUND(COALESCE(amount, 0) * ${STARS_PER_USD}))), 0) as total_stars,
              COUNT(*) as count 
       FROM creator_tips WHERE creator_id = $1`,
      [userId]
    );
    const tipsTotalStars = Math.round(Number(tipsTotalRes.rows[0]?.total_stars || 0));
    const tipsCount = Number(tipsTotalRes.rows[0]?.count || 0);

    // 4. Video Stats (strictly indexed numeric comparisons — no ::text cast on v.uploader_id)
    const videosRes = await pool.query(
      `SELECT v.id, v.chat_id, v.message_id, v.caption, v.category, v.views, v.likes_count, v.comments_count, v.created_at, v.cloudflare_id
       FROM videos v
       LEFT JOIN users u ON v.uploader_id = u.user_id
       WHERE (v.uploader_id = $1::BIGINT
          OR ($3::BIGINT IS NOT NULL AND v.uploader_id = $3::BIGINT)
          OR LOWER(COALESCE(u.username, '')) = LOWER($2))
          AND (v.status = 'ready' OR v.status IS NULL)
          AND (v.status != 'flagged' AND v.status != 'deleted')
          AND (v.flags_count < 5 OR v.flags_count IS NULL)
       ORDER BY v.views DESC
       LIMIT 30`,
      [userId, creator.username, creatorTgId]
    );

    const videoSummaryRes = await pool.query(
      `SELECT COUNT(*) as posts_count, COALESCE(SUM(v.views), 0) as total_views, COALESCE(SUM(v.likes_count), 0) as total_likes
       FROM videos v
       LEFT JOIN users u ON v.uploader_id = u.user_id
       WHERE (v.uploader_id = $1::BIGINT
          OR ($3::BIGINT IS NOT NULL AND v.uploader_id = $3::BIGINT)
          OR LOWER(COALESCE(u.username, '')) = LOWER($2))
          AND (v.status = 'ready' OR v.status IS NULL)
          AND (v.status != 'flagged' AND v.status != 'deleted')
          AND (v.flags_count < 5 OR v.flags_count IS NULL)`,
      [userId, creator.username, creatorTgId]
    );

    const postsCount = Number(videoSummaryRes.rows[0]?.posts_count || 0);
    const totalViews = Number(videoSummaryRes.rows[0]?.total_views || 0);
    const totalLikes = Number(videoSummaryRes.rows[0]?.total_likes || 0);

    const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const mappedTopVideos = videosRes.rows.map(v => ({
      ...v,
      thumbnail_url: formatThumbnailUrl(v, apiBaseUrl)
    }));

    res.json({
      creator,
      stats: {
        active_subscribers: activeSubscribers,
        subscription_revenue_usd: subscriptionRevenueUsd,
        subscription_revenue_stars: subscriptionRevenueStars,
        tips_total_ngn: tipsTotalStars,
        tips_total_stars: tipsTotalStars,
        gifts_total_stars: tipsTotalStars,
        tips_count: tipsCount,
        gifts_count: tipsCount,
        posts_count: postsCount,
        total_views: totalViews,
        total_likes: totalLikes,
        estimated_mrr_ngn: activeSubscribers * Number(creator.subscription_price || 0),
        estimated_mrr_stars: activeSubscribers * Number(creator.subscription_price || 0),
        stars_balance: Number(creator.stars_balance || 0),
        earned_stars: Number(creator.earned_stars || 0)
      },
      subscribers: subscribersRes.rows,
      tips: tipsRes.rows,
      gifts: tipsRes.rows,
      top_videos: mappedTopVideos
    });
  } catch (err) {
    console.error("[CREATOR STUDIO INSIGHTS ERROR]", err);
    res.status(err.statusCode || 500).json({ error: err.message || "Failed to fetch studio insights" });
  }
});

/* =======================================================
   2B-2. UPLOAD QUOTA STATUS & SESSION ABORT
   GET /api/creator/upload-quota
   POST /api/creator/upload-sessions/:internalId/abort
======================================================= */
router.get("/upload-quota", authenticateToken, async (req, res) => {
  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req);
    const userRes = await pool.query(
      `SELECT id, username, is_creator, role, is_verified, is_managed, subscription_price,
              COALESCE(is_userbot, FALSE) AS is_userbot,
              COALESCE(email_verified, FALSE) AS email_verified,
              COALESCE(kyc_status, 'unverified') AS kyc_status,
              COALESCE(is_banned, FALSE) AS is_banned, ban_reason
       FROM app_users WHERE id = $1`,
      [userId]
    );
    if (userRes.rows.length === 0) return res.status(404).json({ error: "User not found" });
    const creator = userRes.rows[0];
    const isAdmin = isAdminActing || creator.role === "admin";
    const isStoryAllowed = Boolean(isAdmin || creator.is_managed || creator.is_creator || creator.role === "creator");

    const [postRes, storyRes, sessRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS daily_cnt,
                MAX(created_at) AS last_at
         FROM videos WHERE uploader_id = $1`,
        [userId]
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS daily_cnt,
                MAX(created_at) AS last_at
         FROM creator_stories WHERE creator_id = $1`,
        [userId]
      ),
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE kind = 'post' AND status = 'completed' AND completed_at > NOW() - INTERVAL '24 hours')::int AS post_sess_24h,
           MAX(completed_at) FILTER (WHERE kind = 'post' AND status = 'completed') AS post_last_at,
           COUNT(*) FILTER (WHERE kind = 'story' AND status = 'completed' AND completed_at > NOW() - INTERVAL '24 hours')::int AS story_sess_24h,
           MAX(completed_at) FILTER (WHERE kind = 'story' AND status = 'completed') AS story_last_at,
           COUNT(*) FILTER (WHERE status = 'pending' AND expires_at > NOW())::int AS active_pending
         FROM media_upload_sessions WHERE user_id = $1`,
        [userId]
      ).catch(() => ({ rows: [{}] }))
    ]);

    const sRow = sessRes.rows[0] || {};
    const postUsed = Math.max(Number(postRes.rows[0]?.daily_cnt || 0), Number(sRow.post_sess_24h || 0));
    const postLimit = isAdmin ? 999 : (creator.is_verified ? 20 : 5);
    const postLastTs = Math.max(
      postRes.rows[0]?.last_at ? new Date(postRes.rows[0].last_at).getTime() : 0,
      sRow.post_last_at ? new Date(sRow.post_last_at).getTime() : 0
    );
    const postCooldown = (!isAdmin && postLastTs > 0)
      ? Math.max(0, Math.ceil(60 - (Date.now() - postLastTs) / 1000))
      : 0;

    const storyUsed = Math.max(Number(storyRes.rows[0]?.daily_cnt || 0), Number(sRow.story_sess_24h || 0));
    const storyLimit = isAdmin ? 999 : (creator.is_managed ? 50 : 25);
    const storyLastTs = Math.max(
      storyRes.rows[0]?.last_at ? new Date(storyRes.rows[0].last_at).getTime() : 0,
      sRow.story_last_at ? new Date(sRow.story_last_at).getTime() : 0
    );
    const storyCooldown = (!isAdmin && storyLastTs > 0)
      ? Math.max(0, Math.ceil(15 - (Date.now() - storyLastTs) / 1000))
      : 0;

    return res.json({
      success: true,
      email_verified: Boolean(creator.email_verified || isAdmin),
      is_banned: Boolean(creator.is_banned),
      ban_reason: creator.ban_reason || null,
      can_publish_vip: Boolean(isCreatorMonetizationEligible(creator) || (isAdminActing && (creator.is_managed || creator.is_creator))),
      subscription_price: Number(creator.subscription_price || 0),
      active_pending_uploads: Number(sRow.active_pending || 0),
      max_pending_uploads: MAX_PENDING_UPLOAD_SESSIONS,
      post: {
        daily_used: postUsed,
        daily_limit: postLimit,
        remaining: Math.max(0, postLimit - postUsed),
        cooldown_remaining_sec: postCooldown,
        max_bytes: MAX_POST_VIDEO_BYTES
      },
      story: {
        allowed: isStoryAllowed,
        daily_used: storyUsed,
        daily_limit: storyLimit,
        remaining: Math.max(0, storyLimit - storyUsed),
        cooldown_remaining_sec: storyCooldown,
        max_video_bytes: MAX_STORY_VIDEO_BYTES,
        max_image_bytes: MAX_STORY_IMAGE_BYTES
      }
    });
  } catch (err) {
    console.error("[UPLOAD QUOTA ERROR]", err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to load upload quota" });
  }
});

router.post("/upload-sessions/:internalId/abort", authenticateToken, async (req, res) => {
  try {
    const cleanId = String(req.params.internalId || "").trim();
    if (!cleanId || cleanId.length > 100) {
      return res.status(400).json({ error: "Invalid upload session ID." });
    }
    const actorRes = await pool.query("SELECT role FROM app_users WHERE id = $1 LIMIT 1", [req.user.id]);
    const actorIsAdmin = actorRes.rows[0]?.role === "admin";
    const updRes = await pool.query(
      `UPDATE media_upload_sessions
       SET status = 'aborted', updated_at = NOW()
       WHERE internal_id = $1 AND (user_id = $2 OR $3::BOOLEAN = TRUE) AND status = 'pending'
       RETURNING id, r2_key, thumb_key`,
      [cleanId, req.user.id, actorIsAdmin]
    );
    if (updRes.rows.length > 0) {
      const row = updRes.rows[0];
      if (row.r2_key) await deleteR2ObjectByUrlOrKey(row.r2_key).catch(() => {});
      if (row.thumb_key && row.thumb_key !== row.r2_key) {
        await deleteR2ObjectByUrlOrKey(row.thumb_key).catch(() => {});
      }
      await pool.query(
        `UPDATE media_upload_sessions SET cleaned_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [row.id]
      ).catch(() => {});
    }
    return res.json({ success: true, aborted: updRes.rows.length > 0 });
  } catch (err) {
    console.warn("[ABORT UPLOAD SESSION WARN]", err.message);
    return res.status(500).json({ error: "Failed to cancel upload session" });
  }
});

/* =======================================================
   2C. USER & CREATOR CONTENT UPLOAD (Public & VIP / Premium)
   POST /api/creator/upload
======================================================= */
router.post("/upload", authenticateToken, requireEmailVerified, uploadCompleteLimiter, upload.single("video"), async (req, res) => {
  const videoFile = req.file;
  const { caption, category, is_premium } = req.body;

  if (!videoFile) {
    return res.status(400).json({ error: "Please select a video file to upload." });
  }

  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req);
    // 1. Fetch user
    const userRes = await pool.query(
      `SELECT id, username, display_name, is_creator, role, is_verified, is_managed, subscription_price,
              COALESCE(email_verified, FALSE) as email_verified, COALESCE(kyc_status, 'unverified') as kyc_status,
              COALESCE(is_banned, FALSE) as is_banned, ban_reason
       FROM app_users WHERE id = $1`,
      [userId]
    );

    if (userRes.rows.length === 0) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(404).json({ error: "User account not found." });
    }

    const creator = userRes.rows[0];

    // Enforce account status, cooldown & 24h upload quota
    await checkCreatorUploadQuota(userId, creator, pool, { actorIsAdmin: isAdminActing });
    await checkUploadSessionBudget(userId, creator, { kind: "post", requestedBytes: Number(videoFile.size || 0), actorIsAdmin: isAdminActing });

    // Validate video file extension & minimum size
    const ext = path.extname(videoFile.originalname || "").toLowerCase().replace(".", "");
    if (!ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ 
        error: `Unsupported video format: .${ext || "unknown"}. Allowed formats: ${ALLOWED_VIDEO_EXTENSIONS.join(", ").toUpperCase()}` 
      });
    }
    if (Number(videoFile.size || 0) < MIN_VIDEO_BYTES) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ error: "Uploaded video file is empty or corrupted." });
    }

    // Inspect binary magic bytes before running ffprobe
    let headerBuf = null;
    try {
      const fd = fs.openSync(videoFile.path, "r");
      try {
        const buf = Buffer.alloc(65536);
        const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
        headerBuf = buf.subarray(0, bytesRead);
      } finally {
        fs.closeSync(fd);
      }
    } catch (_) {}
    const vidSig = inspectVideoSignature(headerBuf);
    if (!vidSig.valid) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ error: "Uploaded file is not a valid MP4, MOV, WebM, M4V, or MKV video." });
    }

    // Probe real video stream & duration safely via execFile / probeVideoStreamInfo (no shell interpolation)
    let videoDuration = 0;
    try {
      const probe = await probeVideoStreamInfo(videoFile.path, {
        headerBuffer: headerBuf,
        originalName: videoFile.originalname || `upload.${ext}`,
        checkBitstream: false,
        threads: 1,
      });
      if (!probe?.valid) {
        if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
        return res.status(400).json({ error: "Uploaded file does not contain a valid playable video stream." });
      }
      videoDuration = Number(probe.duration || 0);
    } catch (_) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ error: "Uploaded video could not be decoded. Please select a valid video." });
    }

    if (videoDuration > 0 && videoDuration < 2) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ error: "Video is too short (minimum duration is 2 seconds)." });
    }
    if (videoDuration > 3600) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ error: "Video exceeds the maximum allowed duration of 60 minutes." });
    }

    // 2. Ensure uploader exists in users table to satisfy any joins or legacy references
    try {
      await pool.query(
        `INSERT INTO users (user_id, username, full_name)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE 
         SET username = EXCLUDED.username, full_name = EXCLUDED.full_name`,
        [creator.id, creator.username, creator.display_name || creator.username]
      );
    } catch (uErr) {
      console.warn("[CREATOR UPLOAD] Could not sync to users table:", uErr.message);
    }

    // 3. Determine category (VIP / Premium vs Public Category)
    const isManagedCreator = Boolean(creator.is_managed);
    let isVip = is_premium === true || is_premium === "true" || String(category).toLowerCase() === "premium";

    // 🛑 Rule: For managed creators, any posted video above 90sec should default to premium, and clips <= 90s must NOT be VIP
    if (isManagedCreator) {
      if (videoDuration > 90) {
        isVip = true;
        console.log(`💎 [CREATOR UPLOAD] Video duration ${videoDuration.toFixed(1)}s > 90s for managed creator @${creator.username}. Defaulted to 'premium'.`);
      } else if (videoDuration > 0 && videoDuration <= 90) {
        isVip = false;
        console.log(`⏱️ [CREATOR UPLOAD] Video duration ${videoDuration.toFixed(1)}s <= 90s for managed creator @${creator.username}. Demoted to public.`);
      }
    }

    // 🛑 GUARD: Require verified Creator status + subscription price for VIP Exclusive content
    if (isVip) {
      assertVipPublishAllowed(creator);
    }

    const allowedPublicCategories = ["community", "hotties", "amateur", "amateurs", "knacks", "baddies", "college", "trends", "shots", "general"];
    let safeCategory = "community";
    if (isVip) {
      safeCategory = "premium";
    } else if (category && allowedPublicCategories.includes(String(category).toLowerCase().trim())) {
      safeCategory = String(category).toLowerCase().trim();
    }

    let sanitizedCaption = caption ? sanitizeAiCaption(String(caption).trim()).slice(0, 1000) : "";
    if (isAiRefusal(sanitizedCaption)) {
      console.warn(`[CREATOR UPLOAD] ⚠️ Filtered AI refusal caption: '${sanitizedCaption}'. Replacing with fallback.`);
      sanitizedCaption = "Exclusive creator drop 🔥 Catch the full view now 👀";
    }
    const internalId = `${safeCategory}_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    // 4. Upload file and generate thumbnail directly to Cloudflare R2 Bucket
    console.log(`[CREATOR UPLOAD] Uploading media to Cloudflare R2 for @${creator.username} (Category: ${safeCategory})...`);
    const r2Result = await uploadVideoToR2(
      videoFile.path,
      safeCategory,
      internalId,
      videoFile.originalname
    );

    const savedCloudflareId = r2Result.cloudflareId; // 'r2:category/internalId.ext'
    const uploadedR2Key = savedCloudflareId.replace(/^r2:/i, "");
    const uploadedThumbKey = `thumbs/internal_${internalId}.jpg`;

    // 5. Atomically check quota under per-user advisory lock + insert video + session ledger
    const client = await pool.connect();
    let newVideo;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(721001, $1::int)", [Number(creator.id)]);
      await checkCreatorUploadQuota(userId, creator, client, { actorIsAdmin: isAdminActing });

      const insertRes = await client.query(
        `INSERT INTO videos (
           chat_id, message_id, file_id, uploader_id, category, caption, cloudflare_id, status, is_community, duration, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'ready', TRUE, $8, NOW())
         RETURNING id, chat_id, message_id, uploader_id, category, caption, cloudflare_id, is_community, duration, created_at, views, likes_count, comments_count`,
        [
          "internal",
          internalId,
          "none",
          creator.id,
          safeCategory,
          sanitizedCaption,
          savedCloudflareId,
          videoDuration > 0 ? Math.round(videoDuration * 10) / 10 : null
        ]
      );
      newVideo = insertRes.rows[0];

      await client.query(
        `INSERT INTO media_upload_sessions (
           internal_id, user_id, kind, media_type, category, is_vip, r2_key, thumb_key,
           expected_bytes, actual_bytes, expected_mime, status, client_ip, expires_at, completed_at
         ) VALUES ($1, $2, 'post', 'video', $3, $4, $5, $6, $7, $7, $8, 'completed', $9, NOW(), NOW())
         ON CONFLICT (internal_id) DO NOTHING`,
        [
          internalId,
          creator.id,
          safeCategory,
          Boolean(isVip),
          uploadedR2Key,
          uploadedThumbKey,
          Number(videoFile.size || 0),
          String(videoFile.mimetype || "video/mp4").slice(0, 64),
          req.ip || null
        ]
      );

      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      await deleteR2ObjectByUrlOrKey(uploadedR2Key).catch(() => {});
      await deleteR2ObjectByUrlOrKey(uploadedThumbKey).catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    // 6. Clean up temporary uploaded file
    if (fs.existsSync(videoFile.path)) {
      fs.unlinkSync(videoFile.path);
    }

    queueBackgroundPrewatermark(newVideo);
    normalizeVideoCodecForWebInR2({
      db: pool,
      videoId: newVideo.id,
      r2VideoKey: uploadedR2Key,
      thumbKey: uploadedThumbKey,
    }).catch((normErr) => {
      console.warn(`[CODEC NORMALIZE] Non-fatal warning for ${internalId}:`, normErr.message);
    });
    const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const thumbnailUrl = formatThumbnailUrl(newVideo, apiBaseUrl);
    const videoUrl = r2Result.staticUrl;

    notifyFollowersOfNewDrop(pool, {
      creatorId: creator.id,
      creatorUsername: creator.username,
      creatorName: creator.display_name || creator.username,
      messageId: newVideo.message_id,
      caption: newVideo.caption,
      thumbnailUrl,
      isPremium: isVip
    });

    return res.status(201).json({
      success: true,
      message: isVip ? "VIP Exclusive video published to R2!" : "Public video published to R2!",
      video: {
        id: newVideo.id,
        chat_id: newVideo.chat_id,
        message_id: newVideo.message_id,
        uploader_id: newVideo.uploader_id,
        uploader_name: creator.display_name || creator.username,
        uploader_handle: creator.username,
        is_verified: Boolean(creator.is_verified),
        category: newVideo.category,
        is_premium: Boolean(isVip),
        is_community: true,
        caption: newVideo.caption,
        duration: newVideo.duration ? Number(newVideo.duration) : null,
        views: 0,
        likes_count: 0,
        comments_count: 0,
        shares_count: 0,
        saves_count: 0,
        thumbnail_url: thumbnailUrl,
        video_url: videoUrl,
        is_group: false,
        created_at: newVideo.created_at
      }
    });
  } catch (err) {
    console.error("[CREATOR UPLOAD ERROR]", err);
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (e) {}
    }
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to upload video to Cloudflare R2" });
  }
});

/* =======================================================
   5A. MEDIA STUDIO: AUDIO CATALOG, STREAM & AI CAPTION
   GET  /api/creator/studio/audio
   GET  /api/creator/studio/audio/:trackId/stream
   POST /api/creator/studio/ai-caption
======================================================= */
router.get("/studio/audio", async (req, res) => {
  try {
    const q = String(req.query.q || "").slice(0, 80);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const result = await fetchStudioAudioCatalog({ q, limit, offset });
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error("[STUDIO AUDIO CATALOG ERROR]", err.message);
    return res.status(500).json({ error: "Failed to load audio library." });
  }
});

router.get("/studio/audio/:trackId/stream", async (req, res) => {
  try {
    await proxyStudioAudioStream(req.params.trackId, req, res);
  } catch (err) {
    console.error("[STUDIO AUDIO STREAM ERROR]", err.message);
    if (!res.headersSent) {
      return res.status(502).json({ error: "Audio stream unavailable." });
    }
  }
});

router.post("/studio/ai-caption", authenticateToken, async (req, res) => {
  try {
    const { caption = "", category = "community", media_type = "video", mode = "polish" } = req.body || {};
    const { effectiveUserId } = await resolveEffectiveTargetUser(req);
    const uRes = await pool.query(
      "SELECT username, display_name, creator_bio FROM app_users WHERE id = $1 LIMIT 1",
      [effectiveUserId]
    );
    const creator = uRes.rows[0] || {};
    const engineUrl = (process.env.PYTHON_SERVICE_URL || "").replace(/\/+$/, "");

    const modeHintMap = {
      polish: "make it engaging, natural, and crisp",
      hype: "make it high-energy, exciting, and bold",
      short: "keep it ultra-short, punchy, under 8 words",
      flirty: "make it playful, teasing, and captivating"
    };
    const styleHint = modeHintMap[mode] || modeHintMap.polish;
    const baseText = String(caption || "").trim();

    if (engineUrl) {
      try {
        const resp = await axios.post(
          `${engineUrl}/api/creator-caption`,
          {
            original_caption: baseText || `${media_type === "image" ? "New photo drop" : "New video drop"} (${styleHint})`,
            creator_username: creator.username || undefined,
            creator_display_name: creator.display_name || undefined,
            category: String(category || "community"),
            creator_bio: creator.creator_bio || undefined,
            keywords: [styleHint]
          },
          { timeout: 15000 }
        );
        const rawOut = resp.data?.caption || resp.data?.transformed_caption || resp.data?.result || "";
        const cleaned = sanitizeAiCaption(String(rawOut).trim());
        if (cleaned && !isAiRefusal(cleaned)) {
          return res.json({ success: true, caption: cleaned.slice(0, 280) });
        }
      } catch (aiErr) {
        console.warn("[STUDIO AI CAPTION] Engine notice:", aiErr.message);
      }
    }

    const fallbacks = {
      short: ["Just dropped 🔥", "POV: right now ✨", "Caught the vibe 👀", "Don't blink 🎬"],
      hype: ["Fresh drop just went live 🔥🔥 Don't miss this one!", "Energy on 100 today ⚡ Watch till the end 👀"],
      flirty: ["Saved the best part just for you 😉✨", "Rate this vibe 1–10 👀🔥"],
      polish: [
        baseText ? `${baseText} ✨🔥` : "Fresh drop just landed 🔥 Watch till the end 👀",
        baseText ? `${baseText} 👀` : "Unfiltered vibes only ✨"
      ]
    };
    const poolList = fallbacks[mode] || fallbacks.polish;
    return res.json({
      success: true,
      caption: poolList[Math.floor(Math.random() * poolList.length)]
    });
  } catch (err) {
    console.error("[STUDIO AI CAPTION ERROR]", err.message);
    return res.status(500).json({ error: "Could not generate caption suggestion." });
  }
});

/* =======================================================
   5B. DIRECT TO R2: GET PRESIGNED UPLOAD URLS
   POST /api/creator/presigned-url
======================================================= */
router.post("/presigned-url", authenticateToken, requireEmailVerified, uploadPresignLimiter, async (req, res) => {
  const {
    filename,
    filetype,
    category,
    is_premium,
    fileSize,
    thumbSize,
    overlaySize,
    has_overlay,
    has_studio_edits
  } = req.body || {};

  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req);
    // 1. Fetch user
    const userRes = await pool.query(
      `SELECT id, username, display_name, is_creator, role, is_verified, is_managed, subscription_price,
              COALESCE(email_verified, FALSE) as email_verified, COALESCE(kyc_status, 'unverified') as kyc_status,
              COALESCE(is_banned, FALSE) as is_banned, ban_reason
       FROM app_users WHERE id = $1`,
      [userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User account not found." });
    }

    const creator = userRes.rows[0];

    // Validate optional exact byte size before issuing presigned URL
    let signedFileSize = null;
    if (fileSize !== undefined && fileSize !== null && fileSize !== "") {
      const parsedSize = Number(fileSize);
      if (!Number.isFinite(parsedSize) || parsedSize < MIN_VIDEO_BYTES) {
        return res.status(400).json({ error: "Video file is too small or corrupted." });
      }
      if (parsedSize > MAX_POST_VIDEO_BYTES) {
        return res.status(400).json({ error: "Video exceeds the maximum allowed 500MB limit." });
      }
      signedFileSize = Math.floor(parsedSize);
    }

    let signedThumbSize = null;
    if (thumbSize !== undefined && thumbSize !== null && thumbSize !== "") {
      const parsedThumb = Number(thumbSize);
      if (Number.isFinite(parsedThumb) && parsedThumb >= 256 && parsedThumb <= MAX_THUMB_BYTES) {
        signedThumbSize = Math.floor(parsedThumb);
      }
    }

    // Enforce account status, cooldown, 24h post quota, pending concurrency cap & 24h storage budget
    await checkCreatorUploadQuota(userId, creator, pool, { actorIsAdmin: isAdminActing });
    await checkUploadSessionBudget(userId, creator, {
      kind: "post",
      requestedBytes: signedFileSize || 50 * 1024 * 1024,
      actorIsAdmin: isAdminActing
    });

    // Validate video file extension & MIME
    const ext = path.extname(filename || "").toLowerCase().replace(".", "");
    if (!ext || !ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
      return res.status(400).json({ 
        error: `Invalid file format: .${ext || "unknown"}. Allowed video formats: ${ALLOWED_VIDEO_EXTENSIONS.join(", ").toUpperCase()}` 
      });
    }
    if (filetype && !ALLOWED_VIDEO_MIMES.includes(String(filetype).toLowerCase()) && !String(filetype).toLowerCase().startsWith("video/")) {
      return res.status(400).json({ error: "Invalid video MIME type." });
    }

    const isVip = is_premium === true || is_premium === "true" || String(category).toLowerCase() === "premium";

    // Require verified Creator status + subscription price for VIP Exclusive content
    if (isVip) {
      assertVipPublishAllowed(creator);
    }

    let signedOverlaySize = null;
    if (has_overlay && overlaySize !== undefined && overlaySize !== null && overlaySize !== "") {
      const parsedOverlay = Number(overlaySize);
      if (Number.isFinite(parsedOverlay) && parsedOverlay >= 128 && parsedOverlay <= 12 * 1024 * 1024) {
        signedOverlaySize = Math.floor(parsedOverlay);
      }
    }

    const safeCategory = isVip ? "premium" : "community";
    const presignedData = await generatePresignedUploadUrls(safeCategory, filename || "video.mp4", isVip, {
      fileSize: signedFileSize,
      thumbSize: signedThumbSize,
      overlaySize: signedOverlaySize,
      includeOverlay: Boolean(has_overlay),
      hasStudioEdits: Boolean(has_studio_edits || has_overlay),
      expiresInSeconds: 900
    });

    // Bind upload session to caller in PostgreSQL so cross-user key claiming & orphan leaks are impossible
    await pool.query(
      `INSERT INTO media_upload_sessions (
         internal_id, user_id, kind, media_type, category, is_vip, r2_key, thumb_key,
         expected_bytes, expected_mime, status, client_ip, expires_at
       ) VALUES ($1, $2, 'post', 'video', $3, $4, $5, $6, $7, $8, 'pending', $9, $10)`,
      [
        presignedData.internalId,
        creator.id,
        safeCategory,
        Boolean(isVip),
        presignedData.r2Key,
        presignedData.thumbKey,
        signedFileSize || 0,
        presignedData.mimeType,
        req.ip || null,
        presignedData.expiresAt
      ]
    );

    return res.json({
      success: true,
      ...presignedData
    });
  } catch (err) {
    console.error("[PRESIGNED URL ERROR]", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to generate presigned upload URL",
      ...(err.retryAfterSec ? { retry_after_sec: err.retryAfterSec } : {})
    });
  }
});

/* =======================================================
   5C. DIRECT TO R2: COMPLETE & REGISTER VIDEO
   POST /api/creator/complete-upload
======================================================= */
router.post("/complete-upload", authenticateToken, requireEmailVerified, uploadCompleteLimiter, async (req, res) => {
  const {
    internalId,
    category,
    is_premium,
    caption,
    r2Key,
    thumbKey,
    sourceKey,
    overlayKey,
    studio_edits
  } = req.body || {};

  if (!internalId || !r2Key) {
    return res.status(400).json({ error: "Missing required upload parameters (internalId, r2Key)." });
  }

  const cleanInternalId = String(internalId).trim();
  const cleanR2Key = String(r2Key).trim().replace(/^\/+/, "");
  if (!/^(community|premium)_\d+_\d{4}$/.test(cleanInternalId)) {
    return res.status(400).json({ error: "Invalid internal upload ID format." });
  }
  if (!/^(community|premium)\/(community|premium)_\d+_\d{4}\.[a-z0-9]+$/i.test(cleanR2Key)) {
    return res.status(400).json({ error: "Invalid cloud storage key format." });
  }
  if (path.basename(cleanR2Key, path.extname(cleanR2Key)) !== cleanInternalId) {
    return res.status(400).json({ error: "Upload key does not match upload session ID." });
  }

  let sessionRow = null;
  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req);
    const userRes = await pool.query(
      `SELECT id, username, display_name, avatar_url, is_creator, role, is_verified, is_managed, subscription_price,
              COALESCE(email_verified, FALSE) as email_verified, COALESCE(kyc_status, 'unverified') as kyc_status,
              COALESCE(is_banned, FALSE) as is_banned, ban_reason
       FROM app_users WHERE id = $1`,
      [userId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User account not found." });
    }

    const creator = userRes.rows[0];

    // 1. Verify upload session ownership & state in media_upload_sessions (prevents cross-user key hijacking & replay)
    const sessRes = await pool.query(
      `SELECT id, user_id, kind, category, is_vip, r2_key, thumb_key, expected_bytes, status, expires_at
       FROM media_upload_sessions
       WHERE internal_id = $1
       LIMIT 1`,
      [cleanInternalId]
    );
    if (sessRes.rows.length === 0) {
      return res.status(403).json({ error: "Upload session not found or expired. Please start a fresh upload." });
    }
    sessionRow = sessRes.rows[0];
    if (Number(sessionRow.user_id) !== Number(creator.id) && !isAdminActing && creator.role !== "admin") {
      return res.status(403).json({ error: "Upload session does not belong to your account." });
    }
    if (sessionRow.kind !== "post" || sessionRow.r2_key !== cleanR2Key) {
      return res.status(400).json({ error: "Upload session key mismatch." });
    }
    if (sessionRow.status === "completed") {
      return res.status(409).json({ error: "This upload has already been registered." });
    }
    if (sessionRow.status !== "pending") {
      return res.status(410).json({ error: "This upload session was cancelled or rejected. Please re-upload." });
    }
    if (new Date(sessionRow.expires_at).getTime() + 5 * 60 * 1000 < Date.now()) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "session_expired");
      return res.status(410).json({ error: "Upload session expired. Please upload the video again." });
    }

    // Enforce account status, cooldown & 24h upload quota
    await checkCreatorUploadQuota(userId, creator, pool, { actorIsAdmin: isAdminActing });

    // 2. Verify that r2Key extension is allowed
    const r2Ext = path.extname(cleanR2Key).toLowerCase().replace(".", "");
    if (!ALLOWED_VIDEO_EXTENSIONS.includes(r2Ext)) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "bad_extension");
      return res.status(400).json({ error: "Invalid video file extension in cloud key." });
    }

    // 3. Reject duplicate completion calls reusing an already-registered message_id
    const existingVid = await pool.query("SELECT 1 FROM videos WHERE message_id = $1 LIMIT 1", [cleanInternalId]);
    if (existingVid.rows.length > 0) {
      return res.status(409).json({ error: "This upload has already been registered." });
    }

    // 3B. Optional Media Studio Render Pass (only runs when user edited video / added audio / overlays / captions)
    const cleanSourceKey = sourceKey ? String(sourceKey).trim().replace(/^\/+/, "") : "";
    const cleanOverlayKey = overlayKey ? String(overlayKey).trim().replace(/^\/+/, "") : "";
    const validSourceKey = cleanSourceKey && cleanSourceKey.startsWith(`tmp/studio_src_${cleanInternalId}.`)
      ? cleanSourceKey
      : null;
    const validOverlayKey = cleanOverlayKey && cleanOverlayKey === `tmp/studio_ov_${cleanInternalId}.png`
      ? cleanOverlayKey
      : null;

    const shouldRenderStudio = Boolean(
      validSourceKey || hasMeaningfulStudioEdits(studio_edits, { hasOverlay: Boolean(validOverlayKey) })
    );

    if (shouldRenderStudio) {
      const renderSourceKey = validSourceKey || cleanR2Key;
      try {
        const srcCheck = await verifyR2MediaPayload(renderSourceKey, {
          expectedKind: "video",
          minBytes: MIN_VIDEO_BYTES,
          maxBytes: MAX_POST_VIDEO_BYTES,
          minDuration: 1,
          maxDuration: 3600,
          probeVideo: false
        });
        if (!srcCheck.ok) {
          if (validSourceKey) await deleteR2ObjectByUrlOrKey(validSourceKey).catch(() => {});
          if (validOverlayKey) await deleteR2ObjectByUrlOrKey(validOverlayKey).catch(() => {});
          await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, srcCheck.reason);
          return res.status(srcCheck.statusCode || 400).json({ error: srcCheck.error });
        }

        await callEngineStudioRender({
          sourceR2Key: renderSourceKey,
          outputR2Key: cleanR2Key,
          thumbR2Key: sessionRow.thumb_key || `thumbs/internal_${cleanInternalId}.jpg`,
          overlayR2Key: validOverlayKey,
          sourceKind: "video",
          edits: studio_edits || {}
        });
      } catch (renderErr) {
        console.error("[CREATOR COMPLETE STUDIO RENDER ERROR]", renderErr.message);
        if (validSourceKey) await deleteR2ObjectByUrlOrKey(validSourceKey).catch(() => {});
        if (validOverlayKey) await deleteR2ObjectByUrlOrKey(validOverlayKey).catch(() => {});
        await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "studio_render_failed");
        return res.status(502).json({
          error: "Could not apply studio edits to your video. Please try again."
        });
      } finally {
        if (validSourceKey && validSourceKey !== cleanR2Key) {
          deleteR2ObjectByUrlOrKey(validSourceKey).catch(() => {});
        }
        if (validOverlayKey) {
          deleteR2ObjectByUrlOrKey(validOverlayKey).catch(() => {});
        }
      }
    }

    // 4. Deep server-side R2 media verification: HeadObject + byte bounds + binary magic bytes + ffprobe real video stream & duration!
    const mediaCheck = await verifyR2MediaPayload(cleanR2Key, {
      expectedKind: "video",
      minBytes: MIN_VIDEO_BYTES,
      maxBytes: MAX_POST_VIDEO_BYTES,
      minDuration: 2,
      maxDuration: 3600,
      probeVideo: true
    });
    if (!mediaCheck.ok) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, mediaCheck.reason);
      return res.status(mediaCheck.statusCode || 400).json({ error: mediaCheck.error });
    }

    const verifiedDuration = Number(mediaCheck.duration || 0) > 0
      ? Number(mediaCheck.duration)
      : Number(req.body.duration || 0);
    const isManagedCreator = Boolean(creator.is_managed);
    let isVip = is_premium === true || is_premium === "true" || String(category).toLowerCase() === "premium" || cleanR2Key.startsWith("premium/");

    // 🛑 Rule: For managed creators, any posted video above 90sec should default to premium, and clips <= 90s must NOT be VIP
    if (isManagedCreator) {
      if (verifiedDuration > 90) {
        isVip = true;
        console.log(`💎 [CREATOR COMPLETE] Probed duration ${verifiedDuration.toFixed(1)}s > 90s for managed creator @${creator.username}. Defaulted to 'premium'.`);
      } else if (verifiedDuration > 0 && verifiedDuration <= 90) {
        isVip = false;
        console.log(`⏱️ [CREATOR COMPLETE] Probed duration ${verifiedDuration.toFixed(1)}s <= 90s for managed creator @${creator.username}. Demoted to public.`);
      }
    }

    if (isVip) {
      try {
        assertVipPublishAllowed(creator);
      } catch (vipErr) {
        await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "vip_not_allowed");
        throw vipErr;
      }
      if (!isManagedCreator && !cleanR2Key.startsWith("premium/")) {
        await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "vip_key_mismatch");
        return res.status(403).json({ error: "VIP video must be uploaded using a VIP presigned URL." });
      }
    }

    // 5. Verify uploaded thumbnail image signature (or regenerate cleanly server-side from the verified video)
    const resolvedThumbKey = `thumbs/internal_${cleanInternalId}.jpg`;
    let thumbValid = false;
    try {
      const thumbCheck = await verifyR2MediaPayload(resolvedThumbKey, {
        expectedKind: "image",
        minBytes: 256,
        maxBytes: MAX_THUMB_BYTES,
        probeVideo: false
      });
      if (thumbCheck.ok) {
        thumbValid = true;
      } else if (thumbCheck.reason !== "missing") {
        // Fake/malicious payload placed in thumbnail slot -> purge immediately and generate clean JPEG server-side
        await deleteR2ObjectByUrlOrKey(resolvedThumbKey).catch(() => {});
      }
    } catch (_) {}
    if (!thumbValid) {
      try {
        await ensureVideoThumbnailInR2(cleanR2Key, resolvedThumbKey);
      } catch (thumbErr) {
        console.warn("[CREATOR COMPLETE] Server thumbnail check warning:", thumbErr.message);
      }
    }

    // Ensure creator exists in users table
    try {
      await pool.query(
        `INSERT INTO users (user_id, username, full_name)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE 
         SET username = EXCLUDED.username, full_name = EXCLUDED.full_name`,
        [creator.id, creator.username, creator.display_name || creator.username]
      );
    } catch (uErr) {
      console.warn("[CREATOR COMPLETE] Could not sync to users table:", uErr.message);
    }

    const safeCategory = isVip ? "premium" : "community";
    let sanitizedCaption = caption ? sanitizeAiCaption(String(caption).trim()).slice(0, 1000) : "";
    if (isAiRefusal(sanitizedCaption)) {
      console.warn(`[CREATOR UPLOAD] ⚠️ Filtered AI refusal caption: '${sanitizedCaption}'. Replacing with fallback.`);
      sanitizedCaption = "Exclusive creator drop 🔥 Catch the full view now 👀";
    }
    const savedCloudflareId = `r2:${cleanR2Key}`;

    // 6. Atomic transactional commit with per-user advisory lock (eliminates parallel-tab quota race & double-claim)
    const client = await pool.connect();
    let newVideo;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(721001, $1::int)", [Number(creator.id)]);
      await checkCreatorUploadQuota(userId, creator, client, { actorIsAdmin: isAdminActing });

      const claimRes = await client.query(
        `UPDATE media_upload_sessions
         SET status = 'completed', actual_bytes = $1, completed_at = NOW(), updated_at = NOW()
         WHERE id = $2 AND status = 'pending'
         RETURNING id`,
        [mediaCheck.contentLength, sessionRow.id]
      );
      if (claimRes.rows.length === 0) {
        const conflictErr = new Error("This upload has already been registered.");
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const insertRes = await client.query(
        `INSERT INTO videos (
           chat_id, message_id, file_id, uploader_id, category, caption, cloudflare_id, status, is_community, duration, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'ready', TRUE, $8, NOW())
         RETURNING id, chat_id, message_id, uploader_id, category, caption, cloudflare_id, is_community, duration, created_at, views, likes_count, comments_count`,
        [
          "internal",
          cleanInternalId,
          "none",
          creator.id,
          safeCategory,
          sanitizedCaption,
          savedCloudflareId,
          verifiedDuration > 0 ? Math.round(verifiedDuration * 10) / 10 : null
        ]
      );
      newVideo = insertRes.rows[0];
      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      if (txErr.statusCode === 429) {
        await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, resolvedThumbKey, "quota_exceeded_at_commit");
      }
      throw txErr;
    } finally {
      client.release();
    }

    queueBackgroundPrewatermark(newVideo);
    normalizeVideoCodecForWebInR2({
      db: pool,
      videoId: newVideo.id,
      r2VideoKey: cleanR2Key,
      thumbKey: resolvedThumbKey,
    }).catch((normErr) => {
      console.warn(`[CODEC NORMALIZE] Non-fatal warning for ${cleanInternalId}:`, normErr.message);
    });
    const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const thumbnailUrl = formatThumbnailUrl(newVideo, apiBaseUrl);
    const videoUrl = `${R2_PUBLIC_DOMAIN}/${cleanR2Key}`;

    notifyFollowersOfNewDrop(pool, {
      creatorId: creator.id,
      creatorUsername: creator.username,
      creatorName: creator.display_name || creator.username,
      messageId: newVideo.message_id,
      caption: newVideo.caption,
      thumbnailUrl,
      isPremium: isVip
    });

    return res.status(201).json({
      success: true,
      message: isVip ? "VIP Exclusive video published to R2!" : "Public video published to R2!",
      video: {
        id: newVideo.id,
        chat_id: newVideo.chat_id,
        message_id: newVideo.message_id,
        uploader_id: newVideo.uploader_id,
        uploader_name: creator.display_name || creator.username,
        uploader_handle: creator.username,
        avatar_url: creator.avatar_url || null,
        is_verified: Boolean(creator.is_verified),
        subscription_price: Number(creator.subscription_price || 0),
        category: newVideo.category,
        is_premium: Boolean(isVip),
        is_community: true,
        caption: newVideo.caption,
        duration: newVideo.duration ? Number(newVideo.duration) : null,
        views: 0,
        likes_count: 0,
        comments_count: 0,
        shares_count: 0,
        saves_count: 0,
        thumbnail_url: thumbnailUrl,
        video_url: videoUrl,
        is_group: false,
        created_at: newVideo.created_at
      }
    });
  } catch (err) {
    console.error("[CREATOR COMPLETE ERROR]", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to complete video registration",
      ...(err.retryAfterSec ? { retry_after_sec: err.retryAfterSec } : {})
    });
  }
});

/* =======================================================
   2D. CREATOR DELETE VIDEO
   DELETE /api/creator/videos/:identifier & /api/creator/video/:identifier
======================================================= */
router.delete(["/videos/:identifier", "/video/:identifier"], authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const { identifier } = req.params;

  try {
    const videoRes = await pool.query(
      `SELECT id, chat_id, message_id, uploader_id, cloudflare_id 
       FROM videos 
       WHERE message_id = $1 OR id::text = $1`,
      [String(identifier)]
    );

    if (videoRes.rows.length === 0) {
      return res.json({ success: true, message: "Video already deleted." });
    }

    const video = videoRes.rows[0];

    // Check user ownership or admin role
    const userRes = await pool.query(`SELECT role FROM app_users WHERE id = $1`, [userId]);
    const userRole = userRes.rows[0]?.role;

    if (Number(video.uploader_id) !== Number(userId) && userRole !== "admin") {
      return res.status(403).json({ error: "You are not authorized to delete this video." });
    }

    // Purge video, album siblings, interactions, and Cloudflare R2 media
    const purgeRes = await purgeVideoAndInteractions(video.message_id || video.id);

    return res.json({ 
      success: true, 
      message: "Video deleted successfully.",
      deletedCount: purgeRes.deletedCount
    });
  } catch (err) {
    console.error("[CREATOR DELETE ERROR]", err);
    return res.status(500).json({ error: "Failed to delete video." });
  }
});

/**
 * Query creator profile videos for a single tab (`posts`, `reposts`, `reels`, `premium`).
 * - `posts` / default: only the creator's own uploaded posts/albums (never mixed with reposts).
 * - `reposts`: only posts reposted by the creator.
 * - `reels`: all individual video clips (including items inside albums), ungrouped.
 * - `premium`: grouped VIP archive items (`category = 'premium'`).
 */
async function queryCreatorTabVideos({
  tab = "",
  creatorId = 0,
  creatorUsername = "",
  username = "",
  creatorTgId = null,
  canQueryReposts = false,
  legacyCondition = "",
  limit = 12,
  offset = 0,
  includeCount = false
}) {
  const cleanTab = String(tab || "").toLowerCase().trim();
  const numericCreatorId = Number(creatorId || 0);
  const ownWhereClause = `
    (
         LOWER(COALESCE(u.username, '')) = LOWER($1)
      OR LOWER(COALESCE(u.full_name, '')) = LOWER($1)
      OR LOWER(COALESCE(u.username, '')) = LOWER($2)
      OR LOWER(COALESCE(u.full_name, '')) = LOWER($2)
      OR ($3::BIGINT > 0 AND v.uploader_id = $3::BIGINT)
      OR ($4::BIGINT IS NOT NULL AND v.uploader_id = $4::BIGINT)
      ${legacyCondition}
    )
    AND (v.status = 'ready' OR v.status IS NULL)
    AND (v.status != 'flagged' AND v.status != 'deleted')
    AND (v.flags_count < 5 OR v.flags_count IS NULL)
  `;

  if (cleanTab === "reposts") {
    if (!canQueryReposts) {
      return { rows: [], total: 0, skipAlbumAttach: true };
    }
    const [vRes, cRes] = await Promise.all([
      pool.query(
        `WITH RankedReposts AS (
          SELECT v.*,
            TRUE AS is_repost_entry,
            r.created_at AS reposted_at,
            r.created_at AS sort_at,
            COALESCE(orig_au_id.username, orig_au_tg.username, orig_u.username, 'creator') AS orig_uploader_handle,
            COALESCE(orig_au_id.display_name, orig_au_tg.display_name, orig_au_id.username, orig_au_tg.username, orig_u.full_name, orig_u.username, 'Creator') AS orig_uploader_name,
            COALESCE(orig_au_id.avatar_url, orig_au_tg.avatar_url, '') AS orig_avatar_url,
            COALESCE(orig_au_id.is_verified, orig_au_tg.is_verified, TRUE) AS orig_is_verified,
            COALESCE(orig_au_id.subscription_price, orig_au_tg.subscription_price, 0) AS orig_sub_price,
            ROW_NUMBER() OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END ORDER BY r.created_at DESC) AS rn,
            1::BIGINT AS group_count
          FROM reposts r
          JOIN videos v ON v.message_id = r.message_id
          LEFT JOIN app_users orig_au_id ON orig_au_id.id::bigint = v.uploader_id
          LEFT JOIN app_users orig_au_tg ON orig_au_id.id IS NULL AND orig_au_tg.telegram_user_id = v.uploader_id
          LEFT JOIN users orig_u ON v.uploader_id = orig_u.user_id
          WHERE r.user_id = $1::BIGINT
            AND LOWER(COALESCE(v.category, '')) != 'premium'
            AND (v.status = 'ready' OR v.status IS NULL)
            AND (v.status != 'flagged' AND v.status != 'deleted')
            AND (v.flags_count < 5 OR v.flags_count IS NULL)
            AND NOT EXISTS (SELECT 1 FROM app_users b1 WHERE b1.is_banned = TRUE AND b1.id::bigint = v.uploader_id)
            AND NOT EXISTS (SELECT 1 FROM app_users b2 WHERE b2.is_banned = TRUE AND b2.telegram_user_id = v.uploader_id)
        )
        SELECT * FROM RankedReposts WHERE rn = 1 ORDER BY sort_at DESC, id DESC LIMIT $2 OFFSET $3`,
        [numericCreatorId, limit, offset]
      ).catch(() => ({ rows: [] })),
      includeCount
        ? pool.query(
            `SELECT COUNT(DISTINCT CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END)
             FROM reposts r
             JOIN videos v ON v.message_id = r.message_id
             WHERE r.user_id = $1::BIGINT
               AND LOWER(COALESCE(v.category, '')) != 'premium'
               AND (v.status = 'ready' OR v.status IS NULL)
               AND (v.status != 'flagged' AND v.status != 'deleted')
               AND (v.flags_count < 5 OR v.flags_count IS NULL)
               AND NOT EXISTS (SELECT 1 FROM app_users b1 WHERE b1.is_banned = TRUE AND b1.id::bigint = v.uploader_id)
               AND NOT EXISTS (SELECT 1 FROM app_users b2 WHERE b2.is_banned = TRUE AND b2.telegram_user_id = v.uploader_id)`,
            [numericCreatorId]
          ).catch(() => ({ rows: [{ count: 0 }] }))
        : Promise.resolve(null)
    ]);
    return {
      rows: vRes.rows || [],
      total: cRes ? Number(cRes.rows[0]?.count || 0) : null,
      skipAlbumAttach: false
    };
  }

  if (cleanTab === "reels") {
    const [vRes, cRes] = await Promise.all([
      pool.query(
        `SELECT v.*,
          COALESCE(u.username, u.full_name, $1) AS uploader_name,
          FALSE AS is_repost_entry,
          1::BIGINT AS group_count
        FROM videos v
        LEFT JOIN users u ON v.uploader_id = u.user_id
        WHERE ${ownWhereClause}
        ORDER BY v.created_at DESC, v.id DESC
        LIMIT $5 OFFSET $6`,
        [creatorUsername, username, numericCreatorId, creatorTgId, limit, offset]
      ),
      includeCount
        ? pool.query(
            `SELECT COUNT(*)
             FROM videos v
             LEFT JOIN users u ON v.uploader_id = u.user_id
             WHERE ${ownWhereClause}`,
            [creatorUsername, username, numericCreatorId, creatorTgId]
          )
        : Promise.resolve(null)
    ]);
    return {
      rows: vRes.rows || [],
      total: cRes ? Number(cRes.rows[0]?.count || 0) : null,
      skipAlbumAttach: true
    };
  }

  const categoryFilter = cleanTab === "premium" ? "AND LOWER(v.category) = 'premium'" : "";
  const [vRes, cRes] = await Promise.all([
    pool.query(
      `WITH GroupedVideos AS (
        SELECT v.*,
          COALESCE(u.username, u.full_name, $1) AS uploader_name,
          FALSE AS is_repost_entry,
          ROW_NUMBER() OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END ORDER BY v.created_at ASC, v.id ASC) AS rn,
          COUNT(*) OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END) AS group_count
        FROM videos v
        LEFT JOIN users u ON v.uploader_id = u.user_id
        WHERE ${ownWhereClause}
          ${categoryFilter}
      )
      SELECT * FROM GroupedVideos WHERE rn = 1 ORDER BY created_at DESC, id DESC LIMIT $5 OFFSET $6`,
      [creatorUsername, username, numericCreatorId, creatorTgId, limit, offset]
    ),
    includeCount
      ? pool.query(
          `SELECT COUNT(DISTINCT CASE WHEN media_group_id IS NOT NULL AND media_group_id != 'none' THEN media_group_id ELSE message_id END)
           FROM videos v
           LEFT JOIN users u ON v.uploader_id = u.user_id
           WHERE ${ownWhereClause}
             ${categoryFilter}`,
          [creatorUsername, username, numericCreatorId, creatorTgId]
        )
      : Promise.resolve(null)
  ]);
  return {
    rows: vRes.rows || [],
    total: cRes ? Number(cRes.rows[0]?.count || 0) : null,
    skipAlbumAttach: false
  };
}

/* =======================================================
   2E. WEB CREATOR 24H STORIES (UPLOAD, PUBLISH, MANAGE, VIEWERS, DELETE)
======================================================= */
router.post("/stories/presigned-url", authenticateToken, requireEmailVerified, uploadPresignLimiter, async (req, res) => {
  try {
    const { effectiveUserId, isAdminActing } = await resolveEffectiveTargetUser(req);
    const creator = await resolveStoryCreatorAndQuota(effectiveUserId, pool, { actorIsAdmin: isAdminActing });
    const {
      filename,
      filetype,
      media_type,
      fileSize,
      thumbSize,
      overlaySize,
      has_overlay,
      has_studio_edits,
      render_photo_to_video
    } = req.body || {};

    const cleanMime = String(filetype || "").toLowerCase().trim();
    const ext = path.extname(filename || "").toLowerCase().replace(".", "");
    const inferredType =
      media_type === "image" || cleanMime.startsWith("image/") || ALLOWED_IMAGE_EXTENSIONS.includes(ext)
        ? "image"
        : "video";
    const renderPhotoToVideo = Boolean(render_photo_to_video && inferredType === "image");

    const minAllowed = inferredType === "image" ? MIN_IMAGE_BYTES : MIN_VIDEO_BYTES;
    const maxAllowed = inferredType === "image" ? MAX_STORY_IMAGE_BYTES : MAX_STORY_VIDEO_BYTES;

    let signedFileSize = null;
    if (fileSize !== undefined && fileSize !== null && fileSize !== "") {
      const parsedSize = Number(fileSize);
      if (!Number.isFinite(parsedSize) || parsedSize < minAllowed) {
        return res.status(400).json({ error: "Selected story file is too small or corrupted." });
      }
      if (parsedSize > maxAllowed) {
        return res.status(400).json({
          error: inferredType === "image"
            ? "Story photo exceeds the 15MB limit."
            : "Story video exceeds the 100MB limit."
        });
      }
      signedFileSize = Math.floor(parsedSize);
    }

    let signedThumbSize = null;
    if ((inferredType === "video" || renderPhotoToVideo) && thumbSize !== undefined && thumbSize !== null && thumbSize !== "") {
      const parsedThumb = Number(thumbSize);
      if (Number.isFinite(parsedThumb) && parsedThumb >= 256 && parsedThumb <= MAX_THUMB_BYTES) {
        signedThumbSize = Math.floor(parsedThumb);
      }
    }

    let signedOverlaySize = null;
    if (has_overlay && overlaySize !== undefined && overlaySize !== null && overlaySize !== "") {
      const parsedOverlay = Number(overlaySize);
      if (Number.isFinite(parsedOverlay) && parsedOverlay >= 128 && parsedOverlay <= 12 * 1024 * 1024) {
        signedOverlaySize = Math.floor(parsedOverlay);
      }
    }

    await checkUploadSessionBudget(effectiveUserId, creator, {
      kind: "story",
      requestedBytes: signedFileSize || (inferredType === "image" ? 5 * 1024 * 1024 : 25 * 1024 * 1024),
      actorIsAdmin: isAdminActing
    });

    if (inferredType === "image") {
      if (!ext || !ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
        return res.status(400).json({
          error: `Invalid image format. Allowed: ${ALLOWED_IMAGE_EXTENSIONS.join(", ").toUpperCase()}`
        });
      }
      if (cleanMime && !cleanMime.startsWith("image/")) {
        return res.status(400).json({ error: "Invalid image MIME type." });
      }
    } else {
      if (!ext || !ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
        return res.status(400).json({
          error: `Invalid video format. Allowed: ${ALLOWED_VIDEO_EXTENSIONS.join(", ").toUpperCase()}`
        });
      }
      if (cleanMime && !ALLOWED_VIDEO_MIMES.includes(cleanMime) && !cleanMime.startsWith("video/")) {
        return res.status(400).json({ error: "Invalid video MIME type." });
      }
    }

    const presigned = await generateStoryPresignedUploadUrls({
      username: creator.username,
      originalName: filename || (inferredType === "image" ? "story.jpg" : "story.mp4"),
      mediaType: inferredType,
      mimeType: cleanMime,
      fileSize: signedFileSize,
      thumbSize: signedThumbSize,
      overlaySize: signedOverlaySize,
      includeOverlay: Boolean(has_overlay),
      hasStudioEdits: Boolean(has_studio_edits || has_overlay),
      renderPhotoToVideo,
      expiresInSeconds: 900
    });

    await pool.query(
      `INSERT INTO media_upload_sessions (
         internal_id, user_id, kind, media_type, category, is_vip, r2_key, thumb_key,
         expected_bytes, expected_mime, status, client_ip, expires_at
       ) VALUES ($1, $2, 'story', $3, 'story', FALSE, $4, $5, $6, $7, 'pending', $8, $9)`,
      [
        presigned.internalId,
        creator.id,
        presigned.mediaType,
        presigned.r2Key,
        presigned.thumbKey || null,
        signedFileSize || 0,
        presigned.mimeType,
        req.ip || null,
        presigned.expiresAt
      ]
    );

    return res.json({ success: true, ...presigned });
  } catch (err) {
    console.error("[STORY PRESIGNED ERROR]", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to initialize story upload",
      ...(err.requires_creator ? { requires_creator: true } : {}),
      ...(err.retryAfterSec ? { retry_after_sec: err.retryAfterSec } : {})
    });
  }
});

router.post("/stories", authenticateToken, requireEmailVerified, uploadCompleteLimiter, async (req, res) => {
  try {
    const { effectiveUserId, isAdminActing } = await resolveEffectiveTargetUser(req);
    const creator = await resolveStoryCreatorAndQuota(effectiveUserId, pool, { actorIsAdmin: isAdminActing });
    const {
      internalId,
      r2Key,
      thumbKey,
      sourceKey,
      overlayKey,
      source_kind,
      studio_edits,
      media_type,
      duration,
      sound_title,
      caption,
      highlight_id,
      new_highlight_title
    } = req.body || {};

    if (!internalId || !r2Key) {
      return res.status(400).json({ error: "Missing story upload parameters." });
    }

    const cleanInternalId = String(internalId).trim();
    const cleanR2Key = String(r2Key).trim().replace(/^\/+/, "");
    const safeUsername = String(creator.username || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");

    if (!/^story_\d+_\d{4}$/.test(cleanInternalId)) {
      return res.status(400).json({ error: "Invalid story upload ID." });
    }
    if (!cleanR2Key.startsWith(`stories/${safeUsername}/`)) {
      return res.status(403).json({ error: "Story storage path does not match your creator account." });
    }
    if (path.basename(cleanR2Key, path.extname(cleanR2Key)) !== cleanInternalId) {
      return res.status(400).json({ error: "Story key mismatch." });
    }

    // Verify bound upload session in PostgreSQL (prevents replay / fake keys / orphaned uploads)
    const sessRes = await pool.query(
      `SELECT id, user_id, kind, media_type, r2_key, thumb_key, status, expires_at
       FROM media_upload_sessions
       WHERE internal_id = $1
       LIMIT 1`,
      [cleanInternalId]
    );
    if (sessRes.rows.length === 0) {
      return res.status(403).json({ error: "Story upload session not found or expired. Please share again." });
    }
    const sessionRow = sessRes.rows[0];
    if (Number(sessionRow.user_id) !== Number(creator.id) && !isAdminActing && creator.role !== "admin") {
      return res.status(403).json({ error: "Story upload session does not belong to your account." });
    }
    if (sessionRow.kind !== "story" || sessionRow.r2_key !== cleanR2Key) {
      return res.status(400).json({ error: "Story session key mismatch." });
    }
    if (sessionRow.status === "completed") {
      return res.status(409).json({ error: "This story has already been published." });
    }
    if (sessionRow.status !== "pending") {
      return res.status(410).json({ error: "This story upload was cancelled or rejected. Please try again." });
    }
    if (new Date(sessionRow.expires_at).getTime() + 5 * 60 * 1000 < Date.now()) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "session_expired");
      return res.status(410).json({ error: "Story upload session expired. Please upload again." });
    }

    const r2Ext = path.extname(cleanR2Key).toLowerCase().replace(".", "");
    const normalizedMediaType = media_type === "image" || ALLOWED_IMAGE_EXTENSIONS.includes(r2Ext) ? "image" : "video";
    if (normalizedMediaType === "image" && !ALLOWED_IMAGE_EXTENSIONS.includes(r2Ext)) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "bad_image_ext");
      return res.status(400).json({ error: "Unsupported story image extension." });
    }
    if (normalizedMediaType === "video" && !ALLOWED_VIDEO_EXTENSIONS.includes(r2Ext)) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "bad_video_ext");
      return res.status(400).json({ error: "Unsupported story video extension." });
    }

    const cleanSourceKey = sourceKey ? String(sourceKey).trim().replace(/^\/+/, "") : "";
    const cleanOverlayKey = overlayKey ? String(overlayKey).trim().replace(/^\/+/, "") : "";
    const validSourceKey = cleanSourceKey && cleanSourceKey.startsWith(`tmp/studio_src_${cleanInternalId}.`)
      ? cleanSourceKey
      : null;
    const validOverlayKey = cleanOverlayKey && cleanOverlayKey === `tmp/studio_ov_${cleanInternalId}.png`
      ? cleanOverlayKey
      : null;
    const effectiveSourceKind = source_kind === "image" ? "image" : "video";
    const shouldRenderStoryStudio = Boolean(
      validSourceKey ||
      hasMeaningfulStudioEdits(studio_edits, {
        hasOverlay: Boolean(validOverlayKey),
        isPhotoToVideo: effectiveSourceKind === "image" && normalizedMediaType === "video"
      })
    );

    if (shouldRenderStoryStudio && normalizedMediaType === "video") {
      const renderSourceKey = validSourceKey || cleanR2Key;
      try {
        const srcCheck = await verifyR2MediaPayload(renderSourceKey, {
          expectedKind: effectiveSourceKind,
          minBytes: effectiveSourceKind === "image" ? MIN_IMAGE_BYTES : MIN_VIDEO_BYTES,
          maxBytes: effectiveSourceKind === "image" ? MAX_STORY_IMAGE_BYTES : MAX_STORY_VIDEO_BYTES,
          minDuration: 1,
          maxDuration: 600,
          probeVideo: false
        });
        if (!srcCheck.ok) {
          if (validSourceKey) await deleteR2ObjectByUrlOrKey(validSourceKey).catch(() => {});
          if (validOverlayKey) await deleteR2ObjectByUrlOrKey(validOverlayKey).catch(() => {});
          await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, srcCheck.reason);
          return res.status(srcCheck.statusCode || 400).json({ error: srcCheck.error });
        }

        await callEngineStudioRender({
          sourceR2Key: renderSourceKey,
          outputR2Key: cleanR2Key,
          thumbR2Key: sessionRow.thumb_key || `thumbs/story_${cleanInternalId}.jpg`,
          overlayR2Key: validOverlayKey,
          sourceKind: effectiveSourceKind,
          edits: studio_edits || {}
        });
      } catch (renderErr) {
        console.error("[STORY STUDIO RENDER ERROR]", renderErr.message);
        if (validSourceKey) await deleteR2ObjectByUrlOrKey(validSourceKey).catch(() => {});
        if (validOverlayKey) await deleteR2ObjectByUrlOrKey(validOverlayKey).catch(() => {});
        await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, "studio_render_failed");
        return res.status(502).json({
          error: "Could not apply studio edits to your story. Please try again."
        });
      } finally {
        if (validSourceKey && validSourceKey !== cleanR2Key) {
          deleteR2ObjectByUrlOrKey(validSourceKey).catch(() => {});
        }
        if (validOverlayKey) {
          deleteR2ObjectByUrlOrKey(validOverlayKey).catch(() => {});
        }
      }
    }

    const minBytes = normalizedMediaType === "image" ? MIN_IMAGE_BYTES : MIN_VIDEO_BYTES;
    const maxBytes = normalizedMediaType === "image" ? MAX_STORY_IMAGE_BYTES : MAX_STORY_VIDEO_BYTES;

    // Deep server-side verification: HeadObject + magic bytes + (for video) real ffprobe stream & 1s–90s duration cap!
    const mediaCheck = await verifyR2MediaPayload(cleanR2Key, {
      expectedKind: normalizedMediaType,
      minBytes,
      maxBytes,
      minDuration: 1,
      maxDuration: 90,
      probeVideo: normalizedMediaType === "video"
    });
    if (!mediaCheck.ok) {
      await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, sessionRow.thumb_key, mediaCheck.reason);
      return res.status(mediaCheck.statusCode || 400).json({ error: mediaCheck.error });
    }

    const finalMediaUrl = `${R2_PUBLIC_DOMAIN}/${cleanR2Key}`;
    const existingDup = await pool.query(
      `SELECT id FROM creator_stories WHERE video_url = $1 LIMIT 1`,
      [finalMediaUrl]
    );
    if (existingDup.rows.length > 0) {
      return res.status(409).json({ error: "This story has already been published." });
    }

    let finalThumbUrl = normalizedMediaType === "image" ? finalMediaUrl : null;
    const expectedStoryThumbKey = `thumbs/story_${cleanInternalId}.jpg`;
    if (normalizedMediaType === "video") {
      let validClientThumb = false;
      const cleanThumbKey = thumbKey ? String(thumbKey).trim().replace(/^\/+/, "") : expectedStoryThumbKey;
      if (cleanThumbKey === expectedStoryThumbKey) {
        const thumbCheck = await verifyR2MediaPayload(cleanThumbKey, {
          expectedKind: "image",
          minBytes: 256,
          maxBytes: MAX_THUMB_BYTES,
          probeVideo: false
        }).catch(() => ({ ok: false, reason: "missing" }));
        if (thumbCheck.ok) {
          validClientThumb = true;
          finalThumbUrl = `${R2_PUBLIC_DOMAIN}/${cleanThumbKey}`;
        } else if (thumbCheck.reason !== "missing") {
          await deleteR2ObjectByUrlOrKey(cleanThumbKey).catch(() => {});
        }
      }
      if (!validClientThumb) {
        try {
          const genThumb = await ensureVideoThumbnailInR2(cleanR2Key, expectedStoryThumbKey);
          if (genThumb) finalThumbUrl = `${R2_PUBLIC_DOMAIN}/${expectedStoryThumbKey}`;
        } catch (_) {}
      }
    }

    const rawDuration = normalizedMediaType === "video" && Number(mediaCheck.duration || 0) > 0
      ? Number(mediaCheck.duration)
      : Number(duration || 0);
    const safeDuration = normalizedMediaType === "image"
      ? (rawDuration >= 3 && rawDuration <= 15 ? Math.round(rawDuration * 10) / 10 : 6.0)
      : (rawDuration >= 1 && rawDuration <= 90 ? Math.round(rawDuration * 10) / 10 : 15.0);

    let safeCaption = caption ? sanitizeAiCaption(String(caption).trim()).slice(0, 220) : "";
    if (isAiRefusal(safeCaption)) safeCaption = "";

    let safeSoundTitle = sound_title ? sanitizeAiCaption(String(sound_title).trim()).slice(0, 80) : "";
    if (!safeSoundTitle || isAiRefusal(safeSoundTitle)) {
      safeSoundTitle = normalizedMediaType === "image" ? "Photo Story" : "Original Sound";
    }

    // Atomic transactional commit with per-user advisory lock (stops parallel story-spam races)
    const client = await pool.connect();
    let insertedStoryRow;
    let updatedHighlight = null;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(721002, $1::int)", [Number(creator.id)]);
      await resolveStoryCreatorAndQuota(effectiveUserId, client, { actorIsAdmin: isAdminActing });

      const claimRes = await client.query(
        `UPDATE media_upload_sessions
         SET status = 'completed', actual_bytes = $1, completed_at = NOW(), updated_at = NOW()
         WHERE id = $2 AND status = 'pending'
         RETURNING id`,
        [mediaCheck.contentLength, sessionRow.id]
      );
      if (claimRes.rows.length === 0) {
        const conflictErr = new Error("This story has already been published.");
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      await client.query(
        `UPDATE creator_stories SET is_active = FALSE, is_archived = TRUE WHERE LOWER(username) = LOWER($1) AND expires_at <= NOW()`,
        [creator.username]
      );

      const insertRes = await client.query(
        `INSERT INTO creator_stories (
           creator_id, username, video_url, thumbnail_url, media_type, caption, duration, sound_title, expires_at, is_active, is_archived
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW() + INTERVAL '24 hours', TRUE, TRUE)
         RETURNING *`,
        [
          creator.id,
          creator.username,
          finalMediaUrl,
          finalThumbUrl,
          normalizedMediaType,
          safeCaption,
          safeDuration,
          safeSoundTitle
        ]
      );
      insertedStoryRow = insertRes.rows[0];

      const createdStoryMapped = mapStoryRow({
        ...insertedStoryRow,
        display_name: creator.display_name || creator.username,
        avatar_url: creator.avatar_url
      });

      if (highlight_id && !isNaN(Number(highlight_id))) {
        const hlRes = await client.query(
          `SELECT * FROM creator_story_highlights WHERE id = $1 AND LOWER(username) = LOWER($2) AND is_active = TRUE`,
          [Number(highlight_id), creator.username]
        );
        if (hlRes.rows.length > 0) {
          const hl = hlRes.rows[0];
          const nextIds = [...(hl.story_ids || [])];
          if (!nextIds.includes(createdStoryMapped.id) && nextIds.length < MAX_STORIES_PER_HIGHLIGHT) {
            nextIds.push(createdStoryMapped.id);
          }
          const upRes = await client.query(
            `UPDATE creator_story_highlights
             SET story_ids = $1, cover_url = COALESCE(NULLIF(cover_url, ''), $2), updated_at = NOW()
             WHERE id = $3
             RETURNING *`,
            [nextIds, finalThumbUrl || creator.avatar_url || "/assets/default-avatar.png", hl.id]
          );
          const hlStoriesRes = await client.query(
            `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
             FROM creator_stories WHERE id = ANY($1::INT[]) ORDER BY created_at ASC`,
            [upRes.rows[0].story_ids]
          );
          const hlStories = hlStoriesRes.rows.map((st) => mapStoryRow(st));
          updatedHighlight = { ...upRes.rows[0], stories: hlStories, story_count: hlStories.length };
        }
      } else if (new_highlight_title && String(new_highlight_title).trim()) {
        const hlCountRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM creator_story_highlights WHERE LOWER(username) = LOWER($1) AND is_active = TRUE`,
          [creator.username]
        );
        if (Number(hlCountRes.rows[0]?.cnt || 0) < MAX_MANUAL_HIGHLIGHTS_PER_CREATOR || creator.role === "admin") {
          const cleanHlTitle = String(new_highlight_title).trim().slice(0, 60);
          const cover = finalThumbUrl || creator.avatar_url || "/assets/default-avatar.png";
          const newHlRes = await client.query(
            `INSERT INTO creator_story_highlights (
               creator_id, username, title, cover_url, story_ids, is_active, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, TRUE, NOW(), NOW())
             RETURNING *`,
            [creator.id, creator.username, cleanHlTitle, cover, [createdStoryMapped.id]]
          );
          updatedHighlight = { ...newHlRes.rows[0], stories: [createdStoryMapped], story_count: 1 };
        }
      }

      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK").catch(() => {});
      if (txErr.statusCode === 429) {
        await rejectUploadSessionAndPurgeR2(sessionRow.id, cleanR2Key, expectedStoryThumbKey, "quota_exceeded_at_commit");
      }
      throw txErr;
    } finally {
      client.release();
    }

    const createdStory = mapStoryRow({
      ...insertedStoryRow,
      display_name: creator.display_name || creator.username,
      avatar_url: creator.avatar_url
    });

    if (normalizedMediaType === "video") {
      normalizeVideoCodecForWebInR2({
        db: pool,
        storyId: createdStory.id,
        r2VideoKey: cleanR2Key,
        thumbKey: expectedStoryThumbKey,
      }).catch((normErr) => {
        console.warn(`[STORY CODEC NORMALIZE] Non-fatal warning for ${cleanInternalId}:`, normErr.message);
      });
    }

    invalidateActiveStoriesCache();

    return res.status(201).json({
      success: true,
      story: createdStory,
      highlight: updatedHighlight
    });
  } catch (err) {
    console.error("[CREATE WEB STORY ERROR]", err);
    return res.status(err.statusCode || 500).json({
      error: err.message || "Failed to publish story",
      ...(err.requires_creator ? { requires_creator: true } : {}),
      ...(err.retryAfterSec ? { retry_after_sec: err.retryAfterSec } : {})
    });
  }
});

router.get("/stories/manage", authenticateToken, async (req, res) => {
  try {
    const { effectiveUserId } = await resolveEffectiveTargetUser(req);
    const userRes = await pool.query(
      `SELECT id, username, display_name, avatar_url, role FROM app_users WHERE id = $1`,
      [effectiveUserId]
    );
    if (userRes.rows.length === 0) return res.status(401).json({ error: "User not found" });
    const me = userRes.rows[0];

    const [activeRes, archivedCountRes, hlRes] = await Promise.all([
      pool.query(
        `SELECT s.id, s.creator_id, s.username, s.video_url, s.thumbnail_url,
                COALESCE(s.media_type, 'video') AS media_type, s.caption, s.duration, s.sound_title,
                s.created_at, s.expires_at, s.is_active,
                COUNT(DISTINCT CASE WHEN v.user_id <> $1 THEN v.user_id END)::int AS views_count
         FROM creator_stories s
         LEFT JOIN creator_story_views v ON v.story_id = s.id
         WHERE (s.creator_id = $1 OR LOWER(s.username) = LOWER($2))
           AND s.is_active = TRUE AND s.expires_at > NOW()
         GROUP BY s.id
         ORDER BY s.created_at DESC`,
        [me.id, me.username]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt FROM creator_stories WHERE creator_id = $1 OR LOWER(username) = LOWER($2)`,
        [me.id, me.username]
      ),
      pool.query(
        `SELECT id, creator_id, username, title, cover_url, story_ids, is_active, created_at, updated_at
         FROM creator_story_highlights
         WHERE LOWER(username) = LOWER($1) AND is_active = TRUE
         ORDER BY updated_at DESC, id DESC`,
        [me.username]
      )
    ]);

    const activeStories = activeRes.rows.map((s) => mapStoryRow({
      ...s,
      display_name: me.display_name || me.username,
      avatar_url: me.avatar_url
    }));

    const hlRows = hlRes.rows || [];
    let highlights = [];
    if (hlRows.length > 0) {
      const allIds = [...new Set(hlRows.flatMap((h) => h.story_ids || []))];
      const stMap = new Map();
      if (allIds.length > 0) {
        const sRes = await pool.query(
          `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
           FROM creator_stories WHERE id = ANY($1::INT[])`,
          [allIds]
        );
        sRes.rows.forEach((st) => stMap.set(st.id, mapStoryRow(st)));
      }
      highlights = hlRows
        .map((h) => {
          const stList = (h.story_ids || []).map((sid) => stMap.get(sid)).filter(Boolean);
          return {
            ...h,
            cover_url: h.cover_url || stList[0]?.thumbnail_url || me.avatar_url || "/assets/default-avatar.png",
            stories: stList,
            story_count: stList.length
          };
        })
        .filter((h) => h.story_count > 0);
    }

    return res.json({
      active_stories: activeStories,
      archived_count: Number(archivedCountRes.rows[0]?.cnt || 0),
      highlights
    });
  } catch (err) {
    console.error("[MANAGE STORIES ERROR]", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to load your stories and highlights" });
  }
});

router.get("/stories/:storyId/viewers", authenticateToken, async (req, res) => {
  const storyId = Number(req.params.storyId);
  if (!storyId || isNaN(storyId)) return res.status(400).json({ error: "Invalid story ID" });

  try {
    const [storyRes, meRes] = await Promise.all([
      pool.query(`SELECT id, creator_id, username FROM creator_stories WHERE id = $1`, [storyId]),
      pool.query(`SELECT id, username, role FROM app_users WHERE id = $1`, [req.user.id])
    ]);
    if (storyRes.rows.length === 0) return res.status(404).json({ error: "Story not found" });
    if (meRes.rows.length === 0) return res.status(401).json({ error: "User not found" });

    const story = storyRes.rows[0];
    const me = meRes.rows[0];
    const isOwner =
      me.role === "admin" ||
      (story.creator_id && Number(story.creator_id) === Number(me.id)) ||
      String(story.username || "").toLowerCase() === String(me.username || "").toLowerCase();
    if (!isOwner) {
      return res.status(403).json({ error: "Only the story creator can view viewers" });
    }

    const viewersRes = await pool.query(
      `SELECT u.id, u.username, u.display_name, u.avatar_url, u.is_verified, v.viewed_at
       FROM creator_story_views v
       JOIN app_users u ON u.id = v.user_id
       WHERE v.story_id = $1
         AND ($2::BIGINT IS NULL OR v.user_id <> $2::BIGINT)
       ORDER BY v.viewed_at DESC
       LIMIT 100`,
      [storyId, story.creator_id || me.id]
    );

    return res.json({
      story_id: storyId,
      views_count: viewersRes.rows.length,
      viewers: viewersRes.rows
    });
  } catch (err) {
    console.error("[STORY VIEWERS ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch story viewers" });
  }
});

router.delete("/stories/:storyId", authenticateToken, async (req, res) => {
  const storyId = Number(req.params.storyId);
  if (!storyId || isNaN(storyId)) return res.status(400).json({ error: "Invalid story ID" });

  try {
    const [storyRes, meRes] = await Promise.all([
      pool.query(`SELECT id, creator_id, username, video_url, thumbnail_url FROM creator_stories WHERE id = $1`, [storyId]),
      pool.query(`SELECT id, username, role FROM app_users WHERE id = $1`, [req.user.id])
    ]);
    if (storyRes.rows.length === 0) {
      return res.json({ success: true, deleted_id: storyId });
    }
    if (meRes.rows.length === 0) return res.status(401).json({ error: "User not found" });

    const story = storyRes.rows[0];
    const me = meRes.rows[0];
    const isOwner =
      me.role === "admin" ||
      (story.creator_id && Number(story.creator_id) === Number(me.id)) ||
      String(story.username || "").toLowerCase() === String(me.username || "").toLowerCase();
    if (!isOwner) {
      return res.status(403).json({ error: "You are not authorized to delete this story" });
    }

    // Remove story ID from any highlight reels and clean empty reels
    await pool.query(
      `UPDATE creator_story_highlights
       SET story_ids = array_remove(story_ids, $1::INT),
           updated_at = NOW()
       WHERE $1::INT = ANY(story_ids)`,
      [storyId]
    );
    await pool.query(
      `UPDATE creator_story_highlights
       SET is_active = FALSE
       WHERE COALESCE(array_length(story_ids, 1), 0) = 0 AND is_active = TRUE`
    );

    await pool.query(`DELETE FROM creator_stories WHERE id = $1`, [storyId]);

    if (story.video_url) deleteR2ObjectByUrlOrKey(story.video_url).catch(() => {});
    if (story.thumbnail_url && story.thumbnail_url !== story.video_url) {
      deleteR2ObjectByUrlOrKey(story.thumbnail_url).catch(() => {});
    }

    invalidateActiveStoriesCache();

    return res.json({ success: true, deleted_id: storyId });
  } catch (err) {
    console.error("[DELETE STORY ERROR]", err);
    return res.status(500).json({ error: "Failed to delete story" });
  }
});

/* =======================================================
   3. GET PUBLIC USER / CREATOR PROFILE
   GET /api/creator/:username
======================================================= */
router.get("/:username", optionalAuth, async (req, res) => {
  const { username } = req.params;
  if (!username) return res.status(400).json({ error: "Username required" });

  try {
    // 1. Search in app_users (use indexed numeric match only when param is numeric)
    const isNumericTarget = /^-?\d+$/.test(String(username).trim());
    let creatorQuery = await pool.query(
      `SELECT id, username, email, avatar_url, role, is_premium, settings,
              is_creator, COALESCE(is_managed, FALSE) AS is_managed,
              COALESCE(is_userbot, FALSE) AS is_userbot,
              COALESCE(is_banned, FALSE) AS is_banned, ban_reason,
              COALESCE(stars_balance, 0)::int AS stars_balance,
              COALESCE(earned_stars, 0)::int AS earned_stars,
              (password_hash IS NOT NULL) AS has_password,
              telegram_user_id, source_channel, display_name, creator_bio, banner_url, creator_category, 
              subscription_price, social_links, is_verified, location, website, created_at,
              public_telegram_channel_id, public_telegram_username, public_telegram_url, public_telegram_created_at,
              COALESCE(email_verified, FALSE) as email_verified, COALESCE(kyc_status, 'unverified') as kyc_status
       FROM app_users 
       WHERE LOWER(username) = LOWER($1) 
          OR LOWER(COALESCE(display_name, '')) = LOWER($1)
          OR source_channel = $1
          ${isNumericTarget ? "OR telegram_user_id = $1::BIGINT OR id = $1::BIGINT" : ""}`,
      [username]
    );

    let creator = null;

    if (creatorQuery.rows.length > 0) {
      creator = creatorQuery.rows[0];
    } else {
      // 2. Check if username or full_name matches an uploader from telegram users table
      const tgUserQuery = await pool.query(
        `SELECT user_id, username, full_name, created_at 
         FROM users 
         WHERE LOWER(COALESCE(username, '')) = LOWER($1) OR LOWER(COALESCE(full_name, '')) = LOWER($1)`,
        [username]
      );

      if (tgUserQuery.rows.length > 0) {
        const tgUser = tgUserQuery.rows[0];
        const tgUsername = tgUser.username ? tgUser.username.toLowerCase().replace(/[^a-z0-9_]/g, '') : `tg_${tgUser.user_id}`;
        const uCheck = await pool.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)", [tgUsername]);
        const safeUname = uCheck.rows.length > 0 ? `${tgUsername}_${tgUser.user_id.toString().slice(-4)}` : tgUsername;
        const displayName = tgUser.full_name || tgUser.username || username;

        try {
          const starPrices = [500, 700, 800, 1000];
          const randPrice = starPrices[Math.floor(Math.random() * starPrices.length)];
          const insertRes = await pool.query(
            `INSERT INTO app_users (
               username, display_name, email, is_creator, is_managed, 
               telegram_user_id, creator_category, subscription_price, is_verified, 
               banner_url, creator_bio, avatar_url
             ) VALUES ($1, $2, $3, TRUE, TRUE, $4, 'Creator', $5, TRUE, 
               'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80',
               'Official creator channel. Catch all exclusive drops and daily previews here.',
               $6
             )
             ON CONFLICT (telegram_user_id) DO UPDATE 
             SET is_creator = TRUE, is_managed = TRUE
             RETURNING id, username, avatar_url, role, is_premium, settings, is_creator, is_managed, telegram_user_id, display_name, creator_bio, banner_url, creator_category, subscription_price, social_links, is_verified, location, website, created_at`,
            [safeUname, displayName, `tg_${tgUser.user_id}@internal.naijahomemade.com`, tgUser.user_id, randPrice, `/api/avatar?user_id=${tgUser.user_id}`]
          );
          creator = insertRes.rows[0];
        } catch (uErr) {
          const starPrices = [500, 700, 800, 1000];
          const randPrice = starPrices[Math.floor(Math.random() * starPrices.length)];
          creator = {
            id: tgUser.user_id,
            username: safeUname,
            display_name: displayName,
            avatar_url: `/api/avatar?user_id=${tgUser.user_id}`,
            banner_url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80",
            creator_bio: "Official creator channel. Catch all exclusive drops and daily previews here.",
            creator_category: "Featured Creator",
            subscription_price: randPrice,
            social_links: tgUser.username ? { telegram: `https://t.me/${tgUser.username}` } : {},
            is_creator: true,
            is_managed: true,
            is_verified: true,
            location: "Lagos, Nigeria",
            website: "",
            created_at: tgUser.created_at
          };
        }
      } else {
        // Synthesize profile from videos if author exists in videos table
        const videoCheck = await pool.query(
          `SELECT v.uploader_id, COALESCE(u.username, u.full_name, 'Member') as uploader_name 
           FROM videos v LEFT JOIN users u ON v.uploader_id = u.user_id
           WHERE LOWER(COALESCE(u.username, '')) = LOWER($1) 
              OR LOWER(COALESCE(u.full_name, '')) = LOWER($1)
           LIMIT 1`,
          [username]
        );

        if (videoCheck.rows.length > 0) {
          const row = videoCheck.rows[0];
          const rawId = row.uploader_id || Date.now();
          const cleanUname = username.toLowerCase().replace(/[^a-z0-9_]/g, '') || `creator_${rawId}`;
          const uCheck = await pool.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)", [cleanUname]);
          const safeUname = uCheck.rows.length > 0 ? `${cleanUname}_${String(rawId).slice(-4)}` : cleanUname;

          try {
            const starPrices = [500, 700, 800, 1000];
          const randPrice = starPrices[Math.floor(Math.random() * starPrices.length)];
            const insertRes = await pool.query(
              `INSERT INTO app_users (
                 username, display_name, email, is_creator, is_managed, 
                 telegram_user_id, creator_category, subscription_price, is_verified, 
                 banner_url, creator_bio, avatar_url
               ) VALUES ($1, $2, $3, TRUE, TRUE, $4, 'Creator', $5, TRUE, 
                 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80',
                 'Official creator channel. Follow for exclusive content and daily drops.',
                 $6
               )
               ON CONFLICT (telegram_user_id) DO UPDATE 
               SET is_creator = TRUE, is_managed = TRUE
               RETURNING id, username, avatar_url, role, is_premium, settings, is_creator, is_managed, telegram_user_id, display_name, creator_bio, banner_url, creator_category, subscription_price, social_links, is_verified, location, website, created_at`,
              [safeUname, row.uploader_name || username, `tg_${rawId}@internal.naijahomemade.com`, rawId, randPrice, row.uploader_id ? `/api/avatar?user_id=${row.uploader_id}` : "/assets/default-avatar.png"]
            );
            creator = insertRes.rows[0];
          } catch (vErr) {
            const starPrices = [500, 700, 800, 1000];
          const randPrice = starPrices[Math.floor(Math.random() * starPrices.length)];
            creator = {
              id: row.uploader_id || 0,
              username: username,
              display_name: row.uploader_name || username,
              avatar_url: row.uploader_id ? `/api/avatar?user_id=${row.uploader_id}` : "/assets/default-avatar.png",
              banner_url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80",
              creator_bio: "Welcome to my official creator hub. Follow for exclusive content and daily drops.",
              creator_category: "Creator",
              subscription_price: randPrice,
              social_links: {},
              is_creator: true,
              is_managed: true,
              is_verified: true,
              location: "",
              website: "",
              created_at: new Date()
            };
          }
        } else {
          return res.status(404).json({ error: "User not found" });
        }
      }
    }

    // 🟢 Canonical mapping for official VIP creator @naijaxxx (ID: 458)
    if (creator && (String(creator.id) === "458" || String(creator.username || "").toLowerCase() === "naijaxxx")) {
      creator.source_channel = "-1004344719694";
      creator.avatar_url = "/api/avatar?user_id=-1004344719694&v=canonical_v1";
    }

    // 🟢 AUTO-SYNC TELEGRAM CREATOR: Automatically grab profile pic and bio from Telegram channel/profile
    if (creator && !creator.is_userbot && (creator.is_managed || creator.telegram_user_id)) {
      const isPlaceholderBio = !creator.creator_bio || 
        creator.creator_bio.startsWith("Official creator channel") || 
        creator.creator_bio.startsWith("Official Telegram channel") || 
        creator.creator_bio.startsWith("Welcome to my official creator hub");
      const isPlaceholderAvatar = !creator.avatar_url || creator.avatar_url.includes("default-avatar");

      if (isPlaceholderBio || isPlaceholderAvatar) {
        try {
          creator = await syncTelegramCreatorProfile(creator, pool);
        } catch (syncErr) {
          console.warn("[CREATOR PROFILE] Telegram sync notice:", syncErr.message);
        }
      }
    }

    // Default values
    if (!creator.display_name) creator.display_name = creator.username;
    if (!creator.banner_url) creator.banner_url = "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80";
    if (!creator.creator_category) creator.creator_category = creator.is_creator ? "Creator" : "Community Member";

    const isOfficialCreator = 
      String(creator.id) === "458" ||
      String(creator.username || "").toLowerCase() === "naijaxxx" ||
      String(username || "").toLowerCase() === "naijaxxx";

    const isOfficialFreeAccount =
      String(creator.id) === "10512" ||
      String(creator.username || "").toLowerCase() === "naijahomemade" ||
      String(username || "").toLowerCase() === "naijahomemade";

    const isNaijaXxx = isOfficialCreator;

    const legacyCondition = isNaijaXxx 
      ? "OR (LOWER(v.category) = 'premium' AND (v.uploader_id = 458 OR v.uploader_id = -1004344719694 OR v.uploader_id IS NULL OR v.uploader_id = 0 OR (v.chat_id != 'internal' AND (v.cloudflare_id IS NULL OR NOT v.cloudflare_id LIKE 'r2:%'))))"
      : "";

    const tab = (req.query.tab || req.query.category || "").toLowerCase().trim();
    const creatorIdNum = Number(creator.id || 0);
    const hasValidCreatorId = Boolean(creatorIdNum > 0 && !creator.is_telegram_only);
    const canQueryReposts = hasValidCreatorId;
    const currentUserId = req.user?.id || null;
    const creatorHandleLowerTarget = creator.username || username;

    const buildVideosPromise = () => queryCreatorTabVideos({
      tab,
      creatorId: creatorIdNum,
      creatorUsername: creator.username,
      username,
      creatorTgId: creator.telegram_user_id || null,
      canQueryReposts,
      legacyCondition,
      limit: 12,
      offset: 0,
      includeCount: false
    });

    // Execute independent creator profile queries concurrently in one parallel batch
    const [
      subRes,
      statsRes,
      followRes,
      followingRes,
      repostCountRes,
      reqUserRes,
      videosRes,
      storyRes,
      hlRes
    ] = await Promise.all([
      (creator.id && Number(creator.id) !== 0)
        ? pool.query(
            "SELECT COUNT(*) FROM creator_subscriptions WHERE (creator_id = $1 OR ($2::BIGINT IS NOT NULL AND creator_id = $2::BIGINT)) AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())",
            [creator.id, creator.telegram_user_id || null]
          ).catch(() => ({ rows: [{ count: 0 }] }))
        : Promise.resolve({ rows: [{ count: 0 }] }),
      pool.query(
        `SELECT 
           COUNT(*) as posts_count,
           COALESCE(SUM(v.views), 0) as views_count,
           COALESCE(SUM(v.likes_count), 0) as likes_count
         FROM videos v
         LEFT JOIN users u ON v.uploader_id = u.user_id
         WHERE (
              LOWER(COALESCE(u.username, '')) = LOWER($1)
           OR LOWER(COALESCE(u.full_name, '')) = LOWER($1)
           OR LOWER(COALESCE(u.username, '')) = LOWER($2)
           OR LOWER(COALESCE(u.full_name, '')) = LOWER($2)
           OR ($3::BIGINT > 0 AND v.uploader_id = $3::BIGINT)
           OR ($4::BIGINT IS NOT NULL AND v.uploader_id = $4::BIGINT)
           ${legacyCondition}
         )`,
        [creator.username, username, creatorIdNum, creator.telegram_user_id || null]
      ),
      pool.query(
        "SELECT COUNT(*) FROM creator_follows WHERE creator_id = $1 OR ($2::BIGINT IS NOT NULL AND creator_id = $2::BIGINT)",
        [creator.id, creator.telegram_user_id || null]
      ).catch(() => ({ rows: [{ count: 0 }] })),
      hasValidCreatorId
        ? pool.query("SELECT COUNT(*) FROM creator_follows WHERE follower_id = $1", [creator.id]).catch(() => ({ rows: [{ count: 0 }] }))
        : Promise.resolve({ rows: [{ count: 0 }] }),
      hasValidCreatorId
        ? pool.query(
            `SELECT COUNT(DISTINCT CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END)
             FROM reposts r
             JOIN videos v ON v.message_id = r.message_id
             WHERE r.user_id = $1
               AND LOWER(COALESCE(v.category, '')) != 'premium'
               AND (v.status = 'ready' OR v.status IS NULL)
               AND (v.status != 'flagged' AND v.status != 'deleted')
               AND (v.flags_count < 5 OR v.flags_count IS NULL)`,
            [creator.id]
          ).catch(() => ({ rows: [{ count: 0 }] }))
        : Promise.resolve({ rows: [{ count: 0 }] }),
      currentUserId
        ? pool.query(
            "SELECT id, username, role, is_premium, telegram_user_id, COALESCE(email_verified, FALSE) AS email_verified, is_managed, is_verified FROM app_users WHERE id = $1",
            [currentUserId]
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      buildVideosPromise(),
      pool.query(
        `SELECT s.id, s.creator_id, s.username, s.thumbnail_url, COALESCE(s.media_type, 'video') AS media_type, s.caption, s.duration, s.sound_title, s.created_at, s.expires_at, s.is_active
                ${currentUserId ? ", s.video_url, CASE WHEN v.id IS NOT NULL THEN TRUE ELSE FALSE END as has_viewed" : ", NULL as video_url, FALSE as has_viewed, TRUE as requires_auth"}
         FROM creator_stories s
         ${currentUserId ? "LEFT JOIN creator_story_views v ON (v.story_id = s.id AND v.user_id = $2)" : ""}
         WHERE LOWER(s.username) = LOWER($1)
           AND s.is_active = TRUE
           AND s.expires_at > NOW()
         ORDER BY s.created_at ASC`,
        currentUserId ? [creatorHandleLowerTarget, currentUserId] : [creatorHandleLowerTarget]
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT id, creator_id, username, title, cover_url, story_ids, is_active, created_at, updated_at
         FROM creator_story_highlights
         WHERE LOWER(username) = LOWER($1) AND is_active = TRUE
         ORDER BY updated_at DESC, id DESC`,
        [creatorHandleLowerTarget]
      ).catch(() => ({ rows: [] }))
    ]);

    const subCount = Number(subRes.rows[0]?.count || 0);
    const postsCount = Number(statsRes.rows[0]?.posts_count || 0);
    const viewsCount = Number(statsRes.rows[0]?.views_count || 0);
    const likesCount = Number(statsRes.rows[0]?.likes_count || 0);
    const totalFollowers = Number(followRes.rows[0]?.count || 0);
    const followingCount = Number(followingRes.rows[0]?.count || 0);
    const repostsCount = Number(repostCountRes.rows[0]?.count || 0);

    let isFollowing = false;
    let isSubscribed = false;
    let isOwner = false;
    let reqUserRole = null;
    let isVerifiedViewer = false;

    if (req.user) {
      if (reqUserRes.rows.length > 0) {
        req.user = reqUserRes.rows[0];
        reqUserRole = req.user.role;
      }
      isVerifiedViewer = Boolean(
        req.user?.role === "admin" ||
        req.user?.email_verified ||
        req.user?.is_managed ||
        req.user?.is_verified
      );

      const isReqUserOwner = Boolean(
        (creator.id && Number(req.user.id) === Number(creator.id)) ||
        (creator.telegram_user_id && req.user.telegram_user_id && String(req.user.telegram_user_id) === String(creator.telegram_user_id)) ||
        (creator.username && req.user.username && creator.username.toLowerCase() === req.user.username.toLowerCase())
      );

      if (isReqUserOwner) {
        isOwner = true;
        isSubscribed = true;
      } else if (req.user.role === "admin") {
        isSubscribed = true;
      } else if (req.user.is_premium && (isOfficialCreator || Boolean(creator.is_managed))) {
        isSubscribed = true;
      }
    }

    const rawSettings = creator.settings && typeof creator.settings === "object" ? creator.settings : {};
    const isPrivateProfile = Boolean(rawSettings.private_profile);
    const hideFollowList = Boolean(rawSettings.hide_follow_list || rawSettings.private_profile);
    const canViewFollowList = Boolean(isOwner || reqUserRole === "admin" || !hideFollowList);

    const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const creatorSubPrice = isOfficialFreeAccount ? 0 : Number(creator.subscription_price || 0);
    const creatorAvatarUrl = (String(creator.id) === "458" || String(creator.username || "").toLowerCase() === "naijaxxx")
      ? "/api/avatar?user_id=-1004344719694&v=canonical_v1"
      : (creator.avatar_url || null);
    const videoMeta = {
      creatorId: creator.id || null,
      creatorDisplayName: creator.display_name,
      creatorUsername: creator.username || username,
      creatorAvatarUrl,
      creatorSubPrice,
      creatorIsVerified: Boolean(creator.is_verified),
      creatorIsManaged: Boolean(creator.is_managed),
      apiBaseUrl,
      ...(tab === "reels" ? { isGroupOverride: false, groupCountOverride: 1 } : {})
    };

    const needFollowCheck = Boolean(req.user && creator.id && Number(creator.id) !== 0 && !isOwner);
    const needSubCheck = Boolean(needFollowCheck && !isSubscribed);
    const hlRows = hlRes.rows || [];
    const allStoryIds = hlRows.length > 0 ? [...new Set(hlRows.flatMap(h => h.story_ids || []))] : [];
    const mappedRawVideos = (videosRes.rows || []).map(v => mapCreatorVideoRow(v, videoMeta));

    // Run secondary hydration queries concurrently
    const [
      checkFollowRes,
      checkSubRes,
      albumAttached,
      highlightStoriesRes
    ] = await Promise.all([
      needFollowCheck
        ? pool.query(
            "SELECT id FROM creator_follows WHERE follower_id = $1 AND (creator_id = $2 OR ($3::BIGINT IS NOT NULL AND creator_id = $3::BIGINT))",
            [req.user.id, creator.id, creator.telegram_user_id || null]
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      needSubCheck
        ? pool.query(
            "SELECT id FROM creator_subscriptions WHERE subscriber_id = $1 AND (creator_id = $2 OR ($3::BIGINT IS NOT NULL AND creator_id = $3::BIGINT)) AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())",
            [req.user.id, creator.id, creator.telegram_user_id || null]
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      (tab === "reels" || videosRes.skipAlbumAttach)
        ? Promise.resolve(mappedRawVideos)
        : attachAlbumSiblingsToCreatorVideos(mappedRawVideos, videoMeta),
      hlRows.length > 0
        ? (allStoryIds.length > 0
            ? pool.query(
                `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
                 FROM creator_stories
                 WHERE id = ANY($1::INT[])`,
                [allStoryIds]
              ).catch(() => ({ rows: [] }))
            : Promise.resolve({ rows: [] }))
        : pool.query(
            `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
             FROM creator_stories
             WHERE LOWER(username) = LOWER($1) AND (is_archived = TRUE OR expires_at <= NOW())
             ORDER BY created_at DESC LIMIT 30`,
            [creatorHandleLowerTarget]
          ).catch(() => ({ rows: [] }))
    ]);

    if (needFollowCheck) isFollowing = checkFollowRes.rows.length > 0;
    if (needSubCheck) isSubscribed = checkSubRes.rows.length > 0;

    const mappedVideos = req.user?.id
      ? await attachWatchStateToVideos(pool, { userId: req.user.id }, albumAttached)
      : albumAttached;

    const canAccessVideo = Boolean(currentUserId && isVerifiedViewer);
    let activeStory = null;
    let activeStories = [];
    let hasViewedStory = false;
    if (storyRes.rows.length > 0) {
      activeStories = storyRes.rows.map((s) =>
        mapStoryRow(s, {
          canAccessVideo,
          includeViewState: true,
          requiresAuth: !currentUserId,
          requiresEmailVerification: Boolean(currentUserId && !isVerifiedViewer)
        })
      );
      const hasViewedAll = currentUserId ? activeStories.every(s => s.has_viewed) : false;
      activeStory = activeStories.find(s => !s.has_viewed) || activeStories[0];
      hasViewedStory = hasViewedAll;
    }

    let highlights = [];
    if (hlRows.length > 0) {
      const storiesMap = new Map();
      highlightStoriesRes.rows.forEach((st) => {
        storiesMap.set(
          st.id,
          mapStoryRow(st, { canAccessVideo: Boolean(currentUserId), requiresAuth: !currentUserId })
        );
      });

      highlights = hlRows.map(h => {
        const stList = (h.story_ids || []).map(sid => storiesMap.get(sid)).filter(Boolean);
        const cover = h.cover_url || (stList[0]?.thumbnail_url) || creator.avatar_url;
        return {
          id: h.id,
          creator_id: h.creator_id,
          username: h.username,
          title: h.title,
          cover_url: cover,
          story_ids: h.story_ids,
          stories: stList,
          story_count: stList.length,
          created_at: h.created_at,
          updated_at: h.updated_at
        };
      }).filter(h => h.story_count > 0);
    } else if (highlightStoriesRes.rows.length > 0) {
      const archStories = highlightStoriesRes.rows.map((st) =>
        mapStoryRow(st, { canAccessVideo: Boolean(currentUserId), requiresAuth: !currentUserId })
      );

      highlights = [{
        id: `auto_${creator.username || username}_1`,
        creator_id: creator.id,
        username: creator.username || username,
        title: "Highlights",
        cover_url: archStories[0].thumbnail_url,
        story_ids: archStories.map(s => s.id),
        stories: archStories.slice(0, 10),
        story_count: Math.min(archStories.length, 10),
        created_at: archStories[0].created_at,
        is_auto: true
      }];
    }

    const canViewAdminPrivateFields = Boolean(isOwner || reqUserRole === "admin");
    const canAdminManage = Boolean(
      reqUserRole === "admin" &&
      !isOwner &&
      (Boolean(creator.is_managed) || Boolean(creator.is_userbot))
    );
    const safeCreatorPayload = { ...creator };
    if (!canViewAdminPrivateFields) {
      delete safeCreatorPayload.email;
      delete safeCreatorPayload.is_banned;
      delete safeCreatorPayload.ban_reason;
      delete safeCreatorPayload.stars_balance;
      delete safeCreatorPayload.earned_stars;
      delete safeCreatorPayload.has_password;
      delete safeCreatorPayload.public_telegram_channel_id;
    }

    res.json({
      creator: {
        ...safeCreatorPayload,
        subscription_price: creatorSubPrice,
        allow_tips: rawSettings.allow_tips !== false,
        is_private_profile: isPrivateProfile,
        hide_follow_list: hideFollowList,
        can_view_follow_list: canViewFollowList,
        can_admin_manage: canAdminManage,
        has_active_story: activeStories.length > 0,
        has_viewed_story: hasViewedStory,
        active_story: activeStory,
        active_stories: activeStories,
        story_count: activeStories.length,
        highlights: highlights,
        stats: {
          followers: totalFollowers,
          following: followingCount,
          subscribers: subCount,
          posts: postsCount,
          reposts: repostsCount,
          likes: likesCount,
          views: viewsCount
        },
        is_following: isFollowing,
        is_subscribed: isSubscribed,
        is_owner: isOwner
      },
      videos: mappedVideos
    });
  } catch (err) {
    console.error("[GET CREATOR ERROR]", err);
    res.status(500).json({ error: "Failed to fetch creator profile" });
  }
});

/* =======================================================
   3.2. GET USER / CREATOR FOLLOWERS LIST
   GET /api/creator/:username/followers
======================================================= */
router.get("/:username/followers", optionalAuth, async (req, res) => {
  const { username } = req.params;
  const search = String(req.query.q || "").trim().toLowerCase();
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 100);
  const offset = Math.max(0, parseInt(req.query.offset) || 0);

  try {
    const targetRes = await pool.query(
      `SELECT id, username, display_name, telegram_user_id, settings
       FROM app_users
       WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(display_name, '')) = LOWER($1)`,
      [username]
    );

    let target = targetRes.rows[0];
    if (!target) {
      const tgRes = await pool.query(
        `SELECT user_id as id, username, full_name as display_name, user_id as telegram_user_id
         FROM users WHERE LOWER(COALESCE(username, '')) = LOWER($1) OR LOWER(COALESCE(full_name, '')) = LOWER($1)`,
        [username]
      );
      target = tgRes.rows[0];
    }

    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }

    const currentUserId = req.user?.id || null;
    let isOwnerOrAdmin = false;
    if (currentUserId) {
      if (Number(currentUserId) === Number(target.id)) {
        isOwnerOrAdmin = true;
      } else {
        const reqRes = await pool.query("SELECT role, username FROM app_users WHERE id = $1", [currentUserId]);
        if (reqRes.rows[0]?.role === "admin" || (reqRes.rows[0]?.username && reqRes.rows[0].username.toLowerCase() === String(target.username || "").toLowerCase())) {
          isOwnerOrAdmin = true;
        }
      }
    }

    const rawSettings = target.settings && typeof target.settings === "object" ? target.settings : {};
    const isPrivateList = Boolean(rawSettings.private_profile || rawSettings.hide_follow_list);

    if (isPrivateList && !isOwnerOrAdmin) {
      return res.json({
        is_private: true,
        users: [],
        total: 0,
        message: "This account's followers list is private."
      });
    }

    const params = [target.id, target.telegram_user_id || null, currentUserId];
    let searchFilter = "";
    if (search) {
      params.push(`%${search.replace(/^@/, "")}%`);
      searchFilter = `AND (LOWER(u.username) LIKE $${params.length} OR LOWER(COALESCE(u.display_name, '')) LIKE $${params.length})`;
    }

    params.push(limit, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;

    const listQuery = `
      SELECT u.id, u.username, COALESCE(u.display_name, u.username) as display_name,
             COALESCE(u.avatar_url, '/assets/default-avatar.png') as avatar_url,
             COALESCE(u.is_verified, FALSE) as is_verified,
             COALESCE(u.is_creator, FALSE) as is_creator,
             u.creator_bio,
             cf.created_at as followed_at,
             CASE WHEN $3::INTEGER IS NOT NULL AND my_f.id IS NOT NULL THEN TRUE ELSE FALSE END as is_following,
             CASE WHEN $3::INTEGER IS NOT NULL AND f_back.id IS NOT NULL THEN TRUE ELSE FALSE END as follows_you
      FROM creator_follows cf
      JOIN app_users u ON cf.follower_id = u.id
      LEFT JOIN creator_follows my_f ON (my_f.follower_id = $3::INTEGER AND my_f.creator_id = u.id)
      LEFT JOIN creator_follows f_back ON (f_back.follower_id = u.id AND f_back.creator_id = $3::INTEGER)
      WHERE (cf.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cf.creator_id = $2::BIGINT))
        ${searchFilter}
      ORDER BY cf.created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;

    const countQuery = `
      SELECT COUNT(*) as total
      FROM creator_follows cf
      JOIN app_users u ON cf.follower_id = u.id
      WHERE (cf.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cf.creator_id = $2::BIGINT))
        ${search ? `AND (LOWER(u.username) LIKE $4 OR LOWER(COALESCE(u.display_name, '')) LIKE $4)` : ""}
    `;

    const countParams = search
      ? [target.id, target.telegram_user_id || null, currentUserId, `%${search.replace(/^@/, "")}%`]
      : [target.id, target.telegram_user_id || null];

    const [listRes, countRes] = await Promise.all([
      pool.query(listQuery, params),
      pool.query(
        search
          ? `SELECT COUNT(*) as total FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE (cf.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cf.creator_id = $2::BIGINT)) AND (LOWER(u.username) LIKE $3 OR LOWER(COALESCE(u.display_name, '')) LIKE $3)`
          : `SELECT COUNT(*) as total FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE (cf.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cf.creator_id = $2::BIGINT))`,
        search ? [target.id, target.telegram_user_id || null, `%${search.replace(/^@/, "")}%`] : [target.id, target.telegram_user_id || null]
      )
    ]);

    return res.json({
      is_private: false,
      users: listRes.rows,
      total: Number(countRes.rows[0]?.total || 0)
    });
  } catch (err) {
    console.error("[GET FOLLOWERS ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch followers list" });
  }
});

/* =======================================================
   3.3. GET USER / CREATOR FOLLOWING LIST
   GET /api/creator/:username/following
======================================================= */
router.get("/:username/following", optionalAuth, async (req, res) => {
  const { username } = req.params;
  const search = String(req.query.q || "").trim().toLowerCase();
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 100);
  const offset = Math.max(0, parseInt(req.query.offset) || 0);

  try {
    const targetRes = await pool.query(
      `SELECT id, username, display_name, telegram_user_id, settings
       FROM app_users
       WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(display_name, '')) = LOWER($1)`,
      [username]
    );

    if (targetRes.rows.length === 0) {
      return res.json({ is_private: false, users: [], total: 0 });
    }

    const target = targetRes.rows[0];
    const currentUserId = req.user?.id || null;
    let isOwnerOrAdmin = false;
    if (currentUserId) {
      if (Number(currentUserId) === Number(target.id)) {
        isOwnerOrAdmin = true;
      } else {
        const reqRes = await pool.query("SELECT role, username FROM app_users WHERE id = $1", [currentUserId]);
        if (reqRes.rows[0]?.role === "admin" || (reqRes.rows[0]?.username && reqRes.rows[0].username.toLowerCase() === String(target.username || "").toLowerCase())) {
          isOwnerOrAdmin = true;
        }
      }
    }

    const rawSettings = target.settings && typeof target.settings === "object" ? target.settings : {};
    const isPrivateList = Boolean(rawSettings.private_profile || rawSettings.hide_follow_list);

    if (isPrivateList && !isOwnerOrAdmin) {
      return res.json({
        is_private: true,
        users: [],
        total: 0,
        message: "This account's following list is private."
      });
    }

    const params = [target.id, currentUserId];
    let searchFilter = "";
    if (search) {
      params.push(`%${search.replace(/^@/, "")}%`);
      searchFilter = `AND (LOWER(COALESCE(u.username, tu.username, '')) LIKE $${params.length} OR LOWER(COALESCE(u.display_name, tu.full_name, '')) LIKE $${params.length})`;
    }

    params.push(limit, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;

    const listQuery = `
      SELECT COALESCE(u.id, tu.user_id, cf.creator_id) as id,
             COALESCE(u.username, tu.username, 'user_' || cf.creator_id) as username,
             COALESCE(u.display_name, tu.full_name, u.username, tu.username, 'Creator') as display_name,
             CASE 
               WHEN u.avatar_url IS NOT NULL AND u.avatar_url != '' THEN u.avatar_url
               WHEN u.telegram_user_id IS NOT NULL THEN '/api/avatar?user_id=' || u.telegram_user_id
               WHEN tu.user_id IS NOT NULL THEN '/api/avatar?user_id=' || tu.user_id
               ELSE '/assets/default-avatar.png'
             END as avatar_url,
             COALESCE(u.is_verified, CASE WHEN tu.user_id IS NOT NULL THEN TRUE ELSE FALSE END) as is_verified,
             COALESCE(u.is_creator, CASE WHEN tu.user_id IS NOT NULL THEN TRUE ELSE FALSE END) as is_creator,
             u.creator_bio,
             cf.created_at as followed_at,
             CASE WHEN $2::INTEGER IS NOT NULL AND my_f.id IS NOT NULL THEN TRUE ELSE FALSE END as is_following,
             CASE WHEN $2::INTEGER IS NOT NULL AND f_back.id IS NOT NULL THEN TRUE ELSE FALSE END as follows_you
      FROM creator_follows cf
      LEFT JOIN app_users u ON (cf.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cf.creator_id = u.telegram_user_id))
      LEFT JOIN users tu ON cf.creator_id = tu.user_id
      LEFT JOIN creator_follows my_f ON (my_f.follower_id = $2::INTEGER AND my_f.creator_id = cf.creator_id)
      LEFT JOIN creator_follows f_back ON (f_back.follower_id = cf.creator_id AND f_back.creator_id = $2::INTEGER)
      WHERE cf.follower_id = $1
        AND COALESCE(u.username, tu.username) IS NOT NULL
        ${searchFilter}
      ORDER BY cf.created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;

    const [listRes, countRes] = await Promise.all([
      pool.query(listQuery, params),
      pool.query(
        search
          ? `SELECT COUNT(*) as total FROM creator_follows cf LEFT JOIN app_users u ON (cf.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cf.creator_id = u.telegram_user_id)) LEFT JOIN users tu ON cf.creator_id = tu.user_id WHERE cf.follower_id = $1 AND COALESCE(u.username, tu.username) IS NOT NULL AND (LOWER(COALESCE(u.username, tu.username, '')) LIKE $2 OR LOWER(COALESCE(u.display_name, tu.full_name, '')) LIKE $2)`
          : `SELECT COUNT(*) as total FROM creator_follows cf LEFT JOIN app_users u ON (cf.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cf.creator_id = u.telegram_user_id)) LEFT JOIN users tu ON cf.creator_id = tu.user_id WHERE cf.follower_id = $1 AND COALESCE(u.username, tu.username) IS NOT NULL`,
        search ? [target.id, `%${search.replace(/^@/, "")}%`] : [target.id]
      )
    ]);

    return res.json({
      is_private: false,
      users: listRes.rows,
      total: Number(countRes.rows[0]?.total || 0)
    });
  } catch (err) {
    console.error("[GET FOLLOWING ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch following list" });
  }
});

/* =======================================================
   3.5. GET ACTIVE CREATOR STORY
   GET /api/creator/:username/story
   (Requires authentication: Only logged-in users can view story)
======================================================= */
router.get("/:username/story", optionalAuth, async (req, res) => {
  const { username } = req.params;
  if (!username) return res.status(400).json({ error: "Username required" });

  const currentUserId = req.user?.id || null;
  if (!currentUserId) {
    return res.status(401).json({ 
      error: "Authentication required to view story post", 
      requires_auth: true 
    });
  }

  // 🛑 Strict check: User must be email verified to view stories
  if (req.user?.role !== "admin") {
    const userCheck = await pool.query(
      "SELECT email, COALESCE(email_verified, FALSE) as email_verified, is_managed, is_verified FROM app_users WHERE id = $1",
      [currentUserId]
    );
    const u = userCheck.rows[0];
    if (!u || (!u.email_verified && !u.is_managed && !u.is_verified)) {
      return res.status(403).json({
        error: "Email verification required to view creator status stories.",
        requires_email_verification: true,
        email: u?.email || ""
      });
    }
  }

  try {
    const storyRes = await pool.query(
      `SELECT s.id, s.creator_id, s.username, s.video_url, s.thumbnail_url,
              COALESCE(s.media_type, 'video') AS media_type, s.caption, s.duration, s.sound_title, s.created_at, s.expires_at, s.is_active,
              COALESCE(u.display_name, s.username) as display_name,
              COALESCE(u.avatar_url, '/assets/default-avatar.png') as avatar_url,
              CASE WHEN v.id IS NOT NULL THEN TRUE ELSE FALSE END as has_viewed
       FROM creator_stories s
       LEFT JOIN app_users u ON (s.creator_id = u.id OR LOWER(s.username) = LOWER(u.username))
       LEFT JOIN creator_story_views v ON (v.story_id = s.id AND v.user_id = $2)
       WHERE LOWER(s.username) = LOWER($1) 
         AND s.is_active = TRUE 
         AND s.expires_at > NOW() 
       ORDER BY s.created_at ASC`,
      [username, currentUserId]
    );

    if (storyRes.rows.length === 0) {
      return res.json({ has_active_story: false, stories: [] });
    }

    const stories = storyRes.rows.map((s) => mapStoryRow(s, { canAccessVideo: true, includeViewState: true }));

    const hasViewedAll = stories.every(s => s.has_viewed);
    const firstUnviewed = stories.find(s => !s.has_viewed) || stories[0];

    return res.json({
      has_active_story: true,
      count: stories.length,
      has_viewed_story: hasViewedAll,
      has_viewed_all: hasViewedAll,
      stories: stories,
      story: firstUnviewed
    });
  } catch (err) {
    console.error("[GET CREATOR STORY ERROR]", err);
    res.status(500).json({ error: "Failed to fetch creator story" });
  }
});

/* =======================================================
   3.6. RECORD CREATOR STORY VIEW
   POST /api/creator/:username/story/view
   (Requires authentication: Records user view in database)
======================================================= */
router.post("/:username/story/view", authenticateToken, async (req, res) => {
  const { username } = req.params;
  const userId = req.user.id;
  let { story_id } = req.body;

  try {
    if (!story_id) {
      const storyRes = await pool.query(
        `SELECT id FROM creator_stories 
         WHERE LOWER(username) = LOWER($1) 
           AND is_active = TRUE 
           AND expires_at > NOW() 
         ORDER BY created_at DESC LIMIT 1`,
        [username]
      );
      if (storyRes.rows.length === 0) {
        return res.status(404).json({ error: "No active story found to mark as viewed" });
      }
      story_id = storyRes.rows[0].id;
    }

    await pool.query(
      `INSERT INTO creator_story_views (user_id, story_id, viewed_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id, story_id) DO UPDATE SET viewed_at = NOW()`,
      [userId, story_id]
    );

    return res.json({
      success: true,
      viewed: true,
      story_id: Number(story_id),
      user_id: userId
    });
  } catch (err) {
    console.error("[RECORD STORY VIEW ERROR]", err);
    return res.status(500).json({ error: "Failed to record story view" });
  }
});

/* =======================================================
   3.7. GET CREATOR STORY HIGHLIGHTS
   GET /api/creator/:username/highlights
======================================================= */
router.get("/:username/highlights", optionalAuth, async (req, res) => {
  const { username } = req.params;
  if (!username) return res.status(400).json({ error: "Username required" });

  try {
    const currentUserId = req.user?.id || null;
    const hlRes = await pool.query(
      `SELECT id, creator_id, username, title, cover_url, story_ids, is_active, created_at, updated_at
       FROM creator_story_highlights
       WHERE LOWER(username) = LOWER($1) AND is_active = TRUE
       ORDER BY updated_at DESC, id DESC`,
      [username]
    );

    let highlights = [];
    if (hlRes.rows.length > 0) {
      const allStoryIds = [...new Set(hlRes.rows.flatMap(h => h.story_ids || []))];
      let storiesMap = new Map();
      if (allStoryIds.length > 0) {
        const sRes = await pool.query(
          `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
           FROM creator_stories
           WHERE id = ANY($1::INT[])`,
          [allStoryIds]
        );
        sRes.rows.forEach((st) => {
          storiesMap.set(
            st.id,
            mapStoryRow(st, { canAccessVideo: Boolean(currentUserId), requiresAuth: !currentUserId })
          );
        });
      }

      highlights = hlRes.rows.map(h => {
        const stList = (h.story_ids || []).map(sid => storiesMap.get(sid)).filter(Boolean);
        const cover = h.cover_url || (stList[0]?.thumbnail_url) || "/assets/default-avatar.png";
        return {
          id: h.id,
          creator_id: h.creator_id,
          username: h.username,
          title: h.title,
          cover_url: cover,
          story_ids: h.story_ids,
          stories: stList,
          story_count: stList.length,
          created_at: h.created_at,
          updated_at: h.updated_at
        };
      }).filter(h => h.story_count > 0);
    } else {
      // Fallback: Check if creator has archived stories
      const archRes = await pool.query(
        `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
         FROM creator_stories
         WHERE LOWER(username) = LOWER($1) AND (is_archived = TRUE OR expires_at <= NOW())
         ORDER BY created_at DESC LIMIT 30`,
        [username]
      );

      if (archRes.rows.length > 0) {
        const archStories = archRes.rows.map((st) =>
          mapStoryRow(st, { canAccessVideo: Boolean(currentUserId), requiresAuth: !currentUserId })
        );

        highlights = [{
          id: `auto_${username}_1`,
          creator_id: null,
          username: username,
          title: "Highlights",
          cover_url: archStories[0].thumbnail_url,
          story_ids: archStories.map(s => s.id),
          stories: archStories.slice(0, 10),
          story_count: Math.min(archStories.length, 10),
          created_at: archStories[0].created_at,
          is_auto: true
        }];
      }
    }

    return res.json({ highlights });
  } catch (err) {
    console.error("[GET HIGHLIGHTS ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch highlights" });
  }
});

const API_SECRETS = [
  process.env.SIGNING_SECRET,
  process.env.JWT_SECRET,
  process.env.ADMIN_PASSWORD
].filter(Boolean);

async function authenticateOwnerOrApiKey(req, res, next) {
  const apiKey = req.headers['x-api-key'] || req.headers['x-api-secret'] || req.body?.api_key || req.query?.api_key;
  if (apiKey && API_SECRETS.includes(apiKey)) {
    const targetUsername = req.params.username;
    if (targetUsername) {
      try {
        const uRes = await pool.query(
          `SELECT id, username, role FROM app_users WHERE LOWER(username) = LOWER($1)`,
          [targetUsername]
        );
        if (uRes.rows.length > 0) {
          req.user = { id: uRes.rows[0].id, role: uRes.rows[0].role, username: uRes.rows[0].username };
        }
      } catch (e) {
        // non-fatal
      }
    }
    req.isApiKey = true;
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = { id: decoded.id, role: decoded.role, username: decoded.username };
    return next();
  } catch (err) {
    return res.status(401).json({ error: "Session expired" });
  }
}

/* =======================================================
   3.8. GET CREATOR STORY ARCHIVE
   GET /api/creator/:username/stories/archive
   (Allows creator to browse all expired & archived stories)
======================================================= */
router.get("/:username/stories/archive", authenticateOwnerOrApiKey, async (req, res) => {
  const { username } = req.params;
  const includeActive = req.query.include_active === "true" || req.query.include_active === "1" || req.isApiKey;
  if (!username) return res.status(400).json({ error: "Username required" });

  try {
    let isOwner = false;
    if (req.isApiKey) {
      isOwner = true;
    } else {
      const userRes = await pool.query(
        `SELECT id, username, telegram_user_id, role FROM app_users WHERE id = $1`,
        [req.user.id]
      );
      if (userRes.rows.length === 0) return res.status(401).json({ error: "User not found" });

      const currentUser = userRes.rows[0];
      isOwner = 
        currentUser.role === "admin" ||
        currentUser.username.toLowerCase() === username.toLowerCase();
    }

    if (!isOwner) {
      return res.status(403).json({ error: "Only the profile owner can view their story archive" });
    }

    const whereClause = includeActive
      ? `WHERE LOWER(username) = LOWER($1)`
      : `WHERE LOWER(username) = LOWER($1) AND (is_archived = TRUE OR expires_at <= NOW())`;

    const archRes = await pool.query(
      `SELECT id, creator_id, username, video_url, thumbnail_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active, is_archived
       FROM creator_stories
       ${whereClause}
       ORDER BY created_at DESC`,
      [username]
    );

    const archive = archRes.rows.map((s) => mapStoryRow(s));

    return res.json({ archive });
  } catch (err) {
    console.error("[GET ARCHIVE ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch story archive" });
  }
});

/* =======================================================
   3.9. CREATE STORY HIGHLIGHT
   POST /api/creator/:username/highlights
   (Allows creator to curate multiple stories into a highlight reel)
======================================================= */
router.post("/:username/highlights", authenticateOwnerOrApiKey, highlightMutateLimiter, async (req, res) => {
  const { username } = req.params;
  const { title, cover_url, story_ids } = req.body;

  if (!story_ids || !Array.isArray(story_ids) || story_ids.length === 0) {
    return res.status(400).json({ error: "At least one story is required to create a highlight" });
  }

  try {
    let isOwner = false;
    let userId = null;
    let isAdminUser = Boolean(req.isApiKey);

    if (req.isApiKey) {
      isOwner = true;
      const uRes = await pool.query(`SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)`, [username]);
      if (uRes.rows.length > 0) userId = uRes.rows[0].id;
    } else {
      const userRes = await pool.query(
        `SELECT id, username, role, COALESCE(email_verified, FALSE) AS email_verified, COALESCE(is_banned, FALSE) AS is_banned
         FROM app_users WHERE id = $1`,
        [req.user.id]
      );
      if (userRes.rows.length === 0) return res.status(401).json({ error: "User not found" });

      const currentUser = userRes.rows[0];
      if (currentUser.is_banned) return res.status(403).json({ error: "Account is suspended." });
      if (!currentUser.email_verified && currentUser.role !== "admin") {
        return res.status(403).json({ error: "Please verify your email address first.", requires_email_verification: true });
      }
      isAdminUser = currentUser.role === "admin";
      isOwner = isAdminUser || currentUser.username.toLowerCase() === username.toLowerCase();
      if (isAdminUser && currentUser.username.toLowerCase() !== username.toLowerCase()) {
        const targetRes = await pool.query(`SELECT id FROM app_users WHERE LOWER(username) = LOWER($1) LIMIT 1`, [username]);
        userId = targetRes.rows[0]?.id || currentUser.id;
      } else {
        userId = currentUser.id;
      }
    }

    if (!isOwner) {
      return res.status(403).json({ error: "Only the profile owner can create highlights" });
    }

    if (!isAdminUser) {
      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM creator_story_highlights WHERE LOWER(username) = LOWER($1) AND is_active = TRUE`,
        [username]
      );
      if (Number(countRes.rows[0]?.cnt || 0) >= MAX_MANUAL_HIGHLIGHTS_PER_CREATOR) {
        return res.status(429).json({
          error: `Maximum of ${MAX_MANUAL_HIGHLIGHTS_PER_CREATOR} active highlights reached. Edit or delete an existing highlight.`
        });
      }
    }

    const cleanTitle = (title ? String(title).trim().slice(0, 60) : "Highlights") || "Highlights";
    const intStoryIds = story_ids
      .map(Number)
      .filter((n) => !isNaN(n) && n > 0)
      .slice(0, MAX_STORIES_PER_HIGHLIGHT);

    const sRes = await pool.query(
      `SELECT id, creator_id, username, thumbnail_url, video_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
       FROM creator_stories 
       WHERE id = ANY($1::INT[]) AND LOWER(username) = LOWER($2)
       ORDER BY created_at ASC`,
      [intStoryIds, username]
    );

    if (sRes.rows.length === 0) {
      return res.status(400).json({ error: "None of the selected stories were found for this creator" });
    }

    const validSet = new Set(sRes.rows.map((r) => r.id));
    const orderedValidIds = intStoryIds
      .filter((sid, idx) => validSet.has(sid) && intStoryIds.indexOf(sid) === idx)
      .slice(0, MAX_STORIES_PER_HIGHLIGHT);
    const storyById = new Map(sRes.rows.map((r) => [r.id, mapStoryRow(r)]));
    const orderedStories = orderedValidIds.map((sid) => storyById.get(sid)).filter(Boolean);
    const safeCoverInput = isSafeInternalCoverUrl(cover_url) ? String(cover_url).trim() : null;
    const firstCover = safeCoverInput || orderedStories[0]?.thumbnail_url || "/assets/default-avatar.png";

    const insertRes = await pool.query(
      `INSERT INTO creator_story_highlights (
         creator_id, username, title, cover_url, story_ids, is_active, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, TRUE, NOW(), NOW())
       RETURNING *`,
      [userId, username, cleanTitle, firstCover, orderedValidIds]
    );

    const newHl = insertRes.rows[0];
    return res.status(201).json({
      success: true,
      highlight: {
        ...newHl,
        stories: orderedStories,
        story_count: orderedStories.length
      }
    });
  } catch (err) {
    console.error("[CREATE HIGHLIGHT ERROR]", err);
    return res.status(500).json({ error: "Failed to create highlight" });
  }
});

/* =======================================================
   3.10. UPDATE STORY HIGHLIGHT (Append stories, touch updated_at to push to front)
   PATCH /api/creator/:username/highlights/:id
======================================================= */
router.patch("/:username/highlights/:id", authenticateOwnerOrApiKey, highlightMutateLimiter, async (req, res) => {
  const { username, id } = req.params;
  const { story_id, story_ids, title, cover_url } = req.body;

  try {
    let isOwner = false;
    let creatorId = null;

    if (req.isApiKey) {
      isOwner = true;
      const uRes = await pool.query(`SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)`, [username]);
      if (uRes.rows.length > 0) creatorId = uRes.rows[0].id;
    } else {
      const userRes = await pool.query(
        `SELECT id, username, role, COALESCE(email_verified, FALSE) AS email_verified, COALESCE(is_banned, FALSE) AS is_banned
         FROM app_users WHERE id = $1`,
        [req.user.id]
      );
      if (userRes.rows.length === 0) return res.status(401).json({ error: "User not found" });
      const currentUser = userRes.rows[0];
      if (currentUser.is_banned) return res.status(403).json({ error: "Account is suspended." });
      if (!currentUser.email_verified && currentUser.role !== "admin") {
        return res.status(403).json({ error: "Please verify your email address first.", requires_email_verification: true });
      }
      isOwner = currentUser.role === "admin" || currentUser.username.toLowerCase() === username.toLowerCase();
      creatorId = currentUser.id;
    }

    if (!isOwner) {
      return res.status(403).json({ error: "Only the profile owner can update highlights" });
    }

    const hlRes = await pool.query(
      `SELECT * FROM creator_story_highlights WHERE id = $1 AND LOWER(username) = LOWER($2)`,
      [id, username]
    );
    if (hlRes.rows.length === 0) {
      return res.status(404).json({ error: "Highlight not found" });
    }

    const currentHl = hlRes.rows[0];
    let updatedStoryIds = [];

    if (Array.isArray(story_ids)) {
      // Caller explicitly provided the story_ids array (re-order, slice, or update)
      const toAdd = [];
      story_ids.forEach(sid => {
        const n = Number(sid);
        if (!isNaN(n) && n > 0) toAdd.push(n);
      });

      if (toAdd.length > 0) {
        const validRes = await pool.query(
          `SELECT id FROM creator_stories
           WHERE id = ANY($1::INT[]) AND LOWER(username) = LOWER($2)`,
          [toAdd, username]
        );
        const validIds = new Set(validRes.rows.map(r => r.id));
        toAdd.forEach(sid => {
          if (validIds.has(sid) && !updatedStoryIds.includes(sid)) {
            updatedStoryIds.push(sid);
          }
        });
      }
    } else {
      // Append mode: caller passed a single story_id to push into existing highlight
      updatedStoryIds = [...(currentHl.story_ids || [])];
      if (story_id && !isNaN(Number(story_id))) {
        const sid = Number(story_id);
        const validRes = await pool.query(
          `SELECT id FROM creator_stories
           WHERE id = $1 AND LOWER(username) = LOWER($2)`,
          [sid, username]
        );
        if (validRes.rows.length > 0 && !updatedStoryIds.includes(sid)) {
          updatedStoryIds.push(sid);
        }
      }
    }

    const cappedStoryIds = updatedStoryIds.slice(0, MAX_STORIES_PER_HIGHLIGHT);
    const newTitle = title !== undefined && String(title).trim() ? String(title).trim().slice(0, 60) : currentHl.title;
    const safeCoverInput = isSafeInternalCoverUrl(cover_url) ? String(cover_url).trim() : null;
    const newCover = safeCoverInput || currentHl.cover_url;

    if (cappedStoryIds.length === 0) {
      return res.status(400).json({ error: "A highlight must keep at least one story (or delete the highlight)." });
    }

    // UPDATE with updated_at = NOW() -> Automatically pushes to front!
    const updateRes = await pool.query(
      `UPDATE creator_story_highlights
       SET story_ids = $1, title = $2, cover_url = $3, updated_at = NOW()
       WHERE id = $4 AND LOWER(username) = LOWER($5)
       RETURNING *`,
      [cappedStoryIds, newTitle, newCover, id, username]
    );

    const updated = updateRes.rows[0];

    let stories = [];
    if (updated.story_ids && updated.story_ids.length > 0) {
      const sRes = await pool.query(
        `SELECT id, creator_id, username, thumbnail_url, video_url, COALESCE(media_type, 'video') AS media_type, caption, duration, sound_title, created_at, expires_at, is_active
         FROM creator_stories
         WHERE id = ANY($1::INT[]) AND LOWER(username) = LOWER($2)`,
        [updated.story_ids, username]
      );
      const stById = new Map(sRes.rows.map((s) => [s.id, mapStoryRow(s)]));
      stories = updated.story_ids.map((sid) => stById.get(sid)).filter(Boolean);
    }

    return res.json({
      success: true,
      highlight: {
        ...updated,
        stories,
        story_count: stories.length
      }
    });
  } catch (err) {
    console.error("[UPDATE HIGHLIGHT ERROR]", err);
    return res.status(500).json({ error: "Failed to update highlight" });
  }
});

/* =======================================================
   3.11. DELETE STORY HIGHLIGHT
   DELETE /api/creator/:username/highlights/:id
======================================================= */
router.delete("/:username/highlights/:id", authenticateOwnerOrApiKey, async (req, res) => {
  const { username, id } = req.params;

  try {
    let isOwner = false;
    if (req.isApiKey) {
      isOwner = true;
    } else {
      const userRes = await pool.query(`SELECT id, username, role FROM app_users WHERE id = $1`, [req.user.id]);
      if (userRes.rows.length === 0) return res.status(401).json({ error: "User not found" });

      const currentUser = userRes.rows[0];
      isOwner = currentUser.role === "admin" || currentUser.username.toLowerCase() === username.toLowerCase();
    }

    if (!isOwner) {
      return res.status(403).json({ error: "Only the profile owner can delete highlights" });
    }

    await pool.query(
      `DELETE FROM creator_story_highlights WHERE id = $1 AND LOWER(username) = LOWER($2)`,
      [id, username]
    );

    return res.json({ success: true, deleted_id: Number(id) });
  } catch (err) {
    console.error("[DELETE HIGHLIGHT ERROR]", err);
    return res.status(500).json({ error: "Failed to delete highlight" });
  }
});

/* =======================================================
   4. GET CREATOR VIDEOS (Paginated)
   GET /api/creator/:username/videos
======================================================= */
router.get("/:username/videos", optionalAuth, async (req, res) => {
  const { username } = req.params;
  const tab = (req.query.tab || req.query.category || "").toLowerCase().trim();
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.max(1, Math.min(50, Number(req.query.limit || 12)));
  const offset = (page - 1) * limit;

  try {
    const appUserRes = await pool.query(
      `SELECT id, username, display_name, telegram_user_id, subscription_price, avatar_url, COALESCE(is_verified, FALSE) AS is_verified
       FROM app_users 
       WHERE LOWER(username) = LOWER($1) 
          OR LOWER(COALESCE(display_name, '')) = LOWER($1)
          OR (telegram_user_id IS NOT NULL AND CAST(telegram_user_id AS TEXT) = $1)`,
      [username]
    );
    let isTelegramOnlyCreator = false;
    let creatorId = appUserRes.rows[0]?.id;
    let creatorTgId = appUserRes.rows[0]?.telegram_user_id || null;
    let creatorUsername = appUserRes.rows[0]?.username || username;
    let creatorDisplayName = appUserRes.rows[0]?.display_name || appUserRes.rows[0]?.username || username;
    let creatorSubPrice = Number(appUserRes.rows[0]?.subscription_price || 0);
    let creatorIsVerified = Boolean(appUserRes.rows[0]?.is_verified);

    if (!creatorId) {
      isTelegramOnlyCreator = true;
      const tgRes = await pool.query(
        "SELECT user_id, username, full_name FROM users WHERE LOWER(COALESCE(username, '')) = LOWER($1) OR LOWER(COALESCE(full_name, '')) = LOWER($1)",
        [username]
      );
      creatorId = tgRes.rows[0]?.user_id;
      creatorTgId = tgRes.rows[0]?.user_id;
      if (tgRes.rows[0]?.username) creatorUsername = tgRes.rows[0].username;
      creatorDisplayName = tgRes.rows[0]?.full_name || tgRes.rows[0]?.username || username;
      creatorSubPrice = 15 * STARS_PER_USD;
    }

    const isOfficialCreator = 
      String(creatorId) === "458" ||
      String(creatorUsername || "").toLowerCase() === "naijaxxx" ||
      String(username || "").toLowerCase() === "naijaxxx";

    const isOfficialFreeAccount =
      String(creatorId) === "10512" ||
      String(creatorUsername || "").toLowerCase() === "naijahomemade" ||
      String(username || "").toLowerCase() === "naijahomemade";

    if (isOfficialFreeAccount) {
      creatorSubPrice = 0;
    }

    const isNaijaXxx = isOfficialCreator;

    const legacyCondition = isNaijaXxx 
      ? "OR (LOWER(v.category) = 'premium' AND (v.uploader_id = 458 OR v.uploader_id = -1004344719694 OR v.uploader_id IS NULL OR v.uploader_id = 0 OR (v.chat_id != 'internal' AND (v.cloudflare_id IS NULL OR NOT v.cloudflare_id LIKE 'r2:%'))))"
      : "";

    const canQueryReposts = Boolean(creatorId && Number(creatorId) > 0 && !isTelegramOnlyCreator);
    const {
      rows: tabRows,
      total: totalVideos,
      skipAlbumAttach
    } = await queryCreatorTabVideos({
      tab,
      creatorId,
      creatorUsername,
      username,
      creatorTgId,
      canQueryReposts,
      legacyCondition,
      limit,
      offset,
      includeCount: true
    });

    const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const creatorAvatarUrl = isNaijaXxx
      ? "/api/avatar?user_id=-1004344719694&v=canonical_v1"
      : (appUserRes.rows[0]?.avatar_url || null);
    const videoMeta = {
      creatorId: creatorId || null,
      creatorDisplayName: creatorDisplayName,
      creatorUsername: creatorUsername,
      creatorAvatarUrl,
      creatorSubPrice: creatorSubPrice,
      creatorIsVerified: creatorIsVerified,
      apiBaseUrl,
      ...(tab === "reels" ? { isGroupOverride: false, groupCountOverride: 1 } : {})
    };
    const mappedTabRows = tabRows.map(v => mapCreatorVideoRow(v, videoMeta));
    const albumAttached = (tab === "reels" || skipAlbumAttach)
      ? mappedTabRows
      : await attachAlbumSiblingsToCreatorVideos(mappedTabRows, videoMeta);
    const mappedVideos = req.user?.id
      ? await attachWatchStateToVideos(pool, { userId: req.user.id }, albumAttached)
      : albumAttached;

    res.json({
      page,
      limit,
      total: totalVideos,
      videos: mappedVideos,
      hasMore: offset + mappedVideos.length < totalVideos
    });
  } catch (err) {
    console.error("[CREATOR VIDEOS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch creator videos" });
  }
});

/* =======================================================
   4.8. MANAGED CREATOR SOCIAL FOLLOWING DISCOVERY & SYNC
   GET /api/creator/managed/candidates
   POST /api/creator/managed/sync-follows
======================================================= */
router.get("/managed/candidates", authenticateOwnerOrApiKey, async (req, res) => {
  try {
    if (!req.isApiKey && req.user?.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }

    // 1. Fetch all managed creators
    const creatorsRes = await pool.query(`
      SELECT u.id, u.username, u.display_name, u.creator_category, u.created_at,
             COUNT(DISTINCT cf_in.id)::int as followers_count,
             COUNT(DISTINCT cf_out.id)::int as following_count
      FROM app_users u
      LEFT JOIN creator_follows cf_in ON (cf_in.creator_id = u.id)
      LEFT JOIN creator_follows cf_out ON (cf_out.follower_id = u.id)
      WHERE u.is_managed = TRUE AND u.is_creator = TRUE
      GROUP BY u.id, u.username, u.display_name, u.creator_category, u.created_at
      ORDER BY followers_count DESC, u.id ASC
    `);

    // 2. Fetch existing follower IDs per creator
    const followersRes = await pool.query(`
      SELECT cf.creator_id, cf.follower_id, cf.created_at
      FROM creator_follows cf
      JOIN app_users u ON cf.creator_id = u.id
      WHERE u.is_managed = TRUE AND u.is_creator = TRUE
      ORDER BY cf.created_at ASC
    `);

    // 3. Fetch existing following IDs per creator
    const followingRes = await pool.query(`
      SELECT cf.follower_id as creator_id, cf.creator_id as followed_id, cf.created_at
      FROM creator_follows cf
      JOIN app_users u ON cf.follower_id = u.id
      WHERE u.is_managed = TRUE AND u.is_creator = TRUE
      ORDER BY cf.created_at ASC
    `);

    const followersMap = {};
    for (const row of followersRes.rows) {
      if (!followersMap[row.creator_id]) followersMap[row.creator_id] = [];
      followersMap[row.creator_id].push({
        follower_id: row.follower_id,
        created_at: row.created_at
      });
    }

    const followingMap = {};
    for (const row of followingRes.rows) {
      if (!followingMap[row.creator_id]) followingMap[row.creator_id] = [];
      followingMap[row.creator_id].push({
        followed_id: Number(row.followed_id),
        created_at: row.created_at
      });
    }

    const result = creatorsRes.rows.map(c => ({
      ...c,
      followers: followersMap[c.id] || [],
      following: followingMap[c.id] || []
    }));

    return res.json({ success: true, count: result.length, creators: result });
  } catch (err) {
    console.error("[MANAGED CANDIDATES ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch managed creator candidates" });
  }
});

router.post("/managed/sync-follows", authenticateOwnerOrApiKey, async (req, res) => {
  try {
    if (!req.isApiKey && req.user?.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }

    const follows = req.body.follows;
    if (!Array.isArray(follows) || follows.length === 0) {
      return res.status(400).json({ error: "No follows provided" });
    }

    let inserted = 0;
    const CHUNK_SIZE = 500;
    for (let i = 0; i < follows.length; i += CHUNK_SIZE) {
      const chunk = follows.slice(i, i + CHUNK_SIZE);
      const values = [];
      const params = [];
      let pIdx = 1;

      for (const item of chunk) {
        const followerId = parseInt(item.follower_id, 10);
        const creatorId = parseInt(item.creator_id, 10);
        const createdAt = item.created_at ? new Date(item.created_at) : new Date();

        if (followerId && creatorId && followerId !== creatorId) {
          values.push(`($${pIdx++}, $${pIdx++}, $${pIdx++})`);
          params.push(followerId, creatorId, createdAt);
        }
      }

      if (values.length > 0) {
        const insertQuery = `
          INSERT INTO creator_follows (follower_id, creator_id, created_at)
          VALUES ${values.join(", ")}
          ON CONFLICT (follower_id, creator_id) DO NOTHING
        `;
        const resQuery = await pool.query(insertQuery, params);
        inserted += resQuery.rowCount || 0;
      }
    }

    return res.json({ success: true, inserted });
  } catch (err) {
    console.error("[MANAGED SYNC FOLLOWS ERROR]", err);
    return res.status(500).json({ error: "Failed to sync managed creator follows" });
  }
});

/* =======================================================
   4.9. MANAGED CREATOR ORGANIC REPOST DISCOVERY & SYNC
   GET /api/creator/managed/repost-candidates
   POST /api/creator/managed/sync-reposts
======================================================= */
router.get("/managed/repost-candidates", authenticateOwnerOrApiKey, async (req, res) => {
  try {
    if (!req.isApiKey && req.user?.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }

    const creatorsRes = await pool.query(`
      SELECT u.id, u.username, u.display_name, u.creator_category, u.created_at,
             COUNT(DISTINCT cf_in.id)::int AS followers_count
      FROM app_users u
      LEFT JOIN creator_follows cf_in ON cf_in.creator_id = u.id
      WHERE u.is_managed = TRUE AND u.is_creator = TRUE AND u.is_banned IS NOT TRUE
      GROUP BY u.id, u.username, u.display_name, u.creator_category, u.created_at
      ORDER BY u.id ASC
    `);

    const managedIds = creatorsRes.rows.map((r) => Number(r.id)).filter(Boolean);
    if (managedIds.length === 0) {
      return res.json({ success: true, creators: [], candidate_videos: [], recent_reposts: [] });
    }

    const [followsRes, repostStatsRes, recentRepostsRes, candidateVideosRes] = await Promise.all([
      pool.query(
        `SELECT cf.follower_id AS creator_id,
                COALESCE(au_id.id, au_tg.id) AS followed_creator_id
         FROM creator_follows cf
         LEFT JOIN app_users au_id ON au_id.id::bigint = cf.creator_id
         LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = cf.creator_id
         WHERE cf.follower_id = ANY($1::INT[])
           AND COALESCE(au_id.is_banned, au_tg.is_banned, FALSE) IS NOT TRUE`,
        [managedIds]
      ),
      pool.query(
        `SELECT r.user_id,
                COUNT(*) FILTER (WHERE r.created_at >= NOW() - INTERVAL '24 hours')::int AS reposts_24h,
                COUNT(*)::int AS total_reposts,
                MAX(r.created_at) AS last_repost_at
         FROM reposts r
         WHERE r.user_id = ANY($1::INT[])
         GROUP BY r.user_id`,
        [managedIds]
      ),
      pool.query(
        `SELECT r.user_id, r.message_id, r.created_at
         FROM reposts r
         WHERE r.user_id = ANY($1::INT[])
           AND r.created_at >= NOW() - INTERVAL '45 days'
         ORDER BY r.created_at DESC
         LIMIT 5000`,
        [managedIds]
      ),
      pool.query(
        `WITH RankedCandidates AS (
           SELECT v.id,
                  v.message_id,
                  COALESCE(au_id.id, au_tg.id) AS owner_id,
                  v.category,
                  COALESCE(v.views, 0) AS views,
                  COALESCE(v.likes_count, 0) AS likes_count,
                  COALESCE(v.comments_count, 0) AS comments_count,
                  COALESCE(v.shares_count, 0) AS shares_count,
                  COALESCE(v.saves_count, 0) AS saves_count,
                  COALESCE(v.reposts_count, 0) AS reposts_count,
                  v.media_group_id,
                  v.created_at,
                  ROW_NUMBER() OVER(
                    PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
                    ORDER BY v.created_at ASC
                  ) AS rn
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE v.created_at >= NOW() - INTERVAL '14 days'
             AND LOWER(COALESCE(v.category, '')) != 'premium'
             AND (v.status = 'ready' OR v.status IS NULL)
             AND (v.status != 'flagged' AND v.status != 'deleted')
             AND (v.flags_count < 5 OR v.flags_count IS NULL)
             AND COALESCE(au_id.is_managed, au_tg.is_managed, FALSE) = TRUE
             AND COALESCE(au_id.is_banned, au_tg.is_banned, FALSE) IS NOT TRUE
             AND COALESCE(au_id.id, au_tg.id) IS NOT NULL
         )
         SELECT id, message_id, owner_id, category, views, likes_count, comments_count,
                shares_count, saves_count, reposts_count, media_group_id, created_at
         FROM RankedCandidates
         WHERE rn = 1
         ORDER BY created_at DESC
         LIMIT 800`
      )
    ]);

    const followingMap = new Map();
    for (const row of followsRes.rows) {
      const cid = Number(row.creator_id);
      const fid = Number(row.followed_creator_id);
      if (!cid || !fid || cid === fid) continue;
      if (!followingMap.has(cid)) followingMap.set(cid, new Set());
      followingMap.get(cid).add(fid);
    }

    const statsMap = new Map();
    for (const row of repostStatsRes.rows) {
      statsMap.set(Number(row.user_id), {
        reposts_24h: Number(row.reposts_24h || 0),
        total_reposts: Number(row.total_reposts || 0),
        last_repost_at: row.last_repost_at || null
      });
    }

    const creators = creatorsRes.rows.map((c) => {
      const st = statsMap.get(Number(c.id)) || { reposts_24h: 0, total_reposts: 0, last_repost_at: null };
      return {
        id: Number(c.id),
        username: c.username,
        display_name: c.display_name,
        creator_category: c.creator_category,
        followers_count: Number(c.followers_count || 0),
        reposts_24h: st.reposts_24h,
        total_reposts: st.total_reposts,
        last_repost_at: st.last_repost_at,
        following_creator_ids: Array.from(followingMap.get(Number(c.id)) || [])
      };
    });

    return res.json({
      success: true,
      creators,
      candidate_videos: candidateVideosRes.rows.map((v) => ({
        id: Number(v.id),
        message_id: String(v.message_id),
        owner_id: Number(v.owner_id),
        category: v.category || "",
        views: Number(v.views || 0),
        likes_count: Number(v.likes_count || 0),
        comments_count: Number(v.comments_count || 0),
        shares_count: Number(v.shares_count || 0),
        saves_count: Number(v.saves_count || 0),
        reposts_count: Number(v.reposts_count || 0),
        media_group_id: v.media_group_id || null,
        created_at: v.created_at
      })),
      recent_reposts: recentRepostsRes.rows.map((r) => ({
        user_id: Number(r.user_id),
        message_id: String(r.message_id),
        created_at: r.created_at
      }))
    });
  } catch (err) {
    console.error("[MANAGED REPOST CANDIDATES ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch managed repost candidates" });
  }
});

router.post("/managed/sync-reposts", authenticateOwnerOrApiKey, async (req, res) => {
  try {
    if (!req.isApiKey && req.user?.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }

    const items = req.body?.reposts;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "No reposts provided" });
    }

    const cleaned = [];
    const candidateUserIds = new Set();
    const candidateMsgIds = new Set();

    for (const raw of items.slice(0, 200)) {
      const uid = parseInt(raw?.user_id, 10);
      const mid = String(raw?.message_id || "").trim();
      const createdAt = raw?.created_at ? new Date(raw.created_at) : new Date();
      if (!uid || !mid || Number.isNaN(createdAt.getTime())) continue;
      cleaned.push({ user_id: uid, message_id: mid, created_at: createdAt });
      candidateUserIds.add(uid);
      candidateMsgIds.add(mid);
    }

    if (cleaned.length === 0) {
      return res.json({ success: true, inserted: 0 });
    }

    const [validUsersRes, validVideosRes] = await Promise.all([
      pool.query(
        "SELECT id FROM app_users WHERE id = ANY($1::INT[]) AND is_managed = TRUE AND is_banned IS NOT TRUE",
        [Array.from(candidateUserIds)]
      ),
      pool.query(
        `SELECT v.message_id, COALESCE(au_id.id, au_tg.id) AS owner_id
         FROM videos v
         LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
         LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
         WHERE v.message_id = ANY($1::TEXT[])
           AND LOWER(COALESCE(v.category, '')) != 'premium'
           AND (v.status = 'ready' OR v.status IS NULL)
           AND (v.status != 'flagged' AND v.status != 'deleted')
           AND (v.flags_count < 5 OR v.flags_count IS NULL)`,
        [Array.from(candidateMsgIds)]
      )
    ]);

    const validUserSet = new Set(validUsersRes.rows.map((r) => Number(r.id)));
    const videoOwnerMap = new Map(validVideosRes.rows.map((r) => [String(r.message_id), r.owner_id ? Number(r.owner_id) : null]));

    const values = [];
    const params = [];
    let pIdx = 1;
    const seenPairs = new Set();

    for (const row of cleaned) {
      if (!validUserSet.has(row.user_id)) continue;
      if (!videoOwnerMap.has(row.message_id)) continue;
      const ownerId = videoOwnerMap.get(row.message_id);
      if (ownerId && ownerId === row.user_id) continue;
      const pairKey = `${row.user_id}:${row.message_id}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      values.push(`($${pIdx++}, $${pIdx++}, $${pIdx++})`);
      params.push(row.user_id, row.message_id, row.created_at);
    }

    if (values.length === 0) {
      return res.json({ success: true, inserted: 0 });
    }

    const insertRes = await pool.query(
      `INSERT INTO reposts (user_id, message_id, created_at)
       VALUES ${values.join(", ")}
       ON CONFLICT (user_id, message_id) DO NOTHING
       RETURNING message_id`,
      params
    );

    const insertedCounts = new Map();
    for (const r of insertRes.rows) {
      const m = String(r.message_id);
      insertedCounts.set(m, (insertedCounts.get(m) || 0) + 1);
    }

    if (insertedCounts.size > 0) {
      const msgArr = Array.from(insertedCounts.keys());
      const cntArr = msgArr.map((m) => insertedCounts.get(m));
      await pool.query(
        `UPDATE videos v
         SET reposts_count = COALESCE(v.reposts_count, 0) + u.cnt
         FROM (SELECT UNNEST($1::TEXT[]) AS message_id, UNNEST($2::INT[]) AS cnt) u
         WHERE v.message_id = u.message_id`,
        [msgArr, cntArr]
      );
    }

    return res.json({ success: true, inserted: insertRes.rows.length });
  } catch (err) {
    console.error("[MANAGED SYNC REPOSTS ERROR]", err);
    return res.status(500).json({ error: "Failed to sync managed creator reposts" });
  }
});

/* =======================================================
   5. FOLLOW / UNFOLLOW CREATOR (FREE GENERAL FOLLOWING)
   POST /api/creator/:username/follow
======================================================= */
router.post("/:username/follow", authenticateOwnerOrApiKey, async (req, res) => {
  const { username } = req.params;
  let followerId = req.user?.id;

  if (req.isApiKey) {
    if (req.body?.follower_id) {
      followerId = parseInt(req.body.follower_id, 10);
    } else if (req.body?.follower_username) {
      const fRes = await pool.query(
        "SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)",
        [req.body.follower_username]
      );
      if (fRes.rows.length > 0) followerId = fRes.rows[0].id;
    }
  }

  if (!followerId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  // 🛑 Strict check: User must be email verified to follow creators
  if (!req.isApiKey && req.user?.role !== "admin") {
    const userRes = await pool.query(
      "SELECT email, COALESCE(email_verified, FALSE) as email_verified, is_managed, is_verified FROM app_users WHERE id = $1",
      [followerId]
    );
    const u = userRes.rows[0];
    if (!u || (!u.email_verified && !u.is_managed && !u.is_verified)) {
      return res.status(403).json({
        error: "Email verification required to follow creators.",
        requires_email_verification: true,
        email: u?.email || ""
      });
    }
  }

  try {
    let creatorRes = await pool.query(
      "SELECT id, username FROM app_users WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(display_name, '')) = LOWER($1)",
      [username]
    );

    let creatorId = creatorRes.rows[0]?.id;

    if (!creatorId) {
      const tgRes = await pool.query(
        "SELECT user_id FROM users WHERE LOWER(COALESCE(username, '')) = LOWER($1) OR LOWER(COALESCE(full_name, '')) = LOWER($1)",
        [username]
      );
      creatorId = tgRes.rows[0]?.user_id;
    }

    if (!creatorId) {
      return res.status(404).json({ error: "Creator not found" });
    }

    if (String(followerId) === String(creatorId)) {
      return res.status(400).json({ error: "You cannot follow yourself" });
    }

    const existing = await pool.query(
      "SELECT id FROM creator_follows WHERE follower_id = $1 AND creator_id = $2",
      [followerId, creatorId]
    );

    let isFollowing = false;
    if (existing.rows.length > 0) {
      await pool.query(
        "DELETE FROM creator_follows WHERE follower_id = $1 AND creator_id = $2",
        [followerId, creatorId]
      );
      isFollowing = false;
    } else {
      await pool.query(
        `INSERT INTO creator_follows (follower_id, creator_id) 
         VALUES ($1, $2)
         ON CONFLICT (follower_id, creator_id) DO NOTHING`,
        [followerId, creatorId]
      );
      isFollowing = true;

      if (!req.isApiKey) {
        pool.query(
          "SELECT username, COALESCE(display_name, username) AS display_name FROM app_users WHERE id = $1 LIMIT 1",
          [followerId]
        ).then((fMeta) => {
          const fname = fMeta.rows[0]?.display_name || fMeta.rows[0]?.username || "Someone";
          const fhandle = fMeta.rows[0]?.username || null;
          createNotification(pool, {
            userId: creatorId,
            actorId: followerId,
            type: "follow",
            title: `${fname} started following you`,
            body: fhandle ? `@${fhandle}` : "",
            entityId: fhandle || String(followerId),
            creatorUsername: fhandle
          });
        }).catch(() => {});
      }
    }

    const totalRes = await pool.query(
      "SELECT COUNT(*) FROM creator_follows WHERE creator_id = $1",
      [creatorId]
    );

    invalidateForYouCacheForViewer({ userId: followerId });

    recordServerBehaviorEvent(pool, {
      req,
      userId: followerId,
      eventType: isFollowing ? "follow" : "unfollow",
      targetType: "creator",
      targetId: String(creatorId),
      source: req.isApiKey ? "userbot" : "server",
      metadata: { creator_username: creatorRes.rows[0]?.username || username }
    });

    res.json({
      success: true,
      following: isFollowing,
      followers_count: Number(totalRes.rows[0]?.count || 0)
    });
  } catch (err) {
    console.error("[CREATOR FOLLOW ERROR]", err);
    res.status(500).json({ error: "Failed to update follow status" });
  }
});

/* =======================================================
   6. SUBSCRIBE TO CREATOR (PAID VIP ACCESS)
   POST /api/creator/:username/subscribe
======================================================= */
router.post("/:username/subscribe", authenticateToken, async (req, res) => {
  const { username } = req.params;
  const subscriberId = req.user.id;

  // 🛑 Strict check: User must be email verified to subscribe to creators
  if (req.user?.role !== "admin") {
    const userRes = await pool.query(
      "SELECT email, COALESCE(email_verified, FALSE) as email_verified, is_managed, is_verified FROM app_users WHERE id = $1",
      [subscriberId]
    );
    const u = userRes.rows[0];
    if (!u || (!u.email_verified && !u.is_managed && !u.is_verified)) {
      return res.status(403).json({
        error: "Email verification required to subscribe to creators.",
        requires_email_verification: true,
        email: u?.email || ""
      });
    }
  }

  try {
    // Find creator ID
    let creatorRes = await pool.query(
      "SELECT id, username, subscription_price FROM app_users WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(display_name, '')) = LOWER($1)",
      [username]
    );

    let creatorId = creatorRes.rows[0]?.id;
    let subscriptionPrice = Number(creatorRes.rows[0]?.subscription_price || 0);

    if (!creatorId) {
      // Check telegram users
      const tgRes = await pool.query(
        "SELECT user_id FROM users WHERE LOWER(COALESCE(username, '')) = LOWER($1) OR LOWER(COALESCE(full_name, '')) = LOWER($1)",
        [username]
      );
      creatorId = tgRes.rows[0]?.user_id;
    }

    if (!creatorId) {
      return res.status(404).json({ error: "Creator not found" });
    }

    if (String(subscriberId) === String(creatorId)) {
      return res.status(400).json({ error: "You cannot subscribe to yourself" });
    }

    // Check existing active subscription
    const existing = await pool.query(
      "SELECT id, status, expires_at FROM creator_subscriptions WHERE subscriber_id = $1 AND creator_id = $2 AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())",
      [subscriberId, creatorId]
    );

    let isSubscribed = false;
    if (existing.rows.length > 0) {
      // Unsubscribe / Cancel
      await pool.query(
        "DELETE FROM creator_subscriptions WHERE subscriber_id = $1 AND creator_id = $2",
        [subscriberId, creatorId]
      );
      isSubscribed = false;
    } else {
      if (subscriptionPrice > 0) {
        return res.status(402).json({ 
          error: "Paid creator VIP requires Stars checkout (/api/stars/spend/creator-sub).",
          requires_payment: true,
          price: subscriptionPrice,
          price_stars: subscriptionPrice
        });
      }
      // Free subscribe
      await pool.query(
        `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, status, expires_at) 
         VALUES ($1, $2, 0, 'active', NULL)
         ON CONFLICT (subscriber_id, creator_id)
         DO UPDATE SET status = 'active', amount_paid = 0, expires_at = NULL`,
        [subscriberId, creatorId]
      );
      await pool.query(
        `INSERT INTO creator_follows (follower_id, creator_id)
         VALUES ($1, $2)
         ON CONFLICT (follower_id, creator_id) DO NOTHING`,
        [subscriberId, creatorId]
      );
      isSubscribed = true;

      pool.query(
        "SELECT username, COALESCE(display_name, username) AS display_name FROM app_users WHERE id = $1 LIMIT 1",
        [subscriberId]
      ).then((sMeta) => {
        const sname = sMeta.rows[0]?.display_name || sMeta.rows[0]?.username || "A fan";
        const shandle = sMeta.rows[0]?.username || null;
        createNotification(pool, {
          userId: creatorId,
          actorId: subscriberId,
          type: "subscribe",
          title: `${sname} subscribed to your VIP`,
          body: shandle ? `@${shandle}` : "New VIP fan unlocked your content",
          entityId: shandle || String(subscriberId),
          creatorUsername: shandle
        });
      }).catch(() => {});
    }

    const totalRes = await pool.query(
      "SELECT COUNT(*) FROM creator_subscriptions WHERE creator_id = $1 AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())",
      [creatorId]
    );

    invalidateForYouCacheForViewer({ userId: subscriberId });

    if (isSubscribed) {
      recordServerBehaviorEvent(pool, {
        req,
        userId: subscriberId,
        eventType: "subscription_created",
        targetType: "creator",
        targetId: String(creatorId),
        category: "free",
        valueNum: 0,
        metadata: { creator_username: username }
      });
    }

    res.json({
      success: true,
      subscribed: isSubscribed,
      subscribers_count: Number(totalRes.rows[0]?.count || 0)
    });
  } catch (err) {
    console.error("[CREATOR SUBSCRIBE ERROR]", err);
    res.status(500).json({ error: "Failed to update subscription" });
  }
});

/* =======================================================
   6. TIP CREATOR
   POST /api/creator/:username/tip
======================================================= */
router.post("/:username/tip", authenticateToken, async (req, res) => {
  return res.status(400).json({
    error: "Creator Gifts use Stars checkout. Please send a Gift via /api/stars/spend/gift."
  });
});

/* =======================================================
   7. GET FEATURED CREATORS (AUTHENTIC TELEGRAM CREATORS ONLY)
   GET /api/creator/featured/list
======================================================= */
// 🟢 In-memory cache for featured creators list (5m TTL + singleflight dedup)
let cachedFeaturedCreators = null;
let cachedFeaturedTime = 0;
let cachedFeaturedInFlight = null;
const FEATURED_CACHE_TTL = 5 * 60 * 1000;

async function buildGlobalFeaturedCreatorsPool() {
  const fetchLimit = 80;
  const query = `SELECT u.id, u.username, u.display_name,
            CASE
              WHEN u.avatar_url IS NOT NULL AND u.avatar_url != '' AND u.avatar_url NOT LIKE '%default-avatar%' THEN u.avatar_url
              ELSE '/api/avatar?user_id=' || COALESCE(u.telegram_user_id, u.id)
            END as avatar_url,
            u.banner_url, u.creator_category,
            u.creator_bio, u.is_verified, u.subscription_price, u.telegram_user_id
     FROM app_users u
     WHERE (
       u.email LIKE 'tg_%@internal.naijahomemade.com'
       OR u.email = 'support@naijahomemade.com'
       OR (u.is_managed = TRUE AND (u.telegram_user_id > 10000000 OR u.telegram_user_id < 0))
     )
     AND COALESCE(u.is_userbot, FALSE) = FALSE
     AND (u.email NOT LIKE '%@gmail.com' AND u.email NOT LIKE '%@yahoo.com' AND u.email NOT LIKE '%@hotmail.com')
     ORDER BY RANDOM()
     LIMIT $1`;

  const creatorsRes = await pool.query(query, [fetchLimit]);
  const baseCreators = creatorsRes.rows || [];
  const creatorIds = baseCreators.map((c) => c.id).filter(Boolean);

  // Batch follow counts + sample videos + active story usernames only for the 80 selected creators
  const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
  const lookupIds = Array.from(
    new Set(
      baseCreators
        .flatMap((c) => [c.id, c.telegram_user_id])
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n))
    )
  );

  const [followCountRes, sampleVideosRes, activeStoriesRes] = await Promise.all([
    lookupIds.length > 0
      ? pool.query(
          `SELECT creator_id, COUNT(*)::INT AS cnt
           FROM creator_follows
           WHERE creator_id = ANY($1::BIGINT[])
           GROUP BY creator_id`,
          [lookupIds]
        )
      : Promise.resolve({ rows: [] }),
    creatorIds.length > 0
      ? pool.query(
          `WITH creator_input AS (
             SELECT u.id AS creator_id, u.telegram_user_id, LOWER(u.username) AS username
             FROM app_users u
             WHERE u.id = ANY($1::INT[])
           ),
           creator_keys AS (
             SELECT creator_id, creator_id::BIGINT AS uploader_key FROM creator_input
             UNION
             SELECT creator_id, telegram_user_id::BIGINT AS uploader_key FROM creator_input WHERE telegram_user_id IS NOT NULL
             UNION
             SELECT ci.creator_id, u.user_id::BIGINT AS uploader_key
             FROM creator_input ci
             JOIN users u ON LOWER(u.username) = ci.username
           ),
           creator_videos AS (
             SELECT
               ck.creator_id,
               v.id, v.chat_id, v.message_id, v.cloudflare_id,
               v.views, v.likes_count, v.category, v.caption, v.created_at,
               ROW_NUMBER() OVER (PARTITION BY ck.creator_id ORDER BY v.created_at DESC) as rank
             FROM creator_keys ck
             JOIN videos v ON v.uploader_id = ck.uploader_key AND v.status = 'ready'
           )
           SELECT * FROM creator_videos WHERE rank <= 12`,
          [creatorIds]
        ).catch((vidErr) => {
          console.error("[FEATURED CREATORS SAMPLE VIDEOS ERROR]", vidErr);
          return { rows: [] };
        })
      : Promise.resolve({ rows: [] }),
    pool.query("SELECT DISTINCT LOWER(username) as username FROM creator_stories WHERE is_active = TRUE AND expires_at > NOW()")
      .catch(() => ({ rows: [] }))
  ]);

  const followCntByKey = new Map();
  followCountRes.rows.forEach((r) => followCntByKey.set(String(r.creator_id), Number(r.cnt || 0)));

  const videosByCreator = {};
  for (const row of sampleVideosRes.rows) {
    if (!videosByCreator[row.creator_id]) videosByCreator[row.creator_id] = [];
    videosByCreator[row.creator_id].push(row);
  }

  const activeStoryUsernames = new Set(activeStoriesRes.rows.map((r) => r.username));

  const enriched = baseCreators.map((c) => {
    const followersCount =
      (followCntByKey.get(String(c.id)) || 0) +
      (c.telegram_user_id && String(c.telegram_user_id) !== String(c.id)
        ? (followCntByKey.get(String(c.telegram_user_id)) || 0)
        : 0);

    const poolVideos = videosByCreator[c.id] || [];
    const shuffled = [...poolVideos].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, 4);

    const sample_videos = selected.map((v) => ({
      id: v.id,
      chat_id: v.chat_id,
      message_id: v.message_id,
      cloudflare_id: v.cloudflare_id,
      thumbnail_url: formatThumbnailUrl(v, apiBaseUrl),
      views: Number(v.views || 0),
      likes_count: Number(v.likes_count || 0),
      category: v.category,
      caption: v.caption ? String(v.caption).slice(0, 120) : "",
      is_premium: String(v.category || "").toLowerCase().trim() === "premium",
      subscription_price: Number(c.subscription_price || 0),
      uploader_id: c.telegram_user_id || c.id,
      uploader_name: c.display_name || c.username,
      uploader_handle: c.username
    }));

    const unameLower = String(c.username || "").toLowerCase();
    return {
      ...c,
      creator_bio: c.creator_bio ? String(c.creator_bio).slice(0, 260) : "",
      followers_count: followersCount,
      is_following: false,
      has_active_story: activeStoryUsernames.has(unameLower),
      has_viewed_story: false,
      sample_videos
    };
  });

  enriched.sort((a, b) => {
    const aCount = (a.sample_videos && a.sample_videos.length > 0) ? 1 : 0;
    const bCount = (b.sample_videos && b.sample_videos.length > 0) ? 1 : 0;
    return bCount - aCount;
  });

  cachedFeaturedCreators = enriched;
  cachedFeaturedTime = Date.now();
  return enriched;
}

async function rankFeaturedCreatorsForViewer(pool, viewer, creators, { limit = 24, categoriesFilter = [], excludeFollowing = false } = {}) {
  if (!Array.isArray(creators) || creators.length === 0) return [];
  const profile = await getUserAffinityProfile(pool, viewer);

  // Lookalike boost: creators followed by users who follow the same creators as the viewer
  const lookalikeScores = new Map();
  if (viewer?.userId && profile.followedCreatorIds.size > 0) {
    try {
      const followedNums = Array.from(profile.followedCreatorIds)
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n))
        .slice(0, 30);
      if (followedNums.length > 0) {
        const lookRes = await pool.query(
          `SELECT cf2.creator_id, COUNT(*)::INT AS overlap_cnt
           FROM creator_follows cf1
           JOIN creator_follows cf2 ON cf1.follower_id = cf2.follower_id
           WHERE cf1.creator_id = ANY($1::BIGINT[])
             AND cf2.follower_id != $2
             AND NOT (cf2.creator_id = ANY($1::BIGINT[]))
           GROUP BY cf2.creator_id
           ORDER BY overlap_cnt DESC
           LIMIT 40`,
          [followedNums, viewer.userId]
        );
        lookRes.rows.forEach((r) => lookalikeScores.set(String(r.creator_id), Number(r.overlap_cnt || 0)));
      }
    } catch (_) {}
  }

  let unviewedStoryUsernames = null;
  if (viewer?.userId) {
    try {
      const viewedRes = await pool.query(
        `SELECT DISTINCT LOWER(s.username) AS username
         FROM creator_stories s
         LEFT JOIN creator_story_views v ON (v.story_id = s.id AND v.user_id = $1)
         WHERE s.is_active = TRUE AND s.expires_at > NOW() AND v.id IS NULL`,
        [viewer.userId]
      );
      unviewedStoryUsernames = new Set(viewedRes.rows.map((r) => r.username));
    } catch (_) {}
  }

  const filterCatSet = new Set(categoriesFilter.map((c) => String(c || "").toLowerCase().trim()).filter(Boolean));

  const enriched = creators.map((c) => {
    const unameLower = String(c.username || "").toLowerCase();
    const isFollowing = Boolean(
      viewer?.userId &&
      (profile.followedCreatorIds.has(String(c.id)) ||
        (c.telegram_user_id && profile.followedCreatorIds.has(String(c.telegram_user_id))))
    );
    const hasViewedStory = unviewedStoryUsernames
      ? Boolean(c.has_active_story && !unviewedStoryUsernames.has(unameLower))
      : Boolean(c.has_viewed_story);

    const creatorCats = new Set();
    if (c.creator_category) creatorCats.add(String(c.creator_category).toLowerCase().trim());
    (c.sample_videos || []).forEach((sv) => {
      if (sv?.category) creatorCats.add(String(sv.category).toLowerCase().trim());
    });

    let score = 0;
    // Unfollowed discovery priority
    if (!isFollowing) score += 25;
    else if (excludeFollowing) score -= 200;

    // Explicit requested categories (e.g. onboarding step)
    creatorCats.forEach((cat) => {
      if (filterCatSet.has(cat)) score += 35;
      const cw = profile.categoryWeights.get(cat) || 0;
      if (cw > 0) score += Math.min(25, cw * 2);
      const nw = profile.negativeCategoryWeights.get(cat) || 0;
      if (nw > 0) score -= Math.min(18, nw * 2);
    });

    // Behavioral creator affinity & negative penalty
    const crAff = profile.creatorAffinityWeights.get(String(c.id)) || (c.telegram_user_id ? profile.creatorAffinityWeights.get(String(c.telegram_user_id)) : 0) || 0;
    score += Math.min(20, crAff * 2);
    const negCr = profile.negativeCreatorWeights.get(String(c.id)) || 0;
    score -= Math.min(35, negCr * 3);

    // Lookalike overlap
    const lookCnt = lookalikeScores.get(String(c.id)) || (c.telegram_user_id ? lookalikeScores.get(String(c.telegram_user_id)) : 0) || 0;
    if (lookCnt > 0) score += Math.min(22, lookCnt * 4);

    // Active unviewed story & content richness
    if (c.has_active_story && !hasViewedStory) score += 12;
    if (c.sample_videos && c.sample_videos.length > 0) score += 10;
    score += Math.min(10, Math.log10(Math.max(10, Number(c.followers_count || 0))) * 3);
    score += Math.random() * 6; // Keep mild dynamic freshness

    return {
      ...c,
      is_following: isFollowing,
      has_viewed_story: hasViewedStory,
      _score: score
    };
  });

  const filtered = excludeFollowing ? enriched.filter((c) => !c.is_following) : enriched;
  filtered.sort((a, b) => b._score - a._score);
  return filtered.slice(0, limit).map(({ _score, ...rest }) => rest);
}

router.get("/featured/list", optionalAuth, async (req, res) => {
  try {
    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const currentUserId = viewer.userId || null;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 24, 1), 150);
    const search = req.query.q || req.query.search || null;
    const categoriesParam = String(req.query.categories || "").trim();
    const categoriesFilter = categoriesParam ? categoriesParam.split(",").map((s) => s.trim()).filter(Boolean) : [];
    const excludeFollowing = req.query.exclude_following === "1";

    // Fast-path: Shared in-memory global pool (5m TTL + singleflight dedup) ranked per viewer
    if (!search || !search.trim()) {
      let basePool;
      if (cachedFeaturedCreators && Date.now() - cachedFeaturedTime < FEATURED_CACHE_TTL) {
        basePool = cachedFeaturedCreators;
      } else {
        if (!cachedFeaturedInFlight) {
          cachedFeaturedInFlight = buildGlobalFeaturedCreatorsPool().finally(() => {
            cachedFeaturedInFlight = null;
          });
        }
        basePool = await cachedFeaturedInFlight;
      }
      const personalized = await rankFeaturedCreatorsForViewer(pool, viewer, basePool, {
        limit,
        categoriesFilter,
        excludeFollowing
      });
      return res.json({ creators: personalized });
    }

    const cleanSearch = search.replace(/^@/, "").trim().toLowerCase();
    const creatorsRes = await pool.query(
      `SELECT u.id, u.username, u.display_name,
              CASE
                WHEN u.avatar_url IS NOT NULL AND u.avatar_url != '' AND u.avatar_url NOT LIKE '%default-avatar%' THEN u.avatar_url
                ELSE '/api/avatar?user_id=' || COALESCE(u.telegram_user_id, u.id)
              END as avatar_url,
              u.banner_url, u.creator_category,
              u.creator_bio, u.is_verified, u.subscription_price, u.telegram_user_id,
              CASE
                WHEN $1::INTEGER IS NOT NULL AND (
                  EXISTS (SELECT 1 FROM creator_follows f1 WHERE f1.follower_id = $1::INTEGER AND f1.creator_id = u.id)
                  OR (u.telegram_user_id IS NOT NULL AND EXISTS (SELECT 1 FROM creator_follows f2 WHERE f2.follower_id = $1::INTEGER AND f2.creator_id = u.telegram_user_id))
                ) THEN TRUE
                ELSE FALSE
              END as is_following
       FROM app_users u
       WHERE (
         u.email LIKE 'tg_%@internal.naijahomemade.com'
         OR u.email = 'support@naijahomemade.com'
         OR (u.is_managed = TRUE AND (u.telegram_user_id > 10000000 OR u.telegram_user_id < 0))
       )
       AND COALESCE(u.is_userbot, FALSE) = FALSE
       AND (u.email NOT LIKE '%@gmail.com' AND u.email NOT LIKE '%@yahoo.com' AND u.email NOT LIKE '%@hotmail.com')
       AND (
         LOWER(u.username) LIKE $2
         OR LOWER(COALESCE(u.display_name, '')) LIKE $2
         OR LOWER(COALESCE(u.creator_category, '')) LIKE $2
         OR LOWER(COALESCE(u.creator_bio, '')) LIKE $2
       )
       ORDER BY u.id DESC
       LIMIT $3`,
      [currentUserId, `%${cleanSearch}%`, limit]
    );

    const searchRows = creatorsRes.rows || [];
    const lookupIds = Array.from(
      new Set(
        searchRows
          .flatMap((c) => [c.id, c.telegram_user_id])
          .map((x) => Number(x))
          .filter((n) => Number.isFinite(n))
      )
    );
    const searchCreatorIds = searchRows.map((c) => c.id).filter(Boolean);

    const [followCountRes, sampleVideosRes, activeStoriesRes] = await Promise.all([
      lookupIds.length > 0
        ? pool.query(
            `SELECT creator_id, COUNT(*)::INT AS cnt
             FROM creator_follows
             WHERE creator_id = ANY($1::BIGINT[])
             GROUP BY creator_id`,
            [lookupIds]
          )
        : Promise.resolve({ rows: [] }),
      searchCreatorIds.length > 0
        ? pool.query(
            `WITH creator_input AS (
               SELECT u.id AS creator_id, u.telegram_user_id, LOWER(u.username) AS username
               FROM app_users u
               WHERE u.id = ANY($1::INT[])
             ),
             creator_keys AS (
               SELECT creator_id, creator_id::BIGINT AS uploader_key FROM creator_input
               UNION
               SELECT creator_id, telegram_user_id::BIGINT AS uploader_key FROM creator_input WHERE telegram_user_id IS NOT NULL
               UNION
               SELECT ci.creator_id, u.user_id::BIGINT AS uploader_key
               FROM creator_input ci
               JOIN users u ON LOWER(u.username) = ci.username
             ),
             creator_videos AS (
               SELECT
                 ck.creator_id,
                 v.id, v.chat_id, v.message_id, v.cloudflare_id,
                 v.views, v.likes_count, v.category, v.caption, v.created_at,
                 ROW_NUMBER() OVER (PARTITION BY ck.creator_id ORDER BY v.created_at DESC) as rank
               FROM creator_keys ck
               JOIN videos v ON v.uploader_id = ck.uploader_key AND v.status = 'ready'
             )
             SELECT * FROM creator_videos WHERE rank <= 12`,
            [searchCreatorIds]
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      pool.query("SELECT DISTINCT LOWER(username) as username FROM creator_stories WHERE is_active = TRUE AND expires_at > NOW()")
        .catch(() => ({ rows: [] }))
    ]);

    const followCntByKey = new Map();
    followCountRes.rows.forEach((r) => followCntByKey.set(String(r.creator_id), Number(r.cnt || 0)));

    const videosByCreator = {};
    for (const row of sampleVideosRes.rows) {
      if (!videosByCreator[row.creator_id]) videosByCreator[row.creator_id] = [];
      videosByCreator[row.creator_id].push(row);
    }

    const activeStoryUsernames = new Set(activeStoriesRes.rows.map((r) => r.username));
    const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";

    let viewedStoryUsernames = new Set();
    if (currentUserId && activeStoryUsernames.size > 0) {
      try {
        const unviewedRes = await pool.query(
          `SELECT DISTINCT LOWER(s.username) as username
           FROM creator_stories s
           LEFT JOIN creator_story_views v ON (v.story_id = s.id AND v.user_id = $1)
           WHERE s.is_active = TRUE AND s.expires_at > NOW() AND v.id IS NULL`,
          [currentUserId]
        );
        viewedStoryUsernames = new Set(unviewedRes.rows.map((r) => r.username));
      } catch (_) {}
    }

    const creators = searchRows
      .map((c) => {
        const followers_count =
          (followCntByKey.get(String(c.id)) || 0) +
          (c.telegram_user_id && String(c.telegram_user_id) !== String(c.id)
            ? (followCntByKey.get(String(c.telegram_user_id)) || 0)
            : 0);
        const poolVideos = videosByCreator[c.id] || [];
        const selected = poolVideos.slice(0, 4);
        const sample_videos = selected.map((v) => ({
          id: v.id,
          chat_id: v.chat_id,
          message_id: v.message_id,
          cloudflare_id: v.cloudflare_id,
          thumbnail_url: formatThumbnailUrl(v, apiBaseUrl),
          views: Number(v.views || 0),
          likes_count: Number(v.likes_count || 0),
          category: v.category,
          caption: v.caption ? String(v.caption).slice(0, 120) : "",
          is_premium: String(v.category || "").toLowerCase().trim() === "premium",
          subscription_price: Number(c.subscription_price || 0),
          uploader_id: c.telegram_user_id || c.id,
          uploader_name: c.display_name || c.username,
          uploader_handle: c.username
        }));
        const unameLower = String(c.username || "").toLowerCase();
        const hasActiveStory = activeStoryUsernames.has(unameLower);
        const hasViewedStory = Boolean(currentUserId && hasActiveStory && !viewedStoryUsernames.has(unameLower));

        return {
          ...c,
          followers_count,
          is_following: Boolean(c.is_following),
          has_active_story: hasActiveStory,
          has_viewed_story: hasViewedStory,
          sample_videos
        };
      })
      .sort((a, b) => b.followers_count - a.followers_count || b.id - a.id);

    res.json({ creators: creators.slice(0, limit) });
  } catch (err) {
    console.error("[FEATURED CREATORS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch featured creators" });
  }
});

export default router;
