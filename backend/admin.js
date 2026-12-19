/* =====================
   Backend: Admin Command Center
   File: backend/admin.js
===================== */
import express from "express";
import { authenticateToken } from "./auth.js"; 
import pool from "./db.js";
import { deleteMediaFromR2, toKycProxyUrl } from "./r2.js";
import { createNotification } from "./notifications.js";
import { syncTelegramCreatorProfile } from "./telegramCreatorSync.js";
import { purgeAvatarCache } from "./avatarCache.js";
import { getAdminDownloadsData } from "./downloadTracker.js";
import { getBehaviorExportRows } from "./behaviorAnalytics.js";
import { fetchEngagementAnalytics, fetchEngagementExportRows, ENGAGEMENT_SPECS } from "./adminEngagement.js";
import { STARS_PER_USD, creditUserStars, applyAutoFulfillAfterTopup } from "./stars.js";
import { getBankTransferSettings, saveBankTransferSettings } from "./paymentSettings.js";
import axios from "axios";
import {
  buildDelimitedExport,
  buildHtmlReport,
  buildNdjsonExport,
  buildXlsxWorkbookBuffer,
  maskEmailValue,
  maskIpValue
} from "./adminExport.js";
import { createAdminAiAuditRouter, getEngineClientConfig } from "./adminAiAudit.js";
import {
  fetchAdminSeoOverview,
  inspectLiveSeoUrl,
  runSitewideCrawlAudit,
  updateVideoSeoFields,
  aiExpandVideoSeo,
  batchAiExpandMissingSeo,
  batchSaveVideoSeo,
  upsertSeoMetaOverride,
  deleteSeoMetaOverride,
  clearSeoCaches,
  resetBotTelemetry,
  invalidateSeoOverviewCache,
} from "./adminSeo.js";
import { reconcilePendingCryptoTransactions, verifySingleCryptoTransactionById } from "./controllers/crypto.js";
import {
  fetchCreatorMonetizationReconciliation,
  executeCreatorMonetizationRemediation,
} from "./creatorMonetizationAudit.js";

const router = express.Router();

// Unified VIP definition: every active subscription (creator or platform) is VIP
const ACTIVE_VIP_SUB_EXISTS_SQL = (alias = "app_users") =>
  `EXISTS (SELECT 1 FROM creator_subscriptions cs_vip WHERE cs_vip.subscriber_id = ${alias}.id AND cs_vip.status = 'active' AND (cs_vip.expires_at IS NULL OR cs_vip.expires_at > NOW()))`;
const IS_VIP_USER_SQL = (alias = "app_users") =>
  `(COALESCE(${alias}.is_premium, false) = true OR ${ACTIVE_VIP_SUB_EXISTS_SQL(alias)})`;
const ACTIVE_VIP_SUBS_COUNT_SQL = (alias = "app_users") =>
  `(SELECT COUNT(*)::int FROM creator_subscriptions cs_cnt WHERE cs_cnt.subscriber_id = ${alias}.id AND cs_cnt.status = 'active' AND (cs_cnt.expires_at IS NULL OR cs_cnt.expires_at > NOW()))`;

// 🟢 1. THE BOUNCER: Admin-Only Middleware
export const isAdmin = async (req, res, next) => {
  try {
    const userQuery = await pool.query("SELECT role FROM app_users WHERE id = $1", [req.user.id]);
    if (userQuery.rows.length === 0 || userQuery.rows[0].role !== 'admin') {
      return res.status(403).json({ error: "Access Denied. Admins only." });
    }
    next();
  } catch (err) {
    res.status(500).json({ error: "Server error verifying admin status." });
  }
};

// Shared Export Time-Range Parser & Parameterized SQL Window Helper
function parseExportTimeRange(query = {}) {
  const rawRange = String(query.timeRange || query.timeframe || "all").trim().toLowerCase();
  const hasExplicitBounds = Boolean(
    (query.startDate && String(query.startDate).trim()) ||
    (query.endDate && String(query.endDate).trim())
  );

  const normalizeBound = (val, isEnd) => {
    if (!val) return null;
    const str = String(val).trim();
    if (!str) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const d = new Date(`${str}T${isEnd ? "23:59:59.999" : "00:00:00.000"}Z`);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  if (rawRange === "custom" || hasExplicitBounds) {
    let startD = normalizeBound(query.startDate, false);
    let endD = normalizeBound(query.endDate, true);
    if (!startD && !endD) {
      return { preset: "all", isBounded: false, startAt: null, endAt: null, label: "All Time", slug: "all" };
    }
    if (startD && endD && startD > endD) {
      const s = new Date(endD);
      s.setUTCHours(0, 0, 0, 0);
      const e = new Date(startD);
      e.setUTCHours(23, 59, 59, 999);
      startD = s;
      endD = e;
    }
    const startLabel = startD ? startD.toISOString().slice(0, 10) : "Origin";
    const endLabel = endD ? endD.toISOString().slice(0, 10) : "Now";
    return {
      preset: "custom",
      isBounded: true,
      startAt: startD ? startD.toISOString() : null,
      endAt: endD ? endD.toISOString() : null,
      label: `Custom (${startLabel} to ${endLabel})`,
      slug: `${startLabel}_to_${endLabel}`
    };
  }

  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const presets = {
    daily: { ms: dayMs, label: "Daily (Last 24h)", slug: "daily" },
    today: { ms: dayMs, label: "Daily (Last 24h)", slug: "daily" },
    "24h": { ms: dayMs, label: "Daily (Last 24h)", slug: "daily" },
    "1d": { ms: dayMs, label: "Daily (Last 24h)", slug: "daily" },
    weekly: { ms: 7 * dayMs, label: "Weekly (Last 7d)", slug: "weekly" },
    "7d": { ms: 7 * dayMs, label: "Weekly (Last 7d)", slug: "weekly" },
    "7": { ms: 7 * dayMs, label: "Weekly (Last 7d)", slug: "weekly" },
    "14d": { ms: 14 * dayMs, label: "Last 14 Days", slug: "14d" },
    "14": { ms: 14 * dayMs, label: "Last 14 Days", slug: "14d" },
    monthly: { ms: 30 * dayMs, label: "Monthly (Last 30d)", slug: "monthly" },
    "30d": { ms: 30 * dayMs, label: "Monthly (Last 30d)", slug: "monthly" },
    "30": { ms: 30 * dayMs, label: "Monthly (Last 30d)", slug: "monthly" },
    yearly: { ms: 365 * dayMs, label: "Yearly (Last 365d)", slug: "yearly" },
    "365d": { ms: 365 * dayMs, label: "Yearly (Last 365d)", slug: "yearly" },
    "1y": { ms: 365 * dayMs, label: "Yearly (Last 365d)", slug: "yearly" },
    year: { ms: 365 * dayMs, label: "Yearly (Last 365d)", slug: "yearly" },
    "365": { ms: 365 * dayMs, label: "Yearly (Last 365d)", slug: "yearly" }
  };

  const match = presets[rawRange];
  if (!match) {
    return { preset: "all", isBounded: false, startAt: null, endAt: null, label: "All Time", slug: "all" };
  }
  const startD = new Date(now.getTime() - match.ms);
  return {
    preset: match.slug,
    isBounded: true,
    startAt: startD.toISOString(),
    endAt: now.toISOString(),
    label: match.label,
    slug: match.slug
  };
}

function appendSqlTimeBounds(columnExpr, timeWindow, clauses, params) {
  if (!timeWindow || !timeWindow.isBounded) return;
  if (timeWindow.startAt) {
    params.push(timeWindow.startAt);
    clauses.push(`${columnExpr} >= $${params.length}::timestamptz::timestamp`);
  }
  if (timeWindow.endAt) {
    params.push(timeWindow.endAt);
    clauses.push(`${columnExpr} <= $${params.length}::timestamptz::timestamp`);
  }
}

async function fetchScopedOverviewData(timeWindow) {
  const endIso = timeWindow.endAt || new Date().toISOString();
  const startIso = timeWindow.startAt || new Date(new Date(endIso).getTime() - 30 * 86400000).toISOString();
  const spanDays = Math.max(0.5, (new Date(endIso).getTime() - new Date(startIso).getTime()) / 86400000);
  const bucket = spanDays <= 2 ? "hour" : spanDays <= 400 ? "day" : "month";
  const stepInterval = bucket === "hour" ? "1 hour" : bucket === "day" ? "1 day" : "1 month";
  const dateFmt = bucket === "hour" ? "YYYY-MM-DD HH24:00" : bucket === "day" ? "YYYY-MM-DD" : "YYYY-MM";
  const labelFmt = bucket === "hour" ? "Mon DD HH24:00" : bucket === "day" ? (spanDays > 90 ? "Mon DD, YY" : "Mon DD") : "Mon YYYY";

  const makeFilter = (col) => {
    const clauses = [];
    const params = [];
    appendSqlTimeBounds(col, timeWindow, clauses, params);
    return {
      where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "",
      and: clauses.length ? `AND ${clauses.join(" AND ")}` : "",
      params
    };
  };

  const fUsers = makeFilter("created_at");
  const fUserbots = makeFilter("created_at");
  const fVideos = makeFilter("created_at");
  const fTx = makeFilter("created_at");
  const fSubs = makeFilter("created_at");
  const fDownloads = makeFilter("downloaded_at");
  const fLikes = makeFilter("created_at");
  const fComments = makeFilter("created_at");
  const fSaves = makeFilter("created_at");
  const fFollows = makeFilter("created_at");
  const fStories = makeFilter("created_at");
  const fStoryViews = makeFilter("viewed_at");
  const fReports = makeFilter("created_at");

  const [
    usersRes,
    creatorsRes,
    userbotsSummaryRes,
    videosRes,
    engagementRes,
    storiesRes,
    reportsRes,
    txRes,
    subsRes,
    catsRes,
    storageRes,
    timeSeriesRes,
    topCreatorsRes
  ] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_users,
        COUNT(*) FILTER (WHERE ${IS_VIP_USER_SQL("app_users")})::int AS premium_users
      FROM app_users
      ${fUsers.where}
    `, fUsers.params),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE (is_creator = true OR is_managed = true) AND COALESCE(is_userbot, false) = false)::int AS total_creators,
        COUNT(*) FILTER (WHERE is_managed = true AND COALESCE(is_userbot, false) = false)::int AS managed_creators,
        COUNT(*) FILTER (WHERE (is_creator = true OR is_managed = true) AND (is_managed IS FALSE OR is_managed IS NULL) AND COALESCE(is_userbot, false) = false)::int AS web_creators
      FROM app_users
      ${fUsers.where}
    `, fUsers.params),
    (() => {
      const ubParams = [];
      const uClauses = [];
      const vClauses = [];
      const lClauses = [];
      const cClauses = [];
      const rClauses = [];
      const sClauses = [];
      const fClauses = [];
      appendSqlTimeBounds("created_at", timeWindow, uClauses, ubParams);
      const uAnd = uClauses.length ? `AND ${uClauses.join(" AND ")}` : "";
      appendSqlTimeBounds("v.created_at", timeWindow, vClauses, []);
      appendSqlTimeBounds("l.created_at", timeWindow, lClauses, []);
      appendSqlTimeBounds("c.created_at", timeWindow, cClauses, []);
      appendSqlTimeBounds("rp.created_at", timeWindow, rClauses, []);
      appendSqlTimeBounds("s.created_at", timeWindow, sClauses, []);
      appendSqlTimeBounds("cf.created_at", timeWindow, fClauses, []);
      // Note: rebuild with unified parameter indices for v/l/c/rp/s/cf reusing ubParams ($1/$2)
      const sharedAnd = (colExpr) => {
        if (!timeWindow?.isBounded) return "";
        const parts = [];
        if (timeWindow.startAt) parts.push(`${colExpr} >= $1::timestamptz::timestamp`);
        if (timeWindow.endAt) {
          const endIdx = timeWindow.startAt ? 2 : 1;
          parts.push(`${colExpr} <= $${endIdx}::timestamptz::timestamp`);
        }
        return parts.length ? `AND ${parts.join(" AND ")}` : "";
      };
      return pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true ${uAnd}) AS total_userbots,
          (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true AND COALESCE(is_banned, false) = false ${uAnd}) AS active_userbots,
          (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, false) = true ${sharedAnd("v.created_at")}) AS userbot_posts,
          (SELECT COUNT(*)::int FROM likes l JOIN app_users u ON l.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true ${sharedAnd("l.created_at")}) +
          (SELECT COUNT(*)::int FROM comments c JOIN app_users u ON c.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true ${sharedAnd("c.created_at")}) +
          (SELECT COUNT(*)::int FROM reposts rp JOIN app_users u ON rp.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true ${sharedAnd("rp.created_at")}) +
          (SELECT COUNT(*)::int FROM saves s JOIN app_users u ON s.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true ${sharedAnd("s.created_at")}) +
          (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE COALESCE(u.is_userbot, false) = true ${sharedAnd("cf.created_at")}) AS userbot_engagements
      `, ubParams);
    })(),
    pool.query(`
      SELECT COUNT(*)::int AS total_videos, COALESCE(SUM(views), 0)::bigint AS total_views
      FROM videos
      ${fVideos.where}
    `, fVideos.params),
    Promise.all([
      pool.query(`SELECT COUNT(*)::int AS c FROM likes ${fLikes.where}`, fLikes.params),
      pool.query(`SELECT COUNT(*)::int AS c FROM comments ${fComments.where}`, fComments.params),
      pool.query(`SELECT COUNT(*)::int AS c FROM saves ${fSaves.where}`, fSaves.params),
      pool.query(`SELECT COUNT(*)::int AS c FROM creator_follows ${fFollows.where}`, fFollows.params),
      pool.query(`SELECT COUNT(*)::int AS c FROM video_downloads ${fDownloads.where}`, fDownloads.params)
    ]),
    Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total_stories,
          COUNT(*) FILTER (WHERE expires_at > NOW() AND is_active = true)::int AS active_stories,
          COUNT(DISTINCT creator_id) FILTER (WHERE expires_at > NOW() AND is_active = true)::int AS active_creators
        FROM creator_stories
        ${fStories.where}
      `, fStories.params),
      pool.query(`SELECT COUNT(*)::int AS period_story_views FROM creator_story_views ${fStoryViews.where}`, fStoryViews.params)
    ]),
    pool.query(`
      SELECT
        COUNT(*)::int AS period_reports,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_reports,
        (SELECT COUNT(*)::int FROM creator_kyc_requests WHERE status = 'pending') AS pending_kyc,
        (SELECT COUNT(*)::int FROM user_issue_groups WHERE status = 'open') AS open_issues,
        (SELECT COUNT(*)::int FROM user_feedback_tickets WHERE status IN ('open', 'in_progress')) AS open_tickets
      FROM video_reports
      ${fReports.where}
    `, fReports.params),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'APPROVED' AND expected_amount < 1000)::int AS approved_usd_count,
        COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount < 1000), 0)::float AS approved_usd,
        COUNT(*) FILTER (WHERE status = 'APPROVED' AND expected_amount >= 1000)::int AS approved_ngn_count,
        COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount >= 1000), 0)::float AS approved_ngn,
        COUNT(*) FILTER (WHERE (status = 'PENDING' OR status = 'WAITING') AND expected_amount < 1000)::int AS pending_usd_count,
        COALESCE(SUM(expected_amount) FILTER (WHERE (status = 'PENDING' OR status = 'WAITING') AND expected_amount < 1000), 0)::float AS pending_usd,
        COUNT(*) FILTER (WHERE (status = 'PENDING' OR status = 'WAITING') AND expected_amount >= 1000)::int AS pending_ngn_count,
        COALESCE(SUM(expected_amount) FILTER (WHERE (status = 'PENDING' OR status = 'WAITING') AND expected_amount >= 1000), 0)::float AS pending_ngn
      FROM transactions
      ${fTx.where}
    `, fTx.params),
    pool.query(`SELECT COUNT(*)::int AS c FROM creator_subscriptions WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) ${fSubs.and}`, fSubs.params),
    pool.query(`
      SELECT category, COUNT(*)::int AS count, COALESCE(SUM(views), 0)::bigint AS views
      FROM videos
      ${fVideos.where}
      GROUP BY category
      ORDER BY count DESC
    `, fVideos.params),
    pool.query(`
      SELECT
        CASE
          WHEN cloudflare_id LIKE 'r2:%' THEN 'r2'
          WHEN cloudflare_id IS NOT NULL AND cloudflare_id != 'none' THEN 'stream'
          ELSE 'telegram'
        END AS storage_type,
        COUNT(*)::int AS count
      FROM videos
      ${fVideos.where}
      GROUP BY 1
    `, fVideos.params),
    pool.query(`
      WITH buckets AS (
        SELECT generate_series(
          DATE_TRUNC('${bucket}', $1::timestamptz::timestamp),
          DATE_TRUNC('${bucket}', $2::timestamptz::timestamp),
          '${stepInterval}'::interval
        ) AS b
      ),
      u AS (
        SELECT DATE_TRUNC('${bucket}', created_at) AS b, COUNT(*)::int AS signups
        FROM app_users
        WHERE created_at >= $1::timestamptz::timestamp AND created_at <= $2::timestamptz::timestamp
        GROUP BY 1
      ),
      v AS (
        SELECT DATE_TRUNC('${bucket}', created_at) AS b, COUNT(*)::int AS uploads
        FROM videos
        WHERE created_at >= $1::timestamptz::timestamp AND created_at <= $2::timestamptz::timestamp
        GROUP BY 1
      ),
      t AS (
        SELECT DATE_TRUNC('${bucket}', created_at) AS b,
               COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved_tx,
               COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount < 1000), 0)::float AS usd_rev,
               COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount >= 1000), 0)::float AS ngn_rev
        FROM transactions
        WHERE created_at >= $1::timestamptz::timestamp AND created_at <= $2::timestamptz::timestamp
        GROUP BY 1
      ),
      s AS (
        SELECT DATE_TRUNC('${bucket}', created_at) AS b, COUNT(*)::int AS stories_count
        FROM creator_stories
        WHERE created_at >= $1::timestamptz::timestamp AND created_at <= $2::timestamptz::timestamp
        GROUP BY 1
      )
      SELECT
        TO_CHAR(buckets.b, '${dateFmt}') AS date,
        TO_CHAR(buckets.b, '${labelFmt}') AS label,
        COALESCE(u.signups, 0)::int AS signups,
        COALESCE(v.uploads, 0)::int AS uploads,
        COALESCE(t.approved_tx, 0)::int AS approved_tx,
        COALESCE(t.usd_rev, 0)::float AS usd_rev,
        COALESCE(t.ngn_rev, 0)::float AS ngn_rev,
        COALESCE(s.stories_count, 0)::int AS stories
      FROM buckets
      LEFT JOIN u ON buckets.b = u.b
      LEFT JOIN v ON buckets.b = v.b
      LEFT JOIN t ON buckets.b = t.b
      LEFT JOIN s ON buckets.b = s.b
      ORDER BY buckets.b ASC
    `, [startIso, endIso]),
    (() => {
      const topParams = [];
      const vTcClauses = [];
      const sTcClauses = [];
      const fTcClauses = [];
      appendSqlTimeBounds("created_at", timeWindow, vTcClauses, topParams);
      const vAnd = vTcClauses.length ? `AND ${vTcClauses.join(" AND ")}` : "";
      appendSqlTimeBounds("created_at", timeWindow, sTcClauses, topParams);
      const sAnd = sTcClauses.length ? `AND ${sTcClauses.join(" AND ")}` : "";
      appendSqlTimeBounds("created_at", timeWindow, fTcClauses, topParams);
      const fWhere = fTcClauses.length ? `WHERE ${fTcClauses.join(" AND ")}` : "";

      return pool.query(`
        WITH target_creators AS (
          SELECT u.id, u.username, u.display_name, u.avatar_url, u.creator_category, u.is_verified, u.is_managed, u.telegram_user_id
          FROM app_users u
          WHERE (u.is_creator = true OR u.is_managed = true) AND COALESCE(u.is_userbot, false) = false
        ),
        creator_ref_ids AS (
          SELECT id AS creator_id, id::bigint AS ref_id FROM target_creators
          UNION
          SELECT id AS creator_id, telegram_user_id AS ref_id FROM target_creators WHERE telegram_user_id IS NOT NULL
        ),
        video_agg AS (
          SELECT uploader_id, COALESCE(SUM(views), 0)::bigint AS views_sum, COUNT(*)::int AS posts_cnt
          FROM videos
          WHERE uploader_id IS NOT NULL ${vAnd}
          GROUP BY uploader_id
        ),
        creator_videos AS (
          SELECT cr.creator_id, COALESCE(SUM(va.views_sum), 0)::bigint AS total_views, COALESCE(SUM(va.posts_cnt), 0)::int AS total_posts
          FROM creator_ref_ids cr
          JOIN video_agg va ON va.uploader_id = cr.ref_id
          GROUP BY cr.creator_id
        ),
        sub_agg AS (
          SELECT creator_id AS ref_id, COUNT(*)::int AS cnt
          FROM creator_subscriptions
          WHERE status = 'active' AND creator_id IS NOT NULL ${sAnd}
          GROUP BY creator_id
        ),
        creator_subs AS (
          SELECT cr.creator_id, COALESCE(SUM(sa.cnt), 0)::int AS active_subs
          FROM creator_ref_ids cr
          JOIN sub_agg sa ON sa.ref_id = cr.ref_id
          GROUP BY cr.creator_id
        ),
        creator_follows_agg AS (
          SELECT creator_id, COUNT(*)::int AS followers_count
          FROM creator_follows
          ${fWhere}
          GROUP BY creator_id
        )
        SELECT
          tc.id, tc.username, COALESCE(tc.display_name, tc.username) AS display_name,
          tc.avatar_url, COALESCE(tc.creator_category, 'Creator') AS creator_category,
          COALESCE(tc.is_verified, false) AS is_verified, COALESCE(tc.is_managed, false) AS is_managed,
          COALESCE(cv.total_views, 0)::bigint AS total_views,
          COALESCE(cv.total_posts, 0)::int AS total_posts,
          COALESCE(cs.active_subs, 0)::int AS active_subs,
          COALESCE(cfa.followers_count, 0)::int AS followers_count
        FROM target_creators tc
        LEFT JOIN creator_videos cv ON cv.creator_id = tc.id
        LEFT JOIN creator_subs cs ON cs.creator_id = tc.id
        LEFT JOIN creator_follows_agg cfa ON cfa.creator_id = tc.id
        WHERE COALESCE(cv.total_posts, 0) > 0 OR COALESCE(cs.active_subs, 0) > 0 OR COALESCE(cfa.followers_count, 0) > 0
        ORDER BY total_views DESC, total_posts DESC
        LIMIT 15
      `, topParams);
    })()
  ]);

  const storageMap = { r2: 0, stream: 0, telegram: 0 };
  for (const r of storageRes.rows) {
    storageMap[r.storage_type] = Number(r.count || 0);
  }
  const uRow = usersRes.rows[0] || {};
  const cRow = creatorsRes.rows[0] || {};
  const ubRow = userbotsSummaryRes.rows[0] || {};
  const vRow = videosRes.rows[0] || {};
  const [likesR, commentsR, savesR, followsR, dlR] = engagementRes;
  const [stMetaR, stViewsR] = storiesRes;
  const stInfo = stMetaR.rows[0] || {};
  const rpInfo = reportsRes.rows[0] || {};
  const txRow = txRes.rows[0] || {};

  return {
    overview: {
      total_users: Number(uRow.total_users || 0),
      premium_users: Number(uRow.premium_users || 0),
      total_creators: Number(cRow.total_creators || 0),
      managed_creators: Number(cRow.managed_creators || 0),
      web_creators: Number(cRow.web_creators || 0),
      total_userbots: Number(ubRow.total_userbots || 0),
      active_userbots: Number(ubRow.active_userbots || 0),
      userbot_posts_total: Number(ubRow.userbot_posts || 0),
      userbot_engagements_total: Number(ubRow.userbot_engagements || 0),
      total_videos: Number(vRow.total_videos || 0),
      total_views: Number(vRow.total_views || 0),
      total_downloads: Number(dlR.rows[0]?.c || 0),
      today_downloads: Number(dlR.rows[0]?.c || 0),
      total_likes: Number(likesR.rows[0]?.c || 0),
      total_comments: Number(commentsR.rows[0]?.c || 0),
      total_saves: Number(savesR.rows[0]?.c || 0),
      total_follows: Number(followsR.rows[0]?.c || 0),
      total_stories: Number(stInfo.total_stories || 0),
      active_stories: Number(stInfo.active_stories || 0),
      active_story_creators: Number(stInfo.active_creators || 0),
      period_story_views: Number(stViewsR.rows[0]?.period_story_views || 0),
      pending_reports: Number(rpInfo.pending_reports || 0),
      pending_kyc: Number(rpInfo.pending_kyc || 0),
      open_issues: Number(rpInfo.open_issues || 0),
      open_tickets: Number(rpInfo.open_tickets || 0),
      open_diagnostics: Number(rpInfo.open_issues || 0) + Number(rpInfo.open_tickets || 0),
      period_reports: Number(rpInfo.period_reports || 0)
    },
    financials: {
      approved_usd: Number(txRow.approved_usd || 0),
      approved_usd_count: Number(txRow.approved_usd_count || 0),
      approved_ngn: Number(txRow.approved_ngn || 0),
      approved_ngn_count: Number(txRow.approved_ngn_count || 0),
      pending_crypto_usd: Number(txRow.pending_usd || 0),
      pending_crypto_count: Number(txRow.pending_usd_count || 0),
      pending_bank_ngn: Number(txRow.pending_ngn || 0),
      pending_bank_count: Number(txRow.pending_ngn_count || 0),
      active_subscriptions: Number(subsRes.rows[0]?.c || 0)
    },
    categories: catsRes.rows.map(c => ({
      category: c.category || "uncategorized",
      count: Number(c.count || 0),
      views: Number(c.views || 0)
    })),
    storage: storageMap,
    time_series: timeSeriesRes.rows,
    top_creators: topCreatorsRes.rows,
    periodBucket: bucket
  };
}

// Shared Query Builders & Snapshot Fetchers (reused by both API routes & Enterprise Export)
async function fetchAdminStatsData() {
  const [
    usersRes,
    premiumRes,
    creatorsCountRes,
    userbotsCountRes,
    videosRes,
    engagementRes,
    storiesRes,
    reportsRes,
    txUSDApprovedRes,
    txNGNApprovedRes,
    txUSDPendingRes,
    txNGNPendingRes,
    subsRes,
    catsRes,
    storageRes,
    timeSeriesRes,
    topCreatorsRes
  ] = await Promise.all([
    pool.query("SELECT COUNT(*) FROM app_users"),
    pool.query(`SELECT COUNT(*) FROM app_users WHERE ${IS_VIP_USER_SQL("app_users")}`),
    pool.query(`
      SELECT 
        COUNT(*) FILTER (WHERE (is_creator = true OR is_managed = true) AND COALESCE(is_userbot, false) = false) as total_creators,
        COUNT(*) FILTER (WHERE is_managed = true AND COALESCE(is_userbot, false) = false) as managed_creators,
        COUNT(*) FILTER (WHERE (is_creator = true OR is_managed = true) AND (is_managed IS FALSE OR is_managed IS NULL) AND COALESCE(is_userbot, false) = false) as web_creators
      FROM app_users
    `),
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true) AS total_userbots,
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true AND COALESCE(is_banned, false) = false) AS active_userbots,
        (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS userbot_posts_total,
        (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND v.created_at >= NOW() - INTERVAL '24 hours') AS userbot_posts_24h,
        (SELECT COUNT(*)::int FROM likes l JOIN app_users u ON l.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND l.created_at >= NOW() - INTERVAL '24 hours') +
        (SELECT COUNT(*)::int FROM comments c JOIN app_users u ON c.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND c.created_at >= NOW() - INTERVAL '24 hours') +
        (SELECT COUNT(*)::int FROM reposts rp JOIN app_users u ON rp.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND rp.created_at >= NOW() - INTERVAL '24 hours') +
        (SELECT COUNT(*)::int FROM saves s JOIN app_users u ON s.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND s.created_at >= NOW() - INTERVAL '24 hours') +
        (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND cf.created_at >= NOW() - INTERVAL '24 hours') AS userbot_engagements_24h
    `),
    pool.query("SELECT COUNT(*) as total_videos, COALESCE(SUM(views), 0)::bigint as total_views FROM videos"),
    pool.query(`
      SELECT 
        (SELECT COUNT(*) FROM likes) as likes,
        (SELECT COUNT(*) FROM likes WHERE created_at >= NOW() - INTERVAL '24 hours') as likes_24h,
        (SELECT COUNT(*) FROM comments) as comments,
        (SELECT COUNT(*) FROM comments WHERE created_at >= NOW() - INTERVAL '24 hours') as comments_24h,
        (SELECT COUNT(*) FROM saves) as saves,
        (SELECT COUNT(*) FROM saves WHERE created_at >= NOW() - INTERVAL '24 hours') as saves_24h,
        (SELECT COUNT(*) FROM creator_follows) as follows,
        (SELECT COUNT(*) FROM creator_follows WHERE created_at >= NOW() - INTERVAL '24 hours') as follows_24h,
        (SELECT COUNT(*) FROM video_downloads) as downloads,
        (SELECT COUNT(*) FROM video_downloads WHERE downloaded_at >= NOW() - INTERVAL '24 hours') as today_downloads
    `),
    pool.query(`
      SELECT 
        COUNT(*) as total_stories,
        COUNT(*) FILTER (WHERE expires_at > NOW() AND is_active = true) as active_stories,
        COUNT(DISTINCT creator_id) FILTER (WHERE expires_at > NOW() AND is_active = true) as active_creators
      FROM creator_stories
    `),
    pool.query(`
      SELECT
        COUNT(*)::int AS count,
        (SELECT COUNT(*)::int FROM creator_kyc_requests WHERE status = 'pending') AS pending_kyc
      FROM video_reports WHERE status = 'pending'
    `),
    pool.query("SELECT COUNT(*), COALESCE(SUM(expected_amount), 0)::float as sum FROM transactions WHERE status = 'APPROVED' AND expected_amount < 1000"),
    pool.query("SELECT COUNT(*), COALESCE(SUM(expected_amount), 0)::float as sum FROM transactions WHERE status = 'APPROVED' AND expected_amount >= 1000"),
    pool.query("SELECT COUNT(*), COALESCE(SUM(expected_amount), 0)::float as sum FROM transactions WHERE (status = 'PENDING' OR status = 'WAITING') AND expected_amount < 1000"),
    pool.query("SELECT COUNT(*), COALESCE(SUM(expected_amount), 0)::float as sum FROM transactions WHERE (status = 'PENDING' OR status = 'WAITING') AND expected_amount >= 1000"),
    pool.query("SELECT COUNT(*) FROM creator_subscriptions WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW())"),
    pool.query("SELECT category, COUNT(*) as count, COALESCE(SUM(views), 0)::bigint as views FROM videos GROUP BY category ORDER BY count DESC"),
    pool.query(`
      SELECT 
        CASE 
          WHEN cloudflare_id LIKE 'r2:%' THEN 'r2' 
          WHEN cloudflare_id IS NOT NULL AND cloudflare_id != 'none' THEN 'stream' 
          ELSE 'telegram' 
        END as storage_type, 
        COUNT(*) 
      FROM videos 
      GROUP BY 1
    `),
    pool.query(`
      WITH days AS (
        SELECT generate_series(
          DATE_TRUNC('day', NOW() - INTERVAL '29 days'),
          DATE_TRUNC('day', NOW()),
          '1 day'::interval
        )::date AS day
      ),
      u AS (
        SELECT DATE(created_at) as day, COUNT(*) as signups 
        FROM app_users 
        WHERE created_at >= NOW() - INTERVAL '30 days' 
        GROUP BY 1
      ),
      v AS (
        SELECT DATE(created_at) as day, COUNT(*) as uploads 
        FROM videos 
        WHERE created_at >= NOW() - INTERVAL '30 days' 
        GROUP BY 1
      ),
      t AS (
        SELECT DATE(created_at) as day, 
               COUNT(*) FILTER (WHERE status = 'APPROVED') as approved_tx,
               COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount < 1000), 0) as usd_rev,
               COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount >= 1000), 0) as ngn_rev
        FROM transactions 
        WHERE created_at >= NOW() - INTERVAL '30 days' 
        GROUP BY 1
      ),
      s AS (
        SELECT DATE(created_at) as day, COUNT(*) as stories_count
        FROM creator_stories 
        WHERE created_at >= NOW() - INTERVAL '30 days' 
        GROUP BY 1
      )
      SELECT 
        TO_CHAR(d.day, 'YYYY-MM-DD') as date,
        TO_CHAR(d.day, 'Mon DD') as label,
        COALESCE(u.signups, 0)::int as signups,
        COALESCE(v.uploads, 0)::int as uploads,
        COALESCE(t.approved_tx, 0)::int as approved_tx,
        COALESCE(t.usd_rev, 0)::float as usd_rev,
        COALESCE(t.ngn_rev, 0)::float as ngn_rev,
        COALESCE(s.stories_count, 0)::int as stories
      FROM days d
      LEFT JOIN u ON d.day = u.day
      LEFT JOIN v ON d.day = v.day
      LEFT JOIN t ON d.day = t.day
      LEFT JOIN s ON d.day = s.day
      ORDER BY d.day ASC
    `),
    pool.query(`
      WITH target_creators AS (
        SELECT u.id, u.username, u.display_name, u.avatar_url, u.creator_category, u.is_verified, u.is_managed, u.telegram_user_id
        FROM app_users u
        WHERE (u.is_creator = true OR u.is_managed = true) AND COALESCE(u.is_userbot, false) = false
      ),
      creator_ref_ids AS (
        SELECT id AS creator_id, id::bigint AS ref_id FROM target_creators
        UNION
        SELECT id AS creator_id, telegram_user_id AS ref_id FROM target_creators WHERE telegram_user_id IS NOT NULL
      ),
      video_agg AS (
        SELECT uploader_id, COALESCE(SUM(views), 0)::bigint AS views_sum, COUNT(*)::int AS posts_cnt
        FROM videos
        WHERE uploader_id IS NOT NULL
        GROUP BY uploader_id
      ),
      creator_videos AS (
        SELECT cr.creator_id, COALESCE(SUM(va.views_sum), 0)::bigint AS total_views, COALESCE(SUM(va.posts_cnt), 0)::int AS total_posts
        FROM creator_ref_ids cr
        JOIN video_agg va ON va.uploader_id = cr.ref_id
        GROUP BY cr.creator_id
      ),
      sub_agg AS (
        SELECT creator_id AS ref_id, COUNT(*)::int AS cnt
        FROM creator_subscriptions
        WHERE status = 'active' AND creator_id IS NOT NULL
        GROUP BY creator_id
      ),
      creator_subs AS (
        SELECT cr.creator_id, COALESCE(SUM(sa.cnt), 0)::int AS active_subs
        FROM creator_ref_ids cr
        JOIN sub_agg sa ON sa.ref_id = cr.ref_id
        GROUP BY cr.creator_id
      ),
      creator_follows_agg AS (
        SELECT creator_id, COUNT(*)::int AS followers_count
        FROM creator_follows
        GROUP BY creator_id
      )
      SELECT 
        tc.id, 
        tc.username, 
        COALESCE(tc.display_name, tc.username) as display_name,
        tc.avatar_url,
        COALESCE(tc.creator_category, 'Creator') as creator_category,
        COALESCE(tc.is_verified, false) as is_verified,
        COALESCE(tc.is_managed, false) as is_managed,
        COALESCE(cv.total_views, 0)::bigint as total_views,
        COALESCE(cv.total_posts, 0)::int as total_posts,
        COALESCE(cs.active_subs, 0)::int as active_subs,
        COALESCE(cfa.followers_count, 0)::int as followers_count
      FROM target_creators tc
      LEFT JOIN creator_videos cv ON cv.creator_id = tc.id
      LEFT JOIN creator_subs cs ON cs.creator_id = tc.id
      LEFT JOIN creator_follows_agg cfa ON cfa.creator_id = tc.id
      ORDER BY total_views DESC
      LIMIT 8
    `)
  ]);

  const totalUsers = parseInt(usersRes.rows[0].count);
  const premiumUsers = parseInt(premiumRes.rows[0].count);
  const creatorsInfo = creatorsCountRes.rows[0];
  const userbotsInfo = userbotsCountRes.rows[0] || {};
  const videosInfo = videosRes.rows[0];
  const engagementInfo = engagementRes.rows[0];
  const storiesInfo = storiesRes.rows[0];
  const pendingReportsCount = parseInt(reportsRes.rows[0].count || 0);
  const pendingKycCount = parseInt(reportsRes.rows[0].pending_kyc || 0);

  const approvedUsd = parseFloat(txUSDApprovedRes.rows[0].sum || 0);
  const approvedUsdCount = parseInt(txUSDApprovedRes.rows[0].count);
  const approvedNgn = parseFloat(txNGNApprovedRes.rows[0].sum || 0);
  const approvedNgnCount = parseInt(txNGNApprovedRes.rows[0].count);

  const pendingUsd = parseFloat(txUSDPendingRes.rows[0].sum || 0);
  const pendingUsdCount = parseInt(txUSDPendingRes.rows[0].count);
  const pendingNgn = parseFloat(txNGNPendingRes.rows[0].sum || 0);
  const pendingNgnCount = parseInt(txNGNPendingRes.rows[0].count);

  const activeSubsCount = parseInt(subsRes.rows[0].count);

  const storageMap = { r2: 0, stream: 0, telegram: 0 };
  for (const r of storageRes.rows) {
    storageMap[r.storage_type] = parseInt(r.count);
  }

  return {
    total_users: totalUsers,
    premium_users: premiumUsers,
    total_revenue_usd: approvedUsd.toFixed(2),
    pending_crypto_orders: pendingUsdCount,
    overview: {
      total_users: totalUsers,
      premium_users: premiumUsers,
      total_creators: parseInt(creatorsInfo.total_creators || 0),
      managed_creators: parseInt(creatorsInfo.managed_creators || 0),
      web_creators: parseInt(creatorsInfo.web_creators || 0),
      total_userbots: parseInt(userbotsInfo.total_userbots || 0),
      active_userbots: parseInt(userbotsInfo.active_userbots || 0),
      userbot_posts_total: parseInt(userbotsInfo.userbot_posts_total || 0),
      userbot_posts_24h: parseInt(userbotsInfo.userbot_posts_24h || 0),
      userbot_engagements_24h: parseInt(userbotsInfo.userbot_engagements_24h || 0),
      total_videos: parseInt(videosInfo.total_videos || 0),
      total_views: parseInt(videosInfo.total_views || 0),
      total_downloads: parseInt(engagementInfo.downloads || 0),
      today_downloads: parseInt(engagementInfo.today_downloads || 0),
      total_likes: parseInt(engagementInfo.likes || 0),
      likes_24h: parseInt(engagementInfo.likes_24h || 0),
      total_comments: parseInt(engagementInfo.comments || 0),
      comments_24h: parseInt(engagementInfo.comments_24h || 0),
      total_saves: parseInt(engagementInfo.saves || 0),
      saves_24h: parseInt(engagementInfo.saves_24h || 0),
      total_follows: parseInt(engagementInfo.follows || 0),
      follows_24h: parseInt(engagementInfo.follows_24h || 0),
      total_stories: parseInt(storiesInfo.total_stories || 0),
      active_stories: parseInt(storiesInfo.active_stories || 0),
      active_story_creators: parseInt(storiesInfo.active_creators || 0),
      pending_reports: pendingReportsCount,
      pending_kyc: pendingKycCount
    },
    financials: {
      approved_usd: approvedUsd,
      approved_usd_count: approvedUsdCount,
      approved_ngn: approvedNgn,
      approved_ngn_count: approvedNgnCount,
      pending_crypto_usd: pendingUsd,
      pending_crypto_count: pendingUsdCount,
      pending_bank_ngn: pendingNgn,
      pending_bank_count: pendingNgnCount,
      active_subscriptions: activeSubsCount
    },
    categories: catsRes.rows.map(c => ({
      category: c.category || "uncategorized",
      count: parseInt(c.count || 0),
      views: parseInt(c.views || 0)
    })),
    storage: storageMap,
    time_series: timeSeriesRes.rows,
    top_creators: topCreatorsRes.rows
  };
}

