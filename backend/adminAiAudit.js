import express from "express";
import axios from "axios";
import pool from "./db.js";
import {
  DEFAULT_ENGINE_URL,
  ensureBehaviorSchema,
  parseBehaviorWindow,
  buildRangePredicate,
  runExternalAiTelemetryAnalysis,
  isTelemetryTextRefusal,
  ADMIN_AI_MODEL_CATALOG,
  normalizePreferredAiModel,
} from "./behaviorAnalytics.js";
import { getAdminDownloadsData } from "./downloadTracker.js";
import { fetchEngagementAnalytics, ENGAGEMENT_SPECS } from "./adminEngagement.js";
import { getDiagnosticsDigestSnapshot } from "./userDiagnostics.js";
import { fetchCachedCryptoLimits } from "./controllers/crypto.js";
import { fetchCreatorMonetizationReconciliation } from "./creatorMonetizationAudit.js";
import { fetchAdminSeoOverview, runSitewideCrawlAudit } from "./adminSeo.js";

/**
 * Shared engine client config so admin routes and AI audits never duplicate env resolution.
 */
export function getEngineClientConfig() {
  const baseUrl = (process.env.PYTHON_SERVICE_URL || DEFAULT_ENGINE_URL).replace(/\/+$/, "");
  const apiKey = (process.env.WATERMARK_API_KEY || process.env.API_UPLOAD_KEY || "").trim();
  return { baseUrl, apiKey };
}

