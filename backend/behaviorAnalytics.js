import express from "express";
import axios from "axios";
import { rateLimit } from "express-rate-limit";
import pool from "./db.js";
import { JWT_SECRET } from "./auth.js";
import { extractClientInfo } from "./downloadTracker.js";
import { resolveViewerIdentity } from "./personalization.js";
import {
  ISSUE_EVENT_KINDS,
  ensureUserDiagnosticsSchema,
  recordIssueEventsBatch,
  attachDiagnosticsPublicRoutes,
  attachDiagnosticsAdminRoutes,
  getDiagnosticsDigestSnapshot,
  dispatchAdminAlert,
} from "./userDiagnostics.js";

export const DEFAULT_ENGINE_URL = "https://engine.naijahomemade.com";
const MAX_BATCH_EVENTS = 50;
const MAX_METADATA_BYTES = 2048;

const EVENT_CATEGORY_MAP = {
  session_start: "session",
  session_heartbeat: "session",
  session_end: "session",
  page_view: "navigation",
  tab_switch: "navigation",
  route_change: "navigation",
  modal_open: "navigation",
  signup_start: "auth",
  signup_complete: "auth",
  login_success: "auth",
  login_failed: "auth",
  login_prompt_shown: "auth",
  login_prompt_cta: "auth",
  login_prompt_dismiss: "auth",
  auth_step_view: "auth",
  auth_modal_abandon: "auth",
  otp_modal_open: "auth",
  otp_code_sent: "auth",
  otp_send_failed: "auth",
  otp_verify_failed: "auth",
  otp_modal_abandon: "auth",
  age_gate_view: "auth",
  age_gate_enter: "auth",
  age_gate_leave: "auth",
  email_verified: "auth",
  logout: "auth",
  video_open: "playback",
  video_play: "playback",
  video_quartile: "playback",
  video_complete: "playback",
  video_skip: "playback",
  video_replay: "playback",
  video_audio_toggle: "playback",
  album_open: "discovery",
  feed_mode_switch: "discovery",
  feed_sort_switch: "discovery",
  category_select: "discovery",
  search_open: "discovery",
  search_execute: "discovery",
  search_result_click: "discovery",
  search_suggestion_click: "discovery",
  card_impressions_batch: "discovery",
  feed_depth: "discovery",
  trend_click: "discovery",
  discover_open: "discovery",
  creator_profile_view: "discovery",
  creator_tab_switch: "discovery",
  creator_link_click: "discovery",
  follow_list_open: "discovery",
  story_open: "playback",
  story_slide_view: "playback",
  story_complete: "playback",
  story_skip: "playback",
  highlight_open: "playback",
  like: "engagement",
  unlike: "engagement",
  save: "engagement",
  unsave: "engagement",
  repost: "engagement",
  unrepost: "engagement",
  share: "engagement",
  comment_open: "engagement",
  comment_create: "engagement",
  comment_like: "engagement",
  comment_dislike: "engagement",
  comment_search_click: "engagement",
  download: "engagement",
  not_interested: "preference",
  preferences_update: "preference",
  onboarding_complete: "preference",
  setting_change: "preference",
  follow: "social",
  unfollow: "social",
  dm_inbox_open: "social",
  dm_thread_open: "social",
  dm_sent: "social",
  dm_paywall_blocked: "social",
  dm_paywall_unlock_click: "social",
  dm_shared_post_click: "social",
  notification_open: "social",
  paywall_view: "monetization",
  paywall_abandon: "monetization",
  star_store_open: "monetization",
  subscribe_modal_open: "monetization",
  tip_modal_open: "monetization",
  ppv_modal_open: "monetization",
  checkout_start: "monetization",
  checkout_abandon: "monetization",
  checkout_error: "monetization",
  checkout_complete: "conversion",
  subscription_created: "conversion",
  tip_sent: "conversion",
  star_spend: "conversion",
  video_unlock: "conversion",
  ad_trigger: "ads",
  ad_close: "ads",
  ad_return: "ads",
  adblock_detected: "ads",
  creator_setup_open: "creator",
  creator_kyc_submit: "creator",
  creator_kyc_error: "creator",
  creator_upload_open: "creator",
  creator_upload_file_selected: "creator",
  creator_upload_start: "creator",
  creator_upload_complete: "creator",
  creator_upload_error: "creator",
  creator_upload_cancel: "creator",
  report_submit: "moderation",
  js_error: "error",
  promise_error: "error",
  react_crash: "error",
  playback_error: "error",
  api_error: "error",
  upload_error: "error",
  playback_stall: "performance",
  playback_ttff: "performance",
  web_vitals: "performance",
  feedback_submit: "support",
};

const lastActiveWriteCache = new Map();
const overviewCache = new Map();
const overviewInFlight = new Map();
const OVERVIEW_CACHE_TTL_MS = 60000;
const ROLLUP_CHUNK_SIZE = 200000;
let rollupSyncPromise = null;

export function categorizeEventType(eventType) {
  const key = String(eventType || "").trim().toLowerCase();
  return EVENT_CATEGORY_MAP[key] || "general";
}

function sanitizeText(val, maxLen = 160) {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/[\u0000-\u001f]/g, " ").trim();
  if (!s) return null;
  return s.slice(0, maxLen);
}

const SENSITIVE_META_KEYS = new Set([
  "password",
  "token",
  "jwt",
  "secret",
  "authorization",
  "otp",
  "code",
  "card",
  "cvv",
  "cookie",
]);

function normalizeMetadata(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const clean = {};
  let keys = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (keys >= 20) break;
    const key = sanitizeText(k, 48);
    if (!key || SENSITIVE_META_KEYS.has(key.toLowerCase())) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "string") {
      clean[key] = sanitizeText(v, 220);
    } else if (typeof v === "number") {
      if (Number.isFinite(v)) clean[key] = v;
    } else if (typeof v === "boolean") {
      clean[key] = v;
    } else if (Array.isArray(v)) {
      clean[key] = v.slice(0, 8).map((item) => (typeof item === "string" ? sanitizeText(item, 60) : item));
    }
    keys += 1;
  }
  try {
    const serialized = JSON.stringify(clean);
    if (serialized.length <= MAX_METADATA_BYTES) return clean;
    return { truncated: true, preview: serialized.slice(0, 400) };
  } catch {
    return {};
  }
}

export async function ensureBehaviorSchema(db = pool) {
  await db.query(`
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS signup_source TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS signup_country TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS signup_device TEXT;
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_app_users_last_active
    ON app_users (last_active_at DESC NULLS LAST)
    WHERE last_active_at IS NOT NULL;
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id SERIAL PRIMARY KEY,
      session_id VARCHAR(96) UNIQUE NOT NULL,
      user_id INTEGER,
      viewer_id VARCHAR(96),
      started_at TIMESTAMPTZ DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ DEFAULT NOW(),
      ended_at TIMESTAMPTZ,
      duration_seconds INTEGER DEFAULT 0,
      event_count INTEGER DEFAULT 0,
      page_views INTEGER DEFAULT 0,
      entry_path TEXT,
      exit_path TEXT,
      referrer TEXT,
      utm_source VARCHAR(120),
      utm_medium VARCHAR(120),
      utm_campaign VARCHAR(120),
      country_code VARCHAR(16),
      country_name VARCHAR(100),
      city VARCHAR(100),
      device_type VARCHAR(32),
      os VARCHAR(48),
      browser VARCHAR(48),
      viewport VARCHAR(32),
      ip_address VARCHAR(64),
      is_authenticated BOOLEAN DEFAULT FALSE
    );

    CREATE INDEX IF NOT EXISTS idx_user_sessions_last_seen
      ON user_sessions (last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user_recent
      ON user_sessions (user_id, last_seen_at DESC)
      WHERE user_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_user_sessions_viewer_recent
      ON user_sessions (viewer_id, last_seen_at DESC)
      WHERE viewer_id IS NOT NULL;
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_activity_events (
      id BIGSERIAL PRIMARY KEY,
      session_id VARCHAR(96),
      user_id INTEGER,
      viewer_id VARCHAR(96),
      event_type VARCHAR(64) NOT NULL,
      event_category VARCHAR(32) NOT NULL DEFAULT 'general',
      target_type VARCHAR(32),
      target_id VARCHAR(160),
      category VARCHAR(64),
      page_path VARCHAR(255),
      duration_ms INTEGER DEFAULT 0,
      value_num DOUBLE PRECISION,
      metadata JSONB DEFAULT '{}'::jsonb,
      source VARCHAR(16) DEFAULT 'client',
      country_code VARCHAR(16),
      device_type VARCHAR(32),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_uae_created_at
      ON user_activity_events (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_uae_user_created
      ON user_activity_events (user_id, created_at DESC)
      WHERE user_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_uae_viewer_created
      ON user_activity_events (viewer_id, created_at DESC)
      WHERE viewer_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_uae_type_created
      ON user_activity_events (event_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_uae_cat_created
      ON user_activity_events (event_category, created_at DESC);
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS admin_ai_reports (
      id SERIAL PRIMARY KEY,
      scope VARCHAR(24) NOT NULL DEFAULT 'platform',
      target_user_id INTEGER,
      time_window VARCHAR(48) NOT NULL DEFAULT '7d',
      focus_area VARCHAR(48) NOT NULL DEFAULT 'comprehensive',
      model_used VARCHAR(120),
      headline TEXT,
      summary_text TEXT,
      analysis_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      metrics_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by_admin_id INTEGER,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_admin_ai_reports_lookup
      ON admin_ai_reports (scope, target_user_id, created_at DESC);
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_watch_history_last_watched
      ON watch_history (last_watched_at DESC);
    CREATE INDEX IF NOT EXISTS idx_search_history_created
      ON search_history (created_at DESC);
  `).catch(() => {});

  await db.query(`
    CREATE TABLE IF NOT EXISTS behavior_event_rollups (
      bucket_hour TIMESTAMPTZ NOT NULL,
      event_type VARCHAR(64) NOT NULL,
      event_category VARCHAR(32) NOT NULL DEFAULT 'general',
      category VARCHAR(64) NOT NULL DEFAULT '',
      events_count INTEGER NOT NULL DEFAULT 0,
      auth_events INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (bucket_hour, event_type, event_category, category)
    );
    CREATE INDEX IF NOT EXISTS idx_behavior_event_rollups_hour
      ON behavior_event_rollups (bucket_hour DESC);

    CREATE TABLE IF NOT EXISTS behavior_rollup_state (
      id SMALLINT PRIMARY KEY DEFAULT 1,
      last_event_id BIGINT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO behavior_rollup_state (id, last_event_id)
    VALUES (1, 0)
    ON CONFLICT (id) DO NOTHING;
  `);

  await ensureUserDiagnosticsSchema(db);
}

export async function syncBehaviorEventRollups(db = pool, { maxBatches = 40 } = {}) {
  if (rollupSyncPromise) return rollupSyncPromise;

  rollupSyncPromise = (async () => {
    const safeHeadRes = await db.query(
      `SELECT id
       FROM user_activity_events
       WHERE created_at <= NOW() - INTERVAL '1 second'
       ORDER BY created_at DESC
       LIMIT 1`
    );
    const safeMaxId = Number(safeHeadRes.rows[0]?.id || 0);
    if (!safeMaxId) return 0;

    let processedTotal = 0;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const stateRes = await client.query(
          "SELECT last_event_id FROM behavior_rollup_state WHERE id = 1 FOR UPDATE"
        );
        const fromId = Number(stateRes.rows[0]?.last_event_id || 0);
        if (fromId >= safeMaxId) {
          await client.query("COMMIT");
          break;
        }
        const toId = Math.min(safeMaxId, fromId + ROLLUP_CHUNK_SIZE);
        await client.query(
          `INSERT INTO behavior_event_rollups (
             bucket_hour, event_type, event_category, category, events_count, auth_events
           )
           SELECT
             DATE_TRUNC('hour', e.created_at),
             e.event_type,
             COALESCE(NULLIF(TRIM(e.event_category), ''), 'general'),
             LOWER(COALESCE(NULLIF(TRIM(e.category), ''), '')),
             COUNT(*)::int,
             COUNT(*) FILTER (WHERE e.user_id IS NOT NULL)::int
           FROM user_activity_events e
           WHERE e.id > $1::bigint AND e.id <= $2::bigint
           GROUP BY 1, 2, 3, 4
           ON CONFLICT (bucket_hour, event_type, event_category, category)
           DO UPDATE SET
             events_count = behavior_event_rollups.events_count + EXCLUDED.events_count,
             auth_events = behavior_event_rollups.auth_events + EXCLUDED.auth_events`,
          [fromId, toId]
        );
        await client.query(
          "UPDATE behavior_rollup_state SET last_event_id = $1::bigint, updated_at = NOW() WHERE id = 1",
          [toId]
        );
        await client.query("COMMIT");
        processedTotal += toId - fromId;
        if (toId >= safeMaxId) break;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }
    return processedTotal;
  })().finally(() => {
    rollupSyncPromise = null;
  });

  return rollupSyncPromise;
}

export async function touchUserLastActive(db = pool, userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return;
  const now = Date.now();
  const prev = lastActiveWriteCache.get(uid) || 0;
  if (now - prev < 60_000) return;
  if (lastActiveWriteCache.size > 5000) lastActiveWriteCache.clear();
  lastActiveWriteCache.set(uid, now);
  try {
    await db.query("UPDATE app_users SET last_active_at = NOW() WHERE id = $1", [uid]);
  } catch {
    // Non-blocking activity touch
  }
}