function buildUsersWhere({ search, tier, role, accountType = 'all', timeWindow = null }) {
  const whereClauses = [];
  const params = [];

  if (search) {
    params.push(`%${search}%`);
    whereClauses.push(`(username ILIKE $${params.length} OR email ILIKE $${params.length} OR display_name ILIKE $${params.length})`);
  }
  if (tier === 'premium') {
    whereClauses.push(IS_VIP_USER_SQL('app_users'));
  } else if (tier === 'free') {
    whereClauses.push(`NOT ${IS_VIP_USER_SQL('app_users')}`);
  }
  if (role && role !== 'all') {
    params.push(role);
    whereClauses.push(`role = $${params.length}`);
  }
  if (accountType === 'userbot') {
    whereClauses.push(`COALESCE(is_userbot, false) = true`);
  } else if (accountType === 'creator') {
    whereClauses.push(`(is_creator = true OR is_managed = true) AND COALESCE(is_userbot, false) = false`);
  } else if (accountType === 'admin') {
    whereClauses.push(`role = 'admin'`);
  } else if (accountType === 'organic') {
    whereClauses.push(`COALESCE(is_userbot, false) = false AND COALESCE(is_creator, false) = false AND COALESCE(is_managed, false) = false AND COALESCE(role, 'user') != 'admin'`);
  }
  appendSqlTimeBounds('created_at', timeWindow, whereClauses, params);
  return {
    whereSql: whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    params
  };
}

function buildTransactionsWhere({ status, currency, search, timeWindow = null }) {
  const whereClauses = [];
  const params = [];

  if (status && status !== 'all') {
    if (status === 'APPROVED') {
      whereClauses.push(`t.status = 'APPROVED'`);
    } else if (status === 'PENDING') {
      whereClauses.push(`(t.status = 'PENDING' OR t.status = 'WAITING')`);
    } else if (status === 'FAILED') {
      whereClauses.push(`t.status IN ('FAILED', 'REFUNDED', 'PARTIALLY_PAID')`);
    } else {
      params.push(status);
      whereClauses.push(`t.status = $${params.length}`);
    }
  }
  if (currency === 'USD') {
    whereClauses.push(`t.expected_amount < 1000`);
  } else if (currency === 'NGN') {
    whereClauses.push(`t.expected_amount >= 1000`);
  }
  if (search) {
    params.push(`%${search}%`);
    whereClauses.push(`(u.username ILIKE $${params.length} OR u.email ILIKE $${params.length} OR t.sender_name ILIKE $${params.length} OR t.transaction_type ILIKE $${params.length})`);
  }
  appendSqlTimeBounds('t.created_at', timeWindow, whereClauses, params);
  return {
    whereSql: whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    params
  };
}

function buildVideosWhere({ category, search, source = 'all', timeWindow = null, alias = '' }) {
  const col = (name) => (alias ? `${alias}.${name}` : name);
  const whereClauses = [];
  const params = [];

  if (category && category !== 'all') {
    params.push(category);
    whereClauses.push(`${col('category')} = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    whereClauses.push(`(${col('caption')} ILIKE $${params.length} OR ${col('message_id')}::text ILIKE $${params.length})`);
  }
  if (source === 'userbot') {
    whereClauses.push(`COALESCE(au_id.is_userbot, au_tg.is_userbot, false) = true`);
  } else if (source === 'creator') {
    whereClauses.push(`COALESCE(au_id.is_userbot, au_tg.is_userbot, false) = false`);
  }
  appendSqlTimeBounds(col('created_at'), timeWindow, whereClauses, params);
  return {
    whereSql: whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    params
  };
}

// 🟢 2. DASHBOARD STATS (Comprehensive Platform Intelligence)
router.get("/stats", authenticateToken, isAdmin, async (req, res) => {
  try {
    const payload = await fetchAdminStatsData();
    res.json(payload);
  } catch (err) {
    console.error("[ADMIN STATS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

// 🟢 3. GET ALL USERS (With Pagination, Search & Tier Filter)
router.get("/users", authenticateToken, isAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const search = req.query.search ? req.query.search.trim() : null;
    const tier = req.query.tier; // 'premium' | 'free'
    const role = req.query.role; // 'admin' | 'user'
    const accountType = req.query.accountType || 'all'; // 'all' | 'userbot' | 'organic' | 'creator' | 'admin'

    const { whereSql, params } = buildUsersWhere({ search, tier, role, accountType });
    const nextIdx = params.length + 1;

    const countRes = await pool.query(`SELECT COUNT(*) FROM app_users ${whereSql}`, params);
    const total = parseInt(countRes.rows[0].count);

    const users = await pool.query(`
      SELECT id, username, COALESCE(display_name, username) as display_name, email, role,
             ${IS_VIP_USER_SQL("app_users")} AS is_premium,
             ${ACTIVE_VIP_SUBS_COUNT_SQL("app_users")} AS active_subscriptions_count,
             COALESCE(is_creator, false) as is_creator, COALESCE(is_managed, false) as is_managed,
             COALESCE(is_userbot, false) as is_userbot, is_banned, ban_reason, created_at,
             last_active_at, last_login_at, signup_source, signup_country, signup_device
      FROM app_users 
      ${whereSql}
      ORDER BY created_at DESC 
      LIMIT $${nextIdx} OFFSET $${nextIdx + 1}
    `, [...params, limit, offset]);

    res.json({
      users: users.rows,
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit)
    });
  } catch (err) {
    console.error("[ADMIN USERS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

// 🟢 4. GET TRANSACTIONS (With Pagination & Currency Split)
router.get("/transactions", authenticateToken, isAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const status = req.query.status && req.query.status !== 'all' ? req.query.status : null;
    const currency = req.query.currency; // 'USD' | 'NGN'

    const { whereSql, params } = buildTransactionsWhere({ status, currency });
    const nextIdx = params.length + 1;

    const countRes = await pool.query(`SELECT COUNT(*) FROM transactions t ${whereSql}`, params);
    const total = parseInt(countRes.rows[0].count);

    const tx = await pool.query(`
      SELECT 
        t.*, 
        t.expected_amount AS amount, 
        COALESCE(t.status, 'PENDING') AS payment_method,
        t.metadata->>'pay_currency' AS crypto_currency,
        t.metadata->>'pay_amount' AS crypto_amount,
        t.metadata->>'payment_id' AS payment_id,
        t.metadata->>'np_status' AS np_status,
        t.metadata->>'error' AS error_message,
        u.username, 
        u.email 
      FROM transactions t
      LEFT JOIN app_users u ON t.app_user_id = u.id
      ${whereSql}
      ORDER BY t.created_at DESC 
      LIMIT $${nextIdx} OFFSET $${nextIdx + 1}
    `, [...params, limit, offset]);

    res.json({
      transactions: tx.rows,
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit)
    });
  } catch (err) {
    console.error("[ADMIN TX ERROR]", err);
    res.status(500).json({ error: "Failed to fetch transactions" });
  }
});

// 🟢 4b. RECONCILE CRYPTO TRANSACTIONS AGAINST NOWPAYMENTS LIVE API
router.post("/transactions/reconcile", authenticateToken, isAdmin, async (req, res) => {
  try {
    const lookbackDays = Number(req.body?.lookbackDays) || 45;
    const batchLimit = Number(req.body?.batchLimit) || 400;
    const summary = await reconcilePendingCryptoTransactions(pool, { lookbackDays, batchLimit });
    return res.json({ success: true, summary });
  } catch (err) {
    console.error("[ADMIN TX RECONCILE ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to reconcile crypto transactions" });
  }
});

// 🟢 4c. VERIFY SINGLE CRYPTO TRANSACTION AGAINST NOWPAYMENTS
router.post("/transactions/:id/verify", authenticateToken, isAdmin, async (req, res) => {
  try {
    const txId = parseInt(req.params.id, 10);
    if (!Number.isFinite(txId) || txId <= 0) {
      return res.status(400).json({ error: "Invalid transaction ID" });
    }
    const result = await verifySingleCryptoTransactionById(pool, txId);
    if (!result) return res.status(404).json({ error: "Transaction not found" });
    return res.json({ success: true, result });
  } catch (err) {
    console.error("[ADMIN TX VERIFY ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to verify transaction" });
  }
});

// 🟢 4d. ADMIN PAYMENT SETTINGS (LIVE BANK TRANSFER CONFIG — NO REDEPLOY REQUIRED)
router.get("/payment-settings", authenticateToken, isAdmin, async (req, res) => {
  try {
    const bank = await getBankTransferSettings(pool, { bypassCache: true });
    return res.json({
      success: true,
      bank_transfer: bank,
      telegram_stars_enabled: Boolean(process.env.BOT_TOKEN),
      crypto_enabled: Boolean(process.env.NOWPAYMENTS_API_KEY),
    });
  } catch (err) {
    console.error("[ADMIN PAYMENT SETTINGS GET ERROR]", err);
    return res.status(500).json({ error: "Failed to load payment settings" });
  }
});

router.put("/payment-settings", authenticateToken, isAdmin, async (req, res) => {
  try {
    const updated = await saveBankTransferSettings(pool, req.body || {});
    return res.json({ success: true, bank_transfer: updated });
  } catch (err) {
    console.error("[ADMIN PAYMENT SETTINGS SAVE ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to save payment settings" });
  }
});

// 🟢 4e. ADMIN 1-CLICK APPROVE / REJECT FOR PENDING BANK TRANSFERS (WITH AUTO-UNLOCK)
router.post("/transactions/:id/approve", authenticateToken, isAdmin, async (req, res) => {
  const txId = parseInt(req.params.id, 10);
  if (!Number.isFinite(txId) || txId <= 0) {
    return res.status(400).json({ error: "Invalid transaction ID" });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const txRes = await client.query(
      `SELECT id, app_user_id, sender_name, expected_amount, status, transaction_type, creator_id, metadata
       FROM transactions WHERE id = $1 FOR UPDATE`,
      [txId]
    );
    if (txRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Transaction not found" });
    }
    const tx = txRes.rows[0];
    if (tx.status === "APPROVED") {
      await client.query("COMMIT");
      return res.json({ success: true, already_approved: true, transaction_id: txId });
    }

    const meta = tx.metadata && typeof tx.metadata === "object" ? { ...tx.metadata } : {};
    const txType = tx.transaction_type || "star_topup";
    let starsCredited = 0;
    let newBalance = null;
    let autoFulfilled = null;

    if (txType === "star_topup") {
      const bankCfg = await getBankTransferSettings(pool).catch(() => ({ ngn_per_usd: 1200 }));
      const ngnRate = Math.max(500, Number(bankCfg?.ngn_per_usd || 1200));
      const amt = Number(tx.expected_amount || 0);
      starsCredited = Math.round(
        Number(meta.stars || (amt >= 1000 ? Math.round((amt / ngnRate) * STARS_PER_USD) : Math.round(amt * STARS_PER_USD)))
      );
      if (starsCredited > 0) {
        const credit = await creditUserStars(client, {
          userId: tx.app_user_id,
          stars: starsCredited,
          txType: "topup_bank",
          title: `Purchased ${starsCredited.toLocaleString()} Stars (Bank Transfer)`,
          referenceId: String(txId),
          usdEquivalent: Number((starsCredited / STARS_PER_USD).toFixed(2)),
          metadata: { ngn_amount: amt, approved_by_admin: req.user.id, bundle_id: meta.bundle_id || null }
        });
        newBalance = credit.balance_after;
        if (meta.auto_fulfill) {
          autoFulfilled = await applyAutoFulfillAfterTopup(client, {
            userId: tx.app_user_id,
            autoFulfill: meta.auto_fulfill,
            txId
          });
          if (autoFulfilled?.balance_after != null) newBalance = autoFulfilled.balance_after;
        }
      }
    } else {
      await client.query(`UPDATE app_users SET is_premium = TRUE WHERE id = $1`, [tx.app_user_id]);
      const mainCreator = await client.query(
        "SELECT id FROM app_users WHERE id = 458 OR LOWER(username) = 'naijaxxx' LIMIT 1"
      );
      if (mainCreator.rows.length > 0) {
        await client.query(
          `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
           VALUES ($1, $2, $3, 0, 'active', NOW() + INTERVAL '30 days')
           ON CONFLICT (subscriber_id, creator_id) DO UPDATE
           SET status = 'active', amount_paid = $3, expires_at = GREATEST(COALESCE(creator_subscriptions.expires_at, NOW()), NOW()) + INTERVAL '30 days'`,
          [tx.app_user_id, mainCreator.rows[0].id, Number(tx.expected_amount || 0)]
        );
      }
    }

    meta.approved_by_admin_id = req.user.id;
    meta.approved_at = new Date().toISOString();
    if (autoFulfilled) meta.auto_fulfilled = autoFulfilled;

    await client.query(
      `UPDATE transactions SET status = 'APPROVED', metadata = $1::jsonb WHERE id = $2`,
      [JSON.stringify(meta), txId]
    );
    await client.query("COMMIT");

    createNotification(pool, {
      userId: tx.app_user_id,
      type: "star_topup",
      title: autoFulfilled?.fulfilled
        ? `Unlocked: ${autoFulfilled.label} ✅`
        : starsCredited > 0
          ? `+${starsCredited.toLocaleString()} Stars added ⭐`
          : "VIP Access Activated ✅",
      body: autoFulfilled?.fulfilled
        ? `Your bank transfer was confirmed and ${autoFulfilled.label} is now active.`
        : starsCredited > 0
          ? `Your bank transfer was confirmed. Balance: ${(newBalance || 0).toLocaleString()} ⭐.`
          : "Your bank transfer was confirmed and VIP access is now active.",
      entityId: String(txId)
    }).catch(() => {});

    return res.json({
      success: true,
      transaction_id: txId,
      stars_credited: starsCredited,
      stars_balance: newBalance,
      auto_fulfilled: autoFulfilled
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[ADMIN TX APPROVE ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to approve transaction" });
  } finally {
    client.release();
  }
});

router.post("/transactions/:id/reject", authenticateToken, isAdmin, async (req, res) => {
  const txId = parseInt(req.params.id, 10);
  if (!Number.isFinite(txId) || txId <= 0) {
    return res.status(400).json({ error: "Invalid transaction ID" });
  }
  try {
    const r = await pool.query(
      `UPDATE transactions
       SET status = 'FAILED',
           metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb
       WHERE id = $2 AND status IN ('PENDING', 'WAITING')
       RETURNING id`,
      [JSON.stringify({ rejected_by_admin_id: req.user.id, rejected_at: new Date().toISOString(), error: "Rejected by admin (transfer not received)" }), txId]
    );
    if (r.rowCount === 0) {
      return res.status(404).json({ error: "Pending transaction not found" });
    }
    return res.json({ success: true, transaction_id: txId, status: "FAILED" });
  } catch (err) {
    console.error("[ADMIN TX REJECT ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to reject transaction" });
  }
});

// 🟢 5. GET ALL VIDEOS (With Pagination, Search, Source & Category Filter)
router.get("/all-videos", authenticateToken, isAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const category = req.query.category && req.query.category !== 'all' ? req.query.category : null;
    const search = req.query.search ? req.query.search.trim() : null;
    const source = req.query.source && req.query.source !== 'all' ? req.query.source : 'all';

    const { whereSql, params } = buildVideosWhere({ category, search, source, alias: 'v' });
    const nextIdx = params.length + 1;

    const joinSql = `
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
    `;
    const countRes = await pool.query(
      `SELECT COUNT(*), COALESCE(SUM(v.views), 0)::bigint as total_views
       FROM videos v
       ${source !== 'all' ? joinSql : ''}
       ${whereSql}`,
      params
    );
    const total = parseInt(countRes.rows[0].count);
    const filteredViews = parseInt(countRes.rows[0].total_views || 0);

    const videos = await pool.query(`
      SELECT v.id, v.chat_id, v.message_id, v.caption, v.category, v.views, v.cloudflare_id, v.created_at,
             COALESCE(v.is_community, false) AS is_community,
             COALESCE(au_id.username, au_tg.username, '') AS uploader_username,
             COALESCE(au_id.is_userbot, au_tg.is_userbot, false) AS uploader_is_userbot
      FROM videos v
      ${joinSql}
      ${whereSql}
      ORDER BY v.created_at DESC 
      LIMIT $${nextIdx} OFFSET $${nextIdx + 1}
    `, [...params, limit, offset]);
    
    // Auto-generate thumbnails for the grid
    const formatted = videos.rows.map(v => {
      let thumbUrl = "";
      if (v.cloudflare_id && v.cloudflare_id !== "none" && !v.cloudflare_id.startsWith("r2:")) {
        thumbUrl = `https://videodelivery.net/${v.cloudflare_id.split('?')[0]}/thumbnails/thumbnail.jpg?time=1s&height=600`;
      } else {
        const baseUrl = process.env.API_BASE_URL || 'https://naijahomemade.com';
        thumbUrl = `${baseUrl}/api/thumbnail?chat_id=${v.chat_id}&message_id=${v.message_id}`;
      }
      return {
        ...v,
        thumbnail_url: thumbUrl
      };
    });
    
    res.json({
      videos: formatted,
      total,
      total_views: filteredViews,
      page,
      limit,
      total_pages: Math.ceil(total / limit)
    });
  } catch (err) {
    console.error("[ADMIN ALL-VIDEOS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch videos" });
  }
});

// 🟢 6. UPDATE VIDEO (Edit Caption/Category)
router.put(["/video/:identifier", "/videos/:identifier"], authenticateToken, isAdmin, async (req, res) => {
  try {
    const { identifier } = req.params;
    const { caption, category } = req.body;

    const cleanCaption = typeof caption === "string" ? caption.trim() : null;
    const cleanCategory = typeof category === "string" && category.trim() ? category.trim().toLowerCase() : null;

    let result;
    if (caption !== undefined && category !== undefined) {
      result = await pool.query(
        `UPDATE videos 
         SET caption = $1, category = $2 
         WHERE message_id = $3 OR id::text = $3 
         RETURNING *`,
        [cleanCaption, cleanCategory, String(identifier)]
      );
    } else if (caption !== undefined) {
      result = await pool.query(
        `UPDATE videos 
         SET caption = $1 
         WHERE message_id = $2 OR id::text = $2 
         RETURNING *`,
        [cleanCaption, String(identifier)]
      );
    } else if (category !== undefined) {
      result = await pool.query(
        `UPDATE videos 
         SET category = $1 
         WHERE message_id = $2 OR id::text = $2 
         RETURNING *`,
        [cleanCategory, String(identifier)]
      );
    } else {
      return res.status(400).json({ error: "No fields provided to update." });
    }

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Video not found" });
    }

    res.json({ success: true, video: result.rows[0] });
  } catch (err) {
    console.error("Update failed", err);
    res.status(500).json({ error: "Update failed" });
  }
});