export const ADMIN_AI_DOMAINS = {
  engine_tasks: {
    key: "engine_tasks",
    label: "Engine Tasks & Automation",
    group: "Operations",
    defaultWindow: "24h",
  },
  cookies: {
    key: "cookies",
    label: "Session Cookies & Auth Fleet",
    group: "Operations",
    defaultWindow: "24h",
  },
  ai_ops: {
    key: "ai_ops",
    label: "AI Operations, Models & Spend",
    group: "Operations",
    defaultWindow: "7d",
  },
  seo: {
    key: "seo",
    label: "SEO, Indexing & Organic Growth",
    group: "Operations",
    defaultWindow: "7d",
  },
  overview: {
    key: "overview",
    label: "Platform Overview",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  stories: {
    key: "stories",
    label: "Stories & Views Telemetry",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  downloads: {
    key: "downloads",
    label: "Downloads Telemetry",
    group: "Telemetry",
    defaultWindow: "7d",
  },
  engagement_likes: {
    key: "engagement_likes",
    label: "Engagement: Video Likes",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  engagement_comments: {
    key: "engagement_comments",
    label: "Engagement: Comments",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  engagement_saves: {
    key: "engagement_saves",
    label: "Engagement: Bookmark Saves",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  engagement_follows: {
    key: "engagement_follows",
    label: "Engagement: Creator Follows",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  creators: {
    key: "creators",
    label: "Creators & CRM",
    group: "Operations",
    defaultWindow: "30d",
  },
  userbots: {
    key: "userbots",
    label: "Userbots & Organic Automation",
    group: "Operations",
    defaultWindow: "7d",
  },
  videos: {
    key: "videos",
    label: "Content Catalog",
    group: "Operations",
    defaultWindow: "30d",
  },
  users: {
    key: "users",
    label: "User Accounts",
    group: "Operations",
    defaultWindow: "30d",
  },
  transactions: {
    key: "transactions",
    label: "Revenue & Payments",
    group: "Finance & Trust",
    defaultWindow: "30d",
  },
  kyc: {
    key: "kyc",
    label: "Creator KYC Queue",
    group: "Finance & Trust",
    defaultWindow: "30d",
  },
  support: {
    key: "support",
    label: "Support & QoE Diagnostics",
    group: "Finance & Trust",
    defaultWindow: "7d",
  },
  moderation: {
    key: "moderation",
    label: "Content Moderation",
    group: "Finance & Trust",
    defaultWindow: "30d",
  },
};

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function pct(part, total) {
  if (!total || total <= 0) return 0;
  return Number(((toNum(part) / toNum(total)) * 100).toFixed(1));
}

function clampScore(val, fallback = 75) {
  const n = Math.round(toNum(val, fallback));
  return Math.max(0, Math.min(100, n));
}

function gradeForScore(score) {
  if (score >= 82) return "Healthy";
  if (score >= 62) return "Watch";
  return "Action Needed";
}

function cleanStr(val, maxLen = 300) {
  if (val == null) return "";
  if (typeof val === "object") {
    const tagParts = [val.severity, val.area].filter(Boolean).map((s) => String(s).trim());
    const prefix = tagParts.length ? `[${tagParts.join(" · ")}] ` : "";
    const body =
      val.finding ||
      val.detail ||
      val.summary ||
      val.description ||
      val.message ||
      val.issue ||
      val.title ||
      val.risk ||
      val.opportunity ||
      "";
    const evidence = val.evidence || val.impact || val.metric || "";
    const text = body
      ? `${prefix}${body}${evidence && !String(body).includes(String(evidence)) ? ` (${evidence})` : ""}`
      : Object.values(val)
          .filter((v) => v != null && typeof v !== "object")
          .join(" — ");
    return String(text).replace(/\s+/g, " ").trim().slice(0, maxLen);
  }
  return String(val).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function cleanStrArray(arr, maxItems = 6, maxLen = 280) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    const s = cleanStr(item, maxLen);
    if (s && !isTelemetryTextRefusal(s)) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeAuditQueryWindow(domainKey, rawQuery = {}) {
  const rawRange = String(rawQuery.timeRange || rawQuery.window || "").trim().toLowerCase();
  const mappedRange =
    rawRange === "today" || rawRange === "1d"
      ? "24h"
      : rawRange === "365d" || rawRange === "year"
        ? "1y"
        : rawRange === "14d"
          ? "30d"
          : rawRange || ADMIN_AI_DOMAINS[domainKey]?.defaultWindow || "30d";
  return parseBehaviorWindow({
    ...rawQuery,
    timeRange: mappedRange,
  });
}

function toDownloadTimeframe(win, rawQuery = {}) {
  if (win.preset === "custom") {
    return {
      timeframe: "custom",
      startDate: rawQuery.startDate || win.startAt || null,
      endDate: rawQuery.endDate || win.endAt || null,
    };
  }
  const map = {
    "24h": "today",
    daily: "today",
    "7d": "7d",
    weekly: "7d",
    "30d": "30d",
    monthly: "30d",
    "1y": "365d",
    yearly: "365d",
    "90d": "all",
    all: "all",
  };
  return { timeframe: map[win.preset] || "7d", startDate: null, endDate: null };
}

function windowHours(win, fallbackHours = 168) {
  if (!win?.startAt) return fallbackHours;
  const endMs = win.endAt ? new Date(win.endAt).getTime() : Date.now();
  const startMs = new Date(win.startAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return fallbackHours;
  return Math.max(1, Math.min(24 * 90, Math.round((endMs - startMs) / 3600000)));
}

function normalizeRecommendedActions(actions, fallbackActions) {
  if (!Array.isArray(actions) || actions.length === 0) return fallbackActions;
  const normalized = [];
  for (const item of actions) {
    if (!item || typeof item !== "object") continue;
    const action = cleanStr(item.action, 260);
    if (!action || isTelemetryTextRefusal(action)) continue;
    const prioRaw = cleanStr(item.priority || "MEDIUM", 16).toUpperCase();
    const priority = ["HIGH", "MEDIUM", "LOW"].includes(prioRaw) ? prioRaw : "MEDIUM";
    normalized.push({
      priority,
      area: cleanStr(item.area || "Operations", 40) || "Operations",
      action,
      expected_impact: cleanStr(item.expected_impact || item.impact || "", 200),
    });
    if (normalized.length >= 6) break;
  }
  return normalized.length ? normalized : fallbackActions;
}

function normalizeDomainAnalysis(aiAnalysis, fallback) {
  if (!aiAnalysis || typeof aiAnalysis !== "object") return fallback;
  const rawScore = aiAnalysis.health_score;
  const health_score =
    rawScore !== undefined && rawScore !== null && !Number.isNaN(Number(rawScore))
      ? clampScore(rawScore, fallback.health_score)
      : fallback.health_score;
  const gradeCandidate = cleanStr(aiAnalysis.health_grade, 30);
  const health_grade = ["Healthy", "Watch", "Action Needed"].includes(gradeCandidate)
    ? gradeCandidate
    : gradeForScore(health_score);

  const headline = cleanStr(aiAnalysis.headline, 240);
  const execSummary = cleanStr(aiAnalysis.executive_summary, 900);
  if (!headline || !execSummary || isTelemetryTextRefusal(headline) || isTelemetryTextRefusal(execSummary)) {
    return fallback;
  }

  const key_findings = cleanStrArray(aiAnalysis.key_findings, 6);
  const audit_findings = cleanStrArray(aiAnalysis.audit_findings, 6);
  const risks_and_bottlenecks = cleanStrArray(aiAnalysis.risks_and_bottlenecks, 5);
  const opportunities = cleanStrArray(aiAnalysis.opportunities, 5);

  return {
    health_score,
    health_grade,
    headline,
    executive_summary: execSummary,
    key_findings: key_findings.length ? key_findings : fallback.key_findings,
    audit_findings: audit_findings.length ? audit_findings : fallback.audit_findings,
    risks_and_bottlenecks: risks_and_bottlenecks.length
      ? risks_and_bottlenecks
      : fallback.risks_and_bottlenecks,
    opportunities: opportunities.length ? opportunities : fallback.opportunities,
    recommended_actions: normalizeRecommendedActions(
      aiAnalysis.recommended_actions,
      fallback.recommended_actions
    ),
    confidence_note: cleanStr(aiAnalysis.confidence_note, 220) || fallback.confidence_note,
  };
}

async function fetchEngineTasksSnapshot() {
  const { baseUrl, apiKey } = getEngineClientConfig();
  if (!apiKey) {
    throw new Error("Engine API key is not configured on backend.");
  }
  const resp = await axios.get(`${baseUrl}/api/admin-tasks/overview`, {
    headers: {
      "Content-Type": "application/json",
      "X-Watermark-Key": apiKey,
    },
    timeout: 20000,
  });
  return resp.data || {};
}

// ============================================================================
// DOMAIN COLLECTORS + DETERMINISTIC QUANTITATIVE AUDIT BASELINES
// ============================================================================

async function collectEngineTasks(win) {
  let overview;
  try {
    overview = await fetchEngineTasksSnapshot();
  } catch (err) {
    const errMsg = cleanStr(err.response?.data?.detail || err.message, 200) || "Engine unreachable";
    const metrics = [
      { label: "Engine Service", value: "Unreachable", tone: "bad" },
      { label: "Health Score", value: "20 / 100", tone: "bad" },
    ];
    return {
      metrics,
      digest: { error: errMsg, window: win.label },
      fallback: {
        health_score: 20,
        health_grade: "Action Needed",
        headline: "Engine Automation Service Unreachable During Audit",
        executive_summary: `Failed to retrieve live telemetry from fastapi-twitter /api/admin-tasks/overview: ${errMsg}. Automation forwarding, story generation, and API monitoring visibility are degraded.`,
        key_findings: [`Engine overview endpoint error: ${errMsg}`],
        audit_findings: [
          "Live systemd status for telegram-forwarder and task states could not be verified.",
        ],
        risks_and_bottlenecks: [
          "Scheduled creator forwarders, story pipelines, and tracker checkpoints cannot be audited until API connectivity is restored.",
        ],
        opportunities: [
          "Restore fastapi-twitter connectivity on 94.72.109.109 and inspect journalctl logs.",
        ],
        recommended_actions: [
          {
            priority: "HIGH",
            area: "Engine",
            action: "Verify fastapi-twitter service and Nginx reverse proxy for engine.naijahomemade.com.",
            expected_impact: "Restores live engine control plane and AI audit telemetry.",
          },
        ],
        confidence_note: "Degraded sample — engine overview request failed.",
      },
    };
  }

  const service = overview.service || {};
  const summary = overview.summary || {};
  const tasks = Array.isArray(overview.tasks) ? overview.tasks : [];
  const recentErrors = Array.isArray(overview.recent_errors) ? overview.recent_errors : [];
  const activeState = String(service.ActiveState || "unknown").toLowerCase();
  const restarts = toNum(service.NRestarts);
  const totalTasks = toNum(summary.total_tasks, tasks.length);
  const errorCount = toNum(summary.error_count);
  const pausedCount = toNum(summary.paused_count);
  const overriddenCount = toNum(summary.overridden_count);
  const runs24h = toNum(summary.runs_24h_total);

  const overdueTasks = [];
  const errorTasks = [];
  const neverLoggedEnabled = [];
  const idle24hEnabled = [];
  const highRunTasks = [];
  const nowMs = Date.now();
  for (const t of tasks) {
    const tName = cleanStr(t.task_name || t.name || t.creator_username || t.id, 100) || "(unnamed-task)";
    const status = String(t.status || "").toLowerCase();
    const isPaused = Boolean(t.paused) || t.enabled === false || status === "paused";
    const enabled = !isPaused;
    const delaySec = toNum(t.delay_seconds || t.interval_seconds);
    const errMsg = cleanStr(
      t.last_error_message || t.last_error || t.error_message || (status === "error" ? t.last_message : ""),
      180
    );

    if (status === "error" || t.last_error_message || t.last_error) {
      errorTasks.push({
        task_name: tName,
        group: t.group || null,
        origin: t.origin,
        creator_username: t.creator_username || null,
        last_error_message: errMsg || "flagged in error state (check recent journal logs)",
        last_error_at: t.last_error_at || null,
        runs_24h: toNum(t.runs_24h),
        errors_recent: toNum(t.errors_recent),
      });
    }

    const lastRunMs = Date.parse(t.last_run_at || "") || 0;
    const lastLogMs = Date.parse(t.last_log_at || "") || 0;
    const lastSuccMs = Date.parse(t.last_success_at || "") || 0;
    const lastActivityMs = Math.max(lastRunMs, lastLogMs, lastSuccMs);
    let overdueMin = toNum(t.overdue_minutes);
    if (!overdueMin && enabled && delaySec >= 60 && lastActivityMs > 0) {
      const elapsedSec = (nowMs - lastActivityMs) / 1000;
      const thresholdSec = Math.max(delaySec * 1.5, delaySec + 900);
      if (elapsedSec > thresholdSec) {
        overdueMin = Math.round((elapsedSec - delaySec) / 60);
      }
    }
    if (enabled && overdueMin > 15) {
      overdueTasks.push({
        task_name: tName,
        group: t.group || null,
        origin: t.origin,
        overdue_minutes: Math.round(overdueMin),
        interval_seconds: delaySec,
        last_activity_at: new Date(lastActivityMs).toISOString(),
      });
    }
    if (enabled && !lastActivityMs) {
      neverLoggedEnabled.push(tName);
    } else if (enabled && toNum(t.runs_24h) === 0 && !lastRunMs) {
      idle24hEnabled.push(tName);
    }
    if (toNum(t.runs_24h) > 0) {
      highRunTasks.push({
        task_name: tName,
        origin: t.origin,
        runs_24h: toNum(t.runs_24h),
        status: t.status,
      });
    }
  }
  overdueTasks.sort((a, b) => b.overdue_minutes - a.overdue_minutes);
  highRunTasks.sort((a, b) => b.runs_24h - a.runs_24h);
  const neverRunEnabled = neverLoggedEnabled;

  let score = 96;
  if (activeState !== "active") score -= 45;
  if (errorCount > 0) score -= Math.min(35, errorCount * 9);
  if (overdueTasks.length > 0) score -= Math.min(20, overdueTasks.length * 4);
  if (recentErrors.length > 5) score -= 8;
  if (restarts > 3) score -= Math.min(12, restarts * 2);
  score = clampScore(score, 80);

  const metrics = [
    { label: "Service", value: activeState.toUpperCase(), tone: activeState === "active" ? "good" : "bad" },
    { label: "Total Tasks", value: totalTasks.toLocaleString(), tone: "neutral" },
    { label: "Runs (24h)", value: runs24h.toLocaleString(), tone: runs24h > 0 ? "good" : "warn" },
    { label: "Errors", value: errorCount.toLocaleString(), tone: errorCount === 0 ? "good" : "bad" },
    { label: "Overdue (>15m)", value: overdueTasks.length.toLocaleString(), tone: overdueTasks.length === 0 ? "good" : "warn" },
  ];

  const digest = {
    window: win.label,
    generated_at: overview.generated_at,
    service: {
      unit: service.unit || "telegram-forwarder",
      active_state: service.ActiveState,
      sub_state: service.SubState,
      main_pid: service.MainPID,
      n_restarts: restarts,
      uptime_hint: service.ActiveEnterTimestamp,
    },
    summary: {
      total_tasks: totalTasks,
      runs_24h_total: runs24h,
      error_count: errorCount,
      paused_count: pausedCount,
      overridden_count: overriddenCount,
      by_origin: summary.by_origin || {},
      by_status: summary.by_status || {},
    },
    destinations: overview.destinations || {},
    error_tasks: errorTasks.slice(0, 12),
    overdue_tasks: overdueTasks.slice(0, 12),
    never_logged_enabled_count: neverRunEnabled.length,
    never_logged_enabled_sample: neverRunEnabled.slice(0, 8),
    idle_24h_enabled_count: idle24hEnabled.length,
    idle_24h_enabled_sample: idle24hEnabled.slice(0, 8),
    top_active_tasks: highRunTasks.slice(0, 10),
    recent_errors: recentErrors.slice(0, 12).map((l) => cleanStr(l, 200)),
    last_engine_line: cleanStr(overview.last_engine_line, 200) || null,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline:
      errorCount > 0 || activeState !== "active"
        ? `Engine Alert: ${errorCount} Errored Tasks & ${overdueTasks.length} Overdue (${runs24h} 24h Runs)`
        : `Engine Healthy: ${totalTasks} Tasks Active With ${runs24h.toLocaleString()} Runs in 24h`,
    executive_summary: `telegram-forwarder state is ${activeState} (PID ${service.MainPID || "n/a"}, ${restarts} restarts) managing ${totalTasks} tasks across static, dynamic API forwarder, and userbot pools. Over the last 24 hours it recorded ${runs24h.toLocaleString()} runs, with ${errorCount} errored tasks, ${pausedCount} paused tasks, ${overriddenCount} runtime overrides, and ${overdueTasks.length} tasks overdue >15 minutes.`,
    key_findings: [
      `Systemd service telegram-forwarder is ${activeState} (${restarts} recorded restarts).`,
      `${totalTasks} total engine tasks executed ${runs24h.toLocaleString()} runs in 24h.`,
      `${pausedCount} tasks are manually paused and ${overriddenCount} have active runtime overrides.`,
    ],
    audit_findings: [
      errorTasks.length > 0
        ? `${errorTasks.length} task(s) report error state, topped by ${errorTasks.slice(0, 3).map((t) => `${t.task_name} (${t.last_error_message || "error"})`).join("; ")}.`
        : "Zero tasks currently flagged in error status.",
      overdueTasks.length > 0
        ? `${overdueTasks.length} enabled task(s) overdue >15m (worst: ${overdueTasks[0].task_name} at ${overdueTasks[0].overdue_minutes}m overdue).`
        : "All enabled scheduled tasks are running within their cadence SLA.",
      neverRunEnabled.length > 0
        ? `${neverRunEnabled.length} enabled task(s) have no recent log or run timestamp recorded yet.`
        : "Every enabled task has recorded execution telemetry.",
    ],
    risks_and_bottlenecks: [
      recentErrors.length > 0
        ? `${recentErrors.length} recent error log lines captured from journald require triage.`
        : "No recent stderr/error log bursts detected in engine journal stream.",
      overriddenCount > 5
        ? `${overriddenCount} manual config overrides diverge from code defaults.`
        : "Runtime task configuration closely matches canonical defaults.",
    ],
    opportunities: [
      "Review paused/zero-run dynamic forwarders to prune stale social handles and keep queue throughput tight.",
      "Monitor story & daily post cadence caps so CloudFlare R2 storage stays predictable.",
    ],
    recommended_actions: [
      ...(errorTasks.length > 0
        ? [
            {
              priority: "HIGH",
              area: "Engine",
              action: `Inspect and clear failing tasks: ${errorTasks.slice(0, 3).map((t) => t.task_name).join(", ")}.`,
              expected_impact: "Stops silent missed deliveries and reduces error retries.",
            },
          ]
        : []),
      ...(overdueTasks.length > 0
        ? [
            {
              priority: "MEDIUM",
              area: "Engine",
              action: `Check scheduler lag on overdue tasks starting with ${overdueTasks[0].task_name} (${overdueTasks[0].overdue_minutes}m behind).`,
              expected_impact: "Restores timely creator and pipeline scheduling.",
            },
          ]
        : []),
      {
        priority: "LOW",
        area: "Operations",
        action: "Audit paused and overridden tasks weekly to keep dynamic_api_forwarders.json aligned with active creator roster.",
        expected_impact: "Prevents stale overrides from masking unintended cadence drops.",
      },
    ],
    confidence_note: `Grounded in live engine snapshot covering ${totalTasks} tasks and ${recentErrors.length} recent log entries.`,
  };

  return { metrics, digest, fallback };
}

async function collectOverview(win, ctx) {
  const isBounded = Boolean(win.startAt || win.endAt);
  const [scopedData, qoeDigest, starsRes, totalsRes] = await Promise.all([
    isBounded && typeof ctx.fetchScopedOverviewData === "function"
      ? ctx.fetchScopedOverviewData({ ...win, isBounded: true })
      : ctx.fetchAdminStatsData(),
    getDiagnosticsDigestSnapshot(windowHours(win, 168)).catch(() => null),
    (async () => {
      const sp = [];
      const pred = buildRangePredicate("created_at", win, sp);
      const unlockPred = buildRangePredicate("created_at", win, [...sp]);
      const [lRes, uRes] = await Promise.all([
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE stars_delta > 0)::int AS minted_tx,
             COALESCE(SUM(stars_delta) FILTER (WHERE stars_delta > 0), 0)::bigint AS minted_stars,
             COALESCE(SUM(ABS(stars_delta)) FILTER (WHERE stars_delta < 0), 0)::bigint AS spent_stars
           FROM star_ledger
           WHERE ${pred.sql}`,
          pred.params
        ),
        pool.query(
          `SELECT COUNT(*)::int AS unlock_count, COALESCE(SUM(stars_paid), 0)::bigint AS unlock_stars
           FROM premium_video_unlocks
           WHERE ${unlockPred.sql}`,
          unlockPred.params
        ),
      ]);
      return { ledger: lRes.rows[0] || {}, unlocks: uRes.rows[0] || {} };
    })().catch(() => ({ ledger: {}, unlocks: {} })),
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_userbot, FALSE) = FALSE) AS all_time_users,
        (SELECT COUNT(*)::int FROM app_users u WHERE COALESCE(u.is_premium, FALSE) = TRUE OR EXISTS (SELECT 1 FROM creator_subscriptions cs WHERE cs.subscriber_id = u.id AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW()))) AS all_time_vip_users,
        (SELECT COUNT(*)::int FROM creator_subscriptions WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW())) AS active_subscriptions_total,
        (SELECT COUNT(*)::int FROM videos) AS all_time_videos
    `).catch(() => ({ rows: [{}] })),
  ]);

  const ov = scopedData.overview || {};
  const fin = scopedData.financials || {};
  const qoe = qoeDigest?.qoe || {};
  const qoeCounts = qoeDigest?.counts || {};
  const cum = totalsRes.rows[0] || {};

  const approvedUsd = toNum(fin.approved_usd ?? fin.usd_approved_revenue);
  const approvedNgn = toNum(fin.approved_ngn ?? fin.ngn_approved_revenue);
  const pendingUsd = toNum(fin.pending_crypto_usd);
  const pendingNgn = toNum(fin.pending_bank_ngn);
  const activeSubsTotal = toNum(cum.active_subscriptions_total, toNum(fin.active_subscriptions));
  const playbackErrRate = pct(qoe.playback_errors, Math.max(1, toNum(qoe.total_plays)));
  const pendingQueue = toNum(ov.pending_kyc) + toNum(ov.pending_reports) + toNum(qoeCounts.open_tickets);

  let score = 92;
  if (playbackErrRate > 3) score -= 18;
  else if (playbackErrRate > 1.2) score -= 8;
  if (toNum(qoe.client_crashes) > 25) score -= 10;
  if (toNum(ov.pending_kyc) > 10) score -= 8;
  if (toNum(ov.pending_reports) > 10) score -= 8;
  if (toNum(fin.pending_crypto_count) + toNum(fin.pending_bank_count) > 15) score -= 8;
  score = clampScore(score, 84);

  const metrics = [
    { label: "Approved USD", value: `$${approvedUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}`, tone: "good" },
    { label: "Approved NGN", value: `₦${Math.round(approvedNgn).toLocaleString()}`, tone: "good" },
    { label: "Active VIP Subs", value: activeSubsTotal.toLocaleString(), tone: activeSubsTotal > 0 ? "good" : "warn" },
    { label: "Playback Error %", value: `${playbackErrRate}%`, tone: playbackErrRate > 2 ? "bad" : "good" },
    { label: "Trust Backlog", value: pendingQueue.toLocaleString(), tone: pendingQueue > 15 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    cumulative_totals: {
      total_human_users: toNum(cum.all_time_users),
      vip_users: toNum(cum.all_time_vip_users),
      active_subscriptions_total: activeSubsTotal,
      total_videos_catalog: toNum(cum.all_time_videos),
    },
    period_overview: {
      new_users_in_window: toNum(ov.total_users),
      new_vip_users_in_window: toNum(ov.premium_users),
      active_or_new_creators_in_window: toNum(ov.total_creators),
      managed_creators_in_window: toNum(ov.managed_creators),
      web_creators_in_window: toNum(ov.web_creators),
      new_videos_in_window: toNum(ov.total_videos),
      video_views_counter_sum_for_window_videos: toNum(ov.total_views),
      downloads_in_window: toNum(ov.total_downloads),
      likes_in_window: toNum(ov.total_likes),
      comments_in_window: toNum(ov.total_comments),
      saves_in_window: toNum(ov.total_saves),
      follows_in_window: toNum(ov.total_follows),
      active_stories_now: toNum(ov.active_stories),
      pending_kyc: toNum(ov.pending_kyc),
      pending_reports: toNum(ov.pending_reports),
      open_issues: toNum(qoeCounts.open_issues ?? ov.open_issues),
      open_tickets: toNum(qoeCounts.open_tickets ?? ov.open_tickets),
    },
    financials: {
      approved_usd: approvedUsd,
      approved_ngn: approvedNgn,
      pending_crypto_usd: pendingUsd,
      pending_crypto_count: toNum(fin.pending_crypto_count),
      pending_bank_ngn: pendingNgn,
      pending_bank_count: toNum(fin.pending_bank_count),
      new_subscriptions_in_window: toNum(fin.active_subscriptions),
      active_subscriptions_total: activeSubsTotal,
      stars_minted: toNum(starsRes.ledger.minted_stars),
      stars_spent: toNum(starsRes.ledger.spent_stars),
      ppv_unlocks: toNum(starsRes.unlocks.unlock_count),
    },
    qoe: {
      total_plays: toNum(qoe.total_plays),
      playback_errors: toNum(qoe.playback_errors),
      playback_error_pct: playbackErrRate,
      playback_stalls: toNum(qoe.playback_stalls),
      client_crashes: toNum(qoe.client_crashes),
      avg_ttff_ms: toNum(qoe.avg_ttff_ms),
    },
    storage: scopedData.storage || {},
    top_categories: (scopedData.categories || []).slice(0, 6),
    top_creators: (scopedData.top_creators || []).slice(0, 6).map((c) => ({
      username: c.username,
      views: toNum(c.total_views),
      posts: toNum(c.total_posts),
      subs: toNum(c.active_subs),
    })),
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Platform Snapshot: $${approvedUsd.toLocaleString()} USD & ₦${Math.round(approvedNgn).toLocaleString()} NGN Approved (${win.label})`,
    executive_summary: `Across ${win.label}, the platform processed ${toNum(fin.approved_usd_count)} USD ($${approvedUsd.toLocaleString()}) and ${toNum(fin.approved_ngn_count)} NGN (₦${Math.round(approvedNgn).toLocaleString()}) payments alongside ${toNum(fin.active_subscriptions)} active VIP subscriptions and ${toNum(ov.total_views).toLocaleString()} views. Playback error rate sits at ${playbackErrRate}% across ${toNum(qoe.total_plays).toLocaleString()} tracked plays with ${pendingQueue} open KYC/moderation/support queue items.`,
    key_findings: [
      `Revenue approved: $${approvedUsd.toLocaleString()} USD + ₦${Math.round(approvedNgn).toLocaleString()} NGN (${toNum(fin.active_subscriptions)} active subs).`,
      `Content & discovery: ${toNum(ov.total_videos).toLocaleString()} videos generating ${toNum(ov.total_views).toLocaleString()} views and ${toNum(ov.total_downloads).toLocaleString()} downloads.`,
      `QoE telemetry: ${playbackErrRate}% playback error rate (${toNum(qoe.playback_errors)} errors, ${toNum(qoe.playback_stalls)} stalls, ${toNum(qoe.avg_ttff_ms)}ms avg TTFF).`,
    ],
    audit_findings: [
      `Trust backlog: ${toNum(ov.pending_kyc)} pending KYC, ${toNum(ov.pending_reports)} pending video reports, ${toNum(qoeCounts.open_tickets)} open support tickets.`,
      `Pending checkout queue: ${toNum(fin.pending_crypto_count)} crypto ($${pendingUsd.toLocaleString()}) and ${toNum(fin.pending_bank_count)} NGN (₦${Math.round(pendingNgn).toLocaleString()}) awaiting settlement.`,
      `Stars circulation: ${toNum(starsRes.ledger.minted_stars).toLocaleString()} Stars minted vs ${toNum(starsRes.ledger.spent_stars).toLocaleString()} spent (${toNum(starsRes.unlocks.unlock_count)} PPV unlocks).`,
    ],
    risks_and_bottlenecks: [
      playbackErrRate > 1.5
        ? `Playback errors (${playbackErrRate}%) or stalls (${toNum(qoe.playback_stalls)}) can depress watch time and repeat sessions.`
        : "Playback QoE sits within healthy bounds; monitor mobile TTFF closely.",
      pendingQueue > 10
        ? `${pendingQueue} unactioned KYC/report/ticket items create trust & payout friction.`
        : "Trust and compliance backlogs remain well controlled.",
    ],
    opportunities: [
      "Promote Stars top-ups and VIP creator subscriptions inside top-performing categories.",
      "Follow up or automate expiry cleanup for stalled pending crypto/bank checkouts.",
    ],
    recommended_actions: [
      {
        priority: playbackErrRate > 2 ? "HIGH" : "MEDIUM",
        area: "Telemetry",
        action: "Audit Support & QoE errors by device type to reduce playback failures and TTFF spikes.",
        expected_impact: "Higher video completion rates and organic return visits.",
      },
      {
        priority: toNum(ov.pending_kyc) + toNum(ov.pending_reports) > 5 ? "HIGH" : "LOW",
        area: "Trust",
        action: `Clear ${toNum(ov.pending_kyc)} pending KYC and ${toNum(ov.pending_reports)} moderation reports.`,
        expected_impact: "Accelerates legitimate creator onboarding and keeps compliance tight.",
      },
    ],
    confidence_note: `Aggregated from live PostgreSQL telemetry and QoE diagnostics (${win.label}).`,
  };

  return { metrics, digest, fallback };
}

async function collectStories(win) {
  const sParams = [];
  const sPred = buildRangePredicate("cs.created_at", win, sParams);
  const vParams = [];
  const vPred = buildRangePredicate("csv.viewed_at", win, vParams);

  const [aggRes, viewsRes, auditRes, creatorsRes] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*)::int AS period_stories,
         COUNT(*) FILTER (WHERE cs.expires_at > NOW() AND cs.is_active = TRUE)::int AS active_now,
         COUNT(DISTINCT cs.creator_id) FILTER (WHERE cs.expires_at > NOW() AND cs.is_active = TRUE)::int AS active_creators,
         COUNT(*) FILTER (WHERE NULLIF(cs.video_url, '') IS NULL)::int AS missing_media,
         COUNT(*) FILTER (WHERE NULLIF(cs.thumbnail_url, '') IS NULL)::int AS missing_thumb,
         ROUND(COALESCE(AVG(cs.duration) FILTER (WHERE cs.duration > 0), 0), 1)::float AS avg_duration_sec
       FROM creator_stories cs
       WHERE ${sPred.sql}`,
      sParams
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS period_views,
         COUNT(DISTINCT csv.user_id)::int AS unique_viewers,
         COUNT(DISTINCT csv.story_id)::int AS stories_with_views
       FROM creator_story_views csv
       WHERE ${vPred.sql}`,
      vParams
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE cs.expires_at > NOW() AND cs.is_active = TRUE AND NOT EXISTS (
           SELECT 1 FROM creator_story_views v WHERE v.story_id = cs.id
         ))::int AS active_zero_view_stories,
         COUNT(*) FILTER (WHERE cs.expires_at <= NOW() AND cs.is_active = TRUE)::int AS expired_still_active_flag,
         (SELECT COUNT(*)::int FROM creator_story_highlights WHERE COALESCE(is_active, TRUE) = TRUE) AS active_highlights
       FROM creator_stories cs`
    ),
    pool.query(
      `SELECT
         cs.username,
         COUNT(DISTINCT cs.id)::int AS stories,
         COUNT(csv.id)::int AS views
       FROM creator_stories cs
       LEFT JOIN creator_story_views csv ON csv.story_id = cs.id
       WHERE ${sPred.sql}
       GROUP BY cs.username
       ORDER BY views DESC, stories DESC
       LIMIT 8`,
      sParams
    ),
  ]);

  const agg = aggRes.rows[0] || {};
  const vw = viewsRes.rows[0] || {};
  const aud = auditRes.rows[0] || {};
  const periodStories = toNum(agg.period_stories);
  const activeNow = toNum(agg.active_now);
  const zeroView = toNum(aud.active_zero_view_stories);
  const missingMedia = toNum(agg.missing_media);
  const missingThumb = toNum(agg.missing_thumb);

  let score = 90;
  if (activeNow === 0) score -= 22;
  if (missingMedia > 0) score -= Math.min(25, missingMedia * 5);
  if (activeNow > 0 && zeroView / activeNow > 0.5) score -= 12;
  if (toNum(aud.expired_still_active_flag) > 25) score -= 6;
  score = clampScore(score, 82);

  const metrics = [
    { label: "Active Stories", value: activeNow.toLocaleString(), tone: activeNow > 0 ? "good" : "warn" },
    { label: "Views", value: toNum(vw.period_views).toLocaleString(), tone: "good" },
    { label: "Unique Viewers", value: toNum(vw.unique_viewers).toLocaleString(), tone: "neutral" },
    { label: "Zero-View Active", value: zeroView.toLocaleString(), tone: zeroView > activeNow * 0.4 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    stories_posted_in_window: periodStories,
    active_stories_now: activeNow,
    active_creators_now: toNum(agg.active_creators),
    period_views: toNum(vw.period_views),
    unique_viewers: toNum(vw.unique_viewers),
    avg_views_per_story: periodStories > 0 ? Number((toNum(vw.period_views) / periodStories).toFixed(1)) : 0,
    avg_duration_sec: toNum(agg.avg_duration_sec),
    audit: {
      active_zero_view_stories: zeroView,
      missing_media_url: missingMedia,
      missing_thumbnail_url: missingThumb,
      expired_with_active_flag: toNum(aud.expired_still_active_flag),
      active_highlights_count: toNum(aud.active_highlights),
    },
    top_creators: creatorsRes.rows,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Stories Audit: ${activeNow} Live Stories, ${toNum(vw.period_views).toLocaleString()} Views (${win.label})`,
    executive_summary: `${periodStories} creator stories were posted during ${win.label}, generating ${toNum(vw.period_views).toLocaleString()} views across ${toNum(vw.unique_viewers).toLocaleString()} unique viewers. Currently ${activeNow} stories are live across ${toNum(agg.active_creators)} creators with ${toNum(aud.active_highlights)} active highlight reels.`,
    key_findings: [
      `Active supply: ${activeNow} live stories across ${toNum(agg.active_creators)} creators (avg duration ${toNum(agg.avg_duration_sec)}s).`,
      `Viewer reach: ${toNum(vw.period_views).toLocaleString()} views from ${toNum(vw.unique_viewers).toLocaleString()} unique viewers.`,
      `${toNum(aud.active_highlights)} story highlight reels preserve evergreen creator clips.`,
    ],
    audit_findings: [
      `${zeroView} currently active story/stories still have 0 recorded views.`,
      `Asset hygiene: ${missingMedia} missing video_url, ${missingThumb} missing thumbnail_url.`,
      `${toNum(aud.expired_still_active_flag)} expired stories retain is_active = true before daily pruner cleanup.`,
    ],
    risks_and_bottlenecks: [
      missingThumb > 0 ? "Missing story thumbnails degrade story ring previews and tap-through rates." : "Story media and thumbnail coverage looks clean.",
    ],
    opportunities: [
      "Promote top-viewed creator stories into profile highlights to compound long-tail discovery.",
    ],
    recommended_actions: [
      {
        priority: missingMedia > 0 || activeNow === 0 ? "HIGH" : "LOW",
        area: "Operations",
        action: missingMedia > 0 ? "Purge or repair stories missing media URLs and audit story pipeline upload verification." : "Keep CREATOR-24H-STORY-PIPELINE pacing aligned with active creator posting volume.",
        expected_impact: "Improves story tray reliability and viewer completion.",
      },
    ],
    confidence_note: `Computed from creator_stories and creator_story_views (${win.label}).`,
  };

  return { metrics, digest, fallback };
}

async function collectDownloads(win, rawQuery = {}) {
  const tf = toDownloadTimeframe(win, rawQuery);
  const dParams = [];
  const dPred = buildRangePredicate("vd.downloaded_at", win, dParams);

  const [dlData, aggRes, topCreatorsRes] = await Promise.all([
    getAdminDownloadsData({
      page: 1,
      limit: 1,
      includeStats: true,
      timeframe: tf.timeframe,
      startDate: tf.startDate,
      endDate: tf.endDate,
    }),
    pool.query(
      `SELECT
         COUNT(*)::int AS period_downloads,
         COUNT(*) FILTER (WHERE COALESCE(vd.is_watermarked, FALSE) = TRUE)::int AS watermarked_count,
         COUNT(*) FILTER (WHERE COALESCE(vd.is_watermarked, FALSE) = FALSE)::int AS unwatermarked_count,
         COUNT(DISTINCT COALESCE(vd.user_id::text, vd.ip_address))::int AS unique_downloaders,
         COUNT(*) FILTER (WHERE vd.user_id IS NULL)::int AS guest_downloads,
         COUNT(*) FILTER (WHERE vd.user_id IS NOT NULL AND (u.is_premium = TRUE OR EXISTS (SELECT 1 FROM creator_subscriptions cs WHERE cs.subscriber_id = u.id AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW())) OR LOWER(COALESCE(vd.user_role, '')) IN ('vip', 'premium', 'admin', 'creator')))::int AS vip_or_privileged_downloads,
         COUNT(*) FILTER (WHERE vd.user_id IS NOT NULL AND COALESCE(u.is_premium, FALSE) = FALSE AND NOT EXISTS (SELECT 1 FROM creator_subscriptions cs WHERE cs.subscriber_id = u.id AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW())) AND LOWER(COALESCE(vd.user_role, '')) NOT IN ('vip', 'premium', 'admin', 'creator'))::int AS free_user_downloads
       FROM video_downloads vd
       LEFT JOIN app_users u ON u.id = vd.user_id
       WHERE ${dPred.sql}`,
      dParams
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(vd.uploader_username, ''), 'Unknown') AS uploader_username, COUNT(*)::int AS downloads
       FROM video_downloads vd
       WHERE ${dPred.sql}
       GROUP BY 1
       ORDER BY downloads DESC
       LIMIT 6`,
      dParams
    ),
  ]);

  const stats = dlData?.stats || {};
  const agg = aggRes.rows[0] || {};
  const totalDl = toNum(agg.period_downloads, toNum(dlData?.pagination?.total));
  const watermarked = toNum(agg.watermarked_count);
  const wmPct = pct(watermarked, Math.max(1, totalDl));
  const vipDl = toNum(agg.vip_or_privileged_downloads);
  const freeDl = toNum(agg.free_user_downloads);
  const guestDl = toNum(agg.guest_downloads);
  const uniqueUsers = toNum(agg.unique_downloaders, toNum(stats.unique_users));

  let score = 88;
  if (totalDl > 10 && wmPct < 75) score -= 18;
  if (totalDl === 0) score -= 12;
  score = clampScore(score, 84);

  const metrics = [
    { label: "Window Downloads", value: totalDl.toLocaleString(), tone: totalDl > 0 ? "good" : "warn" },
    { label: "Watermarked", value: `${wmPct}%`, tone: wmPct >= 85 ? "good" : "warn" },
    { label: "Unique Actors", value: uniqueUsers.toLocaleString(), tone: "neutral" },
    { label: "Guest Share", value: `${pct(guestDl, Math.max(1, totalDl))}%`, tone: "neutral" },
  ];

  const digest = {
    window: win.label,
    period_downloads: totalDl,
    all_time_downloads: toNum(stats.total_downloads),
    today_downloads: toNum(stats.today_downloads),
    week_downloads: toNum(stats.week_downloads),
    watermarked_count: watermarked,
    unwatermarked_count: toNum(agg.unwatermarked_count),
    watermarked_pct: wmPct,
    unique_downloaders: uniqueUsers,
    vip_downloads: vipDl,
    free_user_downloads: freeDl,
    guest_downloads: guestDl,
    top_categories: (stats.category_breakdown || []).slice(0, 6),
    top_countries: (stats.top_countries || []).slice(0, 6),
    top_devices: (stats.device_breakdown || []).slice(0, 5),
    top_creators: topCreatorsRes.rows,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Downloads Audit: ${totalDl.toLocaleString()} Downloads (${wmPct}% Watermarked) in ${win.label}`,
    executive_summary: `Users triggered ${totalDl.toLocaleString()} downloads across ${uniqueUsers.toLocaleString()} unique actors during ${win.label}. Watermark protection covered ${wmPct}% of downloads (${watermarked.toLocaleString()} watermarked), with VIP/Subscriber share at ${pct(vipDl, Math.max(1, totalDl))}% and guest share at ${pct(guestDl, Math.max(1, totalDl))}%.`,
    key_findings: [
      `Volume: ${totalDl.toLocaleString()} downloads across ${uniqueUsers.toLocaleString()} unique downloaders.`,
      `Brand protection: ${wmPct}% watermarked via on-demand engine watermarking.`,
      `Audience mix: ${vipDl.toLocaleString()} VIP vs ${guestDl.toLocaleString()} guest downloads.`,
    ],
    audit_findings: [
      wmPct < 85
        ? `Only ${wmPct}% of downloads carried watermarks — check fallback unwatermarked code paths.`
        : `High watermark compliance (${wmPct}%) protects off-platform attribution.`,
    ],
    risks_and_bottlenecks: [
      guestDl > totalDl * 0.5 && totalDl > 20
        ? "High guest download ratio indicates missed signup / VIP conversion gates."
        : "Authenticated downloader balance supports trackable retention.",
    ],
    opportunities: [
      "Surface VIP upgrade prompts or fast unwatermarked HD pass offers to repeat downloaders.",
    ],
    recommended_actions: [
      {
        priority: wmPct < 80 ? "HIGH" : "LOW",
        area: "Telemetry",
        action: wmPct < 80 ? "Audit download endpoints falling back to raw R2 files without engine watermark branding." : "Track engine watermark latency for top downloaded categories.",
        expected_impact: "Preserves organic referral traffic when clips are shared off-platform.",
      },
    ],
    confidence_note: `Derived from getAdminDownloadsData across ${totalDl.toLocaleString()} records.`,
  };

  return { metrics, digest, fallback };
}

async function collectEngagement(typeKey, win) {
  const tfMap = {
    "24h": "24h",
    daily: "24h",
    "7d": "7d",
    weekly: "7d",
    "30d": "30d",
    monthly: "30d",
    "90d": "90d",
    "1y": "all",
    yearly: "all",
    all: "all",
  };
  const engTimeframe = tfMap[win.preset] || "30d";
  const data = await fetchEngagementAnalytics(pool, typeKey, {
    timeframe: engTimeframe,
    page: 1,
    limit: 10,
  });

  const s = data.summary || {};
  const label = ENGAGEMENT_SPECS[typeKey]?.label || typeKey;
  const total = toNum(s.period_total);
  const allTimeTotal = toNum(s.all_time_total);
  const total24h = toNum(s.vel_24h);
  const humanCount = toNum(s.period_organic);
  const botCount = toNum(s.period_userbot);
  const humanPct = s.organic_share_pct !== undefined ? toNum(s.organic_share_pct) : pct(humanCount, Math.max(1, total));
  const vipPct = toNum(s.vip_actor_share_pct);
  const resonancePct = toNum(s.conversion_rate_pct ?? s.sub_conversion_pct);

  let score = 88;
  if (total === 0) score -= 20;
  else if (humanPct < 55) score -= 18;
  if (total24h === 0 && total > 10) score -= 10;
  score = clampScore(score, 82);

  const metrics = [
    { label: `${label}`, value: total.toLocaleString(), tone: total > 0 ? "good" : "warn" },
    { label: "Last 24h", value: total24h.toLocaleString(), tone: total24h > 0 ? "good" : "warn" },
    { label: "Human Share", value: `${humanPct}%`, tone: humanPct >= 65 ? "good" : "warn" },
    { label: "VIP Actor Share", value: `${vipPct}%`, tone: "neutral" },
  ];

  const digest = {
    window: `${win.label} (engagement timeframe=${engTimeframe})`,
    engagement_type: typeKey,
    label,
    period_total: total,
    all_time_total: allTimeTotal,
    vel_24h: total24h,
    vel_24h_organic: toNum(s.vel_24h_organic),
    vel_7d: toNum(s.vel_7d),
    growth_vs_prev_period_pct: s.growth_pct,
    unique_actors: toNum(s.unique_actors),
    unique_targets: toNum(s.unique_targets),
    avg_actions_per_actor: toNum(s.avg_actions_per_actor),
    organic_human_count: humanCount,
    userbot_count: botCount,
    human_share_pct: humanPct,
    vip_actors: toNum(s.vip_actors),
    vip_actor_share_pct: vipPct,
    conversion_or_resonance_pct: resonancePct,
    top_categories: (data.category_breakdown || []).slice(0, 6),
    top_creators: (data.top_creators || []).slice(0, 6).map((c) => ({
      username: c.username,
      period_actions: toNum(c.period_actions),
      organic_actions: toNum(c.organic_actions),
      active_subs: toNum(c.active_subs),
    })),
    power_users: (data.power_users || []).slice(0, 6).map((a) => ({
      username: a.username,
      is_userbot: Boolean(a.is_userbot),
      actions: toNum(a.actions),
    })),
    audience_tiers: data.audience_segments?.tiers || [],
    peak_hours: (data.hourly_heatmap || []).slice().sort((a, b) => toNum(b.total) - toNum(a.total)).slice(0, 4),
    platform_insights: data.insights || [],
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `${label}: ${total.toLocaleString()} Events (${humanPct}% Human) in ${win.label}`,
    executive_summary: `${label} logged ${total.toLocaleString()} actions in ${win.label} (${total24h.toLocaleString()} in 24h) across ${toNum(s.unique_actors).toLocaleString()} unique actors. Organic human participation accounts for ${humanPct}% (${humanCount.toLocaleString()} human vs ${botCount.toLocaleString()} userbot), with ${vipPct}% coming from VIP/subscriber users.`,
    key_findings: [
      `Throughput: ${total.toLocaleString()} total in window, ${total24h.toLocaleString()} in 24h.`,
      `Authenticity ratio: ${humanPct}% human vs ${(100 - humanPct).toFixed(1)}% userbot engagement.`,
      `Resonance rate vs views: ${resonancePct}%.`,
    ],
    audit_findings: [
      humanPct < 60
        ? `Userbot share exceeds 40% (${(100 - humanPct).toFixed(1)}%) — organic fan velocity is lagging automated seeding.`
        : `Healthy organic share (${humanPct}% human) demonstrates real community pull.`,
    ],
    risks_and_bottlenecks: [
      total24h === 0 ? `Zero ${label} activity in the last 24h requires pipeline/UI verification.` : "Monitor concentration across top creators so long-tail creators also receive discovery.",
    ],
    opportunities: [
      "Feed high-saving / high-like categories into For You ranking weights and push notifications.",
    ],
    recommended_actions: [
      {
        priority: humanPct < 55 ? "HIGH" : "LOW",
        area: "Telemetry",
        action: `Review human vs userbot engagement ratio (${humanPct}% human) in ${label} breakdown by top actors.`,
        expected_impact: "Ensures authentic social proof guides recommendation ranking.",
      },
    ],
    confidence_note: `Grounded in fetchEngagementAnalytics("${typeKey}") for ${win.label}.`,
  };

  return { metrics, digest, fallback };
}

async function collectCreators(win) {
  const cParams = [];
  const vPred = buildRangePredicate("v.created_at", win, cParams);
  const windowDays = Math.max(1, Math.min(365, Math.round(windowHours(win, 720) / 24)));

  const [summaryRes, hygieneRes, perfRes, monRecon] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_creators,
        COUNT(*) FILTER (WHERE is_managed = TRUE)::int AS managed_creators,
        COUNT(*) FILTER (WHERE COALESCE(is_managed, FALSE) = FALSE)::int AS web_creators,
        COUNT(*) FILTER (WHERE is_verified = TRUE)::int AS verified_creators,
        COUNT(*) FILTER (WHERE kyc_status = 'verified')::int AS kyc_verified,
        COUNT(*) FILTER (WHERE COALESCE(subscription_price, 0) > 0)::int AS monetized_creators,
        COUNT(*) FILTER (WHERE COALESCE(is_banned, FALSE) = TRUE)::int AS banned_creators
      FROM app_users
      WHERE (is_creator = TRUE OR is_managed = TRUE) AND COALESCE(is_userbot, FALSE) = FALSE
    `),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE NULLIF(avatar_url, '') IS NULL)::int AS missing_avatar,
        COUNT(*) FILTER (WHERE NULLIF(creator_bio, '') IS NULL)::int AS missing_bio,
        COUNT(*) FILTER (WHERE is_managed = TRUE AND NULLIF(source_channel, '') IS NULL)::int AS managed_missing_channel,
        COUNT(*) FILTER (WHERE COALESCE(is_managed, FALSE) = FALSE AND role != 'admin' AND (COALESCE(kyc_status, 'none') != 'verified' OR COALESCE(is_verified, FALSE) = FALSE OR COALESCE(email_verified, FALSE) = FALSE OR COALESCE(is_banned, FALSE) = TRUE) AND COALESCE(subscription_price, 0) > 0)::int AS unverified_kyc_with_price
      FROM app_users
      WHERE (is_creator = TRUE OR is_managed = TRUE) AND COALESCE(is_userbot, FALSE) = FALSE
    `),
    pool.query(
      `WITH period_v AS (
         SELECT v.uploader_id, COUNT(*)::int AS posts, COALESCE(SUM(v.views), 0)::bigint AS views
         FROM videos v
         WHERE v.uploader_id IS NOT NULL AND ${vPred.sql}
         GROUP BY v.uploader_id
       ),
       creator_totals AS (
         SELECT
           u.id, u.username, u.is_managed,
           COALESCE(pv1.posts, 0) + COALESCE(pv2.posts, 0) AS window_posts,
           COALESCE(pv1.views, 0) + COALESCE(pv2.views, 0) AS window_views
         FROM app_users u
         LEFT JOIN period_v pv1 ON pv1.uploader_id = u.id::bigint
         LEFT JOIN period_v pv2 ON u.telegram_user_id IS NOT NULL AND pv2.uploader_id = u.telegram_user_id
         WHERE (u.is_creator = TRUE OR u.is_managed = TRUE)
           AND COALESCE(u.is_userbot, FALSE) = FALSE
           AND COALESCE(u.is_banned, FALSE) = FALSE
       )
       SELECT
         COUNT(*) FILTER (WHERE window_posts = 0)::int AS dormant_in_window,
         COALESCE(json_agg(json_build_object('username', username, 'is_managed', is_managed, 'posts', window_posts, 'views', window_views) ORDER BY window_views DESC) FILTER (WHERE window_posts > 0), '[]'::json) AS all_active
       FROM creator_totals`,
      cParams
    ),
    fetchCreatorMonetizationReconciliation(pool, { days: windowDays }).catch(() => null),
  ]);

  const s = summaryRes.rows[0] || {};
  const h = hygieneRes.rows[0] || {};
  const p = perfRes.rows[0] || {};
  const total = toNum(s.total_creators);
  const dormant = toNum(p.dormant_in_window);
  const activeCreators = Math.max(0, total - dormant);
  const topActive = Array.isArray(p.all_active) ? p.all_active.slice(0, 8) : [];

  const monElig = monRecon?.eligibility || {};
  const monContent = monRecon?.content_readiness || {};
  const monConv = monRecon?.conversions_and_revenue || {};
  const monFunnel = monRecon?.paywall_efficiency || {};
  const ineligibleCount = toNum(monElig.ineligible_monetized_total ?? h.unverified_kyc_with_price);
  const emptyPaywalls = toNum(monContent.empty_paywall_0_vip);
  const creatorConvPct = toNum(monConv.creator_conversion_rate_pct);
  const criticalGaps = (monRecon?.control_gaps || []).filter((g) => g.severity === "CRITICAL").length;

  let score = 90;
  if (total > 0 && dormant / total > 0.6) score -= 12;
  if (toNum(h.managed_missing_channel) > 0) score -= Math.min(18, toNum(h.managed_missing_channel) * 3);
  if (ineligibleCount > 0) score -= Math.min(18, 8 + Math.ceil(ineligibleCount / 4));
  if (toNum(monContent.unverified_web_vip_videos_total) > 0) score -= 8;
  if (emptyPaywalls > toNum(s.monetized_creators) * 0.4) score -= 8;
  if (toNum(h.missing_avatar) > 5) score -= 6;
  score = clampScore(score, 78);

  const metrics = [
    { label: "Total Creators", value: total.toLocaleString(), tone: "neutral" },
    { label: "Active in Window", value: activeCreators.toLocaleString(), tone: activeCreators > 0 ? "good" : "warn" },
    { label: "Monetized Eligible", value: `${toNum(monElig.eligible_monetized_total)}/${toNum(s.monetized_creators)}`, tone: ineligibleCount === 0 ? "good" : "bad" },
    { label: "Paid Creator Conv", value: `${creatorConvPct}%`, tone: creatorConvPct >= 5 ? "good" : "warn" },
  ];

  const digest = {
    window: win.label,
    summary: s,
    hygiene: {
      dormant_in_window: dormant,
      active_in_window: activeCreators,
      ...h,
    },
    monetization_reconciliation: monRecon
      ? {
          eligibility: monRecon.eligibility,
          pricing_and_tiers: {
            min_price_stars: monRecon.pricing_and_tiers.min_price_stars,
            max_price_stars: monRecon.pricing_and_tiers.max_price_stars,
            avg_price_stars: monRecon.pricing_and_tiers.avg_price_stars,
            median_price_stars: monRecon.pricing_and_tiers.median_price_stars,
            distinct_price_points_managed: monRecon.pricing_and_tiers.distinct_price_points_managed,
            below_min_stars_floor: monRecon.pricing_and_tiers.below_min_stars_floor,
            below_min_deposit: monRecon.pricing_and_tiers.below_min_deposit,
            below_crypto_min: monRecon.pricing_and_tiers.below_crypto_min,
            above_3500_stars: monRecon.pricing_and_tiers.above_3500_stars,
            tier_bands: monRecon.pricing_and_tiers.tier_bands,
          },
          content_readiness: monRecon.content_readiness,
          conversions_and_revenue: monRecon.conversions_and_revenue,
          paywall_efficiency: {
            ...monRecon.paywall_efficiency,
            top_demand_creators: (monRecon.paywall_efficiency.top_demand_creators || []).slice(0, 6),
          },
          control_gaps: monRecon.control_gaps,
        }
      : null,
    top_creators: topActive,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Creator CRM Audit: ${toNum(monElig.eligible_monetized_total)}/${toNum(s.monetized_creators)} Eligible Monetized (${creatorConvPct}% Converting, ${criticalGaps} Critical Gaps)`,
    executive_summary: `The roster tracks ${total} creators (${toNum(s.managed_creators)} managed, ${toNum(s.web_creators)} web-native), with ${toNum(s.monetized_creators)} monetized (${toNum(monElig.eligible_monetized_total)} eligible, ${ineligibleCount} unverified/ineligible). ${emptyPaywalls} monetized creators have 0 VIP clips behind their paywall. All-time paid conversions span ${toNum(monConv.converting_creators_all_time)} creators ($${toNum(monConv.tx_approved_all_time?.total_usd).toLocaleString()} USD + ₦${Math.round(toNum(monConv.tx_approved_all_time?.total_ngn)).toLocaleString()} NGN); ${win.label} recorded ${toNum(monFunnel.total_monetization_intents).toLocaleString()} paywall intents and $${toNum(monConv.tx_approved_window?.total_usd).toLocaleString()} realized.`,
    key_findings: [
      `Creator split: ${toNum(s.managed_creators)} managed vs ${toNum(s.web_creators)} web creators (${toNum(s.kyc_verified)} KYC verified).`,
      `Monetization readiness: ${toNum(monContent.healthy_vip_3plus)} healthy (>=3 VIP clips), ${toNum(monContent.thin_vip_1_2)} thin (1–2 VIP clips), ${emptyPaywalls} empty paywalls (0 VIP clips).`,
      `Paywall funnel (${win.label}): ${toNum(monFunnel.total_monetization_intents).toLocaleString()} intents → ${toNum(monFunnel.checkout_starts).toLocaleString()} checkouts → $${toNum(monConv.tx_approved_window?.total_usd).toLocaleString()} realized ($${toNum(monFunnel.uncaptured_invoices_window?.total_uncaptured_usd).toLocaleString()} uncaptured crypto invoices).`,
    ],
    audit_findings: [
      ineligibleCount > 0
        ? `COMPLIANCE GAP: ${ineligibleCount} unverified web creator(s) have subscription prices set without verified email + 18+ KYC.`
        : "Zero pricing/KYC eligibility mismatches across monetized creators.",
      toNum(monContent.unverified_web_vip_videos_total) > 0
        ? `${toNum(monContent.unverified_web_vip_videos_total)} live VIP video(s) owned by unverified web accounts require demotion.`
        : "All VIP exclusive videos belong to managed or KYC-verified creators.",
      `Profile gaps: ${toNum(h.missing_avatar)} missing avatars, ${toNum(h.missing_bio)} missing bios, ${toNum(h.managed_missing_channel)} managed creators missing source_channel.`,
    ],
    risks_and_bottlenecks: [
      emptyPaywalls > 0 ? `${emptyPaywalls} monetized creators advertise paid subscriptions with 0 VIP videos, hurting paywall trust and conversion.` : "All monetized creators hold active VIP content.",
      toNum(monFunnel.total_monetization_intents) > 20 && toNum(monConv.tx_approved_window?.total_approved_txns) === 0
        ? `0.0% checkout completion across ${toNum(monFunnel.checkout_starts)} starts indicates severe payment-method / crypto-checkout friction.`
        : "Monitor intent-to-paid conversion across top paywall creators.",
    ],
    opportunities: [
      "Add low-friction fiat/card/NGN auto-credit checkout for Stars bundles to capture existing paywall demand.",
      "Convert KYC-approved web creators with 0 VIP uploads via guided first-VIP-drop onboarding.",
    ],
    recommended_actions: [
      ...(ineligibleCount > 0
        ? [
            {
              priority: "HIGH",
              area: "Trust",
              action: `Run Creator Monetization Remediation to zero subscription prices on ${ineligibleCount} unverified web creator(s) and demote unverified VIP clips.`,
              expected_impact: "Closes 18+ KYC monetization compliance gap immediately.",
            },
          ]
        : []),
      {
        priority: toNum(h.managed_missing_channel) > 0 ? "HIGH" : "MEDIUM",
        area: "Operations",
        action:
          toNum(h.managed_missing_channel) > 0
            ? `Bind source_channel on ${toNum(h.managed_missing_channel)} managed creator accounts missing ingestion sources.`
            : "Populate VIP vaults for empty-paywall monetized creators or standardize pricing tiers ($10/$15/$25/$35).",
        expected_impact: "Improves paywall value clarity and lifts subscribe conversion efficiency.",
      },
    ],
    confidence_note: `Reconciled across ${total} creator profiles, ${toNum(s.monetized_creators)} monetized creators, creator_kyc_requests, videos, creator_subscriptions, transactions, and ${win.label} paywall funnel events.`,
  };

  return { metrics, digest, fallback };
}

async function collectUserbots(win) {
  const [countsRes, actRes, auditRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_userbots,
        COUNT(*) FILTER (WHERE COALESCE(is_banned, FALSE) = FALSE)::int AS active_userbots,
        COUNT(*) FILTER (WHERE COALESCE(is_banned, FALSE) = TRUE)::int AS banned_userbots,
        COUNT(*) FILTER (WHERE NULLIF(avatar_url, '') IS NULL)::int AS missing_avatar,
        COUNT(*) FILTER (WHERE NULLIF(creator_bio, '') IS NULL)::int AS missing_bio
      FROM app_users
      WHERE COALESCE(is_userbot, FALSE) = TRUE
    `),
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON u.id::bigint = v.uploader_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND v.created_at >= NOW() - INTERVAL '24 hours') AS posts_24h,
        (SELECT COUNT(*)::int FROM videos v JOIN app_users u ON u.id::bigint = v.uploader_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND v.created_at >= NOW() - INTERVAL '7 days') AS posts_7d,
        (SELECT COUNT(*)::int FROM likes l JOIN app_users u ON u.id = l.user_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND l.created_at >= NOW() - INTERVAL '24 hours') AS likes_24h,
        (SELECT COUNT(*)::int FROM comments c JOIN app_users u ON u.id = c.user_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND c.created_at >= NOW() - INTERVAL '24 hours') AS comments_24h,
        (SELECT COUNT(*)::int FROM saves s JOIN app_users u ON u.id = s.user_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND s.created_at >= NOW() - INTERVAL '24 hours') AS saves_24h,
        (SELECT COUNT(*)::int FROM reposts r JOIN app_users u ON u.id = r.user_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND r.created_at >= NOW() - INTERVAL '24 hours') AS reposts_24h,
        (SELECT COUNT(*)::int FROM creator_follows cf JOIN app_users u ON u.id = cf.follower_id WHERE COALESCE(u.is_userbot, FALSE) = TRUE AND cf.created_at >= NOW() - INTERVAL '24 hours') AS follows_24h
    `),
    pool.query(`
      SELECT COUNT(*)::int AS active_no_recent_actions_7d
      FROM app_users u
      WHERE COALESCE(u.is_userbot, FALSE) = TRUE
        AND COALESCE(u.is_banned, FALSE) = FALSE
        AND NOT EXISTS (SELECT 1 FROM likes l WHERE l.user_id = u.id AND l.created_at >= NOW() - INTERVAL '7 days')
        AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.user_id = u.id AND c.created_at >= NOW() - INTERVAL '7 days')
        AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.uploader_id = u.id::bigint AND v.created_at >= NOW() - INTERVAL '7 days')
    `),
  ]);

  const c = countsRes.rows[0] || {};
  const a = actRes.rows[0] || {};
  const d = auditRes.rows[0] || {};
  const totalBots = toNum(c.total_userbots);
  const activeBots = toNum(c.active_userbots);
  const engagements24h = toNum(a.likes_24h) + toNum(a.comments_24h) + toNum(a.saves_24h) + toNum(a.reposts_24h) + toNum(a.follows_24h);
  const dormantBots = toNum(d.active_no_recent_actions_7d);

  let score = 90;
  if (activeBots === 0) score -= 30;
  else if (engagements24h === 0) score -= 18;
  if (activeBots > 0 && dormantBots / activeBots > 0.35) score -= 10;
  if (toNum(c.missing_avatar) > 0) score -= Math.min(10, toNum(c.missing_avatar) * 2);
  score = clampScore(score, 84);

  const metrics = [
    { label: "Active Userbots", value: `${activeBots} / ${totalBots}`, tone: activeBots > 0 ? "good" : "bad" },
    { label: "Posts (24h)", value: toNum(a.posts_24h).toLocaleString(), tone: "neutral" },
    { label: "Engagements (24h)", value: engagements24h.toLocaleString(), tone: engagements24h > 0 ? "good" : "warn" },
    { label: "Dormant (7d)", value: dormantBots.toLocaleString(), tone: dormantBots > 5 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    fleet: c,
    activity: {
      posts_24h: toNum(a.posts_24h),
      posts_7d: toNum(a.posts_7d),
      likes_24h: toNum(a.likes_24h),
      comments_24h: toNum(a.comments_24h),
      saves_24h: toNum(a.saves_24h),
      reposts_24h: toNum(a.reposts_24h),
      follows_24h: toNum(a.follows_24h),
      engagements_24h: engagements24h,
    },
    dormant_active_bots_7d: dormantBots,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Userbot Fleet Audit: ${activeBots} Active Bots, ${engagements24h.toLocaleString()} Engagements & ${toNum(a.posts_24h)} Posts (24h)`,
    executive_summary: `${activeBots} of ${totalBots} userbots are active (${toNum(c.banned_userbots)} banned). Over 24h they produced ${toNum(a.posts_24h)} posts, ${toNum(a.likes_24h)} likes, ${toNum(a.comments_24h)} comments, ${toNum(a.reposts_24h)} reposts, ${toNum(a.saves_24h)} saves, and ${toNum(a.follows_24h)} follows. ${dormantBots} active userbot accounts recorded zero activity across the last 7 days.`,
    key_findings: [
      `24h output: ${toNum(a.posts_24h)} posts, ${engagements24h.toLocaleString()} engagements (${toNum(a.likes_24h)} likes, ${toNum(a.comments_24h)} comments, ${toNum(a.follows_24h)} follows).`,
      `Fleet health: ${activeBots} active, ${toNum(c.banned_userbots)} banned, ${dormantBots} dormant >7d.`,
    ],
    audit_findings: [
      `Identity polish: ${toNum(c.missing_avatar)} bots missing avatars and ${toNum(c.missing_bio)} missing bios.`,
      dormantBots > 0 ? `${dormantBots} unbanned userbots were idle in the past 7 days.` : "All active userbots participated within the last 7 days.",
    ],
    risks_and_bottlenecks: [
      "Over-seeding posts inflates R2 storage costs; keep engagement focused on high-resonance organic Fan interactions.",
    ],
    opportunities: [
      "Enrich dormant or missing-bio userbots so comment threads & follow notifications look authentic.",
    ],
    recommended_actions: [
      {
        priority: engagements24h === 0 || dormantBots > 10 ? "HIGH" : "LOW",
        area: "Operations",
        action: engagements24h === 0 ? "Check userbot engagement engine task in Engine Tasks." : `Refresh personas/avatars for ${toNum(c.missing_avatar)} bots missing avatars and inspect ${dormantBots} idle bots.`,
        expected_impact: "Maintains natural social vibrancy without bloated media uploads.",
      },
    ],
    confidence_note: "Direct aggregation over app_users, videos, likes, comments, saves, reposts, and creator_follows.",
  };

  return { metrics, digest, fallback };
}

async function collectVideos(win) {
  const vParams = [];
  const vPred = buildRangePredicate("v.created_at", win, vParams);

  const [catalogRes, auditRes, catRes] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*)::int AS period_uploads,
         COUNT(*) FILTER (WHERE COALESCE(v.is_community, FALSE) = TRUE)::int AS community_uploads,
         COUNT(*) FILTER (WHERE LOWER(COALESCE(v.category, '')) IN ('premium', 'vip'))::int AS vip_uploads,
         COALESCE(SUM(v.views), 0)::bigint AS period_views,
         COUNT(*) FILTER (WHERE v.cloudflare_id LIKE 'r2:%')::int AS r2_count,
         COUNT(*) FILTER (WHERE v.cloudflare_id IS NOT NULL AND v.cloudflare_id != 'none' AND v.cloudflare_id NOT LIKE 'r2:%')::int AS stream_count,
         COUNT(*) FILTER (WHERE v.cloudflare_id IS NULL OR v.cloudflare_id = 'none')::int AS telegram_only_count,
         COUNT(*) FILTER (WHERE NULLIF(v.thumb_file_id, '') IS NULL)::int AS missing_thumb,
         COUNT(*) FILTER (WHERE v.views = 0)::int AS zero_view_uploads,
         ROUND(COALESCE(AVG(v.duration) FILTER (WHERE v.duration > 0), 0), 1)::float AS avg_duration_sec
       FROM videos v
       WHERE ${vPred.sql}`,
      vParams
    ),
    pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM videos) AS total_catalog,
         COUNT(*) FILTER (WHERE au.is_managed = TRUE AND COALESCE(v.duration, 0) > 90 AND LOWER(COALESCE(v.category, '')) NOT IN ('premium', 'vip'))::int AS managed_over90_not_vip,
         COUNT(*) FILTER (WHERE au.is_managed = TRUE AND COALESCE(v.duration, 0) > 0 AND v.duration <= 90 AND LOWER(COALESCE(v.category, '')) IN ('premium', 'vip'))::int AS managed_under90_in_vip
       FROM videos v
       JOIN app_users au ON au.id::bigint = v.uploader_id
       WHERE v.created_at >= NOW() - INTERVAL '30 days'`
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(v.category, ''), 'uncategorized') AS category, COUNT(*)::int AS count, COALESCE(SUM(v.views), 0)::bigint AS views
       FROM videos v
       WHERE ${vPred.sql}
       GROUP BY 1
       ORDER BY count DESC
       LIMIT 8`,
      vParams
    ),
  ]);

  const s = catalogRes.rows[0] || {};
  const aud = auditRes.rows[0] || {};
  const uploads = toNum(s.period_uploads);
  const missingThumb = toNum(s.missing_thumb);
  const zeroView = toNum(s.zero_view_uploads);
  const vipRuleViolations = toNum(aud.managed_over90_not_vip) + toNum(aud.managed_under90_in_vip);

  let score = 91;
  if (uploads === 0) score -= 12;
  if (missingThumb > 5) score -= Math.min(18, Math.round(pct(missingThumb, Math.max(1, uploads)) * 0.5));
  if (vipRuleViolations > 0) score -= Math.min(18, vipRuleViolations * 3);
  if (uploads > 10 && zeroView / uploads > 0.45) score -= 10;
  score = clampScore(score, 84);

  const metrics = [
    { label: "Total Catalog", value: toNum(aud.total_catalog).toLocaleString(), tone: "neutral" },
    { label: "Window Uploads", value: uploads.toLocaleString(), tone: uploads > 0 ? "good" : "warn" },
    { label: "R2 Coverage", value: `${pct(s.r2_count, Math.max(1, uploads))}%`, tone: "good" },
    { label: "Zero-View Rate", value: `${pct(zeroView, Math.max(1, uploads))}%`, tone: zeroView > uploads * 0.4 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    total_catalog_videos: toNum(aud.total_catalog),
    window_summary: s,
    policy_audit_30d: {
      managed_over_90s_not_vip: toNum(aud.managed_over90_not_vip),
      managed_under_or_eq_90s_in_vip: toNum(aud.managed_under90_in_vip),
    },
    categories: catRes.rows,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Catalog Audit: ${uploads.toLocaleString()} Uploads in ${win.label} (${pct(s.r2_count, Math.max(1, uploads))}% R2)`,
    executive_summary: `The catalog contains ${toNum(aud.total_catalog).toLocaleString()} total videos with ${uploads.toLocaleString()} added in ${win.label} (${toNum(s.vip_uploads)} VIP, ${toNum(s.community_uploads)} community), generating ${toNum(s.period_views).toLocaleString()} views. R2 handles ${pct(s.r2_count, Math.max(1, uploads))}% of period uploads while ${missingThumb} lack thumbnails and ${vipRuleViolations} 30d managed clips deviate from the >90s VIP rule.`,
    key_findings: [
      `Storage distribution (${win.label}): ${toNum(s.r2_count)} R2, ${toNum(s.stream_count)} Stream, ${toNum(s.telegram_only_count)} Telegram-only.`,
      `Average video duration: ${toNum(s.avg_duration_sec)}s across period uploads.`,
    ],
    audit_findings: [
      vipRuleViolations > 0
        ? `30d VIP >90s rule mismatch: ${toNum(aud.managed_over90_not_vip)} managed clips >90s outside VIP, ${toNum(aud.managed_under90_in_vip)} <=90s inside VIP.`
        : "100% compliance with Managed Creator >90s VIP routing rule over the last 30 days.",
      `${zeroView} period uploads (${pct(zeroView, Math.max(1, uploads))}%) currently sit at 0 views; ${missingThumb} lack thumb_file_id.`,
    ],
    risks_and_bottlenecks: [
      toNum(s.telegram_only_count) > 0
        ? `${toNum(s.telegram_only_count)} Telegram-only videos lack direct R2 edge caching and load slower.`
        : "Period media is backed by R2/CDN storage.",
    ],
    opportunities: [
      "Audit zero-view uploads in top-converting categories and spotlight long-form (>90s) clips to boost VIP conversion.",
    ],
    recommended_actions: [
      {
        priority: vipRuleViolations > 0 || missingThumb > 10 ? "HIGH" : "LOW",
        area: "Operations",
        action: vipRuleViolations > 0 ? "Reclassify misrouted >90s managed videos into VIP and demote <=90s clips." : "Backfill missing thumbnails on zero-view catalog videos.",
        expected_impact: "Improves click-through and enforces VIP tier value.",
      },
    ],
    confidence_note: `Audited across ${uploads.toLocaleString()} windowed videos and ${toNum(aud.total_catalog).toLocaleString()} total rows.`,
  };

  return { metrics, digest, fallback };
}

async function collectUsers(win) {
  const uParams = [];
  const uPred = buildRangePredicate("created_at", win, uParams);

  const [totalsRes, windowRes, geoRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_users,
        COUNT(*) FILTER (WHERE COALESCE(email_verified, FALSE) = TRUE)::int AS email_verified,
        COUNT(*) FILTER (WHERE COALESCE(app_users.is_premium, FALSE) = TRUE OR EXISTS (SELECT 1 FROM creator_subscriptions cs WHERE cs.subscriber_id = app_users.id AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW())))::int AS vip_users,
        COUNT(*) FILTER (WHERE google_id IS NOT NULL)::int AS google_oauth_users,
        COUNT(*) FILTER (WHERE COALESCE(is_banned, FALSE) = TRUE)::int AS banned_users,
        COUNT(*) FILTER (WHERE COALESCE(is_userbot, FALSE) = FALSE AND last_active_at >= NOW() - INTERVAL '7 days')::int AS active_7d_humans,
        COUNT(*) FILTER (WHERE COALESCE(is_userbot, FALSE) = FALSE)::int AS human_accounts
      FROM app_users
    `),
    pool.query(
      `SELECT
         COUNT(*)::int AS signups_in_window,
         COUNT(*) FILTER (WHERE COALESCE(email_verified, FALSE) = TRUE)::int AS window_verified,
         COUNT(*) FILTER (WHERE google_id IS NOT NULL)::int AS window_google
       FROM app_users
       WHERE COALESCE(is_userbot, FALSE) = FALSE AND ${uPred.sql}`,
      uParams
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(signup_country, ''), 'Unknown') AS country, COUNT(*)::int AS signups
       FROM app_users
       WHERE COALESCE(is_userbot, FALSE) = FALSE AND ${uPred.sql}
       GROUP BY 1
       ORDER BY signups DESC
       LIMIT 6`,
      uParams
    ),
  ]);

  const t = totalsRes.rows[0] || {};
  const w = windowRes.rows[0] || {};
  const humans = toNum(t.human_accounts);
  const verifiedPct = pct(t.email_verified, Math.max(1, toNum(t.total_users)));
  const winSignups = toNum(w.signups_in_window);
  const winVerPct = pct(w.window_verified, Math.max(1, winSignups));
  const active7dPct = pct(t.active_7d_humans, Math.max(1, humans));

  let score = 88;
  if (winSignups > 10 && winVerPct < 45) score -= 18;
  if (verifiedPct < 50) score -= 10;
  if (active7dPct < 10 && humans > 50) score -= 8;
  score = clampScore(score, 83);

  const metrics = [
    { label: "Total Users", value: toNum(t.total_users).toLocaleString(), tone: "neutral" },
    { label: "Window Signups", value: winSignups.toLocaleString(), tone: winSignups > 0 ? "good" : "warn" },
    { label: "Email Verified", value: `${verifiedPct}%`, tone: verifiedPct >= 65 ? "good" : "warn" },
    { label: "VIP Members", value: toNum(t.vip_users).toLocaleString(), tone: "good" },
  ];

  const digest = {
    window: win.label,
    totals: t,
    verified_overall_pct: verifiedPct,
    active_7d_human_pct: active7dPct,
    window_signups: {
      count: winSignups,
      verified_count: toNum(w.window_verified),
      verified_pct: winVerPct,
      google_oauth_count: toNum(w.window_google),
    },
    top_signup_countries: geoRes.rows,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `User Growth Audit: ${winSignups.toLocaleString()} Signups (${winVerPct}% Verified) in ${win.label}`,
    executive_summary: `User base totals ${toNum(t.total_users).toLocaleString()} accounts (${toNum(t.vip_users).toLocaleString()} VIP, ${toNum(t.google_oauth_users).toLocaleString()} Google OAuth). Within ${win.label}, ${winSignups.toLocaleString()} new human accounts signed up with a ${winVerPct}% email verification rate; ${active7dPct}% of human accounts were active in the past 7 days.`,
    key_findings: [
      `Signup velocity: ${winSignups.toLocaleString()} human signups in ${win.label} (${pct(w.window_google, Math.max(1, winSignups))}% Google OAuth).`,
      `Overall email verification stands at ${verifiedPct}% (${winVerPct}% for window cohort).`,
    ],
    audit_findings: [
      winVerPct < 55
        ? `Window email verification dropped to ${winVerPct}% — investigate OTP delivery latency or spam folder placement.`
        : `Healthy email verification rate (${winVerPct}%) among new accounts.`,
      `${toNum(t.banned_users)} total banned accounts monitored.`,
    ],
    risks_and_bottlenecks: [
      `Unverified accounts (${Math.max(0, winSignups - toNum(w.window_verified)).toLocaleString()} in window) are gated from interactive likes, comments, and purchases.`,
    ],
    opportunities: [
      "Highlight 1-click Google OAuth where email OTP completion trails.",
    ],
    recommended_actions: [
      {
        priority: winVerPct < 50 ? "HIGH" : "LOW",
        area: "Product",
        action: winVerPct < 50 ? "Audit OTP provider failover logs (Resend/Cloudflare/Brevo) for bounced or delayed signups." : "Retarget verified free users in top signup countries with starter VIP/Stars bundles.",
        expected_impact: "Increases verified MAU and interactive conversion funnel.",
      },
    ],
    confidence_note: `Computed over ${toNum(t.total_users).toLocaleString()} app_users rows.`,
  };

  return { metrics, digest, fallback };
}

async function collectTransactions(win) {
  const tParams = [];
  const tPred = buildRangePredicate("created_at", win, tParams);
  const sParams = [];
  const sPred = buildRangePredicate("created_at", win, sParams);

  const [txRes, stalePendingRes, starsRes, tipsRes, subsRes, cryptoLimits] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'APPROVED' AND expected_amount < 1000)::int AS usd_approved_count,
         COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount < 1000), 0)::float AS usd_approved_sum,
         COUNT(*) FILTER (WHERE status = 'APPROVED' AND expected_amount >= 1000)::int AS ngn_approved_count,
         COALESCE(SUM(expected_amount) FILTER (WHERE status = 'APPROVED' AND expected_amount >= 1000), 0)::float AS ngn_approved_sum,
         COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount < 1000)::int AS usd_pending_count,
         COALESCE(SUM(expected_amount) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount < 1000), 0)::float AS usd_pending_sum,
         COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount >= 1000)::int AS ngn_pending_count,
         COALESCE(SUM(expected_amount) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount >= 1000), 0)::float AS ngn_pending_sum,
         COUNT(*) FILTER (WHERE status = 'EXPIRED' AND expected_amount < 1000)::int AS usd_expired_count,
         COUNT(*) FILTER (WHERE status IN ('FAILED', 'REFUNDED', 'PARTIALLY_PAID') AND expected_amount < 1000)::int AS usd_failed_count,
         COUNT(*) FILTER (WHERE status = 'PENDING' AND expected_amount < 1000 AND (metadata->>'payment_id') IS NULL)::int AS usd_orphan_no_np_id_count
       FROM transactions
       WHERE ${tPred.sql}`,
      tParams
    ),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount < 1000 AND created_at < NOW() - INTERVAL '1 hour')::int AS usd_stuck_over_1h,
        COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount >= 1000 AND created_at < NOW() - INTERVAL '1 hour')::int AS ngn_stuck_over_1h,
        COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND created_at < NOW() - INTERVAL '1 hour')::int AS stuck_over_1h,
        COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND created_at < NOW() - INTERVAL '24 hours')::int AS stuck_over_24h,
        ROUND(COALESCE(MAX(EXTRACT(EPOCH FROM (NOW() - created_at)) / 3600.0) FILTER (WHERE status IN ('PENDING', 'WAITING') AND expected_amount < 1000), 0), 1)::float AS oldest_usd_pending_hours,
        ROUND(COALESCE(MAX(EXTRACT(EPOCH FROM (NOW() - created_at)) / 3600.0) FILTER (WHERE status IN ('PENDING', 'WAITING')), 0), 1)::float AS oldest_pending_hours
      FROM transactions
    `),
    pool.query(
      `SELECT
         COALESCE(SUM(stars_delta) FILTER (WHERE stars_delta > 0), 0)::bigint AS stars_credited,
         COALESCE(SUM(ABS(stars_delta)) FILTER (WHERE stars_delta < 0), 0)::bigint AS stars_spent,
         COUNT(*) FILTER (WHERE tx_type = 'unlock')::int AS ppv_ledger_entries,
         (SELECT COUNT(*)::int FROM app_users WHERE stars_balance < 0 OR earned_stars < 0) AS negative_balance_accounts
       FROM star_ledger
       WHERE ${sPred.sql}`,
      sParams
    ),
    pool.query(
      `SELECT COUNT(*)::int AS tips_count, COALESCE(SUM(stars_amount), 0)::bigint AS tip_stars, COALESCE(SUM(usd_value), 0)::float AS tip_usd
       FROM creator_tips
       WHERE ${sPred.sql}`,
      sParams
    ),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()))::int AS active_subs,
        COUNT(*) FILTER (WHERE status = 'active' AND expires_at BETWEEN NOW() AND NOW() + INTERVAL '7 days')::int AS expiring_7d
      FROM creator_subscriptions
    `),
    fetchCachedCryptoLimits().catch(() => null),
  ]);

  const tx = txRes.rows[0] || {};
  const stale = stalePendingRes.rows[0] || {};
  const st = starsRes.rows[0] || {};
  const tp = tipsRes.rows[0] || {};
  const sb = subsRes.rows[0] || {};

  const usdApp = toNum(tx.usd_approved_sum);
  const ngnApp = toNum(tx.ngn_approved_sum);
  const pendingTotal = toNum(tx.usd_pending_count) + toNum(tx.ngn_pending_count);
  const usdStuck1h = toNum(stale.usd_stuck_over_1h);
  const stuck1h = toNum(stale.stuck_over_1h);
  const negBalances = toNum(st.negative_balance_accounts);

  let score = 92;
  if (negBalances > 0) score -= 25;
  if (usdStuck1h > 5) score -= Math.min(20, usdStuck1h * 2);
  if (toNum(tx.usd_failed_count) > toNum(tx.usd_approved_count) + 5) score -= 10;
  score = clampScore(score, 84);

  const metrics = [
    { label: "Approved USD", value: `$${usdApp.toLocaleString(undefined, { maximumFractionDigits: 2 })}`, tone: "good" },
    { label: "Approved NGN", value: `₦${Math.round(ngnApp).toLocaleString()}`, tone: "good" },
    { label: "USD Pending >1h", value: usdStuck1h.toLocaleString(), tone: usdStuck1h > 3 ? "warn" : "good" },
    { label: "Crypto Min", value: cryptoLimits?.ceil_usd ? `$${cryptoLimits.ceil_usd}` : "n/a", tone: (cryptoLimits?.ceil_usd || 0) > 10 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    fiat_and_crypto: tx,
    pending_sla_audit: stale,
    nowpayments_live_limits: cryptoLimits,
    stars_economy: st,
    creator_tips: tp,
    subscriptions: sb,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Finance Audit: $${usdApp.toLocaleString()} USD & ₦${Math.round(ngnApp).toLocaleString()} NGN Approved (${stuck1h} Stuck >1h)`,
    executive_summary: `Revenue during ${win.label} reached $${usdApp.toLocaleString()} USD (${toNum(tx.usd_approved_count)} txns) and ₦${Math.round(ngnApp).toLocaleString()} NGN (${toNum(tx.ngn_approved_count)} txns). Pending settlement holds ${pendingTotal} checkouts ($${toNum(tx.usd_pending_sum).toLocaleString()} / ₦${Math.round(toNum(tx.ngn_pending_sum)).toLocaleString()}), with ${stuck1h} older than 1 hour. Stars economy credited ${toNum(st.stars_credited).toLocaleString()} Stars and recorded ${toNum(tp.tips_count)} creator tips.`,
    key_findings: [
      `Checkout approvals: ${toNum(tx.usd_approved_count)} USD ($${usdApp.toLocaleString()}) and ${toNum(tx.ngn_approved_count)} NGN (₦${Math.round(ngnApp).toLocaleString()}).`,
      `Active creator subscriptions: ${toNum(sb.active_subs)} (${toNum(sb.expiring_7d)} expiring within 7d).`,
      `Tips & Stars: ${toNum(tp.tips_count)} tips (${toNum(tp.tip_stars).toLocaleString()} Stars) and ${toNum(st.stars_spent).toLocaleString()} Stars spent.`,
    ],
    audit_findings: [
      negBalances > 0
        ? `CRITICAL LEDGER INTEGRITY: ${negBalances} account(s) have negative stars_balance or earned_stars.`
        : "Zero negative-balance anomalies across star_ledger / app_users.",
      `${stuck1h} pending payment(s) stuck >1h (${toNum(stale.stuck_over_24h)} >24h; oldest pending: ${toNum(stale.oldest_pending_hours)}h).`,
    ],
    risks_and_bottlenecks: [
      toNum(sb.expiring_7d) > 0
        ? `${toNum(sb.expiring_7d)} VIP subscriptions expire within 7 days — renewal friction risks MRR dip.`
        : "Low near-term subscription expiry churn.",
    ],
    opportunities: [
      "Audit abandoned crypto/NGN intents older than 1h and clarify Stars top-up bundles in checkout.",
    ],
    recommended_actions: [
      ...(negBalances > 0
        ? [
            {
              priority: "HIGH",
              area: "Finance",
              action: `Audit ${negBalances} account(s) with negative Stars balances immediately via star_ledger.`,
              expected_impact: "Protects wallet & creator payout ledger accuracy.",
            },
          ]
        : []),
      {
        priority: stuck1h > 3 ? "HIGH" : "LOW",
        area: "Finance",
        action: `Reconcile ${stuck1h} pending payment(s) waiting over 1 hour (manual bank transfers / NOWPayments webhooks).`,
        expected_impact: "Prevents paid users from experiencing delayed VIP/Stars activation.",
      },
    ],
    confidence_note: `Audited across transactions, star_ledger, creator_tips, and creator_subscriptions (${win.label}).`,
  };

  return { metrics, digest, fallback };
}

async function collectKyc(win) {
  const kParams = [];
  const kPred = buildRangePredicate("k.created_at", win, kParams);

  const [queueRes, fraudRes, geoRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_all_time,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
        COUNT(*) FILTER (WHERE status = 'verified')::int AS verified_count,
        COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected_count,
        ROUND(COALESCE(MAX(EXTRACT(EPOCH FROM (NOW() - created_at)) / 3600.0) FILTER (WHERE status = 'pending'), 0), 1)::float AS oldest_pending_hours,
        COUNT(*) FILTER (WHERE status = 'pending' AND created_at < NOW() - INTERVAL '24 hours')::int AS pending_over_24h
      FROM creator_kyc_requests
    `),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE k.created_at IS NOT NULL)::int AS window_submissions,
         COUNT(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM creator_kyc_requests k2
           WHERE k2.user_id != k.user_id
             AND ((k.id_front_hash IS NOT NULL AND (k2.id_front_hash = k.id_front_hash OR k2.selfie_hash = k.id_front_hash))
               OR (k.selfie_hash IS NOT NULL AND (k2.id_front_hash = k.selfie_hash OR k2.selfie_hash = k.selfie_hash)))
         ))::int AS duplicate_photo_flags,
         COUNT(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM creator_kyc_requests k3
           WHERE k3.user_id != k.user_id AND k.id_number_normalized IS NOT NULL AND LENGTH(k.id_number_normalized) >= 4
             AND k3.id_type = k.id_type AND k3.id_number_normalized = k.id_number_normalized
         ))::int AS duplicate_id_flags
       FROM creator_kyc_requests k
       WHERE ${kPred.sql}`,
      kParams
    ),
    pool.query(`
      SELECT COALESCE(NULLIF(country, ''), 'Unknown') AS country, COUNT(*)::int AS requests
      FROM creator_kyc_requests
      GROUP BY 1
      ORDER BY requests DESC
      LIMIT 6
    `),
  ]);

  const q = queueRes.rows[0] || {};
  const f = fraudRes.rows[0] || {};
  const pending = toNum(q.pending_count);
  const pending24h = toNum(q.pending_over_24h);
  const oldestHrs = toNum(q.oldest_pending_hours);
  const fraudFlags = toNum(f.duplicate_photo_flags) + toNum(f.duplicate_id_flags);

  let score = 94;
  if (pending24h > 0) score -= Math.min(24, pending24h * 6);
  if (fraudFlags > 0) score -= Math.min(20, fraudFlags * 5);
  if (pending > 10) score -= 10;
  score = clampScore(score, 86);

  const metrics = [
    { label: "Pending KYC", value: pending.toLocaleString(), tone: pending > 5 ? "warn" : "good" },
    { label: "Pending >24h", value: pending24h.toLocaleString(), tone: pending24h === 0 ? "good" : "bad" },
    { label: "Fraud Hash Flags", value: fraudFlags.toLocaleString(), tone: fraudFlags === 0 ? "good" : "bad" },
    { label: "Approval Rate", value: `${pct(q.verified_count, Math.max(1, toNum(q.verified_count) + toNum(q.rejected_count)))}%`, tone: "neutral" },
  ];

  const digest = {
    window: win.label,
    queue_totals: q,
    window_fraud_audit: f,
    top_countries: geoRes.rows,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `KYC Queue Audit: ${pending} Pending (${pending24h} >24h SLA, ${fraudFlags} Duplicate Flags)`,
    executive_summary: `${toNum(q.total_all_time)} cumulative KYC requests (${toNum(q.verified_count)} verified, ${toNum(q.rejected_count)} rejected). Currently ${pending} requests await review (oldest: ${oldestHrs}h, ${pending24h} breaching 24h SLA). Fraud hash checks flagged ${toNum(f.duplicate_photo_flags)} duplicate photos and ${toNum(f.duplicate_id_flags)} duplicate ID numbers in ${win.label}.`,
    key_findings: [
      `Queue backlog: ${pending} pending reviews (${toNum(f.window_submissions)} submitted in ${win.label}).`,
      `Overall verification pass rate: ${pct(q.verified_count, Math.max(1, toNum(q.verified_count) + toNum(q.rejected_count)))}%.`,
    ],
    audit_findings: [
      pending24h > 0
        ? `SLA breach: ${pending24h} creator KYC submission(s) waiting over 24 hours (max ${oldestHrs}h).`
        : "All pending KYC submissions sit within 24h SLA.",
      fraudFlags > 0
        ? `Identity fraud audit flagged ${toNum(f.duplicate_photo_flags)} duplicate photo hashes and ${toNum(f.duplicate_id_flags)} reused ID numbers.`
        : "Zero duplicate photo or ID hash collisions detected in window.",
    ],
    risks_and_bottlenecks: [
      pending > 5 ? "Slow KYC turnaround blocks verified 18+ creators from monetizing and selling Stars content." : "KYC queue turnaround keeps creator onboarding smooth.",
    ],
    opportunities: [
      "Send clear rejection reasons for blurry selfies so legitimate creators resubmit cleanly on first retry.",
    ],
    recommended_actions: [
      {
        priority: pending24h > 0 || fraudFlags > 0 ? "HIGH" : "LOW",
        area: "Trust",
        action: pending24h > 0 ? `Review ${pending24h} SLA-breached KYC requests (${oldestHrs}h oldest wait) first.` : "Maintain 24h review cadence and inspect any flagged duplicate document hashes before approval.",
        expected_impact: "Prevents underage/duplicate account bypass while unlocking legitimate creator revenue.",
      },
    ],
    confidence_note: `Audited across creator_kyc_requests (${toNum(q.total_all_time)} total submissions).`,
  };

  return { metrics, digest, fallback };
}

async function collectSupport(win) {
  const hrs = windowHours(win, 168);
  const [diag, ticketStatsRes, staleTicketsRes] = await Promise.all([
    getDiagnosticsDigestSnapshot(hrs),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'open')::int AS open_tickets,
        COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress_tickets,
        COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::int AS resolved_tickets,
        COUNT(*) FILTER (WHERE status IN ('open', 'in_progress') AND replied_at IS NULL AND created_at < NOW() - INTERVAL '12 hours')::int AS unreplied_over_12h,
        ROUND(COALESCE(MAX(EXTRACT(EPOCH FROM (NOW() - created_at)) / 3600.0) FILTER (WHERE status IN ('open', 'in_progress')), 0), 1)::float AS oldest_open_hours
      FROM user_feedback_tickets
    `),
    pool.query(`
      SELECT category, COUNT(*)::int AS open_count
      FROM user_feedback_tickets
      WHERE status IN ('open', 'in_progress')
      GROUP BY 1
      ORDER BY open_count DESC
      LIMIT 6
    `),
  ]);

  const qoe = diag?.qoe || {};
  const counts = diag?.counts || {};
  const tk = ticketStatsRes.rows[0] || {};
  const totalPlays = toNum(qoe.total_plays);
  const errPct = pct(qoe.playback_errors, Math.max(1, totalPlays));
  const stallPct = pct(qoe.playback_stalls, Math.max(1, totalPlays));
  const unreplied = toNum(tk.unreplied_over_12h);

  let score = 90;
  if (errPct > 3) score -= 22;
  else if (errPct > 1) score -= 9;
  if (stallPct > 4) score -= 12;
  if (toNum(qoe.client_crashes) > 25) score -= 12;
  if (unreplied > 5) score -= 10;
  score = clampScore(score, 82);

  const metrics = [
    { label: "Open Issues", value: toNum(counts.open_issues).toLocaleString(), tone: toNum(counts.open_issues) > 5 ? "warn" : "good" },
    { label: "Open Tickets", value: (toNum(tk.open_tickets) + toNum(tk.in_progress_tickets)).toLocaleString(), tone: toNum(tk.open_tickets) > 5 ? "warn" : "good" },
    { label: "Playback Error %", value: `${errPct}%`, tone: errPct > 2 ? "bad" : "good" },
    { label: "Avg TTFF", value: `${toNum(qoe.avg_ttff_ms)}ms`, tone: toNum(qoe.avg_ttff_ms) > 1500 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    tickets: tk,
    open_tickets_by_category: staleTicketsRes.rows,
    qoe: { ...qoe, playback_error_pct: errPct, playback_stall_pct: stallPct },
    devices: diag?.devices || [],
    top_open_issues: (diag?.topIssues || []).slice(0, 8),
    recent_open_tickets: (diag?.recentTickets || []).slice(0, 6),
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `QoE & Support Audit: ${errPct}% Playback Errors, ${toNum(counts.open_issues)} Issue Groups, ${toNum(tk.open_tickets) + toNum(tk.in_progress_tickets)} Active Tickets`,
    executive_summary: `Over the past ${hrs}h (${win.label}), ${totalPlays.toLocaleString()} plays generated ${toNum(qoe.playback_errors)} playback errors (${errPct}%), ${toNum(qoe.playback_stalls)} stalls (${stallPct}%), and ${toNum(qoe.avg_ttff_ms)}ms average TTFF. Support holds ${toNum(tk.open_tickets)} open and ${toNum(tk.in_progress_tickets)} in-progress tickets (${unreplied} unreplied >12h) alongside ${toNum(counts.open_issues)} open error groups.`,
    key_findings: [
      `Playback QoE: ${errPct}% error rate, ${stallPct}% stall rate, ${toNum(qoe.avg_ttff_ms)}ms TTFF across ${totalPlays.toLocaleString()} plays.`,
      `Client & API stability: ${toNum(qoe.client_crashes)} client crashes and ${toNum(qoe.api_upload_errors)} API/upload errors.`,
    ],
    audit_findings: [
      unreplied > 0
        ? `Ticket SLA alert: ${unreplied} active tickets lack an admin reply after 12+ hours (oldest: ${toNum(tk.oldest_open_hours)}h).`
        : "Support response SLA looks healthy with no aged unreplied tickets.",
      (diag?.topIssues || []).length > 0
        ? `Top unresolved error fingerprint: "${cleanStr(diag.topIssues[0].title, 90)}" (${diag.topIssues[0].occurrence_count} occurrences).`
        : "No recurring open client issue clusters.",
    ],
    risks_and_bottlenecks: [
      errPct > 2 || toNum(qoe.avg_ttff_ms) > 1500
        ? "Playback errors or slow startup latency risk immediate gallery scroll drop-offs."
        : "Playback startup & reliability sit in healthy range.",
    ],
    opportunities: [
      "Auto-resolve stale diagnostics after verifying fixes in production builds.",
    ],
    recommended_actions: [
      {
        priority: errPct > 2 || unreplied > 3 ? "HIGH" : "MEDIUM",
        area: "UX",
        action:
          (diag?.topIssues || []).length > 0
            ? `Resolve highest-impact error "${cleanStr(diag.topIssues[0].title, 90)}" and reply to aged tickets.`
            : "Respond to open user feedback tickets and audit playback stalls by device.",
        expected_impact: "Reduces frustration churn and boosts Trust & Support resolution velocity.",
      },
    ],
    confidence_note: `Grounded in user_activity_events QoE, user_issue_groups, and user_feedback_tickets (${win.label}).`,
  };

  return { metrics, digest, fallback };
}