export async function recordServerBehaviorEvent(db = pool, options = {}) {
  try {
    const {
      req = null,
      userId: explicitUserId = null,
      viewerId: explicitViewerId = null,
      sessionId: explicitSessionId = null,
      eventType,
      eventCategory = null,
      targetType = null,
      targetId = null,
      category = null,
      pagePath = null,
      durationMs = 0,
      valueNum = null,
      metadata = {},
      source = "server",
    } = options;

    const cleanType = sanitizeText(eventType, 64);
    if (!cleanType) return;

    let userId = Number.isInteger(Number(explicitUserId)) && Number(explicitUserId) > 0 ? Number(explicitUserId) : null;
    let viewerId = sanitizeText(explicitViewerId, 96);
    let sessionId = sanitizeText(explicitSessionId, 96);
    let countryCode = null;
    let deviceType = null;

    if (req) {
      if (!userId && req.user?.id) {
        const uid = Number(req.user.id);
        if (Number.isInteger(uid) && uid > 0) userId = uid;
      }
      if (!userId || !viewerId) {
        const identity = resolveViewerIdentity(req, JWT_SECRET);
        if (!userId && identity.userId) userId = identity.userId;
        if (!viewerId && identity.viewerId) viewerId = identity.viewerId;
      }
      if (!sessionId) {
        sessionId = sanitizeText(req.headers?.["x-session-id"] || req.body?.session_id, 96);
      }
      const client = extractClientInfo(req);
      countryCode = sanitizeText(client.countryCode, 16);
      deviceType = sanitizeText(client.deviceType, 32);
    }

    const cleanCategory = sanitizeText(eventCategory, 32) || categorizeEventType(cleanType);
    const cleanMeta = normalizeMetadata(metadata);

    await db.query(
      `INSERT INTO user_activity_events
        (session_id, user_id, viewer_id, event_type, event_category, target_type, target_id, category, page_path, duration_ms, value_num, metadata, source, country_code, device_type)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15)`,
      [
        sessionId,
        userId,
        viewerId,
        cleanType,
        cleanCategory,
        sanitizeText(targetType, 32),
        sanitizeText(targetId, 160),
        sanitizeText(category, 64),
        sanitizeText(pagePath, 255),
        Math.max(0, Math.min(86_400_000, Math.round(Number(durationMs) || 0))),
        valueNum !== null && valueNum !== undefined && Number.isFinite(Number(valueNum)) ? Number(valueNum) : null,
        JSON.stringify(cleanMeta),
        sanitizeText(source, 16) || "server",
        countryCode,
        deviceType,
      ]
    );

    if (userId) {
      await touchUserLastActive(db, userId);
    }
  } catch (err) {
    // Telemetry must never break primary request lifecycle
    console.warn("[Telemetry] Server event error:", err.message);
  }
}

export async function mergeViewerActivityToUser(db = pool, { userId, viewerId }) {
  const uid = Number(userId);
  const vid = sanitizeText(viewerId, 96);
  if (!Number.isInteger(uid) || uid <= 0 || !vid) return;
  try {
    await Promise.all([
      db.query(
        "UPDATE user_activity_events SET user_id = $1 WHERE viewer_id = $2 AND user_id IS NULL",
        [uid, vid]
      ),
      db.query(
        "UPDATE user_sessions SET user_id = $1, is_authenticated = TRUE WHERE viewer_id = $2 AND user_id IS NULL",
        [uid, vid]
      ),
    ]);
  } catch (err) {
    console.warn("[Telemetry] Viewer merge warning:", err.message);
  }
}

export function parseBehaviorWindow(query = {}) {
  const rawRange = String(query.timeRange || query.window || "7d").trim().toLowerCase();
  const hasExplicitBounds = Boolean(
    (query.startDate && String(query.startDate).trim()) ||
    (query.endDate && String(query.endDate).trim())
  );

  const normalizeDate = (val, isEnd) => {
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
    let startD = normalizeDate(query.startDate, false);
    let endD = normalizeDate(query.endDate, true);
    if (startD && endD && startD > endD) {
      [startD, endD] = [endD, startD];
    }
    if (!startD && !endD) {
      return { preset: "7d", label: "Last 7 Days", startAt: new Date(Date.now() - 7 * 86400_000).toISOString(), endAt: null };
    }
    const sLbl = startD ? startD.toISOString().slice(0, 10) : "Origin";
    const eLbl = endD ? endD.toISOString().slice(0, 10) : "Now";
    return {
      preset: "custom",
      label: `Custom (${sLbl} to ${eLbl})`,
      startAt: startD ? startD.toISOString() : null,
      endAt: endD ? endD.toISOString() : null,
    };
  }

  const now = Date.now();
  const day = 86_400_000;
  const presets = {
    "24h": { ms: day, label: "Last 24 Hours" },
    daily: { ms: day, label: "Last 24 Hours" },
    "7d": { ms: 7 * day, label: "Last 7 Days" },
    weekly: { ms: 7 * day, label: "Last 7 Days" },
    "30d": { ms: 30 * day, label: "Last 30 Days" },
    monthly: { ms: 30 * day, label: "Last 30 Days" },
    "90d": { ms: 90 * day, label: "Last 90 Days" },
    "1y": { ms: 365 * day, label: "Last 12 Months" },
    yearly: { ms: 365 * day, label: "Last 12 Months" },
    all: { ms: null, label: "All Time" },
  };
  const cfg = presets[rawRange] || presets["7d"];
  const key = presets[rawRange] ? rawRange : "7d";
  return {
    preset: key,
    label: cfg.label,
    startAt: cfg.ms ? new Date(now - cfg.ms).toISOString() : null,
    endAt: null,
  };
}

export function buildRangePredicate(col, win, params = []) {
  const clauses = [];
  if (win.startAt) {
    params.push(win.startAt);
    clauses.push(`${col} >= $${params.length}::timestamptz`);
  }
  if (win.endAt) {
    params.push(win.endAt);
    clauses.push(`${col} <= $${params.length}::timestamptz`);
  }
  return { sql: clauses.length ? clauses.join(" AND ") : "TRUE", params };
}

