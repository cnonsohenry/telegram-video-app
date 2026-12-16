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
 * Helper: fast unread breakdown using idx_user_notif_unread (user_id, is_read, created_at DESC).
 */
async function getUnreadBreakdown(pool, userId) {
  const res = await pool.query(
    `SELECT
       COUNT(*)::INT AS all,
       COUNT(*) FILTER (WHERE type = 'follow')::INT AS follows,
       COUNT(*) FILTER (WHERE type IN ('like', 'repost'))::INT AS likes,
       COUNT(*) FILTER (WHERE type IN ('comment', 'comment_reply'))::INT AS comments,
       COUNT(*) FILTER (WHERE type = 'new_drop')::INT AS drops,
       COUNT(*) FILTER (WHERE type IN ('subscribe', 'tip', 'gift', 'star_topup'))::INT AS vip
     FROM user_notifications
     WHERE user_id = $1 AND is_read = FALSE`,
    [userId]
  );
  const row = res.rows[0] || {};
  return {
    unread_count: Number(row.all || 0),
    unread_by_filter: {
      all: Number(row.all || 0),
      follows: Number(row.follows || 0),
      likes: Number(row.likes || 0),
      comments: Number(row.comments || 0),
      drops: Number(row.drops || 0),
      vip: Number(row.vip || 0)
    }
  };
}

/**
 * Create Express router for `/api/notifications`.
 */
