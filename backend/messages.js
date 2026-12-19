/* =======================================================
   Backend: Direct Messaging Routes
   File: backend/messages.js
======================================================= */
import express from "express";
import fs from "fs";
import multer from "multer";
import pool from "./db.js";
import { authenticateToken } from "./auth.js";
import { uploadImageToR2 } from "./r2.js";
import { recordServerBehaviorEvent } from "./behaviorAnalytics.js";

const router = express.Router();

const dmUploadDir = fs.existsSync("/var/tmp") ? "/var/tmp/dm_uploads" : "/tmp/dm_uploads";
try { fs.mkdirSync(dmUploadDir, { recursive: true }); } catch (_) {}

const uploadDmImage = multer({
  dest: dmUploadDir,
  limits: { fileSize: 15 * 1024 * 1024 }
});

let mediaColumnsReady = false;
async function ensureMediaColumns() {
  if (mediaColumnsReady) return;
  try {
    await pool.query(`
      ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS media_url TEXT;
      ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS media_type VARCHAR(24);
    `);
    mediaColumnsReady = true;
  } catch (err) {
    console.warn("[DM MIGRATION NOTICE]", err.message);
  }
}
ensureMediaColumns();

const OFFICIAL_HANDLES = new Set(["naijaxxx", "naijahomemade"]);

async function resolveTargetUser(identifier) {
  const clean = String(identifier || "").replace(/^@/, "").trim();
  if (!clean) return null;

  const isNumericId = /^\d+$/.test(clean);
  const res = await pool.query(
    `SELECT id, username, display_name, avatar_url, role, is_verified,
            is_creator, is_managed, subscription_price, telegram_user_id, settings
     FROM app_users
     WHERE LOWER(username) = LOWER($1)
        OR ($2::BOOLEAN AND id = $3::BIGINT)
     LIMIT 1`,
    [clean, isNumericId, isNumericId ? clean : 0]
  );

  if (res.rows.length === 0) return null;
  const target = { ...res.rows[0] };
  if (String(target.id) === "458" || String(target.username || "").toLowerCase() === "naijaxxx") {
    target.avatar_url = "/api/avatar?user_id=-1004344719694&v=canonical_v1";
  }
  if (!target.display_name) target.display_name = target.username;
  return target;
}

async function evaluateMessagingPermission(senderUserId, targetUser) {
  if (!targetUser) {
    return { canMessage: false, reason: "User not found", statusCode: 404, isSubscribed: false };
  }
  if (Number(senderUserId) === Number(targetUser.id)) {
    return { canMessage: false, reason: "Cannot message yourself", statusCode: 400, isSubscribed: false };
  }

  const senderRes = await pool.query(
    "SELECT id, role, is_premium FROM app_users WHERE id = $1 LIMIT 1",
    [senderUserId]
  );
  if (senderRes.rows.length === 0) {
    return { canMessage: false, reason: "Sender account not found", statusCode: 401, isSubscribed: false };
  }
  const sender = senderRes.rows[0];

  const subPrice = Number(targetUser.subscription_price || 0);
  const isTargetCreator = Boolean(targetUser.is_creator || subPrice > 0);

  // Non-creator users can be contacted by any authenticated user
  if (!isTargetCreator) {
    return {
      canMessage: true,
      requiresSubscription: false,
      isSubscribed: false,
      reason: "open_user_dm"
    };
  }

  // Check active creator subscription (mirrors GET /api/creator/:username)
  let isSubscribed = false;
  const targetUnameLower = String(targetUser.username || "").toLowerCase();
  const isOfficial = String(targetUser.id) === "458" || OFFICIAL_HANDLES.has(targetUnameLower);

  if (sender.role === "admin" || (sender.is_premium && (isOfficial || Boolean(targetUser.is_managed)))) {
    isSubscribed = true;
  } else {
    const subCheck = await pool.query(
      `SELECT id FROM creator_subscriptions
       WHERE subscriber_id = $1
         AND (creator_id = $2 OR ($3::BIGINT IS NOT NULL AND creator_id = $3::BIGINT))
         AND status = 'active'
         AND (expires_at IS NULL OR expires_at > NOW())
       LIMIT 1`,
      [senderUserId, targetUser.id, targetUser.telegram_user_id || null]
    );
    isSubscribed = subCheck.rows.length > 0;
  }

  if (isSubscribed) {
    return {
      canMessage: true,
      requiresSubscription: false,
      isSubscribed: true,
      reason: "subscribed"
    };
  }

  // Allow replying if the creator initiated the conversation first
  const outreachCheck = await pool.query(
    `SELECT id FROM direct_messages WHERE sender_id = $1 AND recipient_id = $2 LIMIT 1`,
    [targetUser.id, senderUserId]
  );
  if (outreachCheck.rows.length > 0) {
    return {
      canMessage: true,
      requiresSubscription: false,
      isSubscribed: false,
      reason: "creator_initiated"
    };
  }

  return {
    canMessage: false,
    requiresSubscription: true,
    isSubscribed: false,
    statusCode: 403,
    reason: `Subscribe to ${targetUser.display_name || `@${targetUser.username}`} to send direct messages`
  };
}

