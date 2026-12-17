import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  Eye,
  FileCode2,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import { useScrollLock } from "../utils/scrollLock";
import {
  CF,
  CfStatusPill,
  cfBadgeStyle,
  cfSegmentBtnStyle,
  cfStyles,
} from "./adminTheme";
import AdminAiAuditPanel from "./AdminAiAuditPanel";
import AdminActionReviewModal from "./AdminActionReviewModal";

function getAuthHeaders(withJson = false) {
  const token = localStorage.getItem("auth_token") || localStorage.getItem("token") || "";
  const headers = { Authorization: `Bearer ${token}` };
  if (withJson) headers["Content-Type"] = "application/json";
  return headers;
}

function formatRelTime(isoStr) {
  if (!isoStr) return "never";
  const ts = new Date(isoStr).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 45) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatCooldown(sec) {
  const s = Math.max(0, Number(sec || 0));
  if (s <= 0) return "";
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}m ${r}s` : `${m}m`;
}

function formatInterval(sec) {
  const s = Number(sec || 0);
  if (!s) return "—";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1).replace(/\.0$/, "")}h`;
}

function toneForSessionStatus(status) {
  if (status === "ok") return "success";
  if (["pending", "rate_limited", "unknown"].includes(status)) return "warning";
  return "danger";
}

function toneForPressure(level) {
  if (level === "critical") return "danger";
  if (level === "high") return "warning";
  if (level === "moderate") return "accent";
  return "success";
}

const PLATFORM_META = {
  x: { label: "X / Twitter", short: "X", color: "#e4e4e7", bg: "rgba(255,255,255,0.08)" },
  instagram: { label: "Instagram", short: "IG", color: "#f472b6", bg: "rgba(244,114,182,0.12)" },
  tiktok: { label: "TikTok", short: "TT", color: "#2dd4bf", bg: "rgba(45,212,191,0.12)" },
  web: { label: "Web Crawler", short: "WEB", color: "#93c5fd", bg: "rgba(120,178,224,0.12)" },
};

const PLATFORM_FILTERS = [
  { id: "all", label: "All Platforms" },
  { id: "x", label: "X / Twitter" },
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
  { id: "web", label: "Web" },
];

const ACTIVITY_FILTERS = [
  { id: "all", label: "All Activity" },
  { id: "ok", label: "Successes" },
  { id: "warning", label: "Warnings & Pacing" },
  { id: "error", label: "Errors & Blocks" },
  { id: "admin", label: "Admin Changes" },
];

