/* =====================
   Backend: In-App Notifications Service & Routes
   File: backend/notifications.js
===================== */
import express from "express";
import { authenticateToken } from "./auth.js";

/**
 * Emit a single in-app notification while respecting recipient notification settings.
 * Silently ignores self-notifications and non-critical errors.
 */
export async function createNotification(
  pool,
  {
    userId,
    actorId = null,
    type,
    title,
    body = "",
    entityId = null,
    creatorUsername = null,
    thumbnailUrl = null
  }
) {
  try {
    if (!pool || !userId || !type || !title) return false;
    const targetUserId = Number(userId);
    const actorUserId = actorId ? Number(actorId) : null;
    if (!Number.isFinite(targetUserId) || targetUserId <= 0) return false;
    if (actorUserId && actorUserId === targetUserId) return false;

    const userRes = await pool.query(
      "SELECT id, settings FROM app_users WHERE id = $1 LIMIT 1",
      [targetUserId]
    );
    if (userRes.rows.length === 0) return false;

    const settings = userRes.rows[0].settings || {};
    if ((type === "subscribe" || type === "tip") && settings.notif_subs === false) {
      return false;
    }
    if ((type === "like" || type === "repost" || type === "comment_reply" || type === "comment" || type === "follow") && settings.notif_likes === false) {
      return false;
    }
    if (type === "new_drop" && settings.notif_drops === false) {
      return false;
    }

    await pool.query(
      `INSERT INTO user_notifications
         (user_id, actor_id, type, title, body, entity_id, creator_username, thumbnail_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        targetUserId,
        actorUserId,
        String(type).slice(0, 40),
        String(title).slice(0, 200),
        body ? String(body).slice(0, 400) : null,
        entityId ? String(entityId) : null,
        creatorUsername ? String(creatorUsername).slice(0, 80) : null,
        thumbnailUrl ? String(thumbnailUrl).slice(0, 500) : null
      ]
    );
    return true;
  } catch (err) {
    console.warn("[NOTIFICATIONS] createNotification notice:", err.message);
    return false;
  }
}

/**
 * Fan out a `new_drop` notification asynchronously to followers & active VIP subscribers.
 */
export function notifyFollowersOfNewDrop(
  pool,
  {
    creatorId,
    creatorUsername,
    creatorName,
    messageId,
    caption = "",
    thumbnailUrl = null,
    isPremium = false
  }
) {
  if (!pool || !creatorId || !messageId) return;

  setImmediate(async () => {
    try {
      const recipientsRes = await pool.query(
        `SELECT DISTINCT u.id
         FROM app_users u
         WHERE u.id != $1
           AND COALESCE(u.is_banned, FALSE) = FALSE
           AND COALESCE((u.settings->>'notif_drops')::boolean, TRUE) = TRUE
           AND (
             EXISTS (
               SELECT 1 FROM creator_follows cf
               WHERE cf.follower_id = u.id
                 AND (cf.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cf.creator_id = $2))
             )
             OR EXISTS (
               SELECT 1 FROM creator_subscriptions cs
               WHERE cs.subscriber_id = u.id
                 AND cs.status = 'active'
                 AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
                 AND (cs.creator_id = $1 OR ($2::BIGINT IS NOT NULL AND cs.creator_id = $2))
             )
           )
         LIMIT 500`,
        [Number(creatorId), null]
      );

      // Lookup creator's telegram_user_id in case legacy creator_follows used it
      let finalRecipientIds = recipientsRes.rows.map((r) => r.id);
      if (finalRecipientIds.length === 0) {
        const cMeta = await pool.query(
          "SELECT id, telegram_user_id FROM app_users WHERE id = $1 LIMIT 1",
          [Number(creatorId)]
        );
        const tgId = cMeta.rows[0]?.telegram_user_id || null;
        if (tgId) {
          const fallbackRes = await pool.query(
            `SELECT DISTINCT u.id
             FROM app_users u
             WHERE u.id != $1
               AND COALESCE(u.is_banned, FALSE) = FALSE
               AND COALESCE((u.settings->>'notif_drops')::boolean, TRUE) = TRUE
               AND (
                 EXISTS (SELECT 1 FROM creator_follows cf WHERE cf.follower_id = u.id AND cf.creator_id = $2)
                 OR EXISTS (
                   SELECT 1 FROM creator_subscriptions cs
                   WHERE cs.subscriber_id = u.id AND cs.creator_id = $2
                     AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
                 )
               )
             LIMIT 500`,
            [Number(creatorId), tgId]
          );
          finalRecipientIds = fallbackRes.rows.map((r) => r.id);
        }
      }

      if (finalRecipientIds.length === 0) return;

      const label = creatorName || creatorUsername || "A creator you follow";
      const title = isPremium
        ? `${label} dropped a new VIP video`
        : `${label} posted a new drop`;
      const body = caption ? String(caption).slice(0, 140) : "Tap to watch now";

      await pool.query(
        `INSERT INTO user_notifications
           (user_id, actor_id, type, title, body, entity_id, creator_username, thumbnail_url)
         SELECT uid, $2, 'new_drop', $3, $4, $5, $6, $7
         FROM UNNEST($1::INT[]) AS uid`,
        [
          finalRecipientIds,
          Number(creatorId),
          title,
          body,
          String(messageId),
          creatorUsername || null,
          thumbnailUrl || null
        ]
      );
    } catch (err) {
      console.warn("[NOTIFICATIONS] fan-out drop notice:", err.message);
    }
  });
}

/**
 * Create Express router for `/api/notifications`.
 */
export function createNotificationsRouter(pool) {
  const router = express.Router();

  router.get("/", authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const filter = String(req.query.filter || "all").toLowerCase().trim();
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 25)));
      const offset = (page - 1) * limit;

      let typeClause = "";
      if (filter === "drops") {
        typeClause = "AND n.type = 'new_drop'";
      } else if (filter === "interactions") {
        typeClause = "AND n.type IN ('like', 'comment', 'comment_reply', 'follow')";
      } else if (filter === "vip") {
        typeClause = "AND n.type IN ('subscribe', 'tip')";
      }

      const [rowsRes, unreadRes] = await Promise.all([
        pool.query(
          `SELECT n.*,
                  COALESCE(au.username, n.creator_username) AS actor_username,
                  COALESCE(au.display_name, au.username, n.creator_username) AS actor_display_name,
                  au.avatar_url AS actor_avatar_url,
                  COALESCE(au.is_verified, FALSE) AS actor_is_verified
           FROM user_notifications n
           LEFT JOIN app_users au ON n.actor_id = au.id
           WHERE n.user_id = $1 ${typeClause}
           ORDER BY n.created_at DESC
           LIMIT $2 OFFSET $3`,
          [userId, limit, offset]
        ),
        pool.query(
          "SELECT COUNT(*)::INT AS unread_count FROM user_notifications WHERE user_id = $1 AND is_read = FALSE",
          [userId]
        )
      ]);

      return res.json({
        success: true,
        notifications: rowsRes.rows,
        unread_count: Number(unreadRes.rows[0]?.unread_count || 0),
        hasMore: rowsRes.rows.length === limit,
        page
      });
    } catch (err) {
      console.error("[GET NOTIFICATIONS ERROR]", err.message);
      return res.status(500).json({ error: "Failed to load notifications" });
    }
  });

  router.get("/unread-count", authenticateToken, async (req, res) => {
    try {
      const r = await pool.query(
        "SELECT COUNT(*)::INT AS unread_count FROM user_notifications WHERE user_id = $1 AND is_read = FALSE",
        [req.user.id]
      );
      return res.json({ unread_count: Number(r.rows[0]?.unread_count || 0) });
    } catch (err) {
      return res.status(500).json({ error: "Failed to check unread notifications" });
    }
  });

  router.post("/read", authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const notificationId = req.body?.id ? Number(req.body.id) : null;
      if (notificationId && Number.isFinite(notificationId)) {
        await pool.query(
          "UPDATE user_notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2",
          [notificationId, userId]
        );
      } else {
        await pool.query(
          "UPDATE user_notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE",
          [userId]
        );
      }
      const unreadRes = await pool.query(
        "SELECT COUNT(*)::INT AS unread_count FROM user_notifications WHERE user_id = $1 AND is_read = FALSE",
        [userId]
      );
      return res.json({
        success: true,
        unread_count: Number(unreadRes.rows[0]?.unread_count || 0)
      });
    } catch (err) {
      return res.status(500).json({ error: "Failed to mark notifications as read" });
    }
  });

  return router;
}
