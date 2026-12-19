/* =====================
   Backend: Personalization, Watch Telemetry, Live Trends & Search History
   File: backend/personalization.js
===================== */
import express from "express";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { authenticateToken } from "./auth.js";
import { mergeViewerActivityToUser } from "./behaviorAnalytics.js";

const DEFAULT_TRENDS = [
  { category: "Entertainment · Trending", topic: "#NaijaKnacks", posts: "Trending now", catId: "knacks" },
  { category: "Trending in Nigeria", topic: "#LagosBaddies", posts: "Popular this week", catId: "baddies" },
  { category: "VIP Club · Trending", topic: "#VIPExclusives", posts: "Most unlocked", catId: "premium" },
  { category: "Campus & College", topic: "#CollegeBabes", posts: "Rising fast", catId: "college" },
  { category: "Models · Trending", topic: "#Hotties", posts: "Hot picks", catId: "hotties" }
];

const CATEGORY_DISPLAY_META = {
  knacks: { label: "Entertainment · Trending", topic: "#NaijaKnacks" },
  baddies: { label: "Trending in Nigeria", topic: "#LagosBaddies" },
  premium: { label: "VIP Club · Trending", topic: "#VIPExclusives" },
  college: { label: "Campus & College", topic: "#CollegeBabes" },
  hotties: { label: "Models · Trending", topic: "#Hotties" },
  amateurs: { label: "Real & Raw · Trending", topic: "#Amateurs" },
  amateur: { label: "Real & Raw · Trending", topic: "#Amateurs" },
  community: { label: "Creators · Trending", topic: "#CreatorCommunity" }
};

// Bounded short-lived LRU caches to guarantee <5ms pagination & trend reads
const forYouRankCache = new Map();
const FOR_YOU_CACHE_TTL_MS = 90 * 1000;
const MAX_FOR_YOU_CACHE = 200;

const AFFINITY_CACHE_TTL_MS = 25 * 1000;
const MAX_AFFINITY_CACHE = 400;
const CANDIDATE_POOL_TTL_MS = 75 * 1000;

const affinityCacheByPool = new WeakMap();
const affinityInFlightByPool = new WeakMap();
const candidateCacheByPool = new WeakMap();
const candidateInFlightByPool = new WeakMap();
const viewerCacheEpoch = new Map();

function getPoolScopedMap(weakMap, poolObj) {
  let m = weakMap.get(poolObj);
  if (!m) {
    m = new Map();
    weakMap.set(poolObj, m);
  }
  return m;
}

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, value);
}

let liveTrendsCache = null;
let liveTrendsCacheTime = 0;
const LIVE_TRENDS_CACHE_TTL_MS = 5 * 60 * 1000;