// 🟢 HELPER: Purge Video, Album Siblings, Interactions, and Cloudflare R2 Media
export async function purgeVideoAndInteractions(identifier) {
  if (!identifier) return { deletedCount: 0 };

  // 1. Locate video by message_id or id
  const videoQuery = await pool.query(
    "SELECT id, message_id, media_group_id, cloudflare_id FROM videos WHERE message_id = $1 OR id::text = $1",
    [String(identifier)]
  );

  let targetIds = [];
  let targetMessageIds = [];
  let targetCloudflareIds = [];

  if (videoQuery.rows.length > 0) {
    const primary = videoQuery.rows[0];
    const mediaGroupId = primary.media_group_id;

    if (mediaGroupId && mediaGroupId !== 'none') {
      // Find all sibling clips in this album/post to prevent partial album remnants
      const groupRes = await pool.query(
        "SELECT id, message_id, cloudflare_id FROM videos WHERE media_group_id = $1",
        [mediaGroupId]
      );
      targetIds = groupRes.rows.map(r => r.id);
      targetMessageIds = [...new Set(groupRes.rows.map(r => r.message_id).filter(Boolean))];
      targetCloudflareIds = [...new Set(groupRes.rows.map(r => r.cloudflare_id).filter(Boolean))];
    } else {
      targetIds = videoQuery.rows.map(r => r.id);
      targetMessageIds = [...new Set(videoQuery.rows.map(r => r.message_id).filter(Boolean))];
      targetCloudflareIds = [...new Set(videoQuery.rows.map(r => r.cloudflare_id).filter(Boolean))];
    }
  } else {
    targetMessageIds = [String(identifier)];
  }

  // 2. Delete all interactions tied to this video
  if (targetMessageIds.length > 0) {
    await pool.query("DELETE FROM likes WHERE message_id = ANY($1::text[])", [targetMessageIds]);
    await pool.query("DELETE FROM saves WHERE message_id = ANY($1::text[])", [targetMessageIds]);
    await pool.query("DELETE FROM comments WHERE message_id = ANY($1::text[])", [targetMessageIds]);
    await pool.query("DELETE FROM video_play_tokens WHERE message_id::text = ANY($1::text[])", [targetMessageIds]);
  }

  // 3. Delete from videos table
  let deletedCount = 0;
  if (targetIds.length > 0) {
    const delRes = await pool.query(
      "DELETE FROM videos WHERE id = ANY($1::int[]) OR message_id = ANY($2::text[])",
      [targetIds, targetMessageIds]
    );
    deletedCount = delRes.rowCount;
  } else if (targetMessageIds.length > 0) {
    const delRes = await pool.query(
      "DELETE FROM videos WHERE message_id = ANY($1::text[])",
      [targetMessageIds]
    );
    deletedCount = delRes.rowCount;
  }

  // 4. Clean up Cloudflare R2 video and thumbnail assets
  for (let i = 0; i < targetCloudflareIds.length; i++) {
    const cfId = targetCloudflareIds[i];
    const mId = targetMessageIds[i] || "";
    if (cfId && cfId.startsWith("r2:")) {
      deleteMediaFromR2(cfId, mId).catch(e => 
        console.warn(`[PURGE R2 WARNING] ${cfId}:`, e.message)
      );
    }
  }

  // 5. Automatically mark any pending reports on this video as actioned_deleted
  if (targetMessageIds.length > 0 || targetIds.length > 0) {
    const reportMatchTerms = [...targetMessageIds, ...targetIds.map(String)];
    await pool.query(
      "UPDATE video_reports SET status = 'actioned_deleted' WHERE message_id = ANY($1::text[])",
      [reportMatchTerms]
    );
  }

  return { deletedCount, targetIds, targetMessageIds };
}

// 🟢 7. DELETE VIDEO (With Complete Cascade & R2 Cleanup)
router.delete(["/video/:identifier", "/videos/:identifier"], authenticateToken, isAdmin, async (req, res) => {
  try {
    const { identifier } = req.params;
    const result = await purgeVideoAndInteractions(identifier);
    res.json({ 
      success: true, 
      message: "Video and associated assets permanently deleted.", 
      deletedCount: result.deletedCount,
      targetMessageIds: result.targetMessageIds,
      targetIds: result.targetIds
    });
  } catch (err) {
    console.error("Delete failed", err);
    res.status(500).json({ error: "Delete failed" });
  }
});

// 🟢 8. UPDATE USER (Role / Premium / Moderation / Profile Fields)
router.put("/user/:id", authenticateToken, isAdmin, async (req, res) => {
  try {
    const userId = req.params.id;
    const { role, is_premium, display_name, creator_bio, location, source_channel } = req.body;

    const updates = [];
    const values = [];
    let idx = 1;

    if (role !== undefined) {
      if (!['user', 'admin'].includes(role)) {
        return res.status(400).json({ error: "Invalid role specified" });
      }
      updates.push(`role = $${idx++}`);
      values.push(role);
    }

    // Inspect current unified VIP state so editing unrelated fields (role/ban/bio) on a creator-only subscriber
    // never accidentally grants official @naijaxxx access or cancels existing creator passes
    const existingRes = await pool.query(
      `SELECT ${IS_VIP_USER_SQL("app_users")} AS was_vip FROM app_users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: "User not found" });
    }
    const wasVip = Boolean(existingRes.rows[0].was_vip);
    const vipChanged = is_premium !== undefined && Boolean(is_premium) !== wasVip;

    if (vipChanged) {
      updates.push(`is_premium = $${idx++}`);
      values.push(Boolean(is_premium));
    }

    if (req.body.is_banned !== undefined) {
      updates.push(`is_banned = $${idx++}`);
      values.push(Boolean(req.body.is_banned));
    }

    if (req.body.ban_reason !== undefined) {
      updates.push(`ban_reason = $${idx++}`);
      values.push(String(req.body.ban_reason));
    }

    if (display_name !== undefined) {
      updates.push(`display_name = $${idx++}`);
      values.push(String(display_name).trim().slice(0, 80));
    }

    if (creator_bio !== undefined) {
      updates.push(`creator_bio = $${idx++}`);
      values.push(String(creator_bio).trim().slice(0, 400));
    }

    if (location !== undefined) {
      updates.push(`location = $${idx++}`);
      values.push(String(location).trim().slice(0, 80));
    }

    if (source_channel !== undefined) {
      updates.push(`source_channel = $${idx++}`);
      values.push(String(source_channel).trim().slice(0, 120));
    }

    if (updates.length === 0) {
      const currentRes = await pool.query(
        `SELECT id, username, display_name, email, role, ${IS_VIP_USER_SQL("app_users")} AS is_premium, ${ACTIVE_VIP_SUBS_COUNT_SQL("app_users")} AS active_subscriptions_count, is_userbot, is_banned, ban_reason, creator_bio, location, source_channel FROM app_users WHERE id = $1`,
        [userId]
      );
      return res.json({ success: true, user: currentRes.rows[0] });
    }

    values.push(userId);
    const query = `UPDATE app_users SET ${updates.join(", ")} WHERE id = $${idx} RETURNING id, username, display_name, email, role, is_premium, is_userbot, is_banned, ban_reason, creator_bio, location, source_channel`;
    const result = await pool.query(query, values);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    // Keep creator_subscriptions in sync when VIP status is explicitly toggled
    if (vipChanged) {
      try {
        if (Boolean(is_premium) === true) {
          const mainCreator = await pool.query(
            "SELECT id FROM app_users WHERE id = 458 OR LOWER(username) = 'naijaxxx' LIMIT 1"
          );
          if (mainCreator.rows.length > 0) {
            await pool.query(
              `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, status, expires_at)
               VALUES ($1, $2, 15, 'active', NOW() + INTERVAL '10 years')
               ON CONFLICT (subscriber_id, creator_id) DO UPDATE 
               SET status = 'active', expires_at = GREATEST(creator_subscriptions.expires_at, NOW() + INTERVAL '10 years')`,
              [userId, mainCreator.rows[0].id]
            );
          }
        } else {
          await pool.query(
            "UPDATE creator_subscriptions SET status = 'cancelled' WHERE subscriber_id = $1 AND status = 'active'",
            [userId]
          );
        }
      } catch (subSyncErr) {
        console.warn("[ADMIN UPDATE USER] Notice syncing VIP subscription:", subSyncErr.message);
      }
    }

    const refreshed = await pool.query(
      `SELECT id, username, display_name, email, role, ${IS_VIP_USER_SQL("app_users")} AS is_premium, ${ACTIVE_VIP_SUBS_COUNT_SQL("app_users")} AS active_subscriptions_count, is_userbot, is_banned, ban_reason, creator_bio, location, source_channel FROM app_users WHERE id = $1`,
      [userId]
    );
    res.json({ success: true, user: refreshed.rows[0] || result.rows[0] });
  } catch (err) {
    console.error("[UPDATE USER ERROR]", err);
    res.status(500).json({ error: "Failed to update user" });
  }
});

// 🟢 9. DELETE USER (With Cascade Cleanup & Transaction)
router.delete("/user/:id", authenticateToken, isAdmin, async (req, res) => {
  const userId = req.params.id;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Fetch the user first to get their Telegram user_id if linked
    const userQuery = await client.query("SELECT * FROM app_users WHERE id = $1", [userId]);
    if (userQuery.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: "User not found" });
    }
    const user = userQuery.rows[0];

    // 2. Clean up user interactions to prevent foreign key violations
    await client.query("DELETE FROM likes WHERE user_id = $1", [userId]);
    await client.query("DELETE FROM saves WHERE user_id = $1", [userId]);
    await client.query("DELETE FROM comments WHERE user_id = $1", [userId]);
    await client.query("DELETE FROM transactions WHERE app_user_id = $1", [userId]);

    // 3. Unlink or reassign videos uploaded by this user (Sets uploader_id to NULL so videos aren't deleted)
    if (user.username) {
      await client.query(`
        UPDATE videos 
        SET uploader_id = NULL 
        WHERE uploader_id IN (SELECT user_id FROM users WHERE username = $1)
      `, [user.username]);
    }

    // 4. Finally, delete the user from app_users
    await client.query("DELETE FROM app_users WHERE id = $1", [userId]);

    await client.query('COMMIT');
    res.json({ success: true, message: "User and associated records cleaned up successfully." });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error("[DELETE USER ERROR]", err);
    res.status(500).json({ error: "Failed to delete user due to database constraints." });
  } finally {
    client.release();
  }
});

// 🟢 HELPER: Sync Telegram Uploaders into app_users as Managed Creators
export async function syncTelegramCreators(poolInstance) {
  const db = poolInstance || pool;
  let count = 0;
  try {
    // 1. Fetch all distinct uploaders and their top category in a single scan
    const uploadersRes = await db.query(`
      WITH TopCats AS (
        SELECT uploader_id, category,
               ROW_NUMBER() OVER (PARTITION BY uploader_id ORDER BY COUNT(*) DESC) AS rn
        FROM videos
        WHERE uploader_id IS NOT NULL AND category IS NOT NULL
        GROUP BY uploader_id, category
      ),
      DistinctUploaders AS (
        SELECT DISTINCT uploader_id
        FROM videos
        WHERE uploader_id IS NOT NULL
      )
      SELECT du.uploader_id, u.username, u.full_name, tc.category AS top_category
      FROM DistinctUploaders du
      LEFT JOIN users u ON du.uploader_id = u.user_id
      LEFT JOIN TopCats tc ON tc.uploader_id = du.uploader_id AND tc.rn = 1
    `);

    // Also include any users in users table that might not have videos yet
    const rawUsersRes = await db.query(`
      SELECT user_id as uploader_id, username, full_name, 'Creator' as top_category 
      FROM users
    `);

    const combinedMap = new Map();
    for (const r of uploadersRes.rows) {
      if (r.uploader_id) combinedMap.set(String(r.uploader_id), r);
    }
    for (const r of rawUsersRes.rows) {
      if (r.uploader_id && !combinedMap.has(String(r.uploader_id))) {
        combinedMap.set(String(r.uploader_id), r);
      }
    }

    for (const [uploaderIdStr, info] of combinedMap.entries()) {
      const uploaderIdNum = Number(uploaderIdStr);
      if (!uploaderIdNum || isNaN(uploaderIdNum)) continue;

      // Strictly skip web accounts (web user IDs are positive integers < 10,000,000)
      if (uploaderIdNum > 0 && uploaderIdNum < 10000000) continue;

      // Check if already in app_users
      const existing = await db.query(
        `SELECT id, username, telegram_user_id, is_managed, COALESCE(is_userbot, FALSE) AS is_userbot, email 
         FROM app_users 
         WHERE telegram_user_id = $1 
            OR (username IS NOT NULL AND LOWER(username) = LOWER($2))`,
        [uploaderIdNum, info.username || '']
      );

      // Do NOT overwrite web user accounts with personal emails or Userbot accounts
      if (existing.rows.length > 0) {
        const userRow = existing.rows[0];
        if (userRow.is_userbot || (userRow.email && userRow.email.startsWith('ub_'))) {
          continue;
        }
        if (userRow.email && (userRow.email.includes('@gmail.com') || userRow.email.includes('@yahoo.com') || userRow.email.includes('@hotmail.com'))) {
          continue;
        }
      }

      const defaultCategory = info.top_category && info.top_category !== 'none' 
        ? (info.top_category.charAt(0).toUpperCase() + info.top_category.slice(1)) 
        : 'Creator';
      const displayName = info.full_name || info.username || `Creator ${uploaderIdNum}`;

      if (existing.rows.length > 0) {
        // Update existing record to ensure it is marked as a managed creator
        await db.query(
          `UPDATE app_users 
           SET is_creator = TRUE, 
               is_managed = TRUE, 
               telegram_user_id = COALESCE(telegram_user_id, $1),
               display_name = COALESCE(display_name, $2),
               creator_category = COALESCE(creator_category, $3)
           WHERE id = $4`,
          [uploaderIdNum, displayName, defaultCategory, existing.rows[0].id]
        );
        count++;
      } else {
        // Pick safe username
        let baseUsername = info.username 
          ? info.username.toLowerCase().replace(/[^a-z0-9_]/g, '')
          : `tg_${uploaderIdNum}`;
        if (!baseUsername) baseUsername = `tg_${uploaderIdNum}`;

        // Check if baseUsername is already taken
        const checkUname = await db.query(
          "SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)",
          [baseUsername]
        );
        if (checkUname.rows.length > 0) {
          baseUsername = `${baseUsername}_${uploaderIdStr.slice(-4)}`;
        }

        const syntheticEmail = `tg_${uploaderIdNum}@internal.naijahomemade.com`;

        await db.query(
          `INSERT INTO app_users (
             username, display_name, email, is_creator, is_managed, 
             telegram_user_id, creator_category, subscription_price, is_verified, 
             banner_url, creator_bio, avatar_url
           ) VALUES ($1, $2, $3, TRUE, TRUE, $4, $5, 15, TRUE, 
             'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80',
             'Official Telegram channel. Catch all exclusive drops and daily previews here.',
             $6
           )
           ON CONFLICT (telegram_user_id) DO UPDATE 
           SET is_creator = TRUE, is_managed = TRUE`,
          [
            baseUsername, 
            displayName, 
            syntheticEmail, 
            uploaderIdNum, 
            defaultCategory,
            `/api/avatar?user_id=${uploaderIdNum}`
          ]
        );
        count++;
      }
    }

    try {
      await migrateLegacyVipToCreator(db);
    } catch (mErr) {
      console.warn("[SYNC TELEGRAM CREATORS] VIP migration notice:", mErr.message);
    }

    // Automatically fetch profile pic and bio from Telegram for managed creators
    try {
      const managedRes = await db.query(
        "SELECT * FROM app_users WHERE is_creator = TRUE AND COALESCE(is_userbot, FALSE) = FALSE AND (is_managed = TRUE OR telegram_user_id IS NOT NULL)"
      );
      for (const mc of managedRes.rows) {
        try {
          await syncTelegramCreatorProfile(mc, db);
        } catch (sErr) {
          console.warn(`[SYNC TELEGRAM CREATORS] Warning syncing ${mc.username}:`, sErr.message);
        }
      }
    } catch (syncErr) {
      console.warn("[SYNC TELEGRAM CREATORS] Profile pic/bio sync notice:", syncErr.message);
    }

    console.log(`[SYNC TELEGRAM CREATORS] Successfully synced/verified ${count} Telegram creator(s).`);
    return { success: true, count };
  } catch (err) {
    console.error("[SYNC TELEGRAM CREATORS ERROR]", err);
    return { success: false, error: err.message };
  }
}

// 🟢 9C. MIGRATE LEGACY VIP USERS & PREMIUM VIDEOS TO @NAIJAHOMEMADE
export async function migrateLegacyVipToCreator(poolInstance) {
  const db = poolInstance || pool;
  try {
    console.log("[MIGRATE VIP] Starting migration of legacy VIP users and premium videos to @naijahomemade...");

    // 1. Ensure target creator @naijahomemade exists and is properly flagged as a managed creator
    const targetCreatorRes = await db.query(
      `SELECT id, username, subscription_price 
       FROM app_users 
       WHERE id = 458
          OR LOWER(username) = 'naijaxxx'
       ORDER BY id ASC
       LIMIT 1`
    );

    let creatorAppUserId;
    if (targetCreatorRes.rows.length === 0) {
      const insRes = await db.query(
        `INSERT INTO app_users (
           username, display_name, email, is_creator, is_managed, 
           source_channel, creator_category, subscription_price, is_verified, 
           banner_url, creator_bio, avatar_url
         ) VALUES (
           'naijaxxx', 'Naija xxx', 'tg_naijaxxx@internal.naijahomemade.com',
           TRUE, TRUE, '-1004344719694', 'Official VIP', 1500, TRUE,
           'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80',
           'Official Naija xxx VIP channel. All exclusive premium drops and uncut releases.',
           'https://naijahomemade.com/assets/default-avatar.png'
         )
         RETURNING id`
      );
      creatorAppUserId = insRes.rows[0].id;
    } else {
      creatorAppUserId = targetCreatorRes.rows[0].id;
      await db.query(
        `UPDATE app_users 
         SET is_creator = TRUE, 
             is_managed = TRUE, 
             source_channel = '-1004344719694',
             username = 'naijaxxx',
             display_name = COALESCE(display_name, 'Naija xxx'),
             creator_category = COALESCE(creator_category, 'Official VIP'),
             subscription_price = CASE WHEN subscription_price IS NULL OR subscription_price = 0 THEN 1500 ELSE subscription_price END,
             avatar_url = '/api/avatar?user_id=-1004344719694',
             is_verified = TRUE
         WHERE id = $1`,
        [creatorAppUserId]
      );
    }

    // 1b. Ensure creator exists in users table so legacy JOINs succeed
    await db.query(
      `INSERT INTO users (user_id, username, full_name)
       VALUES ($1, 'naijaxxx', 'Naija xxx')
       ON CONFLICT (user_id) DO UPDATE 
       SET username = 'naijaxxx', full_name = 'Naija xxx'`,
      [creatorAppUserId]
    );

    // 2. Move legacy Telegram VIP videos to @naijaxxx (app_users.id = creatorAppUserId)
    // CRITICAL: NEVER overwrite web creator uploads (chat_id = 'internal' or cloudflare_id starting with 'r2:')
    // and NEVER overwrite videos that already have a valid uploader assigned!
    const vidsUpdateRes = await db.query(
      `UPDATE videos 
       SET uploader_id = $1 
       WHERE LOWER(category) = 'premium' 
         AND (chat_id IS NULL OR chat_id != 'internal')
         AND (cloudflare_id IS NULL OR NOT cloudflare_id LIKE 'r2:%')
         AND (uploader_id IS NULL OR uploader_id = 0 OR uploader_id = $1 OR uploader_id = -1004344719694)`,
      [creatorAppUserId]
    );
    const videosMoved = vidsUpdateRes.rowCount || 0;
    console.log(`[MIGRATE VIP] Reassigned ${videosMoved} unassigned legacy premium videos to @naijaxxx (ID: ${creatorAppUserId}).`);

    // 3. Backfill ONLY legacy Platform VIP accounts (is_premium = TRUE) that have no existing @naijaxxx subscription row.
    // CRITICAL: Never grant free 10-year @naijaxxx access to non-premium buyers (e.g. star_topup / creator_tip / other creator_sub)
    // and NEVER overwrite existing timed subscriptions' expires_at on restart!
    const subsRes = await db.query(
      `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, status, expires_at)
       SELECT DISTINCT u.id, $1::BIGINT, 15, 'active', NOW() + INTERVAL '10 years'
       FROM app_users u
       WHERE u.is_premium = TRUE
         AND u.id != $1::INTEGER
         AND NOT EXISTS (
           SELECT 1 FROM creator_subscriptions cs
           WHERE cs.subscriber_id = u.id AND cs.creator_id = $1::BIGINT
         )
       ON CONFLICT (subscriber_id, creator_id) DO NOTHING
       RETURNING subscriber_id`,
      [Number(creatorAppUserId)]
    );

    const usersMoved = subsRes.rowCount || 0;
    console.log(`[MIGRATE VIP] Backfilled ${usersMoved} missing legacy Platform VIP subscription(s) to @naijaxxx.`);

    // 4. Double check subscriber count
    const countCheck = await db.query(
      "SELECT COUNT(*) FROM creator_subscriptions WHERE creator_id = $1 AND status = 'active'",
      [creatorAppUserId]
    );
    const totalSubs = Number(countCheck.rows[0]?.count || 0);

    return { 
      success: true, 
      creator_id: creatorAppUserId, 
      creator_username: "naijahomemade",
      videos_migrated: videosMoved, 
      users_migrated: usersMoved,
      total_active_subscribers: totalSubs 
    };
  } catch (err) {
    console.error("[MIGRATE VIP ERROR]", err);
    return { success: false, error: err.message };
  }
}

async function fetchAdminCreatorsData({ timeWindow = null } = {}) {
  const creatorTimeClauses = [];
  const creatorParams = [];
  appendSqlTimeBounds('u.created_at', timeWindow, creatorTimeClauses, creatorParams);
  const creatorTimeAnd = creatorTimeClauses.length ? `AND ${creatorTimeClauses.join(' AND ')}` : '';

  const [creatorsRes, statsRes] = await Promise.all([
    pool.query(`
      WITH target_creators AS (
        SELECT
          u.id,
          u.username,
          LOWER(u.username) AS uname_lower,
          u.email,
          COALESCE(u.display_name, u.username) AS display_name,
          CASE
            WHEN u.avatar_url IS NOT NULL AND u.avatar_url != '' AND u.avatar_url NOT LIKE '%default-avatar%' THEN u.avatar_url
            ELSE '/api/avatar?user_id=' || COALESCE(u.telegram_user_id, u.id)
          END AS avatar_url,
          u.banner_url,
          u.creator_bio,
          COALESCE(u.creator_category, 'Creator') AS creator_category,
          COALESCE(u.subscription_price, 0) AS subscription_price,
          COALESCE(u.is_verified, false) AS is_verified,
          COALESCE(u.email_verified, false) AS email_verified,
          COALESCE(u.kyc_status, 'none') AS kyc_status,
          COALESCE(u.is_banned, false) AS is_banned,
          COALESCE(u.earned_stars, 0)::bigint AS earned_stars,
          COALESCE(u.is_creator, false) AS is_creator,
          COALESCE(u.is_managed, false) AS is_managed,
          u.telegram_user_id,
          u.source_channel,
          u.created_at
        FROM app_users u
        WHERE (u.is_creator = true OR u.subscription_price > 0 OR u.is_managed = true)
          AND COALESCE(u.is_userbot, false) = false
          ${creatorTimeAnd}
      ),
      creator_ref_ids AS (
        SELECT id AS creator_id, id::bigint AS ref_id FROM target_creators
        UNION
        SELECT id AS creator_id, telegram_user_id AS ref_id FROM target_creators WHERE telegram_user_id IS NOT NULL
      ),
      video_uploader_agg AS (
        SELECT
          v.uploader_id,
          COUNT(*)::bigint AS posts_count,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(v.category, '')) = 'premium')::bigint AS vip_posts_count,
          COALESCE(SUM(v.views), 0)::bigint AS total_views,
          COUNT(*) FILTER (WHERE v.created_at >= NOW() - INTERVAL '24 hours')::bigint AS posts_24h,
          MAX(v.created_at) AS last_posted_at
        FROM videos v
        WHERE v.uploader_id IS NOT NULL
        GROUP BY v.uploader_id
      ),
      kyc_doc_users AS (
        SELECT DISTINCT user_id FROM creator_kyc_requests WHERE status = 'verified'
      ),
      uploader_creator_map AS (
        SELECT creator_id, ref_id AS uploader_id FROM creator_ref_ids
        UNION
        SELECT tc.id AS creator_id, tg.user_id AS uploader_id
        FROM target_creators tc
        JOIN users tg ON tg.username IS NOT NULL AND tg.username <> '' AND LOWER(tg.username) = tc.uname_lower
        WHERE tc.uname_lower IS NOT NULL AND tc.uname_lower <> '' AND tg.user_id IS NOT NULL
      ),
      video_stats AS (
        SELECT
          m.creator_id,
          COALESCE(SUM(v.posts_count), 0)::bigint AS posts_count,
          COALESCE(SUM(v.vip_posts_count), 0)::bigint AS vip_posts_count,
          COALESCE(SUM(v.total_views), 0)::bigint AS total_views,
          COALESCE(SUM(v.posts_24h), 0)::bigint AS posts_24h,
          MAX(v.last_posted_at) AS last_posted_at
        FROM uploader_creator_map m
        JOIN video_uploader_agg v ON v.uploader_id = m.uploader_id
        GROUP BY m.creator_id
      ),
      sub_agg AS (
        SELECT creator_id AS ref_id, COUNT(*)::bigint AS cnt
        FROM creator_subscriptions
        WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) AND creator_id IS NOT NULL
        GROUP BY creator_id
      ),
      sub_stats AS (
        SELECT cr.creator_id, COALESCE(SUM(sa.cnt), 0)::bigint AS subscribers_count
        FROM creator_ref_ids cr
        JOIN sub_agg sa ON sa.ref_id = cr.ref_id
        GROUP BY cr.creator_id
      ),
      tx_agg AS (
        SELECT
          creator_id AS ref_id,
          COALESCE(SUM(expected_amount), 0) AS rev_usd,
          COALESCE(SUM(COALESCE((metadata->>'stars')::numeric, ROUND(expected_amount * ${STARS_PER_USD}))), 0) AS rev_stars
        FROM transactions
        WHERE transaction_type = 'creator_sub' AND status = 'APPROVED' AND creator_id IS NOT NULL
        GROUP BY creator_id
      ),
      tx_stats AS (
        SELECT
          cr.creator_id,
          COALESCE(SUM(ta.rev_usd), 0) AS subscription_revenue_usd,
          COALESCE(SUM(ta.rev_stars), 0) AS subscription_revenue_stars
        FROM creator_ref_ids cr
        JOIN tx_agg ta ON ta.ref_id = cr.ref_id
        GROUP BY cr.creator_id
      ),
      tip_agg AS (
        SELECT
          creator_id AS ref_id,
          COUNT(*)::bigint AS cnt,
          COALESCE(SUM(COALESCE(NULLIF(stars_amount, 0), ROUND(COALESCE(amount, 0) * ${STARS_PER_USD}))), 0) AS total_stars
        FROM creator_tips
        WHERE creator_id IS NOT NULL
        GROUP BY creator_id
      ),
      tip_stats AS (
        SELECT
          cr.creator_id,
          COALESCE(SUM(tp.cnt), 0)::bigint AS tips_count,
          COALESCE(SUM(tp.total_stars), 0) AS tips_total
        FROM creator_ref_ids cr
        JOIN tip_agg tp ON tp.ref_id = cr.ref_id
        GROUP BY cr.creator_id
      ),
      story_stats AS (
        SELECT creator_id, COUNT(*)::bigint AS active_stories_count
        FROM creator_stories
        WHERE is_active = TRUE AND expires_at > NOW()
        GROUP BY creator_id
      ),
      note_stats AS (
        SELECT creator_id, COUNT(*)::bigint AS notes_count
        FROM admin_creator_notes
        GROUP BY creator_id
      )
      SELECT
        tc.id,
        tc.username,
        tc.email,
        tc.display_name,
        tc.avatar_url,
        tc.banner_url,
        tc.creator_bio,
        tc.creator_category,
        tc.subscription_price,
        tc.is_verified,
        tc.email_verified,
        tc.kyc_status,
        tc.is_banned,
        tc.earned_stars,
        (kd.user_id IS NOT NULL) AS has_kyc_doc,
        tc.is_creator,
        tc.is_managed,
        tc.telegram_user_id,
        tc.source_channel,
        tc.created_at,
        COALESCE(ss.subscribers_count, 0) AS subscribers_count,
        COALESCE(ts.subscription_revenue_usd, 0) AS subscription_revenue_usd,
        COALESCE(ts.subscription_revenue_stars, 0) AS subscription_revenue_stars,
        COALESCE(tp.tips_count, 0) AS tips_count,
        COALESCE(tp.tips_total, 0) AS tips_total,
        COALESCE(vs.posts_count, 0) AS posts_count,
        COALESCE(vs.vip_posts_count, 0) AS vip_posts_count,
        COALESCE(vs.total_views, 0) AS total_views,
        COALESCE(vs.posts_24h, 0) AS posts_24h,
        vs.last_posted_at,
        COALESCE(sts.active_stories_count, 0) AS active_stories_count,
        COALESCE(ns.notes_count, 0) AS notes_count
      FROM target_creators tc
      LEFT JOIN kyc_doc_users kd ON kd.user_id = tc.id
      LEFT JOIN sub_stats ss ON ss.creator_id = tc.id
      LEFT JOIN tx_stats ts ON ts.creator_id = tc.id
      LEFT JOIN tip_stats tp ON tp.creator_id = tc.id
      LEFT JOIN video_stats vs ON vs.creator_id = tc.id
      LEFT JOIN story_stats sts ON sts.creator_id = tc.id
      LEFT JOIN note_stats ns ON ns.creator_id = tc.id::bigint
      ORDER BY tc.created_at DESC
    `, creatorParams),
    pool.query(`
      SELECT 
        (SELECT COUNT(*) FROM app_users WHERE (is_creator = true OR is_managed = true) AND COALESCE(is_userbot, false) = false) as total_creators,
        (SELECT COUNT(*) FROM app_users WHERE is_managed = true AND COALESCE(is_userbot, false) = false) as managed_creators,
        (SELECT COUNT(*) FROM app_users WHERE (is_creator = true OR is_managed = true) AND is_verified = true AND COALESCE(is_userbot, false) = false) as verified_creators,
        (SELECT COUNT(*) FROM creator_subscriptions WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW())) as total_active_subscriptions,
        (SELECT COALESCE(SUM(expected_amount), 0) FROM transactions WHERE transaction_type = 'creator_sub' AND status = 'APPROVED') as total_sub_revenue_usd,
        (SELECT COALESCE(SUM(COALESCE((metadata->>'stars')::numeric, ROUND(expected_amount * ${STARS_PER_USD}))), 0) FROM transactions WHERE transaction_type = 'creator_sub' AND status = 'APPROVED') as total_sub_revenue_stars,
        (SELECT COALESCE(SUM(COALESCE(NULLIF(stars_amount, 0), ROUND(COALESCE(amount, 0) * ${STARS_PER_USD}))), 0) FROM creator_tips) as total_tips_ngn,
        (SELECT COALESCE(SUM(COALESCE(stars_balance, 0)), 0) FROM app_users) as total_stars_circulating
    `)
  ]);

  return {
    creators: creatorsRes.rows.map(c => ({
      ...c,
      subscribers_count: Number(c.subscribers_count || 0),
      subscription_revenue_usd: Number(c.subscription_revenue_usd || 0),
      subscription_revenue_stars: Number(c.subscription_revenue_stars || 0),
      tips_count: Number(c.tips_count || 0),
      tips_total: Number(c.tips_total || 0),
      gifts_total_stars: Number(c.tips_total || 0),
      posts_count: Number(c.posts_count || 0),
      vip_posts_count: Number(c.vip_posts_count || 0),
      earned_stars: Number(c.earned_stars || 0),
      email_verified: Boolean(c.email_verified),
      kyc_status: c.kyc_status || "none",
      has_kyc_doc: Boolean(c.has_kyc_doc),
      is_banned: Boolean(c.is_banned),
      total_views: Number(c.total_views || 0),
      posts_24h: Number(c.posts_24h || 0),
      active_stories_count: Number(c.active_stories_count || 0),
      notes_count: Number(c.notes_count || 0),
      last_posted_at: c.last_posted_at || null
    })),
    stats: {
      total_creators: Number(statsRes.rows[0]?.total_creators || 0),
      managed_creators: Number(statsRes.rows[0]?.managed_creators || 0),
      verified_creators: Number(statsRes.rows[0]?.verified_creators || 0),
      total_active_subscriptions: Number(statsRes.rows[0]?.total_active_subscriptions || 0),
      total_sub_revenue_usd: Number(statsRes.rows[0]?.total_sub_revenue_usd || 0),
      total_sub_revenue_stars: Number(statsRes.rows[0]?.total_sub_revenue_stars || 0),
      total_tips_ngn: Number(statsRes.rows[0]?.total_tips_ngn || 0),
      total_tips_stars: Number(statsRes.rows[0]?.total_tips_ngn || 0),
      total_stars_circulating: Number(statsRes.rows[0]?.total_stars_circulating || 0)
    }
  };
}

// 🟢 10. GET ALL CREATORS (Admin Creator Management - single-pass CTE aggregation)
router.get("/creators", authenticateToken, isAdmin, async (req, res) => {
  try {
    const data = await fetchAdminCreatorsData();
    res.json(data);
  } catch (err) {
    console.error("[ADMIN GET CREATORS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch creators" });
  }
});

// 🟢 10B. SYNC TELEGRAM CREATORS ON DEMAND
router.post("/creators/sync-telegram", authenticateToken, isAdmin, async (req, res) => {
  try {
    const result = await syncTelegramCreators(pool);
    res.json(result);
  } catch (err) {
    console.error("[ADMIN SYNC TELEGRAM CREATORS ROUTE ERROR]", err);
    res.status(500).json({ error: "Failed to sync Telegram creators" });
  }
});

// 🟢 10B-2. CREATOR MONETIZATION RECONCILIATION & PAYWALL EFFICIENCY AUDIT
router.get("/creators/monetization-reconciliation", authenticateToken, isAdmin, async (req, res) => {
  try {
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
    const report = await fetchCreatorMonetizationReconciliation(pool, { days });
    res.json({ success: true, ...report });
  } catch (err) {
    console.error("[ADMIN MONETIZATION RECONCILIATION ERROR]", err);
    res.status(500).json({ error: "Failed to run creator monetization reconciliation" });
  }
});

// 🟢 10B-3. SAFE IDEMPOTENT REMEDIATION OF CREATOR MONETIZATION CONTROL GAPS
router.post("/creators/reconcile-monetization", authenticateToken, isAdmin, async (req, res) => {
  try {
    const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
    const days = Math.max(1, Math.min(365, Number(req.body?.days) || 30));
    const remediation = await executeCreatorMonetizationRemediation(pool, {
      actions,
      adminId: req.user?.id || null,
    });
    const reconciliation = await fetchCreatorMonetizationReconciliation(pool, { days });
    res.json({ success: true, remediation, reconciliation });
  } catch (err) {
    console.error("[ADMIN REMEDIATE MONETIZATION ERROR]", err);
    res.status(500).json({ error: "Failed to apply monetization remediation" });
  }
});

// 🟢 10C. CREATOR CRM: GET PRIVATE NOTES
router.get("/creators/:id/notes", authenticateToken, isAdmin, async (req, res) => {
  const creatorId = Number(req.params.id);
  if (!creatorId) return res.status(400).json({ error: "Invalid creator ID" });

  try {
    const notesRes = await pool.query(
      `SELECT n.id, n.creator_id, n.admin_id, n.note_text, n.tag, n.created_at, n.updated_at,
              COALESCE(a.username, 'Admin') as admin_username
       FROM admin_creator_notes n
       LEFT JOIN app_users a ON n.admin_id = a.id
       WHERE n.creator_id = $1
       ORDER BY n.created_at DESC`,
      [creatorId]
    );
    res.json({ success: true, notes: notesRes.rows });
  } catch (err) {
    console.error("[GET CREATOR NOTES ERROR]", err);
    res.status(500).json({ error: "Failed to fetch notes" });
  }
});

// 🟢 10D. CREATOR CRM: ADD PRIVATE NOTE
router.post("/creators/:id/notes", authenticateToken, isAdmin, async (req, res) => {
  const creatorId = Number(req.params.id);
  const { note_text, tag = "general" } = req.body;
  const adminId = req.user?.id || null;

  if (!creatorId || !note_text || !String(note_text).trim()) {
    return res.status(400).json({ error: "Note text is required" });
  }

  try {
    const insertRes = await pool.query(
      `INSERT INTO admin_creator_notes (creator_id, admin_id, note_text, tag, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       RETURNING id, creator_id, admin_id, note_text, tag, created_at, updated_at`,
      [creatorId, adminId, String(note_text).trim(), String(tag || "general").toLowerCase()]
    );
    const newNote = insertRes.rows[0];
    newNote.admin_username = req.user?.username || "Admin";

    res.json({ success: true, note: newNote });
  } catch (err) {
    console.error("[ADD CREATOR NOTE ERROR]", err);
    res.status(500).json({ error: "Failed to add note" });
  }
});

// 🟢 10E. CREATOR CRM: DELETE PRIVATE NOTE
router.delete("/creators/notes/:note_id", authenticateToken, isAdmin, async (req, res) => {
  const noteId = Number(req.params.note_id);
  if (!noteId) return res.status(400).json({ error: "Invalid note ID" });

  try {
    await pool.query("DELETE FROM admin_creator_notes WHERE id = $1", [noteId]);
    res.json({ success: true, message: "Note deleted" });
  } catch (err) {
    console.error("[DELETE CREATOR NOTE ERROR]", err);
    res.status(500).json({ error: "Failed to delete note" });
  }
});

// 🟢 10C. MIGRATE LEGACY VIP & PREMIUM VIDEOS ON DEMAND
router.post("/creators/migrate-legacy-vip", authenticateToken, isAdmin, async (req, res) => {
  try {
    const result = await migrateLegacyVipToCreator(pool);
    res.json(result);
  } catch (err) {
    console.error("[ADMIN MIGRATE LEGACY VIP ROUTE ERROR]", err);
    res.status(500).json({ error: "Failed to migrate legacy VIP users and premium videos" });
  }
});

// 🟢 11. UPDATE CREATOR (Verification Badge, Category, Price, Creator Status, Avatar, Banner)
router.put("/creator/:id", authenticateToken, isAdmin, async (req, res) => {
  try {
    const creatorId = req.params.id;
    const { 
      is_verified, 
      is_creator, 
      is_managed,
      subscription_price, 
      creator_category, 
      display_name, 
      creator_bio,
      avatar_url,
      banner_url,
      username
    } = req.body;

    const curRes = await pool.query(
      `SELECT id, role, COALESCE(is_managed, FALSE) AS is_managed, COALESCE(is_verified, FALSE) AS is_verified,
              COALESCE(kyc_status, 'none') AS kyc_status, COALESCE(subscription_price, 0)::numeric AS subscription_price
       FROM app_users WHERE id = $1 LIMIT 1`,
      [creatorId]
    );
    if (curRes.rows.length === 0) {
      return res.status(404).json({ error: "Creator not found" });
    }
    const curCreator = curRes.rows[0];
    const effectiveManaged = is_managed !== undefined ? Boolean(is_managed) : Boolean(curCreator.is_managed);
    const effectiveVerified = is_verified !== undefined ? Boolean(is_verified) : (Boolean(curCreator.is_verified) && curCreator.kyc_status === "verified");

    const updates = [];
    const values = [];
    let idx = 1;
    let priceExplicitlySet = false;

    if (is_verified !== undefined) {
      const nextVerified = Boolean(is_verified);
      updates.push(`is_verified = $${idx++}`);
      values.push(nextVerified);
      updates.push(`kyc_status = $${idx++}`);
      values.push(nextVerified ? "verified" : "unverified");
      updates.push(`kyc_verified_at = ${nextVerified ? "COALESCE(kyc_verified_at, NOW())" : "NULL"}`);
      if (nextVerified) {
        updates.push(`kyc_rejection_reason = NULL`);
      }
    }

    if (is_creator !== undefined) {
      updates.push(`is_creator = $${idx++}`);
      values.push(Boolean(is_creator));
    }

    if (is_managed !== undefined) {
      updates.push(`is_managed = $${idx++}`);
      values.push(Boolean(is_managed));
    }

    if (subscription_price !== undefined) {
      const price = Math.round(Number(subscription_price));
      if (!Number.isFinite(price) || price < 0 || (price > 0 && (price < 500 || price > 10000))) {
        return res.status(400).json({ error: "Monthly VIP rate must be 0 (Free) or between 500 Stars ($5) and 10,000 Stars ($100)." });
      }
      if (price > 0 && !effectiveManaged && curCreator.role !== "admin" && !effectiveVerified) {
        return res.status(400).json({ error: "Verify this web creator (18+ KYC) before setting a non-zero subscription price." });
      }
      updates.push(`subscription_price = $${idx++}`);
      values.push(price);
      priceExplicitlySet = true;
    }

    // Safety guard: revoking verification on a non-managed web creator automatically zeroes active VIP pricing
    if (!priceExplicitlySet && is_verified === false && !effectiveManaged && curCreator.role !== "admin" && Number(curCreator.subscription_price || 0) > 0) {
      updates.push(`subscription_price = 0`);
    }

    if (creator_category !== undefined) {
      updates.push(`creator_category = $${idx++}`);
      values.push(String(creator_category).trim().slice(0, 50));
    }

    if (display_name !== undefined) {
      updates.push(`display_name = $${idx++}`);
      values.push(String(display_name).trim().slice(0, 100));
    }

    if (creator_bio !== undefined) {
      updates.push(`creator_bio = $${idx++}`);
      values.push(String(creator_bio).trim().slice(0, 500));
    }

    if (avatar_url !== undefined && typeof avatar_url === 'string') {
      updates.push(`avatar_url = $${idx++}`);
      values.push(avatar_url.trim().slice(0, 500));
    }

    if (banner_url !== undefined && typeof banner_url === 'string') {
      updates.push(`banner_url = $${idx++}`);
      values.push(banner_url.trim().slice(0, 500));
    }

    if (username !== undefined) {
      const cleanUsername = String(username).trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 50);
      if (cleanUsername) {
        const uCheck = await pool.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER($1) AND id != $2", [cleanUsername, creatorId]);
        if (uCheck.rows.length > 0) {
          return res.status(400).json({ error: "Username is already taken by another account" });
        }
        updates.push(`username = $${idx++}`);
        values.push(cleanUsername);
      }
    }

    if (req.body.source_channel !== undefined) {
      const isCanonicalNaijaxxx = String(creatorId) === "458";
      const nextSource = isCanonicalNaijaxxx
        ? "-1004344719694"
        : (req.body.source_channel ? String(req.body.source_channel).trim() : null);
      updates.push(`source_channel = $${idx++}`);
      values.push(nextSource);
    }

    if (req.body.telegram_user_id !== undefined) {
      updates.push(`telegram_user_id = $${idx++}`);
      values.push(req.body.telegram_user_id ? Number(req.body.telegram_user_id) : null);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: "No fields provided to update" });
    }

    values.push(creatorId);
    const query = `
      UPDATE app_users 
      SET ${updates.join(", ")} 
      WHERE id = $${idx} 
      RETURNING id, username, email, display_name, avatar_url, banner_url, 
                creator_bio, creator_category, subscription_price, is_verified, kyc_status,
                is_creator, COALESCE(is_managed, FALSE) AS is_managed,
                COALESCE(is_userbot, FALSE) AS is_userbot,
                COALESCE(is_banned, FALSE) AS is_banned, ban_reason,
                location, website, social_links, settings,
                telegram_user_id, source_channel
    `;

    const result = await pool.query(query, values);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Creator not found" });
    }

    let creator = result.rows[0];
    if (avatar_url !== undefined || username !== undefined) {
      purgeAvatarCache([creator.id, creator.username, creator.source_channel, creator.telegram_user_id]);
    }
    if (req.body.fetch_telegram === true) {
      try {
        creator = await syncTelegramCreatorProfile(creator, pool);
      } catch (fErr) {
        console.warn("[ADMIN UPDATE CREATOR] Fetch telegram notice:", fErr.message);
      }
    }

    res.json({ success: true, creator });
  } catch (err) {
    console.error("[ADMIN UPDATE CREATOR ERROR]", err);
    res.status(500).json({ error: "Failed to update creator" });
  }
});

// 🟢 11B. SYNC SINGLE TELEGRAM CREATOR (Fetch Profile Pic & Bio from Channel)
router.post("/creator/:id/sync-telegram", authenticateToken, isAdmin, async (req, res) => {
  try {
    const creatorId = req.params.id;
    const { source_channel } = req.body;
    const existing = await pool.query("SELECT * FROM app_users WHERE id = $1", [creatorId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Creator not found" });
    }
    const creator = existing.rows[0];
    if (source_channel !== undefined) {
      creator.source_channel = source_channel ? String(source_channel).trim() : null;
    }

    if (!creator.source_channel && !creator.telegram_user_id) {
      return res.status(400).json({ 
        error: "Please enter a Telegram channel handle or link (e.g. @channel_name or https://t.me/channel_name) first." 
      });
    }

    const updated = await syncTelegramCreatorProfile(creator, pool, { throwOnError: true });
    res.json({ success: true, creator: updated, notice: updated.notice || null });
  } catch (err) {
    console.error("[ADMIN SYNC SINGLE CREATOR ERROR]", err);
    res.status(400).json({ error: err.message || "Failed to sync creator from Telegram" });
  }
});

// 🟢 11C. ADMIN KYC VERIFICATION REVIEW QUEUE
router.get("/kyc/requests", authenticateToken, isAdmin, async (req, res) => {
  try {
    const rawStatus = String(req.query.status || "pending").toLowerCase().trim();
    const allowedStatuses = ["pending", "verified", "rejected", "all"];
    const statusFilter = allowedStatuses.includes(rawStatus) ? rawStatus : "pending";
    const search = String(req.query.search || "").trim().replace(/^@/, "");
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const offset = (page - 1) * limit;

    const whereClauses = [];
    const params = [];
    let pIdx = 1;

    if (statusFilter !== "all") {
      whereClauses.push(`k.status = $${pIdx++}`);
      params.push(statusFilter);
    }

    if (search) {
      whereClauses.push(`(
        u.username ILIKE $${pIdx}
        OR u.email ILIKE $${pIdx}
        OR k.full_legal_name ILIKE $${pIdx}
        OR k.country ILIKE $${pIdx}
        OR COALESCE(k.id_number, '') ILIKE $${pIdx}
      )`);
      params.push(`%${search}%`);
      pIdx++;
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const [countsRes, rowsRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total_count,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
          COUNT(*) FILTER (WHERE status = 'verified')::int AS verified_count,
          COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected_count
        FROM creator_kyc_requests
      `),
      pool.query(
        `SELECT
           k.id, k.user_id, k.full_legal_name, k.date_of_birth, k.country,
           k.id_type, k.id_number, k.id_front_url, k.id_back_url, k.selfie_url,
           k.id_front_hash, k.selfie_hash, k.id_number_normalized,
           k.status, k.rejection_reason, k.reviewed_by, k.reviewed_at,
           k.created_at, k.updated_at,
           u.username, u.email, u.display_name, u.avatar_url,
           u.is_creator, u.is_verified, COALESCE(u.is_banned, FALSE) AS is_banned,
           COALESCE(u.email_verified, FALSE) AS email_verified,
           COALESCE(u.kyc_status, 'none') AS user_kyc_status,
           u.subscription_price, u.created_at AS user_created_at,
           rev.username AS reviewed_by_username,
           EXISTS (
             SELECT 1 FROM creator_kyc_requests k2
             WHERE k2.user_id != k.user_id
               AND (
                 (k.id_front_hash IS NOT NULL AND (k2.id_front_hash = k.id_front_hash OR k2.selfie_hash = k.id_front_hash))
                 OR (k.selfie_hash IS NOT NULL AND (k2.id_front_hash = k.selfie_hash OR k2.selfie_hash = k.selfie_hash))
               )
           ) AS has_duplicate_photo,
           EXISTS (
             SELECT 1 FROM creator_kyc_requests k3
             WHERE k3.user_id != k.user_id
               AND k.id_number_normalized IS NOT NULL
               AND LENGTH(k.id_number_normalized) >= 4
               AND k3.id_type = k.id_type
               AND k3.id_number_normalized = k.id_number_normalized
           ) AS has_duplicate_id_number,
           COUNT(*) OVER()::int AS matched_total
         FROM creator_kyc_requests k
         JOIN app_users u ON u.id = k.user_id
         LEFT JOIN app_users rev ON rev.id = k.reviewed_by
         ${whereSql}
         ORDER BY
           CASE WHEN k.status = 'pending' THEN 0 ELSE 1 END ASC,
           k.updated_at DESC
         LIMIT $${pIdx++} OFFSET $${pIdx++}`,
        [...params, limit, offset]
      )
    ]);

    const matchedTotal = rowsRes.rows[0]?.matched_total || 0;
    const requests = rowsRes.rows.map(({ matched_total, id_front_hash, selfie_hash, id_number_normalized, ...row }) => ({
      ...row,
      id_front_url: toKycProxyUrl(row.id_front_url),
      id_back_url: toKycProxyUrl(row.id_back_url),
      selfie_url: toKycProxyUrl(row.selfie_url)
    }));

    return res.json({
      requests,
      counts: countsRes.rows[0] || { total_count: 0, pending_count: 0, verified_count: 0, rejected_count: 0 },
      total: matchedTotal,
      page,
      total_pages: Math.max(1, Math.ceil(matchedTotal / limit))
    });
  } catch (err) {
    console.error("[ADMIN KYC LIST ERROR]", err);
    return res.status(500).json({ error: "Failed to load KYC verification queue" });
  }
});

