import express from "express";
import axios from "axios";
import jwt from "jsonwebtoken";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import pool from "./db.js";
import { r2, R2_BUCKET_NAME } from "./r2.js";
import { purgeAvatarCache } from "./avatarCache.js";
import { isAiRefusal, sanitizeAiCaption } from "./sanitizer.js";
import { createNotification } from "./notifications.js";
import { invalidateForYouCacheForViewer } from "./personalization.js";
import { JWT_SECRET } from "./auth.js";

const DEFAULT_USERBOT_BANNER =
  "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80";

const CASUAL_USER_BIOS = [
  "night scroller | sharing clips i don't wanna lose 🌙",
  "lagos 🇳🇬 | good music, laughs & late night finds 👀",
  "camera roll dumps + whatever caught my eye today 🎬✨",
  "chronically online after midnight 😂 dropping wild clips & real reactions — say hi whenever",
  "chill timeline watcher • sharing sports highlights, nightlife moments & unhinged clips worth keeping 🔥",
  "never serious on here 😭 posting random humor, late-night playlists, and real city vibes all week",
  "weekend energy all week ✨ collecting raw clips, funny edits & unfiltered internet gems without the drama",
  "coffee in the morning, chaos on the timeline by 1am ☕️🌙 reposting what actually makes me laugh"
];

function getApiSecrets() {
  return [
    process.env.SIGNING_SECRET,
    process.env.JWT_SECRET,
    process.env.ADMIN_PASSWORD
  ].filter(Boolean);
}

async function authenticateApiSecret(req, res, next) {
  const apiKey =
    req.headers["x-api-key"] ||
    req.headers["x-api-secret"] ||
    req.body?.api_key ||
    req.query?.api_key;
  const secrets = getApiSecrets();
  if (apiKey && secrets.includes(apiKey)) {
    return next();
  }

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    try {
      const decoded = jwt.verify(authHeader.split(" ")[1], JWT_SECRET);
      if (decoded?.role === "admin") {
        return next();
      }
      if (decoded?.id) {
        const adm = await pool.query("SELECT role FROM app_users WHERE id = $1 LIMIT 1", [decoded.id]);
        if (adm.rows[0]?.role === "admin") {
          return next();
        }
      }
    } catch (_) {}
  }

  return res.status(401).json({ error: "Unauthorized" });
}

function sanitizeUsernameBase(raw) {
  let base = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_]/g, "");
  if (base.length < 3) {
    base = `member_${base || "user"}`.slice(0, 24);
  }
  return base.slice(0, 32);
}

function sanitizeBio(rawBio, fallbackSeed = 0) {
  let clean = rawBio ? String(rawBio).replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").trim() : "";
  if (clean && isAiRefusal(clean)) {
    clean = "";
  }
  if (clean) {
    // Strip accidental creator/VIP promo phrasing if inherited from scraped source
    clean = clean
      .replace(/official\s+(?:private\s+|vip\s+)?(?:channel|creator|hub)\s+(?:for|of)\s+[^.!?\n]+[.!?]?/gi, "")
      .replace(/https?:\/\/\S+|t\.me\/\S+/gi, "")
      .replace(/\s+\n/g, "\n")
      .trim();
  }
  if (!clean || isAiRefusal(clean)) {
    clean = CASUAL_USER_BIOS[Math.abs(fallbackSeed) % CASUAL_USER_BIOS.length];
  }
  return clean.slice(0, 250);
}

async function resolveUniqueUserbotUsername(preferredBase, existingUserbotId = null, sourceChannel = null) {
  const candidates = [
    preferredBase,
    `${preferredBase}_`.slice(0, 32),
    `${preferredBase}_ng`.slice(0, 32),
    `${preferredBase}01`.slice(0, 32),
    `${preferredBase}_24`.slice(0, 32),
    `${preferredBase}_vibe`.slice(0, 32)
  ];

  // If this channel already owns a userbot account, check it first
  if (sourceChannel) {
    const chRes = await pool.query(
      `SELECT id, username, is_userbot
       FROM app_users
       WHERE source_channel = $1 AND COALESCE(is_userbot, FALSE) = TRUE
       ORDER BY id ASC LIMIT 1`,
      [String(sourceChannel)]
    );
    if (chRes.rows.length > 0) {
      return { username: chRes.rows[0].username, existingId: chRes.rows[0].id };
    }
  }

  for (const cand of candidates) {
    const res = await pool.query(
      `SELECT id, username, COALESCE(is_userbot, FALSE) AS is_userbot
       FROM app_users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`,
      [cand]
    );
    if (res.rows.length === 0) {
      return { username: cand, existingId: existingUserbotId };
    }
    const row = res.rows[0];
    if (row.is_userbot && (!existingUserbotId || Number(row.id) === Number(existingUserbotId))) {
      return { username: row.username, existingId: row.id };
    }
  }

  const randomSuffix = Math.floor(100 + Math.random() * 899);
  return {
    username: `${preferredBase.slice(0, 26)}_${randomSuffix}`,
    existingId: existingUserbotId
  };
}