export default function AdminCookiesTab({
  refreshSignal = 0,
  onCookiesMetaChange = null,
  onOpenTasksTab = null,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [platformFilter, setPlatformFilter] = useState("all");
  const [selectedFilename, setSelectedFilename] = useState("x_scraper_cookies.json");
  const [inspectorTab, setInspectorTab] = useState("tasks"); // tasks | cookies | activity
  const [uploadModalSlot, setUploadModalSlot] = useState(null);

  const [probingFile, setProbingFile] = useState("");
  const [probingAll, setProbingAll] = useState(false);
  const [busySlotAction, setBusySlotAction] = useState("");

  const [activityFilter, setActivityFilter] = useState("all");
  const [activitySearch, setActivitySearch] = useState("");
  const [taskSearch, setTaskSearch] = useState("");

  const fetchOverview = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/overview`, {
        headers: getAuthHeaders(false),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || json?.detail || "Failed to load cookies telemetry");
      setData(json);
      setError("");
      if (typeof onCookiesMetaChange === "function" && json?.summary) {
        onCookiesMetaChange(json.summary);
      }
      setSelectedFilename((prev) => {
        const list = json?.slots || [];
        if (prev && list.some((s) => s.filename === prev)) return prev;
        return list[0]?.filename || "x_scraper_cookies.json";
      });
    } catch (err) {
      setError(err.message || "Could not fetch session cookie health");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onCookiesMetaChange]);

  useEffect(() => {
    fetchOverview(false);
  }, [fetchOverview, refreshSignal]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => fetchOverview(false), 30000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchOverview]);

  const slots = useMemo(() => data?.slots || [], [data]);
  const summary = data?.summary || {};
  const alerts = data?.alerts || [];
  const timeline = data?.activity_timeline || [];

  const filteredSlots = useMemo(() => {
    if (platformFilter === "all") return slots;
    return slots.filter((s) => s.platform === platformFilter);
  }, [slots, platformFilter]);

  const selectedSlot = useMemo(
    () => slots.find((s) => s.filename === selectedFilename) || slots[0] || null,
    [slots, selectedFilename]
  );

  const selectedSlotActivity = useMemo(() => {
    if (!selectedSlot) return [];
    return timeline.filter((e) => e.filename === selectedSlot.filename);
  }, [timeline, selectedSlot]);

  const filteredTimeline = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return timeline.filter((ev) => {
      if (activityFilter === "ok" && ev.status !== "ok") return false;
      if (activityFilter === "warning" && !["warning", "info"].includes(ev.status)) return false;
      if (activityFilter === "error" && ev.status !== "error") return false;
      if (
        activityFilter === "admin" &&
        !["uploaded", "cooldown_cleared", "tasks_paused", "tasks_resumed", "cleared", "live_probe_ok", "live_probe_fail"].includes(ev.event)
      ) {
        return false;
      }
      if (q) {
        const hay = `${ev.filename || ""} ${ev.platform || ""} ${ev.event || ""} ${ev.detail || ""} ${ev.target || ""} ${ev.task_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [timeline, activityFilter, activitySearch]);

  const filteredBoundTasks = useMemo(() => {
    const list = selectedSlot?.bound_tasks || [];
    const q = taskSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((t) =>
      `${t.task_name || ""} ${t.target_handle || ""} ${t.group || ""} ${t.status || ""}`.toLowerCase().includes(q)
    );
  }, [selectedSlot, taskSearch]);

  const handleLiveProbe = async (filename) => {
    if (!filename || probingFile) return;
    setProbingFile(filename);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/probe`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ filename }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || json?.detail || "Live probe failed");
      const ok = json.status === "ok";
      showToast(
        `${filename}: ${json.status?.toUpperCase()} (${json.elapsed_ms || 0}ms) — ${json.reason || ""}`,
        ok ? "success" : json.status === "rate_limited" ? "info" : "error"
      );
      await fetchOverview(false);
    } catch (err) {
      showToast(err.message || "Probe failed", "error");
    } finally {
      setProbingFile("");
    }
  };

  const handleProbeAllExisting = async () => {
    if (probingAll || probingFile) return;
    const targets = slots.filter((s) => s.exists);
    if (targets.length === 0) {
      showToast("No uploaded cookie files found to probe", "info");
      return;
    }
    setProbingAll(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const s of targets) {
        setProbingFile(s.filename);
        try {
          const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/probe`, {
            method: "POST",
            headers: getAuthHeaders(true),
            body: JSON.stringify({ filename: s.filename }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json.status === "ok") okCount += 1;
          else failCount += 1;
        } catch {
          failCount += 1;
        }
      }
      showToast(`Fleet probe finished: ${okCount} healthy, ${failCount} need attention`, failCount > 0 ? "info" : "success");
      await fetchOverview(false);
    } finally {
      setProbingFile("");
      setProbingAll(false);
    }
  };

  const handleResetCooldown = async (filename) => {
    setBusySlotAction(`cooldown:${filename}`);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/reset-cooldown`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ filename }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Failed to clear cooldown");
      showToast(json.message || `Cooldown cleared for ${filename}`, "success");
      await fetchOverview(false);
    } catch (err) {
      showToast(err.message || "Could not clear cooldown", "error");
    } finally {
      setBusySlotAction("");
    }
  };

  const [cookieReview, setCookieReview] = useState(null); // { type: 'pause_tasks'|'clear_cookie', slot, action? }

  const handlePauseOrResumeBoundTasks = (slot, action) => {
    setCookieReview({ type: "pause_tasks", slot, action });
  };

  const executePauseOrResumeBoundTasks = async (slot, action) => {
    setBusySlotAction(`${action}:${slot.filename}`);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/pause-tasks`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ filename: slot.filename, action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Action failed");
      showToast(json.message || "Updated bound tasks", "success");
      setCookieReview(null);
      await fetchOverview(false);
    } catch (err) {
      showToast(err.message || "Could not update bound tasks", "error");
    } finally {
      setBusySlotAction("");
    }
  };

  const handleClearCookie = (slot) => {
    setCookieReview({ type: "clear_cookie", slot });
  };

  const executeClearCookie = async (slot) => {
    setBusySlotAction(`clear:${slot.filename}`);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/clear`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ filename: slot.filename }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Failed to remove cookie");
      showToast(json.message || `Cleared ${slot.filename}`, "success");
      setCookieReview(null);
      await fetchOverview(false);
    } catch (err) {
      showToast(err.message || "Could not remove cookie", "error");
    } finally {
      setBusySlotAction("");
    }
  };

  const nearestExpiryDays = useMemo(() => {
    const vals = slots
      .map((s) => s.days_until_expiry)
      .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
    if (vals.length === 0) return null;
    return Math.min(...vals);
  }, [slots]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* 1. AI OVERVIEW, AUDIT & PROACTIVE RISK ANALYSIS */}
      <AdminAiAuditPanel domain="cookies" defaultExpanded={true} />

      {/* 2. TOP COMMAND HEADER & CONTROLS */}
      <div
        style={{
          ...cfStyles.card,
          padding: "16px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "12px",
              background: CF.accentBg,
              border: `1px solid ${CF.accentBorder}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <KeyRound size={18} color={CF.accent} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: CF.textPrimary }}>
                Session Cookies &amp; Auth Health
              </h2>
              {summary.health_grade && (
                <CfStatusPill
                  tone={
                    summary.health_grade === "Healthy"
                      ? "success"
                      : summary.health_grade === "Watch"
                        ? "warning"
                        : "danger"
                  }
                  label={`${summary.overall_health_score ?? 0}/100 · ${summary.health_grade}`}
                />
              )}
              {data?.service?.ActiveState && (
                <CfStatusPill
                  tone={data.service.ActiveState === "active" ? "success" : "danger"}
                  label={`forwarder: ${data.service.ActiveState}`}
                />
              )}
            </div>
            <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "3px" }}>
              Monitor live session health, expiry forecasts, request load, bound tasks, and hot-reload cookies with zero downtime.
              {data?.generated_at ? ` · Updated ${formatRelTime(data.generated_at)}` : ""}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={handleProbeAllExisting}
            disabled={probingAll || Boolean(probingFile) || loading}
            style={cfStyles.btnPrimary}
            title="Run live read-only session probes across all uploaded cookie slots"
          >
            {probingAll ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={14} />}
            <span>{probingAll ? `Probing ${probingFile || "fleet"}…` : "Probe All Sessions"}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            style={{
              ...cfStyles.btnSecondary,
              borderColor: autoRefresh ? CF.accentBorder : CF.borderSubtle,
              color: autoRefresh ? CF.accent : CF.textSecondary,
            }}
            title="Auto-refresh every 30s"
          >
            <Radio size={13} />
            <span>{autoRefresh ? "Live 30s" : "Paused"}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchOverview(true)}
            disabled={refreshing}
            style={cfStyles.btnSecondary}
          >
            <RefreshCw size={13} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} />
            <span>Refresh</span>
          </button>

          {onOpenTasksTab && (
            <button type="button" onClick={onOpenTasksTab} style={cfStyles.btnSecondary}>
              <Layers size={13} />
              <span>Engine Tasks</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: "12px 16px",
            borderRadius: "14px",
            background: CF.dangerBg,
            border: `1px solid ${CF.dangerBorder}`,
            color: CF.danger,
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => fetchOverview(true)} style={cfStyles.btnSecondary}>
            Retry
          </button>
        </div>
      )}

      {/* 3. EXECUTIVE KPI STRIP */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
          gap: "12px",
        }}
      >
        <KpiCard
          label="Fleet Health"
          value={`${summary.overall_health_score ?? "—"} / 100`}
          sub={`${summary.healthy_count ?? 0} healthy · ${summary.warning_count ?? 0} watch · ${summary.critical_count ?? 0} critical`}
          icon={<ShieldCheck size={15} color={summary.critical_count > 0 ? CF.danger : CF.success} />}
          tone={summary.critical_count > 0 ? "danger" : "success"}
        />
        <KpiCard
          label="Active Sessions"
          value={`${summary.healthy_count ?? 0} / ${summary.total_slots ?? 0}`}
          sub={`${slots.filter((s) => s.exists).length} uploaded · ${slots.filter((s) => !s.exists).length} empty slots`}
          icon={<KeyRound size={15} color={CF.accent} />}
          tone="accent"
        />
        <KpiCard
          label="24h Request Load"
          value={(summary.total_runs_24h ?? 0).toLocaleString()}
          sub={`~${(summary.total_estimated_daily_runs ?? 0).toLocaleString()}/day across ${summary.total_active_bound_tasks ?? 0} active tasks`}
          icon={<Activity size={15} color={CF.textSecondary} />}
          tone="neutral"
        />
        <KpiCard
          label="Expiry Forecast"
          value={
            nearestExpiryDays === null
              ? "—"
              : nearestExpiryDays <= 0
                ? "Expired"
                : `${Math.round(nearestExpiryDays)}d nearest`
          }
          sub={`${summary.expiring_soon_count ?? 0} slot(s) expiring within 14d`}
          icon={<Clock size={15} color={summary.expiring_soon_count > 0 ? CF.warning : CF.success} />}
          tone={summary.expiring_soon_count > 0 ? "warning" : "success"}
        />
        <KpiCard
          label="Risk & Rate Limits"
          value={`${summary.alerts_count ?? 0} Alerts`}
          sub={`${summary.rate_limit_hits_24h ?? 0} rate-limits (24h) · ${summary.duplicate_twid_count ?? 0} shared X IDs`}
          icon={<ShieldAlert size={15} color={summary.alerts_count > 0 ? CF.warning : CF.success} />}
          tone={summary.critical_count > 0 ? "danger" : summary.alerts_count > 0 ? "warning" : "success"}
        />
      </div>

      {/* 4. PROACTIVE EARLY-WARNING ALERTS */}
      {alerts.length > 0 && (
        <div
          style={{
            ...cfStyles.card,
            padding: "14px 16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "13px", fontWeight: 700, color: CF.textPrimary }}>
              <AlertTriangle size={15} color={CF.warning} />
              <span>Proactive Session Risk Signals ({alerts.length})</span>
            </div>
            <span style={{ fontSize: "11.5px", color: CF.textMuted }}>
              Act early to avoid silent scraper downtime or shared account lockouts
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "8px" }}>
            {alerts.map((al, idx) => {
              const isDanger = al.severity === "danger";
              const targetFile = al.filenames?.[0] || null;
              const targetSlot = targetFile ? slots.find((s) => s.filename === targetFile) : null;
              return (
                <div
                  key={`${al.code}-${idx}`}
                  style={{
                    padding: "10px 12px",
                    borderRadius: "12px",
                    background: isDanger ? CF.dangerBg : CF.warningBg,
                    border: `1px solid ${isDanger ? CF.dangerBorder : CF.warningBorder}`,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                      <span style={{ fontSize: "12.5px", fontWeight: 700, color: CF.textPrimary }}>
                        {al.title}
                      </span>
                      <CfStatusPill tone={isDanger ? "danger" : "warning"} label={al.code.replace(/_/g, " ")} />
                    </div>
                    <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "4px", lineHeight: 1.45 }}>
                      {al.detail}
                    </div>
                  </div>
                  {targetSlot && (
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFilename(targetSlot.filename);
                          setUploadModalSlot(targetSlot);
                        }}
                        style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11px" }}
                      >
                        <Upload size={11} />
                        <span>Replace {targetSlot.filename}</span>
                      </button>
                      {targetSlot.active_task_count > 0 && isDanger && (
                        <button
                          type="button"
                          onClick={() => handlePauseOrResumeBoundTasks(targetSlot, "pause")}
                          style={{ ...cfStyles.btnDanger, padding: "5px 10px", fontSize: "11px" }}
                        >
                          <Pause size={11} />
                          <span>Pause {targetSlot.active_task_count} Tasks</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. PLATFORM FILTER BAR */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          {PLATFORM_FILTERS.map((pf) => {
            const count = pf.id === "all" ? slots.length : slots.filter((s) => s.platform === pf.id).length;
            return (
              <button
                key={pf.id}
                type="button"
                onClick={() => setPlatformFilter(pf.id)}
                style={cfSegmentBtnStyle(platformFilter === pf.id)}
              >
                <span>{pf.label}</span>
                <span style={{ opacity: 0.7, fontVariantNumeric: "tabular-nums" }}>({count})</span>
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: "12px", color: CF.textMuted }}>
          Click any session card to inspect bound tasks, masked cookie structure, and activity logs
        </div>
      </div>

      {/* 6. MANAGED SESSION CARDS GRID */}
      {loading && slots.length === 0 ? (
        <div style={{ ...cfStyles.card, display: "flex", alignItems: "center", justifyContent: "center", padding: "48px" }}>
          <Loader2 size={24} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} />
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
            gap: "12px",
          }}
        >
          {filteredSlots.map((slot) => {
            const pMeta = PLATFORM_META[slot.platform] || PLATFORM_META.web;
            const isSelected = selectedSlot?.filename === slot.filename;
            const tone = toneForSessionStatus(slot.session_status);
            const isProbing = probingFile === slot.filename;
            const expiryPct =
              slot.days_until_expiry === null || slot.days_until_expiry === undefined
                ? null
                : Math.max(0, Math.min(100, Math.round((slot.days_until_expiry / 180) * 100)));
            const expiryColor =
              slot.expired || (slot.days_until_expiry !== null && slot.days_until_expiry <= 3)
                ? CF.danger
                : slot.expiring_soon
                  ? CF.warning
                  : CF.success;

            return (
              <div
                key={slot.filename}
                onClick={() => setSelectedFilename(slot.filename)}
                style={{
                  ...cfStyles.card,
                  padding: "15px 16px",
                  cursor: "pointer",
                  borderColor: isSelected
                    ? CF.accentBorder
                    : tone === "danger"
                      ? CF.dangerBorder
                      : CF.borderSubtle,
                  background: isSelected ? CF.bgElevated : CF.bgSurface,
                  display: "flex",
                  flexDirection: "column",
                  gap: "11px",
                }}
              >
                {/* Card Top Header */}
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <span
                        style={{
                          fontSize: "10.5px",
                          fontWeight: 700,
                          padding: "2px 7px",
                          borderRadius: "999px",
                          background: pMeta.bg,
                          color: pMeta.color,
                          letterSpacing: "0.04em",
                        }}
                      >
                        {pMeta.short}
                      </span>
                      <span
                        style={{
                          fontSize: "10.5px",
                          fontWeight: 600,
                          padding: "2px 7px",
                          borderRadius: "999px",
                          background: "rgba(255,255,255,0.04)",
                          color: CF.textSecondary,
                          textTransform: "uppercase",
                        }}
                      >
                        {slot.role}
                      </span>
                      {slot.duplicate_twid_with?.length > 0 && (
                        <CfStatusPill tone="warning" label="Shared ID" />
                      )}
                    </div>
                    <div style={{ fontSize: "14px", fontWeight: 700, color: CF.textPrimary, marginTop: "6px" }}>
                      {slot.label}
                    </div>
                    <div style={{ fontSize: "11.5px", fontFamily: CF.mono, color: CF.textMuted, marginTop: "1px" }}>
                      {slot.filename}
                    </div>
                  </div>
                  <CfStatusPill tone={tone} label={slot.session_status.replace(/_/g, " ")} />
                </div>

                {/* Live Reason / Message */}
                <div
                  style={{
                    fontSize: "12px",
                    color: tone === "danger" ? CF.danger : CF.textSecondary,
                    lineHeight: 1.45,
                    background: CF.bgCanvas,
                    border: `1px solid ${CF.borderSubtle}`,
                    borderRadius: "10px",
                    padding: "8px 10px",
                  }}
                >
                  <div>{slot.session_reason || "No recent verification note."}</div>
                  <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "4px", display: "flex", flexWrap: "wrap", gap: "8px" }}>
                    <span>Checked: {formatRelTime(slot.checked_at)}</span>
                    {slot.updated_at && <span>Updated: {formatRelTime(slot.updated_at)}</span>}
                    {slot.twid && <span style={{ fontFamily: CF.mono }}>twid: {slot.twid}</span>}
                  </div>
                </div>

                {/* Critical Auth Token Badges */}
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  <span style={cfBadgeStyle("neutral")}>{slot.cookie_count} cookies</span>
                  {slot.platform === "x" && (
                    <>
                      <span style={cfBadgeStyle(slot.has_auth_token ? "success" : "danger")}>
                        auth_token {slot.has_auth_token ? "✓" : "✕"}
                      </span>
                      <span style={cfBadgeStyle(slot.has_ct0 ? "success" : "danger")}>
                        ct0 {slot.has_ct0 ? "✓" : "✕"}
                      </span>
                    </>
                  )}
                  {(slot.platform === "instagram" || slot.platform === "tiktok") && (
                    <span style={cfBadgeStyle(slot.has_sessionid ? "success" : "danger")}>
                      sessionid {slot.has_sessionid ? "✓" : "✕"}
                    </span>
                  )}
                  {slot.success_rate_pct !== null && (
                    <span style={cfBadgeStyle(slot.success_rate_pct >= 85 ? "success" : slot.success_rate_pct >= 60 ? "warning" : "danger")}>
                      24h {slot.success_rate_pct}% ok
                    </span>
                  )}
                </div>

                {/* Expiry & Pressure Metrics Row */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <div style={{ background: CF.bgCanvas, borderRadius: "10px", padding: "8px 10px", border: `1px solid ${CF.borderSubtle}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: CF.textMuted }}>
                      <span>Expiry</span>
                      <span style={{ color: expiryColor, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                        {slot.days_until_expiry === null
                          ? "Session"
                          : slot.expired
                            ? "Expired"
                            : `${Math.round(slot.days_until_expiry)}d left`}
                      </span>
                    </div>
                    <div style={{ height: "4px", borderRadius: "999px", background: "rgba(255,255,255,0.06)", marginTop: "6px", overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${expiryPct === null ? (slot.exists ? 100 : 0) : expiryPct}%`,
                          height: "100%",
                          background: expiryColor,
                          borderRadius: "999px",
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ background: CF.bgCanvas, borderRadius: "10px", padding: "8px 10px", border: `1px solid ${CF.borderSubtle}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: CF.textMuted }}>
                      <span>Load ({slot.active_task_count}/{slot.task_count})</span>
                      <span style={{ color: CF.textPrimary, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                        ~{slot.estimated_daily_runs}/d
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "5px", fontSize: "11px" }}>
                      <span style={{ color: CF.textMuted }}>{slot.runs_24h} runs/24h</span>
                      <CfStatusPill tone={toneForPressure(slot.pressure_level)} label={slot.pressure_level} />
                    </div>
                  </div>
                </div>

                {/* Cooldown Banner if Active */}
                {slot.cooldown_remaining_sec > 0 && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "7px 10px",
                      borderRadius: "10px",
                      background: CF.warningBg,
                      border: `1px solid ${CF.warningBorder}`,
                      fontSize: "11.5px",
                      color: CF.warning,
                    }}
                  >
                    <span>Circuit breaker active · {formatCooldown(slot.cooldown_remaining_sec)} remaining</span>
                    <button
                      type="button"
                      disabled={busySlotAction === `cooldown:${slot.filename}`}
                      onClick={() => handleResetCooldown(slot.filename)}
                      style={{
                        background: "rgba(255,255,255,0.1)",
                        border: "none",
                        borderRadius: "999px",
                        color: CF.textPrimary,
                        fontSize: "11px",
                        fontWeight: 600,
                        padding: "4px 9px",
                        cursor: "pointer",
                      }}
                    >
                      Clear
                    </button>
                  </div>
                )}

                {/* Action Footer */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", paddingTop: "2px" }}
                >
                  <button
                    type="button"
                    disabled={!slot.exists || isProbing || probingAll}
                    onClick={() => handleLiveProbe(slot.filename)}
                    style={{
                      ...cfStyles.btnSecondary,
                      padding: "6px 11px",
                      fontSize: "11.5px",
                      opacity: slot.exists ? 1 : 0.45,
                    }}
                  >
                    {isProbing ? (
                      <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                    ) : (
                      <Zap size={12} color={CF.accent} />
                    )}
                    <span>{isProbing ? "Probing…" : slot.can_live_probe ? "Live Probe" : "Validate"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFilename(slot.filename);
                      setUploadModalSlot(slot);
                    }}
                    style={{ ...cfStyles.btnPrimary, padding: "6px 12px", fontSize: "11.5px" }}
                  >
                    <Upload size={12} />
                    <span>{slot.exists ? "Replace" : "Upload"}</span>
                  </button>

                  {slot.task_count > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(busySlotAction)}
                      onClick={() =>
                        handlePauseOrResumeBoundTasks(slot, slot.active_task_count > 0 ? "pause" : "resume")
                      }
                      style={{
                        ...(slot.active_task_count > 0 ? cfStyles.btnSecondary : cfStyles.btnSecondary),
                        padding: "6px 10px",
                        fontSize: "11.5px",
                      }}
                      title={slot.active_task_count > 0 ? "Pause all bound tasks" : "Resume all bound tasks"}
                    >
                      {slot.active_task_count > 0 ? <Pause size={12} /> : <Play size={12} />}
                      <span>{slot.active_task_count > 0 ? "Pause Tasks" : "Resume Tasks"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedFilename(slot.filename)}
                    style={{
                      ...cfStyles.btnSecondary,
                      padding: "6px 10px",
                      fontSize: "11.5px",
                      marginLeft: "auto",
                      borderColor: isSelected ? CF.accentBorder : CF.borderSubtle,
                      color: isSelected ? CF.accent : CF.textSecondary,
                    }}
                  >
                    <Eye size={12} />
                    <span>Inspect</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 7. DEEP SESSION INSPECTOR PANEL */}
      {selectedSlot && (
        <div style={{ ...cfStyles.tableContainer }}>
          <div
            style={{
              ...cfStyles.panelHeader,
              padding: "14px 18px",
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "14.5px", fontWeight: 700, color: CF.textPrimary }}>
                  Inspector: {selectedSlot.label}
                </span>
                <span style={{ fontSize: "12px", fontFamily: CF.mono, color: CF.textMuted }}>
                  {selectedSlot.filename}
                </span>
                <CfStatusPill
                  tone={toneForSessionStatus(selectedSlot.session_status)}
                  label={selectedSlot.session_status.replace(/_/g, " ")}
                />
              </div>
              <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "3px" }}>
                {selectedSlot.description}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => setInspectorTab("tasks")}
                style={cfSegmentBtnStyle(inspectorTab === "tasks")}
              >
                Bound Tasks ({selectedSlot.task_count})
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("cookies")}
                style={cfSegmentBtnStyle(inspectorTab === "cookies")}
              >
                Cookie Structure ({selectedSlot.cookie_count})
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("activity")}
                style={cfSegmentBtnStyle(inspectorTab === "activity")}
              >
                Slot Activity ({selectedSlotActivity.length})
              </button>
              {selectedSlot.exists && (
                <button
                  type="button"
                  disabled={busySlotAction === `clear:${selectedSlot.filename}`}
                  onClick={() => handleClearCookie(selectedSlot)}
                  style={{ ...cfStyles.btnDanger, padding: "6px 11px", fontSize: "11.5px" }}
                >
                  <Trash2 size={12} />
                  <span>Wipe File</span>
                </button>
              )}
            </div>
          </div>

          {/* INSPECTOR TAB A: BOUND TASKS */}
          {inspectorTab === "tasks" && (
            <div style={{ padding: "14px 18px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
                <div style={{ position: "relative", minWidth: "220px", flex: "0 1 320px" }}>
                  <Search size={14} color={CF.textMuted} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)" }} />
                  <input
                    type="text"
                    value={taskSearch}
                    onChange={(e) => setTaskSearch(e.target.value)}
                    placeholder="Filter bound tasks or handles…"
                    style={{ ...cfStyles.input, paddingLeft: "32px", fontSize: "12.5px" }}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: CF.textMuted }}>
                  <span>{selectedSlot.active_task_count} active · {selectedSlot.paused_task_count} paused · {selectedSlot.error_task_count} errors</span>
                  {selectedSlot.task_count > 50 && <span>(showing top 50)</span>}
                </div>
              </div>

              {filteredBoundTasks.length === 0 ? (
                <div style={{ textAlign: "center", padding: "28px 12px", color: CF.textMuted, fontSize: "13px" }}>
                  {selectedSlot.task_count === 0
                    ? "No automation tasks currently reference this cookie file."
                    : "No bound tasks match your search filter."}
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={cfStyles.table}>
                    <thead>
                      <tr>
                        <th style={cfStyles.th}>Task</th>
                        <th style={cfStyles.th}>Status</th>
                        <th style={cfStyles.th}>Interval</th>
                        <th style={cfStyles.th}>24h Runs</th>
                        <th style={cfStyles.th}>Last Run</th>
                        <th style={cfStyles.th}>Last Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBoundTasks.map((t) => (
                        <tr key={t.task_name} style={cfStyles.tr}>
                          <td style={cfStyles.td}>
                            <div style={{ fontWeight: 600, color: CF.textPrimary, fontSize: "12.5px" }}>{t.task_name}</div>
                            {t.target_handle && (
                              <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{t.target_handle}</div>
                            )}
                          </td>
                          <td style={cfStyles.td}>
                            <CfStatusPill
                              tone={
                                t.paused
                                  ? "warning"
                                  : t.status === "error"
                                    ? "danger"
                                    : t.status === "running"
                                      ? "accent"
                                      : "success"
                              }
                              label={t.paused ? "paused" : t.status || "active"}
                            />
                          </td>
                          <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "12px" }}>
                            {formatInterval(t.delay_seconds)}
                          </td>
                          <td style={{ ...cfStyles.td, fontWeight: 600 }}>{t.runs_24h}</td>
                          <td style={{ ...cfStyles.td, color: CF.textSecondary, fontSize: "12px" }}>
                            {formatRelTime(t.last_run_at)}
                          </td>
                          <td style={{ ...cfStyles.td, color: t.last_error ? CF.danger : CF.textMuted, fontSize: "11.5px", maxWidth: "260px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {t.last_error || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* INSPECTOR TAB B: MASKED COOKIE STRUCTURE */}
          {inspectorTab === "cookies" && (
            <div style={{ padding: "14px 18px" }}>
              {selectedSlot.masked_cookies?.length === 0 ? (
                <div style={{ textAlign: "center", padding: "28px 12px", color: CF.textMuted, fontSize: "13px" }}>
                  No cookies loaded in {selectedSlot.filename}. Click <strong>Upload</strong> to populate this slot.
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={cfStyles.table}>
                    <thead>
                      <tr>
                        <th style={cfStyles.th}>Cookie Name</th>
                        <th style={cfStyles.th}>Domain</th>
                        <th style={cfStyles.th}>Value (Masked)</th>
                        <th style={cfStyles.th}>Flags</th>
                        <th style={cfStyles.th}>Expiry</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedSlot.masked_cookies.map((c, idx) => (
                        <tr key={`${c.name}-${idx}`} style={cfStyles.tr}>
                          <td style={cfStyles.td}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ fontFamily: CF.mono, fontWeight: c.is_critical ? 700 : 500, fontSize: "12px" }}>
                                {c.name}
                              </span>
                              {c.is_critical && <CfStatusPill tone="accent" label="critical" />}
                            </div>
                          </td>
                          <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "11.5px", color: CF.textSecondary }}>
                            {c.domain}
                          </td>
                          <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "11.5px", color: CF.textMuted }}>
                            {c.value_preview} ({c.value_length} chars)
                          </td>
                          <td style={cfStyles.td}>
                            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                              {c.httpOnly && <span style={cfBadgeStyle("neutral")}>HttpOnly</span>}
                              {c.secure && <span style={cfBadgeStyle("success")}>Secure</span>}
                              <span style={cfBadgeStyle("neutral")}>{c.sameSite}</span>
                            </div>
                          </td>
                          <td style={{ ...cfStyles.td, fontSize: "12px" }}>
                            {c.days_left === null ? (
                              <span style={{ color: CF.textMuted }}>Session</span>
                            ) : c.is_expired ? (
                              <span style={{ color: CF.danger, fontWeight: 700 }}>Expired</span>
                            ) : (
                              <span style={{ color: c.days_left <= 14 ? CF.warning : CF.textSecondary }}>
                                {Math.round(c.days_left)}d left
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* INSPECTOR TAB C: PER-SLOT ACTIVITY */}
          {inspectorTab === "activity" && (
            <div style={{ padding: "12px 16px" }}>
              {selectedSlotActivity.length === 0 ? (
                <div style={{ textAlign: "center", padding: "28px 12px", color: CF.textMuted, fontSize: "13px" }}>
                  No recent events recorded for {selectedSlot.filename}. Run a <strong>Live Probe</strong> to verify immediately.
                </div>
              ) : (
                <ActivityList events={selectedSlotActivity.slice(0, 40)} />
              )}
            </div>
          )}
        </div>
      )}

      {/* 8. GLOBAL REAL-TIME COOKIE ACTIVITY TIMELINE */}
      <div style={{ ...cfStyles.tableContainer }}>
        <div style={{ ...cfStyles.panelHeader, padding: "14px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Activity size={16} color={CF.accent} />
            <span style={{ fontSize: "14.5px", fontWeight: 700, color: CF.textPrimary }}>
              Live Session &amp; Cookie Activity Stream
            </span>
            <span style={cfBadgeStyle("neutral")}>{filteredTimeline.length} events</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <div style={{ position: "relative", minWidth: "200px" }}>
              <Search size={13} color={CF.textMuted} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
              <input
                type="text"
                value={activitySearch}
                onChange={(e) => setActivitySearch(e.target.value)}
                placeholder="Search logs, handles, errors…"
                style={{ ...cfStyles.input, padding: "6px 12px 6px 30px", fontSize: "12px" }}
              />
            </div>
            <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
              {ACTIVITY_FILTERS.map((af) => (
                <button
                  key={af.id}
                  type="button"
                  onClick={() => setActivityFilter(af.id)}
                  style={{ ...cfSegmentBtnStyle(activityFilter === af.id), padding: "5px 10px", fontSize: "11.5px" }}
                >
                  {af.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div style={{ padding: "10px 16px 16px 16px", maxHeight: "420px", overflowY: "auto" }} className="custom-scrollbar">
          {filteredTimeline.length === 0 ? (
            <div style={{ textAlign: "center", padding: "32px 12px", color: CF.textMuted, fontSize: "13px" }}>
              No cookie activity matches the current filter.
            </div>
          ) : (
            <ActivityList events={filteredTimeline.slice(0, 80)} />
          )}
        </div>
      </div>

      {/* 9. SMART MULTI-FORMAT UPLOAD MODAL */}
      {uploadModalSlot && (
        <CookieUploadModal
          slot={uploadModalSlot}
          onClose={() => setUploadModalSlot(null)}
          onSaved={async () => {
            setUploadModalSlot(null);
            await fetchOverview(false);
          }}
        />
      )}

      {/* 10. DECISION-REVIEW MODALS FOR BOUND TASKS & COOKIE WIPE */}
      {cookieReview?.type === "pause_tasks" && cookieReview.slot && (
        <AdminActionReviewModal
          title={`${cookieReview.action === "pause" ? "Review & Pause" : "Review & Resume"} Tasks Bound to ${cookieReview.slot.filename}`}
          subtitle={`${cookieReview.slot.label} • Platform: ${String(cookieReview.slot.platform || "").toUpperCase()}`}
          tone={cookieReview.action === "pause" ? "danger" : "info"}
          impactSummary={
            cookieReview.action === "pause"
              ? `Pausing stops all ${cookieReview.slot.active_task_count || 0} active tasks listed below from hitting ${cookieReview.slot.platform?.toUpperCase()} using ${cookieReview.slot.filename} until resumed.`
              : `Resuming re-enables all ${cookieReview.slot.paused_task_count || 0} paused tasks listed below on their normal interval schedule.`
          }
          metrics={[
            { label: "Total Bound", value: String(cookieReview.slot.task_count || 0) },
            { label: "Currently Active", value: String(cookieReview.slot.active_task_count || 0), tone: "success" },
            { label: "Currently Paused", value: String(cookieReview.slot.paused_task_count || 0), tone: "warning" },
            { label: "24h Runs", value: String(cookieReview.slot.runs_24h || 0) },
          ]}
          items={(cookieReview.slot.bound_tasks || []).map((t) => ({
            id: t.task_name,
            title: t.task_name,
            subtitle: `${t.group || "task"} • every ${formatInterval(t.delay_seconds)} • ${t.runs_24h || 0} runs/24h${t.target_handle ? ` • @${t.target_handle}` : ""}`,
            detail: t.last_error ? `Last error: ${t.last_error}` : undefined,
            badge: t.paused ? "Paused" : t.status || "active",
            badgeTone: t.paused ? "warning" : t.status === "error" ? "danger" : "success",
          }))}
          confirmLabel={cookieReview.action === "pause" ? "Pause All Bound Tasks" : "Resume All Bound Tasks"}
          busy={busySlotAction === `${cookieReview.action}:${cookieReview.slot.filename}`}
          onClose={() => setCookieReview(null)}
          onConfirm={() => executePauseOrResumeBoundTasks(cookieReview.slot, cookieReview.action)}
        />
      )}

      {cookieReview?.type === "clear_cookie" && cookieReview.slot && (
        <AdminActionReviewModal
          title={`Review & Remove ${cookieReview.slot.filename}?`}
          subtitle={`${cookieReview.slot.label} • Account TWID: ${cookieReview.slot.twid || "—"}`}
          tone="danger"
          impactSummary={`Deletes ${cookieReview.slot.filename} from engine disk and clears its session health record. Bound tasks below will remain blocked until a replacement cookie is uploaded.`}
          metrics={[
            { label: "Status", value: cookieReview.slot.session_status || "unknown", tone: toneForSessionStatus(cookieReview.slot.session_status) },
            { label: "Cookies", value: String(cookieReview.slot.cookie_count || 0) },
            { label: "Expiry", value: cookieReview.slot.days_until_expiry != null ? `${cookieReview.slot.days_until_expiry}d` : "—" },
            { label: "Active Bound Tasks", value: String(cookieReview.slot.active_task_count || 0), tone: cookieReview.slot.active_task_count > 0 ? "danger" : "neutral" },
          ]}
          items={(cookieReview.slot.bound_tasks || []).slice(0, 60).map((t) => ({
            id: t.task_name,
            title: t.task_name,
            subtitle: `${t.group || "task"} • ${t.runs_24h || 0} runs/24h`,
            badge: t.paused ? "Paused" : "Active",
            badgeTone: t.paused ? "neutral" : "danger",
          }))}
          confirmLabel={`Delete ${cookieReview.slot.filename}`}
          busy={busySlotAction === `clear:${cookieReview.slot.filename}`}
          onClose={() => setCookieReview(null)}
          onConfirm={() => executeClearCookie(cookieReview.slot)}
        />
      )}
    </div>
  );
}

function KpiCard({ label, value, sub, icon, tone = "neutral" }) {
  const borderCol =
    tone === "danger"
      ? CF.dangerBorder
      : tone === "warning"
        ? CF.warningBorder
        : CF.borderSubtle;
  return (
    <div
      style={{
        ...cfStyles.card,
        padding: "14px 16px",
        borderColor: borderCol,
        display: "flex",
        flexDirection: "column",
        gap: "6px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
        <span style={{ fontSize: "11.5px", fontWeight: 600, color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.04em" }}>
          {label}
        </span>
        {icon}
      </div>
      <div style={{ fontSize: "20px", fontWeight: 700, color: CF.textPrimary, fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
      <div style={{ fontSize: "11.5px", color: CF.textMuted, lineHeight: 1.35 }}>
        {sub}
      </div>
    </div>
  );
}

function ActivityList({ events = [] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      {events.map((ev, idx) => {
        const tone =
          ev.status === "error"
            ? "danger"
            : ev.status === "warning"
              ? "warning"
              : ev.status === "info"
                ? "accent"
                : "success";
        const pMeta = PLATFORM_META[ev.platform] || PLATFORM_META.web;
        return (
          <div
            key={`${ev.ts || idx}-${ev.filename}-${idx}`}
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "10px",
              padding: "9px 12px",
              borderRadius: "10px",
              background: CF.bgCanvas,
              border: `1px solid ${CF.borderSubtle}`,
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    padding: "1.5px 6px",
                    borderRadius: "999px",
                    background: pMeta.bg,
                    color: pMeta.color,
                  }}
                >
                  {pMeta.short}
                </span>
                <span style={{ fontSize: "11.5px", fontFamily: CF.mono, fontWeight: 600, color: CF.textPrimary }}>
                  {ev.filename}
                </span>
                <CfStatusPill tone={tone} label={(ev.event || "event").replace(/_/g, " ")} />
                {ev.target && (
                  <span style={{ fontSize: "11.5px", color: CF.accent, fontFamily: CF.mono }}>
                    {ev.target}
                  </span>
                )}
              </div>
              <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "4px", lineHeight: 1.4, wordBreak: "break-word" }}>
                {ev.detail || "—"}
              </div>
            </div>
            <div style={{ fontSize: "11px", color: CF.textMuted, whiteSpace: "nowrap", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
              {formatRelTime(ev.at)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CookieUploadModal({ slot, onClose, onSaved }) {
  useScrollLock(true);
  const [rawText, setRawText] = useState("");
  const [loadedName, setLoadedName] = useState("");
  const [saving, setSaving] = useState(false);
  const [probeAfterSave, setProbeAfterSave] = useState(slot.platform === "x");
  const fileRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleFilePick = async (e) => {
    const f = e.target?.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const content = await f.text();
      setRawText(content.trim());
      setLoadedName(f.name);
      showToast(`Loaded ${f.name} — ready to save`, "success");
    } catch {
      showToast("Failed reading selected file", "error");
    }
  };

  const handleSubmit = async () => {
    if (!rawText.trim()) {
      showToast("Upload a cookie file or paste cookies first", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          filename: slot.filename,
          cookies_json: rawText.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || json?.detail || "Failed to save cookies");
      showToast(json.message || `Updated ${slot.filename}`, "success");

      if (probeAfterSave) {
        const pRes = await fetch(`${APP_CONFIG.apiUrl}/api/admin/cookies/probe`, {
          method: "POST",
          headers: getAuthHeaders(true),
          body: JSON.stringify({ filename: slot.filename }),
        });
        const pJson = await pRes.json().catch(() => ({}));
        if (pRes.ok) {
          showToast(
            `Live probe: ${pJson.status?.toUpperCase()} — ${pJson.reason || ""}`,
            pJson.status === "ok" ? "success" : "error"
          );
        }
      }
      await onSaved();
    } catch (err) {
      showToast(err.message || "Could not update session cookies", "error");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      style={{ ...cfStyles.modalOverlay, zIndex: 1000230 }}
      onClick={onClose}
    >
      <div
        className="custom-scrollbar"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...cfStyles.modalBox,
          maxWidth: "680px",
          width: "96%",
          maxHeight: "90dvh",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
        }}
      >
        <div style={{ ...cfStyles.modalHeader, marginBottom: 0 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700, color: CF.textPrimary }}>
              Upload Session Cookies · {slot.label}
            </h3>
            <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "3px", fontFamily: CF.mono }}>
              Target slot: {slot.filename}
            </div>
          </div>
          <button type="button" onClick={onClose} style={cfStyles.iconBtn} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: "10px 12px",
            borderRadius: "10px",
            background: CF.bgCanvas,
            border: `1px solid ${CF.borderSubtle}`,
            fontSize: "12px",
            color: CF.textSecondary,
            lineHeight: 1.5,
          }}
        >
          <strong style={{ color: CF.textPrimary }}>Accepted formats (auto-detected):</strong>
          <div style={{ marginTop: "3px" }}>
            1. Cookie-Editor / Playwright JSON array (<code style={{ color: CF.accent }}>[{"{"}"name": "auth_token", ...{"}"}]</code>)
            <br />
            2. Raw browser Cookie header (<code style={{ color: CF.accent }}>auth_token=...; ct0=...</code>)
            <br />
            3. Base64-encoded cookie string (or single <code style={{ color: CF.accent }}>user:pass:2fa:base64</code> line)
          </div>
        </div>

        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
            <label style={{ fontSize: "12px", fontWeight: 600, color: CF.textSecondary }}>
              Cookie Payload {loadedName ? <span style={{ color: CF.success }}>({loadedName})</span> : null}
            </label>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.txt,application/json,text/plain"
              style={{ display: "none" }}
              onChange={handleFilePick}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              style={{ ...cfStyles.btnSecondary, padding: "6px 12px", fontSize: "11.5px" }}
            >
              <Upload size={13} />
              <span>Load .json / .txt file</span>
            </button>
          </div>
          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (loadedName) setLoadedName("");
            }}
            rows={8}
            placeholder='Paste JSON cookie array, raw Cookie header, or Base64 string...'
            style={{
              ...cfStyles.input,
              fontFamily: CF.mono,
              fontSize: "11.5px",
              resize: "vertical",
              minHeight: "155px",
            }}
          />
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: CF.textSecondary, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={probeAfterSave}
            onChange={(e) => setProbeAfterSave(e.target.checked)}
          />
          <span>
            {slot.platform === "x"
              ? "Run live read-only X session probe immediately after saving"
              : "Validate cookie structure immediately after saving"}
          </span>
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" onClick={onClose} style={cfStyles.btnSecondary}>
            Cancel
          </button>
          <button type="button" onClick={handleSubmit} disabled={saving} style={cfStyles.btnPrimary}>
            {saving ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
            <span>{saving ? (probeAfterSave ? "Saving & Probing…" : "Saving…") : `Save & Hot-Reload ${slot.filename}`}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
