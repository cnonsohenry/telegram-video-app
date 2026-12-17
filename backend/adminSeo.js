/* =========================================================
   Backend: Admin SEO, Indexing & Organic Growth Engine
   File: backend/adminSeo.js
   ========================================================= */
import axios from "axios";
import pool from "./db.js";
import { sanitizeAiCaption, isAiRefusal } from "./sanitizer.js";
import {
  ROBOTS_TXT_CONTENT,
  SITEMAP_PAGE_SIZE,
  getAllDefaultSeoPages,
  loadSeoMetaOverrides,
  upsertSeoMetaOverride,
  deleteSeoMetaOverride,
  getBotTelemetrySnapshot,
  resetBotTelemetry,
  getSeoCacheStats,
  clearSeoCaches,
} from "./seoSsr.js";
import { getEngineClientConfig } from "./adminAiAudit.js";

const VIDEO_SAFE_SQL = `
  COALESCE(v.status, 'ready') != 'corrupt'
  AND NOT EXISTS (
    SELECT 1 FROM app_users au_b1
    WHERE au_b1.is_banned = TRUE AND au_b1.id::bigint = v.uploader_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM app_users au_b2
    WHERE au_b2.is_banned = TRUE AND au_b2.telegram_user_id = v.uploader_id
  )
`;

const OVERVIEW_CACHE_TTL_MS = 90_000;
const overviewCache = new Map();
const overviewInFlight = new Map();

function getLocalOrigin() {
  const port = process.env.PORT || 3000;
  return `http://127.0.0.1:${port}`;
}

function getPublicOrigin() {
  return (process.env.FRONTEND_URL || "https://naijahomemade.com").replace(/\/+$/, "");
}

function parseWindow(raw = "7d") {
  const w = String(raw || "7d").trim().toLowerCase();
  if (w === "24h" || w === "1d") return { key: "24h", interval: "24 hours", days: 1 };
  if (w === "30d") return { key: "30d", interval: "30 days", days: 30 };
  return { key: "7d", interval: "7 days", days: 7 };
}

function pct(part, total) {
  const t = Number(total || 0);
  if (t <= 0) return 0;
  return Number(((Number(part || 0) / t) * 100).toFixed(1));
}

function decodeHtmlEntities(str = "") {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function normalizeInspectPath(rawInput = "/") {
  let s = String(rawInput || "/").trim();
  if (!s) return "/";
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      s = `${u.pathname || "/"}${u.search || ""}`;
    } catch {
      return "/";
    }
  }
  if (!s.startsWith("/")) s = `/${s}`;
  // Prevent protocol-relative or weird control chars
  s = s.replace(/^\/+/, "/").replace(/[\r\n]/g, "");
  return s.slice(0, 320);
}

/* ---------------------------------------------------------
   1. EXECUTIVE SEO OVERVIEW & INDEXABILITY ENGINE
   --------------------------------------------------------- */