function formatPartnerPayload(row) {
  if (!row) return null;
  const unameLower = String(row.username || "").toLowerCase();
  const avatarUrl =
    String(row.id) === "458" || unameLower === "naijaxxx"
      ? "/api/avatar?user_id=-1004344719694&v=canonical_v1"
      : row.avatar_url || null;
  return {
    id: Number(row.id),
    username: row.username,
    display_name: row.display_name || row.username,
    avatar_url: avatarUrl,
    is_verified: Boolean(row.is_verified),
    is_creator: Boolean(row.is_creator || Number(row.subscription_price || 0) > 0),
    subscription_price: Number(row.subscription_price || 0)
  };
}

function extractSharedPostId(row) {
  if (!row) return null;
  if (row.media_type === "post" && row.media_url) {
    const m = String(row.media_url).match(/\/v\/([A-Za-z0-9_-]+)/);
    if (m && m[1]) return m[1];
    if (/^[A-Za-z0-9_-]+$/.test(String(row.media_url).trim())) {
      return String(row.media_url).trim();
    }
  }
  if (typeof row.body === "string" && row.body.includes("/v/")) {
    const m = row.body.match(/https?:\/\/[^\s]*\/v\/([A-Za-z0-9_-]+)|(?:^|\s)\/v\/([A-Za-z0-9_-]+)/);
    if (m) return m[1] || m[2] || null;
  }
  return null;
}

function buildThumbUrl(v) {
  if (!v) return null;
  if (v.cloudflare_id && v.cloudflare_id !== "none" && !String(v.cloudflare_id).startsWith("r2:")) {
    const cleanId = String(v.cloudflare_id).split("?")[0];
    return `https://videodelivery.net/${cleanId}/thumbnails/thumbnail.jpg?time=1s&height=600`;
  }
  if (v.chat_id === "internal") {
    return `https://bucket.naijahomemade.com/thumbs/internal_${v.message_id}.jpg`;
  }
  return `/og-thumb/${encodeURIComponent(v.message_id)}.jpg`;
}

async function fetchSharedPostsMap(messageRows = []) {
  const idsSet = new Set();
  for (const r of messageRows) {
    const pid = extractSharedPostId(r);
    if (pid) idsSet.add(String(pid));
  }
  const ids = Array.from(idsSet);
  const map = new Map();
  if (ids.length === 0) return map;

  try {
    const vRes = await pool.query(
      `SELECT v.message_id, v.chat_id, v.caption, v.category, v.views, v.cloudflare_id, v.uploader_id,
              COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
              COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
              COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS uploader_avatar,
              COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) AS uploader_verified
       FROM videos v
       LEFT JOIN users u ON v.uploader_id = u.user_id
       LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
       LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
       WHERE v.message_id = ANY($1::text[])`,
      [ids]
    );
    for (const v of vRes.rows) {
      const handle =
        String(v.uploader_id) === "458" || String(v.uploader_id) === "-1004344719694"
          ? v.uploader_handle || "naijaxxx"
          : v.uploader_handle || "creator";
      const avatar =
        handle.toLowerCase() === "naijaxxx"
          ? "/api/avatar?user_id=-1004344719694&v=canonical_v1"
          : v.uploader_avatar || null;
      map.set(String(v.message_id), {
        message_id: String(v.message_id),
        chat_id: v.chat_id,
        caption: v.caption || "",
        category: v.category || "",
        views: Number(v.views || 0),
        is_premium: v.category === "premium",
        thumbnail_url: buildThumbUrl(v),
        creator_username: handle,
        creator_name: v.uploader_name || handle,
        creator_avatar: avatar,
        creator_verified: Boolean(v.uploader_verified)
      });
    }
  } catch (err) {
    console.warn("[DM SHARED POST ENRICH NOTICE]", err.message);
  }
  return map;
}

