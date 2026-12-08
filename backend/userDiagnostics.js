import crypto from "crypto";
import axios from "axios";
import { rateLimit } from "express-rate-limit";
import pool from "./db.js";
import { JWT_SECRET } from "./auth.js";
import { resolveViewerIdentity } from "./personalization.js";
import { extractClientInfo } from "./downloadTracker.js";
import { createNotification } from "./notifications.js";
import { sendHtmlEmail, isMailerConfigured } from "./utils/mailer.js";

const BOT_TOKEN = process.env.BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_API = BOT_TOKEN ? `https://api.telegram.org/bot${BOT_TOKEN}` : "";

export const ISSUE_EVENT_KINDS = new Set([
  "js_error",
  "promise_error",
  "react_crash",
  "playback_error",
  "playback_stall",
  "api_error",
  "upload_error",
]);

const FEEDBACK_CATEGORIES = new Set([
  "playback",
  "upload",
  "kyc",
  "payment",
  "account",
  "suggestion",
  "other",
]);

const CATEGORY_LABELS = {
  playback: "Video or Story Playback",
  upload: "Upload / Story Composer",
  kyc: "Verification / KYC",
  payment: "Payments / Stars / VIP",
  account: "Account / Login / OTP",
  suggestion: "Feature Suggestion",
  other: "Other Issue",
};

const alertCooldownMap = new Map();
const ALERT_COOLDOWN_MS = 30 * 60 * 1000;
let adminRecipientsCache = { ts: 0, admins: [] };
let botUsernameCache = { ts: 0, username: "" };

async function getTelegramBotUsername() {
  if (!TELEGRAM_API) return "";
  if (Date.now() - botUsernameCache.ts < 3600_000 && botUsernameCache.username) {
    return botUsernameCache.username;
  }
  try {
    const res = await axios.get(`${TELEGRAM_API}/getMe`, { timeout: 5000 });
    const uname = res.data?.result?.username || "";
    botUsernameCache = { ts: Date.now(), username: uname };
    return uname;
  } catch {
    return botUsernameCache.username || "";
  }
}

function cleanStr(val, maxLen = 240) {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/[\u0000-\u001f]/g, " ").trim();
  return s ? s.slice(0, maxLen) : null;
}

function cleanMultiline(val, maxLen = 2000) {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  return s ? s.slice(0, maxLen) : null;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeDynamicTokens(str) {
  return String(str || "")
    .replace(/https?:\/\/[^\s]+/gi, ":url")
    .replace(/\b[0-9a-f]{16,}\b/gi, ":hex")
    .replace(/(\/api\/creator\/)[^/?\s]+/gi, "$1:username")
    .replace(/(\/api\/interactions\/state\/)[^/?\s]+/gi, "$1:id")
    .replace(/(\/api\/videos\/)[^/?\s]+(\/download)/gi, "$1:id$2")
    .replace(/(\/v\/)[^/?\s]+/gi, "$1:id")
    .replace(/\bwait \d+ seconds?\b/gi, "wait :n seconds")
    .replace(/\/\d+/g, "/:id")
    .replace(/([?&](?:id|v|msg|message_id|order|ts|t|cursor)=)[^&\s]+/gi, "$1:val")
    .replace(/\b\d{4,}\b/g, ":n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export function computeIssueFingerprint({ issueKind, title, component, pagePath }) {
  const normKind = String(issueKind || "js_error").toLowerCase().slice(0, 32);
  const normTitle = normalizeDynamicTokens(title || "unknown");
  const normComp = normalizeDynamicTokens(component || "");
  const normRoute = normalizeDynamicTokens((pagePath || "").split("?")[0]);
  const base = `${normKind}|${normTitle}|${normComp || normRoute}`;
  return crypto.createHash("sha256").update(base).digest("hex").slice(0, 32);
}

const SENSITIVE_KEY_RE = /(password|token|jwt|secret|authorization|otp|code|card|cvv|cookie)/i;

function sanitizeContextObject(raw, maxKeys = 16, maxStrLen = 220) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= maxKeys) break;
    const key = cleanStr(k, 48);
    if (!key || SENSITIVE_KEY_RE.test(key)) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "string") out[key] = cleanStr(v, maxStrLen);
    else if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
    else if (typeof v === "boolean") out[key] = v;
    count += 1;
  }
  return out;
}

function sanitizeBreadcrumbs(raw) {
  if (!Array.isArray(raw)) return [];
  const items = [];
  for (const entry of raw.slice(-15)) {
    if (!entry || typeof entry !== "object") continue;
    items.push({
      event: cleanStr(entry.event || entry.event_type, 64) || "event",
      target: cleanStr(entry.target || entry.target_id, 96),
      category: cleanStr(entry.category, 48),
      path: cleanStr(entry.path || entry.page_path, 120),
      at: cleanStr(entry.at, 40),
    });
  }
  return items;
}