export function createNotificationsRouter(pool) {
  const router = express.Router();

  router.get("/", authenticateToken, async (req, res) => {
    try {
      const userId = Number(req.user.id);
      const filter = String(req.query.filter || "all").toLowerCase().trim();
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 60)));
      const offset = (page - 1) * limit;

      let typeClause = "";
      if (filter === "drops") {
        typeClause = "AND n.type = 'new_drop'";
      } else if (filter === "follows") {
        typeClause = "AND n.type = 'follow'";
      } else if (filter === "likes") {
        typeClause = "AND n.type IN ('like', 'repost')";
      } else if (filter === "comments") {
        typeClause = "AND n.type IN ('comment', 'comment_reply')";
      } else if (filter === "interactions") {
        typeClause = "AND n.type IN ('like', 'repost', 'comment', 'comment_reply', 'follow')";
      } else if (filter === "vip") {
        typeClause = "AND n.type IN ('subscribe', 'tip', 'gift', 'star_topup')";
      }

      const [rowsRes, unreadMeta] = await Promise.all([
        pool.query(
          `SELECT n.id, n.user_id, n.actor_id, n.type, n.title, n.body, n.entity_id,
                  n.creator_username, n.thumbnail_url, n.is_read, n.created_at,
                  COALESCE(au.username, n.creator_username) AS actor_username,
                  COALESCE(au.display_name, au.username, n.creator_username) AS actor_display_name,
                  au.avatar_url AS actor_avatar_url,
                  COALESCE(au.is_verified, FALSE) AS actor_is_verified,
                  au.telegram_user_id AS actor_telegram_user_id
           FROM user_notifications n
           LEFT JOIN app_users au ON au.id = n.actor_id
           WHERE n.user_id = $1 ${typeClause}
           ORDER BY n.created_at DESC
           LIMIT $2 OFFSET $3`,
          [userId, limit, offset]
        ),
        getUnreadBreakdown(pool, userId)
      ]);

      const rawRows = rowsRes.rows || [];

      // Collect bounded sets of actor IDs (follow-back enrichment) and missing-thumb video entity_ids
      const actorTargetIdsSet = new Set();
      const missingThumbMsgIdsSet = new Set();
      const postThumbTypes = new Set(["like", "repost", "comment", "comment_reply", "new_drop"]);

      for (const r of rawRows) {
        if (r.actor_id && Number.isFinite(Number(r.actor_id))) {
          actorTargetIdsSet.add(String(Number(r.actor_id)));
        }
        if (r.actor_telegram_user_id && Number.isFinite(Number(r.actor_telegram_user_id))) {
          actorTargetIdsSet.add(String(Number(r.actor_telegram_user_id)));
        }
        if (!r.thumbnail_url && r.entity_id && postThumbTypes.has(r.type)) {
          missingThumbMsgIdsSet.add(String(r.entity_id));
        }
      }

      const actorTargetIds = Array.from(actorTargetIdsSet);
      const missingThumbMsgIds = Array.from(missingThumbMsgIdsSet);

      const [followRes, thumbRes] = await Promise.all([
        actorTargetIds.length > 0
          ? pool.query(
              `SELECT creator_id
               FROM creator_follows
               WHERE follower_id = $1 AND creator_id = ANY($2::BIGINT[])`,
              [userId, actorTargetIds]
            )
          : Promise.resolve({ rows: [] }),
        missingThumbMsgIds.length > 0
          ? pool.query(
              `SELECT message_id, chat_id, LEFT(caption, 100) AS caption
               FROM videos
               WHERE message_id = ANY($1::TEXT[])`,
              [missingThumbMsgIds]
            )
          : Promise.resolve({ rows: [] })
      ]);

      const followedIdSet = new Set((followRes.rows || []).map((f) => String(f.creator_id)));
      const videoMetaMap = new Map();
      for (const v of thumbRes.rows || []) {
        if (!v?.message_id) continue;
        const resolvedThumb =
          v.chat_id === "internal"
            ? `https://bucket.naijahomemade.com/thumbs/internal_${v.message_id}.jpg`
            : v.chat_id
              ? `/api/thumbnail?chat_id=${encodeURIComponent(v.chat_id)}&message_id=${encodeURIComponent(v.message_id)}`
              : null;
        videoMetaMap.set(String(v.message_id), {
          thumb: resolvedThumb,
          caption: v.caption || null
        });
      }

      const notifications = rawRows.map((r) => {
        const isFollowingActor = Boolean(
          (r.actor_id && followedIdSet.has(String(r.actor_id))) ||
          (r.actor_telegram_user_id && followedIdSet.has(String(r.actor_telegram_user_id)))
        );
        const vMeta = r.entity_id ? videoMetaMap.get(String(r.entity_id)) : null;
        const { actor_telegram_user_id, ...cleanRow } = r;
        return {
          ...cleanRow,
          thumbnail_url: cleanRow.thumbnail_url || vMeta?.thumb || null,
          post_caption: vMeta?.caption || null,
          viewer_follows_actor: isFollowingActor
        };
      });

      return res.json({
        success: true,
        notifications,
        unread_count: unreadMeta.unread_count,
        unread_by_filter: unreadMeta.unread_by_filter,
        hasMore: rawRows.length === limit,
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
      const userId = Number(req.user.id);
      const rawIds = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0)
        : [];
      const singleId = req.body?.id ? Number(req.body.id) : null;

      if (rawIds.length > 0) {
        await pool.query(
          "UPDATE user_notifications SET is_read = TRUE WHERE id = ANY($1::INT[]) AND user_id = $2",
          [rawIds.slice(0, 200), userId]
        );
      } else if (singleId && Number.isFinite(singleId)) {
        await pool.query(
          "UPDATE user_notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2",
          [singleId, userId]
        );
      } else {
        await pool.query(
          "UPDATE user_notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE",
          [userId]
        );
      }

      const unreadMeta = await getUnreadBreakdown(pool, userId);
      return res.json({
        success: true,
        unread_count: unreadMeta.unread_count,
        unread_by_filter: unreadMeta.unread_by_filter
      });
    } catch (err) {
      console.error("[MARK NOTIFICATIONS READ ERROR]", err.message);
      return res.status(500).json({ error: "Failed to mark notifications as read" });
    }
  });

  router.post("/delete", authenticateToken, async (req, res) => {
    try {
      const userId = Number(req.user.id);
      const rawIds = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0)
        : [];
      const singleId = req.body?.id ? Number(req.body.id) : null;
      const targetIds = rawIds.length > 0 ? rawIds.slice(0, 200) : (singleId && Number.isFinite(singleId) ? [singleId] : []);

      if (targetIds.length === 0) {
        return res.status(400).json({ error: "No notification IDs provided" });
      }

      const delRes = await pool.query(
        "DELETE FROM user_notifications WHERE id = ANY($1::INT[]) AND user_id = $2",
        [targetIds, userId]
      );
      const unreadMeta = await getUnreadBreakdown(pool, userId);
      return res.json({
        success: true,
        deleted_count: delRes.rowCount || 0,
        unread_count: unreadMeta.unread_count,
        unread_by_filter: unreadMeta.unread_by_filter
      });
    } catch (err) {
      console.error("[DELETE NOTIFICATIONS ERROR]", err.message);
      return res.status(500).json({ error: "Failed to remove notification" });
    }
  });

  router.delete("/:id", authenticateToken, async (req, res) => {
    try {
      const userId = Number(req.user.id);
      const notifId = Number(req.params.id);
      if (!Number.isFinite(notifId) || notifId <= 0) {
        return res.status(400).json({ error: "Invalid notification ID" });
      }
      const delRes = await pool.query(
        "DELETE FROM user_notifications WHERE id = $1 AND user_id = $2",
        [notifId, userId]
      );
      const unreadMeta = await getUnreadBreakdown(pool, userId);
      return res.json({
        success: true,
        deleted_count: delRes.rowCount || 0,
        unread_count: unreadMeta.unread_count,
        unread_by_filter: unreadMeta.unread_by_filter
      });
    } catch (err) {
      return res.status(500).json({ error: "Failed to remove notification" });
    }
  });

  return router;
}