export async function fetchAdminSeoOverview(windowRaw = "7d", { force = false } = {}) {
  const win = parseWindow(windowRaw);
  const cacheKey = win.key;
  if (!force) {
    const cached = overviewCache.get(cacheKey);
    if (cached && Date.now() < cached.expires) {
      return {
        ...cached.data,
        bot_telemetry: getBotTelemetrySnapshot(),
        cache_stats: getSeoCacheStats(),
      };
    }
    if (overviewInFlight.has(cacheKey)) {
      return overviewInFlight.get(cacheKey);
    }
  }

  const runPromise = (async () => {
    const publicOrigin = getPublicOrigin();

    // Fetch banned uploader IDs once (~2ms via partial index) to avoid per-row SubPlans on 31k videos
    const bannedRes = await pool.query(`
      SELECT id::bigint AS uid FROM app_users WHERE is_banned = TRUE
      UNION
      SELECT telegram_user_id AS uid FROM app_users WHERE is_banned = TRUE AND telegram_user_id IS NOT NULL
    `);
    const bannedIds = (bannedRes.rows || []).map((r) => r.uid).filter((x) => x !== null && x !== undefined);
    const hasBanned = bannedIds.length > 0;
    const safeWhere = hasBanned
      ? `COALESCE(v.status, 'ready') != 'corrupt' AND (v.uploader_id IS NULL OR NOT (v.uploader_id = ANY($1::bigint[])))`
      : `COALESCE(v.status, 'ready') != 'corrupt'`;
    const safeParams = hasBanned ? [bannedIds] : [];

    const [
      videoStatsRes,
      categoryStatsRes,
      dupCaptionRes,
      creatorStatsRes,
      missingSeoVideosRes,
      thinCaptionVideosRes,
      searchSummaryRes,
      topQueriesRes,
      zeroResultQueriesRes,
      trafficChannelsRes,
      overridesMap,
    ] = await Promise.all([
      // 1. Video indexability & metadata coverage (single fast scan, zero SubPlans)
      pool.query(
        `WITH base AS (
           SELECT
             v.message_id,
             v.media_group_id,
             LOWER(COALESCE(v.category, '')) AS cat,
             COALESCE(v.status, 'ready') AS status,
             v.seo_description,
             v.duration,
             v.caption,
             v.search_phrase,
             v.created_at,
             (${safeWhere}) AS is_safe
           FROM videos v
         )
         SELECT
           COUNT(*)::int AS total_videos,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium')::int AS public_videos,
           COUNT(DISTINCT CASE
             WHEN is_safe AND cat != 'premium' THEN
               CASE
                 WHEN media_group_id IS NOT NULL AND media_group_id != '' AND media_group_id != 'none'
                 THEN media_group_id
                 ELSE message_id
               END
             ELSE NULL
           END)::int AS indexable_video_urls,
           COUNT(*) FILTER (WHERE cat = 'premium')::int AS premium_noindex_videos,
           COUNT(*) FILTER (WHERE status = 'corrupt')::int AS corrupt_videos,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND seo_description IS NOT NULL AND LENGTH(TRIM(seo_description)) >= 20)::int AS has_seo_desc,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND (seo_description IS NULL OR LENGTH(TRIM(seo_description)) < 20))::int AS missing_seo_desc,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND duration IS NOT NULL AND duration >= 1)::int AS has_duration,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND (duration IS NULL OR duration < 1))::int AS missing_duration,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND (caption IS NULL OR LENGTH(TRIM(caption)) < 12))::int AS thin_captions,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND search_phrase IS NOT NULL AND TRIM(search_phrase) != '')::int AS has_search_phrase,
           COUNT(*) FILTER (WHERE is_safe AND cat != 'premium' AND created_at >= NOW() - INTERVAL '7 days')::int AS new_indexable_7d
         FROM base`,
        safeParams
      ),

      // 2. Per-category SEO coverage
      pool.query(
        `SELECT
           LOWER(COALESCE(NULLIF(TRIM(v.category), ''), 'uncategorized')) AS category,
           COUNT(*)::int AS total_videos,
           COUNT(*) FILTER (WHERE v.seo_description IS NULL OR LENGTH(TRIM(v.seo_description)) < 20)::int AS missing_seo_desc,
           COUNT(*) FILTER (WHERE v.duration IS NULL OR v.duration < 1)::int AS missing_duration,
           COALESCE(SUM(v.views), 0)::bigint AS total_views
         FROM videos v
         WHERE ${safeWhere}
           AND LOWER(COALESCE(v.category, '')) != 'premium'
         GROUP BY 1
         ORDER BY total_videos DESC
         LIMIT 12`,
        safeParams
      ),

      // 3. Top duplicate captions hurting unique title/meta diversity
      pool.query(
        `SELECT
           LEFT(TRIM(v.caption), 90) AS caption_text,
           COUNT(*)::int AS copies,
           COALESCE(SUM(v.views), 0)::bigint AS total_views
         FROM videos v
         WHERE ${safeWhere}
           AND LOWER(COALESCE(v.category, '')) != 'premium'
           AND v.caption IS NOT NULL
           AND LENGTH(TRIM(v.caption)) >= 6
         GROUP BY 1
         HAVING COUNT(*) >= 4
         ORDER BY copies DESC
         LIMIT 12`,
        safeParams
      ),

      // 4. Creator Profile indexability
      pool.query(`
        SELECT
          COUNT(*) FILTER (
            WHERE u.username IS NOT NULL AND TRIM(u.username) != ''
              AND COALESCE(u.is_banned, FALSE) = FALSE
              AND COALESCE(u.is_userbot, FALSE) = FALSE
              AND COALESCE(u.settings->>'private_profile', 'false') != 'true'
              AND (u.is_creator = TRUE OR u.is_managed = TRUE)
          )::int AS indexable_creators,
          COUNT(*) FILTER (
            WHERE u.username IS NOT NULL AND TRIM(u.username) != ''
              AND COALESCE(u.is_banned, FALSE) = FALSE
              AND COALESCE(u.is_userbot, FALSE) = FALSE
              AND COALESCE(u.settings->>'private_profile', 'false') != 'true'
              AND (u.is_creator = TRUE OR u.is_managed = TRUE)
              AND u.creator_bio IS NOT NULL AND LENGTH(TRIM(u.creator_bio)) >= 20
          )::int AS creators_with_bio,
          COUNT(*) FILTER (
            WHERE u.username IS NOT NULL AND TRIM(u.username) != ''
              AND COALESCE(u.is_banned, FALSE) = FALSE
              AND COALESCE(u.is_userbot, FALSE) = FALSE
              AND COALESCE(u.settings->>'private_profile', 'false') != 'true'
              AND (u.is_creator = TRUE OR u.is_managed = TRUE)
              AND u.avatar_url IS NOT NULL AND TRIM(u.avatar_url) != ''
          )::int AS creators_with_avatar,
          COUNT(*) FILTER (WHERE COALESCE(u.settings->>'private_profile', 'false') = 'true' AND (u.is_creator = TRUE OR u.is_managed = TRUE))::int AS private_creators
        FROM app_users u
      `),

      // 5. High-priority videos missing seo_description (sorted by views so highest-impact first)
      pool.query(
        `WITH cand AS (
           SELECT v.id, v.message_id, v.category, v.caption, v.seo_description, v.search_phrase,
                  v.views, v.duration, v.created_at, v.uploader_id
           FROM videos v
           WHERE ${safeWhere}
             AND LOWER(COALESCE(v.category, '')) != 'premium'
             AND (v.seo_description IS NULL OR LENGTH(TRIM(v.seo_description)) < 20)
           ORDER BY COALESCE(v.views, 0) DESC, v.created_at DESC
           LIMIT 50
         )
         SELECT c.id, c.message_id, c.category, c.caption, c.seo_description, c.search_phrase,
                c.views, c.duration, c.created_at,
                COALESCE(au_id.username, au_tg.username, '') AS uploader_username
         FROM cand c
         LEFT JOIN app_users au_id ON au_id.id::bigint = c.uploader_id
         LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = c.uploader_id
         ORDER BY COALESCE(c.views, 0) DESC, c.created_at DESC`,
        safeParams
      ),

      // 6. High-view videos with thin captions (<12 chars)
      pool.query(
        `WITH cand AS (
           SELECT v.id, v.message_id, v.category, v.caption, v.seo_description, v.search_phrase,
                  v.views, v.duration, v.created_at, v.uploader_id
           FROM videos v
           WHERE ${safeWhere}
             AND LOWER(COALESCE(v.category, '')) != 'premium'
             AND (v.caption IS NULL OR LENGTH(TRIM(v.caption)) < 12)
           ORDER BY COALESCE(v.views, 0) DESC, v.created_at DESC
           LIMIT 30
         )
         SELECT c.id, c.message_id, c.category, c.caption, c.seo_description, c.search_phrase,
                c.views, c.duration, c.created_at,
                COALESCE(au_id.username, au_tg.username, '') AS uploader_username
         FROM cand c
         LEFT JOIN app_users au_id ON au_id.id::bigint = c.uploader_id
         LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = c.uploader_id
         ORDER BY COALESCE(c.views, 0) DESC, c.created_at DESC`,
        safeParams
      ),

      // 7. Search demand summary (indexed on created_at DESC)
      pool
        .query(`
          SELECT
            COUNT(*)::int AS total_searches,
            COUNT(DISTINCT normalized_query)::int AS unique_queries,
            COUNT(*) FILTER (WHERE results_count = 0)::int AS zero_result_searches
          FROM search_history
          WHERE created_at >= NOW() - INTERVAL '${win.interval}'
        `)
        .catch(() => ({ rows: [{ total_searches: 0, unique_queries: 0, zero_result_searches: 0 }] })),

      // 8. Top searched queries
      pool
        .query(`
          SELECT
            normalized_query AS query,
            COUNT(*)::int AS searches,
            ROUND(AVG(COALESCE(results_count, 0))::numeric, 1) AS avg_results
          FROM search_history
          WHERE created_at >= NOW() - INTERVAL '${win.interval}'
            AND normalized_query IS NOT NULL
            AND LENGTH(TRIM(normalized_query)) >= 2
          GROUP BY normalized_query
          ORDER BY searches DESC
          LIMIT 18
        `)
        .catch(() => ({ rows: [] })),

      // 9. Zero-result keyword gaps (uses idx_search_history_zero)
      pool
        .query(`
          SELECT
            normalized_query AS query,
            COUNT(*)::int AS searches,
            MAX(created_at) AS last_searched_at
          FROM search_history
          WHERE results_count = 0
            AND created_at >= NOW() - INTERVAL '${win.interval}'
            AND normalized_query IS NOT NULL
            AND LENGTH(TRIM(normalized_query)) >= 2
          GROUP BY normalized_query
          ORDER BY searches DESC
          LIMIT 18
        `)
        .catch(() => ({ rows: [] })),

      // 10-12. Single-pass session acquisition, search engines & top organic landing pages
      pool
        .query(`
          WITH recent_s AS (
            SELECT LOWER(COALESCE(referrer, '')) AS ref_low,
                   COALESCE(NULLIF(TRIM(entry_path), ''), '/') AS landing_path,
                   COALESCE(duration_seconds, 0) AS dur,
                   COALESCE(page_views, 1) AS pvs
            FROM user_sessions
            WHERE last_seen_at >= NOW() - INTERVAL '${win.interval}'
          ),
          classified AS (
            SELECT
              landing_path, dur, pvs,
              CASE
                WHEN ref_low LIKE '%google.%' THEN 'Google'
                WHEN ref_low LIKE '%bing.%' THEN 'Bing'
                WHEN ref_low LIKE '%yandex.%' THEN 'Yandex'
                WHEN ref_low LIKE '%duckduckgo.%' THEN 'DuckDuckGo'
                WHEN ref_low LIKE '%yahoo.%' THEN 'Yahoo'
                WHEN ref_low LIKE '%ecosia.%' THEN 'Ecosia'
                WHEN ref_low LIKE '%search.brave%' THEN 'Brave Search'
                WHEN ref_low LIKE '%baidu.%' THEN 'Baidu'
                ELSE NULL
              END AS search_engine,
              CASE
                WHEN ref_low LIKE '%google.%' OR ref_low LIKE '%bing.%' OR ref_low LIKE '%yandex.%'
                  OR ref_low LIKE '%duckduckgo.%' OR ref_low LIKE '%yahoo.%' OR ref_low LIKE '%ecosia.%'
                  OR ref_low LIKE '%search.brave%' OR ref_low LIKE '%baidu.%' THEN 'Organic Search'
                WHEN ref_low LIKE '%t.me%' OR ref_low LIKE '%telegram%' OR ref_low LIKE '%twitter.com%'
                  OR ref_low LIKE '%x.com%' OR ref_low LIKE '%t.co/%' OR ref_low LIKE '%instagram.com%'
                  OR ref_low LIKE '%tiktok.com%' OR ref_low LIKE '%facebook.com%' OR ref_low LIKE '%reddit.com%'
                  OR ref_low LIKE '%whatsapp%' THEN 'Social'
                WHEN TRIM(ref_low) = '' OR ref_low LIKE '%naijahomemade.com%' THEN 'Direct'
                ELSE 'Referral'
              END AS channel
            FROM recent_s
          )
          SELECT
            (SELECT COALESCE(json_agg(t ORDER BY t.sessions DESC), '[]'::json) FROM (
              SELECT channel, COUNT(*)::int AS sessions,
                     ROUND(AVG(dur)::numeric, 1) AS avg_duration_sec,
                     ROUND(AVG(pvs)::numeric, 1) AS avg_pages
              FROM classified GROUP BY channel
            ) t) AS channels,
            (SELECT COALESCE(json_agg(t ORDER BY t.sessions DESC), '[]'::json) FROM (
              SELECT search_engine AS engine, COUNT(*)::int AS sessions,
                     ROUND(AVG(dur)::numeric, 1) AS avg_duration_sec
              FROM classified WHERE search_engine IS NOT NULL GROUP BY search_engine
            ) t) AS engines,
            (SELECT COALESCE(json_agg(t ORDER BY t.sessions DESC), '[]'::json) FROM (
              SELECT landing_path, COUNT(*)::int AS sessions,
                     ROUND(AVG(dur)::numeric, 1) AS avg_duration_sec,
                     ROUND(AVG(pvs)::numeric, 1) AS avg_pages,
                     ROUND((COUNT(*) FILTER (WHERE pvs <= 1)::numeric / NULLIF(COUNT(*), 0)) * 100, 1) AS bounce_rate_pct
              FROM classified WHERE search_engine IS NOT NULL
              GROUP BY landing_path
              ORDER BY sessions DESC
              LIMIT 20
            ) t) AS top_landings
        `)
        .catch(() => ({ rows: [{ channels: [], engines: [], top_landings: [] }] })),

      loadSeoMetaOverrides(force),
    ]);

    const sessionBundle = trafficChannelsRes.rows?.[0] || {};
    const channelRows = Array.isArray(sessionBundle.channels) ? sessionBundle.channels : [];
    const engineRows = Array.isArray(sessionBundle.engines) ? sessionBundle.engines : [];
    const landingRows = Array.isArray(sessionBundle.top_landings) ? sessionBundle.top_landings : [];

    const vs = videoStatsRes.rows[0] || {};
    const cs = creatorStatsRes.rows[0] || {};
    const ss = searchSummaryRes.rows[0] || {};

    const publicVideos = Number(vs.public_videos || 0);
    const indexableVideoUrls = Number(vs.indexable_video_urls || 0);
    const hasSeoDesc = Number(vs.has_seo_desc || 0);
    const missingSeoDesc = Number(vs.missing_seo_desc || 0);
    const hasDuration = Number(vs.has_duration || 0);
    const missingDuration = Number(vs.missing_duration || 0);
    const thinCaptions = Number(vs.thin_captions || 0);
    const hasSearchPhrase = Number(vs.has_search_phrase || 0);
    const indexableCreators = Number(cs.indexable_creators || 0);
    const creatorsWithBio = Number(cs.creators_with_bio || 0);
    const creatorsWithAvatar = Number(cs.creators_with_avatar || 0);

    const seoDescPct = pct(hasSeoDesc, publicVideos);
    const durationPct = pct(hasDuration, publicVideos);
    const creatorBioPct = pct(creatorsWithBio, indexableCreators);
    const creatorAvatarPct = pct(creatorsWithAvatar, indexableCreators);
    const zeroResultRatePct = pct(ss.zero_result_searches || 0, ss.total_searches || 0);

    const sitemapVideoPages = Math.max(1, Math.ceil(indexableVideoUrls / SITEMAP_PAGE_SIZE));
    const sitemaps = [
      { key: "index", label: "Sitemap Index", url: `${publicOrigin}/sitemap.xml`, path: "/sitemap.xml", type: "index" },
      { key: "pages", label: "Core & Category Pages", url: `${publicOrigin}/sitemaps/pages.xml`, path: "/sitemaps/pages.xml", type: "pages", est_urls: 12 },
      { key: "creators", label: "Creator Profiles", url: `${publicOrigin}/sitemaps/creators.xml`, path: "/sitemaps/creators.xml", type: "creators", est_urls: indexableCreators },
    ];
    for (let p = 1; p <= sitemapVideoPages; p += 1) {
      const remaining = Math.max(0, indexableVideoUrls - (p - 1) * SITEMAP_PAGE_SIZE);
      sitemaps.push({
        key: `videos:${p}`,
        label: `Video Sitemap Shard #${p}`,
        url: `${publicOrigin}/sitemaps/videos-${p}.xml`,
        path: `/sitemaps/videos-${p}.xml`,
        type: "videos",
        est_urls: Math.min(SITEMAP_PAGE_SIZE, remaining),
      });
    }

    const totalSessions = channelRows.reduce((acc, r) => acc + Number(r.sessions || 0), 0);
    const organicRow = channelRows.find((r) => r.channel === "Organic Search");
    const organicSessions = Number(organicRow?.sessions || 0);
    const organicSharePct = pct(organicSessions, totalSessions);

    // Editable Pages list combining defaults + live DB overrides
    const managedPages = getAllDefaultSeoPages().map((def) => {
      const ov = overridesMap[def.key] || null;
      const title = ov?.title || def.title;
      const description = ov?.description || def.description;
      const heading = ov?.heading || def.heading;
      const intro = ov?.intro || def.intro;
      const robots = ov?.robots || def.robots;
      return {
        ...def,
        title,
        description,
        heading,
        intro,
        robots,
        title_len: title.length,
        desc_len: description.length,
        has_override: Boolean(ov),
        updated_at: ov?.updated_at || null,
        updated_by: ov?.updated_by || null,
      };
    });

    // Proactive SEO Alerts & Honest Health Score (0-100)
    const alerts = [];
    let score = 100;

    if (missingSeoDesc > 0) {
      const penalty = missingSeoDesc >= 200 ? 16 : missingSeoDesc >= 50 ? 9 : 4;
      score -= penalty;
      alerts.push({
        severity: missingSeoDesc >= 150 ? "danger" : "warning",
        title: `${missingSeoDesc.toLocaleString()} public videos missing SEO descriptions`,
        detail: `${seoDescPct}% coverage (${hasSeoDesc.toLocaleString()}/${publicVideos.toLocaleString()}). Run Batch AI SEO Enrich to generate unique descriptions for top-viewed videos.`,
        action: "batch_enrich",
      });
    }

    if (missingDuration > 100) {
      const penalty = durationPct < 75 ? 14 : durationPct < 92 ? 8 : 4;
      score -= penalty;
      alerts.push({
        severity: durationPct < 80 ? "warning" : "info",
        title: `${missingDuration.toLocaleString()} public videos missing duration metadata`,
        detail: `Only ${durationPct}% carry <video:duration> in Video Sitemaps & VideoObject schema. Backfilling durations improves Google Video Rich Result eligibility.`,
      });
    }

    const dupClusters = dupCaptionRes.rows || [];
    if (dupClusters.length >= 3) {
      score -= 7;
      alerts.push({
        severity: "warning",
        title: `${dupClusters.length} repetitive caption clusters detected`,
        detail: `Top boilerplate caption "${dupClusters[0].caption_text}" appears ${dupClusters[0].copies} times — duplicate titles dilute Google indexation and CTR.`,
      });
    }

    if (indexableCreators > 0 && creatorBioPct < 75) {
      score -= 8;
      alerts.push({
        severity: "warning",
        title: `Creator profile bio coverage is ${creatorBioPct}%`,
        detail: `${indexableCreators - creatorsWithBio} indexable creator pages lack rich bios (>=20 chars) for ProfilePage schema & meta descriptions.`,
      });
    }

    if (Number(ss.total_searches || 0) >= 20 && zeroResultRatePct >= 25) {
      score -= 6;
      alerts.push({
        severity: "info",
        title: `${zeroResultRatePct}% of user searches return zero results`,
        detail: `${Number(ss.zero_result_searches || 0).toLocaleString()} missed search queries in ${win.key} — check Keyword Gaps to capture unmet search demand.`,
      });
    }

    const botSnap = getBotTelemetrySnapshot();
    const bot5xx = Number(botSnap.by_status?.["5xx"] || 0);
    if (bot5xx > 0) {
      score -= Math.min(20, bot5xx * 4);
      alerts.push({
        severity: "danger",
        title: `${bot5xx} server 5xx error(s) served to search crawlers`,
        detail: "Search engines encountered 5xx responses since last restart. Inspect the Live Crawlers tab immediately.",
      });
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const grade = score >= 82 ? "Healthy" : score >= 62 ? "Watch" : "Action Needed";

    const payload = {
      success: true,
      generated_at: new Date().toISOString(),
      window: win.key,
      public_origin: publicOrigin,
      summary: {
        overall_seo_score: score,
        health_grade: grade,
        total_videos: Number(vs.total_videos || 0),
        public_videos: publicVideos,
        indexable_video_urls: indexableVideoUrls,
        indexable_creators: indexableCreators,
        total_sitemap_urls: indexableVideoUrls + indexableCreators + 12,
        sitemap_video_pages: sitemapVideoPages,
        premium_noindex_videos: Number(vs.premium_noindex_videos || 0),
        corrupt_videos: Number(vs.corrupt_videos || 0),
        new_indexable_7d: Number(vs.new_indexable_7d || 0),
        has_seo_desc: hasSeoDesc,
        missing_seo_desc: missingSeoDesc,
        seo_desc_pct: seoDescPct,
        has_duration: hasDuration,
        missing_duration: missingDuration,
        duration_pct: durationPct,
        thin_captions: thinCaptions,
        has_search_phrase: hasSearchPhrase,
        creators_with_bio: creatorsWithBio,
        creator_bio_pct: creatorBioPct,
        creators_with_avatar: creatorsWithAvatar,
        creator_avatar_pct: creatorAvatarPct,
        private_creators: Number(cs.private_creators || 0),
        total_sessions_window: totalSessions,
        organic_sessions_window: organicSessions,
        organic_share_pct: organicSharePct,
        total_searches_window: Number(ss.total_searches || 0),
        unique_queries_window: Number(ss.unique_queries || 0),
        zero_result_searches: Number(ss.zero_result_searches || 0),
        zero_result_rate_pct: zeroResultRatePct,
        alerts_count: alerts.length,
      },
      alerts,
      sitemaps,
      robots_txt: ROBOTS_TXT_CONTENT,
      cache_stats: getSeoCacheStats(),
      bot_telemetry: botSnap,
      categories: (categoryStatsRes.rows || []).map((r) => ({
        category: r.category,
        total_videos: Number(r.total_videos || 0),
        missing_seo_desc: Number(r.missing_seo_desc || 0),
        missing_duration: Number(r.missing_duration || 0),
        seo_desc_pct: pct(Number(r.total_videos || 0) - Number(r.missing_seo_desc || 0), Number(r.total_videos || 0)),
        total_views: Number(r.total_views || 0),
      })),
      duplicate_captions: dupClusters.map((r) => ({
        caption_text: r.caption_text,
        copies: Number(r.copies || 0),
        total_views: Number(r.total_views || 0),
      })),
      managed_pages: managedPages,
      work_queue: {
        missing_seo_videos: (missingSeoVideosRes.rows || []).map((v) => ({
          ...v,
          thumbnail_url: `/og-thumb/${encodeURIComponent(v.message_id)}.jpg`,
          embed_url: `/embed/${encodeURIComponent(v.message_id)}`,
          watch_url: `/v/${encodeURIComponent(v.message_id)}`,
        })),
        thin_caption_videos: (thinCaptionVideosRes.rows || []).map((v) => ({
          ...v,
          thumbnail_url: `/og-thumb/${encodeURIComponent(v.message_id)}.jpg`,
          embed_url: `/embed/${encodeURIComponent(v.message_id)}`,
          watch_url: `/v/${encodeURIComponent(v.message_id)}`,
        })),
      },
      organic: {
        channels: channelRows.map((r) => ({
          channel: r.channel,
          sessions: Number(r.sessions || 0),
          share_pct: pct(r.sessions, totalSessions),
          avg_duration_sec: Number(r.avg_duration_sec || 0),
          avg_pages: Number(r.avg_pages || 0),
        })),
        engines: engineRows.map((r) => ({
          engine: r.engine,
          sessions: Number(r.sessions || 0),
          share_pct: pct(r.sessions, organicSessions),
          avg_duration_sec: Number(r.avg_duration_sec || 0),
        })),
        top_landings: landingRows.map((r) => ({
          landing_path: r.landing_path,
          sessions: Number(r.sessions || 0),
          avg_duration_sec: Number(r.avg_duration_sec || 0),
          avg_pages: Number(r.avg_pages || 0),
          bounce_rate_pct: Number(r.bounce_rate_pct || 0),
        })),
      },
      search_demand: {
        top_queries: (topQueriesRes.rows || []).map((r) => ({
          query: r.query,
          searches: Number(r.searches || 0),
          avg_results: Number(r.avg_results || 0),
        })),
        zero_result_gaps: (zeroResultQueriesRes.rows || []).map((r) => ({
          query: r.query,
          searches: Number(r.searches || 0),
          last_searched_at: r.last_searched_at,
        })),
      },
    };

    overviewCache.set(cacheKey, { data: payload, expires: Date.now() + OVERVIEW_CACHE_TTL_MS });
    return payload;
  })();

  overviewInFlight.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    overviewInFlight.delete(cacheKey);
  }
}