// 🟢 11D. ADMIN KYC DECISION (Approve or Reject)
router.post("/kyc/:id/decision", authenticateToken, isAdmin, async (req, res) => {
  const kycId = parseInt(req.params.id, 10);
  const decision = String(req.body?.decision || "").toLowerCase().trim();
  const rawReason = String(req.body?.reason || "").trim().slice(0, 400);

  if (!Number.isFinite(kycId) || kycId <= 0) {
    return res.status(400).json({ error: "Invalid KYC request ID" });
  }
  if (!["approve", "reject"].includes(decision)) {
    return res.status(400).json({ error: "Decision must be 'approve' or 'reject'" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const existingRes = await client.query(
      `SELECT k.*, u.username, u.role, u.is_managed
       FROM creator_kyc_requests k
       JOIN app_users u ON u.id = k.user_id
       WHERE k.id = $1
       FOR UPDATE`,
      [kycId]
    );
    if (existingRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "KYC request not found" });
    }

    const kycRow = existingRes.rows[0];
    const nextStatus = decision === "approve" ? "verified" : "rejected";
    const finalReason = decision === "reject"
      ? (rawReason || "ID photo or selfie could not be verified. Please upload clear, uncropped photos matching your legal details.")
      : null;

    const updatedKycRes = await client.query(
      `UPDATE creator_kyc_requests
       SET status = $1,
           rejection_reason = $2,
           reviewed_by = $3,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [nextStatus, finalReason, req.user.id, kycId]
    );

    if (decision === "approve") {
      await client.query(
        `UPDATE app_users
         SET kyc_status = 'verified',
             kyc_verified_at = NOW(),
             kyc_rejection_reason = NULL,
             is_verified = TRUE
         WHERE id = $1`,
        [kycRow.user_id]
      );
    } else {
      await client.query(
        `UPDATE app_users
         SET kyc_status = 'rejected',
             kyc_rejection_reason = $1,
             kyc_verified_at = CASE WHEN role = 'admin' OR is_managed = TRUE THEN kyc_verified_at ELSE NULL END,
             is_verified = CASE WHEN role = 'admin' OR is_managed = TRUE THEN is_verified ELSE FALSE END
         WHERE id = $2`,
        [finalReason, kycRow.user_id]
      );
    }

    await client.query("COMMIT");

    createNotification(pool, {
      userId: kycRow.user_id,
      actorId: null,
      type: decision === "approve" ? "kyc_approved" : "kyc_rejected",
      title: decision === "approve" ? "18+ Identity KYC Approved" : "KYC Update Required",
      body: decision === "approve"
        ? "Your identity verification was approved. Open Creator & Monetization in Settings to set your pricing and publish VIP drops."
        : finalReason,
      entityId: String(kycId)
    });

    const outRow = updatedKycRes.rows[0];
    return res.json({
      success: true,
      request: {
        ...outRow,
        id_front_url: toKycProxyUrl(outRow.id_front_url),
        id_back_url: toKycProxyUrl(outRow.id_back_url),
        selfie_url: toKycProxyUrl(outRow.selfie_url)
      }
    });
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    console.error("[ADMIN KYC DECISION ERROR]", err);
    return res.status(500).json({ error: "Failed to process KYC decision" });
  } finally {
    client.release();
  }
});

// 🟢 GLOBAL DATABASE SEARCH
router.get("/search", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.json({ users: [], videos: [], transactions: [], creators: [] });

    const cleanQ = q.replace(/^@/, '').trim();
    const searchParam = `%${cleanQ}%`;

    // Query all core tables simultaneously including creators
    const [usersRes, videosRes, txRes, creatorsRes] = await Promise.all([
      pool.query(`SELECT app_users.*, ${IS_VIP_USER_SQL("app_users")} AS is_premium, ${ACTIVE_VIP_SUBS_COUNT_SQL("app_users")} AS active_subscriptions_count FROM app_users WHERE username ILIKE $1 OR email ILIKE $1 LIMIT 20`, [searchParam]),
      
      pool.query(`SELECT * FROM videos WHERE caption ILIKE $1 OR category ILIKE $1 LIMIT 20`, [searchParam]),
      
      pool.query(`
        SELECT 
          t.*, 
          t.expected_amount AS amount, 
          COALESCE(t.status, 'PENDING') AS payment_method, 
          u.username, 
          u.email 
        FROM transactions t 
        LEFT JOIN app_users u ON t.app_user_id = u.id 
        WHERE u.username ILIKE $1 OR u.email ILIKE $1 OR t.status ILIKE $1 OR t.sender_name ILIKE $1
        LIMIT 20
      `, [searchParam]),

      pool.query(`
        SELECT id, username, email, display_name, avatar_url, creator_category, subscription_price, is_verified, is_creator, COALESCE(is_managed, false) as is_managed
        FROM app_users
        WHERE (is_creator = true OR subscription_price > 0 OR is_managed = true)
          AND (username ILIKE $1 OR display_name ILIKE $1 OR creator_category ILIKE $1 OR creator_bio ILIKE $1)
        LIMIT 20
      `, [searchParam])
    ]);

    // Format videos to include thumbnails so the search results show images
    const formattedVideos = videosRes.rows.map(v => {
      let thumbUrl = "";
      if (v.cloudflare_id && v.cloudflare_id !== "none" && !v.cloudflare_id.startsWith("r2:")) {
        thumbUrl = `https://videodelivery.net/${v.cloudflare_id.split('?')[0]}/thumbnails/thumbnail.jpg?time=1s&height=600`;
      } else {
        const baseUrl = process.env.API_BASE_URL || 'https://naijahomemade.com';
        thumbUrl = `${baseUrl}/api/thumbnail?chat_id=${v.chat_id}&message_id=${v.message_id}`;
      }
      return { ...v, thumbnail_url: thumbUrl };
    });

    res.json({
      users: usersRes.rows,
      videos: formattedVideos,
      transactions: txRes.rows,
      creators: creatorsRes.rows
    });
  } catch (err) {
    console.error("Global search failed:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

function buildReportsWhere(status = "pending", timeWindow = null) {
  const whereClauses = [];
  const queryParams = [];
  if (status === "actioned_deleted" || status === "dismissed" || status === "actioned_banned") {
    queryParams.push(status);
    whereClauses.push(`r.status = $${queryParams.length}`);
  } else if (status === "resolved") {
    whereClauses.push(`r.status IN ('actioned_deleted', 'actioned_banned', 'dismissed')`);
  } else if (status !== "all") {
    whereClauses.push(`r.status = 'pending'`);
  }
  appendSqlTimeBounds('r.created_at', timeWindow, whereClauses, queryParams);
  return {
    statusClause: whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    queryParams
  };
}

// 🟢 12. GET REPORTS (With Status Filtering & Aggregate Counts)
router.get("/reports", authenticateToken, isAdmin, async (req, res) => {
  try {
    const status = req.query.status || "pending";
    const { statusClause, queryParams } = buildReportsWhere(status);

    const reports = await pool.query(`
      SELECT r.*, 
             v.caption, v.category, v.views, v.cloudflare_id, v.chat_id, v.status as video_status,
             u.username as uploader_username, u.display_name as uploader_display_name,
             rep.username as reporter_username, rep.email as reporter_email
      FROM video_reports r
      LEFT JOIN videos v ON (r.message_id = v.message_id OR r.message_id = v.id::text)
      LEFT JOIN app_users u ON (v.uploader_id = u.id OR v.uploader_id = u.telegram_user_id)
      LEFT JOIN app_users rep ON r.reporter_id = rep.id
      ${statusClause}
      ORDER BY r.created_at DESC
      LIMIT 100
    `, queryParams);

    const countsRes = await pool.query(`
      SELECT 
        COUNT(*) FILTER (WHERE status = 'pending') as pending_count,
        COUNT(*) FILTER (WHERE status = 'actioned_deleted' OR status = 'actioned_banned') as actioned_count,
        COUNT(*) FILTER (WHERE status = 'dismissed') as dismissed_count,
        COUNT(*) as total_count
      FROM video_reports
    `);

    res.json({ 
      success: true, 
      reports: reports.rows,
      counts: countsRes.rows[0]
    });
  } catch (err) {
    console.error("[GET REPORTS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch reports" });
  }
});

// 🟢 13. DISMISS REPORT
router.post("/reports/:id/dismiss", authenticateToken, isAdmin, async (req, res) => {
  try {
    const reportId = req.params.id;
    await pool.query("UPDATE video_reports SET status = 'dismissed' WHERE id = $1", [reportId]);
    res.json({ success: true, message: "Report dismissed." });
  } catch (err) {
    res.status(500).json({ error: "Failed to dismiss report" });
  }
});

// 🟢 14. ACTION REPORT: DELETE VIDEO (Cascade Purge + R2 Asset Deletion)
router.post("/reports/:id/delete-video", authenticateToken, isAdmin, async (req, res) => {
  try {
    const reportId = req.params.id;
    const rRes = await pool.query("SELECT message_id FROM video_reports WHERE id = $1", [reportId]);
    if (rRes.rows.length === 0) {
      return res.json({ success: true, message: "Report already resolved or video deleted." });
    }

    const message_id = rRes.rows[0].message_id;

    // Purge video, album siblings, interactions, and Cloudflare R2 media
    const purgeRes = await purgeVideoAndInteractions(message_id);

    // Explicitly update report status to actioned_deleted
    await pool.query("UPDATE video_reports SET status = 'actioned_deleted' WHERE id = $1", [reportId]);

    res.json({ 
      success: true, 
      message: "Video and Cloudflare R2 assets permanently deleted, and report marked resolved.",
      deletedCount: purgeRes.deletedCount,
      targetMessageId: message_id
    });
  } catch (err) {
    console.error("[REPORT DELETE-VIDEO ERROR]", err);
    res.status(500).json({ error: "Failed to delete reported video" });
  }
});

// 🟢 15. ACTION REPORT: BAN CREATOR & DELETE VIDEO
router.post("/reports/:id/ban-creator", authenticateToken, isAdmin, async (req, res) => {
  try {
    const reportId = req.params.id;
    const rRes = await pool.query(`
      SELECT r.message_id, v.uploader_id 
      FROM video_reports r
      LEFT JOIN videos v ON (r.message_id = v.message_id OR r.message_id = v.id::text)
      WHERE r.id = $1
    `, [reportId]);

    if (rRes.rows.length === 0) {
      return res.json({ success: true, message: "Report already resolved." });
    }

    const { message_id, uploader_id } = rRes.rows[0];

    if (uploader_id) {
      await pool.query(
        "UPDATE app_users SET is_banned = TRUE, ban_reason = 'Suspended for abusive content' WHERE id = $1 OR telegram_user_id = $1",
        [uploader_id]
      );
    }

    if (message_id) {
      await purgeVideoAndInteractions(message_id);
    }

    await pool.query("UPDATE video_reports SET status = 'actioned_banned' WHERE id = $1", [reportId]);

    res.json({ 
      success: true, 
      message: "Creator banned and reported video permanently deleted.",
      targetMessageId: message_id
    });
  } catch (err) {
    console.error("[REPORT BAN-CREATOR ERROR]", err);
    res.status(500).json({ error: "Failed to ban creator" });
  }
});

async function fetchStoryAnalyticsData({ recentLimit = 30, timeWindow = null } = {}) {
  const safeRecentLimit = Math.min(25000, Math.max(10, Number(recentLimit) || 30));
  const summaryClauses = [];
  const summaryParams = [];
  appendSqlTimeBounds("viewed_at", timeWindow, summaryClauses, summaryParams);
  const summaryWhere = summaryClauses.length ? `WHERE ${summaryClauses.join(" AND ")}` : "";

  const crClauses = [];
  const crParams = [];
  appendSqlTimeBounds("cs.created_at", timeWindow, crClauses, crParams);
  const crWhere = crClauses.length ? `WHERE ${crClauses.join(" AND ")}` : "";

  const rvClauses = [];
  const rvParams = [];
  appendSqlTimeBounds("csv.viewed_at", timeWindow, rvClauses, rvParams);
  const rvWhere = rvClauses.length ? `WHERE ${rvClauses.join(" AND ")}` : "";

  const [summaryRes, creatorsRes, recentViewsRes] = await Promise.all([
    pool.query(`
      SELECT 
        COUNT(*) as total_views,
        COUNT(*) FILTER (WHERE viewed_at >= NOW() - INTERVAL '24 hours') as views_24h,
        COUNT(*) FILTER (WHERE viewed_at >= NOW() - INTERVAL '7 days') as views_7d,
        COUNT(*) FILTER (WHERE viewed_at >= NOW() - INTERVAL '30 days') as views_30d,
        COUNT(DISTINCT user_id) as unique_viewers_total,
        COUNT(DISTINCT user_id) FILTER (WHERE viewed_at >= NOW() - INTERVAL '24 hours') as unique_viewers_24h
      FROM creator_story_views
      ${summaryWhere}
    `, summaryParams),
    pool.query(`
      SELECT 
        cs.creator_id,
        cs.username as creator_username,
        COALESCE(u.display_name, cs.username) as display_name,
        u.avatar_url,
        COALESCE(u.creator_category, 'Creator') as creator_category,
        COALESCE(u.is_verified, false) as is_verified,
        COALESCE(u.is_managed, false) as is_managed,
        COUNT(DISTINCT cs.id)::int as total_stories_posted,
        COUNT(DISTINCT cs.id) FILTER (WHERE cs.expires_at > NOW() AND cs.is_active = true)::int as active_stories,
        COUNT(csv.id)::int as total_views,
        COUNT(csv.id) FILTER (WHERE csv.viewed_at >= NOW() - INTERVAL '24 hours')::int as views_24h,
        COUNT(csv.id) FILTER (WHERE csv.viewed_at >= NOW() - INTERVAL '7 days')::int as views_7d,
        COUNT(csv.id) FILTER (WHERE csv.viewed_at >= NOW() - INTERVAL '30 days')::int as views_30d,
        COUNT(DISTINCT csv.user_id)::int as unique_viewers,
        MAX(cs.created_at) as last_story_at
      FROM creator_stories cs
      LEFT JOIN app_users u ON cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id) OR LOWER(u.username) = LOWER(cs.username)
      LEFT JOIN creator_story_views csv ON csv.story_id = cs.id
      ${crWhere}
      GROUP BY cs.creator_id, cs.username, u.display_name, u.avatar_url, u.creator_category, u.is_verified, u.is_managed
      ORDER BY total_views DESC
    `, crParams),
    pool.query(`
      SELECT 
        csv.id as view_id,
        csv.story_id,
        csv.viewed_at,
        u.id as user_id,
        u.username as viewer_username,
        u.display_name as viewer_display_name,
        u.email as viewer_email,
        u.avatar_url as viewer_avatar_url,
        ${IS_VIP_USER_SQL("u")} as viewer_is_premium,
        cs.creator_id,
        COALESCE(cs.username, cu.username) as creator_username,
        COALESCE(cu.display_name, cs.username) as creator_display_name,
        cs.sound_title,
        cs.video_url,
        cs.thumbnail_url,
        cs.duration,
        CASE WHEN cs.expires_at > NOW() AND cs.is_active = true THEN true ELSE false END as is_currently_active
      FROM creator_story_views csv
      LEFT JOIN app_users u ON csv.user_id = u.id
      JOIN creator_stories cs ON csv.story_id = cs.id
      LEFT JOIN app_users cu ON cs.creator_id = cu.id OR (cu.telegram_user_id IS NOT NULL AND cs.creator_id = cu.telegram_user_id)
      ${rvWhere}
      ORDER BY csv.viewed_at DESC
      LIMIT $${rvParams.length + 1}
    `, [...rvParams, safeRecentLimit])
  ]);

  const storiesCountRes = await pool.query(`
    SELECT 
      COUNT(*)::int as total_stories,
      COUNT(*) FILTER (WHERE expires_at > NOW() AND is_active = true)::int as active_stories,
      COUNT(DISTINCT creator_id) FILTER (WHERE expires_at > NOW() AND is_active = true)::int as active_creators
    FROM creator_stories
  `);

  const summary = summaryRes.rows[0];
  const storiesCount = storiesCountRes.rows[0];

  return {
    summary: {
      total_views: parseInt(summary.total_views || 0),
      views_24h: parseInt(summary.views_24h || 0),
      views_7d: parseInt(summary.views_7d || 0),
      views_30d: parseInt(summary.views_30d || 0),
      unique_viewers_total: parseInt(summary.unique_viewers_total || 0),
      unique_viewers_24h: parseInt(summary.unique_viewers_24h || 0),
      total_stories_count: parseInt(storiesCount.total_stories || 0),
      active_stories_count: parseInt(storiesCount.active_stories || 0),
      active_creators_count: parseInt(storiesCount.active_creators || 0),
      avg_views_per_story: storiesCount.total_stories > 0 
        ? (parseInt(summary.total_views || 0) / parseInt(storiesCount.total_stories)).toFixed(1)
        : 0
    },
    creators: creatorsRes.rows,
    recent_views: recentViewsRes.rows
  };
}

function buildStoriesWhere({ status, creator, search, timeWindow = null }) {
  const whereClauses = [];
  const params = [];

  if (status === 'active') {
    whereClauses.push(`cs.expires_at > NOW() AND cs.is_active = true`);
  } else if (status === 'expired') {
    whereClauses.push(`(cs.expires_at <= NOW() OR cs.is_active = false)`);
  }
  if (creator && creator !== 'all') {
    params.push(creator);
    whereClauses.push(`(LOWER(cs.username) = LOWER($${params.length}) OR LOWER(u.username) = LOWER($${params.length}))`);
  }
  if (search) {
    params.push(`%${search}%`);
    whereClauses.push(`(cs.username ILIKE $${params.length} OR cs.sound_title ILIKE $${params.length} OR u.display_name ILIKE $${params.length})`);
  }
  appendSqlTimeBounds('cs.created_at', timeWindow, whereClauses, params);
  return {
    whereSql: whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    params
  };
}

// 🟢 16. STORY VIEWS & STATUS INTELLIGENCE (Executive Story Analytics)
router.get("/story-analytics", authenticateToken, isAdmin, async (req, res) => {
  try {
    const payload = await fetchStoryAnalyticsData({ recentLimit: 30 });
    res.json(payload);
  } catch (err) {
    console.error("[ADMIN STORY ANALYTICS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch story analytics" });
  }
});