export async function ensurePersonalizationSchema(pool) {
  await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS duration NUMERIC`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS watch_history (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
      viewer_id VARCHAR(80),
      message_id TEXT NOT NULL,
      chat_id TEXT,
      creator_id BIGINT,
      category TEXT,
      watch_seconds NUMERIC DEFAULT 0,
      duration_seconds NUMERIC DEFAULT 0,
      completion_rate NUMERIC DEFAULT 0,
      completed BOOLEAN DEFAULT FALSE,
      watch_count INT DEFAULT 1,
      last_position_seconds NUMERIC DEFAULT 0,
      last_watched_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_watch_history_user_msg
    ON watch_history(user_id, message_id)
    WHERE user_id IS NOT NULL
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_watch_history_viewer_msg
    ON watch_history(viewer_id, message_id)
    WHERE viewer_id IS NOT NULL AND user_id IS NULL
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_watch_history_user_recent ON watch_history(user_id, last_watched_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_watch_history_viewer_recent ON watch_history(viewer_id, last_watched_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_watch_history_msg ON watch_history(message_id)`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_negative_feedback (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
      viewer_id VARCHAR(80),
      message_id TEXT NOT NULL,
      creator_id BIGINT,
      category TEXT,
      reason VARCHAR(50) DEFAULT 'not_interested',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_neg_feedback_user_msg
    ON user_negative_feedback(user_id, message_id)
    WHERE user_id IS NOT NULL
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_neg_feedback_viewer_msg
    ON user_negative_feedback(viewer_id, message_id)
    WHERE viewer_id IS NOT NULL AND user_id IS NULL
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_neg_feedback_user ON user_negative_feedback(user_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_neg_feedback_viewer ON user_negative_feedback(viewer_id)`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS search_history (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
      viewer_id VARCHAR(80),
      query_text VARCHAR(120) NOT NULL,
      normalized_query VARCHAR(120) NOT NULL,
      results_count INTEGER,
      search_type VARCHAR(24),
      created_at TIMESTAMP DEFAULT NOW()
    );
    ALTER TABLE search_history ADD COLUMN IF NOT EXISTS results_count INTEGER;
    ALTER TABLE search_history ADD COLUMN IF NOT EXISTS search_type VARCHAR(24);
    CREATE INDEX IF NOT EXISTS idx_search_history_zero
      ON search_history (created_at DESC)
      WHERE results_count = 0;
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_search_history_user ON search_history(user_id, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_search_history_viewer ON search_history(viewer_id, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_search_history_norm ON search_history(normalized_query, created_at DESC)`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      actor_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
      type VARCHAR(40) NOT NULL,
      title TEXT NOT NULL,
      body TEXT,
      entity_id TEXT,
      creator_username TEXT,
      thumbnail_url TEXT,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_user_notif_unread ON user_notifications(user_id, is_read, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_user_notif_recent ON user_notifications(user_id, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_user_notif_unread_type ON user_notifications(user_id, type) WHERE is_read = FALSE`);
}

function sanitizeViewerId(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return cleaned.length >= 6 ? cleaned : null;
}

export function resolveViewerIdentity(req, jwtSecret) {
  let userId = null;
  const authHeader = req.headers?.authorization;
  if (authHeader?.startsWith("Bearer ") && jwtSecret) {
    try {
      const decoded = jwt.verify(authHeader.split(" ")[1], jwtSecret);
      if (decoded?.id) userId = Number(decoded.id);
    } catch (_) {}
  } else if (req.user?.id) {
    userId = Number(req.user.id);
  }

  const rawViewerId = req.headers?.["x-viewer-id"] || req.query?.viewer_id || req.body?.viewer_id;
  const viewerId = sanitizeViewerId(rawViewerId);
  const viewerKey = userId ? `u:${userId}` : viewerId ? `v:${viewerId}` : "anon";

  return { userId, viewerId, viewerKey };
}

export function invalidateForYouCacheForViewer(viewer) {
  if (!viewer) return;
  const prefixes = [];
  if (viewer.userId) {
    prefixes.push(`u:${viewer.userId}:`);
    const k = `u:${viewer.userId}`;
    viewerCacheEpoch.set(k, (viewerCacheEpoch.get(k) || 0) + 1);
  }
  if (viewer.viewerId) {
    prefixes.push(`v:${viewer.viewerId}:`);
    const k = `v:${viewer.viewerId}`;
    viewerCacheEpoch.set(k, (viewerCacheEpoch.get(k) || 0) + 1);
  }
  for (const key of Array.from(forYouRankCache.keys())) {
    if (prefixes.some((p) => key.startsWith(p))) {
      forYouRankCache.delete(key);
    }
  }
}

export function buildNegativeFeedbackClause(viewer, params, alias = "v") {
  if (!viewer || (!viewer.userId && !viewer.viewerId)) return "";
  if (viewer.userId && viewer.viewerId) {
    params.push(viewer.userId, viewer.viewerId);
    const uIdx = params.length - 1;
    const vIdx = params.length;
    return `AND NOT EXISTS (
      SELECT 1 FROM user_negative_feedback unf
      WHERE unf.message_id = ${alias}.message_id
        AND (unf.user_id = $${uIdx} OR unf.viewer_id = $${vIdx})
    )`;
  }
  if (viewer.userId) {
    params.push(viewer.userId);
    const uIdx = params.length;
    return `AND NOT EXISTS (
      SELECT 1 FROM user_negative_feedback unf
      WHERE unf.message_id = ${alias}.message_id AND unf.user_id = $${uIdx}
    )`;
  }
  params.push(viewer.viewerId);
  const vIdx = params.length;
  return `AND NOT EXISTS (
    SELECT 1 FROM user_negative_feedback unf
    WHERE unf.message_id = ${alias}.message_id AND unf.viewer_id = $${vIdx}
  )`;
}

function addWeight(map, key, delta) {
  if (!key) return;
  const norm = String(key).toLowerCase().trim();
  if (!norm) return;
  map.set(norm, (map.get(norm) || 0) + delta);
}

function seededUnitHash(idVal, seedStr) {
  const digest = crypto
    .createHash("md5")
    .update(`${idVal}:${seedStr || "default"}`)
    .digest();
  return digest.readUInt32BE(0) / 0xffffffff;
}

export async function getUserAffinityProfile(pool, viewer) {
  const createEmptyProfile = () => ({
    preferredCategories: [],
    onboardingCompleted: false,
    categoryWeights: new Map(),
    creatorAffinityWeights: new Map(),
    negativeCategoryWeights: new Map(),
    negativeCreatorWeights: new Map(),
    followedCreatorIds: new Set(),
    subscribedCreatorIds: new Set(),
    watchedMap: new Map(),
    negativeMessageIds: new Set()
  });

  if (!viewer || (!viewer.userId && !viewer.viewerId)) {
    return createEmptyProfile();
  }

  const cacheKey = viewer.viewerKey || (viewer.userId ? `u:${viewer.userId}` : `v:${viewer.viewerId}`);
  const epoch = viewerCacheEpoch.get(cacheKey) || 0;
  const affinityCache = getPoolScopedMap(affinityCacheByPool, pool);
  const inFlightMap = getPoolScopedMap(affinityInFlightByPool, pool);

  const cached = affinityCache.get(cacheKey);
  if (cached && cached.epoch === epoch && Date.now() - cached.createdAt < AFFINITY_CACHE_TTL_MS) {
    return cached.profile;
  }

  if (inFlightMap.has(cacheKey)) {
    return inFlightMap.get(cacheKey);
  }

  const loadPromise = (async () => {
    const profile = createEmptyProfile();
    try {
      const queries = [];

      if (viewer.userId) {
        queries.push(
          pool.query("SELECT settings FROM app_users WHERE id = $1 LIMIT 1", [viewer.userId]),
          pool.query(
            `SELECT cf.creator_id,
                    COALESCE(u_id.id, u_tg.id) AS resolved_id,
                    COALESCE(u_id.telegram_user_id, u_tg.telegram_user_id) AS telegram_user_id
             FROM creator_follows cf
             LEFT JOIN app_users u_id ON u_id.id::bigint = cf.creator_id
             LEFT JOIN app_users u_tg ON u_id.id IS NULL AND u_tg.telegram_user_id = cf.creator_id
             WHERE cf.follower_id = $1`,
            [viewer.userId]
          ),
          pool.query(
            `SELECT cs.creator_id,
                    COALESCE(u_id.id, u_tg.id) AS resolved_id,
                    COALESCE(u_id.telegram_user_id, u_tg.telegram_user_id) AS telegram_user_id
             FROM creator_subscriptions cs
             LEFT JOIN app_users u_id ON u_id.id::bigint = cs.creator_id
             LEFT JOIN app_users u_tg ON u_id.id IS NULL AND u_tg.telegram_user_id = cs.creator_id
             WHERE cs.subscriber_id = $1
               AND cs.status = 'active'
               AND (cs.expires_at IS NULL OR cs.expires_at > NOW())`,
            [viewer.userId]
          ),
          pool.query(
            `SELECT v.category, v.uploader_id
             FROM likes l
             JOIN videos v ON v.message_id = l.message_id
             WHERE l.user_id = $1
             ORDER BY l.created_at DESC
             LIMIT 120`,
            [viewer.userId]
          ),
          pool.query(
            `SELECT v.category, v.uploader_id
             FROM saves s
             JOIN videos v ON v.message_id = s.message_id
             WHERE s.user_id = $1
             ORDER BY s.created_at DESC
             LIMIT 120`,
            [viewer.userId]
          )
        );
      } else {
        queries.push(
          Promise.resolve({ rows: [] }),
          Promise.resolve({ rows: [] }),
          Promise.resolve({ rows: [] }),
          Promise.resolve({ rows: [] }),
          Promise.resolve({ rows: [] })
        );
      }

      const whParams = [];
      let whWhere = "";
      if (viewer.userId && viewer.viewerId) {
        whParams.push(viewer.userId, viewer.viewerId);
        whWhere = "(user_id = $1 OR viewer_id = $2)";
      } else if (viewer.userId) {
        whParams.push(viewer.userId);
        whWhere = "user_id = $1";
      } else {
        whParams.push(viewer.viewerId);
        whWhere = "viewer_id = $1";
      }

      queries.push(
        pool.query(
          `SELECT message_id, creator_id, category, watch_seconds, duration_seconds,
                  completion_rate, completed, watch_count, last_position_seconds, last_watched_at
           FROM watch_history
           WHERE ${whWhere}
             AND last_watched_at >= NOW() - INTERVAL '21 days'
           ORDER BY last_watched_at DESC
           LIMIT 500`,
          whParams
        ),
        pool.query(
          `SELECT message_id, creator_id, category, reason
           FROM user_negative_feedback
           WHERE ${whWhere}
           ORDER BY created_at DESC
           LIMIT 500`,
          whParams
        )
      );

      const [userRes, followsRes, subsRes, likesRes, savesRes, watchRes, negRes] = await Promise.all(queries);

      const settings = userRes.rows[0]?.settings || {};
      if (Array.isArray(settings.preferred_categories)) {
        profile.preferredCategories = settings.preferred_categories
          .map((c) => String(c || "").toLowerCase().trim())
          .filter(Boolean);
        profile.preferredCategories.forEach((cat) => addWeight(profile.categoryWeights, cat, 16));
      }
      profile.onboardingCompleted = Boolean(settings.onboarding_completed);

      followsRes.rows.forEach((r) => {
        if (r.creator_id) profile.followedCreatorIds.add(String(r.creator_id));
        if (r.resolved_id) profile.followedCreatorIds.add(String(r.resolved_id));
        if (r.telegram_user_id) profile.followedCreatorIds.add(String(r.telegram_user_id));
      });

      subsRes.rows.forEach((r) => {
        if (r.creator_id) profile.subscribedCreatorIds.add(String(r.creator_id));
        if (r.resolved_id) profile.subscribedCreatorIds.add(String(r.resolved_id));
        if (r.telegram_user_id) profile.subscribedCreatorIds.add(String(r.telegram_user_id));
      });

      likesRes.rows.forEach((r) => {
        addWeight(profile.categoryWeights, r.category, 3);
        if (r.uploader_id) addWeight(profile.creatorAffinityWeights, r.uploader_id, 4);
      });

      savesRes.rows.forEach((r) => {
        addWeight(profile.categoryWeights, r.category, 4);
        if (r.uploader_id) addWeight(profile.creatorAffinityWeights, r.uploader_id, 5);
      });

      watchRes.rows.forEach((w) => {
        const comp = Number(w.completion_rate || 0);
        const sec = Number(w.watch_seconds || 0);
        profile.watchedMap.set(String(w.message_id), {
          lastPosition: Number(w.last_position_seconds || 0),
          completionRate: comp,
          completed: Boolean(w.completed),
          watchCount: Number(w.watch_count || 1)
        });

        if (w.completed || comp >= 0.7 || sec >= 20) {
          addWeight(profile.categoryWeights, w.category, 3.5);
          if (w.creator_id) addWeight(profile.creatorAffinityWeights, w.creator_id, 4);
        } else if (comp >= 0.35 || sec >= 8) {
          addWeight(profile.categoryWeights, w.category, 1.5);
          if (w.creator_id) addWeight(profile.creatorAffinityWeights, w.creator_id, 1.5);
        } else if (comp > 0 && comp < 0.14 && sec < 2.2) {
          addWeight(profile.negativeCategoryWeights, w.category, 1.5);
          if (w.creator_id) addWeight(profile.negativeCreatorWeights, w.creator_id, 3);
        }
      });

      negRes.rows.forEach((n) => {
        if (n.message_id) profile.negativeMessageIds.add(String(n.message_id));
        addWeight(profile.negativeCategoryWeights, n.category, 5);
        if (n.creator_id) addWeight(profile.negativeCreatorWeights, n.creator_id, 14);
      });

      const latestEpoch = viewerCacheEpoch.get(cacheKey) || 0;
      setBoundedMap(
        affinityCache,
        cacheKey,
        { createdAt: Date.now(), epoch: latestEpoch, profile },
        MAX_AFFINITY_CACHE
      );
    } catch (err) {
      console.warn("[AFFINITY PROFILE NOTICE]", err.message);
    } finally {
      inFlightMap.delete(cacheKey);
    }
    return profile;
  })();

  inFlightMap.set(cacheKey, loadPromise);
  return loadPromise;
}

export async function attachWatchStateToVideos(pool, viewer, videos) {
  if (!Array.isArray(videos) || videos.length === 0) return videos;
  if (!viewer || (!viewer.userId && !viewer.viewerId)) return videos;

  try {
    const msgIds = videos.map((v) => String(v.message_id || "")).filter(Boolean);
    if (msgIds.length === 0) return videos;

    const params = [msgIds];
    let whereClause = "message_id = ANY($1::TEXT[])";
    if (viewer.userId && viewer.viewerId) {
      params.push(viewer.userId, viewer.viewerId);
      whereClause += " AND (user_id = $2 OR viewer_id = $3)";
    } else if (viewer.userId) {
      params.push(viewer.userId);
      whereClause += " AND user_id = $2";
    } else {
      params.push(viewer.viewerId);
      whereClause += " AND viewer_id = $2";
    }

    const premiumMsgIds = [];
    const premiumGroupSet = new Set();
    if (viewer.userId) {
      for (const v of videos) {
        const isPrem = String(v.category || "").toLowerCase().trim() === "premium" || Boolean(v.is_premium);
        if (isPrem) {
          if (v.message_id) premiumMsgIds.push(String(v.message_id));
          if (v.media_group_id && v.media_group_id !== "none") {
            premiumGroupSet.add(String(v.media_group_id));
          }
        }
        if (Array.isArray(v.group_videos)) {
          for (const sib of v.group_videos) {
            const sibPrem = String(sib.category || "").toLowerCase().trim() === "premium" || Boolean(sib.is_premium);
            if (!sibPrem) continue;
            if (sib.message_id) premiumMsgIds.push(String(sib.message_id));
            if (sib.media_group_id && sib.media_group_id !== "none") {
              premiumGroupSet.add(String(sib.media_group_id));
            }
          }
        }
      }
    }
    const uniquePremiumMsgIds = Array.from(new Set(premiumMsgIds));
    const premiumGroupIds = Array.from(premiumGroupSet);

    const [r, likedRes, savedRes, repostedRes, unlockedRes] = await Promise.all([
      pool.query(
        `SELECT message_id, last_position_seconds, completion_rate, completed, duration_seconds
         FROM watch_history
         WHERE ${whereClause}
         ORDER BY last_watched_at DESC`,
        params
      ),
      viewer.userId
        ? pool.query("SELECT message_id FROM likes WHERE user_id = $1 AND message_id = ANY($2::TEXT[])", [viewer.userId, msgIds])
        : Promise.resolve({ rows: [] }),
      viewer.userId
        ? pool.query("SELECT message_id FROM saves WHERE user_id = $1 AND message_id = ANY($2::TEXT[])", [viewer.userId, msgIds])
        : Promise.resolve({ rows: [] }),
      viewer.userId
        ? pool.query("SELECT message_id FROM reposts WHERE user_id = $1 AND message_id = ANY($2::TEXT[])", [viewer.userId, msgIds]).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      viewer.userId && (uniquePremiumMsgIds.length > 0 || premiumGroupIds.length > 0)
        ? pool.query(
            `SELECT message_id, media_group_id FROM premium_video_unlocks
             WHERE user_id = $1
               AND (
                 (cardinality($2::TEXT[]) > 0 AND message_id = ANY($2::TEXT[]))
                 OR (cardinality($3::TEXT[]) > 0 AND media_group_id = ANY($3::TEXT[]))
               )`,
            [viewer.userId, uniquePremiumMsgIds, premiumGroupIds]
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] })
    ]);

    const watchByMsg = new Map();
    r.rows.forEach((row) => {
      const k = String(row.message_id);
      if (!watchByMsg.has(k)) watchByMsg.set(k, row);
    });

    const likedSet = new Set(likedRes.rows.map((row) => String(row.message_id)));
    const savedSet = new Set(savedRes.rows.map((row) => String(row.message_id)));
    const repostedSet = new Set(repostedRes.rows.map((row) => String(row.message_id)));
    const unlockedMsgSet = new Set(unlockedRes.rows.map((row) => String(row.message_id)));
    const unlockedGroupSet = new Set(
      unlockedRes.rows
        .map((row) => (row.media_group_id && row.media_group_id !== "none" ? String(row.media_group_id) : null))
        .filter(Boolean)
    );

    return videos.map((v) => {
      const msgKey = String(v.message_id || "");
      const groupKey = v.media_group_id && v.media_group_id !== "none" ? String(v.media_group_id) : null;
      const w = watchByMsg.get(msgKey);
      const next = { ...v };
      if (w) {
        next.last_position_seconds = Number(w.last_position_seconds || 0);
        next.completion_rate = Number(w.completion_rate || 0);
        next.watch_completed = Boolean(w.completed);
        next.duration = v.duration || (Number(w.duration_seconds) > 1 ? Number(w.duration_seconds) : null);
      }
      if (viewer.userId) {
        if (next.is_liked === undefined) next.is_liked = likedSet.has(msgKey);
        if (next.is_saved === undefined) next.is_saved = savedSet.has(msgKey);
        if (next.is_reposted === undefined) next.is_reposted = repostedSet.has(msgKey);
        if (unlockedMsgSet.has(msgKey) || (groupKey && unlockedGroupSet.has(groupKey))) {
          next.is_unlocked = true;
        }
        if (Array.isArray(next.group_videos) && next.group_videos.length > 0) {
          next.group_videos = next.group_videos.map((sib) => {
            const sibMsgKey = String(sib.message_id || "");
            const sibGroupKey = sib.media_group_id && sib.media_group_id !== "none" ? String(sib.media_group_id) : groupKey;
            if (unlockedMsgSet.has(sibMsgKey) || (sibGroupKey && unlockedGroupSet.has(sibGroupKey))) {
              return { ...sib, is_unlocked: true };
            }
            return sib;
          });
        }
      }
      return next;
    });
  } catch (_) {
    return videos;
  }
}

export async function getPersonalizedForYouVideos(
  pool,
  {
    viewer,
    category = "all",
    page = 1,
    limit = 12,
    seed = "default",
    isCommunity = false,
    apiBaseUrl,
    mapVideoToResponse,
    interleaveByAuthor,
    attachAlbumSiblings = null,
    VIDEO_SAFE_SQL
  }
) {
  const offset = (page - 1) * limit;
  const cacheKey = `${viewer?.viewerKey || "anon"}:${seed}:${category || "all"}:${isCommunity ? 1 : 0}`;
  const cached = forYouRankCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < FOR_YOU_CACHE_TTL_MS) {
    const rawSlice = cached.items.slice(offset, offset + limit);
    const sliceWithAlbums = attachAlbumSiblings ? await attachAlbumSiblings(rawSlice) : rawSlice;
    return {
      videos: await attachWatchStateToVideos(pool, viewer, sliceWithAlbums),
      total: cached.items.length,
      hasMore: offset + rawSlice.length < cached.items.length
    };
  }

  const profile = await getUserAffinityProfile(pool, viewer);

  const hasCategory =
    category && category !== "all" && category !== "community" && category !== "trends";
  const communityCondition = isCommunity
    ? `(v.is_community = TRUE AND ${VIDEO_SAFE_SQL})`
    : category === "amateurs" || category === "amateur"
      ? `(${VIDEO_SAFE_SQL})`
      : `(v.is_community IS NOT TRUE AND ${VIDEO_SAFE_SQL})`;

  const candidateLimit = Math.max(520, offset + limit * 8);
  const candCacheKey = `${category || "all"}:${isCommunity ? 1 : 0}:${candidateLimit}`;
  const candCache = getPoolScopedMap(candidateCacheByPool, pool);
  const candInFlight = getPoolScopedMap(candidateInFlightByPool, pool);

  let candidateRows;
  const cachedCand = candCache.get(candCacheKey);
  if (cachedCand && Date.now() - cachedCand.createdAt < CANDIDATE_POOL_TTL_MS) {
    candidateRows = cachedCand.rows;
  } else if (candInFlight.has(candCacheKey)) {
    candidateRows = await candInFlight.get(candCacheKey);
  } else {
    const params = [];
    const whereParts = [`WHERE ${communityCondition}`];
    if (hasCategory) {
      params.push(category);
      whereParts.push(`AND (v.category = $${params.length} OR ($${params.length} = 'amateurs' AND v.category = 'amateur'))`);
    }
    params.push(candidateLimit);
    const limitIdx = params.length;

    // Fetch a shared author-balanced candidate window with narrow CTE projection and indexed splits
    const candidateQuery = `
      WITH DistinctVideos AS (
        SELECT
          v.id,
          v.uploader_id,
          v.views,
          v.likes_count,
          v.saves_count,
          v.comments_count,
          v.created_at,
          ROW_NUMBER() OVER(
            PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
            ORDER BY v.created_at ASC
          ) AS rn,
          COUNT(*) OVER(
            PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
          ) AS group_count
        FROM videos v
        ${whereParts.join(" ")}
      ),
      AuthorBalanced AS (
        SELECT *,
          ROW_NUMBER() OVER(
            PARTITION BY COALESCE(uploader_id, 0)
            ORDER BY
              (CASE WHEN created_at >= NOW() - INTERVAL '7 days' THEN 1 ELSE 0 END) DESC,
              (LN(GREATEST(views, 1)) + COALESCE(likes_count, 0) * 2 + COALESCE(saves_count, 0) * 3 + COALESCE(comments_count, 0) * 2) DESC,
              id DESC
          ) AS author_rn
        FROM DistinctVideos
        WHERE rn = 1
      ),
      CandidatePool AS (
        SELECT id, group_count
        FROM AuthorBalanced
        ORDER BY
          author_rn ASC,
          (CASE WHEN created_at >= NOW() - INTERVAL '7 days' THEN 1 ELSE 0 END) DESC,
          (LN(GREATEST(views, 1)) + COALESCE(likes_count, 0) * 2 + COALESCE(saves_count, 0) * 3 + COALESCE(comments_count, 0) * 2) DESC,
          id DESC
        LIMIT $${limitIdx}
      )
      SELECT v.*,
        c.group_count,
        COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
        COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
        COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS avatar_url,
        COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) AS is_verified,
        COALESCE(au_id.is_managed, au_tg.is_managed, FALSE) AS is_managed, COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) AS subscription_price
      FROM CandidatePool c
      JOIN videos v ON v.id = c.id
      LEFT JOIN users u ON v.uploader_id = u.user_id
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
    `;

    const fetchPromise = pool.query(candidateQuery, params)
      .then((res) => {
        const rows = res.rows || [];
        setBoundedMap(candCache, candCacheKey, { createdAt: Date.now(), rows }, 32);
        return rows;
      })
      .finally(() => {
        candInFlight.delete(candCacheKey);
      });

    candInFlight.set(candCacheKey, fetchPromise);
    candidateRows = await fetchPromise;
  }

  const nowMs = Date.now();

  // Compute personalized hybrid score for each candidate
  let maxCatWeight = 1;
  profile.categoryWeights.forEach((val) => {
    if (val > maxCatWeight) maxCatWeight = val;
  });
  let maxCreatorWeight = 1;
  profile.creatorAffinityWeights.forEach((val) => {
    if (val > maxCreatorWeight) maxCreatorWeight = val;
  });
  const topCategorySet = new Set(
    [...profile.categoryWeights.entries()]
      .filter(([, w]) => w > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([c]) => c)
  );

  const scored = candidateRows
    .filter((row) => !profile.negativeMessageIds.has(String(row.message_id || "")))
    .map((row) => {
    const cat = String(row.category || "").toLowerCase().trim();
    const creatorKey = row.uploader_id ? String(row.uploader_id) : "";
    const msgId = String(row.message_id || "");

    let score = 0;

    // 1. Discovery-first creator affinity (Following tab owns followed-first; For You highlights new creators)
    const isSubscribed = Boolean(creatorKey && profile.subscribedCreatorIds.has(creatorKey));
    const isFollowed = Boolean(creatorKey && profile.followedCreatorIds.has(creatorKey));
    const isFollowingRelation = isSubscribed || isFollowed;
    if (!isFollowingRelation) score += 8;
    else if (isSubscribed) score += 9;
    else score += 6;

    // 2. Category affinity
    const catW = profile.categoryWeights.get(cat) || 0;
    if (catW > 0) {
      score += Math.min(30, (catW / maxCatWeight) * 30);
    }

    // 3. Creator behavioral affinity (capped tighter on already-followed creators so they don't dominate)
    const crW = creatorKey ? (profile.creatorAffinityWeights.get(creatorKey) || 0) : 0;
    if (crW > 0) {
      const maxBehavioralBonus = isFollowingRelation ? 4 : 10;
      score += Math.min(maxBehavioralBonus, (crW / maxCreatorWeight) * maxBehavioralBonus);
    }

    // 4. Engagement quality score (likes + reposts + saves + comments + views)
    const engRaw =
      Number(row.likes_count || 0) * 2 +
      Number(row.reposts_count || 0) * 3.5 +
      Number(row.saves_count || 0) * 3 +
      Number(row.comments_count || 0) * 2.5 +
      Number(row.shares_count || 0) * 2 +
      Math.log10(Math.max(10, Number(row.views || 0))) * 2;
    score += Math.min(24, Math.log2(1 + engRaw) * 3.1);

    // 5. Freshness boost
    const createdMs = row.created_at ? new Date(row.created_at).getTime() : 0;
    const ageHours = createdMs > 0 ? Math.max(0, (nowMs - createdMs) / 3600000) : 9999;
    if (ageHours < 24) score += 18;
    else if (ageHours < 72) score += 13;
    else if (ageHours < 24 * 7) score += 8;
    else if (ageHours < 24 * 30) score += 3;

    // 6. Negative feedback & quick-skip penalties
    const negCr = creatorKey ? (profile.negativeCreatorWeights.get(creatorKey) || 0) : 0;
    const negCat = profile.negativeCategoryWeights.get(cat) || 0;
    score -= Math.min(35, negCr * 2.5 + negCat * 2);

    // 7. Seen penalty so fresh unseen videos always lead
    const watched = profile.watchedMap.get(msgId);
    if (watched) {
      score -= watched.completed || watched.completionRate >= 0.5 ? 250 : 160;
    }

    // 8. Deterministic seeded exploration jitter (keeps infinite scroll pagination stable)
    const jitter = seededUnitHash(row.id, seed) * 14;
    const isWatched = Boolean(watched);
    const isExploratory =
      !isFollowingRelation &&
      !isWatched &&
      topCategorySet.size > 0 &&
      (catW <= 0 || !topCategorySet.has(cat));

    return {
      row,
      creatorKey,
      score: score + jitter,
      isWatched,
      isFollowingRelation,
      isExploratory
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Progressive per-creator frequency decay so repeated uploads from one creator spread across the feed
  const creatorRankCounts = new Map();
  for (const item of scored) {
    const key = item.creatorKey || `anon_${item.row.id}`;
    const prevCount = creatorRankCounts.get(key) || 0;
    creatorRankCounts.set(key, prevCount + 1);
    if (!item.isWatched && prevCount > 0) {
      item.score -= prevCount * 28;
    }
  }
  scored.sort((a, b) => b.score - a.score);

  // Separate unseen items into unfollowed discovery, out-of-bubble explore, and followed/subscribed check-ins
  const unseenDiscovery = [];
  const unseenExplore = [];
  const unseenFollowed = [];
  const watchedTail = [];

  for (const item of scored) {
    if (item.isWatched) {
      watchedTail.push(item.row);
    } else if (item.isFollowingRelation) {
      unseenFollowed.push(item.row);
    } else if (item.isExploratory) {
      unseenExplore.push(item.row);
    } else {
      unseenDiscovery.push(item.row);
    }
  }

  let dIdx = 0;
  let eIdx = 0;
  let fIdx = 0;
  const pickFrom = (order) => {
    for (const bucket of order) {
      if (bucket === "d" && dIdx < unseenDiscovery.length) return unseenDiscovery[dIdx++];
      if (bucket === "e" && eIdx < unseenExplore.length) return unseenExplore[eIdx++];
      if (bucket === "f" && fIdx < unseenFollowed.length) return unseenFollowed[fIdx++];
    }
    return null;
  };

  // Discovery-first 10-slot cadence (~70% unfollowed taste, ~10% out-of-bubble explore, ~20% followed/subscribed)
  // Top slots (0-2) always open with unseen new creators before interleaving followed creators.
  const unseenBlended = [];
  while (dIdx < unseenDiscovery.length || eIdx < unseenExplore.length || fIdx < unseenFollowed.length) {
    const slot = unseenBlended.length % 10;
    let nextRow = null;
    if (slot === 3 || slot === 9) {
      nextRow = pickFrom(["f", "d", "e"]);
    } else if (slot === 7) {
      nextRow = pickFrom(["e", "d", "f"]);
    } else {
      nextRow = pickFrom(["d", "e", "f"]);
    }
    if (!nextRow) break;
    unseenBlended.push(nextRow);
  }

  const interleaved = [
    ...interleaveByAuthor(unseenBlended, 1),
    ...interleaveByAuthor(watchedTail, 1)
  ];
  const mappedAll = interleaved.map((v) => mapVideoToResponse(v, apiBaseUrl));

  // Save into bounded LRU cache
  if (forYouRankCache.size >= MAX_FOR_YOU_CACHE) {
    const oldestKey = forYouRankCache.keys().next().value;
    if (oldestKey) forYouRankCache.delete(oldestKey);
  }
  forYouRankCache.set(cacheKey, { createdAt: Date.now(), items: mappedAll });

  const slice = mappedAll.slice(offset, offset + limit);
  const sliceWithAlbums = attachAlbumSiblings ? await attachAlbumSiblings(slice) : slice;
  return {
    videos: await attachWatchStateToVideos(pool, viewer, sliceWithAlbums),
    total: mappedAll.length,
    hasMore: offset + slice.length < mappedAll.length
  };
}

export async function getLiveTrends(pool, viewer = null) {
  try {
    let baseTrends = null;
    if (liveTrendsCache && Date.now() - liveTrendsCacheTime < LIVE_TRENDS_CACHE_TTL_MS) {
      baseTrends = liveTrendsCache;
    } else {
      const catRes = await pool.query(
        `SELECT LOWER(TRIM(category)) AS cat,
                COUNT(*)::INT AS recent_count,
                COALESCE(SUM(views + COALESCE(likes_count, 0) * 5 + COALESCE(saves_count, 0) * 8), 0)::BIGINT AS velocity_score
         FROM videos
         WHERE (status = 'ready' OR status IS NULL)
           AND category IS NOT NULL
           AND category != ''
           AND created_at >= NOW() - INTERVAL '14 days'
         GROUP BY LOWER(TRIM(category))
         ORDER BY velocity_score DESC, recent_count DESC
         LIMIT 8`
      );

      const hashtagRes = await pool.query(
        `SELECT LOWER((regexp_matches(caption, '#([A-Za-z0-9_]{3,28})', 'g'))[1]) AS tag,
                MIN(category) AS sample_cat,
                COUNT(*)::INT AS tag_count
         FROM videos
         WHERE (status = 'ready' OR status IS NULL)
           AND caption LIKE '%#%'
           AND created_at >= NOW() - INTERVAL '21 days'
         GROUP BY LOWER((regexp_matches(caption, '#([A-Za-z0-9_]{3,28})', 'g'))[1])
         ORDER BY tag_count DESC
         LIMIT 10`
      );

      const items = [];
      const seenCats = new Set();

      catRes.rows.forEach((r) => {
        const cat = r.cat === "amateur" ? "amateurs" : r.cat;
        if (seenCats.has(cat)) return;
        seenCats.add(cat);
        const meta = CATEGORY_DISPLAY_META[cat];
        if (meta) {
          items.push({
            category: meta.label,
            topic: meta.topic,
            posts: `${Number(r.recent_count).toLocaleString()} new drops`,
            catId: cat,
            score: Number(r.velocity_score || 0)
          });
        }
      });

      hashtagRes.rows.forEach((h) => {
        if (!h.tag || items.length >= 7) return;
        const topic = `#${h.tag}`;
        if (items.some((x) => x.topic.toLowerCase() === topic.toLowerCase())) return;
        items.push({
          category: "Trending Topic",
          topic,
          posts: `${Number(h.tag_count).toLocaleString()} drops`,
          catId: h.sample_cat || null,
          query: h.tag,
          score: Number(h.tag_count || 0) * 10
        });
      });

      baseTrends = items.length >= 3 ? items.slice(0, 6) : DEFAULT_TRENDS;
      liveTrendsCache = baseTrends;
      liveTrendsCacheTime = Date.now();
    }

    if (!viewer || (!viewer.userId && !viewer.viewerId)) {
      return baseTrends.slice(0, 5);
    }

    const profile = await getUserAffinityProfile(pool, viewer);
    if (profile.categoryWeights.size === 0) return baseTrends.slice(0, 5);

    const personalized = [...baseTrends].sort((a, b) => {
      const aBoost = a.catId ? (profile.categoryWeights.get(String(a.catId).toLowerCase()) || 0) : 0;
      const bBoost = b.catId ? (profile.categoryWeights.get(String(b.catId).toLowerCase()) || 0) : 0;
      return bBoost - aBoost;
    });
    return personalized.slice(0, 5);
  } catch (err) {
    console.warn("[LIVE TRENDS NOTICE]", err.message);
    return DEFAULT_TRENDS;
  }
}