export function invalidateSeoOverviewCache() {
  overviewCache.clear();
}

/* ---------------------------------------------------------
   2. LIVE GOOGLEBOT URL INSPECTOR & SERP/SCHEMA VALIDATOR
   --------------------------------------------------------- */
export async function inspectLiveSeoUrl(rawPath = "/", { checkOgImage = true } = {}) {
  const cleanPath = normalizeInspectPath(rawPath);
  const localUrl = `${getLocalOrigin()}${cleanPath}`;
  const publicOrigin = getPublicOrigin();
  const started = Date.now();

  let resp;
  try {
    resp = await axios.get(localUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        Accept: "text/html,application/xml,text/plain;q=0.9,*/*;q=0.8",
        "x-seo-self-probe": "1",
      },
      timeout: 12000,
      maxRedirects: 0,
      validateStatus: () => true,
      responseType: "text",
    });
  } catch (err) {
    return {
      success: false,
      path: cleanPath,
      public_url: `${publicOrigin}${cleanPath}`,
      error: err.message || "Request failed",
      latency_ms: Date.now() - started,
    };
  }

  const latencyMs = Date.now() - started;
  const body = typeof resp.data === "string" ? resp.data : String(resp.data || "");
  const headers = resp.headers || {};
  const contentType = String(headers["content-type"] || "");
  const xRobotsTag = headers["x-robots-tag"] ? String(headers["x-robots-tag"]) : null;
  const redirectLocation = headers.location ? String(headers.location) : null;

  const isXml = contentType.includes("xml") || cleanPath.endsWith(".xml");
  const isText = contentType.includes("text/plain") || cleanPath === "/robots.txt";

  if (isXml || isText) {
    const urlCount = isXml ? (body.match(/<url>/gi) || []).length : 0;
    const sitemapCount = isXml ? (body.match(/<sitemap>/gi) || []).length : 0;
    const videoTagCount = isXml ? (body.match(/<video:video>/gi) || []).length : 0;
    const checks = [
      {
        label: "HTTP Status",
        status: resp.status === 200 ? "pass" : "fail",
        detail: `HTTP ${resp.status} in ${latencyMs}ms`,
      },
    ];
    if (isXml) {
      checks.push({
        label: "XML Structure",
        status: urlCount > 0 || sitemapCount > 0 ? "pass" : "warn",
        detail: sitemapCount > 0 ? `${sitemapCount} child sitemap(s)` : `${urlCount.toLocaleString()} URLs (${videoTagCount.toLocaleString()} video tags)`,
      });
    } else if (cleanPath === "/robots.txt") {
      checks.push({
        label: "Sitemap Directive",
        status: /Sitemap:\s*https?:\/\//i.test(body) ? "pass" : "fail",
        detail: /Sitemap:\s*https?:\/\//i.test(body) ? "Sitemap URL declared in robots.txt" : "Missing Sitemap directive",
      });
    }
    return {
      success: true,
      kind: isXml ? "xml" : "text",
      path: cleanPath,
      public_url: `${publicOrigin}${cleanPath}`,
      status: resp.status,
      latency_ms: latencyMs,
      content_type: contentType,
      bytes: Buffer.byteLength(body, "utf8"),
      url_count: urlCount,
      sitemap_count: sitemapCount,
      video_tag_count: videoTagCount,
      preview_snippet: body.slice(0, 1200),
      checks,
    };
  }

  // Parse HTML SEO head & SSR body signals
  const matchFirst = (re) => {
    const m = body.match(re);
    return m && m[1] ? decodeHtmlEntities(m[1].trim()) : "";
  };

  const title = matchFirst(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescription =
    matchFirst(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i);
  const metaRobots =
    matchFirst(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']robots["'][^>]*>/i);
  const canonical =
    matchFirst(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<link[^>]+href=["']([^"']*)["'][^>]+rel=["']canonical["'][^>]*>/i);

  const ogTitle =
    matchFirst(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:title["'][^>]*>/i);
  const ogDescription =
    matchFirst(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["'][^>]*>/i);
  const ogImage =
    matchFirst(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:image["'][^>]*>/i);
  const ogType =
    matchFirst(/<meta[^>]+property=["']og:type["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:type["'][^>]*>/i);
  const twitterCard =
    matchFirst(/<meta[^>]+name=["']twitter:card["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    matchFirst(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']twitter:card["'][^>]*>/i);

  const h1 = matchFirst(/<h1[^>]*>([\s\S]*?)<\/h1>/i).replace(/<[^>]+>/g, "").trim();
  const h2Count = (body.match(/<h2\b/gi) || []).length;

  // Parse all JSON-LD blocks
  const jsonLdBlocks = [];
  const schemaTypes = [];
  const ldRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ldRegex.exec(body)) !== null) {
    const rawJson = (m[1] || "").trim();
    try {
      const parsed = JSON.parse(rawJson);
      const collectTypes = (node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(collectTypes);
          return;
        }
        if (node["@type"]) {
          const ts = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
          ts.forEach((t) => {
            if (t && !schemaTypes.includes(String(t))) schemaTypes.push(String(t));
          });
        }
        if (Array.isArray(node["@graph"])) collectTypes(node["@graph"]);
      };
      collectTypes(parsed);
      jsonLdBlocks.push({ valid: true, parsed });
    } catch (e) {
      jsonLdBlocks.push({ valid: false, error: e.message });
    }
  }

  // Optional same-origin OG image live HTTP verification
  let ogImageCheck = null;
  if (checkOgImage && ogImage) {
    try {
      const imgUrl = new URL(ogImage, publicOrigin);
      const isSameOrigin = imgUrl.origin === publicOrigin || imgUrl.hostname === "naijahomemade.com";
      if (isSameOrigin) {
        const probeImgUrl = `${getLocalOrigin()}${imgUrl.pathname}${imgUrl.search}`;
        const tImg = Date.now();
        const imgRes = await axios.head(probeImgUrl, {
          headers: { "User-Agent": "Googlebot-Image/1.0", "x-seo-self-probe": "1" },
          timeout: 6000,
          validateStatus: () => true,
        });
        ogImageCheck = {
          url: ogImage,
          status: imgRes.status,
          content_type: imgRes.headers?.["content-type"] || null,
          latency_ms: Date.now() - tImg,
          ok: imgRes.status >= 200 && imgRes.status < 300,
        };
      }
    } catch (e) {
      ogImageCheck = { url: ogImage, ok: false, error: e.message };
    }
  }

  const effectiveRobots = `${metaRobots || ""} ${xRobotsTag || ""}`.trim();
  const isNoindex = /noindex/i.test(effectiveRobots);
  const expectedCanonical = `${publicOrigin}${cleanPath}`;

  const checks = [];
  checks.push({
    label: "HTTP Status",
    status: resp.status === 200 ? "pass" : resp.status >= 300 && resp.status < 400 ? "warn" : "fail",
    detail: redirectLocation ? `HTTP ${resp.status} -> ${redirectLocation}` : `HTTP ${resp.status} (${latencyMs}ms)`,
  });
  checks.push({
    label: "Title Tag",
    status: !title ? "fail" : title.length >= 25 && title.length <= 70 ? "pass" : "warn",
    detail: title ? `${title.length} chars (ideal 30–65)` : "Missing <title>",
  });
  checks.push({
    label: "Meta Description",
    status: !metaDescription ? "fail" : metaDescription.length >= 65 && metaDescription.length <= 165 ? "pass" : "warn",
    detail: metaDescription ? `${metaDescription.length} chars (ideal 70–160)` : "Missing meta description",
  });
  checks.push({
    label: "Canonical URL",
    status: !canonical ? "fail" : canonical === expectedCanonical ? "pass" : "warn",
    detail: !canonical
      ? "Missing <link rel='canonical'>"
      : canonical === expectedCanonical
        ? "Self-referencing canonical matches"
        : `Points to ${canonical}`,
  });
  checks.push({
    label: "Indexability (Robots)",
    status: isNoindex ? "warn" : "pass",
    detail: effectiveRobots || "index, follow (default)",
  });
  checks.push({
    label: "Structured Data (JSON-LD)",
    status:
      jsonLdBlocks.length === 0
        ? "warn"
        : jsonLdBlocks.every((b) => b.valid)
          ? "pass"
          : "fail",
    detail:
      schemaTypes.length > 0
        ? `Valid: ${schemaTypes.join(", ")}`
        : jsonLdBlocks.length > 0
          ? "Invalid JSON-LD syntax detected"
          : "No JSON-LD schema found",
  });
  if (ogImageCheck) {
    checks.push({
      label: "OG Thumbnail Probe",
      status: ogImageCheck.ok ? "pass" : "fail",
      detail: ogImageCheck.ok
        ? `HTTP ${ogImageCheck.status} (${ogImageCheck.content_type || "image"}, ${ogImageCheck.latency_ms}ms)`
        : `Failed (${ogImageCheck.status || ogImageCheck.error})`,
    });
  }

  return {
    success: true,
    kind: "html",
    path: cleanPath,
    public_url: expectedCanonical,
    status: resp.status,
    latency_ms: latencyMs,
    redirect_location: redirectLocation,
    content_type: contentType,
    bytes: Buffer.byteLength(body, "utf8"),
    title,
    title_len: title.length,
    meta_description: metaDescription,
    meta_description_len: metaDescription.length,
    canonical,
    meta_robots: metaRobots || null,
    x_robots_tag: xRobotsTag,
    is_noindex: isNoindex,
    h1,
    h2_count: h2Count,
    og: {
      title: ogTitle,
      description: ogDescription,
      image: ogImage,
      type: ogType,
      twitter_card: twitterCard,
    },
    og_image_check: ogImageCheck,
    schema_types: schemaTypes,
    json_ld_count: jsonLdBlocks.length,
    json_ld_valid: jsonLdBlocks.every((b) => b.valid),
    checks,
  };
}

/* ---------------------------------------------------------
   3. SITEWIDE 12-ENDPOINT TECHNICAL CRAWL AUDIT SUITE
   --------------------------------------------------------- */
export async function runSitewideCrawlAudit() {
  const [sampleVidRes, sampleCreatorRes] = await Promise.all([
    pool.query(`
      SELECT v.message_id
      FROM videos v
      WHERE ${VIDEO_SAFE_SQL} AND LOWER(COALESCE(v.category, '')) != 'premium'
      ORDER BY v.views DESC NULLS LAST, v.created_at DESC
      LIMIT 1
    `),
    pool.query(`
      SELECT u.username
      FROM app_users u
      WHERE u.username IS NOT NULL AND TRIM(u.username) != ''
        AND COALESCE(u.is_banned, FALSE) = FALSE
        AND COALESCE(u.is_userbot, FALSE) = FALSE
        AND COALESCE(u.settings->>'private_profile', 'false') != 'true'
        AND (u.is_creator = TRUE OR u.is_managed = TRUE)
      ORDER BY u.is_verified DESC NULLS LAST, u.last_active_at DESC NULLS LAST
      LIMIT 1
    `),
  ]);

  const sampleMsgId = sampleVidRes.rows?.[0]?.message_id || null;
  const sampleUsername = sampleCreatorRes.rows?.[0]?.username || null;

  const targets = [
    { label: "Robots.txt", path: "/robots.txt", expectStatus: 200, expectIndexable: true },
    { label: "Sitemap Index", path: "/sitemap.xml", expectStatus: 200, expectIndexable: true },
    { label: "Pages Sitemap", path: "/sitemaps/pages.xml", expectStatus: 200, expectIndexable: true },
    { label: "Creators Sitemap", path: "/sitemaps/creators.xml", expectStatus: 200, expectIndexable: true },
    { label: "Videos Sitemap #1", path: "/sitemaps/videos-1.xml", expectStatus: 200, expectIndexable: true },
    { label: "Home SSR", path: "/", expectStatus: 200, expectIndexable: true, expectSchema: "WebSite" },
    { label: "Explore SSR", path: "/explore", expectStatus: 200, expectIndexable: true, expectSchema: "WebSite" },
    { label: "Category SSR (Knacks)", path: "/?cat=knacks", expectStatus: 200, expectIndexable: true },
    { label: "Premium Gate (Noindex)", path: "/?cat=premium", expectStatus: 200, expectNoindex: true },
    ...(sampleMsgId
      ? [{ label: "Sample Video SSR", path: `/v/${encodeURIComponent(sampleMsgId)}`, expectStatus: 200, expectIndexable: true, expectSchema: "VideoObject" }]
      : []),
    ...(sampleUsername
      ? [{ label: "Sample Creator SSR", path: `/@${encodeURIComponent(sampleUsername)}`, expectStatus: 200, expectIndexable: true, expectSchema: "ProfilePage" }]
      : []),
    { label: "404 Soft-404 Guard", path: "/v/__seo_nonexistent_probe_404__", expectStatus: 404, expectNoindex: true },
  ];

  const results = await Promise.all(
    targets.map(async (t) => {
      const r = await inspectLiveSeoUrl(t.path, { checkOgImage: Boolean(t.expectSchema === "VideoObject") });
      let passed = true;
      const issues = [];
      if (!r.success) {
        passed = false;
        issues.push(r.error || "Probe error");
      } else {
        if (r.status !== t.expectStatus) {
          passed = false;
          issues.push(`Expected HTTP ${t.expectStatus}, got ${r.status}`);
        }
        if (t.expectNoindex && !r.is_noindex) {
          passed = false;
          issues.push("Missing noindex directive");
        }
        if (t.expectIndexable && r.kind === "html" && r.is_noindex) {
          passed = false;
          issues.push("Unexpected noindex on public page");
        }
        if (t.expectSchema && !(r.schema_types || []).includes(t.expectSchema)) {
          passed = false;
          issues.push(`Missing ${t.expectSchema} JSON-LD`);
        }
        if (r.og_image_check && !r.og_image_check.ok) {
          passed = false;
          issues.push(`OG image HTTP ${r.og_image_check.status || "error"}`);
        }
      }
      return {
        label: t.label,
        path: t.path,
        passed,
        status: r.status || 0,
        latency_ms: r.latency_ms || 0,
        is_noindex: Boolean(r.is_noindex),
        canonical: r.canonical || null,
        schema_types: r.schema_types || [],
        url_count: r.url_count || r.sitemap_count || null,
        issues,
      };
    })
  );

  const passCount = results.filter((x) => x.passed).length;
  return {
    success: true,
    checked_at: new Date().toISOString(),
    total: results.length,
    passed: passCount,
    failed: results.length - passCount,
    pass_rate_pct: pct(passCount, results.length),
    results,
  };
}

/* ---------------------------------------------------------
   4. DIRECT ON-PAGE SEO REMEDIATION & AI ENRICHMENT
   --------------------------------------------------------- */
export async function updateVideoSeoFields(messageId, { caption, seo_description, search_phrase } = {}) {
  const cleanId = String(messageId || "").trim();
  if (!cleanId) throw new Error("message_id is required");

  const sets = [];
  const params = [];
  let idx = 1;

  if (caption !== undefined) {
    sets.push(`caption = $${idx++}`);
    params.push(String(caption).trim().slice(0, 500));
  }
  if (seo_description !== undefined) {
    sets.push(`seo_description = $${idx++}`);
    params.push(String(seo_description).trim().slice(0, 2000));
  }
  if (search_phrase !== undefined) {
    sets.push(`search_phrase = $${idx++}`);
    params.push(String(search_phrase).trim().slice(0, 200));
  }
  if (sets.length === 0) throw new Error("No SEO fields provided");

  params.push(cleanId);
  const { rows } = await pool.query(
    `UPDATE videos SET ${sets.join(", ")} WHERE message_id = $${idx}
     RETURNING id, message_id, category, caption, seo_description, search_phrase, views, duration`,
    params
  );
  if (!rows.length) throw new Error("Video not found");
  invalidateSeoOverviewCache();
  clearSeoCaches("sitemaps");
  return rows[0];
}

export async function aiExpandVideoSeo(messageId, { dryRun = false } = {}) {
  const cleanId = String(messageId || "").trim();
  if (!cleanId) throw new Error("message_id is required");

  const { rows } = await pool.query(
    `SELECT id, message_id, caption, category, seo_description, search_phrase, views, duration FROM videos WHERE message_id = $1 LIMIT 1`,
    [cleanId]
  );
  if (!rows.length) throw new Error("Video not found");
  const vid = rows[0];

  const { baseUrl, apiKey } = getEngineClientConfig();
  const res = await axios.post(
    `${baseUrl}/api/expand-caption`,
    { caption: vid.caption || "", category: vid.category || "baddies" },
    {
      headers: apiKey ? { "X-Watermark-Key": apiKey, "x-api-key": apiKey } : {},
      timeout: 22000,
    }
  );
  const rawDesc = String(res.data?.description || "").trim();
  const cleaned = sanitizeAiCaption(rawDesc);
  if (!cleaned || cleaned.length < 20 || isAiRefusal(cleaned)) {
    throw new Error("AI expansion returned empty or refused output; skipped saving.");
  }

  if (dryRun) {
    return {
      success: true,
      dry_run: true,
      proposed_seo_description: cleaned.slice(0, 2000),
      video: {
        ...vid,
        thumbnail_url: `/og-thumb/${encodeURIComponent(vid.message_id)}.jpg`,
        embed_url: `/embed/${encodeURIComponent(vid.message_id)}`,
      },
    };
  }

  const upd = await pool.query(
    `UPDATE videos SET seo_description = $1 WHERE message_id = $2
     RETURNING id, message_id, category, caption, seo_description, search_phrase, views, duration`,
    [cleaned.slice(0, 2000), cleanId]
  );
  invalidateSeoOverviewCache();
  clearSeoCaches("sitemaps");
  return { success: true, dry_run: false, video: upd.rows[0] };
}

export async function batchAiExpandMissingSeo(opts = {}) {
  const normalized =
    typeof opts === "number" ? { limit: opts, messageIds: [], dryRun: false } : opts || {};
  const dryRun = Boolean(normalized.dryRun);
  const explicitIds = Array.isArray(normalized.messageIds)
    ? Array.from(new Set(normalized.messageIds.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 25)
    : [];
  const limit = Math.max(1, Math.min(25, Number(normalized.limit || 10)));

  let rows = [];
  if (explicitIds.length > 0) {
    const q = await pool.query(
      `SELECT v.id, v.message_id, v.caption, v.category, v.seo_description, v.views, v.duration,
              COALESCE(au_id.username, au_tg.username, '') AS uploader_username
       FROM videos v
       LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
       LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
       WHERE v.message_id = ANY($1::text[])
       ORDER BY COALESCE(v.views, 0) DESC, v.created_at DESC`,
      [explicitIds]
    );
    rows = q.rows || [];
  } else {
    const q = await pool.query(
      `SELECT v.id, v.message_id, v.caption, v.category, v.seo_description, v.views, v.duration,
              COALESCE(au_id.username, au_tg.username, '') AS uploader_username
       FROM videos v
       LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
       LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
       WHERE ${VIDEO_SAFE_SQL}
         AND LOWER(COALESCE(v.category, '')) != 'premium'
         AND (v.seo_description IS NULL OR LENGTH(TRIM(v.seo_description)) < 20)
       ORDER BY COALESCE(v.views, 0) DESC, v.created_at DESC
       LIMIT $1`,
      [limit]
    );
    rows = q.rows || [];
  }

  if (!rows.length) {
    return { success: true, dry_run: dryRun, attempted: 0, enriched: 0, failed: 0, items: [] };
  }

  const { baseUrl, apiKey } = getEngineClientConfig();
  const items = [];
  let enriched = 0;
  let failed = 0;

  // Bounded concurrency of 3 so engine & OpenRouter stay smooth
  const chunkSize = 3;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (vid) => {
        const metaBase = {
          message_id: vid.message_id,
          category: vid.category,
          caption: vid.caption || "",
          views: Number(vid.views || 0),
          duration: vid.duration,
          uploader_username: vid.uploader_username || "",
          thumbnail_url: `/og-thumb/${encodeURIComponent(vid.message_id)}.jpg`,
          embed_url: `/embed/${encodeURIComponent(vid.message_id)}`,
          watch_url: `/v/${encodeURIComponent(vid.message_id)}`,
          current_seo_description: vid.seo_description || "",
        };
        try {
          const res = await axios.post(
            `${baseUrl}/api/expand-caption`,
            { caption: vid.caption || "", category: vid.category || "baddies" },
            {
              headers: apiKey ? { "X-Watermark-Key": apiKey, "x-api-key": apiKey } : {},
              timeout: 22000,
            }
          );
          const rawDesc = String(res.data?.description || "").trim();
          const cleaned = sanitizeAiCaption(rawDesc);
          if (!cleaned || cleaned.length < 20 || isAiRefusal(cleaned)) {
            failed += 1;
            items.push({ ...metaBase, ok: false, error: "Empty or refusal output" });
            return;
          }
          const finalDesc = cleaned.slice(0, 2000);
          if (!dryRun) {
            await pool.query(`UPDATE videos SET seo_description = $1 WHERE message_id = $2`, [
              finalDesc,
              vid.message_id,
            ]);
          }
          enriched += 1;
          items.push({
            ...metaBase,
            ok: true,
            proposed_seo_description: finalDesc,
            preview: finalDesc.slice(0, 140),
          });
        } catch (err) {
          failed += 1;
          items.push({ ...metaBase, ok: false, error: err.message });
        }
      })
    );
  }

  if (!dryRun && enriched > 0) {
    invalidateSeoOverviewCache();
    clearSeoCaches("sitemaps");
  }
  return {
    success: true,
    dry_run: dryRun,
    attempted: rows.length,
    enriched,
    failed,
    items,
  };
}

export async function batchSaveVideoSeo(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("items array is required");
  }
  const bounded = items.slice(0, 30);
  let saved = 0;
  let failed = 0;
  const results = [];

  for (const item of bounded) {
    const cleanId = String(item?.message_id || "").trim();
    const cleanDesc = String(item?.seo_description || "").trim().slice(0, 2000);
    if (!cleanId || cleanDesc.length < 10) {
      failed += 1;
      results.push({ message_id: cleanId || "unknown", ok: false, error: "Missing message_id or short description" });
      continue;
    }
    try {
      const sets = ["seo_description = $1"];
      const params = [cleanDesc];
      let pIdx = 2;
      if (item.caption !== undefined) {
        sets.push(`caption = $${pIdx++}`);
        params.push(String(item.caption).trim().slice(0, 500));
      }
      if (item.search_phrase !== undefined) {
        sets.push(`search_phrase = $${pIdx++}`);
        params.push(String(item.search_phrase).trim().slice(0, 200));
      }
      params.push(cleanId);
      const upd = await pool.query(
        `UPDATE videos SET ${sets.join(", ")} WHERE message_id = $${pIdx} RETURNING message_id`,
        params
      );
      if (upd.rows.length > 0) {
        saved += 1;
        results.push({ message_id: cleanId, ok: true });
      } else {
        failed += 1;
        results.push({ message_id: cleanId, ok: false, error: "Video not found" });
      }
    } catch (err) {
      failed += 1;
      results.push({ message_id: cleanId, ok: false, error: err.message });
    }
  }

  if (saved > 0) {
    invalidateSeoOverviewCache();
    clearSeoCaches("sitemaps");
  }
  return { success: true, saved, failed, results };
}

export {
  upsertSeoMetaOverride,
  deleteSeoMetaOverride,
  clearSeoCaches,
  resetBotTelemetry,
};