/* =======================================================
   1. UNREAD MESSAGE COUNT
   GET /api/messages/unread-count
======================================================= */
router.get("/unread-count", authenticateToken, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT COUNT(*)::int AS unread_count
       FROM direct_messages
       WHERE recipient_id = $1 AND is_read = FALSE`,
      [req.user.id]
    );
    return res.json({ unread_count: Number(r.rows[0]?.unread_count || 0) });
  } catch (err) {
    console.error("[DM UNREAD COUNT ERROR]", err.message);
    return res.status(500).json({ error: "Failed to fetch unread count" });
  }
});

/* =======================================================
   1B. SEARCH MESSAGEABLE USERS / CREATORS
   GET /api/messages/search?q=...
======================================================= */
router.get("/search", authenticateToken, async (req, res) => {
  const userId = Number(req.user.id);
  const cleanQ = String(req.query.q || "").replace(/^@/, "").trim();
  if (!cleanQ) return res.json({ users: [] });

  try {
    const likeQ = `%${cleanQ}%`;
    const r = await pool.query(
      `SELECT u.id, u.username, u.display_name, u.avatar_url, u.is_verified,
              u.is_creator, u.subscription_price,
              EXISTS (
                SELECT 1 FROM creator_subscriptions cs
                WHERE cs.subscriber_id = $1
                  AND (cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id))
                  AND cs.status = 'active'
                  AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
              ) AS is_subscribed
       FROM app_users u
       WHERE u.id != $1
         AND (u.username ILIKE $2 OR COALESCE(u.display_name, '') ILIKE $2)
         AND (
           (COALESCE(u.is_creator, FALSE) = FALSE AND COALESCE(u.subscription_price, 0) <= 0)
           OR EXISTS (
             SELECT 1 FROM creator_subscriptions cs
             WHERE cs.subscriber_id = $1
               AND (cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id))
               AND cs.status = 'active'
               AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
           )
           OR $3 = 'admin'
         )
       ORDER BY (LOWER(u.username) = LOWER($4)) DESC, u.is_verified DESC, u.username ASC
       LIMIT 20`,
      [userId, likeQ, req.user.role || "user", cleanQ]
    );
    return res.json({
      users: r.rows.map((row) => ({
        ...formatPartnerPayload(row),
        is_subscribed: Boolean(row.is_subscribed)
      }))
    });
  } catch (err) {
    console.error("[DM SEARCH ERROR]", err.message);
    return res.status(500).json({ error: "Failed to search users" });
  }
});

/* =======================================================
   2. CONVERSATIONS INBOX LIST
   GET /api/messages/conversations
======================================================= */
router.get("/conversations", authenticateToken, async (req, res) => {
  const userId = Number(req.user.id);
  try {
    await ensureMediaColumns();
    const convRes = await pool.query(
      `WITH ranked AS (
         SELECT DISTINCT ON (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id))
           id,
           sender_id,
           recipient_id,
           body,
           media_type,
           is_read,
           created_at,
           CASE WHEN sender_id = $1 THEN recipient_id ELSE sender_id END AS partner_id
         FROM direct_messages
         WHERE sender_id = $1 OR recipient_id = $1
         ORDER BY LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), id DESC
       ),
       unread_counts AS (
         SELECT sender_id AS partner_id, COUNT(*)::int AS unread_count
         FROM direct_messages
         WHERE recipient_id = $1 AND is_read = FALSE
         GROUP BY sender_id
       )
       SELECT
         r.id AS last_message_id,
         r.sender_id AS last_sender_id,
         r.body AS last_message,
         r.media_type AS last_media_type,
         r.is_read AS last_message_read,
         r.created_at AS last_message_at,
         COALESCE(uc.unread_count, 0) AS unread_count,
         u.id AS partner_user_id,
         u.username,
         u.display_name,
         u.avatar_url,
         u.is_verified,
         u.is_creator,
         u.subscription_price
       FROM ranked r
       JOIN app_users u ON u.id = r.partner_id
       LEFT JOIN unread_counts uc ON uc.partner_id = r.partner_id
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 100`,
      [userId]
    );

    const conversations = convRes.rows.map((row) => ({
      partner: formatPartnerPayload({
        id: row.partner_user_id,
        username: row.username,
        display_name: row.display_name,
        avatar_url: row.avatar_url,
        is_verified: row.is_verified,
        is_creator: row.is_creator,
        subscription_price: row.subscription_price
      }),
      last_message_id: row.last_message_id,
      last_message:
        row.last_media_type === "post"
          ? "🎬 Shared a video"
          : row.last_media_type === "gift"
            ? (row.last_message || "Sent a Collectible Gift")
            : row.last_message ||
              (row.last_media_type === "image"
                ? "📷 Photo"
                : row.last_media_type === "sticker"
                  ? "Sticker"
                  : ""),
      last_sender_id: Number(row.last_sender_id),
      is_from_me: Number(row.last_sender_id) === userId,
      last_message_at: row.last_message_at,
      unread_count: Number(row.unread_count || 0)
    }));

    return res.json({ conversations });
  } catch (err) {
    console.error("[DM CONVERSATIONS ERROR]", err.message);
    return res.status(500).json({ error: "Failed to load conversations" });
  }
});

/* =======================================================
   3. GET 1-ON-1 MESSAGE THREAD
   GET /api/messages/thread/:username
======================================================= */
router.get("/thread/:username", authenticateToken, async (req, res) => {
  const userId = Number(req.user.id);
  const afterId = Number(req.query.after_id || 0);
  const shouldMarkRead = req.query.mark_read !== "0";

  try {
    await ensureMediaColumns();
    const target = await resolveTargetUser(req.params.username);
    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }
    if (Number(target.id) === userId) {
      return res.status(400).json({ error: "Cannot open message thread with yourself" });
    }

    const messagesPromise = afterId > 0
      ? pool.query(
          `SELECT id, sender_id, recipient_id, body, media_url, media_type, is_read, created_at
           FROM direct_messages
           WHERE ((sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1))
             AND id > $3
           ORDER BY id ASC
           LIMIT 100`,
          [userId, target.id, afterId]
        )
      : pool.query(
          `SELECT * FROM (
             SELECT id, sender_id, recipient_id, body, media_url, media_type, is_read, created_at
             FROM direct_messages
             WHERE (sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1)
             ORDER BY id DESC
             LIMIT 100
           ) sub ORDER BY id ASC`,
          [userId, target.id]
        );

    const [perm, messagesRes] = await Promise.all([
      evaluateMessagingPermission(userId, target),
      messagesPromise,
    ]);

    if (shouldMarkRead) {
      pool.query(
        `UPDATE direct_messages
         SET is_read = TRUE, read_at = NOW()
         WHERE sender_id = $1 AND recipient_id = $2 AND is_read = FALSE`,
        [target.id, userId]
      ).catch(() => {});
    }

    const sharedPostsMap = await fetchSharedPostsMap(messagesRes.rows);

    return res.json({
      partner: formatPartnerPayload(target),
      can_message: perm.canMessage,
      requires_subscription: Boolean(perm.requiresSubscription),
      is_subscribed: Boolean(perm.isSubscribed),
      reason: perm.reason,
      messages: messagesRes.rows.map((m) => {
        const postId = extractSharedPostId(m);
        return {
          id: Number(m.id),
          sender_id: Number(m.sender_id),
          recipient_id: Number(m.recipient_id),
          is_from_me: Number(m.sender_id) === userId,
          body: m.body,
          media_url: m.media_url || null,
          media_type: m.media_type || (postId ? "post" : null),
          shared_post: postId ? sharedPostsMap.get(String(postId)) || null : null,
          is_read: Boolean(m.is_read),
          created_at: m.created_at
        };
      })
    });
  } catch (err) {
    console.error("[DM THREAD ERROR]", err.message);
    return res.status(500).json({ error: "Failed to load conversation" });
  }
});

/* =======================================================
   3B. UPLOAD DIRECT MESSAGE IMAGE TO R2
   POST /api/messages/upload-media
======================================================= */
router.post("/upload-media", authenticateToken, uploadDmImage.single("file"), async (req, res) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: "No image file provided" });
  }
  try {
    const uploaded = await uploadImageToR2(file.path, "dm_media", file.originalname || "photo.jpg");
    return res.json({
      success: true,
      media_url: uploaded.staticUrl,
      media_type: "image"
    });
  } catch (err) {
    console.error("[DM UPLOAD MEDIA ERROR]", err.message);
    return res.status(400).json({ error: err.message || "Failed to upload image" });
  } finally {
    if (file?.path && fs.existsSync(file.path)) {
      try { fs.unlinkSync(file.path); } catch (_) {}
    }
  }
});

/* =======================================================
   4. SEND DIRECT MESSAGE
   POST /api/messages/thread/:username
======================================================= */
router.post("/thread/:username", authenticateToken, async (req, res) => {
  const userId = Number(req.user.id);
  const rawBody = typeof req.body?.body === "string" ? req.body.body : "";
  const body = rawBody.replace(/\r\n/g, "\n").trim();
  const rawMediaUrl = typeof req.body?.media_url === "string" ? req.body.media_url.trim() : null;
  const rawMediaType = typeof req.body?.media_type === "string" ? req.body.media_type.trim().toLowerCase() : null;
  const allowedTypes = new Set(["image", "sticker", "post"]);
  const mediaType = rawMediaType && allowedTypes.has(rawMediaType) ? rawMediaType : null;
  const mediaUrl = (mediaType === "image" || mediaType === "post") && rawMediaUrl ? rawMediaUrl : null;

  if (!body && !mediaUrl && mediaType !== "sticker") {
    return res.status(400).json({ error: "Message text or media cannot be empty" });
  }
  if (body.length > 2000) {
    return res.status(400).json({ error: "Message is too long (max 2000 characters)" });
  }

  try {
    await ensureMediaColumns();
    const target = await resolveTargetUser(req.params.username);
    const perm = await evaluateMessagingPermission(userId, target);
    if (!perm.canMessage) {
      return res.status(perm.statusCode || 403).json({
        error: perm.reason || "You cannot message this creator",
        requires_subscription: Boolean(perm.requiresSubscription)
      });
    }

    const insertRes = await pool.query(
      `INSERT INTO direct_messages (sender_id, recipient_id, body, is_read, media_url, media_type)
       VALUES ($1, $2, $3, FALSE, $4, $5)
       RETURNING id, sender_id, recipient_id, body, media_url, media_type, is_read, created_at`,
      [userId, target.id, body, mediaUrl, mediaType]
    );

    const m = insertRes.rows[0];
    const sharedPostsMap = await fetchSharedPostsMap([m]);
    const postId = extractSharedPostId(m);

    recordServerBehaviorEvent(pool, {
      req,
      userId,
      eventType: "dm_sent",
      targetType: "conversation",
      targetId: String(target.id),
      category: mediaType || "text",
      metadata: { recipient_username: target.username || req.params.username }
    });

    return res.status(201).json({
      success: true,
      message: {
        id: Number(m.id),
        sender_id: Number(m.sender_id),
        recipient_id: Number(m.recipient_id),
        is_from_me: true,
        body: m.body,
        media_url: m.media_url || null,
        media_type: m.media_type || (postId ? "post" : null),
        shared_post: postId ? sharedPostsMap.get(String(postId)) || null : null,
        is_read: Boolean(m.is_read),
        created_at: m.created_at
      }
    });
  } catch (err) {
    console.error("[DM SEND ERROR]", err.message);
    return res.status(500).json({ error: "Failed to send message" });
  }
});

/* =======================================================
   5. DELETE OWN SENT MESSAGE
   DELETE /api/messages/:id
======================================================= */
router.delete("/:id", authenticateToken, async (req, res) => {
  const msgId = Number(req.params.id);
  if (!msgId) return res.status(400).json({ error: "Invalid message id" });

  try {
    const delRes = await pool.query(
      `DELETE FROM direct_messages WHERE id = $1 AND sender_id = $2 RETURNING id`,
      [msgId, req.user.id]
    );
    if (delRes.rowCount === 0) {
      return res.status(404).json({ error: "Message not found or not owned by you" });
    }
    return res.json({ success: true, id: msgId });
  } catch (err) {
    console.error("[DM DELETE ERROR]", err.message);
    return res.status(500).json({ error: "Failed to delete message" });
  }
});

export default router;