async function mirrorAvatarToR2(imageUrl, r2Filename) {
  if (!imageUrl || typeof imageUrl !== "string") return null;
  const trimmed = imageUrl.trim();
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) return null;
  // Already stored on our domain or R2 avatars
  if (trimmed.includes("naijahomemade.com/avatars/") || trimmed.includes("naijahomemade.com/api/avatar")) {
    return trimmed;
  }
  try {
    const resp = await axios.get(trimmed, {
      responseType: "arraybuffer",
      timeout: 7000,
      maxContentLength: 5 * 1024 * 1024,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
      }
    });
    const contentType = String(resp.headers["content-type"] || "image/jpeg").split(";")[0].trim();
    if (!contentType.startsWith("image/")) return null;
    const buffer = Buffer.from(resp.data);
    if (!buffer || buffer.length < 256) return null;
    const r2Key = `avatars/${r2Filename}`;
    await r2.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: r2Key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: "public, max-age=86400"
      })
    );
    return `/avatars/${r2Filename}?v=${Date.now()}`;
  } catch (err) {
    console.warn(`[USERBOT AVATAR] Failed mirroring ${trimmed.slice(0, 80)}: ${err.message}`);
    return null;
  }
}

function parseTimestampOrNow(rawTs) {
  if (!rawTs) return new Date();
  const parsed = new Date(rawTs);
  if (Number.isNaN(parsed.getTime())) return new Date();
  const now = Date.now();
  // Clamp between 7 days ago and now so timestamps stay chronological & realistic
  if (parsed.getTime() > now) return new Date(now);
  if (now - parsed.getTime() > 7 * 86400 * 1000) return new Date(now);
  return parsed;
}