// 🟢 17. GET DETAILED STORIES (With Status, Remaining Time, View Counts & Pagination)
router.get("/stories", authenticateToken, isAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit) || 25));
    const offset = (page - 1) * limit;
    const status = req.query.status; // 'active' | 'expired' | 'all'
    const creator = req.query.creator ? req.query.creator.trim() : null;
    const search = req.query.search ? req.query.search.trim() : null;

    const { whereSql, params } = buildStoriesWhere({ status, creator, search });
    const nextIdx = params.length + 1;

    const countRes = await pool.query(`
      SELECT COUNT(*) 
      FROM creator_stories cs
      LEFT JOIN app_users u ON cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id) OR LOWER(u.username) = LOWER(cs.username)
      ${whereSql}
    `, params);
    const total = parseInt(countRes.rows[0].count);

    const storiesRes = await pool.query(`
      SELECT 
        cs.id,
        cs.creator_id,
        COALESCE(cs.username, u.username) as username,
        COALESCE(u.display_name, cs.username) as display_name,
        u.avatar_url,
        COALESCE(u.is_verified, false) as is_verified,
        cs.video_url,
        cs.thumbnail_url,
        cs.duration,
        cs.sound_title,
        cs.created_at,
        cs.expires_at,
        cs.is_active,
        CASE WHEN cs.expires_at > NOW() AND cs.is_active = true THEN true ELSE false END as is_currently_active,
        GREATEST(0, EXTRACT(EPOCH FROM (cs.expires_at - NOW())))::int as seconds_remaining,
        (SELECT COUNT(*)::int FROM creator_story_views csv WHERE csv.story_id = cs.id) as view_count,
        (SELECT COUNT(*)::int FROM creator_story_views csv WHERE csv.story_id = cs.id AND csv.viewed_at >= NOW() - INTERVAL '24 hours') as views_24h,
        (SELECT COUNT(DISTINCT user_id)::int FROM creator_story_views csv WHERE csv.story_id = cs.id) as unique_viewers
      FROM creator_stories cs
      LEFT JOIN app_users u ON cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id) OR LOWER(u.username) = LOWER(cs.username)
      ${whereSql}
      ORDER BY cs.created_at DESC
      LIMIT $${nextIdx} OFFSET $${nextIdx + 1}
    `, [...params, limit, offset]);

    res.json({
      stories: storiesRes.rows,
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit)
    });
  } catch (err) {
    console.error("[ADMIN STORIES LIST ERROR]", err);
    res.status(500).json({ error: "Failed to fetch stories" });
  }
});

// 🟢 18. GET STORY VIEWERS (List of Users Who Watched a Specific Story)
router.get("/stories/:id/viewers", authenticateToken, isAdmin, async (req, res) => {
  try {
    const storyId = req.params.id;

    // Fetch story info
    const storyQuery = await pool.query(`
      SELECT 
        cs.id,
        cs.creator_id,
        COALESCE(cs.username, u.username) as username,
        COALESCE(u.display_name, cs.username) as display_name,
        u.avatar_url,
        u.is_verified,
        cs.video_url,
        cs.thumbnail_url,
        cs.duration,
        cs.sound_title,
        cs.created_at,
        cs.expires_at,
        CASE WHEN cs.expires_at > NOW() AND cs.is_active = true THEN true ELSE false END as is_currently_active,
        (SELECT COUNT(*)::int FROM creator_story_views csv WHERE csv.story_id = cs.id) as total_views,
        (SELECT COUNT(DISTINCT user_id)::int FROM creator_story_views csv WHERE csv.story_id = cs.id) as unique_viewers
      FROM creator_stories cs
      LEFT JOIN app_users u ON cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id) OR LOWER(u.username) = LOWER(cs.username)
      WHERE cs.id = $1
    `, [storyId]);

    if (storyQuery.rows.length === 0) {
      return res.status(404).json({ error: "Story not found" });
    }

    const viewersQuery = await pool.query(`
      SELECT 
        csv.id as view_id,
        csv.story_id,
        csv.viewed_at,
        u.id as user_id,
        u.username,
        u.display_name,
        u.email,
        u.avatar_url,
        u.role,
        ${IS_VIP_USER_SQL("u")} AS is_premium
      FROM creator_story_views csv
      LEFT JOIN app_users u ON csv.user_id = u.id
      WHERE csv.story_id = $1
      ORDER BY csv.viewed_at DESC
    `, [storyId]);

    res.json({
      story: storyQuery.rows[0],
      viewers: viewersQuery.rows
    });
  } catch (err) {
    console.error("[ADMIN STORY VIEWERS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch story viewers" });
  }
});

// 🟢 19. GET CREATOR STORY VIEWERS (All Users Who Watched Any Story by a Creator)
router.get("/creators/:username/story-viewers", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { username } = req.params;

    const viewersQuery = await pool.query(`
      SELECT 
        csv.id as view_id,
        csv.story_id,
        csv.viewed_at,
        cs.sound_title,
        cs.created_at as story_created_at,
        cs.duration,
        u.id as user_id,
        u.username,
        u.display_name,
        u.email,
        u.avatar_url,
        u.role,
        ${IS_VIP_USER_SQL("u")} AS is_premium
      FROM creator_story_views csv
      JOIN creator_stories cs ON csv.story_id = cs.id
      LEFT JOIN app_users u ON csv.user_id = u.id
      WHERE LOWER(cs.username) = LOWER($1)
      ORDER BY csv.viewed_at DESC
      LIMIT 100
    `, [username]);

    res.json({
      creator: username,
      viewers: viewersQuery.rows
    });
  } catch (err) {
    console.error("[ADMIN CREATOR STORY VIEWERS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch creator story viewers" });
  }
});

// 🟢 20. USERBOT FLEET INTELLIGENCE & AUTONOMOUS ENGAGEMENT TELEMETRY
async function fetchAdminUserbotsData({ timeWindow = null, recentLimit = 60 } = {}) {
  const safeRecentLimit = Math.min(25000, Math.max(10, Number(recentLimit) || 60));
  const perLegLimit = Math.min(5000, Math.max(15, safeRecentLimit));

  const ubClauses = [];
  const ubParams = [];
  appendSqlTimeBounds("u.created_at", timeWindow, ubClauses, ubParams);
  const ubAnd = ubClauses.length ? `AND ${ubClauses.join(" AND ")}` : "";

  const actParams = [];
  let startCond = () => "TRUE";
  let endCond = () => "TRUE";
  if (timeWindow?.isBounded && timeWindow.startAt) {
    actParams.push(timeWindow.startAt);
    const sIdx = actParams.length;
    startCond = (col) => `${col} >= $${sIdx}::timestamptz::timestamp`;
  }
  if (timeWindow?.isBounded && timeWindow.endAt) {
    actParams.push(timeWindow.endAt);
    const eIdx = actParams.length;
    endCond = (col) => `${col} <= $${eIdx}::timestamptz::timestamp`;
  }
  const legTime = (col) => `${startCond(col)} AND ${endCond(col)}`;
  const legLimitIdx = actParams.length + 1;
  const outerLimitIdx = actParams.length + 2;

  const [botsRes, statsRes, activityRes] = await Promise.all([
    pool.query(`
      WITH target_userbots AS (
        SELECT
          u.id,
          u.username,
          u.email,
          COALESCE(u.display_name, u.username) AS display_name,
          CASE
            WHEN u.avatar_url IS NOT NULL AND u.avatar_url != '' AND u.avatar_url NOT LIKE '%default-avatar%' THEN u.avatar_url
            WHEN u.source_channel IS NOT NULL AND u.source_channel != '' THEN '/api/avatar?user_id=' || u.source_channel
            ELSE '/api/avatar?username=' || u.username
          END AS avatar_url,
          u.banner_url,
          u.creator_bio,
          u.source_channel,
          COALESCE(u.location, '') AS location,
          COALESCE(u.social_links, '{}'::jsonb) AS social_links,
          COALESCE(u.is_banned, false) AS is_banned,
          COALESCE(u.ban_reason, '') AS ban_reason,
          u.created_at
        FROM app_users u
        WHERE COALESCE(u.is_userbot, false) = true
          ${ubAnd}
      ),
      video_stats AS (
        SELECT
          v.uploader_id AS userbot_id,
          COUNT(*)::int AS posts_count,
          COUNT(*) FILTER (WHERE v.created_at >= NOW() - INTERVAL '24 hours')::int AS posts_24h,
          COALESCE(SUM(v.views), 0)::bigint AS total_views,
          MAX(v.created_at) AS last_posted_at
        FROM videos v
        WHERE v.uploader_id IN (SELECT id::bigint FROM target_userbots)
        GROUP BY v.uploader_id
      ),
      likes_stats AS (
        SELECT
          l.user_id,
          COUNT(*)::int AS likes_count,
          COUNT(*) FILTER (WHERE l.created_at >= NOW() - INTERVAL '24 hours')::int AS likes_24h,
          MAX(l.created_at) AS last_at
        FROM likes l
        WHERE l.user_id IN (SELECT id FROM target_userbots)
        GROUP BY l.user_id
      ),
      saves_stats AS (
        SELECT
          s.user_id,
          COUNT(*)::int AS saves_count,
          COUNT(*) FILTER (WHERE s.created_at >= NOW() - INTERVAL '24 hours')::int AS saves_24h,
          MAX(s.created_at) AS last_at
        FROM saves s
        WHERE s.user_id IN (SELECT id FROM target_userbots)
        GROUP BY s.user_id
      ),
      reposts_stats AS (
        SELECT
          rp.user_id,
          COUNT(*)::int AS reposts_count,
          COUNT(*) FILTER (WHERE rp.created_at >= NOW() - INTERVAL '24 hours')::int AS reposts_24h,
          MAX(rp.created_at) AS last_at
        FROM reposts rp
        WHERE rp.user_id IN (SELECT id FROM target_userbots)
        GROUP BY rp.user_id
      ),
      comments_stats AS (
        SELECT
          c.user_id,
          COUNT(*)::int AS comments_count,
          COUNT(*) FILTER (WHERE c.created_at >= NOW() - INTERVAL '24 hours')::int AS comments_24h,
          MAX(c.created_at) AS last_at
        FROM comments c
        WHERE c.user_id IN (SELECT id FROM target_userbots)
        GROUP BY c.user_id
      ),
      following_stats AS (
        SELECT
          cf.follower_id AS user_id,
          COUNT(*)::int AS following_count,
          COUNT(*) FILTER (WHERE cf.created_at >= NOW() - INTERVAL '24 hours')::int AS follows_24h,
          MAX(cf.created_at) AS last_at
        FROM creator_follows cf
        WHERE cf.follower_id IN (SELECT id FROM target_userbots)
        GROUP BY cf.follower_id
      ),
      follower_stats AS (
        SELECT
          cf.creator_id AS user_id,
          COUNT(*)::int AS followers_count
        FROM creator_follows cf
        WHERE cf.creator_id IN (SELECT id::bigint FROM target_userbots)
        GROUP BY cf.creator_id
      )
      SELECT
        tu.*,
        COALESCE(vs.posts_count, 0)::int AS posts_count,
        COALESCE(vs.posts_24h, 0)::int AS posts_24h,
        COALESCE(vs.total_views, 0)::bigint AS total_views,
        vs.last_posted_at,
        COALESCE(ls.likes_count, 0)::int AS likes_count,
        COALESCE(ls.likes_24h, 0)::int AS likes_24h,
        COALESCE(ss.saves_count, 0)::int AS saves_count,
        COALESCE(ss.saves_24h, 0)::int AS saves_24h,
        COALESCE(rs.reposts_count, 0)::int AS reposts_count,
        COALESCE(rs.reposts_24h, 0)::int AS reposts_24h,
        COALESCE(cs.comments_count, 0)::int AS comments_count,
        COALESCE(cs.comments_24h, 0)::int AS comments_24h,
        COALESCE(fgs.following_count, 0)::int AS following_count,
        COALESCE(fgs.follows_24h, 0)::int AS follows_24h,
        COALESCE(fls.followers_count, 0)::int AS followers_count,
        GREATEST(
          vs.last_posted_at,
          ls.last_at,
          ss.last_at,
          rs.last_at,
          cs.last_at,
          fgs.last_at
        ) AS last_action_at
      FROM target_userbots tu
      LEFT JOIN video_stats vs ON vs.userbot_id = tu.id::bigint
      LEFT JOIN likes_stats ls ON ls.user_id = tu.id
      LEFT JOIN saves_stats ss ON ss.user_id = tu.id
      LEFT JOIN reposts_stats rs ON rs.user_id = tu.id
      LEFT JOIN comments_stats cs ON cs.user_id = tu.id
      LEFT JOIN following_stats fgs ON fgs.user_id = tu.id
      LEFT JOIN follower_stats fls ON fls.user_id = tu.id::bigint
      ORDER BY COALESCE(vs.posts_count, 0) DESC, tu.created_at DESC
    `, ubParams),
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true) AS total_userbots,
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true AND COALESCE(is_banned, false) = false) AS active_userbots,
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, false) = true AND is_banned = true) AS banned_userbots,
        (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_posts,
        (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND v.created_at >= NOW() - INTERVAL '24 hours') AS posts_24h,
        (SELECT COALESCE(SUM(v.views), 0)::bigint FROM videos v JOIN app_users u ON v.uploader_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_views,
        (SELECT COUNT(*)::int FROM likes l JOIN app_users u ON l.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_likes,
        (SELECT COUNT(*)::int FROM likes l JOIN app_users u ON l.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND l.created_at >= NOW() - INTERVAL '24 hours') AS likes_24h,
        (SELECT COUNT(*)::int FROM comments c JOIN app_users u ON c.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_comments,
        (SELECT COUNT(*)::int FROM comments c JOIN app_users u ON c.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND c.created_at >= NOW() - INTERVAL '24 hours') AS comments_24h,
        (SELECT COUNT(*)::int FROM reposts rp JOIN app_users u ON rp.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_reposts,
        (SELECT COUNT(*)::int FROM reposts rp JOIN app_users u ON rp.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND rp.created_at >= NOW() - INTERVAL '24 hours') AS reposts_24h,
        (SELECT COUNT(*)::int FROM saves s JOIN app_users u ON s.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_saves,
        (SELECT COUNT(*)::int FROM saves s JOIN app_users u ON s.user_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND s.created_at >= NOW() - INTERVAL '24 hours') AS saves_24h,
        (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_follows,
        (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON cf.follower_id = u.id WHERE COALESCE(u.is_userbot, false) = true AND cf.created_at >= NOW() - INTERVAL '24 hours') AS follows_24h,
        (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON cf.creator_id = u.id WHERE COALESCE(u.is_userbot, false) = true) AS total_followers
    `),
    pool.query(`
      WITH recent_events AS (
        (SELECT
          ('post-' || v.id::text)::text AS activity_id,
          'post'::text AS action_type,
          u.id::int AS userbot_id,
          u.username::text AS userbot_username,
          COALESCE(u.display_name, u.username)::text AS userbot_display_name,
          u.avatar_url::text AS userbot_avatar,
          v.message_id::text AS target_id,
          COALESCE(NULLIF(TRIM(v.caption), ''), 'Community Video #' || v.message_id)::text AS target_label,
          COALESCE(v.category, 'community')::text AS detail,
          v.created_at::timestamp AS created_at
         FROM videos v
         JOIN app_users u ON v.uploader_id = u.id
         WHERE COALESCE(u.is_userbot, false) = true AND ${legTime("v.created_at")}
         ORDER BY v.created_at DESC LIMIT $${legLimitIdx})
        UNION ALL
        (SELECT
          ('comment-' || c.id::text)::text AS activity_id,
          'comment'::text AS action_type,
          u.id::int AS userbot_id,
          u.username::text AS userbot_username,
          COALESCE(u.display_name, u.username)::text AS userbot_display_name,
          u.avatar_url::text AS userbot_avatar,
          c.message_id::text AS target_id,
          COALESCE(NULLIF(TRIM(v.caption), ''), 'Video #' || c.message_id)::text AS target_label,
          LEFT(COALESCE(c.content, ''), 200)::text AS detail,
          c.created_at::timestamp AS created_at
         FROM comments c
         JOIN app_users u ON c.user_id = u.id
         LEFT JOIN videos v ON v.message_id = c.message_id
         WHERE COALESCE(u.is_userbot, false) = true AND ${legTime("c.created_at")}
         ORDER BY c.created_at DESC LIMIT $${legLimitIdx})
        UNION ALL
        (SELECT
          ('repost-' || rp.id::text)::text AS activity_id,
          'repost'::text AS action_type,
          u.id::int AS userbot_id,
          u.username::text AS userbot_username,
          COALESCE(u.display_name, u.username)::text AS userbot_display_name,
          u.avatar_url::text AS userbot_avatar,
          rp.message_id::text AS target_id,
          COALESCE(NULLIF(TRIM(v.caption), ''), 'Video #' || rp.message_id)::text AS target_label,
          COALESCE(v.category, '')::text AS detail,
          rp.created_at::timestamp AS created_at
         FROM reposts rp
         JOIN app_users u ON rp.user_id = u.id
         LEFT JOIN videos v ON v.message_id = rp.message_id
         WHERE COALESCE(u.is_userbot, false) = true AND ${legTime("rp.created_at")}
         ORDER BY rp.created_at DESC LIMIT $${legLimitIdx})
        UNION ALL
        (SELECT
          ('like-' || l.id::text)::text AS activity_id,
          'like'::text AS action_type,
          u.id::int AS userbot_id,
          u.username::text AS userbot_username,
          COALESCE(u.display_name, u.username)::text AS userbot_display_name,
          u.avatar_url::text AS userbot_avatar,
          l.message_id::text AS target_id,
          COALESCE(NULLIF(TRIM(v.caption), ''), 'Video #' || l.message_id)::text AS target_label,
          COALESCE(v.category, '')::text AS detail,
          l.created_at::timestamp AS created_at
         FROM likes l
         JOIN app_users u ON l.user_id = u.id
         LEFT JOIN videos v ON v.message_id = l.message_id
         WHERE COALESCE(u.is_userbot, false) = true AND ${legTime("l.created_at")}
         ORDER BY l.created_at DESC LIMIT $${legLimitIdx})
        UNION ALL
        (SELECT
          ('save-' || s.id::text)::text AS activity_id,
          'save'::text AS action_type,
          u.id::int AS userbot_id,
          u.username::text AS userbot_username,
          COALESCE(u.display_name, u.username)::text AS userbot_display_name,
          u.avatar_url::text AS userbot_avatar,
          s.message_id::text AS target_id,
          COALESCE(NULLIF(TRIM(v.caption), ''), 'Video #' || s.message_id)::text AS target_label,
          COALESCE(v.category, '')::text AS detail,
          s.created_at::timestamp AS created_at
         FROM saves s
         JOIN app_users u ON s.user_id = u.id
         LEFT JOIN videos v ON v.message_id = s.message_id
         WHERE COALESCE(u.is_userbot, false) = true AND ${legTime("s.created_at")}
         ORDER BY s.created_at DESC LIMIT $${legLimitIdx})
        UNION ALL
        (SELECT
          ('follow-' || cf.id::text)::text AS activity_id,
          'follow'::text AS action_type,
          u.id::int AS userbot_id,
          u.username::text AS userbot_username,
          COALESCE(u.display_name, u.username)::text AS userbot_display_name,
          u.avatar_url::text AS userbot_avatar,
          cf.creator_id::text AS target_id,
          ('@' || COALESCE(tu.username, 'user_' || cf.creator_id::text))::text AS target_label,
          (CASE WHEN COALESCE(tu.is_userbot, false) THEN 'Userbot' WHEN COALESCE(tu.is_creator, false) THEN 'Creator' ELSE 'Member' END)::text AS detail,
          cf.created_at::timestamp AS created_at
         FROM creator_follows cf
         JOIN app_users u ON cf.follower_id = u.id
         LEFT JOIN app_users tu ON cf.creator_id = tu.id
         WHERE COALESCE(u.is_userbot, false) = true AND ${legTime("cf.created_at")}
         ORDER BY cf.created_at DESC LIMIT $${legLimitIdx})
      )
      SELECT * FROM recent_events
      ORDER BY created_at DESC
      LIMIT $${outerLimitIdx}
    `, [...actParams, perLegLimit, safeRecentLimit])
  ]);

  const userbots = botsRes.rows.map((b) => {
    const postsCount = Number(b.posts_count || 0);
    const posts24h = Number(b.posts_24h || 0);
    const likesCount = Number(b.likes_count || 0);
    const likes24h = Number(b.likes_24h || 0);
    const savesCount = Number(b.saves_count || 0);
    const saves24h = Number(b.saves_24h || 0);
    const repostsCount = Number(b.reposts_count || 0);
    const reposts24h = Number(b.reposts_24h || 0);
    const commentsCount = Number(b.comments_count || 0);
    const comments24h = Number(b.comments_24h || 0);
    const followingCount = Number(b.following_count || 0);
    const follows24h = Number(b.follows_24h || 0);
    const followersCount = Number(b.followers_count || 0);
    return {
      ...b,
      status: b.is_banned ? "Suspended" : "Active",
      posts_count: postsCount,
      posts_24h: posts24h,
      total_views: Number(b.total_views || 0),
      likes_count: likesCount,
      likes_24h: likes24h,
      saves_count: savesCount,
      saves_24h: saves24h,
      reposts_count: repostsCount,
      reposts_24h: reposts24h,
      comments_count: commentsCount,
      comments_24h: comments24h,
      following_count: followingCount,
      follows_24h: follows24h,
      followers_count: followersCount,
      engagements_24h: likes24h + saves24h + reposts24h + comments24h + follows24h,
      total_engagements: likesCount + savesCount + repostsCount + commentsCount + followingCount
    };
  });

  const st = statsRes.rows[0] || {};
  const stats = {
    total_userbots: Number(st.total_userbots || 0),
    active_userbots: Number(st.active_userbots || 0),
    banned_userbots: Number(st.banned_userbots || 0),
    total_posts: Number(st.total_posts || 0),
    posts_24h: Number(st.posts_24h || 0),
    total_views: Number(st.total_views || 0),
    total_likes: Number(st.total_likes || 0),
    likes_24h: Number(st.likes_24h || 0),
    total_comments: Number(st.total_comments || 0),
    comments_24h: Number(st.comments_24h || 0),
    total_reposts: Number(st.total_reposts || 0),
    reposts_24h: Number(st.reposts_24h || 0),
    total_saves: Number(st.total_saves || 0),
    saves_24h: Number(st.saves_24h || 0),
    total_follows: Number(st.total_follows || 0),
    follows_24h: Number(st.follows_24h || 0),
    total_followers: Number(st.total_followers || 0)
  };

  return { userbots, stats, recent_activity: activityRes.rows || [] };
}

router.get("/userbots", authenticateToken, isAdmin, async (req, res) => {
  try {
    const data = await fetchAdminUserbotsData({ recentLimit: 60 });
    res.json({ success: true, ...data });
  } catch (err) {
    console.error("[ADMIN USERBOTS ERROR]", err);
    res.status(500).json({ error: "Failed to fetch userbot fleet data" });
  }
});

router.get("/userbots/:id", authenticateToken, isAdmin, async (req, res) => {
  try {
    const userbotId = Number(req.params.id);
    if (!userbotId) return res.status(400).json({ error: "Invalid userbot id" });

    const [videosRes, commentsRes, followsRes] = await Promise.all([
      pool.query(`
        SELECT id, chat_id, message_id, caption, category, COALESCE(views, 0)::bigint AS views,
               COALESCE(likes_count, 0)::int AS likes_count, COALESCE(comments_count, 0)::int AS comments_count,
               COALESCE(reposts_count, 0)::int AS reposts_count, cloudflare_id, created_at
        FROM videos
        WHERE uploader_id = $1
        ORDER BY created_at DESC
        LIMIT 25
      `, [userbotId]),
      pool.query(`
        SELECT c.id, c.message_id, c.content, c.parent_id, c.created_at,
               COALESCE(NULLIF(TRIM(v.caption), ''), 'Video #' || c.message_id) AS video_caption
        FROM comments c
        LEFT JOIN videos v ON v.message_id = c.message_id
        WHERE c.user_id = $1
        ORDER BY c.created_at DESC
        LIMIT 25
      `, [userbotId]),
      pool.query(`
        SELECT cf.id, cf.creator_id AS target_id, cf.created_at,
               tu.username AS target_username, COALESCE(tu.display_name, tu.username) AS target_display_name,
               COALESCE(tu.is_userbot, false) AS target_is_userbot, COALESCE(tu.is_creator, false) AS target_is_creator
        FROM creator_follows cf
        LEFT JOIN app_users tu ON cf.creator_id = tu.id
        WHERE cf.follower_id = $1
        ORDER BY cf.created_at DESC
        LIMIT 25
      `, [userbotId])
    ]);

    const baseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const formattedVideos = videosRes.rows.map((v) => ({
      ...v,
      views: Number(v.views || 0),
      thumbnail_url: (v.cloudflare_id && v.cloudflare_id !== "none" && !v.cloudflare_id.startsWith("r2:"))
        ? `https://videodelivery.net/${v.cloudflare_id.split("?")[0]}/thumbnails/thumbnail.jpg?time=1s&height=600`
        : `${baseUrl}/api/thumbnail?chat_id=${v.chat_id}&message_id=${v.message_id}`
    }));

    res.json({
      success: true,
      videos: formattedVideos,
      comments: commentsRes.rows,
      following: followsRes.rows
    });
  } catch (err) {
    console.error("[ADMIN USERBOT DETAIL ERROR]", err);
    res.status(500).json({ error: "Failed to fetch userbot detail" });
  }
});

// 🟢 VIDEO DOWNLOAD INTELLIGENCE & AUDIT LOGS
router.get("/downloads", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { page, limit, search, category, timeframe, device, startDate, endDate } = req.query;
    const data = await getAdminDownloadsData({
      page: page || 1,
      limit: limit || 25,
      search: search || "",
      category: category || "all",
      timeframe: timeframe || "all",
      startDate: startDate || null,
      endDate: endDate || null,
      device: device || "all"
    });
    res.json({ success: true, ...data });
  } catch (err) {
    console.error("❌ Admin downloads API error:", err.message);
    res.status(500).json({ error: "Failed to fetch download logs", detail: err.message });
  }
});

