import { deleteR2ObjectByUrlOrKey } from "./r2.js";

/**
 * Normalizes a full R2 URL or r2: key into a bare bucket key for safe equality comparisons.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeR2Key(raw = "") {
  if (!raw || typeof raw !== "string") return "";
  let val = raw.trim();
  if (!val) return "";
  if (val.startsWith("http://") || val.startsWith("https://")) {
    try {
      val = new URL(val).pathname;
    } catch (_) {
      return "";
    }
  }
  return val.replace(/^r2:/, "").replace(/^\/+/, "");
}

/**
 * Safely deletes expired managed/bot stories from both Cloudflare R2 and PostgreSQL
 * once past the archive grace window (default 7 days), strictly preserving:
 * - all active/unexpired 24h stories
 * - all stories pinned in creator_story_highlights (story_ids or cover_url)
 * - all human creator story archives
 * - up to 6 fallback stories for creators without explicit highlights
 *
 * @param {import("pg").Pool} pool
 * @param {{ graceDays?: number, dryRun?: boolean, maxDelete?: number }} [options]
 * @returns {Promise<{ inspected: number, prunedRows: number, deletedR2Calls: number }>}
 */
export async function pruneExpiredUnhighlightedStories(
  pool,
  { graceDays = 7, dryRun = false, maxDelete = 1000 } = {}
) {
  const safeGraceDays = Math.max(1, Number(graceDays) || 7);

  const [hlRes, candRes] = await Promise.all([
    pool.query(
      `SELECT LOWER(COALESCE(username, '')) AS uname, is_active, story_ids, cover_url
       FROM creator_story_highlights`
    ),
    pool.query(
      `SELECT cs.id, cs.creator_id, cs.username, cs.video_url, cs.thumbnail_url, cs.created_at,
              COALESCE(au_id.is_managed, au_un.is_managed, FALSE) AS is_managed,
              COALESCE(au_id.is_userbot, au_un.is_userbot, FALSE) AS is_userbot
       FROM creator_stories cs
       LEFT JOIN app_users au_id ON au_id.id = cs.creator_id
       LEFT JOIN app_users au_un ON au_id.id IS NULL AND LOWER(au_un.username) = LOWER(cs.username)
       WHERE cs.expires_at <= NOW() - make_interval(days => $1)
       ORDER BY cs.created_at DESC`,
      [safeGraceDays]
    ),
  ]);

  const pinnedIds = new Set();
  const protectedCoverKeys = new Set();
  const activeHighlightCreators = new Set();

  for (const h of hlRes.rows || []) {
    if (h.is_active && h.uname) activeHighlightCreators.add(h.uname);
    if (Array.isArray(h.story_ids)) {
      for (const sid of h.story_ids) {
        const n = Number(sid);
        if (Number.isInteger(n) && n > 0) pinnedIds.add(n);
      }
    }
    const coverKey = normalizeR2Key(h.cover_url);
    if (coverKey) protectedCoverKeys.add(coverKey);
  }

  const perCreatorFallbackKept = new Map();
  const toDelete = [];

  for (const row of candRes.rows || []) {
    // Only prune automated/managed/bot/orphaned creator stories; preserve human creators
    if (!row.is_managed && !row.is_userbot && row.creator_id !== null) continue;
    if (pinnedIds.has(Number(row.id))) continue;

    const vidKey = normalizeR2Key(row.video_url);
    const thumbKey = normalizeR2Key(row.thumbnail_url);
    if ((vidKey && protectedCoverKeys.has(vidKey)) || (thumbKey && protectedCoverKeys.has(thumbKey))) {
      continue;
    }

    const uname = String(row.username || "").trim().toLowerCase();
    if (uname && !activeHighlightCreators.has(uname)) {
      const kept = perCreatorFallbackKept.get(uname) || 0;
      if (kept < 6) {
        perCreatorFallbackKept.set(uname, kept + 1);
        continue;
      }
    }

    toDelete.push({ id: Number(row.id), videoUrl: row.video_url, thumbUrl: row.thumbnail_url });
    if (toDelete.length >= maxDelete) break;
  }

  if (dryRun || toDelete.length === 0) {
    return {
      inspected: candRes.rows?.length || 0,
      prunedRows: toDelete.length,
      deletedR2Calls: 0,
    };
  }

  let deletedR2Calls = 0;
  const CHUNK = 10;
  for (let i = 0; i < toDelete.length; i += CHUNK) {
    const slice = toDelete.slice(i, i + CHUNK);
    await Promise.all(
      slice.map(async (item) => {
        if (item.videoUrl) {
          await deleteR2ObjectByUrlOrKey(item.videoUrl);
          deletedR2Calls += 1;
        }
        if (item.thumbUrl && item.thumbUrl !== item.videoUrl && !protectedCoverKeys.has(normalizeR2Key(item.thumbUrl))) {
          await deleteR2ObjectByUrlOrKey(item.thumbUrl);
          deletedR2Calls += 1;
        }
      })
    );
    const ids = slice.map((item) => item.id);
    await pool.query(`DELETE FROM creator_stories WHERE id = ANY($1::INT[])`, [ids]);
  }

  console.log(
    `🧹 [STORY PRUNER] Pruned ${toDelete.length} expired unhighlighted stories (${deletedR2Calls} R2 objects removed).`
  );
  return {
    inspected: candRes.rows?.length || 0,
    prunedRows: toDelete.length,
    deletedR2Calls,
  };
}