function createDeterministicInsights({ scope, win, digest, focusArea = "comprehensive" }) {
  const s = digest.summary || {};
  const topEvents = digest.event_breakdown || [];
  const topCats = digest.category_engagement || [];
  const funnel = digest.conversion_funnel || [];
  const topSearches = digest.search_intelligence?.top_queries || [];
  const zeroSearches = digest.search_intelligence?.zero_result_queries || [];
  const hours = digest.hourly_heatmap || [];
  const shares = digest.share_channels || [];
  const peakHourObj = [...hours].sort((a, b) => Number(b.events || 0) - Number(a.events || 0))[0];

  if (scope === "user") {
    const u = digest.user || {};
    const stats = digest.stats || {};
    const affinities = digest.category_affinities || [];
    const topCat = affinities[0];
    const completionPct = Number(stats.completion_rate || 0);
    const monIntents = Number(stats.monetization_intents || 0);
    const monPaid = Number(stats.conversions || 0);
    const intentLevel = monPaid > 0 || monIntents >= 3 ? "High" : monIntents > 0 || completionPct >= 45 ? "Medium" : "Low";
    const daysSinceActive = stats.hours_since_last_active ? Math.round(Number(stats.hours_since_last_active) / 24) : 0;
    const churnRisk = daysSinceActive > 14 ? "High" : daysSinceActive > 5 ? "Medium" : "Low";

    return {
      headline: `@${u.username || `user_${u.id}`} shows ${intentLevel.toLowerCase()} engagement across ${stats.total_sessions || 0} sessions`,
      executive_summary: `@${u.username || "User"} has recorded ${Number(stats.total_events || 0).toLocaleString()} behavioral events across ${stats.total_sessions || 0} sessions (avg ${Math.round(Number(stats.avg_session_sec || 0))}s/session). ${topCat ? `Primary content affinity is "${topCat.category}" with ${topCat.events} interactions.` : "Discovery spans general catalog feeds."} Monetization shows ${monIntents} intent touches and ${monPaid} completed conversions.`,
      key_findings: [
        `Recorded ${Number(stats.video_plays || 0)} video plays with a ${completionPct.toFixed(1)}% completion rate and ${Number(stats.likes_saves || 0)} likes/saves.`,
        `Logged ${Number(stats.searches || 0)} searches and ${Number(stats.profile_views || 0)} creator profile visits in the tracked history.`,
        topCat ? `Top category affinity: "${topCat.category}" (${topCat.events} signals).` : "No single category dominates yet; behavior remains exploratory.",
      ],
      engagement_patterns: [
        peakHourObj ? `Most active around ${String(peakHourObj.hour).padStart(2, "0")}:00 UTC (${peakHourObj.events} events).` : "Activity spans mixed hours.",
        `Preferred interaction style centers on ${(digest.top_event_types || []).slice(0, 3).map((e) => e.event_type).join(", ") || "browsing"}.`,
      ],
      retention_churn_risks: [
        daysSinceActive > 7
          ? `Last seen ${daysSinceActive} days ago — dormancy risk is elevated without re-engagement notification.`
          : `Recently active (${stats.hours_since_last_active ?? 0}h ago), showing healthy return cadence.`,
        Number(stats.skips || 0) > Number(stats.completes || 0)
          ? `Skips (${stats.skips}) exceed completions (${stats.completes}); feed ranking may need tighter affinity tuning.`
          : "Skip-to-completion balance stays within healthy range.",
      ],
      monetization_opportunities: [
        monIntents > monPaid
          ? `High-intent conversion gap: opened paywall/VIP/Stars flows ${monIntents} times with ${monPaid} completions — candidate for targeted Star bundle or creator trial.`
          : monPaid > 0
            ? `Proven spender (${monPaid} conversions); surface VIP creator recommendations and Star tip prompts.`
            : "Still in free discovery tier; introduce first-time Star pack or short VIP preview trigger after high-completion clips.",
      ],
      content_search_gaps: [
        (digest.recent_searches || []).length > 0
          ? `Searched terms: ${digest.recent_searches.slice(0, 5).map((q) => `"${q.query}"`).join(", ")}.`
          : "Relies primarily on algorithm feeds rather than manual keyword search.",
      ],
      user_persona_profile: {
        segment: monPaid > 0 ? "Paying VIP / Supporter" : monIntents > 0 ? "High-Intent Window Shopper" : Number(stats.video_plays || 0) >= 15 ? "Active Feed Consumer" : "Casual / New Visitor",
        intent_level: intentLevel,
        churn_risk: churnRisk,
        summary: `Driven by ${topCat ? topCat.category : "trending"} content on ${u.signup_device || "mobile"} with ${stats.total_sessions || 0} sessions.`,
      },
      recommended_actions: [
        {
          priority: monIntents > monPaid ? "HIGH" : "MEDIUM",
          area: "Monetization",
          action: monIntents > monPaid
            ? "Trigger a personalized Star pack bonus or VIP creator highlight card for their top viewed creator."
            : "Surface related VIP drops immediately after a completed video in their top category.",
          expected_impact: "Convert high session depth into Star or VIP subscription revenue.",
        },
        {
          priority: churnRisk === "High" ? "HIGH" : "LOW",
          area: "Retention",
          action: `Schedule creator drop alert matching ${topCat ? topCat.category : "trending"} preferences around ${peakHourObj ? `${String(peakHourObj.hour).padStart(2, "0")}:00 UTC` : "peak hours"}.`,
          expected_impact: "Improve D7 return probability and repeat session depth.",
        },
      ],
      confidence_note: `Quantitative synthesis grounded in ${stats.total_events || 0} stored behavioral events and ${stats.total_sessions || 0} sessions.`,
    };
  }

  const totalEvents = Number(s.total_events || 0);
  const activeUsers = Number(s.unique_users || 0);
  const totalSessions = Number(s.total_sessions || 0);
  const playStage = funnel.find((f) => f.key === "plays")?.count || 0;
  const engageStage = funnel.find((f) => f.key === "engaged")?.count || 0;
  const intentStage = funnel.find((f) => f.key === "intent")?.count || 0;
  const paidStage = funnel.find((f) => f.key === "converted")?.count || 0;
  const intentToPaidPct = intentStage > 0 ? ((paidStage / intentStage) * 100).toFixed(1) : "0.0";
  const topCat = topCats[0];
  const topShare = shares[0];

  const diag = digest.diagnostics || null;
  const qoe = diag?.playback_qoe || {};
  const diagCounts = diag?.counts || {};
  const topIssues = diag?.top_open_issues || [];
  const recentTickets = diag?.recent_tickets || [];

  if (focusArea === "ux_friction" && diag) {
    const openTickets = Number(diagCounts.open_tickets || 0);
    const openIssues = Number(diagCounts.open_issues || 0);
    const playErrRate = Number(qoe.playback_error_rate_pct || 0);
    const stalls = Number(qoe.playback_stalls || 0);
    const crashes = Number(qoe.client_crashes || 0);
    const apiErrs = Number(qoe.api_upload_errors || 0);
    const avgTtff = Number(qoe.avg_ttff_ms || 0);
    const worstDevice = (qoe.by_device || []).find((d) => Number(d.errors || 0) > 0 || Number(d.stalls || 0) > 0);
    const topTicketCats = [...new Set(recentTickets.map((t) => t.category).filter(Boolean))].slice(0, 3);

    return {
      headline: `UX Health Brief: ${openTickets} open user tickets, ${openIssues} active error groups, ${playErrRate}% playback error rate`,
      executive_summary: `During ${win.label}, telemetry recorded ${totalSessions.toLocaleString()} sessions with a ${playErrRate}% video playback failure rate (${qoe.playback_errors || 0} errors, ${stalls} stalls >4s${avgTtff ? `, avg ${avgTtff}ms start` : ""}), ${crashes} client crash(es), and ${apiErrs} API/upload error(s). Currently ${openTickets} bug ticket(s) and ${openIssues} grouped issue(s) remain open.`,
      key_findings: [
        topIssues[0]
          ? `Highest-impact technical issue: [${topIssues[0].issue_kind}] "${topIssues[0].title}" affecting ${topIssues[0].affected_actors_count} user(s) (${topIssues[0].occurrence_count} hits).`
          : `Zero unresolved client crash or API error spikes in ${win.label}.`,
        recentTickets[0]
          ? `Latest user feedback categories: ${topTicketCats.join(", ") || "general"} (newest: "${recentTickets[0].message_preview || recentTickets[0].summary}").`
          : "No user bug reports waiting in the triage inbox.",
        worstDevice
          ? `Device friction hotspot: ${worstDevice.device_type} logged ${worstDevice.errors} playback error(s) and ${worstDevice.stalls} stall(s) across ${worstDevice.plays} plays.`
          : `Playback QoE holds steady across ${qoe.total_plays || 0} tracked video & story starts.`,
      ],
      engagement_patterns: [
        `Playback startup latency (TTFF) averaged ${avgTtff ? `${avgTtff}ms` : "baseline collecting"} across ${totalSessions.toLocaleString()} sessions.`,
        intentStage > paidStage
          ? `Monetization funnel drop-off: ${intentStage - paidStage} paywall/Stars intent(s) did not complete payment (${intentToPaidPct}% conversion).`
          : "Checkout funnel flow shows low abandonment.",
      ],
      retention_churn_risks: [
        playErrRate >= 2 || stalls >= 5
          ? `Playback reliability risk: ${playErrRate}% error rate and ${stalls} stalls >4s can cause immediate feed exits on mobile networks.`
          : "Playback error & stall volume stays within healthy limits.",
        openTickets > 0
          ? `${openTickets} open user ticket(s) await reply/resolution via Issues & Support.`
          : "User feedback inbox is cleared.",
      ],
      monetization_opportunities: [
        `Resolving top friction points (${topIssues[0]?.issue_kind || "playback/checkout"}) protects high-intent conversions (${paidStage}/${intentStage} paid).`,
      ],
      content_search_gaps: [
        zeroSearches.length > 0
          ? `Search dead-ends detected: ${zeroSearches.slice(0, 3).map((q) => `"${q.query}"`).join(", ")} returned zero results.`
          : "No critical zero-result search bottlenecks flagged.",
      ],
      user_persona_profile: null,
      recommended_actions: [
        topIssues[0]
          ? {
              priority: "HIGH",
              area: "UX",
              action: `Fix [${topIssues[0].issue_kind}] on ${topIssues[0].sample_component || topIssues[0].sample_route || "app"}: "${topIssues[0].title}".`,
              expected_impact: `Eliminates friction for ${topIssues[0].affected_actors_count} affected user(s).`,
            }
          : {
              priority: "LOW",
              area: "UX",
              action: "Continue monitoring ErrorBoundary, API 5xx, and Story/Feed player error telemetry post-deploys.",
              expected_impact: "Maintains near-zero silent crash rate.",
            },
        recentTickets[0]
          ? {
              priority: "HIGH",
              area: "Support",
              action: `Review and reply to open ${recentTickets[0].category} ticket #${recentTickets[0].id} in Issues & Support.`,
              expected_impact: "Closes feedback loop directly with affected users via DM, Email, or In-App notice.",
            }
          : null,
        worstDevice && Number(worstDevice.errors || 0) + Number(worstDevice.stalls || 0) > 0
          ? {
              priority: "MEDIUM",
              area: "Playback",
              action: `Audit video buffering/codec behavior on ${worstDevice.device_type} (${worstDevice.errors} err, ${worstDevice.stalls} stalls).`,
              expected_impact: "Improves video start reliability and watch completion.",
            }
          : null,
      ].filter(Boolean),
      confidence_note: `Synthesized across ${totalEvents.toLocaleString()} behavioral events, ${qoe.total_plays || 0} tracked plays, ${openIssues} open error groups, and ${openTickets} open user tickets.`,
    };
  }

  return {
    headline: `${activeUsers.toLocaleString()} active accounts generated ${totalEvents.toLocaleString()} events (${win.label})`,
    executive_summary: `During ${win.label}, the platform captured ${totalEvents.toLocaleString()} behavioral events across ${totalSessions.toLocaleString()} sessions (avg ${Math.round(Number(s.avg_session_duration_sec || 0))}s). Funnel telemetry tracked ${playStage.toLocaleString()} play signals, ${engageStage.toLocaleString()} engagement actions, ${intentStage.toLocaleString()} monetization intents, and ${paidStage.toLocaleString()} completed conversions (${intentToPaidPct}% intent-to-paid).${diag ? ` Technical health recorded ${qoe.playback_error_rate_pct || 0}% playback error rate and ${diagCounts.open_tickets || 0} open user bug reports.` : ""}`,
    key_findings: [
      `Top tracked actions: ${topEvents.slice(0, 4).map((e) => `${e.event_type} (${e.count})`).join(", ") || "collecting baseline"}.`,
      topCat ? `"${topCat.category}" leads playback volume (${topCat.plays} plays, ${Number(topCat.completion_rate || 0).toFixed(1)}% completion rate).` : "Category playback telemetry is accumulating.",
      topShare ? `Leading share channel is "${topShare.channel}" (${topShare.count} shares).` : "Share channel breakdown will populate as visitors share posts and profiles.",
      diag && (Number(diagCounts.open_issues || 0) + Number(diagCounts.open_tickets || 0) > 0)
        ? `Active UX friction: ${diagCounts.open_tickets || 0} open feedback tickets, ${diagCounts.open_issues || 0} open error groups, ${qoe.playback_stalls || 0} playback stalls.`
        : null,
    ].filter(Boolean),
    engagement_patterns: [
      peakHourObj ? `Peak platform engagement occurs at ${String(peakHourObj.hour).padStart(2, "0")}:00 UTC (${peakHourObj.events} events across ${peakHourObj.unique_actors} actors).` : "Peak hourly curve awaiting additional volume.",
      `Registered traffic accounts for ${Number(s.authenticated_events_pct || 0).toFixed(1)}% of all recorded events.`,
    ],
    retention_churn_risks: [
      intentStage > paidStage
        ? `Monetization checkout friction: ${intentStage - paidStage} paywall/store intents did not convert within the same window.`
        : "Intent-to-conversion leakage stays low.",
      zeroSearches.length > 0
        ? `Unfulfilled search demand: queries like ${zeroSearches.slice(0, 3).map((q) => `"${q.query}"`).join(", ")} returned zero results.`
        : "Top search queries are largely returning catalog matches.",
    ],
    monetization_opportunities: [
      `Intent-to-paid rate stands at ${intentToPaidPct}% (${paidStage}/${intentStage}); simplifying checkout entry or pricing framing at paywall triggers can lift conversion.`,
      `High-completion categories (${topCats.filter((c) => Number(c.completion_rate || 0) >= 35).slice(0, 2).map((c) => c.category).join(", ") || "top feeds"}) are prime placements for creator VIP upsells.`,
    ],
    content_search_gaps: [
      topSearches.length > 0
        ? `Highest search intent: ${topSearches.slice(0, 4).map((q) => `"${q.query}" (${q.searches}x)`).join(", ")}.`
        : "Search query volume is low relative to passive feed browsing.",
      zeroSearches.length > 0
        ? `Zero-result searches (${zeroSearches.length} distinct terms) indicate unmet catalog demand for creators to supply.`
        : "No major zero-result search bottlenecks flagged in this window.",
    ],
    user_persona_profile: null,
    recommended_actions: [
      {
        priority: intentStage > paidStage ? "HIGH" : "MEDIUM",
        area: "Monetization",
        action: "Review paywall and Star Store abandonments right after paywall_view/checkout_start to remove friction or add smaller entry packs.",
        expected_impact: `Lifting ${intentToPaidPct}% intent-to-paid by 5pp increases checkout volume directly.`,
      },
      {
        priority: zeroSearches.length > 0 ? "HIGH" : "MEDIUM",
        area: "Content",
        action: zeroSearches.length > 0
          ? `Share top zero-result searches (${zeroSearches.slice(0, 3).map((q) => q.query).join(", ")}) with managed creators to source matching clips.`
          : "Feature top-completing category tags inside Explore discovery strips and onboarding.",
        expected_impact: "Higher search satisfaction and deeper first-session watch time.",
      },
      {
        priority: "MEDIUM",
        area: "Retention",
        action: peakHourObj ? `Time new creator drop notifications and Story highlights 30 minutes before peak hour (${String(peakHourObj.hour).padStart(2, "0")}:00 UTC).` : "Optimize push timing for evening engagement spikes.",
        expected_impact: "Maximize DAU overlap and story completion rates.",
      },
    ],
    confidence_note: `Quantitative baseline generated from ${totalEvents.toLocaleString()} events and ${totalSessions.toLocaleString()} sessions.`,
  };
}