// 🟢 ENTERPRISE COMPREHENSIVE EXPORT ENGINE
const EXPORT_SCHEMAS = {
  overview_summary: [
    { key: "section", label: "Section" },
    { key: "metric", label: "Metric" },
    { key: "value", label: "Value" },
    { key: "context", label: "Details / Context" }
  ],
  overview_timeseries: [
    { key: "date", label: "Date (UTC)" },
    { key: "label", label: "Label" },
    { key: "signups", label: "New Signups" },
    { key: "uploads", label: "Video Uploads" },
    { key: "stories", label: "24h Stories" },
    { key: "approved_tx", label: "Approved Orders" },
    { key: "usd_rev", label: "USD Revenue" },
    { key: "ngn_rev", label: "NGN Revenue" }
  ],
  overview_categories: [
    { key: "category", label: "Category" },
    { key: "count", label: "Video Count" },
    { key: "views", label: "Total Views" },
    { key: "share_pct", label: "Catalog Share %" }
  ],
  overview_top_creators: [
    { key: "rank", label: "Rank" },
    { key: "id", label: "Creator ID" },
    { key: "username", label: "Username" },
    { key: "display_name", label: "Display Name" },
    { key: "account_type", label: "Source Type" },
    { key: "creator_category", label: "Category" },
    { key: "is_verified", label: "Verified" },
    { key: "total_views", label: "Total Views" },
    { key: "total_posts", label: "Videos" },
    { key: "active_subs", label: "Active VIP Subscribers" },
    { key: "followers_count", label: "Followers" }
  ],
  creators: [
    { key: "id", label: "Creator ID" },
    { key: "username", label: "Username" },
    { key: "display_name", label: "Display Name" },
    { key: "email", label: "Email" },
    { key: "creator_category", label: "Category" },
    { key: "account_type", label: "Source Type" },
    { key: "is_verified", label: "Verified" },
    { key: "subscription_price", label: "Monthly Rate (Stars)" },
    { key: "subscribers_count", label: "Active Subscribers" },
    { key: "subscription_revenue_usd", label: "Sub Revenue (USD)" },
    { key: "subscription_revenue_stars", label: "Sub Revenue (Stars)" },
    { key: "tips_count", label: "Gift Count" },
    { key: "tips_total", label: "Gifts Total (Stars)" },
    { key: "posts_count", label: "Catalog Videos" },
    { key: "posts_24h", label: "Posts (24h)" },
    { key: "total_views", label: "Total Views" },
    { key: "active_stories_count", label: "Active Stories" },
    { key: "notes_count", label: "CRM Notes" },
    { key: "source_channel", label: "Telegram Source" },
    { key: "last_posted_at", label: "Last Posted At" },
    { key: "created_at", label: "Joined At" }
  ],
  creator_notes: [
    { key: "id", label: "Note ID" },
    { key: "creator_id", label: "Creator ID" },
    { key: "creator_username", label: "Creator Handle" },
    { key: "tag", label: "Tag" },
    { key: "note_text", label: "Note Text" },
    { key: "admin_username", label: "Author Admin" },
    { key: "created_at", label: "Created At" },
    { key: "updated_at", label: "Updated At" }
  ],
  videos: [
    { key: "id", label: "Video ID" },
    { key: "chat_id", label: "Chat ID" },
    { key: "message_id", label: "Message ID" },
    { key: "caption", label: "Caption" },
    { key: "category", label: "Category" },
    { key: "uploader_username", label: "Uploader Handle" },
    { key: "uploader_is_userbot", label: "Userbot Post" },
    { key: "views", label: "Views" },
    { key: "likes_count", label: "Likes" },
    { key: "comments_count", label: "Comments" },
    { key: "shares_count", label: "Shares" },
    { key: "saves_count", label: "Saves" },
    { key: "reposts_count", label: "Reposts" },
    { key: "downloads_count", label: "Downloads" },
    { key: "duration", label: "Duration (s)" },
    { key: "is_community", label: "Community Post" },
    { key: "flags_count", label: "Flags" },
    { key: "status", label: "Status" },
    { key: "storage_type", label: "Storage Node" },
    { key: "thumbnail_url", label: "Thumbnail URL" },
    { key: "created_at", label: "Uploaded At" }
  ],
  users: [
    { key: "id", label: "User ID" },
    { key: "username", label: "Username" },
    { key: "display_name", label: "Display Name" },
    { key: "email", label: "Email" },
    { key: "tier", label: "Tier" },
    { key: "role", label: "Role" },
    { key: "is_verified", label: "Verified" },
    { key: "is_creator", label: "Creator" },
    { key: "is_managed", label: "Telegram Managed" },
    { key: "is_userbot", label: "Userbot" },
    { key: "email_verified", label: "Email Verified" },
    { key: "kyc_status", label: "KYC Status" },
    { key: "stars_balance", label: "Stars Balance" },
    { key: "earned_stars", label: "Earned Stars" },
    { key: "is_banned", label: "Banned" },
    { key: "ban_reason", label: "Ban Reason" },
    { key: "created_at", label: "Joined At" }
  ],
  transactions: [
    { key: "id", label: "Transaction ID" },
    { key: "app_user_id", label: "User ID" },
    { key: "username", label: "Username" },
    { key: "email", label: "Email" },
    { key: "sender_name", label: "Sender Name" },
    { key: "amount", label: "Amount" },
    { key: "currency", label: "Currency" },
    { key: "stars_amount", label: "Stars Equivalent" },
    { key: "transaction_type", label: "Type" },
    { key: "status", label: "Status" },
    { key: "creator_id", label: "Creator ID" },
    { key: "tx_reference", label: "Reference / Hash" },
    { key: "created_at", label: "Timestamp" }
  ],
  reports: [
    { key: "id", label: "Report ID" },
    { key: "status", label: "Resolution Status" },
    { key: "reason", label: "Reason" },
    { key: "details", label: "Details" },
    { key: "message_id", label: "Target Message ID" },
    { key: "video_caption", label: "Clip Caption" },
    { key: "video_category", label: "Category" },
    { key: "video_views", label: "Clip Views" },
    { key: "uploader_username", label: "Uploader Handle" },
    { key: "uploader_display_name", label: "Uploader Name" },
    { key: "reporter_username", label: "Reporter Handle" },
    { key: "reporter_email", label: "Reporter Email" },
    { key: "reporter_ip", label: "Reporter IP" },
    { key: "created_at", label: "Flagged At" }
  ],
  story_creators: [
    { key: "creator_id", label: "Creator ID" },
    { key: "creator_username", label: "Creator Handle" },
    { key: "display_name", label: "Display Name" },
    { key: "creator_category", label: "Category" },
    { key: "is_verified", label: "Verified" },
    { key: "is_managed", label: "Telegram Managed" },
    { key: "total_stories_posted", label: "Total Stories" },
    { key: "active_stories", label: "Active Live Stories" },
    { key: "total_views", label: "Total Story Views" },
    { key: "views_24h", label: "24h Views" },
    { key: "views_7d", label: "7d Views" },
    { key: "views_30d", label: "30d Views" },
    { key: "unique_viewers", label: "Unique Viewers" },
    { key: "last_story_at", label: "Latest Story At" }
  ],
  stories: [
    { key: "id", label: "Story ID" },
    { key: "creator_id", label: "Creator ID" },
    { key: "username", label: "Creator Handle" },
    { key: "display_name", label: "Display Name" },
    { key: "is_verified", label: "Verified" },
    { key: "sound_title", label: "Audio Track" },
    { key: "duration", label: "Duration (s)" },
    { key: "status_label", label: "Status" },
    { key: "view_count", label: "Total Views" },
    { key: "views_24h", label: "24h Views" },
    { key: "unique_viewers", label: "Unique Viewers" },
    { key: "seconds_remaining", label: "Remaining (s)" },
    { key: "created_at", label: "Posted At" },
    { key: "expires_at", label: "Expires At" },
    { key: "video_url", label: "Video URL" },
    { key: "thumbnail_url", label: "Thumbnail URL" }
  ],
  story_views: [
    { key: "view_id", label: "Event ID" },
    { key: "story_id", label: "Story ID" },
    { key: "viewed_at", label: "Viewed At" },
    { key: "user_id", label: "Viewer ID" },
    { key: "viewer_username", label: "Viewer Handle" },
    { key: "viewer_display_name", label: "Viewer Name" },
    { key: "viewer_email", label: "Viewer Email" },
    { key: "viewer_tier", label: "Viewer Tier" },
    { key: "creator_username", label: "Creator Handle" },
    { key: "creator_display_name", label: "Creator Name" },
    { key: "sound_title", label: "Audio Track" },
    { key: "duration", label: "Duration (s)" },
    { key: "is_currently_active", label: "Story Active" }
  ],
  downloads: [
    { key: "id", label: "Download ID" },
    { key: "video_id", label: "Video ID" },
    { key: "video_message_id", label: "Message ID" },
    { key: "video_caption", label: "Caption" },
    { key: "video_category", label: "Category" },
    { key: "uploader_username", label: "Creator Handle" },
    { key: "user_id", label: "Downloader ID" },
    { key: "username", label: "Username" },
    { key: "user_email", label: "Email" },
    { key: "user_role", label: "Role" },
    { key: "country_code", label: "Country Code" },
    { key: "country_name", label: "Country" },
    { key: "city", label: "City" },
    { key: "ip_address", label: "IP Address" },
    { key: "device_type", label: "Device" },
    { key: "os", label: "OS" },
    { key: "browser", label: "Browser" },
    { key: "is_watermarked", label: "Watermarked" },
    { key: "downloaded_at", label: "Downloaded At" }
  ],
  engagement_likes: [
    { key: "event_id", label: "Like ID" },
    { key: "created_at", label: "Liked At" },
    { key: "actor_username", label: "User Handle" },
    { key: "is_userbot", label: "Userbot" },
    { key: "is_vip_actor", label: "VIP Actor" },
    { key: "actor_country", label: "Country" },
    { key: "actor_device", label: "Device" },
    { key: "message_id", label: "Video ID" },
    { key: "category", label: "Category" },
    { key: "video_caption", label: "Video Caption" },
    { key: "video_views", label: "Video Views" },
    { key: "creator_username", label: "Creator Handle" }
  ],
  engagement_comments: [
    { key: "event_id", label: "Comment ID" },
    { key: "created_at", label: "Posted At" },
    { key: "actor_username", label: "User Handle" },
    { key: "is_userbot", label: "Userbot" },
    { key: "is_vip_actor", label: "VIP Actor" },
    { key: "actor_country", label: "Country" },
    { key: "actor_device", label: "Device" },
    { key: "comment_content", label: "Comment" },
    { key: "is_reply", label: "Is Reply" },
    { key: "message_id", label: "Video ID" },
    { key: "category", label: "Category" },
    { key: "creator_username", label: "Creator Handle" }
  ],
  engagement_saves: [
    { key: "event_id", label: "Save ID" },
    { key: "created_at", label: "Saved At" },
    { key: "actor_username", label: "User Handle" },
    { key: "is_userbot", label: "Userbot" },
    { key: "is_vip_actor", label: "VIP Actor" },
    { key: "actor_country", label: "Country" },
    { key: "actor_device", label: "Device" },
    { key: "message_id", label: "Video ID" },
    { key: "category", label: "Category" },
    { key: "video_caption", label: "Video Caption" },
    { key: "video_views", label: "Video Views" },
    { key: "creator_username", label: "Creator Handle" }
  ],
  engagement_follows: [
    { key: "event_id", label: "Follow ID" },
    { key: "created_at", label: "Followed At" },
    { key: "follower_username", label: "Follower Handle" },
    { key: "is_userbot", label: "Userbot" },
    { key: "is_vip_follower", label: "VIP Follower" },
    { key: "follower_country", label: "Country" },
    { key: "follower_device", label: "Device" },
    { key: "creator_username", label: "Creator Handle" },
    { key: "creator_category", label: "Creator Category" },
    { key: "creator_is_managed", label: "Telegram Managed" },
    { key: "subscribed_vip", label: "Converted VIP Sub" }
  ],
  userbots: [
    { key: "id", label: "Userbot ID" },
    { key: "username", label: "Handle" },
    { key: "display_name", label: "Display Name" },
    { key: "email", label: "Internal Email" },
    { key: "status", label: "Status" },
    { key: "creator_bio", label: "Persona Bio" },
    { key: "location", label: "Location" },
    { key: "source_channel", label: "Telegram Source" },
    { key: "posts_count", label: "Total Posts" },
    { key: "posts_24h", label: "Posts (24h)" },
    { key: "total_views", label: "Total Views" },
    { key: "likes_count", label: "Likes" },
    { key: "likes_24h", label: "Likes (24h)" },
    { key: "comments_count", label: "Comments" },
    { key: "comments_24h", label: "Comments (24h)" },
    { key: "reposts_count", label: "Reposts" },
    { key: "reposts_24h", label: "Reposts (24h)" },
    { key: "saves_count", label: "Saves" },
    { key: "saves_24h", label: "Saves (24h)" },
    { key: "following_count", label: "Following" },
    { key: "follows_24h", label: "Follows (24h)" },
    { key: "followers_count", label: "Followers" },
    { key: "engagements_24h", label: "24h Velocity" },
    { key: "last_action_at", label: "Last Action At" },
    { key: "created_at", label: "Joined At" }
  ],
  userbot_activity: [
    { key: "activity_id", label: "Event ID" },
    { key: "action_type", label: "Action Type" },
    { key: "userbot_id", label: "Userbot ID" },
    { key: "userbot_username", label: "Userbot Handle" },
    { key: "userbot_display_name", label: "Userbot Name" },
    { key: "target_id", label: "Target ID" },
    { key: "target_label", label: "Target Video / User" },
    { key: "detail", label: "Comment / Category" },
    { key: "created_at", label: "Timestamp" }
  ],
  behavior_events: [
    { key: "id", label: "Event ID" },
    { key: "session_id", label: "Session ID" },
    { key: "user_id", label: "User ID" },
    { key: "username", label: "Username" },
    { key: "viewer_id", label: "Anonymous Viewer ID" },
    { key: "event_type", label: "Event Type" },
    { key: "event_category", label: "Event Category" },
    { key: "target_type", label: "Target Type" },
    { key: "target_id", label: "Target ID" },
    { key: "category", label: "Content / Channel" },
    { key: "page_path", label: "Page Path" },
    { key: "duration_ms", label: "Duration (ms)" },
    { key: "value_num", label: "Value" },
    { key: "source", label: "Source" },
    { key: "country_code", label: "Country" },
    { key: "device_type", label: "Device" },
    { key: "metadata_json", label: "Metadata JSON" },
    { key: "created_at", label: "Timestamp" }
  ],
  user_sessions: [
    { key: "id", label: "Session Row ID" },
    { key: "session_id", label: "Session ID" },
    { key: "user_id", label: "User ID" },
    { key: "username", label: "Username" },
    { key: "viewer_id", label: "Viewer ID" },
    { key: "started_at", label: "Started At" },
    { key: "last_seen_at", label: "Last Seen At" },
    { key: "ended_at", label: "Ended At" },
    { key: "duration_seconds", label: "Duration (s)" },
    { key: "event_count", label: "Events" },
    { key: "page_views", label: "Page Views" },
    { key: "entry_path", label: "Entry Path" },
    { key: "exit_path", label: "Exit Path" },
    { key: "referrer", label: "Referrer" },
    { key: "utm_source", label: "UTM Source" },
    { key: "country_name", label: "Country" },
    { key: "device_type", label: "Device" },
    { key: "os", label: "OS" },
    { key: "browser", label: "Browser" },
    { key: "is_authenticated", label: "Authenticated" }
  ],
  ai_reports: [
    { key: "id", label: "Report ID" },
    { key: "scope", label: "Scope" },
    { key: "target_user_id", label: "Target User ID" },
    { key: "target_username", label: "Target Handle" },
    { key: "time_window", label: "Time Window" },
    { key: "focus_area", label: "Focus Area" },
    { key: "model_used", label: "AI Model" },
    { key: "headline", label: "Headline" },
    { key: "summary_text", label: "Executive Summary" },
    { key: "analysis_json", label: "Structured JSON" },
    { key: "generated_by", label: "Generated By" },
    { key: "created_at", label: "Created At" }
  ]
};

function filterExportColumns(schemaCols, requestedColumnsParam) {
  if (!requestedColumnsParam || typeof requestedColumnsParam !== "string") return schemaCols;
  const requested = requestedColumnsParam.split(",").map(s => s.trim()).filter(Boolean);
  if (requested.length === 0) return schemaCols;
  const schemaMap = new Map(schemaCols.map(c => [c.key, c]));
  const picked = requested.map(k => schemaMap.get(k)).filter(Boolean);
  return picked.length > 0 ? picked : schemaCols;
}

function applyPiiMasking(rows, maskPii) {
  if (!maskPii) return rows;
  const emailKeys = ["email", "user_email", "reporter_email", "viewer_email"];
  const ipKeys = ["ip_address", "reporter_ip"];
  return rows.map((row) => {
    const copy = { ...row };
    for (const k of emailKeys) {
      if (copy[k]) copy[k] = maskEmailValue(copy[k]);
    }
    for (const k of ipKeys) {
      if (copy[k]) copy[k] = maskIpValue(copy[k]);
    }
    if (copy.sender_name) copy.sender_name = "***";
    return copy;
  });
}

function sortRowsInMemory(rows, sortKey, sortDir = "desc") {
  if (!sortKey || !Array.isArray(rows) || rows.length === 0) return rows;
  const dir = String(sortDir).toLowerCase() === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    let valA = a[sortKey];
    let valB = b[sortKey];
    if (valA === null || valA === undefined) valA = "";
    if (valB === null || valB === undefined) valB = "";
    if (typeof valA === "number" && typeof valB === "number") return (valA - valB) * dir;
    const numA = Number(valA);
    const numB = Number(valB);
    if (valA !== "" && valB !== "" && !Number.isNaN(numA) && !Number.isNaN(numB) && typeof valA !== "boolean") {
      return (numA - numB) * dir;
    }
    return String(valA).toLowerCase().localeCompare(String(valB).toLowerCase()) * dir;
  });
}