export function recordSearchQuery(pool, viewer, queryText, { resultsCount = null, searchType = null } = {}) {
  if (!pool || !queryText) return;
  const cleaned = String(queryText).trim().slice(0, 120);
  if (cleaned.length < 2) return;
  const normalized = cleaned.replace(/^@/, "").toLowerCase().trim();
  if (!normalized) return;

  const cleanCount =
    resultsCount !== null && resultsCount !== undefined && Number.isFinite(Number(resultsCount))
      ? Math.max(0, Math.round(Number(resultsCount)))
      : null;
  const cleanType = searchType ? String(searchType).trim().slice(0, 24) : null;

  setImmediate(async () => {
    try {
      await pool.query(
        `INSERT INTO search_history (user_id, viewer_id, query_text, normalized_query, results_count, search_type)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [viewer?.userId || null, viewer?.viewerId || null, cleaned, normalized, cleanCount, cleanType]
      );
    } catch (_) {}
  });
}

export function createPersonalizationRouter({ pool, jwtSecret, mapVideoToResponse, interleaveByAuthor, VIDEO_SAFE_SQL }) {
  const router = express.Router();

  // 1. Record / Update Watch Progress Beacon
  router.post("/interactions/watch", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      if (!viewer.userId && !viewer.viewerId) {
        return res.json({ ok: true, tracked: false });
      }

      const messageId = req.body?.message_id ? String(req.body.message_id).trim() : "";
      if (!messageId) return res.status(400).json({ error: "Missing message_id" });

      const chatId = req.body?.chat_id ? String(req.body.chat_id).trim() : null;
      const watchSeconds = Math.min(86400, Math.max(0, Number(req.body?.watch_seconds || 0)));
      const durationSeconds = Math.min(86400, Math.max(0, Number(req.body?.duration_seconds || 0)));
      const rawPos = Math.max(0, Number(req.body?.last_position_seconds || 0));

      const vidRes = await pool.query(
        "SELECT uploader_id, category, duration FROM videos WHERE message_id = $1 LIMIT 1",
        [messageId]
      );
      const vidRow = vidRes.rows[0] || {};
      const effectiveDuration = durationSeconds > 1 ? durationSeconds : Number(vidRow.duration || 0);
      const completionRate = effectiveDuration > 1
        ? Math.min(1, Math.max(0, Math.max(watchSeconds, rawPos) / effectiveDuration))
        : (watchSeconds >= 12 ? 0.85 : 0);
      const completed = Boolean(req.body?.completed) || completionRate >= 0.82;
      const lastPos = completed || (effectiveDuration > 1 && rawPos >= effectiveDuration * 0.92) ? 0 : rawPos;

      if (viewer.userId) {
        await pool.query(
          `INSERT INTO watch_history
             (user_id, viewer_id, message_id, chat_id, creator_id, category,
              watch_seconds, duration_seconds, completion_rate, completed, watch_count, last_position_seconds, last_watched_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, NOW())
           ON CONFLICT (user_id, message_id) WHERE user_id IS NOT NULL
           DO UPDATE SET
             watch_seconds = GREATEST(watch_history.watch_seconds, EXCLUDED.watch_seconds),
             duration_seconds = GREATEST(watch_history.duration_seconds, EXCLUDED.duration_seconds),
             completion_rate = GREATEST(watch_history.completion_rate, EXCLUDED.completion_rate),
             completed = watch_history.completed OR EXCLUDED.completed,
             last_position_seconds = EXCLUDED.last_position_seconds,
             watch_count = CASE
               WHEN watch_history.last_watched_at < NOW() - INTERVAL '30 seconds'
               THEN watch_history.watch_count + 1
               ELSE watch_history.watch_count
             END,
             last_watched_at = NOW()`,
          [
            viewer.userId,
            viewer.viewerId,
            messageId,
            chatId,
            vidRow.uploader_id || null,
            vidRow.category || null,
            watchSeconds,
            effectiveDuration,
            completionRate,
            completed,
            lastPos
          ]
        );
      } else {
        await pool.query(
          `INSERT INTO watch_history
             (user_id, viewer_id, message_id, chat_id, creator_id, category,
              watch_seconds, duration_seconds, completion_rate, completed, watch_count, last_position_seconds, last_watched_at)
           VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, NOW())
           ON CONFLICT (viewer_id, message_id) WHERE viewer_id IS NOT NULL AND user_id IS NULL
           DO UPDATE SET
             watch_seconds = GREATEST(watch_history.watch_seconds, EXCLUDED.watch_seconds),
             duration_seconds = GREATEST(watch_history.duration_seconds, EXCLUDED.duration_seconds),
             completion_rate = GREATEST(watch_history.completion_rate, EXCLUDED.completion_rate),
             completed = watch_history.completed OR EXCLUDED.completed,
             last_position_seconds = EXCLUDED.last_position_seconds,
             watch_count = CASE
               WHEN watch_history.last_watched_at < NOW() - INTERVAL '30 seconds'
               THEN watch_history.watch_count + 1
               ELSE watch_history.watch_count
             END,
             last_watched_at = NOW()`,
          [
            viewer.viewerId,
            messageId,
            chatId,
            vidRow.uploader_id || null,
            vidRow.category || null,
            watchSeconds,
            effectiveDuration,
            completionRate,
            completed,
            lastPos
          ]
        );
      }

      // Opportunistically backfill video duration if unknown
      if (durationSeconds > 1 && (!vidRow.duration || Number(vidRow.duration) <= 0)) {
        pool.query(
          "UPDATE videos SET duration = $1 WHERE message_id = $2 AND (duration IS NULL OR duration <= 0)",
          [Math.round(durationSeconds * 10) / 10, messageId]
        ).catch(() => {});
      }

      return res.json({ ok: true, tracked: true, completed });
    } catch (err) {
      console.warn("[WATCH TELEMETRY NOTICE]", err.message);
      return res.json({ ok: true, tracked: false });
    }
  });

  // 2. Get Recently Watched History
  router.get("/interactions/history", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      if (!viewer.userId && !viewer.viewerId) {
        return res.json({ videos: [], page: 1, hasMore: false });
      }

      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(40, Math.max(1, Number(req.query.limit || 24)));
      const offset = (page - 1) * limit;
      const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";

      const params = [];
      let whFilter = "";
      if (viewer.userId && viewer.viewerId) {
        params.push(viewer.userId, viewer.viewerId);
        whFilter = "(wh.user_id = $1 OR wh.viewer_id = $2)";
      } else if (viewer.userId) {
        params.push(viewer.userId);
        whFilter = "wh.user_id = $1";
      } else {
        params.push(viewer.viewerId);
        whFilter = "wh.viewer_id = $1";
      }

      params.push(limit, offset);
      const limitIdx = params.length - 1;
      const offsetIdx = params.length;

      const rowsRes = await pool.query(
        `WITH LatestHistory AS (
           SELECT DISTINCT ON (wh.message_id)
                  wh.message_id, wh.last_watched_at, wh.last_position_seconds,
                  wh.completion_rate, wh.completed, wh.duration_seconds
           FROM watch_history wh
           WHERE ${whFilter}
           ORDER BY wh.message_id, wh.last_watched_at DESC
         )
         SELECT v.*,
                lh.last_watched_at,
                lh.last_position_seconds,
                lh.completion_rate,
                lh.completed AS watch_completed,
                lh.duration_seconds,
                COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
                COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
                COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS avatar_url,
                COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) AS is_verified,
                COALESCE(au_id.is_managed, au_tg.is_managed, FALSE) AS is_managed, COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) AS subscription_price
         FROM LatestHistory lh
         JOIN videos v ON v.message_id = lh.message_id
         LEFT JOIN users u ON v.uploader_id = u.user_id
         LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
         LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
         WHERE ${VIDEO_SAFE_SQL}
         ORDER BY lh.last_watched_at DESC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        params
      );

      const videos = rowsRes.rows.map((v) => ({
        ...mapVideoToResponse(v, apiBaseUrl),
        last_watched_at: v.last_watched_at,
        last_position_seconds: Number(v.last_position_seconds || 0),
        completion_rate: Number(v.completion_rate || 0),
        watch_completed: Boolean(v.watch_completed),
        duration: v.duration ? Number(v.duration) : (Number(v.duration_seconds) > 1 ? Number(v.duration_seconds) : null)
      }));

      return res.json({
        success: true,
        page,
        hasMore: rowsRes.rows.length === limit,
        videos
      });
    } catch (err) {
      console.error("[GET WATCH HISTORY ERROR]", err.message);
      return res.status(500).json({ error: "Failed to load watch history" });
    }
  });

  // 3. Clear Watch History
  router.delete("/interactions/history", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      if (!viewer.userId && !viewer.viewerId) return res.json({ success: true });
      if (viewer.userId && viewer.viewerId) {
        await pool.query("DELETE FROM watch_history WHERE user_id = $1 OR viewer_id = $2", [viewer.userId, viewer.viewerId]);
      } else if (viewer.userId) {
        await pool.query("DELETE FROM watch_history WHERE user_id = $1", [viewer.userId]);
      } else {
        await pool.query("DELETE FROM watch_history WHERE viewer_id = $1", [viewer.viewerId]);
      }
      invalidateForYouCacheForViewer(viewer);
      return res.json({ success: true });
    } catch (err) {
      return res.status(500).json({ error: "Failed to clear history" });
    }
  });

  router.delete("/interactions/history/:message_id", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      const { message_id } = req.params;
      if (!viewer.userId && !viewer.viewerId) return res.json({ success: true });
      if (viewer.userId && viewer.viewerId) {
        await pool.query("DELETE FROM watch_history WHERE message_id = $1 AND (user_id = $2 OR viewer_id = $3)", [message_id, viewer.userId, viewer.viewerId]);
      } else if (viewer.userId) {
        await pool.query("DELETE FROM watch_history WHERE message_id = $1 AND user_id = $2", [message_id, viewer.userId]);
      } else {
        await pool.query("DELETE FROM watch_history WHERE message_id = $1 AND viewer_id = $2", [message_id, viewer.viewerId]);
      }
      return res.json({ success: true });
    } catch (err) {
      return res.status(500).json({ error: "Failed to remove item" });
    }
  });

  // 4. Persist Negative Feedback ("Not Interested")
  router.post("/interactions/not-interested", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      const messageId = req.body?.message_id ? String(req.body.message_id).trim() : "";
      if (!messageId) return res.status(400).json({ error: "Missing message_id" });
      if (!viewer.userId && !viewer.viewerId) {
        return res.json({ success: true, persisted: false });
      }

      const reason = String(req.body?.reason || "not_interested").slice(0, 50);
      const vidRes = await pool.query(
        "SELECT uploader_id, category FROM videos WHERE message_id = $1 LIMIT 1",
        [messageId]
      );
      const creatorId = vidRes.rows[0]?.uploader_id || req.body?.creator_id || null;
      const category = vidRes.rows[0]?.category || req.body?.category || null;

      if (viewer.userId) {
        await pool.query(
          `INSERT INTO user_negative_feedback (user_id, viewer_id, message_id, creator_id, category, reason)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, message_id) WHERE user_id IS NOT NULL DO NOTHING`,
          [viewer.userId, viewer.viewerId, messageId, creatorId, category, reason]
        );
      } else {
        await pool.query(
          `INSERT INTO user_negative_feedback (user_id, viewer_id, message_id, creator_id, category, reason)
           VALUES (NULL, $1, $2, $3, $4, $5)
           ON CONFLICT (viewer_id, message_id) WHERE viewer_id IS NOT NULL AND user_id IS NULL DO NOTHING`,
          [viewer.viewerId, messageId, creatorId, category, reason]
        );
      }

      invalidateForYouCacheForViewer(viewer);
      return res.json({ success: true, persisted: true });
    } catch (err) {
      console.warn("[NOT INTERESTED ERROR]", err.message);
      return res.status(500).json({ error: "Failed to save preference" });
    }
  });

  // 5. Undo "Not Interested"
  router.delete("/interactions/not-interested/:message_id", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      const { message_id } = req.params;
      if (!viewer.userId && !viewer.viewerId) return res.json({ success: true });
      if (viewer.userId && viewer.viewerId) {
        await pool.query(
          "DELETE FROM user_negative_feedback WHERE message_id = $1 AND (user_id = $2 OR viewer_id = $3)",
          [message_id, viewer.userId, viewer.viewerId]
        );
      } else if (viewer.userId) {
        await pool.query("DELETE FROM user_negative_feedback WHERE message_id = $1 AND user_id = $2", [message_id, viewer.userId]);
      } else {
        await pool.query("DELETE FROM user_negative_feedback WHERE message_id = $1 AND viewer_id = $2", [message_id, viewer.viewerId]);
      }
      invalidateForYouCacheForViewer(viewer);
      return res.json({ success: true });
    } catch (err) {
      return res.status(500).json({ error: "Failed to undo feedback" });
    }
  });

  // 6. Merge Anonymous Viewer History into Logged-In User on Sign-In
  router.post("/interactions/claim-viewer", authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const viewerId = sanitizeViewerId(req.headers["x-viewer-id"] || req.body?.viewer_id);
      if (!viewerId) return res.json({ success: true, merged: 0 });

      await pool.query(
        `INSERT INTO watch_history
           (user_id, viewer_id, message_id, chat_id, creator_id, category,
            watch_seconds, duration_seconds, completion_rate, completed, watch_count, last_position_seconds, last_watched_at)
         SELECT $1, viewer_id, message_id, chat_id, creator_id, category,
                watch_seconds, duration_seconds, completion_rate, completed, watch_count, last_position_seconds, last_watched_at
         FROM watch_history
         WHERE viewer_id = $2 AND user_id IS NULL
         ON CONFLICT (user_id, message_id) WHERE user_id IS NOT NULL
         DO UPDATE SET
           watch_seconds = GREATEST(watch_history.watch_seconds, EXCLUDED.watch_seconds),
           completion_rate = GREATEST(watch_history.completion_rate, EXCLUDED.completion_rate),
           completed = watch_history.completed OR EXCLUDED.completed`,
        [userId, viewerId]
      );
      await pool.query("DELETE FROM watch_history WHERE viewer_id = $1 AND user_id IS NULL", [viewerId]);

      await pool.query(
        `INSERT INTO user_negative_feedback (user_id, viewer_id, message_id, creator_id, category, reason, created_at)
         SELECT $1, viewer_id, message_id, creator_id, category, reason, created_at
         FROM user_negative_feedback
         WHERE viewer_id = $2 AND user_id IS NULL
         ON CONFLICT (user_id, message_id) WHERE user_id IS NOT NULL DO NOTHING`,
        [userId, viewerId]
      );
      await pool.query("DELETE FROM user_negative_feedback WHERE viewer_id = $1 AND user_id IS NULL", [viewerId]);

      await pool.query("UPDATE search_history SET user_id = $1 WHERE viewer_id = $2 AND user_id IS NULL", [userId, viewerId]);

      await mergeViewerActivityToUser(pool, { userId, viewerId });

      invalidateForYouCacheForViewer({ userId, viewerId });
      return res.json({ success: true });
    } catch (err) {
      console.warn("[CLAIM VIEWER NOTICE]", err.message);
      return res.json({ success: true });
    }
  });

  // 7. Save User Onboarding Interests / Personalization Preferences
  router.post("/personalization/preferences", authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const rawCats = Array.isArray(req.body?.preferred_categories) ? req.body.preferred_categories : [];
      const cleanCats = Array.from(
        new Set(rawCats.map((c) => String(c || "").toLowerCase().trim()).filter(Boolean))
      ).slice(0, 10);

      const onboardingCompleted = req.body?.onboarding_completed !== false;
      const patch = {
        preferred_categories: cleanCats,
        onboarding_completed: onboardingCompleted
      };

      const updateRes = await pool.query(
        `UPDATE app_users
         SET settings = COALESCE(settings, '{}'::jsonb) || $1::jsonb
         WHERE id = $2
         RETURNING settings`,
        [JSON.stringify(patch), userId]
      );

      invalidateForYouCacheForViewer({ userId });
      return res.json({
        success: true,
        settings: updateRes.rows[0]?.settings || patch
      });
    } catch (err) {
      console.error("[PERSONALIZATION PREFS ERROR]", err.message);
      return res.status(500).json({ error: "Failed to save interests" });
    }
  });

  // 8. Live Trends Endpoint
  router.get("/trends/live", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      const trends = await getLiveTrends(pool, viewer);
      return res.json({ success: true, trends });
    } catch (err) {
      return res.json({ success: true, trends: DEFAULT_TRENDS });
    }
  });

  // 9. Personalized Search Suggestions & Typeahead
  router.get("/search/suggestions", async (req, res) => {
    try {
      const viewer = resolveViewerIdentity(req, jwtSecret);
      const q = String(req.query.q || "").trim();
      const apiBaseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";

      let recent = [];
      if (viewer.userId || viewer.viewerId) {
        const p = [];
        const where = viewer.userId ? (p.push(viewer.userId), "user_id = $1") : (p.push(viewer.viewerId), "viewer_id = $1");
        const rRes = await pool.query(
          `SELECT DISTINCT ON (normalized_query) query_text, created_at
           FROM search_history
           WHERE ${where}
           ORDER BY normalized_query, created_at DESC`,
          p
        );
        recent = rRes.rows
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
          .slice(0, 6)
          .map((r) => r.query_text);
      }

      let matchingCreators = [];
      if (q.length >= 1) {
        const clean = `%${q.replace(/^@/, "")}%`;
        const cRes = await pool.query(
          `SELECT id, username, display_name,
                  CASE
                    WHEN avatar_url IS NOT NULL AND avatar_url != '' AND avatar_url NOT LIKE '%default-avatar%' THEN avatar_url
                    ELSE '/api/avatar?user_id=' || COALESCE(telegram_user_id, id)
                  END AS avatar_url,
                  is_verified, is_creator, is_managed, creator_category
           FROM app_users
           WHERE COALESCE(is_banned, FALSE) = FALSE
             AND NULLIF(TRIM(username), '') IS NOT NULL
             AND (username ILIKE $1 OR COALESCE(display_name, '') ILIKE $1 OR COALESCE(creator_category, '') ILIKE $1)
           ORDER BY
             CASE WHEN LOWER(username) LIKE LOWER($2) || '%' THEN 0 ELSE 1 END,
             CASE WHEN is_creator = TRUE OR is_managed = TRUE THEN 0 ELSE 1 END,
             id DESC
           LIMIT 5`,
          [clean, q.replace(/^@/, "")]
        );
        matchingCreators = cRes.rows.map((c) => ({
          ...c,
          avatar_url: c.avatar_url?.startsWith("/api/avatar") && apiBaseUrl ? `${apiBaseUrl}${c.avatar_url}` : c.avatar_url
        }));
      }

      const trends = await getLiveTrends(pool, viewer);
      const trendingKeywords = trends.map((t) => t.topic);

      return res.json({
        success: true,
        recent,
        creators: matchingCreators,
        trending: trendingKeywords
      });
    } catch (err) {
      return res.json({ success: true, recent: [], creators: [], trending: [] });
    }
  });

  return router;
}