export function isTelemetryTextRefusal(text) {
  if (!text || typeof text !== "string") return false;
  const probe = text.trim().toLowerCase();
  if (!probe) return false;
  const hardRefusals = [
    "cannot fulfill this request",
    "can't fulfill this request",
    "cannot fulfill your request",
    "unable to fulfill this request",
    "cannot assist with this request",
    "unable to assist with this request",
    "i must decline",
    "openai's content policy",
    "anthropic's acceptable use",
    "violates my policy",
    "violates our policy",
    "against my policy",
    "as an ai",
    "as a language model",
  ];
  if (hardRefusals.some((p) => probe.includes(p))) return true;
  return /^(?:sorry|i['’]?m sorry|i apologize)[^.]{0,80}\b(?:cannot|can't|unable to|not able to)\b/i.test(probe);
}

function isTelemetryAiRefusal(analysis) {
  if (!analysis || typeof analysis !== "object") return true;
  const probe = `${analysis.headline || ""} ${analysis.executive_summary || ""}`.trim();
  if (!probe) return true;
  return isTelemetryTextRefusal(probe);
}

export const ADMIN_AI_MODEL_CATALOG = [
  { id: "auto", label: "Auto (Recommended)", provider: "Auto", group: "Recommended", note: "Claude Opus 5.5 + frontier fallback" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", provider: "OpenRouter", group: "Frontier Reasoning", note: "Deepest forensic & systems auditing" },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", provider: "OpenRouter", group: "Frontier Reasoning", note: "Fast, balanced analytical auditing" },
  { id: "openai/gpt-6.3-astra", label: "GPT-6.3 Astra", provider: "OpenRouter", group: "Frontier Reasoning", note: "OpenAI flagship deep analysis" },
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol", provider: "OpenRouter", group: "Frontier Reasoning", note: "Crisp, quantitative & skeptical" },
  { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon", provider: "OpenRouter", group: "Frontier Reasoning", note: "Complex multi-signal reasoning" },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon", provider: "OpenRouter", group: "Frontier Reasoning", note: "Fast mid-tier reasoning" },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", provider: "OpenRouter", group: "Frontier Reasoning", note: "High-speed analytical summary" },
  { id: "x-ai/grok-4.7", label: "Grok 4.7", provider: "OpenRouter", group: "Frontier Reasoning", note: "Direct citations & zero-filter audit" },
  { id: "deepseek/deepseek-v4-pro-0813", label: "DeepSeek V4 Pro", provider: "OpenRouter", group: "Frontier Reasoning", note: "High-value MoE reasoning" },
  { id: "groq/openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq)", provider: "Groq", group: "Ultra-Fast", note: "~2.5s instant audit inference" },
  { id: "groq/qwen/qwen3.8-27b", label: "Qwen 3.8 27B (Groq)", provider: "Groq", group: "Ultra-Fast", note: "~3s instant inference" },
];

const VALID_ADMIN_AI_MODEL_IDS = new Set(ADMIN_AI_MODEL_CATALOG.map((m) => m.id));

export function normalizePreferredAiModel(raw) {
  const val = String(raw || "").trim();
  if (!val || val.toLowerCase() === "auto") return null;
  return VALID_ADMIN_AI_MODEL_IDS.has(val) ? val : null;
}

export async function runExternalAiTelemetryAnalysis({ scope, focusArea, timeRangeLabel, digest, preferredModel = null }) {
  const engineUrl = (process.env.PYTHON_SERVICE_URL || DEFAULT_ENGINE_URL).replace(/\/+$/, "");
  const engineKey = (process.env.WATERMARK_API_KEY || process.env.API_UPLOAD_KEY || "").trim();
  const safePreferred = normalizePreferredAiModel(preferredModel);

  if (engineKey) {
    try {
      const resp = await axios.post(
        `${engineUrl}/api/ai/analyze-telemetry`,
        {
          scope,
          focus_area: focusArea,
          time_range: timeRangeLabel,
          telemetry_digest: digest,
          ...(safePreferred ? { preferred_model: safePreferred } : {}),
        },
        {
          headers: {
            "Content-Type": "application/json",
            "X-Watermark-Key": engineKey,
          },
          timeout: scope === "domain" || (safePreferred && !safePreferred.startsWith("groq/")) ? 55000 : 30000,
        }
      );
      if (resp.data?.success && resp.data?.analysis?.executive_summary) {
        if (!isTelemetryAiRefusal(resp.data.analysis)) {
          return { modelUsed: resp.data.model || "engine-llm", analysis: resp.data.analysis };
        }
        console.warn("[Telemetry AI] Rejected safety refusal response for", focusArea);
      }
    } catch (err) {
      console.warn("[Telemetry AI] Engine endpoint skipped/failed:", err.response?.status || err.message);
    }
  }

  return null;
}

function buildRollupRangePredicate(col, win, params = []) {
  const clauses = [];
  if (win.startAt) {
    params.push(win.startAt);
    clauses.push(`${col} >= DATE_TRUNC('hour', $${params.length}::timestamptz)`);
  }
  if (win.endAt) {
    params.push(win.endAt);
    clauses.push(`${col} <= $${params.length}::timestamptz`);
  }
  return { sql: clauses.length ? clauses.join(" AND ") : "TRUE", params };
}

export async function computePlatformBehaviorOverview(win, filters = {}) {
  await syncBehaviorEventRollups();

  const rollupParams = [];
  const rollupPred = buildRollupRangePredicate("r.bucket_hour", win, rollupParams);

  const eventParams = [];
  const eventPred = buildRangePredicate("e.created_at", win, eventParams);

  const sessionParams = [];
  const sessionPred = buildRangePredicate("s.last_seen_at", win, sessionParams);

  const watchParams = [];
  const watchPred = buildRangePredicate("w.last_watched_at", win, watchParams);

  const searchParams = [];
  const searchPred = buildRangePredicate("sh.created_at", win, searchParams);

  const dmParams = [];
  const dmPred = buildRangePredicate("dm.created_at", win, dmParams);

  const boundedPerfParams = [...eventParams];
  const boundedPerfPredSql = win.startAt
    ? eventPred.sql
    : `${eventPred.sql} AND e.created_at >= NOW() - INTERVAL '90 days'`;

  const recentFilterClauses = [eventPred.sql];
  const recentParams = [...eventParams];
  if (filters.eventType) {
    recentParams.push(String(filters.eventType).trim());
    recentFilterClauses.push(`e.event_type = $${recentParams.length}`);
  }
  if (filters.eventCategory) {
    recentParams.push(String(filters.eventCategory).trim());
    recentFilterClauses.push(`e.event_category = $${recentParams.length}`);
  }
  if (filters.userId) {
    const uid = Number(filters.userId);
    if (Number.isInteger(uid) && uid > 0) {
      recentParams.push(uid);
      recentFilterClauses.push(`e.user_id = $${recentParams.length}`);
    }
  }
  if (filters.search) {
    recentParams.push(`%${String(filters.search).trim()}%`);
    const p = `$${recentParams.length}`;
    recentFilterClauses.push(
      `(e.event_type ILIKE ${p} OR COALESCE(e.target_id,'') ILIKE ${p} OR COALESCE(e.category,'') ILIKE ${p} OR COALESCE(e.page_path,'') ILIKE ${p})`
    );
  }
  const recentWhereSql = recentFilterClauses.join(" AND ");

  const [
    rollupAggRes,
    sessionSummaryRes,
    sessionDailyHourRes,
    watchCatRes,
    shareChannelsRes,
    searchAggRes,
    searchZeroRes,
    geoDeviceTrafficRes,
    topUsersRes,
    recentEventsRes,
    perfNodeNetRes,
    metadataTelemetryRes,
    surfaceImpRes,
    dmStatsRes,
  ] = await Promise.all([
    // Single ultra-fast query over checkpointed hourly rollups (~thousands of rows instead of millions)
    pool.query(
      `SELECT
         GROUPING(r.event_type) AS g_type,
         GROUPING(TO_CHAR(r.bucket_hour AT TIME ZONE 'UTC', 'YYYY-MM-DD')) AS g_day,
         GROUPING(EXTRACT(HOUR FROM r.bucket_hour AT TIME ZONE 'UTC')::int) AS g_hour,
         GROUPING(r.category) AS g_cat,
         r.event_type,
         MAX(r.event_category) AS event_category,
         TO_CHAR(r.bucket_hour AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
         EXTRACT(HOUR FROM r.bucket_hour AT TIME ZONE 'UTC')::int AS hour,
         r.category,
         COALESCE(SUM(r.events_count), 0)::int AS total_events,
         COALESCE(SUM(r.auth_events), 0)::int AS auth_events,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_category = 'playback'), 0)::int AS playback_events,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_category = 'conversion'), 0)::int AS conversions,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_type IN ('video_open', 'video_play')), 0)::int AS plays,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_type = 'video_complete'), 0)::int AS completes,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_type = 'video_skip'), 0)::int AS skips,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_type IN ('like','save','repost','share','comment_create','follow','download')), 0)::int AS engaged,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_type IN ('paywall_view','star_store_open','subscribe_modal_open','tip_modal_open','ppv_modal_open','checkout_start')), 0)::int AS intent,
         COALESCE(SUM(r.events_count) FILTER (WHERE r.event_type IN ('checkout_complete','subscription_created','tip_sent','star_spend','video_unlock')), 0)::int AS converted
       FROM behavior_event_rollups r
       WHERE ${rollupPred.sql}
       GROUP BY GROUPING SETS (
         (),
         (r.event_type),
         (TO_CHAR(r.bucket_hour AT TIME ZONE 'UTC', 'YYYY-MM-DD')),
         (EXTRACT(HOUR FROM r.bucket_hour AT TIME ZONE 'UTC')::int),
         (r.category)
       )`,
      rollupParams
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total_sessions,
         COALESCE(AVG(NULLIF(s.duration_seconds, 0)), 0)::float AS avg_session_duration_sec,
         COALESCE(AVG(NULLIF(s.event_count, 0)), 0)::float AS avg_events_per_session,
         COUNT(*) FILTER (WHERE s.is_authenticated = TRUE)::int AS auth_sessions,
         COUNT(DISTINCT s.user_id) FILTER (WHERE s.user_id IS NOT NULL)::int AS unique_users,
         COUNT(DISTINCT s.viewer_id) FILTER (WHERE s.user_id IS NULL AND s.viewer_id IS NOT NULL)::int AS anon_viewers
       FROM user_sessions s
       WHERE ${sessionPred.sql}`,
      sessionParams
    ),
    pool.query(
      `SELECT
         GROUPING(TO_CHAR(DATE_TRUNC('day', s.last_seen_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD')) AS is_hour_row,
         TO_CHAR(DATE_TRUNC('day', s.last_seen_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
         EXTRACT(HOUR FROM s.last_seen_at AT TIME ZONE 'UTC')::int AS hour,
         COUNT(DISTINCT s.user_id) FILTER (WHERE s.user_id IS NOT NULL)::int AS active_users,
         COUNT(DISTINCT s.viewer_id)::int AS active_actors
       FROM user_sessions s
       WHERE ${sessionPred.sql}
       GROUP BY GROUPING SETS (
         (TO_CHAR(DATE_TRUNC('day', s.last_seen_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD')),
         (EXTRACT(HOUR FROM s.last_seen_at AT TIME ZONE 'UTC')::int)
       )`,
      sessionParams
    ),
    pool.query(
      `SELECT
         LOWER(COALESCE(NULLIF(TRIM(w.category), ''), 'general')) AS category,
         COUNT(*)::int AS watch_sessions,
         COUNT(*) FILTER (WHERE w.completed = TRUE OR w.completion_rate >= 0.85)::int AS completed_watches,
         COALESCE(AVG(w.watch_seconds), 0)::float AS avg_watch_sec
       FROM watch_history w
       WHERE ${watchPred.sql}
       GROUP BY 1
       ORDER BY watch_sessions DESC
       LIMIT 16`,
      watchParams
    ),
    pool.query(
      `SELECT
         COALESCE(NULLIF(e.metadata->>'channel', ''), NULLIF(e.category, ''), 'unknown') AS channel,
         COUNT(*)::int AS count,
         COUNT(DISTINCT e.viewer_id)::int AS unique_actors
       FROM user_activity_events e
       WHERE ${eventPred.sql}
         AND e.event_type = 'share'
       GROUP BY 1
       ORDER BY count DESC
       LIMIT 12`,
      eventParams
    ),
    pool.query(
      `SELECT
         COALESCE(NULLIF(TRIM(sh.normalized_query), ''), LOWER(TRIM(sh.query_text))) AS query,
         COUNT(*)::int AS searches,
         COUNT(*) FILTER (WHERE sh.results_count = 0)::int AS hist_zero_searches,
         ROUND((AVG(sh.results_count::numeric) FILTER (WHERE sh.results_count IS NOT NULL))::numeric, 1)::float AS hist_avg_results,
         COUNT(DISTINCT COALESCE(sh.user_id::text, sh.viewer_id))::int AS unique_searchers,
         MAX(sh.created_at) AS last_searched
       FROM search_history sh
       WHERE ${searchPred.sql}
         AND LENGTH(TRIM(COALESCE(sh.normalized_query, sh.query_text, ''))) >= 2
       GROUP BY 1
       ORDER BY searches DESC
       LIMIT 25`,
      searchParams
    ),
    pool.query(
      `SELECT
         LOWER(COALESCE(NULLIF(e.target_id, ''), e.metadata->>'query', '')) AS query,
         COUNT(*)::int AS searches,
         COUNT(*) FILTER (WHERE COALESCE((e.metadata->>'results_count')::int, 1) = 0)::int AS zero_result_searches,
         ROUND(AVG(COALESCE((e.metadata->>'results_count')::numeric, 0)), 1)::float AS avg_results
       FROM user_activity_events e
       WHERE ${eventPred.sql}
         AND e.event_type = 'search_execute'
         AND LENGTH(TRIM(COALESCE(e.target_id, e.metadata->>'query', ''))) >= 2
       GROUP BY 1
       ORDER BY searches DESC
       LIMIT 20`,
      eventParams
    ),
    // Single scan over user_sessions for geo, device, and traffic sources
    pool.query(
      `SELECT
         GROUPING(COALESCE(NULLIF(s.country_code, ''), 'XX')) AS g_geo,
         GROUPING(COALESCE(NULLIF(s.device_type, ''), 'Unknown')) AS g_dev,
         GROUPING(COALESCE(NULLIF(s.utm_source, ''), NULLIF(s.referrer, ''), 'Direct / Organic')) AS g_src,
         COALESCE(NULLIF(s.country_code, ''), 'XX') AS country_code,
         COALESCE(NULLIF(s.country_name, ''), 'Unknown') AS country_name,
         COALESCE(NULLIF(s.device_type, ''), 'Unknown') AS device_type,
         COALESCE(NULLIF(s.utm_source, ''), NULLIF(s.referrer, ''), 'Direct / Organic') AS source,
         COUNT(*)::int AS sessions,
         COUNT(*) FILTER (WHERE s.is_authenticated = TRUE)::int AS auth_sessions,
         COUNT(DISTINCT s.viewer_id)::int AS actors,
         COALESCE(AVG(NULLIF(s.duration_seconds, 0)), 0)::float AS avg_duration_sec
       FROM user_sessions s
       WHERE ${sessionPred.sql}
       GROUP BY GROUPING SETS (
         (COALESCE(NULLIF(s.country_code, ''), 'XX'), COALESCE(NULLIF(s.country_name, ''), 'Unknown')),
         (COALESCE(NULLIF(s.device_type, ''), 'Unknown')),
         (COALESCE(NULLIF(s.utm_source, ''), NULLIF(s.referrer, ''), 'Direct / Organic'))
       )`,
      sessionParams
    ),
    pool.query(
      `WITH UserAgg AS (
         SELECT
           e.user_id,
           COUNT(*)::int AS events_count,
           COUNT(*) FILTER (WHERE e.event_type IN ('video_open','video_play'))::int AS watches_count,
           COUNT(*) FILTER (WHERE e.event_type IN ('like','save','repost','share','comment_create','follow','download'))::int AS engagements_count,
           COUNT(*) FILTER (WHERE e.event_type IN ('paywall_view','star_store_open','subscribe_modal_open','tip_modal_open','checkout_start','checkout_complete','subscription_created','tip_sent','star_spend'))::int AS money_intent_count,
           MAX(e.country_code) AS last_country,
           MAX(e.device_type) AS last_device,
           MAX(e.created_at) AS last_event_at
         FROM user_activity_events e
         WHERE ${eventPred.sql} AND e.user_id IS NOT NULL
         GROUP BY e.user_id
         ORDER BY events_count DESC
         LIMIT 25
       )
       SELECT
         au.id,
         au.username,
         au.display_name,
         au.avatar_url,
         au.role,
         au.is_verified,
         (COALESCE(au.is_premium, FALSE) = TRUE OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS is_vip,
         au.is_creator,
         au.last_active_at,
         au.signup_country,
         au.signup_device,
         ua.events_count,
         GREATEST(COALESCE(sess_cnt.cnt, 1), 1)::int AS sessions_count,
         ua.watches_count,
         ua.engagements_count,
         ua.money_intent_count,
         ua.last_country,
         ua.last_device,
         ua.last_event_at,
         (ua.events_count + ua.engagements_count * 3 + ua.money_intent_count * 6)::int AS engagement_score
       FROM UserAgg ua
       JOIN app_users au ON au.id = ua.user_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS cnt
         FROM user_sessions us
         WHERE us.user_id = ua.user_id
       ) sess_cnt ON TRUE
       ORDER BY engagement_score DESC`,
      eventParams
    ),
    pool.query(
      `SELECT
         e.id,
         e.session_id,
         e.user_id,
         e.viewer_id,
         e.event_type,
         e.event_category,
         e.target_type,
         e.target_id,
         e.category,
         e.page_path,
         e.duration_ms,
         e.value_num,
         e.metadata,
         e.source,
         e.country_code,
         e.device_type,
         e.created_at,
         au.username,
         au.display_name,
         au.avatar_url
       FROM user_activity_events e
       LEFT JOIN app_users au ON au.id = e.user_id
       WHERE ${recentWhereSql}
       ORDER BY e.created_at DESC
       LIMIT 60`,
      recentParams
    ),
    pool.query(
      `WITH RecentPerf AS (
         (
           SELECT e.event_type, e.duration_ms, e.metadata
           FROM user_activity_events e
           WHERE ${boundedPerfPredSql}
             AND e.event_type = 'playback_ttff'
           ORDER BY e.created_at DESC
           LIMIT 12000
         )
         UNION ALL
         (
           SELECT e.event_type, e.duration_ms, e.metadata
           FROM user_activity_events e
           WHERE ${boundedPerfPredSql}
             AND e.event_type = 'playback_stall'
           ORDER BY e.created_at DESC
           LIMIT 3000
         )
         UNION ALL
         (
           SELECT e.event_type, e.duration_ms, e.metadata
           FROM user_activity_events e
           WHERE ${boundedPerfPredSql}
             AND e.event_type = 'playback_error'
           ORDER BY e.created_at DESC
           LIMIT 3000
         )
       )
       SELECT
         GROUPING(COALESCE(NULLIF(LOWER(TRIM(e.metadata->>'storage_node')), ''), 'untagged')) AS g_node,
         GROUPING(COALESCE(NULLIF(LOWER(TRIM(e.metadata->>'effective_type')), ''), 'unknown')) AS g_net,
         COALESCE(NULLIF(LOWER(TRIM(e.metadata->>'storage_node')), ''), 'untagged') AS storage_node,
         COALESCE(NULLIF(LOWER(TRIM(e.metadata->>'effective_type')), ''), 'unknown') AS effective_type,
         COUNT(*) FILTER (WHERE e.event_type = 'playback_ttff')::int AS ttff_samples,
         ROUND((AVG(NULLIF(e.duration_ms, 0)) FILTER (WHERE e.event_type = 'playback_ttff'))::numeric)::int AS avg_ttff_ms,
         ROUND((PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY e.duration_ms) FILTER (WHERE e.event_type = 'playback_ttff' AND e.duration_ms > 0))::numeric)::int AS p95_ttff_ms,
         COUNT(*) FILTER (WHERE e.event_type = 'playback_stall')::int AS stalls,
         COUNT(*) FILTER (WHERE e.event_type = 'playback_error')::int AS errors
       FROM RecentPerf e
       GROUP BY GROUPING SETS (
         (COALESCE(NULLIF(LOWER(TRIM(e.metadata->>'storage_node')), ''), 'untagged')),
         (COALESCE(NULLIF(LOWER(TRIM(e.metadata->>'effective_type')), ''), 'unknown'))
       )`,
      boundedPerfParams
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE e.event_type = 'web_vitals')::int AS vitals_samples,
         ROUND((AVG(CASE WHEN (e.metadata->>'lcp_ms') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (e.metadata->>'lcp_ms')::double precision END) FILTER (WHERE e.event_type = 'web_vitals'))::numeric)::int AS avg_lcp_ms,
         ROUND((PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY CASE WHEN (e.metadata->>'lcp_ms') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (e.metadata->>'lcp_ms')::double precision END) FILTER (WHERE e.event_type = 'web_vitals' AND (e.metadata->>'lcp_ms') ~ '^[0-9]+(\\.[0-9]+)?$'))::numeric)::int AS p75_lcp_ms,
         ROUND((AVG(CASE WHEN (e.metadata->>'cls') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (e.metadata->>'cls')::double precision END) FILTER (WHERE e.event_type = 'web_vitals'))::numeric, 3)::float AS avg_cls,
         ROUND((AVG(CASE WHEN (e.metadata->>'inp_ms') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (e.metadata->>'inp_ms')::double precision END) FILTER (WHERE e.event_type = 'web_vitals'))::numeric)::int AS avg_inp_ms,
         ROUND((PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY CASE WHEN (e.metadata->>'inp_ms') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (e.metadata->>'inp_ms')::double precision END) FILTER (WHERE e.event_type = 'web_vitals' AND (e.metadata->>'inp_ms') ~ '^[0-9]+(\\.[0-9]+)?$'))::numeric)::int AS p75_inp_ms,
         COUNT(*) FILTER (WHERE e.event_type = 'ad_trigger' AND e.target_type = 'smartlink')::int AS smartlink_triggers,
         COUNT(*) FILTER (WHERE e.event_type = 'ad_trigger' AND e.target_type = 'story_interstitial')::int AS story_interstitial_triggers,
         ROUND((AVG(NULLIF(e.duration_ms, 0)) FILTER (WHERE e.event_type = 'ad_close'))::numeric)::int AS avg_story_ad_ms,
         ROUND((AVG(NULLIF(e.duration_ms, 0)) FILTER (WHERE e.event_type = 'ad_return'))::numeric)::int AS avg_ad_return_ms,
         COUNT(*) FILTER (WHERE e.event_type = 'adblock_detected')::int AS adblock_probes,
         COUNT(*) FILTER (WHERE e.event_type = 'adblock_detected' AND e.value_num = 1)::int AS adblock_detected_count,
         COALESCE(SUM(COALESCE(e.value_num, 1)) FILTER (WHERE e.event_type = 'card_impressions_batch'), 0)::bigint AS total_card_impressions,
         MIN(e.created_at) FILTER (WHERE e.event_type = 'card_impressions_batch') AS first_imp_at,
         MAX(e.value_num) FILTER (WHERE e.event_type = 'feed_depth')::int AS max_feed_page,
         ROUND((AVG(e.value_num) FILTER (WHERE e.event_type = 'feed_depth' AND e.value_num > 0))::numeric, 1)::float AS avg_feed_page,
         COUNT(*) FILTER (WHERE e.event_type = 'auth_step_view' AND e.target_id = 'role')::int AS auth_step_role,
         COUNT(*) FILTER (WHERE e.event_type = 'auth_step_view' AND e.target_id = 'credentials')::int AS auth_step_credentials,
         COUNT(*) FILTER (WHERE e.event_type = 'auth_step_view' AND e.target_id = 'identity')::int AS auth_step_identity,
         COUNT(*) FILTER (WHERE e.event_type = 'auth_step_view' AND e.target_id = 'login')::int AS auth_step_login,
         ROUND((AVG(NULLIF(e.duration_ms, 0)) FILTER (WHERE e.event_type = 'creator_upload_complete'))::numeric)::int AS avg_upload_duration_ms
       FROM user_activity_events e
       WHERE ${eventPred.sql}
         AND e.event_type IN (
           'web_vitals','ad_trigger','ad_close','ad_return','adblock_detected',
           'card_impressions_batch','feed_depth','auth_step_view','creator_upload_complete'
         )`,
      eventParams
    ),
    pool.query(
      `SELECT
         COALESCE(NULLIF(e.target_type, ''), 'home') AS surface,
         COALESCE(SUM(COALESCE(e.value_num, 1)), 0)::bigint AS impressions
       FROM user_activity_events e
       WHERE ${eventPred.sql}
         AND e.event_type = 'card_impressions_batch'
       GROUP BY 1
       ORDER BY impressions DESC
       LIMIT 10`,
      eventParams
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total_dms,
         COUNT(DISTINCT LEAST(dm.sender_id, dm.recipient_id) || ':' || GREATEST(dm.sender_id, dm.recipient_id))::int AS active_threads,
         COUNT(*) FILTER (WHERE au.is_creator = TRUE)::int AS creator_messages
       FROM direct_messages dm
       LEFT JOIN app_users au ON au.id = dm.sender_id
       WHERE ${dmPred.sql}`,
      dmParams
    ),
  ]);

  const rollupRows = rollupAggRes.rows || [];
  const coreSummaryRow = rollupRows.find(
    (r) => Number(r.g_type) === 1 && Number(r.g_day) === 1 && Number(r.g_hour) === 1 && Number(r.g_cat) === 1
  ) || {};

  const allEventCounts = new Map();
  for (const r of rollupRows) {
    if (Number(r.g_type) === 0 && r.event_type) {
      allEventCounts.set(r.event_type, (allEventCounts.get(r.event_type) || 0) + Number(r.total_events || 0));
    }
  }
  const evCount = (name) => allEventCounts.get(name) || 0;

  const eventBreakdownRows = rollupRows
    .filter((r) => Number(r.g_type) === 0 && r.event_type)
    .map((r) => ({
      event_type: r.event_type,
      event_category: r.event_category,
      count: Number(r.total_events || 0),
      auth_actors: Number(r.auth_events || 0),
      unique_actors: Number(r.auth_events || 0),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);

  const sessionDailyMap = new Map();
  const sessionHourMap = new Map();
  for (const sr of sessionDailyHourRes.rows || []) {
    if (Number(sr.is_hour_row) === 0 && sr.day) {
      sessionDailyMap.set(sr.day, sr);
    } else if (Number(sr.is_hour_row) === 1 && sr.hour !== null && sr.hour !== undefined) {
      sessionHourMap.set(Number(sr.hour), sr);
    }
  }

  const dailySeriesRows = rollupRows
    .filter((r) => Number(r.g_day) === 0 && r.day)
    .map((r) => {
      const sDay = sessionDailyMap.get(r.day);
      return {
        day: r.day,
        events: Number(r.total_events || 0),
        active_users: Number(sDay?.active_users || 0),
        active_actors: Number(sDay?.active_actors || 0),
        playback_events: Number(r.playback_events || 0),
        conversions: Number(r.conversions || 0),
      };
    })
    .sort((a, b) => String(a.day).localeCompare(String(b.day)))
    .slice(-90);

  const rollupHourMap = new Map(
    rollupRows
      .filter((r) => Number(r.g_hour) === 0 && r.hour !== null && r.hour !== undefined)
      .map((r) => [Number(r.hour), r])
  );

  const categoryEventsRows = rollupRows
    .filter((r) => Number(r.g_cat) === 0 && r.category && String(r.category).trim().length > 0)
    .map((r) => ({
      category: String(r.category).toLowerCase(),
      plays: Number(r.plays || 0),
      completes: Number(r.completes || 0),
      skips: Number(r.skips || 0),
      engagements: Number(r.engaged || 0),
    }));

  const geoRows = geoDeviceTrafficRes.rows
    .filter((r) => Number(r.g_geo) === 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 12);
  const deviceRows = geoDeviceTrafficRes.rows
    .filter((r) => Number(r.g_dev) === 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 8);
  const trafficRows = geoDeviceTrafficRes.rows
    .filter((r) => Number(r.g_src) === 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 10);

  const zeroMap = new Map(searchZeroRes.rows.map((r) => [r.query, r]));
  const combinedQueries = searchAggRes.rows.map((row) => {
    const z = zeroMap.get(row.query);
    const zeroCount = Math.max(Number(row.hist_zero_searches || 0), z ? Number(z.zero_result_searches || 0) : 0);
    return {
      query: row.query,
      searches: row.searches,
      unique_searchers: row.unique_searchers,
      zero_result_searches: zeroCount,
      avg_results: z ? z.avg_results : (row.hist_avg_results ?? null),
      last_searched: row.last_searched,
    };
  });
  for (const r of searchZeroRes.rows) {
    if (!combinedQueries.some((c) => c.query === r.query)) {
      combinedQueries.push({
        query: r.query,
        searches: r.searches,
        unique_searchers: 0,
        zero_result_searches: r.zero_result_searches,
        avg_results: r.avg_results,
        last_searched: null,
      });
    }
  }
  combinedQueries.sort((a, b) => b.searches - a.searches);
  const zeroResultQueries = combinedQueries.filter((q) => q.zero_result_searches > 0).slice(0, 12);

  // Merge telemetry category stats with persistent video_watch_history
  const catMap = new Map();
  for (const w of watchCatRes.rows) {
    const rate = w.watch_sessions > 0 ? (w.completed_watches / w.watch_sessions) * 100 : 0;
    catMap.set(w.category, {
      category: w.category,
      plays: w.watch_sessions,
      completes: w.completed_watches,
      skips: 0,
      engagements: 0,
      avg_watch_sec: Math.round(w.avg_watch_sec || 0),
      completion_rate: Number(rate.toFixed(1)),
    });
  }
  for (const c of categoryEventsRows) {
    const existing = catMap.get(c.category) || {
      category: c.category,
      plays: 0,
      completes: 0,
      skips: 0,
      engagements: 0,
      avg_watch_sec: 0,
      completion_rate: 0,
    };
    const mergedPlays = Math.max(existing.plays, c.plays);
    const mergedCompletes = Math.max(existing.completes, c.completes);
    existing.plays = mergedPlays;
    existing.completes = mergedCompletes;
    existing.skips = c.skips;
    existing.engagements = c.engagements;
    if (mergedPlays > 0) {
      existing.completion_rate = Number(((mergedCompletes / mergedPlays) * 100).toFixed(1));
    }
    catMap.set(c.category, existing);
  }
  const categoryEngagement = Array.from(catMap.values())
    .sort((a, b) => (b.plays + b.engagements) - (a.plays + a.engagements))
    .slice(0, 14);

  const summaryRow = coreSummaryRow;
  const sessionRow = sessionSummaryRes.rows[0] || {};
  const funnelRow = summaryRow;
  const totalEvents = Number(summaryRow.total_events || 0);
  const authEvents = Number(summaryRow.auth_events || 0);
  const totalSessions = Number(sessionRow.total_sessions || 0);
  const uniqueUsers = Number(sessionRow.unique_users || 0);
  const uniqueActors = uniqueUsers + Number(sessionRow.anon_viewers || 0);

  const conversionFunnel = [
    { key: "sessions", label: "Sessions Started", count: totalSessions },
    { key: "plays", label: "Video Plays / Opens", count: Math.max(Number(funnelRow.plays || 0), watchCatRes.rows.reduce((acc, r) => acc + r.watch_sessions, 0)) },
    { key: "engaged", label: "Engaged Actions", count: Number(funnelRow.engaged || 0) },
    { key: "intent", label: "Monetization Intent", count: Number(funnelRow.intent || 0) },
    { key: "converted", label: "Completed Conversions", count: Number(funnelRow.converted || 0) },
  ];

  // Fill 24 UTC hours cleanly
  const hourlyHeatmap = Array.from({ length: 24 }, (_, hr) => {
    const rHour = rollupHourMap.get(hr);
    const sHour = sessionHourMap.get(hr);
    return {
      hour: hr,
      events: rHour ? Number(rHour.total_events) : 0,
      unique_actors: sHour ? Number(sHour.active_actors) : 0,
    };
  });

  const metaRow = metadataTelemetryRes.rows?.[0] || {};
  const dmRow = dmStatsRes.rows?.[0] || {};
  const perfNodes = (perfNodeNetRes.rows || [])
    .filter((r) => Number(r.g_node) === 0)
    .map((r) => ({
      storage_node: r.storage_node,
      ttff_samples: Number(r.ttff_samples || 0),
      avg_ttff_ms: r.avg_ttff_ms !== null ? Number(r.avg_ttff_ms) : null,
      p95_ttff_ms: r.p95_ttff_ms !== null ? Number(r.p95_ttff_ms) : null,
      stalls: Number(r.stalls || 0),
      errors: Number(r.errors || 0),
    }))
    .sort((a, b) => b.ttff_samples - a.ttff_samples);
  const perfNetworks = (perfNodeNetRes.rows || [])
    .filter((r) => Number(r.g_net) === 0)
    .map((r) => ({
      effective_type: r.effective_type,
      ttff_samples: Number(r.ttff_samples || 0),
      avg_ttff_ms: r.avg_ttff_ms !== null ? Number(r.avg_ttff_ms) : null,
      stalls: Number(r.stalls || 0),
      errors: Number(r.errors || 0),
    }))
    .sort((a, b) => b.ttff_samples - a.ttff_samples);

  const surfaceCtr = (surfaceImpRes.rows || []).map((s) => ({
    surface: s.surface,
    impressions: Number(s.impressions || 0),
    opens: 0,
    ctr_pct: 0,
  }));

  const searchExecutes = evCount("search_execute");
  const searchClicks = evCount("search_result_click") + evCount("search_suggestion_click");
  const totalImpressions = Number(metaRow.total_card_impressions || 0);
  let totalOpensInImpWindow = 0;
  if (totalImpressions > 0 && metaRow.first_imp_at) {
    const firstImpDate = new Date(metaRow.first_imp_at);
    const isFreshImpWindow = Date.now() - firstImpDate.getTime() < 3 * 3600 * 1000;
    const opensRes = isFreshImpWindow
      ? await pool.query(
          `SELECT COUNT(*)::int AS cnt FROM user_activity_events WHERE event_type = 'video_open' AND created_at >= $1`,
          [firstImpDate]
        )
      : await pool.query(
          `SELECT COALESCE(SUM(events_count), 0)::int AS cnt FROM behavior_event_rollups WHERE event_type = 'video_open' AND bucket_hour >= DATE_TRUNC('hour', $1::timestamptz)`,
          [firstImpDate]
        );
    totalOpensInImpWindow = Number(opensRes.rows[0]?.cnt || 0);
  }
  const totalOpens = totalOpensInImpWindow;
  const rawImpCtrPct = totalImpressions > 0 ? (totalOpens / totalImpressions) * 100 : 0;
  const totalZeroSearches = zeroResultQueries.reduce((acc, q) => acc + Number(q.zero_result_searches || 0), 0);

  const checkoutTotalPaid =
    evCount("checkout_complete") +
    evCount("subscription_created") +
    evCount("tip_sent") +
    evCount("video_unlock") +
    evCount("star_spend");
  const checkoutIntentTotal =
    evCount("paywall_view") +
    evCount("star_store_open") +
    evCount("subscribe_modal_open") +
    evCount("tip_modal_open") +
    evCount("ppv_modal_open");

  const adblockProbes = Number(metaRow.adblock_probes || 0);
  const adblockDetected = Number(metaRow.adblock_detected_count || 0);
  const uploadCompletes = evCount("creator_upload_complete");
  const uploadStarts = evCount("creator_upload_start");
  const uploadErrors = evCount("creator_upload_error") + evCount("upload_error");

  const telemetryIntelligence = {
    auth_otp_funnel: {
      age_gate_view: evCount("age_gate_view"),
      age_gate_enter: evCount("age_gate_enter"),
      age_gate_leave: evCount("age_gate_leave"),
      login_prompt_shown: evCount("login_prompt_shown"),
      login_prompt_cta: evCount("login_prompt_cta"),
      login_prompt_dismiss: evCount("login_prompt_dismiss"),
      signup_start: evCount("signup_start"),
      auth_step_role: Number(metaRow.auth_step_role || 0),
      auth_step_credentials: Number(metaRow.auth_step_credentials || 0),
      auth_step_identity: Number(metaRow.auth_step_identity || 0),
      auth_step_login: Number(metaRow.auth_step_login || 0),
      auth_modal_abandon: evCount("auth_modal_abandon"),
      signup_complete: evCount("signup_complete"),
      login_success: evCount("login_success"),
      login_failed: evCount("login_failed"),
      otp_modal_open: evCount("otp_modal_open"),
      otp_code_sent: evCount("otp_code_sent"),
      otp_send_failed: evCount("otp_send_failed"),
      otp_verify_failed: evCount("otp_verify_failed"),
      otp_modal_abandon: evCount("otp_modal_abandon"),
      email_verified: evCount("email_verified"),
    },
    monetization_funnel: {
      paywall_view: evCount("paywall_view"),
      paywall_abandon: evCount("paywall_abandon"),
      star_store_open: evCount("star_store_open"),
      subscribe_modal_open: evCount("subscribe_modal_open"),
      tip_modal_open: evCount("tip_modal_open"),
      ppv_modal_open: evCount("ppv_modal_open"),
      checkout_start: evCount("checkout_start"),
      checkout_abandon: evCount("checkout_abandon"),
      checkout_error: evCount("checkout_error"),
      checkout_complete: evCount("checkout_complete"),
      subscription_created: evCount("subscription_created"),
      tip_sent: evCount("tip_sent"),
      video_unlock: evCount("video_unlock"),
      star_spend: evCount("star_spend"),
      total_intent_opens: checkoutIntentTotal,
      total_paid_conversions: checkoutTotalPaid,
    },
    ad_telemetry: {
      ad_triggers: evCount("ad_trigger"),
      smartlink_triggers: Number(metaRow.smartlink_triggers || 0),
      story_interstitial_shows: Number(metaRow.story_interstitial_triggers || 0),
      ad_closes: evCount("ad_close"),
      avg_story_ad_ms: metaRow.avg_story_ad_ms !== null ? Number(metaRow.avg_story_ad_ms) : null,
      ad_returns: evCount("ad_return"),
      avg_ad_return_ms: metaRow.avg_ad_return_ms !== null ? Number(metaRow.avg_ad_return_ms) : null,
      adblock_probes: adblockProbes,
      adblock_detected_count: adblockDetected,
      adblock_rate_pct: adblockProbes > 0 ? Number(((adblockDetected / adblockProbes) * 100).toFixed(1)) : 0,
    },
    discovery_ctr: {
      search_executes: searchExecutes,
      zero_result_searches: totalZeroSearches,
      search_result_clicks: searchClicks,
      search_ctr_pct: searchExecutes > 0 ? Number(((searchClicks / searchExecutes) * 100).toFixed(1)) : 0,
      card_impressions: totalImpressions,
      video_opens: totalOpens,
      impression_ctr_pct: totalImpressions > 0 ? Number(Math.min(100, rawImpCtrPct).toFixed(2)) : 0,
      feed_depth_events: evCount("feed_depth"),
      max_feed_page: Number(metaRow.max_feed_page || 1),
      avg_feed_page: Number(metaRow.avg_feed_page || 1),
      by_surface: surfaceCtr,
    },
    performance_cdn_qoe: {
      web_vitals: {
        samples: Number(metaRow.vitals_samples || 0),
        avg_lcp_ms: metaRow.avg_lcp_ms !== null ? Number(metaRow.avg_lcp_ms) : null,
        p75_lcp_ms: metaRow.p75_lcp_ms !== null ? Number(metaRow.p75_lcp_ms) : null,
        avg_cls: metaRow.avg_cls !== null ? Number(metaRow.avg_cls) : null,
        avg_inp_ms: metaRow.avg_inp_ms !== null ? Number(metaRow.avg_inp_ms) : null,
        p75_inp_ms: metaRow.p75_inp_ms !== null ? Number(metaRow.p75_inp_ms) : null,
      },
      by_storage_node: perfNodes,
      by_network_type: perfNetworks,
    },
    dm_paywall_metrics: {
      dm_messages_sent: Number(dmRow.total_dms || 0) || evCount("dm_sent"),
      creator_replies: Number(dmRow.creator_messages || 0),
      active_threads: Number(dmRow.active_threads || 0),
      dm_paywall_blocked: evCount("dm_paywall_blocked"),
      dm_paywall_unlock_click: evCount("dm_paywall_unlock_click"),
      dm_shared_post_click: evCount("dm_shared_post_click"),
    },
    creator_pipeline: {
      setup_opens: evCount("creator_setup_open"),
      kyc_submits: evCount("creator_kyc_submit"),
      kyc_errors: evCount("creator_kyc_error"),
      upload_opens: evCount("creator_upload_open"),
      upload_starts: uploadStarts,
      upload_completes: uploadCompletes,
      upload_errors: uploadErrors,
      upload_cancels: evCount("creator_upload_cancel"),
      avg_upload_duration_ms: metaRow.avg_upload_duration_ms !== null ? Number(metaRow.avg_upload_duration_ms) : null,
      upload_success_rate_pct:
        uploadStarts > 0 ? Number(((uploadCompletes / uploadStarts) * 100).toFixed(1)) : 0,
    },
  };

  return {
    window: win,
    summary: {
      total_events: totalEvents,
      unique_users: uniqueUsers,
      unique_actors: uniqueActors,
      authenticated_events_pct: totalEvents > 0 ? Number(((authEvents / totalEvents) * 100).toFixed(1)) : 0,
      total_sessions: totalSessions,
      avg_session_duration_sec: Math.round(Number(sessionRow.avg_session_duration_sec || 0)),
      avg_events_per_session: Number(Number(sessionRow.avg_events_per_session || 0).toFixed(1)),
      auth_sessions: Number(sessionRow.auth_sessions || 0),
    },
    dau_timeseries: dailySeriesRows,
    hourly_heatmap: hourlyHeatmap,
    event_breakdown: eventBreakdownRows,
    category_engagement: categoryEngagement,
    conversion_funnel: conversionFunnel,
    telemetry_intelligence: telemetryIntelligence,
    share_channels: shareChannelsRes.rows,
    search_intelligence: {
      top_queries: combinedQueries.slice(0, 15),
      zero_result_queries: zeroResultQueries,
    },
    geo_breakdown: geoRows,
    device_breakdown: deviceRows,
    traffic_sources: trafficRows,
    top_active_users: topUsersRes.rows,
    recent_events: recentEventsRes.rows,
  };
}

export async function computeUserBehaviorDossier(targetUserId) {
  const uid = Number(targetUserId);
  if (!Number.isInteger(uid) || uid <= 0) return null;

  const userRes = await pool.query(
    `SELECT
       id, username, display_name, email, role, avatar_url, creator_bio AS bio,
       is_verified, (COALESCE(is_premium, FALSE) = TRUE OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = app_users.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS is_vip, is_creator, is_banned, is_managed,
       stars_balance, created_at, last_active_at, last_login_at,
       signup_source, signup_country, signup_device, telegram_user_id
     FROM app_users
     WHERE id = $1`,
    [uid]
  );
  if (!userRes.rows.length) return null;
  const user = userRes.rows[0];

  const [
    eventStatsRes,
    sessionStatsRes,
    watchStatsRes,
    topEventsRes,
    catAffinityRes,
    hourDistRes,
    searchesRes,
    sessionsRes,
    timelineRes,
    reportsRes,
  ] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*)::int AS total_events,
         COUNT(*) FILTER (WHERE event_type IN ('video_open','video_play'))::int AS video_plays,
         COUNT(*) FILTER (WHERE event_type = 'video_complete')::int AS completes,
         COUNT(*) FILTER (WHERE event_type = 'video_skip')::int AS skips,
         COUNT(*) FILTER (WHERE event_type IN ('like','save','repost'))::int AS likes_saves,
         COUNT(*) FILTER (WHERE event_type = 'share')::int AS shares,
         COUNT(*) FILTER (WHERE event_type = 'comment_create')::int AS comments,
         COUNT(*) FILTER (WHERE event_type IN ('follow','creator_profile_view'))::int AS profile_views,
         COUNT(*) FILTER (WHERE event_type = 'search_execute')::int AS searches,
         COUNT(*) FILTER (WHERE event_type = 'download')::int AS downloads,
         COUNT(*) FILTER (WHERE event_type IN ('paywall_view','star_store_open','subscribe_modal_open','tip_modal_open','checkout_start'))::int AS monetization_intents,
         COUNT(*) FILTER (WHERE event_type IN ('checkout_complete','subscription_created','tip_sent','star_spend'))::int AS conversions,
         MAX(created_at) AS latest_event_at
       FROM user_activity_events
       WHERE user_id = $1`,
      [uid]
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total_sessions,
         COALESCE(SUM(duration_seconds), 0)::int AS total_duration_sec,
         COALESCE(AVG(NULLIF(duration_seconds, 0)), 0)::float AS avg_session_sec,
         MAX(last_seen_at) AS last_session_at
       FROM user_sessions
       WHERE user_id = $1`,
      [uid]
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS watch_rows,
         COUNT(*) FILTER (WHERE completed = TRUE OR completion_rate >= 0.85)::int AS completed_rows,
         COALESCE(AVG(watch_seconds), 0)::float AS avg_watch_sec,
         COALESCE(SUM(watch_seconds), 0)::int AS total_watch_sec
       FROM watch_history
       WHERE user_id = $1`,
      [uid]
    ),
    pool.query(
      `SELECT event_type, MAX(event_category) AS event_category, COUNT(*)::int AS count
       FROM user_activity_events
       WHERE user_id = $1
       GROUP BY event_type
       ORDER BY count DESC
       LIMIT 12`,
      [uid]
    ),
    pool.query(
      `SELECT
         LOWER(category) AS category,
         COUNT(*)::int AS events
       FROM user_activity_events
       WHERE user_id = $1 AND category IS NOT NULL AND LENGTH(TRIM(category)) > 0
       GROUP BY LOWER(category)
       ORDER BY events DESC
       LIMIT 10`,
      [uid]
    ),
    pool.query(
      `SELECT
         EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC')::int AS hour,
         COUNT(*)::int AS events
       FROM user_activity_events
       WHERE user_id = $1
       GROUP BY 1
       ORDER BY 1 ASC`,
      [uid]
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(TRIM(normalized_query), ''), LOWER(TRIM(query_text))) AS query,
              COUNT(*)::int AS count, MAX(created_at) AS last_at
       FROM search_history
       WHERE user_id = $1
         AND LENGTH(TRIM(COALESCE(normalized_query, query_text, ''))) >= 2
       GROUP BY 1
       ORDER BY count DESC, last_at DESC
       LIMIT 15`,
      [uid]
    ),
    pool.query(
      `SELECT
         session_id, started_at, last_seen_at, duration_seconds,
         event_count, page_views, entry_path, exit_path, referrer,
         utm_source, country_code, country_name, city, device_type, os, browser
       FROM user_sessions
       WHERE user_id = $1
       ORDER BY last_seen_at DESC
       LIMIT 20`,
      [uid]
    ),
    pool.query(
      `SELECT
         id, session_id, event_type, event_category, target_type, target_id,
         category, page_path, duration_ms, value_num, metadata, source,
         country_code, device_type, created_at
       FROM user_activity_events
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 80`,
      [uid]
    ),
    pool.query(
      `SELECT
         r.id, r.scope, r.target_user_id, r.time_window, r.focus_area,
         r.model_used, r.headline, r.summary_text, r.analysis_json, r.created_at,
         au.username AS admin_username
       FROM admin_ai_reports r
       LEFT JOIN app_users au ON au.id = r.created_by_admin_id
       WHERE r.scope = 'user' AND r.target_user_id = $1
       ORDER BY r.created_at DESC
       LIMIT 10`,
      [uid]
    ),
  ]);

  const ev = eventStatsRes.rows[0] || {};
  const ss = sessionStatsRes.rows[0] || {};
  const ws = watchStatsRes.rows[0] || {};
  const totalPlays = Math.max(Number(ev.video_plays || 0), Number(ws.watch_rows || 0));
  const totalCompletes = Math.max(Number(ev.completes || 0), Number(ws.completed_rows || 0));
  const completionRate = totalPlays > 0 ? Number(((totalCompletes / totalPlays) * 100).toFixed(1)) : 0;
  const lastActive = user.last_active_at || ev.latest_event_at || ss.last_session_at || user.created_at;
  const hoursSinceLastActive = lastActive
    ? Math.max(0, Math.round((Date.now() - new Date(lastActive).getTime()) / 3600_000))
    : null;

  const hourMap = new Map(hourDistRes.rows.map((h) => [Number(h.hour), Number(h.events)]));
  const hourlyHeatmap = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    events: hourMap.get(hour) || 0,
  }));

  return {
    user,
    stats: {
      total_events: Number(ev.total_events || 0),
      total_sessions: Number(ss.total_sessions || 0),
      total_session_sec: Number(ss.total_duration_sec || 0),
      avg_session_sec: Math.round(Number(ss.avg_session_sec || 0)),
      video_plays: totalPlays,
      completes: totalCompletes,
      skips: Number(ev.skips || 0),
      completion_rate: completionRate,
      avg_watch_sec: Math.round(Number(ws.avg_watch_sec || 0)),
      total_watch_sec: Number(ws.total_watch_sec || 0),
      likes_saves: Number(ev.likes_saves || 0),
      shares: Number(ev.shares || 0),
      comments: Number(ev.comments || 0),
      profile_views: Number(ev.profile_views || 0),
      searches: Number(ev.searches || 0),
      downloads: Number(ev.downloads || 0),
      monetization_intents: Number(ev.monetization_intents || 0),
      conversions: Number(ev.conversions || 0),
      hours_since_last_active: hoursSinceLastActive,
    },
    top_event_types: topEventsRes.rows,
    category_affinities: catAffinityRes.rows,
    hourly_heatmap: hourlyHeatmap,
    recent_searches: searchesRes.rows,
    sessions: sessionsRes.rows,
    timeline: timelineRes.rows,
    ai_reports: reportsRes.rows,
  };
}

const telemetryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 140,
  standardHeaders: true,
  legacyHeaders: false,
});

export function createBehaviorPublicRouter() {
  const router = express.Router();

  router.post("/telemetry/events", telemetryLimiter, async (req, res) => {
    try {
      const identity = resolveViewerIdentity(req, JWT_SECRET);
      const userId = identity.userId || null;
      const bodyViewerId = sanitizeText(req.body?.viewer_id, 96);
      const viewerId = identity.viewerId || bodyViewerId || null;

      const rawSessionId = sanitizeText(req.body?.session_id || req.headers["x-session-id"], 96);
      const rawEvents = Array.isArray(req.body?.events) ? req.body.events.slice(0, MAX_BATCH_EVENTS) : [];
      if (!rawSessionId && rawEvents.length === 0) {
        return res.status(200).json({ ok: true, accepted: 0 });
      }

      const client = extractClientInfo(req);
      const countryCode = sanitizeText(client.countryCode, 16);
      const countryName = sanitizeText(client.countryName, 100);
      const city = sanitizeText(client.city, 100);
      const deviceType = sanitizeText(client.deviceType, 32);
      const os = sanitizeText(client.os, 48);
      const browser = sanitizeText(client.browser, 48);
      const ipAddress = sanitizeText(client.ipAddress, 64);

      if (rawEvents.length > 0) {
        const sessionIds = [];
        const userIds = [];
        const viewerIds = [];
        const eventTypes = [];
        const eventCategories = [];
        const targetTypes = [];
        const targetIds = [];
        const categories = [];
        const pagePaths = [];
        const durationMss = [];
        const valueNums = [];
        const metadatas = [];
        const sources = [];
        const countryCodes = [];
        const deviceTypes = [];

        let pageViewCount = 0;
        let lastPath = sanitizeText(req.body?.page_path, 255);
        let isSessionEnd = false;

        for (const ev of rawEvents) {
          if (!ev || typeof ev !== "object") continue;
          const et = sanitizeText(ev.event_type || ev.type, 64);
          if (!et) continue;
          const sid = sanitizeText(ev.session_id || rawSessionId, 96);
          const ec = sanitizeText(ev.event_category, 32) || categorizeEventType(et);
          const pp = sanitizeText(ev.page_path, 255);
          if (pp) lastPath = pp;
          if (et === "page_view" || et === "tab_switch" || et === "route_change") pageViewCount += 1;
          if (et === "session_end") isSessionEnd = true;

          sessionIds.push(sid);
          userIds.push(userId);
          viewerIds.push(viewerId);
          eventTypes.push(et);
          eventCategories.push(ec);
          targetTypes.push(sanitizeText(ev.target_type, 32));
          targetIds.push(sanitizeText(ev.target_id, 160));
          categories.push(sanitizeText(ev.category, 64));
          pagePaths.push(pp);
          durationMss.push(Math.max(0, Math.min(86_400_000, Math.round(Number(ev.duration_ms) || 0))));
          const val = ev.value_num !== undefined && ev.value_num !== null && Number.isFinite(Number(ev.value_num))
            ? Number(ev.value_num)
            : null;
          valueNums.push(val);
          metadatas.push(JSON.stringify(normalizeMetadata(ev.metadata)));
          sources.push("client");
          countryCodes.push(countryCode);
          deviceTypes.push(deviceType);
        }

        if (eventTypes.length > 0) {
          await pool.query(
            `INSERT INTO user_activity_events
              (session_id, user_id, viewer_id, event_type, event_category, target_type, target_id, category, page_path, duration_ms, value_num, metadata, source, country_code, device_type)
             SELECT * FROM unnest(
               $1::varchar[],
               $2::integer[],
               $3::varchar[],
               $4::varchar[],
               $5::varchar[],
               $6::varchar[],
               $7::varchar[],
               $8::varchar[],
               $9::varchar[],
               $10::integer[],
               $11::double precision[],
               $12::jsonb[],
               $13::varchar[],
               $14::varchar[],
               $15::varchar[]
             )`,
            [
              sessionIds,
              userIds,
              viewerIds,
              eventTypes,
              eventCategories,
              targetTypes,
              targetIds,
              categories,
              pagePaths,
              durationMss,
              valueNums,
              metadatas,
              sources,
              countryCodes,
              deviceTypes,
            ]
          );
        }

        if (rawSessionId) {
          const entryPath = sanitizeText(req.body?.entry_path || lastPath || "/", 255);
          const referrer = sanitizeText(req.body?.referrer, 255);
          const utmSource = sanitizeText(req.body?.utm_source, 120);
          const utmMedium = sanitizeText(req.body?.utm_medium, 120);
          const utmCampaign = sanitizeText(req.body?.utm_campaign, 120);
          const viewport = sanitizeText(req.body?.viewport, 32);

          await pool.query(
            `INSERT INTO user_sessions
              (session_id, user_id, viewer_id, started_at, last_seen_at, ended_at, duration_seconds, event_count, page_views, entry_path, exit_path, referrer, utm_source, utm_medium, utm_campaign, country_code, country_name, city, device_type, os, browser, viewport, ip_address, is_authenticated)
             VALUES ($1,$2,$3,NOW(),NOW(),$4,0,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
             ON CONFLICT (session_id) DO UPDATE SET
               user_id = COALESCE(user_sessions.user_id, EXCLUDED.user_id),
               viewer_id = COALESCE(user_sessions.viewer_id, EXCLUDED.viewer_id),
               last_seen_at = NOW(),
               ended_at = CASE WHEN $4::timestamptz IS NOT NULL THEN NOW() ELSE user_sessions.ended_at END,
               duration_seconds = GREATEST(
                 user_sessions.duration_seconds,
                 LEAST(86400, EXTRACT(EPOCH FROM (NOW() - user_sessions.started_at))::int)
               ),
               event_count = user_sessions.event_count + EXCLUDED.event_count,
               page_views = user_sessions.page_views + EXCLUDED.page_views,
               exit_path = COALESCE(EXCLUDED.exit_path, user_sessions.exit_path),
               country_code = COALESCE(NULLIF(user_sessions.country_code,''), EXCLUDED.country_code),
               country_name = COALESCE(NULLIF(user_sessions.country_name,''), EXCLUDED.country_name),
               city = COALESCE(NULLIF(user_sessions.city,''), EXCLUDED.city),
               is_authenticated = (user_sessions.is_authenticated OR EXCLUDED.is_authenticated)`,
            [
              rawSessionId,
              userId,
              viewerId,
              isSessionEnd ? new Date().toISOString() : null,
              eventTypes.length,
              pageViewCount,
              entryPath,
              lastPath,
              referrer,
              utmSource,
              utmMedium,
              utmCampaign,
              countryCode,
              countryName,
              city,
              deviceType,
              os,
              browser,
              viewport,
              ipAddress,
              Boolean(userId),
            ]
          );
        }

        if (userId) {
          await touchUserLastActive(pool, userId);
        }

        const issueEvents = rawEvents.filter(
          (ev) => ev && ISSUE_EVENT_KINDS.has(String(ev.event_type || ev.type || "").trim().toLowerCase())
        );
        if (issueEvents.length > 0) {
          const deviceSummary = [deviceType, os, browser].filter(Boolean).join(" · ");
          void recordIssueEventsBatch({
            events: issueEvents,
            userId,
            viewerId,
            ipAddress,
            deviceSummary,
          });
        }

        return res.json({ ok: true, accepted: eventTypes.length });
      }

      return res.json({ ok: true, accepted: 0 });
    } catch (err) {
      console.warn("[Telemetry] Batch ingest error:", err.message);
      return res.status(200).json({ ok: false });
    }
  });

  attachDiagnosticsPublicRoutes(router);

  return router;
}

async function buildPlatformDigest(win, focusArea = "comprehensive") {
  const diagHours = win.preset === "24h" ? 24 : win.preset === "30d" ? 720 : 168;
  const [overview, diagnostics] = await Promise.all([
    computePlatformBehaviorOverview(win),
    focusArea === "ux_friction" || focusArea === "comprehensive"
      ? getDiagnosticsDigestSnapshot(diagHours)
      : Promise.resolve(null),
  ]);

  return {
    window: overview.window,
    summary: overview.summary,
    dau_timeseries: overview.dau_timeseries.slice(-14),
    hourly_heatmap: overview.hourly_heatmap,
    event_breakdown: overview.event_breakdown.slice(0, 18),
    category_engagement: overview.category_engagement.slice(0, 12),
    conversion_funnel: overview.conversion_funnel,
    telemetry_intelligence: overview.telemetry_intelligence,
    share_channels: overview.share_channels,
    search_intelligence: {
      top_queries: overview.search_intelligence.top_queries.slice(0, 12),
      zero_result_queries: overview.search_intelligence.zero_result_queries.slice(0, 8),
    },
    geo_breakdown: overview.geo_breakdown.slice(0, 8),
    device_breakdown: overview.device_breakdown,
    traffic_sources: overview.traffic_sources.slice(0, 8),
    top_users_sample: overview.top_active_users.slice(0, 8).map((u) => ({
      id: u.id,
      username: u.username,
      events_count: u.events_count,
      sessions_count: u.sessions_count,
      money_intent_count: u.money_intent_count,
      engagement_score: u.engagement_score,
    })),
    ...(diagnostics ? { diagnostics } : {}),
  };
}

export async function generatePlatformAiReport({
  win = parseBehaviorWindow({ timeRange: "24h" }),
  focusArea = "ux_friction",
  adminUserId = null,
  preferredModel = null,
} = {}) {
  const digest = await buildPlatformDigest(win, focusArea);
  const aiResult = await runExternalAiTelemetryAnalysis({
    scope: "platform",
    focusArea,
    timeRangeLabel: win.label,
    digest,
    preferredModel,
  });

  const modelUsed = aiResult?.modelUsed || "quantitative-engine-v1";
  const analysis = aiResult?.analysis || createDeterministicInsights({ scope: "platform", win, digest, focusArea });

  const insertRes = await pool.query(
    `INSERT INTO admin_ai_reports
       (scope, target_user_id, time_window, focus_area, model_used, headline, summary_text, analysis_json, metrics_snapshot, created_by_admin_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)
     RETURNING *`,
    [
      "platform",
      null,
      win.preset,
      focusArea,
      modelUsed,
      sanitizeText(analysis.headline, 300) || "Behavioral Intelligence Summary",
      analysis.executive_summary || "",
      JSON.stringify(analysis),
      JSON.stringify({
        summary: digest.summary || {},
        diagnostics: digest.diagnostics?.counts || null,
        window: win,
      }),
      adminUserId,
    ]
  );

  return { report: insertRes.rows[0], digest };
}

export async function generateDailyUxFrictionBrief() {
  try {
    const existingRes = await pool.query(
      `SELECT id FROM admin_ai_reports
       WHERE scope = 'platform'
         AND focus_area = 'ux_friction'
         AND created_at >= NOW() - INTERVAL '20 hours'
       LIMIT 1`
    );
    if (existingRes.rows.length > 0) {
      return { skipped: true, reason: "recent_brief_exists" };
    }

    const win = parseBehaviorWindow({ timeRange: "24h" });
    const { report, digest } = await generatePlatformAiReport({
      win,
      focusArea: "ux_friction",
      adminUserId: null,
    });

    const diag = digest.diagnostics || {};
    const c = diag.counts || {};
    const qoe = diag.playback_qoe || {};
    const hasNotableFriction =
      Number(c.open_tickets || 0) > 0 ||
      Number(c.open_issues || 0) > 0 ||
      Number(qoe.playback_errors || 0) > 0 ||
      Number(qoe.playback_stalls || 0) >= 3 ||
      Number(qoe.client_crashes || 0) > 0 ||
      Number(qoe.api_upload_errors || 0) > 0 ||
      process.env.DAILY_UX_DIGEST_ALWAYS === "1";

    if (hasNotableFriction && report) {
      const a = report.analysis_json || {};
      const actions = Array.isArray(a.recommended_actions) ? a.recommended_actions : [];
      await dispatchAdminAlert({
        dedupKey: `daily-ux:${new Date().toISOString().slice(0, 10)}`,
        skipCooldown: true,
        severity: Number(qoe.client_crashes || 0) > 0 || Number(c.open_tickets || 0) >= 3 ? "critical" : "warning",
        title: `Daily UX Brief: ${a.headline || report.headline}`,
        summaryText: a.executive_summary || report.summary_text || "",
        detailsLines: [
          `Open Tickets: ${c.open_tickets || 0} | Active Error Groups: ${c.open_issues || 0}`,
          `Playback QoE (24h): ${qoe.playback_error_rate_pct || 0}% error rate, ${qoe.playback_stalls || 0} stalls`,
          ...actions.slice(0, 3).map((act) => `[${act.priority}] ${act.area}: ${act.action}`),
        ],
        entityId: `ux-brief-${report.id}`,
      });
    }

    return { skipped: false, reportId: report?.id || null };
  } catch (err) {
    console.warn("[Daily UX Brief] Generation warning:", err.message);
    return { error: err.message };
  }
}

export function createBehaviorAdminRouter({ authenticateToken, isAdmin }) {
  const router = express.Router();
  router.use(authenticateToken, isAdmin);

  router.get("/overview", async (req, res) => {
    try {
      const win = parseBehaviorWindow(req.query);
      const filters = {
        eventType: req.query.eventType || "",
        eventCategory: req.query.eventCategory || "",
        userId: req.query.userId || "",
        search: req.query.search || "",
      };
      const hasFilters = Boolean(filters.eventType || filters.eventCategory || filters.userId || filters.search);
      const cacheKey = `${win.preset}|${win.startAt || ""}|${win.endAt || ""}`;

      if (!hasFilters) {
        const cached = overviewCache.get(cacheKey);
        if (cached && Date.now() - cached.ts < OVERVIEW_CACHE_TTL_MS) {
          return res.json(cached.data);
        }
        if (overviewInFlight.has(cacheKey)) {
          const data = await overviewInFlight.get(cacheKey);
          return res.json(data);
        }
        const job = computePlatformBehaviorOverview(win, filters)
          .then((data) => {
            if (overviewCache.size > 20) overviewCache.clear();
            overviewCache.set(cacheKey, { ts: Date.now(), data });
            return data;
          })
          .finally(() => overviewInFlight.delete(cacheKey));
        overviewInFlight.set(cacheKey, job);
        const data = await job;
        return res.json(data);
      }

      const data = await computePlatformBehaviorOverview(win, filters);
      return res.json(data);
    } catch (err) {
      console.error("[Behavior Admin Overview Error]:", err.message);
      return res.status(500).json({ error: "Failed to load behavior analytics overview" });
    }
  });

  router.get("/users/:id", async (req, res) => {
    try {
      const dossier = await computeUserBehaviorDossier(req.params.id);
      if (!dossier) {
        return res.status(404).json({ error: "User not found" });
      }
      return res.json(dossier);
    } catch (err) {
      console.error("[Behavior User Dossier Error]:", err.message);
      return res.status(500).json({ error: "Failed to load user behavioral dossier" });
    }
  });

  router.post("/ai-analyze", async (req, res) => {
    try {
      const scope = req.body?.scope === "user" ? "user" : "platform";
      const focusArea = sanitizeText(req.body?.focusArea, 48) || "comprehensive";
      const targetUserId = scope === "user" ? Number(req.body?.targetUserId) : null;
      const preferredModel = normalizePreferredAiModel(req.body?.model || req.body?.preferredModel);
      const win = parseBehaviorWindow(req.body || req.query || {});

      let report = null;
      if (scope === "user") {
        if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
          return res.status(400).json({ error: "Valid targetUserId is required for user AI analysis" });
        }
        const dossier = await computeUserBehaviorDossier(targetUserId);
        if (!dossier) return res.status(404).json({ error: "Target user not found" });
        const digest = {
          user: {
            id: dossier.user.id,
            username: dossier.user.username,
            display_name: dossier.user.display_name,
            role: dossier.user.role,
            is_vip: dossier.user.is_vip,
            is_creator: dossier.user.is_creator,
            stars_balance: dossier.user.stars_balance,
            signup_source: dossier.user.signup_source,
            signup_country: dossier.user.signup_country,
            signup_device: dossier.user.signup_device,
            created_at: dossier.user.created_at,
          },
          stats: dossier.stats,
          top_event_types: dossier.top_event_types,
          category_affinities: dossier.category_affinities,
          hourly_heatmap: dossier.hourly_heatmap.filter((h) => h.events > 0),
          recent_searches: dossier.recent_searches.slice(0, 10),
          recent_sessions: dossier.sessions.slice(0, 6).map((s) => ({
            duration_seconds: s.duration_seconds,
            event_count: s.event_count,
            entry_path: s.entry_path,
            referrer: s.referrer,
            country_code: s.country_code,
            device_type: s.device_type,
            last_seen_at: s.last_seen_at,
          })),
          recent_timeline_sample: dossier.timeline.slice(0, 25).map((e) => ({
            event_type: e.event_type,
            target_type: e.target_type,
            target_id: e.target_id,
            category: e.category,
            page_path: e.page_path,
            created_at: e.created_at,
          })),
        };

        const aiResult = await runExternalAiTelemetryAnalysis({
          scope,
          focusArea,
          timeRangeLabel: win.label,
          digest,
          preferredModel,
        });

        const modelUsed = aiResult?.modelUsed || "quantitative-engine-v1";
        const analysis = aiResult?.analysis || createDeterministicInsights({ scope, win, digest, focusArea });

        const insertRes = await pool.query(
          `INSERT INTO admin_ai_reports
             (scope, target_user_id, time_window, focus_area, model_used, headline, summary_text, analysis_json, metrics_snapshot, created_by_admin_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)
           RETURNING *`,
          [
            scope,
            targetUserId,
            win.preset,
            focusArea,
            modelUsed,
            sanitizeText(analysis.headline, 300) || "Behavioral Intelligence Summary",
            analysis.executive_summary || "",
            JSON.stringify(analysis),
            JSON.stringify({
              summary: digest.stats || {},
              window: win,
            }),
            req.user?.id || null,
          ]
        );
        report = insertRes.rows[0];
      } else {
        const result = await generatePlatformAiReport({
          win,
          focusArea,
          adminUserId: req.user?.id || null,
          preferredModel,
        });
        report = result.report;
      }

      return res.json({
        success: true,
        report,
      });
    } catch (err) {
      console.error("[Behavior AI Analyze Error]:", err.message);
      return res.status(500).json({ error: "Failed to run AI telemetry analysis" });
    }
  });

  router.get("/ai-reports", async (req, res) => {
    try {
      const scope = req.query.scope ? String(req.query.scope).trim() : null;
      const focusArea = req.query.focusArea ? String(req.query.focusArea).trim() : null;
      const targetUserId = req.query.targetUserId ? Number(req.query.targetUserId) : null;
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

      const params = [];
      const clauses = [];
      if (scope) {
        params.push(scope);
        clauses.push(`r.scope = $${params.length}`);
      }
      if (focusArea) {
        params.push(focusArea);
        clauses.push(`r.focus_area = $${params.length}`);
      }
      if (Number.isInteger(targetUserId) && targetUserId > 0) {
        params.push(targetUserId);
        clauses.push(`r.target_user_id = $${params.length}`);
      }
      params.push(limit);
      const whereSql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

      const rowsRes = await pool.query(
        `SELECT
           r.*,
           au.username AS admin_username,
           tu.username AS target_username
         FROM admin_ai_reports r
         LEFT JOIN app_users au ON au.id = r.created_by_admin_id
         LEFT JOIN app_users tu ON tu.id = r.target_user_id
         ${whereSql}
         ORDER BY r.created_at DESC
         LIMIT $${params.length}`,
        params
      );

      return res.json({ reports: rowsRes.rows });
    } catch (err) {
      console.error("[Behavior AI Reports Error]:", err.message);
      return res.status(500).json({ error: "Failed to load saved AI reports" });
    }
  });

  attachDiagnosticsAdminRoutes(router);

  return router;
}

export async function getBehaviorExportRows({ dataset, startAt, endAt, limit = 5000 }) {
  const safeLimit = Math.min(25000, Math.max(1, Number(limit) || 5000));
  const params = [];
  const win = { startAt: startAt || null, endAt: endAt || null };

  if (dataset === "behavior_events") {
    const pred = buildRangePredicate("e.created_at", win, params);
    params.push(safeLimit);
    const res = await pool.query(
      `SELECT
         e.id, e.session_id, e.user_id, au.username, e.viewer_id,
         e.event_type, e.event_category, e.target_type, e.target_id,
         e.category, e.page_path, e.duration_ms, e.value_num,
         e.source, e.country_code, e.device_type,
         e.metadata::text AS metadata_json, e.created_at
       FROM user_activity_events e
       LEFT JOIN app_users au ON au.id = e.user_id
       WHERE ${pred.sql}
       ORDER BY e.created_at DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows;
  }

  if (dataset === "user_sessions") {
    const pred = buildRangePredicate("s.last_seen_at", win, params);
    params.push(safeLimit);
    const res = await pool.query(
      `SELECT
         s.id, s.session_id, s.user_id, au.username, s.viewer_id,
         s.started_at, s.last_seen_at, s.ended_at, s.duration_seconds,
         s.event_count, s.page_views, s.entry_path, s.exit_path,
         s.referrer, s.utm_source, s.utm_medium, s.utm_campaign,
         s.country_code, s.country_name, s.city, s.device_type,
         s.os, s.browser, s.viewport, s.is_authenticated
       FROM user_sessions s
       LEFT JOIN app_users au ON au.id = s.user_id
       WHERE ${pred.sql}
       ORDER BY s.last_seen_at DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows;
  }

  if (dataset === "ai_reports") {
    const pred = buildRangePredicate("r.created_at", win, params);
    params.push(safeLimit);
    const res = await pool.query(
      `SELECT
         r.id, r.scope, r.target_user_id, tu.username AS target_username,
         r.time_window, r.focus_area, r.model_used,
         r.headline, r.summary_text,
         r.analysis_json::text AS analysis_json,
         au.username AS generated_by, r.created_at
       FROM admin_ai_reports r
       LEFT JOIN app_users tu ON tu.id = r.target_user_id
       LEFT JOIN app_users au ON au.id = r.created_by_admin_id
       WHERE ${pred.sql}
       ORDER BY r.created_at DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows;
  }

  return [];
}