export async function fetchDatasetSheetData(dataset, query, { rowLimit = 10000, maskPii = false } = {}) {
  const safeLimit = Math.min(25000, Math.max(1, Number(rowLimit) || 10000));
  const colsParam = query.columns || "";
  const timeWindow = parseExportTimeRange(query);

  if (dataset === "overview") {
    const stats = timeWindow.isBounded
      ? await fetchScopedOverviewData(timeWindow)
      : await fetchAdminStatsData();
    const tsRows = timeWindow.isBounded
      ? (stats.time_series || [])
      : (stats.time_series || []).slice(-30);
    const ov = stats.overview || {};
    const fin = stats.financials || {};
    const totalVids = Math.max(1, ov.total_videos || 1);
    const scopeLabel = timeWindow.isBounded ? timeWindow.label : "All Time";

    const summaryRows = [
      ...(timeWindow.isBounded
        ? [{ section: "Report Scope", metric: "Time Range", value: timeWindow.label, context: `${tsRows.length} trajectory intervals` }]
        : []),
      { section: "Catalog", metric: timeWindow.isBounded ? "Period Videos" : "Total Videos", value: ov.total_videos || 0, context: `${(ov.total_views || 0).toLocaleString()} impressions (${scopeLabel})` },
      { section: "Users", metric: timeWindow.isBounded ? "New Signups" : "Registered Users", value: ov.total_users || 0, context: `${ov.premium_users || 0} VIP subscribers` },
      { section: "Creators", metric: timeWindow.isBounded ? "New Creators" : "Total Creators", value: ov.total_creators || 0, context: `${ov.managed_creators || 0} Telegram / ${ov.web_creators || 0} Web` },
      { section: "Userbots", metric: timeWindow.isBounded ? "New Userbots" : "Autonomous Userbots", value: `${ov.active_userbots || 0} / ${ov.total_userbots || 0}`, context: timeWindow.isBounded ? `${ov.userbot_posts_total || 0} posts • ${ov.userbot_engagements_total || 0} actions` : `${ov.userbot_posts_total || 0} total posts • ${ov.userbot_engagements_24h || 0} 24h actions` },
      { section: "Financials", metric: "Approved USD Crypto", value: Number((fin.approved_usd || 0).toFixed(2)), context: `${fin.approved_usd_count || 0} orders` },
      { section: "Financials", metric: "Approved NGN Bank", value: fin.approved_ngn || 0, context: `${fin.approved_ngn_count || 0} settled transfers` },
      { section: "Financials", metric: "Pending USD Crypto", value: fin.pending_crypto_usd || 0, context: `${fin.pending_crypto_count || 0} pending` },
      { section: "Financials", metric: "Pending NGN Bank", value: fin.pending_bank_ngn || 0, context: `${fin.pending_bank_count || 0} pending` },
      { section: "Financials", metric: "VIP Subscribers", value: ov.premium_users || 0, context: timeWindow.isBounded ? `${fin.active_subscriptions || 0} passes created in window` : `${fin.active_subscriptions || 0} active passes` },
      { section: "Engagement", metric: "Video Downloads", value: ov.total_downloads || 0, context: timeWindow.isBounded ? scopeLabel : `${ov.today_downloads || 0} in last 24h` },
      { section: "Engagement", metric: "Likes / Comments / Saves / Follows", value: `${ov.total_likes || 0} / ${ov.total_comments || 0} / ${ov.total_saves || 0} / ${ov.total_follows || 0}`, context: scopeLabel },
      { section: "Stories", metric: "Stories & Views", value: `${ov.total_stories || 0} posted (${ov.active_stories || 0} live)`, context: timeWindow.isBounded ? `${ov.period_story_views || 0} views in period` : `${ov.active_story_creators || 0} live creators` },
      { section: "Moderation", metric: timeWindow.isBounded ? "Reports Filed" : "Pending Reports", value: timeWindow.isBounded ? (ov.period_reports || 0) : (ov.pending_reports || 0), context: timeWindow.isBounded ? `${ov.pending_reports || 0} still pending` : "Awaiting resolution" },
      { section: "Storage", metric: "R2 / Stream / Telegram", value: `${stats.storage?.r2 || 0} / ${stats.storage?.stream || 0} / ${stats.storage?.telegram || 0}`, context: "Media distribution" }
    ];

    const categoryRows = (stats.categories || []).map(c => ({
      category: c.category,
      count: c.count || 0,
      views: c.views || 0,
      share_pct: Number((((c.count || 0) / totalVids) * 100).toFixed(1))
    }));

    const topCreatorRows = (stats.top_creators || []).map((c, idx) => ({
      rank: idx + 1,
      id: c.id,
      username: c.username,
      display_name: c.display_name,
      account_type: c.is_managed ? "Telegram Managed" : "Web Creator",
      creator_category: c.creator_category,
      is_verified: Boolean(c.is_verified),
      total_views: Number(c.total_views || 0),
      total_posts: Number(c.total_posts || 0),
      active_subs: Number(c.active_subs || 0),
      followers_count: Number(c.followers_count || 0)
    }));

    const tsSheetName = stats.periodBucket === "hour"
      ? "Hourly Trajectory"
      : stats.periodBucket === "month"
        ? "Monthly Trajectory"
        : "Daily Trajectory";
    const allSheets = [
      { key: "summary", name: "KPI Summary", columns: EXPORT_SCHEMAS.overview_summary, rows: summaryRows },
      { key: "timeseries", name: tsSheetName, columns: EXPORT_SCHEMAS.overview_timeseries, rows: tsRows },
      { key: "categories", name: "Catalog Categories", columns: EXPORT_SCHEMAS.overview_categories, rows: categoryRows },
      { key: "top_creators", name: "Top Creators", columns: EXPORT_SCHEMAS.overview_top_creators, rows: topCreatorRows }
    ];
    const title = timeWindow.isBounded
      ? `Platform Overview Intelligence (${timeWindow.label})`
      : "Platform Overview Intelligence";
    if (query.subSection && allSheets.some(s => s.key === query.subSection)) {
      return { title, sheets: [allSheets.find(s => s.key === query.subSection)], timeWindow };
    }
    return { title, sheets: allSheets, timeWindow };
  }

  if (dataset === "creators") {
    const data = await fetchAdminCreatorsData({ timeWindow });
    const filter = query.filter || "all";
    const category = query.category || "all";
    const search = (query.search || "").trim().toLowerCase();

    let rows = (data.creators || []).filter(c => {
      if (filter === "verified" && !c.is_verified) return false;
      if (filter === "unverified" && c.is_verified) return false;
      if (filter === "paid" && Number(c.subscription_price || 0) === 0) return false;
      if (filter === "free" && Number(c.subscription_price || 0) > 0) return false;
      if (filter === "telegram" && !c.is_managed) return false;
      if (filter === "web" && c.is_managed) return false;
      if (category !== "all" && c.creator_category !== category) return false;
      if (search && !(
        (c.username || "").toLowerCase().includes(search) ||
        (c.display_name || "").toLowerCase().includes(search) ||
        (c.creator_category || "").toLowerCase().includes(search)
      )) return false;
      return true;
    }).map(c => ({
      ...c,
      account_type: c.is_managed ? "Telegram Managed" : "Web Creator",
      subscription_price: Number(c.subscription_price || 0)
    }));

    rows = sortRowsInMemory(rows, query.sortKey, query.sortDir);
    rows = applyPiiMasking(rows.slice(0, safeLimit), maskPii);
    return {
      title: "Creators & CRM Directory",
      sheets: [{ name: "Creators CRM", columns: filterExportColumns(EXPORT_SCHEMAS.creators, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "creator_notes") {
    const creatorId = Number(query.creatorId);
    if (!creatorId) throw Object.assign(new Error("creatorId is required"), { statusCode: 400 });
    const noteClauses = [`n.creator_id = $1`];
    const noteParams = [creatorId];
    appendSqlTimeBounds("n.created_at", timeWindow, noteClauses, noteParams);
    noteParams.push(safeLimit);

    const [creatorsData, notesRes] = await Promise.all([
      fetchAdminCreatorsData(),
      pool.query(
        `SELECT n.id, n.creator_id, n.admin_id, n.note_text, n.tag, n.created_at, n.updated_at,
                COALESCE(a.username, 'Admin') as admin_username,
                COALESCE(c.username, '') as creator_username
         FROM admin_creator_notes n
         LEFT JOIN app_users a ON n.admin_id = a.id
         LEFT JOIN app_users c ON n.creator_id = c.id
         WHERE ${noteClauses.join(" AND ")}
         ORDER BY n.created_at DESC
         LIMIT $${noteParams.length}`,
        noteParams
      )
    ]);
    const creatorRow = (creatorsData.creators || []).find(c => Number(c.id) === creatorId);
    const noteRows = notesRes.rows;
    const creatorSheet = creatorRow ? [{
      name: "Creator Summary",
      columns: EXPORT_SCHEMAS.creators,
      rows: applyPiiMasking([{ ...creatorRow, account_type: creatorRow.is_managed ? "Telegram Managed" : "Web Creator" }], maskPii)
    }] : [];
    const notesSheet = {
      name: "CRM Dossier Notes",
      columns: filterExportColumns(EXPORT_SCHEMAS.creator_notes, colsParam),
      rows: noteRows
    };
    return {
      title: `Creator CRM Dossier (#${creatorId}${creatorRow?.username ? ` @${creatorRow.username}` : ""})`,
      sheets: query.subSection === "notes_only" ? [notesSheet] : [...creatorSheet, notesSheet],
      timeWindow
    };
  }

  if (dataset === "videos") {
    const category = query.category && query.category !== "all" ? query.category : null;
    const search = query.search ? query.search.trim() : null;
    const source = query.source && query.source !== "all" ? query.source : "all";
    const { whereSql, params } = buildVideosWhere({ category, search, source, timeWindow, alias: "v" });
    const sortMap = {
      caption: "v.caption",
      category: "v.category",
      views: "v.views",
      created_at: "v.created_at",
      downloads_count: "v.downloads_count",
      likes_count: "v.likes_count"
    };
    const orderCol = sortMap[query.sortKey] || "v.created_at";
    const orderDir = String(query.sortDir).toLowerCase() === "asc" ? "ASC" : "DESC";

    const vRes = await pool.query(`
      SELECT
        v.id, v.chat_id, v.message_id, v.caption, v.category,
        COALESCE(au_id.username, au_tg.username, '') AS uploader_username,
        COALESCE(au_id.is_userbot, au_tg.is_userbot, false) AS uploader_is_userbot,
        COALESCE(v.views, 0)::bigint AS views,
        COALESCE(v.likes_count, 0)::bigint AS likes_count,
        COALESCE(v.comments_count, 0)::bigint AS comments_count,
        COALESCE(v.shares_count, 0)::bigint AS shares_count,
        COALESCE(v.saves_count, 0)::bigint AS saves_count,
        COALESCE(v.reposts_count, 0)::bigint AS reposts_count,
        COALESCE(v.downloads_count, 0)::bigint AS downloads_count,
        v.duration,
        COALESCE(v.is_community, false) AS is_community,
        COALESCE(v.flags_count, 0)::int AS flags_count,
        COALESCE(v.status, 'active') AS status,
        CASE
          WHEN v.cloudflare_id LIKE 'r2:%' THEN 'r2'
          WHEN v.cloudflare_id IS NOT NULL AND v.cloudflare_id != 'none' THEN 'stream'
          ELSE 'telegram'
        END AS storage_type,
        v.cloudflare_id,
        v.created_at
      FROM videos v
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
      ${whereSql}
      ORDER BY ${orderCol} ${orderDir} NULLS LAST
      LIMIT $${params.length + 1}
    `, [...params, safeLimit]);

    const baseUrl = process.env.API_BASE_URL || "https://naijahomemade.com";
    const rows = vRes.rows.map(v => {
      const thumbUrl = (v.cloudflare_id && v.cloudflare_id !== "none" && !v.cloudflare_id.startsWith("r2:"))
        ? `https://videodelivery.net/${v.cloudflare_id.split("?")[0]}/thumbnails/thumbnail.jpg?time=1s&height=600`
        : `${baseUrl}/api/thumbnail?chat_id=${v.chat_id}&message_id=${v.message_id}`;
      return {
        ...v,
        views: Number(v.views || 0),
        likes_count: Number(v.likes_count || 0),
        comments_count: Number(v.comments_count || 0),
        shares_count: Number(v.shares_count || 0),
        saves_count: Number(v.saves_count || 0),
        reposts_count: Number(v.reposts_count || 0),
        downloads_count: Number(v.downloads_count || 0),
        duration: v.duration !== null && v.duration !== undefined ? Number(v.duration) : "",
        thumbnail_url: thumbUrl
      };
    });

    return {
      title: "Content Catalog Export",
      sheets: [{ name: "Content Catalog", columns: filterExportColumns(EXPORT_SCHEMAS.videos, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "users") {
    const search = query.search ? query.search.trim() : null;
    const tier = query.tier && query.tier !== "all" ? query.tier : null;
    const role = query.role && query.role !== "all" ? query.role : null;
    const accountType = query.accountType && query.accountType !== "all" ? query.accountType : "all";
    const { whereSql, params } = buildUsersWhere({ search, tier, role, accountType, timeWindow });
    const sortMap = {
      username: "username",
      email: "email",
      is_premium: IS_VIP_USER_SQL("app_users"),
      role: "role",
      created_at: "created_at"
    };
    const orderCol = sortMap[query.sortKey] || "created_at";
    const orderDir = String(query.sortDir).toLowerCase() === "asc" ? "ASC" : "DESC";

    const uRes = await pool.query(`
      SELECT
        id, username, COALESCE(display_name, username) AS display_name, email,
        CASE WHEN ${IS_VIP_USER_SQL("app_users")} THEN 'VIP' ELSE 'Free' END AS tier,
        COALESCE(role, 'user') AS role,
        COALESCE(is_verified, false) AS is_verified,
        COALESCE(is_creator, false) AS is_creator,
        COALESCE(is_managed, false) AS is_managed,
        COALESCE(is_userbot, false) AS is_userbot,
        COALESCE(email_verified, false) AS email_verified,
        COALESCE(kyc_status, 'none') AS kyc_status,
        COALESCE(stars_balance, 0)::int AS stars_balance,
        COALESCE(earned_stars, 0)::int AS earned_stars,
        COALESCE(is_banned, false) AS is_banned,
        COALESCE(ban_reason, '') AS ban_reason,
        created_at
      FROM app_users
      ${whereSql}
      ORDER BY ${orderCol} ${orderDir} NULLS LAST
      LIMIT $${params.length + 1}
    `, [...params, safeLimit]);

    return {
      title: "User Accounts Directory",
      sheets: [{
        name: "User Accounts",
        columns: filterExportColumns(EXPORT_SCHEMAS.users, colsParam),
        rows: applyPiiMasking(uRes.rows, maskPii)
      }],
      timeWindow
    };
  }

  if (dataset === "transactions") {
    const status = query.status && query.status !== "all" ? query.status : null;
    const currency = query.currency && query.currency !== "all" ? query.currency : null;
    const search = query.search ? query.search.trim() : null;
    const { whereSql, params } = buildTransactionsWhere({ status, currency, search, timeWindow });
    const sortMap = {
      username: "u.username",
      amount: "t.expected_amount",
      payment_method: "t.status",
      status: "t.status",
      created_at: "t.created_at"
    };
    const orderCol = sortMap[query.sortKey] || "t.created_at";
    const orderDir = String(query.sortDir).toLowerCase() === "asc" ? "ASC" : "DESC";

    const txRes = await pool.query(`
      SELECT
        t.id, t.app_user_id, u.username, u.email, t.sender_name,
        COALESCE(t.expected_amount, 0)::numeric AS amount,
        CASE WHEN COALESCE(t.expected_amount, 0) >= 1000 THEN 'NGN' ELSE 'USD' END AS currency,
        COALESCE((t.metadata->>'stars')::numeric, 0) AS stars_amount,
        COALESCE(t.transaction_type, 'payment') AS transaction_type,
        COALESCE(t.status, 'PENDING') AS status,
        t.creator_id,
        COALESCE(t.metadata->>'reference', t.metadata->>'tx_hash', t.metadata->>'order_id', '') AS tx_reference,
        t.created_at
      FROM transactions t
      LEFT JOIN app_users u ON t.app_user_id = u.id
      ${whereSql}
      ORDER BY ${orderCol} ${orderDir} NULLS LAST
      LIMIT $${params.length + 1}
    `, [...params, safeLimit]);

    const rows = applyPiiMasking(
      txRes.rows.map(r => ({
        ...r,
        amount: Number(r.amount || 0),
        stars_amount: Number(r.stars_amount || 0)
      })),
      maskPii
    );

    return {
      title: "Financial Transactions Ledger",
      sheets: [{ name: "Transactions", columns: filterExportColumns(EXPORT_SCHEMAS.transactions, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "reports") {
    const status = query.status || "pending";
    const { statusClause, queryParams } = buildReportsWhere(status, timeWindow);
    const rRes = await pool.query(`
      SELECT
        r.id, r.status, r.reason, r.details, r.message_id, r.reporter_ip, r.created_at,
        COALESCE(v.caption, '') AS video_caption,
        COALESCE(v.category, '') AS video_category,
        COALESCE(v.views, 0)::bigint AS video_views,
        COALESCE(au_id.username, au_tg.username, '') AS uploader_username,
        COALESCE(au_id.display_name, au_tg.display_name, '') AS uploader_display_name,
        COALESCE(rep.username, '') AS reporter_username,
        COALESCE(rep.email, '') AS reporter_email
      FROM video_reports r
      LEFT JOIN videos v ON (r.message_id = v.message_id OR r.message_id = v.id::text)
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
      LEFT JOIN app_users rep ON r.reporter_id = rep.id
      ${statusClause}
      ORDER BY r.created_at DESC
      LIMIT $${queryParams.length + 1}
    `, [...queryParams, safeLimit]);

    const rows = applyPiiMasking(rRes.rows.map(r => ({ ...r, video_views: Number(r.video_views || 0) })), maskPii);
    return {
      title: "Incident & Moderation Queue",
      sheets: [{ name: "Incident Queue", columns: filterExportColumns(EXPORT_SCHEMAS.reports, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "story_creators") {
    const analytics = await fetchStoryAnalyticsData({ recentLimit: 10, timeWindow });
    const search = (query.search || "").trim().toLowerCase();
    let rows = (analytics.creators || []).filter(c => {
      if (!search) return true;
      return (c.creator_username || "").toLowerCase().includes(search) ||
        (c.display_name || "").toLowerCase().includes(search) ||
        (c.creator_category || "").toLowerCase().includes(search);
    });
    const sortKey = query.sortKey || "total_views";
    const sortDir = query.sortDir || "desc";
    rows = sortRowsInMemory(rows, sortKey, sortDir).slice(0, safeLimit);
    return {
      title: "Story Intelligence — Creator Performance",
      sheets: [{ name: "Story Creators", columns: filterExportColumns(EXPORT_SCHEMAS.story_creators, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "stories") {
    const status = query.status || "all";
    const creator = query.creator && query.creator !== "all" ? query.creator.trim() : null;
    const search = query.search ? query.search.trim() : null;
    const { whereSql, params } = buildStoriesWhere({ status, creator, search, timeWindow });

    const stRes = await pool.query(`
      SELECT
        cs.id, cs.creator_id,
        COALESCE(cs.username, u.username) as username,
        COALESCE(u.display_name, cs.username) as display_name,
        COALESCE(u.is_verified, false) as is_verified,
        cs.sound_title, cs.duration,
        CASE WHEN cs.expires_at > NOW() AND cs.is_active = true THEN 'Active' ELSE 'Expired' END as status_label,
        GREATEST(0, EXTRACT(EPOCH FROM (cs.expires_at - NOW())))::int as seconds_remaining,
        (SELECT COUNT(*)::int FROM creator_story_views csv WHERE csv.story_id = cs.id) as view_count,
        (SELECT COUNT(*)::int FROM creator_story_views csv WHERE csv.story_id = cs.id AND csv.viewed_at >= NOW() - INTERVAL '24 hours') as views_24h,
        (SELECT COUNT(DISTINCT user_id)::int FROM creator_story_views csv WHERE csv.story_id = cs.id) as unique_viewers,
        cs.created_at, cs.expires_at, cs.video_url, cs.thumbnail_url
      FROM creator_stories cs
      LEFT JOIN app_users u ON cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id) OR LOWER(u.username) = LOWER(cs.username)
      ${whereSql}
      ORDER BY cs.created_at DESC
      LIMIT $${params.length + 1}
    `, [...params, safeLimit]);

    const rows = stRes.rows.map(r => ({
      ...r,
      duration: r.duration !== null && r.duration !== undefined ? Number(r.duration) : ""
    }));
    return {
      title: "Story Catalog Inventory",
      sheets: [{ name: "Story Catalog", columns: filterExportColumns(EXPORT_SCHEMAS.stories, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "story_views") {
    const whereClauses = [];
    const params = [];
    if (query.storyId) {
      params.push(Number(query.storyId));
      whereClauses.push(`csv.story_id = $${params.length}`);
    }
    if (query.creator && query.creator !== "all") {
      params.push(query.creator.trim());
      whereClauses.push(`(LOWER(cs.username) = LOWER($${params.length}) OR LOWER(cu.username) = LOWER($${params.length}))`);
    }
    if (query.search && query.search.trim()) {
      params.push(`%${query.search.trim()}%`);
      whereClauses.push(`(u.username ILIKE $${params.length} OR u.display_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
    }
    appendSqlTimeBounds("csv.viewed_at", timeWindow, whereClauses, params);
    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const svRes = await pool.query(`
      SELECT
        csv.id as view_id, csv.story_id, csv.viewed_at,
        u.id as user_id,
        COALESCE(u.username, 'Anonymous') as viewer_username,
        COALESCE(u.display_name, u.username, 'Anonymous') as viewer_display_name,
        u.email as viewer_email,
        CASE WHEN ${IS_VIP_USER_SQL("u")} THEN 'VIP' ELSE 'Free' END as viewer_tier,
        COALESCE(cs.username, cu.username) as creator_username,
        COALESCE(cu.display_name, cs.username) as creator_display_name,
        cs.sound_title, cs.duration,
        CASE WHEN cs.expires_at > NOW() AND cs.is_active = true THEN true ELSE false END as is_currently_active
      FROM creator_story_views csv
      LEFT JOIN app_users u ON csv.user_id = u.id
      JOIN creator_stories cs ON csv.story_id = cs.id
      LEFT JOIN app_users cu ON cs.creator_id = cu.id OR (cu.telegram_user_id IS NOT NULL AND cs.creator_id = cu.telegram_user_id)
      ${whereSql}
      ORDER BY csv.viewed_at DESC
      LIMIT $${params.length + 1}
    `, [...params, safeLimit]);

    return {
      title: query.storyId ? `Story #${query.storyId} Viewers` : query.creator ? `@${query.creator} Story Viewers` : "Story Views Telemetry Stream",
      sheets: [{ name: "Story Views", columns: filterExportColumns(EXPORT_SCHEMAS.story_views, colsParam), rows: applyPiiMasking(svRes.rows, maskPii) }],
      timeWindow
    };
  }

  if (dataset === "downloads") {
    const dlData = await getAdminDownloadsData({
      page: 1,
      limit: safeLimit,
      maxLimit: 25000,
      includeStats: false,
      search: query.search || "",
      category: query.category || "all",
      timeframe: timeWindow.preset || "all",
      startDate: timeWindow.startAt,
      endDate: timeWindow.endAt,
      device: query.device || "all"
    });
    const rows = applyPiiMasking(dlData.downloads || [], maskPii);
    return {
      title: "Video Download Audit Log",
      sheets: [{ name: "Download Audit", columns: filterExportColumns(EXPORT_SCHEMAS.downloads, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "userbots") {
    const data = await fetchAdminUserbotsData({ timeWindow, recentLimit: 10 });
    const statusFilter = (query.status || "all").toLowerCase();
    const search = (query.search || "").trim().toLowerCase();

    let rows = (data.userbots || []).filter((b) => {
      if (statusFilter === "active" && b.is_banned) return false;
      if (statusFilter === "banned" && !b.is_banned) return false;
      if (search && !(
        (b.username || "").toLowerCase().includes(search) ||
        (b.display_name || "").toLowerCase().includes(search) ||
        (b.creator_bio || "").toLowerCase().includes(search) ||
        (b.source_channel || "").toLowerCase().includes(search)
      )) return false;
      return true;
    });

    rows = sortRowsInMemory(rows, query.sortKey || "posts_count", query.sortDir || "desc");
    rows = applyPiiMasking(rows.slice(0, safeLimit), maskPii);
    return {
      title: "Userbots Fleet Directory",
      sheets: [{ name: "Userbots Fleet", columns: filterExportColumns(EXPORT_SCHEMAS.userbots, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "userbot_activity") {
    const data = await fetchAdminUserbotsData({ timeWindow, recentLimit: safeLimit });
    const actionFilter = (query.actionType || query.status || "all").toLowerCase();
    const search = (query.search || "").trim().toLowerCase();
    const userbotIdFilter = query.userbotId ? Number(query.userbotId) : null;

    let rows = (data.recent_activity || []).filter((ev) => {
      if (userbotIdFilter && Number(ev.userbot_id) !== userbotIdFilter) return false;
      if (actionFilter !== "all" && String(ev.action_type || "").toLowerCase() !== actionFilter) return false;
      if (search && !(
        (ev.userbot_username || "").toLowerCase().includes(search) ||
        (ev.target_label || "").toLowerCase().includes(search) ||
        (ev.detail || "").toLowerCase().includes(search)
      )) return false;
      return true;
    }).slice(0, safeLimit);

    return {
      title: "Userbots Autonomous Activity Log",
      sheets: [{ name: "Userbot Activity", columns: filterExportColumns(EXPORT_SCHEMAS.userbot_activity, colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "search") {
    const cleanQ = (query.q || query.search || "").replace(/^@/, "").trim();
    if (!cleanQ) {
      return { title: "Global Search Results", sheets: [{ name: "Search Results", columns: [{ key: "info", label: "Info" }], rows: [{ info: "Empty query" }] }], timeWindow };
    }
    const perLimit = Math.min(2000, safeLimit);
    const buildSearchQuery = (baseClause, col, baseParam) => {
      const clauses = [baseClause];
      const params = [baseParam];
      appendSqlTimeBounds(col, timeWindow, clauses, params);
      params.push(perLimit);
      return { where: clauses.join(" AND "), params };
    };
    const uQ = buildSearchQuery("(username ILIKE $1 OR email ILIKE $1)", "created_at", `%${cleanQ}%`);
    const vQ = buildSearchQuery("(caption ILIKE $1 OR category ILIKE $1)", "created_at", `%${cleanQ}%`);
    const txQ = buildSearchQuery("(u.username ILIKE $1 OR u.email ILIKE $1 OR t.status ILIKE $1 OR t.sender_name ILIKE $1)", "t.created_at", `%${cleanQ}%`);
    const cQ = buildSearchQuery("((is_creator = true OR subscription_price > 0 OR is_managed = true) AND (username ILIKE $1 OR display_name ILIKE $1 OR creator_category ILIKE $1 OR creator_bio ILIKE $1))", "created_at", `%${cleanQ}%`);

    const [uRes, vRes, txRes, cRes] = await Promise.all([
      pool.query(`SELECT id, username, COALESCE(display_name, username) as display_name, email, CASE WHEN ${IS_VIP_USER_SQL("app_users")} THEN 'VIP' ELSE 'Free' END as tier, COALESCE(role, 'user') as role, COALESCE(is_userbot, false) as is_userbot, COALESCE(is_verified, false) as is_verified, COALESCE(is_banned, false) as is_banned, created_at FROM app_users WHERE ${uQ.where} LIMIT $${uQ.params.length}`, uQ.params),
      pool.query(`SELECT id, chat_id, message_id, caption, category, COALESCE(views,0)::bigint as views, COALESCE(downloads_count,0)::bigint as downloads_count, created_at FROM videos WHERE ${vQ.where} LIMIT $${vQ.params.length}`, vQ.params),
      pool.query(`SELECT t.id, t.app_user_id, u.username, u.email, t.sender_name, COALESCE(t.expected_amount, 0)::numeric as amount, CASE WHEN COALESCE(t.expected_amount,0) >= 1000 THEN 'NGN' ELSE 'USD' END as currency, COALESCE(t.transaction_type, 'payment') as transaction_type, COALESCE(t.status, 'PENDING') as status, t.created_at FROM transactions t LEFT JOIN app_users u ON t.app_user_id = u.id WHERE ${txQ.where} LIMIT $${txQ.params.length}`, txQ.params),
      pool.query(`SELECT id, username, display_name, email, creator_category, subscription_price, is_verified, is_managed, created_at FROM app_users WHERE ${cQ.where} LIMIT $${cQ.params.length}`, cQ.params)
    ]);
    return {
      title: `Global Search Export ("${cleanQ}")`,
      sheets: [
        { name: "Matched Users", columns: EXPORT_SCHEMAS.users.filter(c => ["id", "username", "display_name", "email", "tier", "role", "is_userbot", "is_verified", "is_banned", "created_at"].includes(c.key)), rows: applyPiiMasking(uRes.rows, maskPii) },
        { name: "Matched Videos", columns: EXPORT_SCHEMAS.videos.filter(c => ["id", "chat_id", "message_id", "caption", "category", "views", "downloads_count", "created_at"].includes(c.key)), rows: vRes.rows.map(r => ({ ...r, views: Number(r.views || 0), downloads_count: Number(r.downloads_count || 0) })) },
        { name: "Matched Creators", columns: EXPORT_SCHEMAS.creators.filter(c => ["id", "username", "display_name", "email", "creator_category", "subscription_price", "is_verified", "created_at"].includes(c.key)), rows: applyPiiMasking(cRes.rows, maskPii) },
        { name: "Matched Transactions", columns: EXPORT_SCHEMAS.transactions.filter(c => ["id", "app_user_id", "username", "email", "sender_name", "amount", "currency", "transaction_type", "status", "created_at"].includes(c.key)), rows: applyPiiMasking(txRes.rows.map(r => ({ ...r, amount: Number(r.amount || 0) })), maskPii) }
      ],
      timeWindow
    };
  }

  if (dataset === "engagement_likes" || dataset === "engagement_comments" || dataset === "engagement_saves" || dataset === "engagement_follows") {
    const typeKey = dataset.replace("engagement_", "");
    const rows = await fetchEngagementExportRows(pool, typeKey, query, safeLimit);
    return {
      title: `${ENGAGEMENT_SPECS[typeKey].label} Intelligence Stream`,
      sheets: [{
        name: ENGAGEMENT_SPECS[typeKey].label,
        columns: filterExportColumns(EXPORT_SCHEMAS[dataset], colsParam),
        rows
      }],
      timeWindow
    };
  }

  if (dataset === "behavior_events" || dataset === "user_sessions" || dataset === "ai_reports") {
    const rows = await getBehaviorExportRows({
      dataset,
      startAt: timeWindow.startAt,
      endAt: timeWindow.endAt,
      limit: safeLimit
    });
    const labels = {
      behavior_events: { title: "User Behavior Event Telemetry", sheet: "Behavior Events" },
      user_sessions: { title: "User Sessions Log", sheet: "User Sessions" },
      ai_reports: { title: "Admin AI Intelligence Reports", sheet: "AI Reports" }
    };
    const meta = labels[dataset];
    return {
      title: meta.title,
      sheets: [{ name: meta.sheet, columns: filterExportColumns(EXPORT_SCHEMAS[dataset], colsParam), rows }],
      timeWindow
    };
  }

  if (dataset === "all_workspaces") {
    const cap = Math.min(3000, safeLimit);
    const timeArgs = timeWindow.isBounded
      ? { timeRange: timeWindow.preset, startDate: timeWindow.startAt, endDate: timeWindow.endAt }
      : {};
    const [ov, cr, ub, ubAct, vid, usr, tx, rpt, stCr, stCat, dl] = await Promise.all([
      fetchDatasetSheetData("overview", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("creators", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("userbots", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("userbot_activity", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("videos", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("users", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("transactions", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("reports", { status: "all", ...timeArgs }, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("story_creators", timeArgs, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("stories", { status: "all", ...timeArgs }, { rowLimit: cap, maskPii }),
      fetchDatasetSheetData("downloads", timeArgs, { rowLimit: cap, maskPii })
    ]);
    return {
      title: timeWindow.isBounded
        ? `NaijaHomemade Full Platform Executive Workbook (${timeWindow.label})`
        : "NaijaHomemade Full Platform Executive Workbook",
      sheets: [
        ...ov.sheets,
        ...cr.sheets,
        ...ub.sheets,
        ...ubAct.sheets,
        ...vid.sheets,
        ...usr.sheets,
        ...tx.sheets,
        ...dl.sheets,
        ...stCr.sheets,
        ...stCat.sheets,
        ...rpt.sheets
      ],
      timeWindow
    };
  }

  throw Object.assign(new Error(`Unsupported export dataset: ${dataset}`), { statusCode: 400 });
}

router.get("/export", authenticateToken, isAdmin, async (req, res) => {
  try {
    const dataset = String(req.query.dataset || "overview").trim().toLowerCase();
    const format = String(req.query.format || "csv").trim().toLowerCase();
    const maskPii = req.query.maskPii === "1" || req.query.maskPii === "true";
    const rowLimit = Math.min(25000, Math.max(1, parseInt(req.query.limit, 10) || 10000));

    const allowedFormats = new Set(["csv", "tsv", "xlsx", "json", "ndjson", "html"]);
    if (!allowedFormats.has(format)) {
      return res.status(400).json({ error: `Unsupported format: ${format}` });
    }

    const { title, sheets, timeWindow } = await fetchDatasetSheetData(dataset, req.query, { rowLimit, maskPii });
    const primarySheet = sheets[0] || { name: dataset, columns: [], rows: [] };
    const totalRows = sheets.reduce((sum, s) => sum + (s.rows?.length || 0), 0);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const safeDataset = dataset.replace(/[^a-z0-9_-]/gi, "_");
    const rangeSegment = timeWindow?.isBounded ? `_${timeWindow.slug.replace(/[^a-z0-9_-]/gi, "_")}` : "";
    const filename = `nhm_${safeDataset}${rangeSegment}_${dateStamp}.${format}`;

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Export-Rows", String(totalRows));
    res.setHeader("X-Export-Format", format);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-Export-Rows, X-Export-Format");

    if (format === "xlsx") {
      const buf = buildXlsxWorkbookBuffer(sheets);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.send(buf);
    }

    if (format === "json") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.send(JSON.stringify({
        exported_at: new Date().toISOString(),
        exported_by: req.user?.username || "admin",
        dataset,
        title,
        time_range: timeWindow?.preset || "all",
        time_range_label: timeWindow?.label || "All Time",
        start_date: timeWindow?.startAt || null,
        end_date: timeWindow?.endAt || null,
        mask_pii: maskPii,
        total_rows: totalRows,
        sheets: sheets.map(s => ({
          name: s.name,
          row_count: s.rows.length,
          columns: s.columns,
          rows: s.rows
        }))
      }, null, 2));
    }

    if (format === "ndjson") {
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      const targetSheet = dataset === "overview" && !req.query.subSection && sheets[1] ? sheets[1] : primarySheet;
      return res.send(buildNdjsonExport(targetSheet.columns, targetSheet.rows));
    }

    if (format === "html") {
      const html = buildHtmlReport({
        title,
        subtitle: `${sheets.length} section${sheets.length === 1 ? "" : "s"} • ${totalRows.toLocaleString()} total rows`,
        generatedBy: req.user?.username || "admin",
        generatedAt: new Date().toISOString(),
        metadata: {
          Dataset: dataset,
          "Time Range": timeWindow?.label || "All Time",
          "PII Redacted": maskPii ? "Yes" : "No",
          Filters: [
            req.query.category && req.query.category !== "all" ? `category=${req.query.category}` : "",
            req.query.status && req.query.status !== "all" ? `status=${req.query.status}` : "",
            req.query.filter && req.query.filter !== "all" ? `filter=${req.query.filter}` : "",
            req.query.currency && req.query.currency !== "all" ? `currency=${req.query.currency}` : "",
            req.query.device && req.query.device !== "all" ? `device=${req.query.device}` : "",
            req.query.search || req.query.q ? `search=${req.query.search || req.query.q}` : ""
          ].filter(Boolean).join(", ") || "None"
        },
        sheets
      });
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.send(html);
    }

    // CSV or TSV
    const delimiter = format === "tsv" ? "\t" : ",";
    const targetSheet = dataset === "overview" && !req.query.subSection && sheets[1] ? sheets[1] : primarySheet;
    const text = buildDelimitedExport(targetSheet.columns, targetSheet.rows, delimiter);
    res.setHeader("Content-Type", format === "tsv" ? "text/tab-separated-values; charset=utf-8" : "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(text);
  } catch (err) {
    console.error("[ADMIN EXPORT ERROR]", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Export failed" });
  }
});

// ==========================================
// 🟢 ENGINE TASKS & AUTOMATION CONTROL PROXY
// ==========================================
async function forwardEngineTaskProxy(req, res, { method = "GET", enginePath, params = null, data = null, timeout = 25000 }) {
  const { baseUrl, apiKey: engineKey } = getEngineClientConfig();
  if (!engineKey) {
    return res.status(500).json({ error: "Engine API key not configured on backend server." });
  }
  try {
    res.setHeader("Cache-Control", "no-store");
    const response = await axios({
      method,
      url: `${baseUrl}${enginePath}`,
      params: params || undefined,
      data: data || undefined,
      headers: {
        "Content-Type": "application/json",
        "X-Watermark-Key": engineKey,
      },
      timeout,
    });
    return res.status(response.status || 200).json(response.data);
  } catch (err) {
    const status = err.response?.status || 502;
    const detail = err.response?.data?.detail || err.response?.data?.error || err.message || "Engine request failed";
    console.error(`[ADMIN ENGINE TASKS PROXY ERROR] ${method} ${enginePath}:`, status, detail);
    return res.status(status).json({ error: detail });
  }
}

router.get("/engine-tasks", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "GET", enginePath: "/api/admin-tasks/overview" })
);

// ==========================================
// 🟢 PLATFORM ENGAGEMENT INTELLIGENCE DRILL-DOWNS
// ==========================================
router.get("/engagement/:type", authenticateToken, isAdmin, async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const data = await fetchEngagementAnalytics(pool, req.params.type, req.query);
    return res.json(data);
  } catch (err) {
    console.error(`[ADMIN ENGAGEMENT ${req.params.type}] ERROR:`, err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to load engagement analytics" });
  }
});

router.delete("/engagement/comments/:id", authenticateToken, isAdmin, async (req, res) => {
  try {
    const commentId = parseInt(req.params.id, 10);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return res.status(400).json({ error: "Invalid comment ID" });
    }
    const delRes = await pool.query("DELETE FROM comments WHERE id = $1 RETURNING id, message_id", [commentId]);
    if (delRes.rows.length === 0) {
      return res.status(404).json({ error: "Comment not found" });
    }
    const msgId = delRes.rows[0].message_id;
    if (msgId) {
      await pool.query(
        "UPDATE videos SET comments_count = (SELECT COUNT(*)::bigint FROM comments WHERE message_id = $1) WHERE message_id = $1",
        [msgId]
      );
    }
    return res.json({ success: true, deletedId: commentId });
  } catch (err) {
    console.error("[ADMIN DELETE COMMENT ERROR]:", err);
    return res.status(500).json({ error: "Failed to delete comment" });
  }
});

router.get("/engine-tasks/logs", authenticateToken, isAdmin, (req, res) => {
  const { task, level, search, lines } = req.query;
  return forwardEngineTaskProxy(req, res, {
    method: "GET",
    enginePath: "/api/admin-tasks/logs",
    params: {
      ...(task ? { task } : {}),
      ...(level ? { level } : {}),
      ...(search ? { search } : {}),
      ...(lines ? { lines } : {}),
    },
  });
});

router.post("/engine-tasks/task/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/task/update", data: req.body })
);

router.post("/engine-tasks/task/action", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/task/action", data: req.body })
);

router.post("/engine-tasks/tracker/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/tracker/update", data: req.body })
);

router.post("/engine-tasks/destinations/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/destinations/update", data: req.body })
);

router.post("/engine-tasks/source-config/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/source-config/update", data: req.body })
);

router.post("/engine-tasks/x-cookies/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/x-cookies/update", data: req.body })
);

// ==========================================
// 🍪 DEDICATED COOKIES & SESSIONS COMMAND CENTER
// ==========================================
router.get("/cookies/overview", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "GET", enginePath: "/api/admin-tasks/cookies/overview" })
);

router.post("/cookies/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/cookies/update", data: req.body })
);

router.post("/cookies/probe", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/cookies/probe", data: req.body, timeout: 55000 })
);

router.post("/cookies/reset-cooldown", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/cookies/reset-cooldown", data: req.body })
);

router.post("/cookies/pause-tasks", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/cookies/pause-tasks", data: req.body })
);

router.post("/cookies/clear", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/cookies/clear", data: req.body })
);

// ==========================================
// 🤖 DEDICATED AI MODELS, TOKENS, SPEND & OPS COMMAND CENTER
// ==========================================
router.get("/ai-ops/overview", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { baseUrl, apiKey } = getEngineClientConfig();
    if (!apiKey) {
      return res.status(500).json({ error: "Engine API key not configured on web backend." });
    }
    const winRaw = String(req.query.window || "7d").trim().toLowerCase();
    const winParam = ["24h", "7d", "30d"].includes(winRaw) ? winRaw : "7d";
    const intervalSql = winParam === "24h" ? "24 hours" : winParam === "30d" ? "30 days" : "7 days";
    const refreshParam = req.query.refresh === "1" || req.query.refresh === "true" ? "true" : "false";

    const [engineRes, dbStatsRes, dbRecentRes] = await Promise.all([
      axios.get(`${baseUrl}/api/admin-ai/overview`, {
        params: { window: winParam, refresh: refreshParam },
        headers: { "X-Watermark-Key": apiKey, "x-api-key": apiKey },
        timeout: 25000,
      }),
      pool
        .query(
          `SELECT
             COUNT(*)::int AS total_all_time,
             COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '${intervalSql}')::int AS total_window,
             COUNT(DISTINCT focus_area) FILTER (WHERE created_at >= NOW() - INTERVAL '${intervalSql}')::int AS domains_audited_window
           FROM admin_ai_reports`
        )
        .catch(() => ({ rows: [{ total_all_time: 0, total_window: 0, domains_audited_window: 0 }] })),
      pool
        .query(
          `SELECT r.id, r.scope, r.focus_area AS domain, r.time_window, r.model_used, r.headline,
                  au.username AS created_by_username, r.created_at,
                  (r.analysis_json->>'health_score') AS health_score,
                  (r.analysis_json->>'health_grade') AS health_grade
           FROM admin_ai_reports r
           LEFT JOIN app_users au ON au.id = r.created_by_admin_id
           ORDER BY r.created_at DESC
           LIMIT 25`
        )
        .catch(() => ({ rows: [] })),
    ]);

    const [byDomainRes, byModelRes] = await Promise.all([
      pool
        .query(
          `SELECT focus_area AS domain, COUNT(*)::int AS runs, MAX(created_at) AS last_run
           FROM admin_ai_reports
           WHERE created_at >= NOW() - INTERVAL '${intervalSql}'
           GROUP BY focus_area
           ORDER BY runs DESC
           LIMIT 20`
        )
        .catch(() => ({ rows: [] })),
      pool
        .query(
          `SELECT COALESCE(model_used, 'deterministic') AS model, COUNT(*)::int AS runs
           FROM admin_ai_reports
           WHERE created_at >= NOW() - INTERVAL '${intervalSql}'
           GROUP BY COALESCE(model_used, 'deterministic')
           ORDER BY runs DESC
           LIMIT 12`
        )
        .catch(() => ({ rows: [] })),
    ]);

    const payload = engineRes.data || {};
    const statsRow = dbStatsRes.rows?.[0] || {};
    return res.json({
      ...payload,
      audit_reports: {
        total_all_time: Number(statsRow.total_all_time || 0),
        total_window: Number(statsRow.total_window || 0),
        domains_audited_window: Number(statsRow.domains_audited_window || 0),
        by_domain: byDomainRes.rows || [],
        by_model: byModelRes.rows || [],
        recent: (dbRecentRes.rows || []).map((r) => ({
          id: r.id,
          scope: r.scope,
          domain: r.domain,
          time_window: r.time_window,
          model_used: r.model_used,
          headline: r.headline,
          health_score: r.health_score != null ? Number(r.health_score) : null,
          health_grade: r.health_grade || null,
          created_by_username: r.created_by_username || null,
          created_at: r.created_at,
        })),
      },
    });
  } catch (err) {
    const status = err.response?.status || 502;
    const msg = err.response?.data?.detail || err.response?.data?.error || err.message || "AI Ops overview failed";
    return res.status(status).json({ error: msg });
  }
});

router.post("/ai-ops/task/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-ai/task/update", data: req.body })
);

router.post("/ai-ops/budget/update", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-ai/budget/update", data: req.body })
);

router.post("/ai-ops/probe-model", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-ai/probe-model", data: req.body, timeout: 30000 })
);

router.post("/ai-ops/repair-deprecated", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-ai/repair-deprecated", data: req.body || {}, timeout: 25000 })
);

router.post("/ai-ops/config/reset", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-ai/config/reset", data: req.body || {} })
);

router.post("/ai-ops/activity/clear", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-ai/activity/clear", data: req.body || {} })
);

// ==========================================
// 🔎 DEDICATED SEO, INDEXING & ORGANIC GROWTH COMMAND CENTER
// ==========================================
router.get("/seo/overview", authenticateToken, isAdmin, async (req, res) => {
  try {
    const winRaw = String(req.query.window || "7d").trim().toLowerCase();
    const force = req.query.refresh === "1" || req.query.refresh === "true";
    const data = await fetchAdminSeoOverview(winRaw, { force });
    return res.json(data);
  } catch (err) {
    console.error("[ADMIN SEO OVERVIEW ERROR]", err.message);
    return res.status(500).json({ error: err.message || "Failed to load SEO overview" });
  }
});

router.post("/seo/inspect-url", authenticateToken, isAdmin, async (req, res) => {
  try {
    const rawPath = req.body?.path || "/";
    const result = await inspectLiveSeoUrl(rawPath, { checkOgImage: true });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || "URL inspection failed" });
  }
});

router.post("/seo/crawl-audit", authenticateToken, isAdmin, async (req, res) => {
  try {
    const result = await runSitewideCrawlAudit();
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Sitewide crawl audit failed" });
  }
});

router.post("/seo/cache/clear", authenticateToken, isAdmin, (req, res) => {
  const target = String(req.body?.target || "all").trim().toLowerCase();
  const out = clearSeoCaches(target);
  invalidateSeoOverviewCache();
  return res.json({ success: true, ...out });
});

router.post("/seo/page-meta/save", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { page_key, title, description, heading, intro, robots } = req.body || {};
    const saved = await upsertSeoMetaOverride(
      page_key,
      { title, description, heading, intro, robots },
      req.user?.username || "admin"
    );
    clearSeoCaches("feed");
    invalidateSeoOverviewCache();
    return res.json({ success: true, override: saved });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Failed to save SEO meta override" });
  }
});

router.post("/seo/page-meta/reset", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { page_key } = req.body || {};
    const out = await deleteSeoMetaOverride(page_key);
    clearSeoCaches("feed");
    invalidateSeoOverviewCache();
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Failed to reset SEO meta override" });
  }
});

router.post("/seo/video/update", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { message_id, caption, seo_description, search_phrase } = req.body || {};
    const video = await updateVideoSeoFields(message_id, { caption, seo_description, search_phrase });
    return res.json({ success: true, video });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Failed to update video SEO fields" });
  }
});

router.post("/seo/video/ai-expand", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { message_id, dry_run } = req.body || {};
    const out = await aiExpandVideoSeo(message_id, { dryRun: Boolean(dry_run) });
    return res.json(out);
  } catch (err) {
    return res.status(502).json({ error: err.message || "AI SEO expansion failed" });
  }
});

router.post("/seo/batch-enrich", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { message_ids, limit, dry_run } = req.body || {};
    const out = await batchAiExpandMissingSeo({
      messageIds: Array.isArray(message_ids) ? message_ids : [],
      limit: Number(limit || 10),
      dryRun: Boolean(dry_run),
    });
    return res.json(out);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Batch AI SEO enrichment failed" });
  }
});

router.post("/seo/batch-save", authenticateToken, isAdmin, async (req, res) => {
  try {
    const { items } = req.body || {};
    const out = await batchSaveVideoSeo(items);
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Batch SEO save failed" });
  }
});

router.post("/seo/bots/reset", authenticateToken, isAdmin, (req, res) => {
  resetBotTelemetry();
  return res.json({ success: true });
});

router.post("/engine-tasks/service/restart", authenticateToken, isAdmin, (req, res) =>
  forwardEngineTaskProxy(req, res, { method: "POST", enginePath: "/api/admin-tasks/service/restart", data: req.body || {}, timeout: 30000 })
);

/* =====================================================================
   PUBLIC TELEGRAM CREATOR CHANNELS (ISOLATED ACCOUNT #2 PIPELINE API)
   - Never mutates app_users.source_channel (Account #1 private intake)
   - Strictly filters to public/non-VIP r2: preview clips
===================================================================== */
const PUBLIC_CHANNELS_ENGINE_KEYS = () =>
  [
    process.env.API_UPLOAD_KEY,
    process.env.SIGNING_SECRET,
    process.env.JWT_SECRET,
    process.env.ADMIN_PASSWORD,
    process.env.WATERMARK_API_KEY,
    process.env.ENGINE_API_KEY,
  ].filter(Boolean);

const requireAdminOrEngineKey = (req, res, next) => {
  const providedKey = String(
    req.headers["x-api-key"] ||
    req.headers["x-api-secret"] ||
    req.query?.api_key ||
    ""
  ).trim();
  if (providedKey && PUBLIC_CHANNELS_ENGINE_KEYS().includes(providedKey)) {
    req.isEngineApiAuth = true;
    return next();
  }
  return authenticateToken(req, res, () => isAdmin(req, res, next));
};

router.get("/public-channels/eligible", requireAdminOrEngineKey, async (req, res) => {
  try {
    const minTotalVideos = Math.max(1, Math.min(500, parseInt(req.query.min_total_videos, 10) || 15));
    const min7dVideos = Math.max(0, Math.min(200, parseInt(req.query.min_7d_videos, 10) || 10));
    const minPublicVideos = Math.max(1, Math.min(100, parseInt(req.query.min_public_videos, 10) || 3));
    const includeExisting = ["1", "true", "yes"].includes(String(req.query.include_existing || "0").toLowerCase());
    const onlyExisting = ["1", "true", "yes"].includes(String(req.query.only_existing || "0").toLowerCase());
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 30));
    const videosPerCreator = Math.max(0, Math.min(15, parseInt(req.query.videos_per_creator, 10) || 8));

    let channelFilterSql = "";
    if (onlyExisting) {
      channelFilterSql = "AND COALESCE(public_telegram_channel_id, '') <> ''";
    } else if (!includeExisting) {
      channelFilterSql = "AND COALESCE(public_telegram_channel_id, '') = ''";
    }

    const creatorsRes = await pool.query(
      `SELECT id, username, display_name, creator_bio, creator_category, avatar_url,
              subscription_price, is_verified, telegram_user_id,
              public_telegram_channel_id, public_telegram_username,
              public_telegram_url, public_telegram_created_at, created_at
       FROM app_users
       WHERE is_managed = TRUE
         AND COALESCE(is_banned, FALSE) = FALSE
         AND COALESCE(is_userbot, FALSE) = FALSE
         ${channelFilterSql}
       ORDER BY id ASC`
    );

    const creators = creatorsRes.rows || [];
    if (creators.length === 0) {
      return res.json({
        success: true,
        criteria: { min_total_videos: minTotalVideos, min_7d_videos: min7dVideos, min_public_videos: minPublicVideos, include_existing: includeExisting, only_existing: onlyExisting },
        total_eligible: 0,
        creators: [],
      });
    }

    // Build numeric uploader ID -> creator ID map (strictly bigint, zero ::text casts)
    const uploaderToCreatorId = new Map();
    const uploaderIdSet = new Set();
    for (const c of creators) {
      const cidStr = String(c.id);
      uploaderToCreatorId.set(cidStr, c.id);
      uploaderIdSet.add(cidStr);
      if (c.telegram_user_id != null && /^-?\d+$/.test(String(c.telegram_user_id))) {
        const tgStr = String(c.telegram_user_id);
        if (!uploaderToCreatorId.has(tgStr)) {
          uploaderToCreatorId.set(tgStr, c.id);
        }
        uploaderIdSet.add(tgStr);
      }
    }
    const allUploaderIds = Array.from(uploaderIdSet);

    const [videoStatsRes, followStatsRes] = await Promise.all([
      pool.query(
        `SELECT v.uploader_id,
                COUNT(*)::int AS total_videos,
                COUNT(*) FILTER (
                  WHERE LOWER(COALESCE(v.category, '')) NOT IN ('premium', 'vip', 'community')
                    AND COALESCE(v.is_community, FALSE) = FALSE
                    AND v.cloudflare_id LIKE 'r2:%'
                    AND (v.duration IS NULL OR v.duration <= 95)
                )::int AS public_videos_total,
                COUNT(*) FILTER (WHERE v.created_at >= NOW() - INTERVAL '7 days')::int AS videos_7d,
                COUNT(*) FILTER (
                  WHERE v.created_at >= NOW() - INTERVAL '7 days'
                    AND LOWER(COALESCE(v.category, '')) NOT IN ('premium', 'vip', 'community')
                    AND COALESCE(v.is_community, FALSE) = FALSE
                    AND v.cloudflare_id LIKE 'r2:%'
                    AND (v.duration IS NULL OR v.duration <= 95)
                )::int AS public_videos_7d,
                COALESCE(SUM(CASE WHEN v.created_at >= NOW() - INTERVAL '30 days' THEN COALESCE(v.views, 0) ELSE 0 END), 0)::bigint AS views_30d,
                MAX(v.created_at) AS last_video_at
         FROM videos v
         WHERE v.uploader_id = ANY($1::BIGINT[])
           AND LOWER(COALESCE(v.category, '')) != 'community'
           AND COALESCE(v.is_community, FALSE) = FALSE
         GROUP BY v.uploader_id`,
        [allUploaderIds]
      ),
      pool.query(
        `SELECT creator_id, COUNT(*)::int AS followers_count
         FROM creator_follows
         WHERE creator_id = ANY($1::BIGINT[])
         GROUP BY creator_id`,
        [allUploaderIds]
      ).catch(() => ({ rows: [] })),
    ]);

    const statsByCreator = new Map();
    for (const row of videoStatsRes.rows || []) {
      const cid = uploaderToCreatorId.get(String(row.uploader_id));
      if (!cid) continue;
      const cur = statsByCreator.get(cid) || {
        total_videos: 0,
        public_videos_total: 0,
        videos_7d: 0,
        public_videos_7d: 0,
        views_30d: 0,
        last_video_at: null,
      };
      cur.total_videos += Number(row.total_videos || 0);
      cur.public_videos_total += Number(row.public_videos_total || 0);
      cur.videos_7d += Number(row.videos_7d || 0);
      cur.public_videos_7d += Number(row.public_videos_7d || 0);
      cur.views_30d += Number(row.views_30d || 0);
      if (row.last_video_at && (!cur.last_video_at || new Date(row.last_video_at) > new Date(cur.last_video_at))) {
        cur.last_video_at = row.last_video_at;
      }
      statsByCreator.set(cid, cur);
    }

    const followersByCreator = new Map();
    for (const row of followStatsRes.rows || []) {
      const cid = uploaderToCreatorId.get(String(row.creator_id));
      if (!cid) continue;
      followersByCreator.set(cid, (followersByCreator.get(cid) || 0) + Number(row.followers_count || 0));
    }

    const ranked = [];
    for (const c of creators) {
      const st = statsByCreator.get(c.id) || {
        total_videos: 0,
        public_videos_total: 0,
        videos_7d: 0,
        public_videos_7d: 0,
        views_30d: 0,
        last_video_at: null,
      };
      const followersCount = followersByCreator.get(c.id) || 0;
      const hasChannel = Boolean(c.public_telegram_channel_id);

      // Existing channels stay eligible for daily feed sync even if 7d dips slightly;
      // newly created channels must pass full "very active" gate.
      if (!onlyExisting && !hasChannel) {
        if (st.total_videos < minTotalVideos) continue;
        if (st.videos_7d < min7dVideos) continue;
        if (st.public_videos_total < minPublicVideos) continue;
      } else if (onlyExisting && st.public_videos_total < 1) {
        continue;
      }

      const activityScore = Number(
        (
          st.public_videos_7d * 18 +
          st.videos_7d * 8 +
          Math.min(st.total_videos, 150) * 1.5 +
          Math.log10(st.views_30d + 10) * 20 +
          Math.min(followersCount, 500) * 0.4
        ).toFixed(2)
      );

      ranked.push({
        id: c.id,
        username: c.username,
        display_name: c.display_name || c.username,
        creator_bio: c.creator_bio || "",
        creator_category: c.creator_category || "Creator",
        avatar_url: c.avatar_url || "",
        subscription_price: Number(c.subscription_price || 0),
        is_verified: Boolean(c.is_verified),
        public_telegram_channel_id: c.public_telegram_channel_id || null,
        public_telegram_username: c.public_telegram_username || null,
        public_telegram_url: c.public_telegram_url || null,
        public_telegram_created_at: c.public_telegram_created_at || null,
        total_videos: st.total_videos,
        public_videos_total: st.public_videos_total,
        videos_7d: st.videos_7d,
        public_videos_7d: st.public_videos_7d,
        views_30d: st.views_30d,
        followers_count: followersCount,
        last_video_at: st.last_video_at,
        activity_score: activityScore,
        recent_public_videos: [],
        _tg_id: c.telegram_user_id || null,
      });
    }

    ranked.sort((a, b) => b.activity_score - a.activity_score || b.videos_7d - a.videos_7d || b.total_videos - a.total_videos);
    const totalEligible = ranked.length;
    const selected = ranked.slice(0, limit);

    // Fetch up to N recent strictly non-VIP r2: preview clips ONLY for selected creators
    if (videosPerCreator > 0 && selected.length > 0) {
      const selectedUploaderIds = [];
      const selectedMap = new Map();
      for (const item of selected) {
        selectedUploaderIds.push(String(item.id));
        selectedMap.set(String(item.id), item);
        if (item._tg_id != null && /^-?\d+$/.test(String(item._tg_id))) {
          selectedUploaderIds.push(String(item._tg_id));
          if (!selectedMap.has(String(item._tg_id))) {
            selectedMap.set(String(item._tg_id), item);
          }
        }
      }

      const recentClipsRes = await pool.query(
        `WITH RankedPublicClips AS (
           SELECT v.message_id, v.uploader_id, v.cloudflare_id, v.caption, v.category,
                  v.duration, v.views, v.created_at,
                  ROW_NUMBER() OVER (PARTITION BY v.uploader_id ORDER BY v.created_at DESC) AS rn
           FROM videos v
           WHERE v.uploader_id = ANY($1::BIGINT[])
             AND LOWER(COALESCE(v.category, '')) NOT IN ('premium', 'vip', 'community')
             AND COALESCE(v.is_community, FALSE) = FALSE
             AND v.cloudflare_id LIKE 'r2:%'
             AND (v.duration IS NULL OR v.duration <= 95)
         )
         SELECT message_id, uploader_id, cloudflare_id, caption, category, duration, views, created_at
         FROM RankedPublicClips
         WHERE rn <= $2
         ORDER BY created_at DESC`,
        [Array.from(new Set(selectedUploaderIds)), videosPerCreator]
      );

      for (const clip of recentClipsRes.rows || []) {
        const target = selectedMap.get(String(clip.uploader_id));
        if (!target) continue;
        if (target.recent_public_videos.length >= videosPerCreator) continue;
        target.recent_public_videos.push({
          message_id: clip.message_id,
          cloudflare_id: clip.cloudflare_id,
          r2_key: String(clip.cloudflare_id || "").replace(/^r2:/, ""),
          caption: clip.caption || "",
          category: clip.category || "baddies",
          duration: clip.duration != null ? Number(clip.duration) : null,
          views: Number(clip.views || 0),
          created_at: clip.created_at,
        });
      }
    }

    const cleaned = selected.map(({ _tg_id, ...rest }) => rest);
    return res.json({
      success: true,
      criteria: {
        min_total_videos: minTotalVideos,
        min_7d_videos: min7dVideos,
        min_public_videos: minPublicVideos,
        include_existing: includeExisting,
        only_existing: onlyExisting,
      },
      total_eligible: totalEligible,
      returned: cleaned.length,
      creators: cleaned,
    });
  } catch (err) {
    console.error("[PUBLIC CHANNELS ELIGIBLE ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to fetch eligible creators" });
  }
});

router.post("/public-channels/register", requireAdminOrEngineKey, async (req, res) => {
  try {
    const {
      creator_id,
      username,
      channel_id,
      channel_username,
      channel_url,
      sync_social_link = true,
    } = req.body || {};

    if (!creator_id && !username) {
      return res.status(400).json({ error: "creator_id or username is required" });
    }
    const cleanChannelId = String(channel_id || "").trim();
    const cleanUrl = String(channel_url || "").trim();
    const cleanChannelUsername = String(channel_username || "").trim().replace(/^@+/, "") || null;

    if (!cleanChannelId || !/^-?\d+$/.test(cleanChannelId)) {
      return res.status(400).json({ error: "Valid numeric channel_id is required" });
    }
    if (!cleanUrl || !/^https?:\/\/(t\.me|telegram\.me)\//i.test(cleanUrl)) {
      return res.status(400).json({ error: "Valid https://t.me/... channel_url is required" });
    }

    const lookupRes = creator_id
      ? await pool.query(
          `SELECT id, username, is_managed, source_channel, social_links
           FROM app_users WHERE id = $1 LIMIT 1`,
          [Number(creator_id)]
        )
      : await pool.query(
          `SELECT id, username, is_managed, source_channel, social_links
           FROM app_users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
          [String(username).trim()]
        );

    if (lookupRes.rows.length === 0) {
      return res.status(404).json({ error: "Creator not found" });
    }

    const target = lookupRes.rows[0];
    if (String(target.source_channel || "").trim() === cleanChannelId) {
      return res.status(409).json({ error: "Security guard: public channel_id cannot match private source_channel" });
    }

    // NEVER touch source_channel; update public_telegram_* and sync social_links.telegram cleanly
    const updateRes = await pool.query(
      `UPDATE app_users
       SET public_telegram_channel_id = $1,
           public_telegram_username = $2,
           public_telegram_url = $3,
           public_telegram_created_at = COALESCE(public_telegram_created_at, NOW()),
           social_links = CASE
             WHEN $4::BOOLEAN = TRUE
             THEN jsonb_set(COALESCE(social_links, '{}'::jsonb), '{telegram}', to_jsonb($3::text), true)
             ELSE social_links
           END
       WHERE id = $5
       RETURNING id, username, display_name, is_managed,
                 public_telegram_channel_id, public_telegram_username,
                 public_telegram_url, public_telegram_created_at, social_links`,
      [cleanChannelId, cleanChannelUsername, cleanUrl, Boolean(sync_social_link), target.id]
    );

    return res.json({
      success: true,
      creator: updateRes.rows[0],
    });
  } catch (err) {
    console.error("[PUBLIC CHANNELS REGISTER ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to register public channel" });
  }
});

router.get("/public-channels/overview", requireAdminOrEngineKey, async (req, res) => {
  try {
    const [summaryRes, recentRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE is_managed = TRUE AND COALESCE(is_banned, FALSE) = FALSE AND COALESCE(is_userbot, FALSE) = FALSE)::int AS total_managed,
           COUNT(*) FILTER (WHERE is_managed = TRUE AND COALESCE(public_telegram_channel_id, '') <> '')::int AS provisioned_count,
           COUNT(*) FILTER (WHERE is_managed = TRUE AND COALESCE(public_telegram_username, '') <> '')::int AS public_username_count,
           COUNT(*) FILTER (WHERE is_managed = TRUE AND COALESCE(public_telegram_channel_id, '') <> '' AND COALESCE(public_telegram_username, '') = '')::int AS invite_link_count
         FROM app_users`
      ),
      pool.query(
        `SELECT id, username, display_name, avatar_url, creator_category,
                public_telegram_channel_id, public_telegram_username,
                public_telegram_url, public_telegram_created_at
         FROM app_users
         WHERE is_managed = TRUE AND COALESCE(public_telegram_channel_id, '') <> ''
         ORDER BY public_telegram_created_at DESC NULLS LAST, id DESC
         LIMIT 50`
      ),
    ]);

    return res.json({
      success: true,
      summary: summaryRes.rows[0] || {
        total_managed: 0,
        provisioned_count: 0,
        public_username_count: 0,
        invite_link_count: 0,
      },
      channels: recentRes.rows || [],
    });
  } catch (err) {
    console.error("[PUBLIC CHANNELS OVERVIEW ERROR]", err);
    return res.status(500).json({ error: err.message || "Failed to load public channels overview" });
  }
});

router.use(
  "/ai-audit",
  createAdminAiAuditRouter({
    authenticateToken,
    isAdmin,
    fetchAdminStatsData,
    fetchScopedOverviewData,
  })
);

export default router;