export async function ensureUserDiagnosticsSchema(db = pool) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS user_issue_groups (
      id SERIAL PRIMARY KEY,
      fingerprint VARCHAR(64) UNIQUE NOT NULL,
      issue_kind VARCHAR(32) NOT NULL,
      title VARCHAR(240) NOT NULL,
      sample_stack TEXT,
      sample_route VARCHAR(255),
      sample_component VARCHAR(120),
      sample_device VARCHAR(120),
      sample_metadata JSONB DEFAULT '{}'::jsonb,
      occurrence_count INTEGER DEFAULT 1,
      affected_actors_count INTEGER DEFAULT 1,
      status VARCHAR(24) DEFAULT 'open',
      first_seen_at TIMESTAMPTZ DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ DEFAULT NOW(),
      last_alerted_at TIMESTAMPTZ,
      resolved_at TIMESTAMPTZ
    );

    CREATE INDEX IF NOT EXISTS idx_issue_groups_status_last
      ON user_issue_groups (status, last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_issue_groups_last_seen
      ON user_issue_groups (last_seen_at DESC);
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_issue_actors (
      group_id INTEGER NOT NULL REFERENCES user_issue_groups(id) ON DELETE CASCADE,
      actor_key VARCHAR(96) NOT NULL,
      first_seen_at TIMESTAMPTZ DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (group_id, actor_key)
    );
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_feedback_tickets (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      viewer_id VARCHAR(96),
      username VARCHAR(80),
      contact_email VARCHAR(160),
      category VARCHAR(48) NOT NULL DEFAULT 'other',
      summary VARCHAR(180),
      message TEXT NOT NULL,
      page_path VARCHAR(255),
      breadcrumbs JSONB DEFAULT '[]'::jsonb,
      client_context JSONB DEFAULT '{}'::jsonb,
      country_code VARCHAR(16),
      device_type VARCHAR(32),
      os VARCHAR(48),
      browser VARCHAR(48),
      status VARCHAR(24) DEFAULT 'open',
      admin_note TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      resolved_at TIMESTAMPTZ
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_tickets_status_created
      ON user_feedback_tickets (status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_feedback_tickets_user_created
      ON user_feedback_tickets (user_id, created_at DESC)
      WHERE user_id IS NOT NULL;

    ALTER TABLE user_feedback_tickets ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ;
    ALTER TABLE user_feedback_tickets ADD COLUMN IF NOT EXISTS reply_channel VARCHAR(24);
  `);
}

async function getAdminRecipients(db = pool) {
  const now = Date.now();
  if (now - adminRecipientsCache.ts < 5 * 60_000 && adminRecipientsCache.admins.length > 0) {
    return adminRecipientsCache.admins;
  }
  try {
    const res = await db.query(
      `SELECT id, username, email, email_verified, telegram_user_id
       FROM app_users
       WHERE role = 'admin'
       ORDER BY id ASC
       LIMIT 10`
    );
    adminRecipientsCache = { ts: now, admins: res.rows || [] };
    return adminRecipientsCache.admins;
  } catch (err) {
    console.warn("[Diagnostics] Failed to fetch admin recipients:", err.message);
    return adminRecipientsCache.admins || [];
  }
}

export async function dispatchAdminAlert({
  dedupKey,
  title,
  summaryText,
  detailsLines = [],
  severity = "warning",
  entityId = null,
  skipCooldown = false,
}) {
  try {
    const now = Date.now();
    if (!skipCooldown && dedupKey) {
      const prevTs = alertCooldownMap.get(dedupKey) || 0;
      if (now - prevTs < ALERT_COOLDOWN_MS) {
        return { skipped: true, reason: "cooldown" };
      }
      if (alertCooldownMap.size > 500) alertCooldownMap.clear();
      alertCooldownMap.set(dedupKey, now);
    }

    const admins = await getAdminRecipients(pool);
    const results = { in_app: 0, telegram: 0 };

    // 1. In-app notification for all admin accounts (AdminDashboard / Notifications)
    await Promise.all(
      admins.map(async (adm) => {
        const sent = await createNotification(pool, {
          userId: adm.id,
          type: "system_alert",
          title: cleanStr(title, 180) || "Platform Diagnostic Alert",
          body: cleanStr(summaryText, 380) || "",
          entityId: entityId ? String(entityId) : null,
        });
        if (sent) results.in_app += 1;
      })
    );

    // 2. Telegram Bot alert (ADMIN_TELEGRAM_CHAT_ID or linked admin telegram_user_id)
    if (TELEGRAM_API) {
      const chatIds = new Set();
      if (process.env.ADMIN_TELEGRAM_CHAT_ID) {
        for (const cid of String(process.env.ADMIN_TELEGRAM_CHAT_ID).split(",")) {
          const cleanCid = cid.trim();
          if (cleanCid) chatIds.add(cleanCid);
        }
      }
      for (const adm of admins) {
        if (adm.telegram_user_id) chatIds.add(String(adm.telegram_user_id));
      }

      if (chatIds.size > 0) {
        const appUrl = (process.env.FRONTEND_URL || "https://naijahomemade.com").replace(/\/+$/, "");
        const sevPrefix = severity === "critical" ? "🚨" : "⚠️";
        const tgLines = [
          `${sevPrefix} <b>${escapeHtml(title)}</b>`,
          summaryText ? escapeHtml(summaryText) : null,
          ...detailsLines.slice(0, 6).map((l) => `• ${escapeHtml(l)}`),
          `<a href="${escapeHtml(appUrl)}/?tab=admin&amp;adminTab=support">Open Issues &amp; Support</a>`,
        ].filter(Boolean);

        for (const chatId of chatIds) {
          try {
            await axios.post(
              `${TELEGRAM_API}/sendMessage`,
              {
                chat_id: chatId,
                text: tgLines.join("\n").slice(0, 3900),
                parse_mode: "HTML",
                disable_web_page_preview: true,
              },
              { timeout: 6000 }
            );
            results.telegram += 1;
          } catch (tgErr) {
            console.warn("[Diagnostics] Telegram alert skipped:", tgErr.response?.data?.description || tgErr.message);
          }
        }
      }
    }

    return { skipped: false, results };
  } catch (err) {
    console.warn("[Diagnostics] dispatchAdminAlert error:", err.message);
    return { skipped: false, error: err.message };
  }
}

export async function getDiagnosticsDigestSnapshot(hours = 168) {
  const safeHours = Math.max(1, Math.min(24 * 90, Math.round(Number(hours) || 168)));
  const [countsRes, qoeRes, devicesRes, topIssuesRes, recentTicketsRes] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM user_issue_groups WHERE status = 'open') AS open_issues,
         (SELECT COUNT(*)::int FROM user_feedback_tickets WHERE status IN ('open', 'in_progress')) AS open_tickets`
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE event_type IN ('video_play', 'story_open'))::int AS total_plays,
         COUNT(*) FILTER (WHERE event_type = 'playback_error')::int AS playback_errors,
         COUNT(*) FILTER (WHERE event_type = 'playback_stall')::int AS playback_stalls,
         COUNT(*) FILTER (WHERE event_type IN ('js_error', 'promise_error', 'react_crash'))::int AS client_crashes,
         COUNT(*) FILTER (WHERE event_type IN ('api_error', 'upload_error'))::int AS api_upload_errors,
         ROUND(COALESCE(AVG(value_num) FILTER (WHERE event_type = 'playback_ttff' AND value_num > 0 AND value_num < 30000), 0))::int AS avg_ttff_ms
       FROM user_activity_events
       WHERE created_at >= NOW() - make_interval(hours => $1::int)`,
      [safeHours]
    ),
    pool.query(
      `SELECT
         COALESCE(NULLIF(device_type, ''), 'Unknown') AS device_type,
         COUNT(*) FILTER (WHERE event_type IN ('video_play', 'story_open'))::int AS plays,
         COUNT(*) FILTER (WHERE event_type = 'playback_error')::int AS errors,
         COUNT(*) FILTER (WHERE event_type = 'playback_stall')::int AS stalls
       FROM user_activity_events
       WHERE created_at >= NOW() - make_interval(hours => $1::int)
         AND event_type IN ('video_play', 'story_open', 'playback_error', 'playback_stall')
       GROUP BY 1
       ORDER BY (COUNT(*) FILTER (WHERE event_type IN ('playback_error', 'playback_stall'))) DESC, plays DESC
       LIMIT 6`,
      [safeHours]
    ),
    pool.query(
      `SELECT id, issue_kind, title, sample_component, sample_route, sample_device,
              occurrence_count, affected_actors_count, last_seen_at
       FROM user_issue_groups
       WHERE status = 'open'
         AND last_seen_at >= NOW() - make_interval(hours => $1::int)
       ORDER BY affected_actors_count DESC, occurrence_count DESC
       LIMIT 8`,
      [safeHours]
    ),
    pool.query(
      `SELECT id, category, status, summary,
              LEFT(message, 180) AS message_preview,
              device_type, os, browser, page_path, created_at
       FROM user_feedback_tickets
       WHERE created_at >= NOW() - make_interval(hours => $1::int)
          OR status IN ('open', 'in_progress')
       ORDER BY (status IN ('open', 'in_progress')) DESC, created_at DESC
       LIMIT 10`,
      [safeHours]
    ),
  ]);

  const qoe = qoeRes.rows[0] || {};
  const plays = Number(qoe.total_plays || 0);
  const playErrs = Number(qoe.playback_errors || 0);
  const playbackErrorRatePct = plays > 0 ? Number(((playErrs / plays) * 100).toFixed(2)) : 0;

  return {
    counts: countsRes.rows[0] || { open_issues: 0, open_tickets: 0 },
    playback_qoe: {
      ...qoe,
      playback_error_rate_pct: playbackErrorRatePct,
      by_device: devicesRes.rows,
    },
    top_open_issues: topIssuesRes.rows,
    recent_tickets: recentTicketsRes.rows,
  };
}

export async function recordIssueEventsBatch({
  events = [],
  userId = null,
  viewerId = null,
  ipAddress = null,
  deviceSummary = "",
}) {
  if (!Array.isArray(events) || events.length === 0) return;

  const actorKey = userId
    ? `u:${userId}`
    : viewerId
      ? `v:${String(viewerId).slice(0, 80)}`
      : ipAddress
        ? `ip:${crypto.createHash("sha256").update(String(ipAddress)).digest("hex").slice(0, 24)}`
        : "anon";

  const handledFingerprints = new Set();

  for (const ev of events) {
    try {
      const kind = cleanStr(ev.event_type, 32)?.toLowerCase();
      if (!kind || !ISSUE_EVENT_KINDS.has(kind)) continue;

      const meta = ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {};
      const title =
        cleanStr(meta.message || meta.reason || ev.target_id || `${kind} detected`, 240) ||
        kind;
      const component = cleanStr(meta.component || ev.target_type || kind, 120);
      const route = cleanStr(ev.page_path || meta.route || "/", 255);
      const stack = cleanMultiline(meta.stack || meta.detail || null, 1800);
      const cleanMeta = sanitizeContextObject(meta, 12, 220);

      const fingerprint = computeIssueFingerprint({
        issueKind: kind,
        title,
        component,
        pagePath: route,
      });

      // Avoid double DB contention inside the same incoming batch
      if (handledFingerprints.has(fingerprint)) continue;
      handledFingerprints.add(fingerprint);

      const upsertRes = await pool.query(
        `INSERT INTO user_issue_groups
           (fingerprint, issue_kind, title, sample_stack, sample_route, sample_component, sample_device, sample_metadata, occurrence_count, affected_actors_count, status, first_seen_at, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 1, 1, 'open', NOW(), NOW())
         ON CONFLICT (fingerprint) DO UPDATE SET
           occurrence_count = user_issue_groups.occurrence_count + 1,
           last_seen_at = NOW(),
           status = CASE WHEN user_issue_groups.status = 'resolved' THEN 'open' ELSE user_issue_groups.status END,
           sample_stack = COALESCE(NULLIF(EXCLUDED.sample_stack, ''), user_issue_groups.sample_stack),
           sample_route = COALESCE(NULLIF(EXCLUDED.sample_route, ''), user_issue_groups.sample_route),
           sample_device = COALESCE(NULLIF(EXCLUDED.sample_device, ''), user_issue_groups.sample_device),
           sample_metadata = CASE WHEN EXCLUDED.sample_metadata <> '{}'::jsonb THEN EXCLUDED.sample_metadata ELSE user_issue_groups.sample_metadata END
         RETURNING id, issue_kind, title, occurrence_count, affected_actors_count, status, last_alerted_at`,
        [
          fingerprint,
          kind,
          title,
          stack,
          route,
          component,
          cleanStr(deviceSummary, 120),
          JSON.stringify(cleanMeta),
        ]
      );

      const group = upsertRes.rows[0];
      if (!group) continue;

      const actorRes = await pool.query(
        `INSERT INTO user_issue_actors (group_id, actor_key, first_seen_at, last_seen_at)
         VALUES ($1, $2, NOW(), NOW())
         ON CONFLICT (group_id, actor_key) DO UPDATE SET last_seen_at = NOW()
         RETURNING (xmax = 0) AS inserted_new`,
        [group.id, actorKey]
      );

      let uniqueActors = Number(group.affected_actors_count || 1);
      if (actorRes.rows[0]?.inserted_new && Number(group.occurrence_count || 1) > 1) {
        const countUpd = await pool.query(
          `UPDATE user_issue_groups
           SET affected_actors_count = (SELECT COUNT(*)::int FROM user_issue_actors WHERE group_id = $1)
           WHERE id = $1
           RETURNING affected_actors_count`,
          [group.id]
        );
        uniqueActors = Number(countUpd.rows[0]?.affected_actors_count || uniqueActors);
      }

      // Spike / Crash Alert evaluation (non-ignored groups)
      if (group.status === "open") {
        const lastAlertTs = group.last_alerted_at ? new Date(group.last_alerted_at).getTime() : 0;
        const cooldownExpired = !lastAlertTs || Date.now() - lastAlertTs >= ALERT_COOLDOWN_MS;
        const isHardCrash = kind === "react_crash";
        const isSpike = uniqueActors >= 3 || Number(group.occurrence_count || 0) >= 5;

        if (cooldownExpired && (isHardCrash || isSpike)) {
          await pool.query("UPDATE user_issue_groups SET last_alerted_at = NOW() WHERE id = $1", [group.id]);
          void dispatchAdminAlert({
            dedupKey: `issue:${fingerprint}`,
            severity: isHardCrash || uniqueActors >= 5 ? "critical" : "warning",
            title: isHardCrash ? `React Crash: ${title}` : `Error Spike (${kind}): ${title}`,
            summaryText: `${uniqueActors} affected user(s), ${group.occurrence_count} total hit(s).`,
            detailsLines: [
              `Kind: ${kind}`,
              route ? `Route: ${route}` : null,
              component ? `Component: ${component}` : null,
              deviceSummary ? `Device: ${deviceSummary}` : null,
            ],
            entityId: `issue-${group.id}`,
          });
        }
      }
    } catch (err) {
      console.warn("[Diagnostics] recordIssueEventsBatch warning:", err.message);
    }
  }
}

const feedbackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many feedback submissions. Please try again in a few minutes." },
});

export function attachDiagnosticsPublicRoutes(router) {
  router.post("/support/feedback", feedbackLimiter, async (req, res) => {
    try {
      const identity = resolveViewerIdentity(req, JWT_SECRET);
      const userId = identity.userId || null;
      const viewerId = identity.viewerId || cleanStr(req.body?.viewer_id, 96) || null;

      const rawCategory = String(req.body?.category || "other").trim().toLowerCase();
      const category = FEEDBACK_CATEGORIES.has(rawCategory) ? rawCategory : "other";
      const message = cleanMultiline(req.body?.message, 2000);

      if (!message || message.length < 4) {
        return res.status(400).json({ error: "Please write at least a brief note describing what happened." });
      }

      let username = null;
      let accountEmail = null;
      if (userId) {
        const uRes = await pool.query(
          "SELECT username, email FROM app_users WHERE id = $1 LIMIT 1",
          [userId]
        );
        if (uRes.rows[0]) {
          username = uRes.rows[0].username || null;
          accountEmail = uRes.rows[0].email || null;
        }
      }

      const rawEmail = cleanStr(req.body?.contact_email, 160);
      const contactEmail =
        rawEmail && rawEmail.includes("@")
          ? rawEmail
          : accountEmail && !accountEmail.endsWith("@internal.naijahomemade.com")
            ? accountEmail
            : null;

      const summary = cleanStr(req.body?.summary, 180) || `${CATEGORY_LABELS[category] || "Feedback"} report`;
      const pagePath = cleanStr(req.body?.page_path || "/", 255);
      const breadcrumbs = sanitizeBreadcrumbs(req.body?.breadcrumbs);
      const clientContext = sanitizeContextObject(req.body?.client_context, 20, 240);

      const client = extractClientInfo(req);
      const countryCode = cleanStr(client.countryCode, 16);
      const deviceType = cleanStr(client.deviceType, 32);
      const os = cleanStr(client.os, 48);
      const browser = cleanStr(client.browser, 48);

      const insertRes = await pool.query(
        `INSERT INTO user_feedback_tickets
           (user_id, viewer_id, username, contact_email, category, summary, message, page_path, breadcrumbs, client_context, country_code, device_type, os, browser, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, $14, 'open')
         RETURNING id, category, summary, status, created_at`,
        [
          userId,
          viewerId,
          username,
          contactEmail,
          category,
          summary,
          message,
          pagePath,
          JSON.stringify(breadcrumbs),
          JSON.stringify(clientContext),
          countryCode,
          deviceType,
          os,
          browser,
        ]
      );

      const ticket = insertRes.rows[0];
      const actorLabel = username ? `@${username}` : contactEmail || "Guest viewer";

      void dispatchAdminAlert({
        dedupKey: `ticket:${ticket.id}`,
        skipCooldown: true,
        severity: ["payment", "kyc", "account"].includes(category) ? "critical" : "warning",
        title: `New Bug Report (${CATEGORY_LABELS[category] || category})`,
        summaryText: `"${cleanStr(message, 220)}"`,
        detailsLines: [
          `From: ${actorLabel}`,
          contactEmail ? `Reply Email: ${contactEmail}` : null,
          `Device: ${[deviceType, os, browser, countryCode].filter(Boolean).join(" · ") || "Unknown"}`,
          `Page: ${pagePath || "/"}`,
          breadcrumbs.length > 0
            ? `Last Actions: ${breadcrumbs.slice(-4).map((b) => b.event).join(" -> ")}`
            : null,
        ],
        entityId: `ticket-${ticket.id}`,
      });

      return res.json({ success: true, ticket });
    } catch (err) {
      console.error("[Diagnostics] Feedback submit error:", err);
      return res.status(500).json({ error: "Could not save your feedback right now. Please try again." });
    }
  });
}

export function attachDiagnosticsAdminRoutes(router) {
  router.get("/diagnostics", async (req, res) => {
    try {
      const rawStatus = String(req.query.status || "open").trim().toLowerCase();
      const statusFilter = ["open", "in_progress", "resolved", "ignored", "all"].includes(rawStatus)
        ? rawStatus
        : "open";
      const hours = Math.max(1, Math.min(24 * 90, Math.round(Number(req.query.hours) || 168)));
      const search = cleanStr(req.query.search, 120);
      const category = cleanStr(req.query.category, 48)?.toLowerCase() || "";
      const issueKind = cleanStr(req.query.issue_kind, 32)?.toLowerCase() || "";

      const issueClauses = ["last_seen_at >= NOW() - make_interval(hours => $1::int)"];
      const issueParams = [hours];
      if (statusFilter !== "all" && statusFilter !== "in_progress") {
        issueParams.push(statusFilter);
        issueClauses.push(`status = $${issueParams.length}`);
      } else if (statusFilter === "in_progress") {
        issueClauses.push("FALSE");
      }
      if (issueKind && ISSUE_EVENT_KINDS.has(issueKind)) {
        issueParams.push(issueKind);
        issueClauses.push(`issue_kind = $${issueParams.length}`);
      }
      if (search) {
        issueParams.push(`%${search}%`);
        issueClauses.push(`(title ILIKE $${issueParams.length} OR sample_route ILIKE $${issueParams.length} OR sample_component ILIKE $${issueParams.length})`);
      }
      const issueWhere = issueClauses.join(" AND ");

      const ticketClauses = [];
      const ticketParams = [];
      if (statusFilter === "open") {
        ticketClauses.push("t.status IN ('open', 'in_progress')");
      } else if (statusFilter === "ignored") {
        ticketClauses.push("FALSE");
      } else if (statusFilter !== "all") {
        ticketParams.push(statusFilter);
        ticketClauses.push(`t.status = $${ticketParams.length}`);
      }
      if (category && FEEDBACK_CATEGORIES.has(category)) {
        ticketParams.push(category);
        ticketClauses.push(`t.category = $${ticketParams.length}`);
      }
      if (search) {
        ticketParams.push(`%${search}%`);
        ticketClauses.push(`(t.message ILIKE $${ticketParams.length} OR t.summary ILIKE $${ticketParams.length} OR COALESCE(t.username, au.username, '') ILIKE $${ticketParams.length} OR COALESCE(t.contact_email, '') ILIKE $${ticketParams.length} OR COALESCE(t.page_path, '') ILIKE $${ticketParams.length})`);
      }
      const ticketWhere = ticketClauses.length ? ticketClauses.join(" AND ") : "TRUE";

      const [issuesRes, ticketsRes, qoeSummaryRes, qoeDevicesRes, openCountsRes, admins, botUsername] = await Promise.all([
        pool.query(
          `SELECT id, fingerprint, issue_kind, title, sample_stack, sample_route, sample_component, sample_device,
                  sample_metadata, occurrence_count, affected_actors_count, status, first_seen_at, last_seen_at, resolved_at
           FROM user_issue_groups
           WHERE ${issueWhere}
           ORDER BY (status = 'open') DESC, affected_actors_count DESC, last_seen_at DESC
           LIMIT 75`,
          issueParams
        ),
        pool.query(
          `SELECT t.*,
                  COALESCE(t.username, au.username) AS resolved_username,
                  au.avatar_url
           FROM user_feedback_tickets t
           LEFT JOIN app_users au ON au.id = t.user_id
           WHERE ${ticketWhere}
           ORDER BY (t.status = 'open') DESC, (t.status = 'in_progress') DESC, t.created_at DESC
           LIMIT 75`,
          ticketParams
        ),
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE event_type IN ('video_play', 'story_open'))::int AS total_plays,
             COUNT(*) FILTER (WHERE event_type = 'playback_error')::int AS playback_errors,
             COUNT(*) FILTER (WHERE event_type = 'playback_stall')::int AS playback_stalls,
             COUNT(*) FILTER (WHERE event_type IN ('js_error', 'promise_error', 'react_crash'))::int AS client_crashes,
             COUNT(*) FILTER (WHERE event_type IN ('api_error', 'upload_error'))::int AS api_upload_errors,
             ROUND(COALESCE(AVG(value_num) FILTER (WHERE event_type = 'playback_ttff' AND value_num > 0 AND value_num < 30000), 0))::int AS avg_ttff_ms
           FROM user_activity_events
           WHERE created_at >= NOW() - make_interval(hours => $1::int)`,
          [hours]
        ),
        pool.query(
          `SELECT
             COALESCE(NULLIF(device_type, ''), 'Unknown') AS device_type,
             COUNT(*) FILTER (WHERE event_type IN ('video_play', 'story_open'))::int AS plays,
             COUNT(*) FILTER (WHERE event_type = 'playback_error')::int AS errors,
             COUNT(*) FILTER (WHERE event_type = 'playback_stall')::int AS stalls
           FROM user_activity_events
           WHERE created_at >= NOW() - make_interval(hours => $1::int)
             AND event_type IN ('video_play', 'story_open', 'playback_error', 'playback_stall')
           GROUP BY 1
           ORDER BY (COUNT(*) FILTER (WHERE event_type IN ('playback_error', 'playback_stall'))) DESC, plays DESC
           LIMIT 8`,
          [hours]
        ),
        pool.query(
          `SELECT
             (SELECT COUNT(*)::int FROM user_issue_groups WHERE status = 'open') AS open_issues,
             (SELECT COUNT(*)::int FROM user_feedback_tickets WHERE status IN ('open', 'in_progress')) AS open_tickets`
        ),
        getAdminRecipients(pool),
        getTelegramBotUsername(),
      ]);

      const qoe = qoeSummaryRes.rows[0] || {};
      const plays = Number(qoe.total_plays || 0);
      const playErrs = Number(qoe.playback_errors || 0);
      const playbackErrorRate = plays > 0 ? Number(((playErrs / plays) * 100).toFixed(2)) : 0;

      const myAdmin = admins.find((a) => Number(a.id) === Number(req.user?.id));
      const adminTgCount = admins.filter((a) => Boolean(a.telegram_user_id)).length + (process.env.ADMIN_TELEGRAM_CHAT_ID ? 1 : 0);

      return res.json({
        issues: issuesRes.rows,
        tickets: ticketsRes.rows,
        counts: openCountsRes.rows[0] || { open_issues: 0, open_tickets: 0 },
        playback_qoe: {
          ...qoe,
          playback_error_rate_pct: playbackErrorRate,
          by_device: qoeDevicesRes.rows,
        },
        alert_channels: {
          dashboard_active: true,
          telegram_active: Boolean(BOT_TOKEN && adminTgCount > 0),
          telegram_recipients: adminTgCount,
          telegram_bot_username: botUsername || "",
          current_admin_tg_id: myAdmin?.telegram_user_id ? String(myAdmin.telegram_user_id) : "",
          env_tg_configured: Boolean(process.env.ADMIN_TELEGRAM_CHAT_ID),
        },
      });
    } catch (err) {
      console.error("[Diagnostics] Admin diagnostics error:", err);
      return res.status(500).json({ error: "Failed to load diagnostics overview" });
    }
  });

  router.patch("/issues/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "Invalid issue ID" });
      }
      const nextStatus = ["open", "resolved", "ignored"].includes(String(req.body?.status))
        ? String(req.body.status)
        : "resolved";

      const upd = await pool.query(
        `UPDATE user_issue_groups
         SET status = $2::varchar,
             resolved_at = CASE WHEN $2::varchar = 'resolved' THEN NOW() ELSE NULL END
         WHERE id = $1
         RETURNING *`,
        [id, nextStatus]
      );
      if (upd.rows.length === 0) return res.status(404).json({ error: "Issue group not found" });
      return res.json({ success: true, issue: upd.rows[0] });
    } catch (err) {
      console.error("[Diagnostics] Update issue error:", err);
      return res.status(500).json({ error: "Failed to update issue status" });
    }
  });

  router.patch("/tickets/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "Invalid ticket ID" });
      }
      const nextStatus = ["open", "in_progress", "resolved"].includes(String(req.body?.status))
        ? String(req.body.status)
        : "resolved";
      const adminNote = req.body?.admin_note !== undefined ? cleanMultiline(req.body.admin_note, 1000) : undefined;
      const explicitReply = req.body?.reply_message !== undefined ? cleanMultiline(req.body.reply_message, 1500) : undefined;
      const rawChannel = String(req.body?.reply_channel || (req.body?.notify_user ? "in_app" : "none")).toLowerCase();
      const replyChannel = ["in_app", "dm", "email", "none"].includes(rawChannel) ? rawChannel : "none";

      const noteToSave = explicitReply || adminNote;
      const upd = await pool.query(
        `UPDATE user_feedback_tickets
         SET status = $2::varchar,
             admin_note = COALESCE($3::text, admin_note),
             updated_at = NOW(),
             resolved_at = CASE WHEN $2::varchar = 'resolved' THEN NOW() ELSE NULL END
         WHERE id = $1
         RETURNING *`,
        [id, nextStatus, noteToSave === undefined ? null : noteToSave]
      );

      if (upd.rows.length === 0) return res.status(404).json({ error: "Ticket not found" });
      let ticket = upd.rows[0];
      let deliveredChannel = null;

      const replyMsg =
        cleanMultiline(explicitReply || adminNote, 1200) ||
        (nextStatus === "resolved"
          ? "Thanks for reporting this issue — we have investigated and deployed a fix."
          : "Thanks for reaching out — we are looking into your report.");

      if (replyChannel === "dm" && ticket.user_id) {
        const senderId = Number(req.user?.id || 0);
        if (senderId > 0 && senderId !== Number(ticket.user_id)) {
          await pool.query(
            `INSERT INTO direct_messages (sender_id, recipient_id, body, is_read)
             VALUES ($1, $2, $3, FALSE)`,
            [senderId, Number(ticket.user_id), replyMsg.slice(0, 1900)]
          );
          deliveredChannel = "dm";
        }
        await createNotification(pool, {
          userId: ticket.user_id,
          actorId: senderId || null,
          type: "feedback_update",
          title: nextStatus === "resolved" ? "Support resolved your report" : "New reply from support",
          body: cleanStr(replyMsg, 360),
          entityId: `ticket-${ticket.id}`,
        });
        if (!deliveredChannel) deliveredChannel = "in_app";
      } else if (replyChannel === "in_app" && ticket.user_id) {
        await createNotification(pool, {
          userId: ticket.user_id,
          actorId: req.user?.id || null,
          type: "feedback_update",
          title: nextStatus === "resolved" ? "Update on your bug report" : "We received your feedback",
          body: cleanStr(replyMsg, 360),
          entityId: `ticket-${ticket.id}`,
        });
        deliveredChannel = "in_app";
      } else if (replyChannel === "email" && ticket.contact_email && isMailerConfigured()) {
        const appUrl = (process.env.FRONTEND_URL || "https://naijahomemade.com").replace(/\/+$/, "");
        const mailHtml = `
          <div style="font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;background:#0a0b0d;color:#f4f4f5;padding:24px;border-radius:12px;max-width:540px;">
            <h2 style="margin:0 0 10px 0;font-size:18px;color:#ffffff;">Update on your feedback</h2>
            <p style="margin:0 0 14px 0;font-size:14px;line-height:1.55;color:#e5e7eb;white-space:pre-line;">${escapeHtml(replyMsg)}</p>
            <div style="background:#111215;padding:12px 14px;border-radius:10px;margin-bottom:16px;font-size:12.5px;color:#9ca3af;">
              <strong style="color:#d1d5db;">Your original report:</strong><br/>
              ${escapeHtml(cleanStr(ticket.message, 260))}
            </div>
            <a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#f3f4f6;color:#0a0b0d;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:13px;font-weight:700;">
              Return to App
            </a>
          </div>
        `;
        const mailRes = await sendHtmlEmail(
          ticket.contact_email,
          `Update on your ${CATEGORY_LABELS[ticket.category] || "support"} report`,
          mailHtml,
          `${replyMsg}\n\nYour original report:\n${ticket.message}\n\n${appUrl}`
        );
        if (mailRes.success) deliveredChannel = "email";
      }

      if (deliveredChannel) {
        const markReply = await pool.query(
          `UPDATE user_feedback_tickets SET replied_at = NOW(), reply_channel = $2 WHERE id = $1 RETURNING *`,
          [id, deliveredChannel]
        );
        if (markReply.rows[0]) ticket = markReply.rows[0];
      }

      return res.json({ success: true, ticket, delivered_channel: deliveredChannel });
    } catch (err) {
      console.error("[Diagnostics] Update ticket error:", err);
      return res.status(500).json({ error: "Failed to update feedback ticket" });
    }
  });

  router.post("/telegram-config", async (req, res) => {
    try {
      const adminId = Number(req.user?.id || 0);
      if (!Number.isInteger(adminId) || adminId <= 0) {
        return res.status(400).json({ error: "Invalid admin session" });
      }
      const rawChatId = String(req.body?.telegram_chat_id || "").trim();
      if (!rawChatId) {
        await pool.query("UPDATE app_users SET telegram_user_id = NULL WHERE id = $1", [adminId]);
        adminRecipientsCache = { ts: 0, admins: [] };
        return res.json({ success: true, cleared: true, telegram_chat_id: "" });
      }
      if (!/^-?\d{4,20}$/.test(rawChatId)) {
        return res.status(400).json({ error: "Enter a valid numeric Telegram Chat ID (e.g. from @userinfobot)." });
      }

      if (TELEGRAM_API) {
        const botUname = await getTelegramBotUsername();
        try {
          await axios.post(
            `${TELEGRAM_API}/sendMessage`,
            {
              chat_id: rawChatId,
              text: "✅ <b>NaijaHomemade Admin Alerts Connected</b>\nBug reports, error spikes, and daily UX briefings will now deliver here instead of email.",
              parse_mode: "HTML",
            },
            { timeout: 6000 }
          );
        } catch (tgErr) {
          const desc = tgErr.response?.data?.description || tgErr.message || "";
          return res.status(400).json({
            error: botUname
              ? `Telegram could not message chat ${rawChatId} (${desc}). Open @${botUname} in Telegram, tap Start first, then try again.`
              : `Telegram could not message chat ${rawChatId}: ${desc}`,
          });
        }
      }

      await pool.query("UPDATE app_users SET telegram_user_id = $2 WHERE id = $1", [adminId, Number(rawChatId)]);
      adminRecipientsCache = { ts: 0, admins: [] };
      return res.json({ success: true, telegram_chat_id: rawChatId });
    } catch (err) {
      console.error("[Diagnostics] Telegram config error:", err);
      return res.status(500).json({ error: "Failed to save Telegram alert chat ID" });
    }
  });

  router.post("/test-alert", async (req, res) => {
    try {
      const result = await dispatchAdminAlert({
        dedupKey: `test:${Date.now()}`,
        skipCooldown: true,
        severity: "warning",
        title: "Diagnostic Alert Test",
        summaryText: `Triggered manually from Admin Console by @${req.user?.username || "admin"}.`,
        detailsLines: [
          "Alerts fire automatically when users submit bug reports or multiple users hit the same crash.",
        ],
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      console.error("[Diagnostics] Test alert error:", err);
      return res.status(500).json({ error: "Failed to dispatch test alert" });
    }
  });
}