export function createUserbotsRouter() {
  const router = express.Router();

  /**
   * POST /api/userbots/upsert-profile
   * Creates or updates an autonomous regular-user account (`is_userbot = TRUE`,
   * `is_creator = FALSE`, `is_managed = FALSE`, `is_verified = FALSE`).
   */
  router.post("/upsert-profile", authenticateApiSecret, async (req, res) => {
    try {
      const {
        username,
        display_name,
        avatar_url,
        banner_url,
        bio,
        source_channel,
        location,
        social_links
      } = req.body || {};

      if (!username && !display_name && !source_channel) {
        return res.status(400).json({ error: "Missing username or source_channel" });
      }

      const cleanChannel = source_channel ? String(source_channel).trim() : null;
      const baseHandle = sanitizeUsernameBase(
        username || display_name || (cleanChannel ? `u_${cleanChannel.replace("-", "")}` : "member")
      );
      const { username: finalUsername, existingId } = await resolveUniqueUserbotUsername(
        baseHandle,
        null,
        cleanChannel
      );

      let finalDisplayName = display_name ? sanitizeAiCaption(String(display_name).trim()) : finalUsername;
      if (!finalDisplayName || isAiRefusal(finalDisplayName)) {
        finalDisplayName = finalUsername;
      }
      finalDisplayName = finalDisplayName.slice(0, 80);

      const seed = finalUsername.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const cleanBio = sanitizeBio(bio, seed);

      let finalAvatarUrl = null;
      if (avatar_url && typeof avatar_url === "string") {
        finalAvatarUrl = await mirrorAvatarToR2(avatar_url, `userbot_${finalUsername}.jpg`);
      }
      if (!finalAvatarUrl && cleanChannel) {
        finalAvatarUrl = `/api/avatar?user_id=${encodeURIComponent(cleanChannel)}`;
      }
      if (!finalAvatarUrl) {
        finalAvatarUrl = `/api/avatar?username=${encodeURIComponent(finalUsername)}`;
      }

      const finalBannerUrl =
        banner_url && typeof banner_url === "string" && banner_url.startsWith("http")
          ? banner_url.slice(0, 500)
          : DEFAULT_USERBOT_BANNER;

      const safeSocialLinks =
        social_links && typeof social_links === "object" && !Array.isArray(social_links)
          ? social_links
          : {};

      const syntheticEmail = `ub_${finalUsername}@internal.naijahomemade.com`;

      let userRow;
      if (existingId) {
        const upd = await pool.query(
          `UPDATE app_users
           SET display_name = COALESCE(NULLIF($1, ''), display_name),
               creator_bio = COALESCE(NULLIF($2, ''), creator_bio),
               avatar_url = CASE
                 WHEN $3::TEXT IS NOT NULL AND ($3::TEXT LIKE '/avatars/%' OR COALESCE(avatar_url, '') IN ('', '/assets/default-avatar.png'))
                   THEN $3::TEXT
                 ELSE COALESCE(avatar_url, $3::TEXT)
               END,
               banner_url = COALESCE(NULLIF($4, ''), banner_url),
               source_channel = COALESCE($5, source_channel),
               location = COALESCE(NULLIF($6, ''), location),
               social_links = COALESCE(social_links, '{}'::jsonb) || $7::jsonb,
               is_userbot = TRUE,
               is_creator = FALSE,
               is_managed = FALSE,
               is_verified = FALSE,
               email_verified = TRUE,
               subscription_price = 0,
               creator_category = 'Community Member'
           WHERE id = $8 AND COALESCE(is_creator, FALSE) = FALSE
           RETURNING id, username, display_name, avatar_url, banner_url, creator_bio, source_channel, is_userbot, is_creator, is_verified, subscription_price, created_at`,
          [
            finalDisplayName,
            cleanBio,
            finalAvatarUrl,
            finalBannerUrl,
            cleanChannel,
            location ? String(location).slice(0, 80) : "",
            JSON.stringify(safeSocialLinks),
            existingId
          ]
        );
        userRow = upd.rows[0];
      }

      if (!userRow) {
        const ins = await pool.query(
          `INSERT INTO app_users (
             username, display_name, email, role,
             is_userbot, is_creator, is_managed, is_verified, email_verified, kyc_status,
             subscription_price, creator_category, creator_bio, avatar_url, banner_url,
             source_channel, location, social_links
           ) VALUES (
             $1, $2, $3, 'user',
             TRUE, FALSE, FALSE, FALSE, TRUE, 'none',
             0, 'Community Member', $4, $5, $6,
             $7, $8, $9::jsonb
           )
           ON CONFLICT (email) DO UPDATE
             SET display_name = EXCLUDED.display_name,
                 creator_bio = EXCLUDED.creator_bio,
                 avatar_url = COALESCE(EXCLUDED.avatar_url, app_users.avatar_url),
                 source_channel = COALESCE(EXCLUDED.source_channel, app_users.source_channel),
                 is_userbot = TRUE,
                 is_creator = FALSE,
                 is_managed = FALSE,
                 is_verified = FALSE,
                 email_verified = TRUE
           RETURNING id, username, display_name, avatar_url, banner_url, creator_bio, source_channel, is_userbot, is_creator, is_verified, subscription_price, created_at`,
          [
            finalUsername,
            finalDisplayName,
            syntheticEmail,
            cleanBio,
            finalAvatarUrl,
            finalBannerUrl,
            cleanChannel,
            location ? String(location).slice(0, 80) : "",
            JSON.stringify(safeSocialLinks)
          ]
        );
        userRow = ins.rows[0];
      }

      // Sync legacy users table so older joins/search references resolve display name cleanly
      if (userRow?.id) {
        await pool
          .query(
            `INSERT INTO users (user_id, username, full_name)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id) DO UPDATE
             SET username = EXCLUDED.username, full_name = EXCLUDED.full_name`,
            [userRow.id, userRow.username, userRow.display_name || userRow.username]
          )
          .catch(() => {});
        purgeAvatarCache([userRow.id, userRow.username, cleanChannel].filter(Boolean));
      }

      return res.json({ success: true, user: userRow });
    } catch (err) {
      console.error("[USERBOT UPSERT ERROR]", err);
      return res.status(500).json({ error: "Failed to upsert userbot profile" });
    }
  });

  /**
   * GET /api/userbots/activity-candidates
   * Supplies autonomous UserbotActivityTask with:
   * - Active userbots + their 24h action counts & already-engaged IDs
   * - Recent public & community videos suitable for likes, saves, reposts, comments
   * - Creators & fellow community users to follow / follow back
   */
  router.get("/activity-candidates", authenticateApiSecret, async (req, res) => {
    try {
      const botsRes = await pool.query(`
        SELECT u.id, u.username, COALESCE(u.display_name, u.username) AS display_name,
               u.creator_bio, u.source_channel, u.created_at
        FROM app_users u
        WHERE COALESCE(u.is_userbot, FALSE) = TRUE
          AND COALESCE(u.is_banned, FALSE) = FALSE
        ORDER BY u.id ASC
      `);

      const bots = botsRes.rows || [];
      if (bots.length === 0) {
        return res.json({
          userbots: [],
          videos: [],
          follow_targets: [],
          fan_followbacks: [],
          recent_comments: []
        });
      }

      const botIds = bots.map((b) => Number(b.id));

      const [
        likesStatsRes,
        savesStatsRes,
        repostsStatsRes,
        commentsStatsRes,
        followsStatsRes,
        postsStatsRes,
        recentEngagedRes,
        followingLinksRes,
        videosRes,
        followTargetsRes,
        fanFollowbacksRes,
        recentCommentsRes
      ] = await Promise.all([
        pool.query(
          `SELECT user_id, COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS cnt_24h,
                  MAX(created_at) AS last_at
           FROM likes WHERE user_id = ANY($1::INT[]) GROUP BY user_id`,
          [botIds]
        ),
        pool.query(
          `SELECT user_id, COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS cnt_24h,
                  MAX(created_at) AS last_at
           FROM saves WHERE user_id = ANY($1::INT[]) GROUP BY user_id`,
          [botIds]
        ),
        pool.query(
          `SELECT user_id, COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS cnt_24h,
                  MAX(created_at) AS last_at
           FROM reposts WHERE user_id = ANY($1::INT[]) GROUP BY user_id`,
          [botIds]
        ),
        pool.query(
          `SELECT user_id, COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS cnt_24h,
                  MAX(created_at) AS last_at
           FROM comments WHERE user_id = ANY($1::INT[]) GROUP BY user_id`,
          [botIds]
        ),
        pool.query(
          `SELECT follower_id AS user_id, COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS cnt_24h,
                  COUNT(*)::int AS total_cnt,
                  MAX(created_at) AS last_at
           FROM creator_follows WHERE follower_id = ANY($1::INT[]) GROUP BY follower_id`,
          [botIds]
        ),
        pool.query(
          `SELECT uploader_id AS user_id, COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS cnt_24h
           FROM videos WHERE uploader_id = ANY($1::BIGINT[]) GROUP BY uploader_id`,
          [botIds]
        ),
        pool.query(
          `SELECT 'like' AS kind, user_id, message_id FROM likes WHERE user_id = ANY($1::INT[]) AND created_at >= NOW() - INTERVAL '21 days'
           UNION ALL
           SELECT 'save' AS kind, user_id, message_id FROM saves WHERE user_id = ANY($1::INT[]) AND created_at >= NOW() - INTERVAL '21 days'
           UNION ALL
           SELECT 'repost' AS kind, user_id, message_id FROM reposts WHERE user_id = ANY($1::INT[]) AND created_at >= NOW() - INTERVAL '30 days'
           UNION ALL
           SELECT 'comment' AS kind, user_id, message_id FROM comments WHERE user_id = ANY($1::INT[]) AND created_at >= NOW() - INTERVAL '30 days'`,
          [botIds]
        ),
        pool.query(
          `SELECT follower_id, creator_id FROM creator_follows WHERE follower_id = ANY($1::INT[])`,
          [botIds]
        ),
        pool.query(`
          WITH RankedPool AS (
            SELECT v.message_id, v.uploader_id, v.category, v.caption, v.is_community,
                   COALESCE(v.views, 0) AS views,
                   COALESCE(v.likes_count, 0) AS likes_count,
                   COALESCE(v.comments_count, 0) AS comments_count,
                   COALESCE(v.reposts_count, 0) AS reposts_count,
                   v.created_at,
                   COALESCE(au_id.id, au_tg.id) AS author_app_id,
                   COALESCE(au_id.username, au_tg.username) AS author_username,
                   COALESCE(au_id.is_userbot, au_tg.is_userbot, FALSE) AS author_is_userbot,
                   ROW_NUMBER() OVER (PARTITION BY COALESCE(v.uploader_id, 0) ORDER BY v.created_at DESC) AS author_rn
            FROM videos v
            LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
            LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
            WHERE (v.status = 'ready' OR v.status IS NULL)
              AND (v.status != 'flagged' AND v.status != 'deleted')
              AND (v.flags_count < 5 OR v.flags_count IS NULL)
              AND COALESCE(au_id.is_banned, FALSE) = FALSE
              AND COALESCE(au_tg.is_banned, FALSE) = FALSE
              AND LOWER(COALESCE(v.category, '')) != 'premium'
              AND v.created_at >= NOW() - INTERVAL '21 days'
          )
          SELECT * FROM RankedPool
          WHERE author_rn <= 3
          ORDER BY (CASE WHEN is_community = TRUE THEN 0 ELSE 1 END) ASC,
                   created_at DESC
          LIMIT 140
        `),
        pool.query(`
          SELECT u.id, u.username, COALESCE(u.display_name, u.username) AS display_name,
                 COALESCE(u.is_creator, FALSE) AS is_creator,
                 COALESCE(u.is_userbot, FALSE) AS is_userbot,
                 COALESCE(u.creator_category, 'Creator') AS creator_category,
                 (SELECT COUNT(*)::int FROM creator_follows cf WHERE cf.creator_id = u.id) AS followers_count
          FROM app_users u
          WHERE COALESCE(u.is_banned, FALSE) = FALSE
            AND NULLIF(TRIM(u.username), '') IS NOT NULL
            AND (u.is_creator = TRUE OR u.is_userbot = TRUE)
          ORDER BY RANDOM()
          LIMIT 160
        `),
        pool.query(
          `SELECT cf.creator_id AS userbot_id, cf.follower_id AS fan_id,
                  fan.username AS fan_username, cf.created_at AS followed_at
           FROM creator_follows cf
           JOIN app_users ub ON ub.id = cf.creator_id AND COALESCE(ub.is_userbot, FALSE) = TRUE AND COALESCE(ub.is_banned, FALSE) = FALSE
           JOIN app_users fan ON fan.id = cf.follower_id AND COALESCE(fan.is_banned, FALSE) = FALSE
           WHERE cf.created_at <= NOW() - INTERVAL '10 minutes'
             AND cf.created_at >= NOW() - INTERVAL '7 days'
             AND NOT EXISTS (
               SELECT 1 FROM creator_follows rev
               WHERE rev.follower_id = cf.creator_id AND rev.creator_id = cf.follower_id
             )
           ORDER BY cf.created_at DESC
           LIMIT 40`
        ),
        pool.query(`
          SELECT c.id, c.message_id, c.user_id, c.content, c.parent_id,
                 u.username, COALESCE(u.is_userbot, FALSE) AS is_userbot
          FROM comments c
          JOIN app_users u ON u.id = c.user_id
          WHERE c.created_at >= NOW() - INTERVAL '7 days'
            AND c.parent_id IS NULL
            AND LENGTH(TRIM(COALESCE(c.content, ''))) BETWEEN 4 AND 200
          ORDER BY c.created_at DESC
          LIMIT 120
        `)
      ]);

      const mapByUser = (rows) => {
        const m = new Map();
        for (const r of rows) m.set(Number(r.user_id), r);
        return m;
      };
      const likesMap = mapByUser(likesStatsRes.rows);
      const savesMap = mapByUser(savesStatsRes.rows);
      const repostsMap = mapByUser(repostsStatsRes.rows);
      const commentsMap = mapByUser(commentsStatsRes.rows);
      const followsMap = mapByUser(followsStatsRes.rows);
      const postsMap = mapByUser(postsStatsRes.rows);

      const engagedByBot = new Map();
      for (const id of botIds) {
        engagedByBot.set(id, { like: [], save: [], repost: [], comment: [] });
      }
      for (const row of recentEngagedRes.rows) {
        const bucket = engagedByBot.get(Number(row.user_id));
        if (bucket && bucket[row.kind]) {
          bucket[row.kind].push(row.message_id);
        }
      }

      const followedByBot = new Map();
      for (const id of botIds) followedByBot.set(id, []);
      for (const row of followingLinksRes.rows) {
        const arr = followedByBot.get(Number(row.follower_id));
        if (arr) arr.push(Number(row.creator_id));
      }

      const enrichedBots = bots.map((b) => {
        const id = Number(b.id);
        const l = likesMap.get(id);
        const s = savesMap.get(id);
        const r = repostsMap.get(id);
        const c = commentsMap.get(id);
        const f = followsMap.get(id);
        const p = postsMap.get(id);
        const timestamps = [l?.last_at, s?.last_at, r?.last_at, c?.last_at, f?.last_at]
          .filter(Boolean)
          .map((d) => new Date(d).getTime())
          .filter((t) => !Number.isNaN(t));
        const eng = engagedByBot.get(id) || { like: [], save: [], repost: [], comment: [] };

        return {
          id,
          username: b.username,
          display_name: b.display_name,
          creator_bio: b.creator_bio || "",
          posts_24h: Number(p?.cnt_24h || 0),
          likes_24h: Number(l?.cnt_24h || 0),
          saves_24h: Number(s?.cnt_24h || 0),
          reposts_24h: Number(r?.cnt_24h || 0),
          comments_24h: Number(c?.cnt_24h || 0),
          follows_24h: Number(f?.cnt_24h || 0),
          following_total: Number(f?.total_cnt || 0),
          last_action_at: timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : null,
          following_ids: followedByBot.get(id) || [],
          liked_message_ids: eng.like,
          saved_message_ids: eng.save,
          reposted_message_ids: eng.repost,
          commented_message_ids: eng.comment
        };
      });

      return res.json({
        userbots: enrichedBots,
        videos: videosRes.rows || [],
        follow_targets: followTargetsRes.rows || [],
        fan_followbacks: fanFollowbacksRes.rows || [],
        recent_comments: recentCommentsRes.rows || []
      });
    } catch (err) {
      console.error("[USERBOT ACTIVITY CANDIDATES ERROR]", err);
      return res.status(500).json({ error: "Failed to fetch userbot activity candidates" });
    }
  });

  /**
   * POST /api/userbots/sync-actions
   * Persists batched regular-user actions (follows, likes, saves, reposts, comments)
   * with full count updates and notifications.
   */
  router.post("/sync-actions", authenticateApiSecret, async (req, res) => {
    try {
      const {
        follows = [],
        likes = [],
        saves = [],
        reposts = [],
        comments = []
      } = req.body || {};

      const validBotsRes = await pool.query(
        `SELECT id, username, COALESCE(display_name, username) AS display_name
         FROM app_users
         WHERE COALESCE(is_userbot, FALSE) = TRUE AND COALESCE(is_banned, FALSE) = FALSE`
      );
      const validBotMap = new Map(validBotsRes.rows.map((r) => [Number(r.id), r]));

      const stats = {
        follows_inserted: 0,
        likes_inserted: 0,
        saves_inserted: 0,
        reposts_inserted: 0,
        comments_inserted: 0
      };
      const touchedUserIds = new Set();

      // 1. Follows
      for (const f of Array.isArray(follows) ? follows.slice(0, 60) : []) {
        const followerId = Number(f?.follower_id);
        const creatorId = Number(f?.creator_id);
        const actor = validBotMap.get(followerId);
        if (!actor || !creatorId || followerId === creatorId) continue;

        const ts = parseTimestampOrNow(f.created_at);
        const ins = await pool.query(
          `INSERT INTO creator_follows (follower_id, creator_id, created_at)
           SELECT $1::integer, $2::bigint, $3::timestamp
           WHERE EXISTS (SELECT 1 FROM app_users WHERE id = $2::integer AND COALESCE(is_banned, FALSE) = FALSE)
           ON CONFLICT (follower_id, creator_id) DO NOTHING
           RETURNING id`,
          [followerId, creatorId, ts]
        );
        if (ins.rowCount > 0) {
          stats.follows_inserted++;
          touchedUserIds.add(followerId);
          createNotification(pool, {
            userId: creatorId,
            actorId: followerId,
            type: "follow",
            title: `${actor.display_name} started following you`,
            body: `@${actor.username} is now following your profile`,
            entityId: String(followerId),
            creatorUsername: actor.username
          });
        }
      }

      // 2. Likes
      for (const l of Array.isArray(likes) ? likes.slice(0, 80) : []) {
        const userId = Number(l?.user_id);
        const messageId = String(l?.message_id || "").trim();
        const actor = validBotMap.get(userId);
        if (!actor || !messageId) continue;

        const vidRes = await pool.query(
          `SELECT COALESCE(au_id.id, au_tg.id) AS owner_id, v.caption
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE v.message_id = $1
             AND (v.status = 'ready' OR v.status IS NULL)
             AND (v.status != 'flagged' AND v.status != 'deleted')
           LIMIT 1`,
          [messageId]
        );
        if (vidRes.rows.length === 0) continue;

        const ts = parseTimestampOrNow(l.created_at);
        const ins = await pool.query(
          `INSERT INTO likes (user_id, message_id, created_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, message_id) DO NOTHING
           RETURNING id`,
          [userId, messageId, ts]
        );
        if (ins.rowCount > 0) {
          stats.likes_inserted++;
          touchedUserIds.add(userId);
          await pool.query(
            `UPDATE videos SET likes_count = COALESCE(likes_count, 0) + 1 WHERE message_id = $1`,
            [messageId]
          );
          const ownerId = vidRes.rows[0]?.owner_id;
          if (ownerId && Number(ownerId) !== userId) {
            createNotification(pool, {
              userId: ownerId,
              actorId: userId,
              type: "like",
              title: `${actor.display_name} liked your post`,
              body: vidRes.rows[0]?.caption ? String(vidRes.rows[0].caption).slice(0, 120) : "",
              entityId: messageId,
              creatorUsername: actor.username
            });
          }
        }
      }

      // 3. Saves
      for (const s of Array.isArray(saves) ? saves.slice(0, 60) : []) {
        const userId = Number(s?.user_id);
        const messageId = String(s?.message_id || "").trim();
        const actor = validBotMap.get(userId);
        if (!actor || !messageId) continue;

        const vidExists = await pool.query(
          `SELECT 1 FROM videos WHERE message_id = $1 AND (status = 'ready' OR status IS NULL) AND (status != 'flagged' AND status != 'deleted') LIMIT 1`,
          [messageId]
        );
        if (vidExists.rows.length === 0) continue;

        const ts = parseTimestampOrNow(s.created_at);
        const ins = await pool.query(
          `INSERT INTO saves (user_id, message_id, created_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, message_id) DO NOTHING
           RETURNING id`,
          [userId, messageId, ts]
        );
        if (ins.rowCount > 0) {
          stats.saves_inserted++;
          touchedUserIds.add(userId);
          await pool.query(
            `UPDATE videos SET saves_count = COALESCE(saves_count, 0) + 1 WHERE message_id = $1`,
            [messageId]
          );
        }
      }

      // 4. Reposts (never VIP premium)
      for (const r of Array.isArray(reposts) ? reposts.slice(0, 50) : []) {
        const userId = Number(r?.user_id);
        const messageId = String(r?.message_id || "").trim();
        const actor = validBotMap.get(userId);
        if (!actor || !messageId) continue;

        const vidRes = await pool.query(
          `SELECT COALESCE(au_id.id, au_tg.id) AS owner_id, v.caption, v.category
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE v.message_id = $1
             AND (v.status = 'ready' OR v.status IS NULL)
             AND (v.status != 'flagged' AND v.status != 'deleted')
             AND LOWER(COALESCE(v.category, '')) != 'premium'
           LIMIT 1`,
          [messageId]
        );
        if (vidRes.rows.length === 0) continue;

        const ts = parseTimestampOrNow(r.created_at);
        const ins = await pool.query(
          `INSERT INTO reposts (user_id, message_id, created_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, message_id) DO NOTHING
           RETURNING id`,
          [userId, messageId, ts]
        );
        if (ins.rowCount > 0) {
          stats.reposts_inserted++;
          touchedUserIds.add(userId);
          await pool.query(
            `UPDATE videos SET reposts_count = COALESCE(reposts_count, 0) + 1 WHERE message_id = $1`,
            [messageId]
          );
          const ownerId = vidRes.rows[0]?.owner_id;
          if (ownerId && Number(ownerId) !== userId) {
            createNotification(pool, {
              userId: ownerId,
              actorId: userId,
              type: "repost",
              title: `${actor.display_name} reposted your post`,
              body: vidRes.rows[0]?.caption ? String(vidRes.rows[0].caption).slice(0, 120) : "",
              entityId: messageId,
              creatorUsername: actor.username
            });
          }
        }
      }

      // 5. Comments
      for (const c of Array.isArray(comments) ? comments.slice(0, 40) : []) {
        const userId = Number(c?.user_id);
        const messageId = String(c?.message_id || "").trim();
        const actor = validBotMap.get(userId);
        let cleanContent = c?.content ? sanitizeAiCaption(String(c.content).trim()) : "";
        if (!actor || !messageId || !cleanContent || isAiRefusal(cleanContent)) continue;
        cleanContent = cleanContent.slice(0, 400);

        const vidRes = await pool.query(
          `SELECT COALESCE(au_id.id, au_tg.id) AS owner_id, v.caption
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE v.message_id = $1
             AND (v.status = 'ready' OR v.status IS NULL)
             AND (v.status != 'flagged' AND v.status != 'deleted')
           LIMIT 1`,
          [messageId]
        );
        if (vidRes.rows.length === 0) continue;

        let validParentId = null;
        let parentOwnerId = null;
        if (c.parent_id) {
          const pRes = await pool.query(
            `SELECT id, user_id FROM comments WHERE id = $1 AND message_id = $2 LIMIT 1`,
            [Number(c.parent_id), messageId]
          );
          if (pRes.rows.length > 0) {
            validParentId = pRes.rows[0].id;
            parentOwnerId = pRes.rows[0].user_id;
          }
        }

        const ts = parseTimestampOrNow(c.created_at);
        const ins = await pool.query(
          `INSERT INTO comments (user_id, message_id, content, parent_id, created_at)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [userId, messageId, cleanContent, validParentId, ts]
        );
        if (ins.rowCount > 0) {
          stats.comments_inserted++;
          touchedUserIds.add(userId);
          await pool.query(
            `UPDATE videos SET comments_count = COALESCE(comments_count, 0) + 1 WHERE message_id = $1`,
            [messageId]
          );

          const postOwnerId = vidRes.rows[0]?.owner_id;
          if (validParentId && parentOwnerId && Number(parentOwnerId) !== userId) {
            createNotification(pool, {
              userId: parentOwnerId,
              actorId: userId,
              type: "comment_reply",
              title: `${actor.display_name} replied to your comment`,
              body: cleanContent.slice(0, 120),
              entityId: messageId,
              creatorUsername: actor.username
            });
          } else if (postOwnerId && Number(postOwnerId) !== userId) {
            createNotification(pool, {
              userId: postOwnerId,
              actorId: userId,
              type: "comment",
              title: `${actor.display_name} commented on your post`,
              body: cleanContent.slice(0, 120),
              entityId: messageId,
              creatorUsername: actor.username
            });
          }
        }
      }

      for (const uid of touchedUserIds) {
        invalidateForYouCacheForViewer({ userId: uid });
      }

      return res.json({ success: true, stats });
    } catch (err) {
      console.error("[USERBOT SYNC ACTIONS ERROR]", err);
      return res.status(500).json({ error: "Failed to sync userbot actions" });
    }
  });

  /**
   * GET /api/userbots/stats
   * Read-only telemetry for Engine/Admin inspection.
   */
  router.get("/stats", authenticateApiSecret, async (req, res) => {
    try {
      const statsRes = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, FALSE) = TRUE) AS total_userbots,
          (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, FALSE) = TRUE AND COALESCE(is_banned, FALSE) = FALSE) AS active_userbots,
          (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, FALSE) = TRUE) AS total_posts,
          (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND v.created_at >= NOW() - INTERVAL '24 hours') AS posts_24h,
          (SELECT COUNT(*)::int FROM likes l JOIN app_users u ON l.user_id = u.id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND l.created_at >= NOW() - INTERVAL '24 hours') AS likes_24h,
          (SELECT COUNT(*)::int FROM reposts r JOIN app_users u ON r.user_id = u.id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND r.created_at >= NOW() - INTERVAL '24 hours') AS reposts_24h,
          (SELECT COUNT(*)::int FROM comments c JOIN app_users u ON c.user_id = u.id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND c.created_at >= NOW() - INTERVAL '24 hours') AS comments_24h,
          (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND cf.created_at >= NOW() - INTERVAL '24 hours') AS follows_24h
      `);
      return res.json({ success: true, ...(statsRes.rows[0] || {}) });
    } catch (err) {
      console.error("[USERBOT STATS ERROR]", err);
      return res.status(500).json({ error: "Failed to fetch userbot stats" });
    }
  });

  return router;
}