async function collectModeration(win) {
  const mParams = [];
  const mPred = buildRangePredicate("r.created_at", win, mParams);

  const [queueRes, reasonsRes, repeatRes] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM video_reports WHERE status = 'pending') AS pending_all_time,
         COUNT(*)::int AS window_reports,
         COUNT(*) FILTER (WHERE r.status = 'pending')::int AS window_pending,
         COUNT(*) FILTER (WHERE r.status != 'pending')::int AS window_resolved,
         (SELECT ROUND(COALESCE(MAX(EXTRACT(EPOCH FROM (NOW() - created_at)) / 3600.0) FILTER (WHERE status = 'pending'), 0), 1)::float FROM video_reports) AS oldest_pending_hours
       FROM video_reports r
       WHERE ${mPred.sql}`,
      mParams
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(r.reason, ''), 'Unspecified') AS reason, COUNT(*)::int AS count
       FROM video_reports r
       WHERE ${mPred.sql}
       GROUP BY 1
       ORDER BY count DESC
       LIMIT 6`,
      mParams
    ),
    pool.query(`
      SELECT r.message_id, COUNT(*)::int AS report_count, MAX(r.reason) AS latest_reason
      FROM video_reports r
      WHERE r.status = 'pending'
      GROUP BY r.message_id
      HAVING COUNT(*) >= 2
      ORDER BY report_count DESC
      LIMIT 6
    `),
  ]);

  const q = queueRes.rows[0] || {};
  const pendingAll = toNum(q.pending_all_time);
  const oldestHrs = toNum(q.oldest_pending_hours);
  const repeatFlagged = repeatRes.rows.length;

  let score = 93;
  if (pendingAll > 15) score -= 18;
  else if (pendingAll > 5) score -= 8;
  if (oldestHrs > 24 && pendingAll > 0) score -= 14;
  if (repeatFlagged > 0) score -= Math.min(12, repeatFlagged * 3);
  score = clampScore(score, 85);

  const metrics = [
    { label: "Pending Reports", value: pendingAll.toLocaleString(), tone: pendingAll > 5 ? "warn" : "good" },
    { label: "Window Total", value: toNum(q.window_reports).toLocaleString(), tone: "neutral" },
    { label: "Repeat Flagged", value: repeatFlagged.toLocaleString(), tone: repeatFlagged > 0 ? "bad" : "good" },
    { label: "Oldest Wait", value: `${oldestHrs}h`, tone: oldestHrs > 24 && pendingAll > 0 ? "warn" : "good" },
  ];

  const digest = {
    window: win.label,
    queue: q,
    top_reasons: reasonsRes.rows,
    repeat_flagged_videos: repeatRes.rows,
  };

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Moderation Audit: ${pendingAll} Pending Reports (${repeatFlagged} Repeat-Flagged Videos)`,
    executive_summary: `${toNum(q.window_reports)} video reports arrived during ${win.label} (${toNum(q.window_resolved)} actioned). Across the queue, ${pendingAll} reports remain pending (oldest pending: ${oldestHrs}h), including ${repeatFlagged} video(s) reported multiple times.`,
    key_findings: [
      `Queue state: ${pendingAll} pending reports overall; ${toNum(q.window_reports)} logged in ${win.label}.`,
      reasonsRes.rows[0] ? `Top report reason: ${reasonsRes.rows[0].reason} (${reasonsRes.rows[0].count}).` : "Low report volume in window.",
    ],
    audit_findings: [
      repeatFlagged > 0
        ? `High-risk content alert: ${repeatFlagged} video(s) received >=2 pending reports and need immediate review.`
        : "Zero multi-reporter spike clusters in pending queue.",
      oldestHrs > 24 && pendingAll > 0 ? `SLA notice: oldest pending report is ${oldestHrs}h old.` : "Pending report age remains within 24h SLA.",
    ],
    risks_and_bottlenecks: [
      pendingAll > 10 ? "Accumulating pending reports expose users to flagged clips longer than policy SLA." : "Queue velocity is keeping user-reported media under control.",
    ],
    opportunities: [
      "Prioritize multi-report message_ids first to neutralize repeat safety violations immediately.",
    ],
    recommended_actions: [
      {
        priority: repeatFlagged > 0 || oldestHrs > 24 ? "HIGH" : "LOW",
        area: "Trust",
        action:
          repeatFlagged > 0
            ? `Review repeat-flagged videos first (${repeatRes.rows.map((r) => r.message_id).slice(0, 3).join(", ")}).`
            : "Clear remaining pending reports cleanly.",
        expected_impact: "Protects community safety and domain reputation.",
      },
    ],
    confidence_note: `Evaluated over video_reports queue (${win.label}).`,
  };

  return { metrics, digest, fallback };
}

async function fetchCookiesOverviewSnapshot() {
  const { baseUrl, apiKey } = getEngineClientConfig();
  if (!apiKey) {
    throw new Error("Engine API key is not configured on backend.");
  }
  const resp = await axios.get(`${baseUrl}/api/admin-tasks/cookies/overview`, {
    headers: {
      "Content-Type": "application/json",
      "X-Watermark-Key": apiKey,
    },
    timeout: 20000,
  });
  return resp.data || {};
}

async function collectCookiesAudit(win) {
  let snap;
  try {
    snap = await fetchCookiesOverviewSnapshot();
  } catch (err) {
    const errMsg = cleanStr(err.response?.data?.detail || err.message, 200) || "Engine cookies telemetry unreachable";
    return {
      metrics: [
        { label: "Session Fleet", value: "Unreachable", tone: "bad" },
        { label: "Health Score", value: "20 / 100", tone: "bad" },
      ],
      digest: { error: errMsg, window: win.label },
      fallback: {
        health_score: 20,
        health_grade: "Action Needed",
        headline: "Session Cookies Telemetry Unreachable",
        executive_summary: `Failed to fetch live session telemetry from /api/admin-tasks/cookies/overview: ${errMsg}.`,
        key_findings: [`Engine cookies endpoint error: ${errMsg}`],
        audit_findings: ["Could not verify live session validity, expiry forecasts, or request pressure."],
        risks_and_bottlenecks: ["Blind to suspended, rate-limited, or expiring cookies while engine API is unreachable."],
        opportunities: ["Verify fastapi-twitter health on 94.72.109.109 and rerun the audit."],
        recommended_actions: [
          {
            priority: "HIGH",
            area: "Engine",
            action: "Check fastapi-twitter service status on 94.72.109.109.",
            expected_impact: "Restores real-time cookie health, live probing, and audit visibility.",
          },
        ],
        confidence_note: "Degraded sample — cookies overview endpoint failed.",
      },
    };
  }

  const summary = snap.summary || {};
  const slots = Array.isArray(snap.slots) ? snap.slots : [];
  const alerts = Array.isArray(snap.alerts) ? snap.alerts : [];
  const timeline = Array.isArray(snap.activity_timeline) ? snap.activity_timeline : [];

  const score = clampScore(summary.overall_health_score, 75);
  const healthyCount = toNum(summary.healthy_count);
  const totalSlots = toNum(summary.total_slots, slots.length);
  const criticalCount = toNum(summary.critical_count);
  const expiringSoon = toNum(summary.expiring_soon_count);
  const dupTwids = toNum(summary.duplicate_twid_count);
  const runs24h = toNum(summary.total_runs_24h);
  const estDaily = toNum(summary.total_estimated_daily_runs);
  const rateLimits24h = toNum(summary.rate_limit_hits_24h);

  const unhealthyActiveSlots = slots.filter(
    (s) =>
      ["suspended", "challenged", "logged_out", "expired", "invalid", "missing"].includes(s.session_status) &&
      toNum(s.active_task_count) > 0
  );
  const highPressureSlots = slots.filter((s) => ["high", "critical"].includes(s.pressure_level));
  const expiringSlots = slots.filter((s) => s.expiring_soon || s.expired);

  const metrics = [
    {
      label: "Healthy Sessions",
      value: `${healthyCount} / ${totalSlots}`,
      tone: criticalCount > 0 ? "bad" : healthyCount === totalSlots ? "good" : "warn",
    },
    {
      label: "24h Request Load",
      value: `${runs24h.toLocaleString()} (~${estDaily}/d)`,
      tone: highPressureSlots.length > 0 ? "warn" : "good",
    },
    {
      label: "Expiring <=14d",
      value: String(expiringSoon),
      tone: expiringSoon > 0 ? "warn" : "good",
    },
    {
      label: "Active Alerts",
      value: String(alerts.length),
      tone: criticalCount > 0 ? "bad" : alerts.length > 0 ? "warn" : "good",
    },
  ];

  const digest = {
    window: win.label,
    summary,
    alerts: alerts.slice(0, 12),
    slots: slots.map((s) => ({
      filename: s.filename,
      platform: s.platform,
      role: s.role,
      session_status: s.session_status,
      session_reason: cleanStr(s.session_reason, 160),
      twid: s.twid || null,
      duplicate_twid_with: s.duplicate_twid_with || [],
      cookie_count: s.cookie_count,
      days_until_expiry: s.days_until_expiry,
      age_days: s.age_days,
      active_task_count: s.active_task_count,
      paused_task_count: s.paused_task_count,
      error_task_count: s.error_task_count,
      runs_24h: s.runs_24h,
      estimated_daily_runs: s.estimated_daily_runs,
      pressure_level: s.pressure_level,
      successes_24h: s.successes_24h,
      failures_24h: s.failures_24h,
      rate_limits_24h: s.rate_limits_24h,
      success_rate_pct: s.success_rate_pct,
      cooldown_remaining_sec: s.cooldown_remaining_sec,
    })),
    recent_error_events: timeline.filter((e) => e.status === "error" || e.status === "warning").slice(0, 12),
  };

  const fallbackActions = [];
  if (unhealthyActiveSlots.length > 0) {
    fallbackActions.push({
      priority: "HIGH",
      area: "Sessions",
      action: `Replace or pause tasks on unhealthy active slot(s): ${unhealthyActiveSlots
        .map((s) => `${s.filename} (${s.session_status}, ${s.active_task_count} active tasks)`)
        .join("; ")}.`,
      expected_impact: "Restores blocked scraping/posting pipelines immediately and stops wasted retries.",
    });
  }
  if (dupTwids > 0) {
    fallbackActions.push({
      priority: "HIGH",
      area: "Isolation",
      action: "Assign separate X accounts to scraper vs poster cookie files so no two slots share a twid.",
      expected_impact: "Prevents a single account lock from taking down multiple automation roles simultaneously.",
    });
  }
  if (expiringSlots.length > 0) {
    fallbackActions.push({
      priority: "MEDIUM",
      area: "Expiry",
      action: `Rotate expiring session cookies proactively: ${expiringSlots
        .map((s) => `${s.filename} (${s.days_until_expiry ?? 0}d left)`)
        .join(", ")}.`,
      expected_impact: "Avoids unscheduled authentication drops.",
    });
  }
  if (highPressureSlots.length > 0 || rateLimits24h > 0) {
    fallbackActions.push({
      priority: "MEDIUM",
      area: "Pacing",
      action: `Reduce load on busy cookie slot(s) (${highPressureSlots.map((s) => s.filename).join(", ") || "X scraper"}) by pausing low-yield handles or widening scrape intervals.`,
      expected_impact: "Lowers X/social rate-limit exposure and extends session lifespan.",
    });
  }
  if (fallbackActions.length === 0) {
    fallbackActions.push({
      priority: "LOW",
      area: "Maintenance",
      action: "Run periodic live probes on primary X slots and keep at least one fresh backup cookie ready.",
      expected_impact: "Keeps ingestion pipelines resilient with zero unplanned downtime.",
    });
  }

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `Session Fleet Audit: ${healthyCount}/${totalSlots} Healthy • ${criticalCount} Critical • ${runs24h.toLocaleString()} Runs (24h)`,
    executive_summary: `Across ${totalSlots} managed session cookie slots, ${healthyCount} are healthy, ${toNum(summary.warning_count)} need watch/verification, and ${criticalCount} are in a critical state. Bound automation ran ${runs24h.toLocaleString()} times in the last 24h (~${estDaily}/day projected) with ${rateLimits24h} rate-limit event(s) and ${alerts.length} active risk alert(s).`,
    key_findings: [
      `Active fleet coverage: ${healthyCount}/${totalSlots} slots healthy across X, Instagram, TikTok, and Web.`,
      `Projected daily request volume: ~${estDaily.toLocaleString()} runs/day across ${toNum(summary.total_active_bound_tasks)} active bound tasks.`,
      unhealthyActiveSlots.length > 0
        ? `${unhealthyActiveSlots.length} active slot(s) blocked: ${unhealthyActiveSlots.map((s) => `${s.filename} (${s.session_status})`).join(", ")}.`
        : "Zero active slots currently blocked by suspension or expiry.",
    ],
    audit_findings: [
      dupTwids > 0
        ? `Account isolation warning: ${dupTwids} shared X twid detected across multiple cookie slots.`
        : "Clean account isolation: no duplicate X twid conflicts across active slots.",
      expiringSoon > 0
        ? `Expiry forecast: ${expiringSoon} slot(s) expiring within 14 days.`
        : "Expiry forecast healthy: no critical auth cookies expiring in the next 14 days.",
    ],
    risks_and_bottlenecks: alerts.length > 0
      ? alerts.slice(0, 4).map((a) => `${a.title} — ${a.detail}`)
      : ["No critical session risks detected in the current window."],
    opportunities: [
      "Use per-cookie Live Probe before rotating accounts and Pause Bound Tasks during maintenance to eliminate wasted retry spikes.",
      "Keep scraper and poster roles strictly isolated on separate accounts with staggered intervals.",
    ],
    recommended_actions: fallbackActions,
    confidence_note: `Audited live against all ${totalSlots} managed cookie slots and recent engine telemetry (${win.label}).`,
  };

  return { metrics, digest, fallback };
}

async function fetchAiOpsOverviewSnapshot(windowKey = "7d") {
  const { baseUrl, apiKey } = getEngineClientConfig();
  if (!apiKey) {
    throw new Error("Engine API key not configured on web backend.");
  }
  const winParam = ["24h", "7d", "30d"].includes(windowKey) ? windowKey : "7d";
  const res = await axios.get(`${baseUrl}/api/admin-ai/overview`, {
    params: { window: winParam },
    headers: { "X-Watermark-Key": apiKey, "x-api-key": apiKey },
    timeout: 22000,
  });
  return res.data;
}

async function collectAiOpsAudit(win) {
  let snap = null;
  let fetchErr = null;
  try {
    const wKey = win.key === "24h" || win.key === "30d" ? win.key : "7d";
    snap = await fetchAiOpsOverviewSnapshot(wKey);
  } catch (err) {
    fetchErr = err;
  }

  let reportCounts = { total_all_time: 0, total_7d: 0 };
  try {
    const r = await pool.query(
      `SELECT COUNT(*)::int AS total_all_time,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS total_7d
       FROM admin_ai_reports`
    );
    if (r.rows?.[0]) {
      reportCounts = {
        total_all_time: toNum(r.rows[0].total_all_time),
        total_7d: toNum(r.rows[0].total_7d),
      };
    }
  } catch {}

  if (!snap) {
    const errMsg = cleanStr(fetchErr?.response?.data?.detail || fetchErr?.message || "Engine AI Ops API unreachable", 220);
    return {
      metrics: [
        { label: "AI Ops Status", value: "Unreachable", tone: "bad" },
        { label: "OpenRouter Balance", value: "Unknown", tone: "bad" },
        { label: "Tracked Calls", value: "0", tone: "neutral" },
        { label: "Audit Reports (7d)", value: String(reportCounts.total_7d), tone: "neutral" },
      ],
      digest: { error: errMsg, window: win.label, audit_reports: reportCounts },
      fallback: {
        health_score: 25,
        health_grade: "Action Needed",
        headline: "AI Operations Telemetry Unreachable",
        executive_summary: `Failed to query live AI billing, models, and token telemetry from /api/admin-ai/overview: ${errMsg}.`,
        key_findings: [`Engine AI Ops endpoint error: ${errMsg}`, `Historical AI audit reports saved: ${reportCounts.total_all_time}`],
        audit_findings: ["Unable to inspect OpenRouter credit balance, Groq availability, or model deprecation status."],
        risks_and_bottlenecks: ["Blind to credit depletion, 404 retired models, and token spend spikes while engine AI Ops endpoint is offline."],
        opportunities: ["Verify fastapi-twitter is online on 94.72.109.109 and rerun the AI Ops audit."],
        recommended_actions: [
          {
            priority: "HIGH",
            area: "Engine",
            action: "Verify fastapi-twitter service health on 94.72.109.109.",
            expected_impact: "Restores live billing telemetry, model routing controls, and cost monitoring.",
          },
        ],
        confidence_note: "Degraded sample — engine AI Ops overview endpoint failed.",
      },
    };
  }

  const summary = snap.summary || {};
  const providers = snap.providers || {};
  const orProv = providers.openrouter || {};
  const groqProv = providers.groq || {};
  const budget = snap.budget || {};
  const alerts = Array.isArray(snap.alerts) ? snap.alerts : [];
  const tasks = Array.isArray(snap.tasks) ? snap.tasks : [];
  const models = Array.isArray(snap.models_breakdown) ? snap.models_breakdown : [];
  const deadModels = Array.isArray(snap.deprecated_models) ? snap.deprecated_models : [];

  const score = clampScore(summary.overall_health_score, 80);
  const remUsd = toNum(orProv.remaining_credits_usd);
  const totalCred = toNum(orProv.total_credits_usd);
  const dailyUsd = toNum(orProv.usage_daily_usd);
  const weeklyUsd = toNum(orProv.usage_weekly_usd);
  const monthlyUsd = toNum(orProv.usage_monthly_usd);
  const runwayDays = orProv.projected_runway_days != null ? Number(orProv.projected_runway_days) : null;
  const totalCalls = toNum(summary.total_calls);
  const totalTokens = toNum(summary.total_tokens);
  const errRate = toNum(summary.error_rate_pct);
  const refRate = toNum(summary.refusal_rate_pct);

  const metrics = [
    {
      label: "OpenRouter Balance",
      value: totalCred > 0 ? `$${remUsd.toFixed(2)} / $${totalCred.toFixed(0)}` : `$${remUsd.toFixed(2)}`,
      tone: remUsd <= toNum(budget.low_credit_alert_usd, 5) ? "bad" : remUsd <= 12 ? "warn" : "good",
    },
    {
      label: "Burn (24h / 30d)",
      value: `$${dailyUsd.toFixed(3)} / $${monthlyUsd.toFixed(2)}`,
      tone: budget.budget_status === "exceeded" ? "bad" : budget.budget_status === "warning" ? "warn" : "good",
    },
    {
      label: "Tracked Tokens",
      value: totalTokens >= 1_000_000 ? `${(totalTokens / 1_000_000).toFixed(2)}M` : totalTokens >= 1000 ? `${(totalTokens / 1000).toFixed(1)}K` : String(totalTokens),
      tone: "neutral",
    },
    {
      label: "Dead Models / Alerts",
      value: `${deadModels.length} dead • ${alerts.length} alerts`,
      tone: deadModels.length > 0 ? "bad" : alerts.length > 0 ? "warn" : "good",
    },
  ];

  const digest = {
    window: win.label,
    summary,
    providers: {
      openrouter: {
        status: orProv.status,
        total_credits_usd: totalCred,
        total_usage_usd: toNum(orProv.total_usage_usd),
        remaining_credits_usd: remUsd,
        usage_daily_usd: dailyUsd,
        usage_weekly_usd: weeklyUsd,
        usage_monthly_usd: monthlyUsd,
        projected_runway_days: runwayDays,
        free_daily_remaining: toNum(orProv.free_daily_remaining),
      },
      groq: {
        configured: Boolean(groqProv.configured),
        status: groqProv.status,
        live_catalog_count: toNum(groqProv.live_catalog_count),
        window_calls: toNum(groqProv.window_calls),
      },
    },
    budget,
    audit_reports: reportCounts,
    alerts: alerts.slice(0, 12),
    deprecated_models: deadModels,
    tasks: tasks.map((t) => ({
      id: t.id,
      label: t.label,
      group: t.group,
      service: t.service,
      enabled: t.enabled,
      models: t.models,
      deprecated_count: t.deprecated_count,
      stats: t.stats,
    })),
    top_models: models.slice(0, 15).map((m) => ({
      model: m.model,
      provider: m.provider,
      is_live: m.is_live,
      prompt_per_m: m.prompt_per_m,
      completion_per_m: m.completion_per_m,
      calls: m.calls,
      total_tokens: m.total_tokens,
      cost_usd: m.cost_usd,
      avg_latency_ms: m.avg_latency_ms,
      errors: m.errors,
      refusals: m.refusals,
    })),
  };

  const fallbackActions = [];
  if (deadModels.length > 0) {
    fallbackActions.push({
      priority: "HIGH",
      area: "Reliability",
      action: `Repair ${deadModels.length} deprecated model reference(s): ${deadModels.map((d) => `${d.model} -> ${d.suggested_replacement}`).slice(0, 4).join("; ")}.`,
      expected_impact: "Eliminates 404 model failures and cuts wasted fallback latency across caption and classification pipelines.",
    });
  }
  if (remUsd <= toNum(budget.low_credit_alert_usd, 5) || (runwayDays !== null && runwayDays < 20)) {
    fallbackActions.push({
      priority: "HIGH",
      area: "Finance",
      action: `Top up OpenRouter balance ($${remUsd.toFixed(2)} left; ~${runwayDays ?? "?"}d runway at $${toNum(orProv.avg_daily_burn_usd).toFixed(3)}/day).`,
      expected_impact: "Prevents hard outages across captioning, category routing, payment verification, and admin AI audits.",
    });
  }
  if (refRate >= 5) {
    fallbackActions.push({
      priority: "MEDIUM",
      area: "Quality",
      action: `Safety refusals hit ${refRate}% (${toNum(summary.refusal_count)} calls). Shift creative caption weights toward llama-3.3-70b-instruct, deepseek-chat, and hermes-4-405b.`,
      expected_impact: "Reduces double-billed retry overhead and speeds up publishing.",
    });
  }
  if (fallbackActions.length === 0) {
    fallbackActions.push({
      priority: "LOW",
      area: "Optimization",
      action: "Route high-volume classification and highlight tasks primarily through sub-$0.50/M models (gpt-4o-mini, qwen3.8-flash, deepseek-chat, Groq) while reserving Opus/Astra for deep audits.",
      expected_impact: "Extends OpenRouter credit runway while maintaining top analytical depth.",
    });
  }

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `AI Fleet Audit: $${remUsd.toFixed(2)} OpenRouter Balance • $${monthlyUsd.toFixed(2)}/30d Burn • ${toNum(summary.active_tasks_count)}/${toNum(summary.total_tasks)} Tasks Active`,
    executive_summary: `OpenRouter holds $${remUsd.toFixed(2)} remaining of $${totalCred.toFixed(2)} total credits ($${dailyUsd.toFixed(3)} today, $${weeklyUsd.toFixed(2)} 7d, $${monthlyUsd.toFixed(2)} 30d; ~${runwayDays ?? "∞"}d projected runway). Across ${toNum(summary.total_tasks)} managed AI pipelines (${toNum(summary.active_tasks_count)} active), tracked telemetry logged ${totalCalls.toLocaleString()} calls (${totalTokens.toLocaleString()} tokens, ${errRate}% error rate, ${refRate}% refusal rate) with ${deadModels.length} deprecated model alert(s).`,
    key_findings: [
      `Live OpenRouter credits: $${remUsd.toFixed(2)} remaining (${toNum(orProv.credits_used_pct)}% of $${totalCred.toFixed(2)} used); projected runway ~${runwayDays ?? "∞"} days.`,
      `Burn pace vs guardrails: $${dailyUsd.toFixed(3)}/$${toNum(budget.daily_budget_usd, 2).toFixed(2)} daily cap and $${monthlyUsd.toFixed(2)}/$${toNum(budget.monthly_budget_usd, 25).toFixed(2)} monthly cap.`,
      `Provider health: OpenRouter (${orProv.status || "ok"}, ${toNum(orProv.live_catalog_count)} live models) & Groq (${groqProv.status || "ok"}, ${toNum(groqProv.live_catalog_count)} live models).`,
      `Admin AI Audits: ${reportCounts.total_7d} reports generated in the past 7d (${reportCounts.total_all_time} all-time).`,
    ],
    audit_findings: [
      deadModels.length > 0
        ? `Deprecated model alert: ${deadModels.length} configured model slot(s) are no longer served by live provider catalogs.`
        : "Model catalog hygiene: 100% of configured models across all 9 pipelines are verified live.",
      `Telemetry reliability (${win.label}): ${toNum(summary.success_rate_pct)}% success, ${toNum(summary.fallback_count)} fallback(s), ${toNum(summary.refusal_count)} refusal(s), avg latency ${toNum(summary.avg_latency_ms)}ms.`,
    ],
    risks_and_bottlenecks:
      alerts.length > 0
        ? alerts.slice(0, 4).map((a) => `${a.title} — ${a.detail}`)
        : ["No critical AI spend, deprecation, or reliability bottlenecks detected."],
    opportunities: [
      "Use Live Model Probes in AI Operations to benchmark latency and cost before promoting new models.",
      "Keep Auto-Pause Non-Essential AI configured as a spend circuit breaker when testing high-volume ingestion bursts.",
    ],
    recommended_actions: fallbackActions,
    confidence_note: `Grounded in live OpenRouter credits/key API, live provider model catalogs, engine AI telemetry (${win.label}), and PostgreSQL admin_ai_reports.`,
  };

  return { metrics, digest, fallback };
}

async function collectSeoAudit(win) {
  const wKey = win.key === "24h" || win.key === "30d" ? win.key : "7d";
  const [snap, crawl] = await Promise.all([
    fetchAdminSeoOverview(wKey, { force: true }),
    runSitewideCrawlAudit().catch(() => null),
  ]);

  const s = snap.summary || {};
  const alerts = Array.isArray(snap.alerts) ? snap.alerts : [];
  const crawlFailed = crawl ? toNum(crawl.failed) : 0;
  let score = clampScore(s.overall_seo_score, 80);
  if (crawlFailed > 0) score = Math.max(0, score - Math.min(25, crawlFailed * 8));

  const metrics = [
    {
      label: "Indexable URLs",
      value: toNum(s.total_sitemap_urls).toLocaleString(),
      tone: "good",
    },
    {
      label: "SEO Desc / Duration",
      value: `${toNum(s.seo_desc_pct)}% / ${toNum(s.duration_pct)}%`,
      tone: toNum(s.seo_desc_pct) < 95 || toNum(s.duration_pct) < 85 ? "warn" : "good",
    },
    {
      label: "Organic Share",
      value: `${toNum(s.organic_share_pct)}% (${toNum(s.organic_sessions_window).toLocaleString()})`,
      tone: toNum(s.organic_sessions_window) > 0 ? "good" : "neutral",
    },
    {
      label: "Crawl Suite",
      value: crawl ? `${crawl.passed}/${crawl.total} Pass` : "Skipped",
      tone: crawlFailed > 0 ? "bad" : "good",
    },
  ];

  const digest = {
    window: win.label,
    summary: s,
    alerts: alerts.slice(0, 10),
    categories: (snap.categories || []).slice(0, 10),
    duplicate_captions: (snap.duplicate_captions || []).slice(0, 8),
    organic: {
      channels: snap.organic?.channels || [],
      engines: snap.organic?.engines || [],
      top_landings: (snap.organic?.top_landings || []).slice(0, 10),
    },
    search_demand: {
      top_queries: (snap.search_demand?.top_queries || []).slice(0, 12),
      zero_result_gaps: (snap.search_demand?.zero_result_gaps || []).slice(0, 12),
    },
    bot_telemetry: {
      total_hits: snap.bot_telemetry?.total_hits || 0,
      by_bot: snap.bot_telemetry?.by_bot || {},
      by_status: snap.bot_telemetry?.by_status || {},
      by_route: snap.bot_telemetry?.by_route || {},
    },
    sitewide_crawl: crawl
      ? {
          passed: crawl.passed,
          total: crawl.total,
          failed_checks: crawl.results.filter((r) => !r.passed),
        }
      : null,
  };

  const fallbackActions = [];
  if (crawlFailed > 0 && crawl) {
    const failedLabels = crawl.results.filter((r) => !r.passed).map((r) => `${r.label} (${r.issues.join(", ")})`);
    fallbackActions.push({
      priority: "HIGH",
      area: "Technical SEO",
      action: `Fix ${crawlFailed} failing Googlebot crawl check(s): ${failedLabels.slice(0, 3).join("; ")}.`,
      expected_impact: "Eliminates Google Search Console indexing errors and soft-404 warnings.",
    });
  }
  if (toNum(s.missing_seo_desc) > 0) {
    fallbackActions.push({
      priority: toNum(s.missing_seo_desc) >= 50 ? "HIGH" : "MEDIUM",
      area: "On-Page SEO",
      action: `Run Batch AI SEO Enrich to populate seo_description on ${toNum(s.missing_seo_desc).toLocaleString()} public videos (highest views first).`,
      expected_impact: "Raises unique meta descriptions and Video Sitemap text quality to 100%.",
    });
  }
  if (toNum(s.missing_duration) > 100) {
    fallbackActions.push({
      priority: "MEDIUM",
      area: "Video Rich Results",
      action: `Backfill missing video durations on ${toNum(s.missing_duration).toLocaleString()} public videos (${toNum(s.duration_pct)}% current coverage).`,
      expected_impact: "Unlocks <video:duration> in Google Video Sitemaps and VideoObject JSON-LD rich snippets.",
    });
  }
  if ((snap.search_demand?.zero_result_gaps || []).length > 0) {
    const topGaps = snap.search_demand.zero_result_gaps.slice(0, 4).map((g) => `"${g.query}" (${g.searches})`).join(", ");
    fallbackActions.push({
      priority: "MEDIUM",
      area: "Content & Keywords",
      action: `Capture unmet search demand by optimizing captions/search_phrase and category intros for zero-result queries: ${topGaps}.`,
      expected_impact: "Converts existing search intent into indexed landing pages and higher session retention.",
    });
  }

  const fallback = {
    health_score: score,
    health_grade: gradeForScore(score),
    headline: `SEO Audit: ${toNum(s.total_sitemap_urls).toLocaleString()} Indexable URLs • ${toNum(s.seo_desc_pct)}% Meta • ${crawl ? `${crawl.passed}/${crawl.total}` : "—"} Crawl Pass`,
    executive_summary: `NaijaHomemade exposes ${toNum(s.indexable_video_urls).toLocaleString()} canonical video pages across ${toNum(s.sitemap_video_pages)} video sitemap shards, ${toNum(s.indexable_creators).toLocaleString()} creator profiles, and 12 core pages (${toNum(s.premium_noindex_videos).toLocaleString()} premium videos properly noindexed). Metadata coverage sits at ${toNum(s.seo_desc_pct)}% for SEO descriptions and ${toNum(s.duration_pct)}% for video durations; organic search contributed ${toNum(s.organic_sessions_window).toLocaleString()} sessions (${toNum(s.organic_share_pct)}%) in ${win.label}.`,
    key_findings: [
      `Sitemap footprint: ${toNum(s.total_sitemap_urls).toLocaleString()} total URLs (${toNum(s.indexable_video_urls).toLocaleString()} videos + ${toNum(s.indexable_creators).toLocaleString()} creators + 12 core pages).`,
      `Metadata hygiene: ${toNum(s.seo_desc_pct)}% SEO description coverage (${toNum(s.missing_seo_desc)} missing), ${toNum(s.duration_pct)}% video duration coverage (${toNum(s.missing_duration)} missing), ${toNum(s.creator_bio_pct)}% creator bio coverage.`,
      `Search demand (${win.label}): ${toNum(s.total_searches_window).toLocaleString()} searches across ${toNum(s.unique_queries_window).toLocaleString()} unique queries (${toNum(s.zero_result_rate_pct)}% zero-result rate).`,
      crawl ? `Live Googlebot crawl suite: ${crawl.passed}/${crawl.total} endpoints passed (${crawl.pass_rate_pct}%).` : "Live Googlebot crawl suite not run.",
    ],
    audit_findings: [
      (snap.duplicate_captions || []).length > 0
        ? `Duplicate title signal: ${snap.duplicate_captions.length} caption clusters repeat 4+ times (top: "${snap.duplicate_captions[0].caption_text}" x${snap.duplicate_captions[0].copies}).`
        : "Low duplicate caption duplication across public video pages.",
      `Crawler telemetry since restart: ${toNum(snap.bot_telemetry?.total_hits)} bot hits (${toNum(snap.bot_telemetry?.by_status?.["5xx"])} 5xx errors).`,
    ],
    risks_and_bottlenecks:
      alerts.length > 0
        ? alerts.slice(0, 4).map((a) => `${a.title} — ${a.detail}`)
        : ["No critical technical SEO or crawlability failures detected."],
    opportunities: [
      "Populate search_phrase keywords and unique AI-expanded seo_descriptions on high-view clips to maximize long-tail video discovery.",
      "Target top zero-result internal search queries with customized category headings/intros via the Page Meta Editor.",
    ],
    recommended_actions: fallbackActions,
    confidence_note: `Grounded in live PostgreSQL catalog/search/session metrics (${win.label}) and live Googlebot SSR crawl verification.`,
  };

  return { metrics, digest, fallback };
}

function buildCollectorMap(ctx) {
  return {
    engine_tasks: (win) => collectEngineTasks(win),
    cookies: (win) => collectCookiesAudit(win),
    ai_ops: (win) => collectAiOpsAudit(win),
    seo: (win) => collectSeoAudit(win),
    overview: (win) => collectOverview(win, ctx),
    stories: (win) => collectStories(win),
    downloads: (win, q) => collectDownloads(win, q),
    engagement_likes: (win, q) => collectEngagement("likes", win, q),
    engagement_comments: (win, q) => collectEngagement("comments", win, q),
    engagement_saves: (win, q) => collectEngagement("saves", win, q),
    engagement_follows: (win, q) => collectEngagement("follows", win, q),
    creators: (win) => collectCreators(win),
    userbots: (win) => collectUserbots(win),
    videos: (win) => collectVideos(win),
    users: (win) => collectUsers(win),
    transactions: (win) => collectTransactions(win),
    kyc: (win) => collectKyc(win),
    support: (win) => collectSupport(win),
    moderation: (win) => collectModeration(win),
  };
}

function formatReportRow(row) {
  if (!row) return null;
  let analysis = row.analysis_json || {};
  if (typeof analysis === "string") {
    try {
      analysis = JSON.parse(analysis);
    } catch {
      analysis = {};
    }
  }
  let snapshot = row.metrics_snapshot || {};
  if (typeof snapshot === "string") {
    try {
      snapshot = JSON.parse(snapshot);
    } catch {
      snapshot = {};
    }
  }
  return {
    id: row.id,
    scope: row.scope,
    domain: row.focus_area,
    time_window: row.time_window,
    model_used: row.model_used,
    headline: row.headline,
    summary_text: row.summary_text,
    analysis,
    metrics: Array.isArray(snapshot.metrics) ? snapshot.metrics : [],
    metrics_snapshot: snapshot,
    created_by_username: row.created_by_username || null,
    created_at: row.created_at,
  };
}

export function createAdminAiAuditRouter({ authenticateToken, isAdmin, fetchAdminStatsData, fetchScopedOverviewData }) {
  const router = express.Router();
  const collectors = buildCollectorMap({ fetchAdminStatsData, fetchScopedOverviewData });

  /**
   * GET /api/admin/ai-audit/domains
   */
  router.get("/domains", authenticateToken, isAdmin, (req, res) => {
    res.json({
      success: true,
      domains: Object.values(ADMIN_AI_DOMAINS),
      models: ADMIN_AI_MODEL_CATALOG,
    });
  });

  /**
   * GET /api/admin/ai-audit/models
   */
  router.get("/models", authenticateToken, isAdmin, (req, res) => {
    res.json({ success: true, models: ADMIN_AI_MODEL_CATALOG });
  });

  /**
   * GET /api/admin/ai-audit/summary
   * Latest health score & headline per domain for dashboard awareness.
   */
  router.get("/summary", authenticateToken, isAdmin, async (req, res) => {
    try {
      await ensureBehaviorSchema();
      const { rows } = await pool.query(`
        SELECT DISTINCT ON (r.focus_area)
          r.id, r.focus_area, r.time_window, r.model_used, r.headline,
          r.summary_text, r.analysis_json, r.metrics_snapshot, r.created_at,
          u.username AS created_by_username
        FROM admin_ai_reports r
        LEFT JOIN app_users u ON u.id = r.created_by_admin_id
        WHERE r.scope = 'domain' AND r.target_user_id IS NULL
        ORDER BY r.focus_area, r.created_at DESC
      `);
      const byDomain = {};
      for (const r of rows) {
        byDomain[r.focus_area] = formatReportRow(r);
      }
      return res.json({ success: true, by_domain: byDomain });
    } catch (err) {
      console.error("[ADMIN AI AUDIT SUMMARY ERROR]", err);
      return res.status(500).json({ error: "Failed to load AI audit summaries" });
    }
  });

  /**
   * GET /api/admin/ai-audit/reports?domain=engine_tasks&limit=8
   */
  router.get("/reports", authenticateToken, isAdmin, async (req, res) => {
    try {
      await ensureBehaviorSchema();
      const domain = String(req.query.domain || "").trim().toLowerCase();
      const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 6));

      if (domain && !ADMIN_AI_DOMAINS[domain]) {
        return res.status(400).json({ error: `Unknown audit domain: ${domain}` });
      }

      const params = [];
      let where = "r.scope = 'domain' AND r.target_user_id IS NULL";
      if (domain) {
        params.push(domain);
        where += ` AND r.focus_area = $${params.length}`;
      }
      params.push(limit);

      const { rows } = await pool.query(
        `SELECT r.*, u.username AS created_by_username
         FROM admin_ai_reports r
         LEFT JOIN app_users u ON u.id = r.created_by_admin_id
         WHERE ${where}
         ORDER BY r.created_at DESC
         LIMIT $${params.length}`,
        params
      );

      const reports = rows.map(formatReportRow);
      return res.json({
        success: true,
        domain: domain || null,
        latest: reports[0] || null,
        reports,
      });
    } catch (err) {
      console.error("[ADMIN AI AUDIT REPORTS ERROR]", err);
      return res.status(500).json({ error: "Failed to load AI audit history" });
    }
  });

  /**
   * POST /api/admin/ai-audit/analyze
   * Body: { domain, timeRange, startDate, endDate, forceRefresh }
   */
  router.post("/analyze", authenticateToken, isAdmin, async (req, res) => {
    try {
      await ensureBehaviorSchema();
      const body = req.body || {};
      const domain = String(body.domain || "").trim().toLowerCase();
      const domainSpec = ADMIN_AI_DOMAINS[domain];
      const collector = collectors[domain];
      if (!domainSpec || !collector) {
        return res.status(400).json({ error: `Unsupported AI audit domain: ${domain || "(empty)"}` });
      }

      const win = normalizeAuditQueryWindow(domain, body);
      const forceRefresh = Boolean(body.forceRefresh);
      const preferredModel = normalizePreferredAiModel(body.model || body.preferredModel);

      if (!forceRefresh && win.preset !== "custom") {
        const cacheParams = [domain, win.preset];
        let modelClause = "";
        if (preferredModel) {
          cacheParams.push(preferredModel);
          modelClause = ` AND r.model_used = $${cacheParams.length}`;
        }
        const cached = await pool.query(
          `SELECT r.*, u.username AS created_by_username
           FROM admin_ai_reports r
           LEFT JOIN app_users u ON u.id = r.created_by_admin_id
           WHERE r.scope = 'domain'
             AND r.target_user_id IS NULL
             AND r.focus_area = $1
             AND r.time_window = $2
             ${modelClause}
             AND r.created_at >= NOW() - INTERVAL '3 minutes'
           ORDER BY r.created_at DESC
           LIMIT 1`,
          cacheParams
        );
        if (cached.rows.length > 0) {
          return res.json({
            success: true,
            cached: true,
            report: formatReportRow(cached.rows[0]),
          });
        }
      }

      const collected = await collector(win, body);
      const metrics = Array.isArray(collected?.metrics) ? collected.metrics : [];
      const digest = collected?.digest || {};
      const fallbackAnalysis = collected?.fallback;

      const aiResult = await runExternalAiTelemetryAnalysis({
        scope: "domain",
        focusArea: domain,
        timeRangeLabel: win.label,
        digest,
        preferredModel,
      });

      const modelUsed = aiResult?.modelUsed || "quantitative-baseline-v1";
      const analysis = normalizeDomainAnalysis(aiResult?.analysis, fallbackAnalysis);

      const snapshot = {
        domain,
        domain_label: domainSpec.label,
        domain_group: domainSpec.group,
        window: win,
        requested_model: preferredModel || "auto",
        metrics,
        collected_at: new Date().toISOString(),
      };

      const insertRes = await pool.query(
        `INSERT INTO admin_ai_reports
           (scope, target_user_id, time_window, focus_area, model_used, headline, summary_text, analysis_json, metrics_snapshot, created_by_admin_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)
         RETURNING *`,
        [
          "domain",
          null,
          win.preset,
          domain,
          modelUsed,
          cleanStr(analysis.headline, 300) || `${domainSpec.label} Audit`,
          analysis.executive_summary || "",
          JSON.stringify(analysis),
          JSON.stringify(snapshot),
          req.user?.id || null,
        ]
      );

      const inserted = insertRes.rows[0];
      inserted.created_by_username = req.user?.username || null;

      return res.json({
        success: true,
        cached: false,
        report: formatReportRow(inserted),
      });
    } catch (err) {
      console.error("[ADMIN AI AUDIT ANALYZE ERROR]", err);
      return res.status(500).json({ error: err.message || "Failed to generate AI audit report" });
    }
  });

  return router;
}
