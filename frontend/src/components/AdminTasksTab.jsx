import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Edit3,
  Globe,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  ShieldAlert,
  Sliders,
  Terminal,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showConfirm, showToast } from "../utils/toast";
import { useScrollLock } from "../utils/scrollLock";
import {
  CF,
  CfStatusPill,
  cfBadgeStyle,
  cfCategoryBadgeStyle,
  cfSegmentBtnStyle,
  cfStyles,
} from "./adminTheme";
import AdminAiAuditPanel from "./AdminAiAuditPanel";
import AdminActionReviewModal from "./AdminActionReviewModal";

const GROUP_OPTIONS = [
  { id: "all", label: "All Groups" },
  { id: "forwarders", label: "Forwarders" },
  { id: "api", label: "API Creators" },
  { id: "scrapers", label: "Scrapers" },
  { id: "vip", label: "VIP" },
  { id: "userbots", label: "Userbots" },
  { id: "pipeline", label: "Pipelines" },
  { id: "sorters", label: "Sorters" },
  { id: "grid", label: "Grid Preview" },
];

const STATUS_TONE = {
  running: { tone: "accent", label: "Running" },
  sleeping: { tone: "success", label: "Active / Sleeping" },
  paused: { tone: "warning", label: "Paused" },
  cooldown: { tone: "warning", label: "Cooldown" },
  error: { tone: "danger", label: "Error" },
  idle: { tone: "neutral", label: "Idle" },
  active: { tone: "success", label: "Active" },
};

const ORIGIN_META = {
  static: { tone: "neutral", label: "Static" },
  dynamic_creator: { tone: "accent", label: "Creator" },
  dynamic_userbot: { tone: "success", label: "Userbot" },
};

const CATEGORY_OPTIONS = ["baddies", "knacks", "hotties", "amateurs", "college", "premium", "community"];

const INTERVAL_PRESETS = [
  { label: "30s", sec: 30 },
  { label: "1m", sec: 60 },
  { label: "5m", sec: 300 },
  { label: "20m", sec: 1200 },
  { label: "30m", sec: 1800 },
  { label: "1h", sec: 3600 },
  { label: "2h", sec: 7200 },
  { label: "4h", sec: 14400 },
  { label: "4.8h", sec: 17280 },
  { label: "12h", sec: 43200 },
  { label: "24h", sec: 86400 },
];

function getAuthHeaders(withJson = false) {
  const token = localStorage.getItem("auth_token") || localStorage.getItem("token") || "";
  return {
    Authorization: `Bearer ${token}`,
    ...(withJson ? { "Content-Type": "application/json" } : {}),
  };
}

function formatDuration(sec) {
  const n = Number(sec || 0);
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n < 60) return `${n}s`;
  if (n < 3600) {
    const mins = n / 60;
    return Number.isInteger(mins) ? `${mins}m` : `${mins.toFixed(1)}m`;
  }
  const hrs = n / 3600;
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
}

function formatRelTime(isoStr) {
  if (!isoStr) return "Never";
  const ts = new Date(isoStr).getTime();
  if (Number.isNaN(ts)) return isoStr;
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 0) {
    const ahead = Math.abs(diffSec);
    if (ahead < 60) return `in ${ahead}s`;
    const mins = Math.floor(ahead / 60);
    if (mins < 60) return `in ${mins}m`;
    return `in ${(mins / 60).toFixed(1)}h`;
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function formatChannelValueForInput(val) {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val)) return val.join(", ");
  return String(val);
}

function parseChannelInput(str, baseVal) {
  const raw = String(str ?? "").trim();
  if (!raw) return "";
  if (raw.includes(",") || Array.isArray(baseVal)) {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (/^-?\d+$/.test(s) ? Number(s) : s));
    return parts.length === 1 && !Array.isArray(baseVal) ? parts[0] : parts;
  }
  if (/^-?\d+$/.test(raw)) return Number(raw);
  return raw;
}

function renderTaskStatusPill(task) {
  const meta = STATUS_TONE[task.status] || STATUS_TONE.idle;
  return <CfStatusPill tone={meta.tone} label={meta.label} />;
}

export default function AdminTasksTab({ onOverviewMetaChange, refreshSignal = 0 }) {
  const [subView, setSubView] = useState("tasks"); // "tasks" | "logs" | "routing"
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Filters & Sorting for Tasks view
  const [searchTerm, setSearchTerm] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "error" | "paused" | "running" | "sleeping" | "cooldown" | "overridden"
  const [originFilter, setOriginFilter] = useState("all"); // "all" | "static" | "dynamic_creator" | "dynamic_userbot"
  const [sortBy, setSortBy] = useState("attention"); // "attention" | "recent" | "runs_desc" | "name_asc" | "interval_asc"
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 25;

  // Modals / Drawers
  const [selectedTaskName, setSelectedTaskName] = useState(null);
  const [logModalTask, setLogModalTask] = useState(null); // string | "__ALL__" | null
  const [xCookieModalFile, setXCookieModalFile] = useState(null); // string | null
  const [showRestartReview, setShowRestartReview] = useState(false);

  // Logs View State
  const [logsList, setLogsList] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logTaskFilter, setLogTaskFilter] = useState("");
  const [logLevelFilter, setLogLevelFilter] = useState("all");
  const [logSearchText, setLogSearchText] = useState("");

  // Service Restart / Quick Action Busy State
  const [busyTaskAction, setBusyTaskAction] = useState("");
  const [restartingService, setRestartingService] = useState(false);

  // Destinations & Source Config Editor State
  const [destForm, setDestForm] = useState({});
  const [savingDest, setSavingDest] = useState(false);
  const [activeSourceSection, setActiveSourceSection] = useState("x_target_groups");
  const [activeSourceGroup, setActiveSourceGroup] = useState("zahra_naija");
  const [sourceSearch, setSourceSearch] = useState("");
  const [newSourceId, setNewSourceId] = useState("");
  const [newSourceName, setNewSourceName] = useState("");
  const [savingSource, setSavingSource] = useState(false);

  const pollTimerRef = useRef(null);
  const hasDataRef = useRef(false);

  const fetchOverview = useCallback(async (silent = false) => {
    if (!silent) {
      if (!hasDataRef.current) setLoading(true);
      setRefreshing(true);
    }
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks`, {
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to fetch engine tasks");
      }
      hasDataRef.current = true;
      setData(json);
      setError("");
      if (json.destinations) {
        setDestForm(json.destinations);
      }
      if (typeof onOverviewMetaChange === "function") {
        onOverviewMetaChange(json.summary || null);
      }
    } catch (err) {
      setError(err.message || "Unable to reach engine telemetry");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onOverviewMetaChange]);

  const fetchLogs = useCallback(async ({ task = "", level = "all", search = "", lines = 300 } = {}) => {
    setLogsLoading(true);
    try {
      const qs = new URLSearchParams();
      if (task) qs.set("task", task);
      if (level && level !== "all") qs.set("level", level);
      if (search) qs.set("search", search);
      qs.set("lines", String(lines));
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/logs?${qs.toString()}`, {
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to fetch logs");
      setLogsList(json.logs || []);
    } catch (err) {
      showToast(err.message || "Failed to load logs", "error");
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview(false);
  }, [fetchOverview]);

  useEffect(() => {
    if (refreshSignal > 0) {
      fetchOverview(false);
    }
  }, [refreshSignal, fetchOverview]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    pollTimerRef.current = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fetchOverview(true);
    }, 15000);
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [autoRefresh, fetchOverview]);

  useEffect(() => {
    if (subView !== "logs") return undefined;
    const timer = setTimeout(() => {
      fetchLogs({ task: logTaskFilter, level: logLevelFilter, search: logSearchText, lines: 350 });
    }, 220);
    return () => clearTimeout(timer);
  }, [subView, logTaskFilter, logLevelFilter, logSearchText, fetchLogs]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, groupFilter, statusFilter, originFilter, sortBy]);

  const tasks = useMemo(() => data?.tasks || [], [data?.tasks]);
  const summary = data?.summary || {};
  const service = data?.service || {};
  const sourceConfig = data?.source_config || {};
  const channelLabels = data?.channel_labels || {};
  const recentErrors = data?.recent_errors || [];

  const selectedTask = useMemo(
    () => tasks.find((t) => t.task_name === selectedTaskName) || null,
    [tasks, selectedTaskName]
  );

  const filteredTasks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (groupFilter !== "all" && t.group !== groupFilter) return false;
      if (originFilter !== "all" && t.origin !== originFilter) return false;
      if (statusFilter === "overridden" && !t.has_overrides) return false;
      if (statusFilter !== "all" && statusFilter !== "overridden" && t.status !== statusFilter) return false;

      if (q) {
        const hay = [
          t.task_name,
          t.task_class,
          t.group,
          t.creator_username,
          t.creator_display_name,
          t.state_file,
          t.source_display,
          t.source_label,
          t.dest_display,
          t.dest_label,
          t.last_message,
          JSON.stringify(t.tracker?.pointers || {}),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const rankStatus = { error: 0, paused: 1, running: 2, cooldown: 3, sleeping: 4, idle: 5 };
    list.sort((a, b) => {
      if (sortBy === "attention") {
        const sa = rankStatus[a.status] ?? 9;
        const sb = rankStatus[b.status] ?? 9;
        if (sa !== sb) return sa - sb;
        if (a.has_overrides !== b.has_overrides) return a.has_overrides ? -1 : 1;
        return String(a.task_name).localeCompare(String(b.task_name));
      }
      if (sortBy === "recent") {
        return new Date(b.last_log_at || 0).getTime() - new Date(a.last_log_at || 0).getTime();
      }
      if (sortBy === "runs_desc") {
        return (b.runs_24h || 0) - (a.runs_24h || 0);
      }
      if (sortBy === "interval_asc") {
        return (Number(a.delay_seconds) || 999999) - (Number(b.delay_seconds) || 999999);
      }
      return String(a.task_name).localeCompare(String(b.task_name));
    });
    return list;
  }, [tasks, searchTerm, groupFilter, originFilter, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredTasks.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredTasks, safePage]);

  const handleTaskAction = async (taskName, action, bypassLimit = true) => {
    setBusyTaskAction(`${taskName}:${action}`);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/task/action`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ task_name: taskName, action, bypass_limit: bypassLimit }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Task action failed");

      const labels = {
        pause: "Task paused (live override applied)",
        resume: "Task resumed",
        run_now: "Manual cycle triggered — runs within 5s",
        reset_daily_limit: "24h daily run & quota counters reset",
        clear_overrides: "All runtime overrides cleared",
      };
      showToast(labels[action] || "Action applied", "success");
      await fetchOverview(true);
    } catch (err) {
      showToast(err.message || "Failed to execute action", "error");
    } finally {
      setBusyTaskAction("");
    }
  };

  const handleRestartService = () => {
    setShowRestartReview(true);
  };

  const executeRestartService = async () => {
    setRestartingService(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/service/restart`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Restart failed");
      showToast("telegram-forwarder.service restarted", "success");
      setShowRestartReview(false);
      setTimeout(() => fetchOverview(true), 1800);
    } catch (err) {
      showToast(err.message || "Service restart failed", "error");
    } finally {
      setRestartingService(false);
    }
  };

  const handleSaveDestinations = async (e) => {
    e.preventDefault();
    setSavingDest(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/destinations/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ destinations: destForm }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to update destinations");
      showToast("Global destinations updated live!", "success");
      await fetchOverview(true);
    } catch (err) {
      showToast(err.message || "Save failed", "error");
    } finally {
      setSavingDest(false);
    }
  };

  const handleSourceConfigAction = async (section, group, identifier, action, extra = {}) => {
    setSavingSource(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/source-config/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ section, group, identifier, action, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Source config update failed");
      showToast(`Source pool '${group}' updated`, "success");
      if (action === "add") {
        setNewSourceId("");
        setNewSourceName("");
      }
      await fetchOverview(true);
    } catch (err) {
      showToast(err.message || "Update failed", "error");
    } finally {
      setSavingSource(false);
    }
  };

  const openTaskLogs = (taskName) => {
    setLogModalTask(taskName);
  };

  if (loading && !data) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "80px 0", gap: "10px", color: CF.textSecondary }}>
        <Loader2 size={20} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} />
        <span>Loading live engine tasks & telemetry...</span>
      </div>
    );
  }

  const activeGroupMap = sourceConfig?.[activeSourceSection] || {};
  const availableSourceGroups = Object.keys(activeGroupMap);
  const currentSourceGroupKey = availableSourceGroups.includes(activeSourceGroup)
    ? activeSourceGroup
    : (availableSourceGroups[0] || "");
  const sourceItems = (activeGroupMap[currentSourceGroupKey] || []).filter((item) => {
    if (!sourceSearch.trim()) return true;
    const q = sourceSearch.trim().toLowerCase();
    return (
      String(item.name || "").toLowerCase().includes(q) ||
      String(item.handle || item.telegram_id || "").toLowerCase().includes(q)
    );
  });

  const svcActive = service?.ActiveState === "active";
  const xCookieHealth = data?.x_cookie_health || [];
  const unhealthyXCookies = xCookieHealth.filter((c) =>
    ["suspended", "logged_out", "challenged", "expired", "missing", "invalid"].includes(c.session_status)
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Error Banner if engine unreachable */}
      {error && (
        <div
          style={{
            ...cfStyles.card,
            background: CF.dangerBg,
            borderColor: CF.dangerBorder,
            padding: "12px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", color: CF.textPrimary, fontSize: "13px" }}>
            <AlertTriangle size={16} color={CF.danger} />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => fetchOverview(false)} style={cfStyles.btnSecondary}>
            Retry
          </button>
        </div>
      )}

      {/* Top Service Status & Control Strip */}
      <div
        style={{
          ...cfStyles.card,
          padding: "16px 20px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "14px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", minWidth: 0 }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "12px",
              background: svcActive ? CF.successBg : CF.dangerBg,
              border: `1px solid ${svcActive ? CF.successBorder : CF.dangerBorder}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Server size={18} color={svcActive ? CF.success : CF.danger} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "14px", fontWeight: "700", color: CF.textPrimary, fontFamily: CF.mono }}>
                telegram-forwarder.service
              </span>
              <CfStatusPill
                tone={svcActive ? "success" : "danger"}
                label={svcActive ? `Running • PID ${service.MainPID || "?"}` : service.ActiveState || "Unknown"}
                mono
              />
              {Number(service.NRestarts || 0) > 0 && (
                <span style={cfBadgeStyle("warning")}>{service.NRestarts} restarts</span>
              )}
            </div>
            <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "4px", display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <span>Up since: {service.ExecMainStartTimestamp || "Unknown"}</span>
              {data?.last_engine_line?.message && (
                <span style={{ color: CF.textMuted, fontFamily: CF.mono, fontSize: "11px" }}>
                  • {data.last_engine_line.message}
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            style={{
              ...cfStyles.btnSecondary,
              borderColor: autoRefresh ? CF.accentBorder : CF.borderSubtle,
              color: autoRefresh ? CF.accent : CF.textSecondary,
            }}
            title="Auto-refresh every 15 seconds"
          >
            <Activity size={13} />
            <span>{autoRefresh ? "Live 15s" : "Auto Off"}</span>
          </button>
          <button
            type="button"
            onClick={() => setXCookieModalFile(unhealthyXCookies[0]?.filename || xCookieHealth[0]?.filename || "x_scraper_cookies.json")}
            style={
              unhealthyXCookies.length > 0
                ? { ...cfStyles.btnDanger, borderColor: CF.dangerBorder }
                : cfStyles.btnSecondary
            }
            title="Inspect and update X / Twitter browser session cookies"
          >
            <ShieldAlert size={13} />
            <span>
              X Cookies{unhealthyXCookies.length > 0 ? ` (${unhealthyXCookies.length} blocked)` : ""}
            </span>
          </button>
          <button
            type="button"
            onClick={() => fetchOverview(false)}
            disabled={refreshing}
            style={cfStyles.btnSecondary}
          >
            <RefreshCw size={13} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleRestartService}
            disabled={restartingService}
            style={cfStyles.btnDanger}
          >
            {restartingService ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <RotateCcw size={13} />}
            <span>Restart Daemon</span>
          </button>
        </div>
      </div>

      {/* X Session Cookie Alert Strip when any X cookie session is suspended / expired */}
      {unhealthyXCookies.length > 0 && (
        <div
          style={{
            ...cfStyles.card,
            background: CF.dangerBg,
            borderColor: CF.dangerBorder,
            padding: "14px 18px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
              <ShieldAlert size={16} color={CF.danger} style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "13px", fontWeight: "700", color: CF.textPrimary }}>
                  X / Twitter Scraper Sessions Blocked ({unhealthyXCookies.length} of {xCookieHealth.length} cookie files)
                </div>
                <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "2px" }}>
                  X tasks are paused by the circuit breaker until fresh cookies from an active (non-suspended) X account are uploaded.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setXCookieModalFile(unhealthyXCookies[0].filename)}
              style={cfStyles.btnPrimary}
            >
              Update X Cookies
            </button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {xCookieHealth.map((c) => {
              const isBad = ["suspended", "logged_out", "challenged", "expired", "missing", "invalid"].includes(c.session_status);
              const tone = isBad ? "danger" : c.session_status === "ok" ? "success" : "warning";
              return (
                <button
                  key={c.filename}
                  type="button"
                  onClick={() => setXCookieModalFile(c.filename)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "6px 10px",
                    borderRadius: "8px",
                    background: CF.bgSurface,
                    border: `1px solid ${isBad ? CF.dangerBorder : CF.borderSubtle}`,
                    color: CF.textPrimary,
                    fontSize: "12px",
                    fontFamily: CF.mono,
                    cursor: "pointer",
                  }}
                >
                  <span>{c.filename}</span>
                  <CfStatusPill tone={tone} label={c.session_status} />
                  <span style={{ color: CF.textMuted, fontSize: "11px" }}>
                    {c.task_count} tasks
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))", gap: "12px" }}>
        <div style={cfStyles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: CF.textSecondary, fontSize: "12px" }}>
            <span>Total Configured Tasks</span>
            <Layers size={14} color={CF.textMuted} />
          </div>
          <div style={{ fontSize: "24px", fontWeight: "700", color: CF.textPrimary, marginTop: "6px", fontVariantNumeric: "tabular-nums" }}>
            {(summary.total_tasks || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "4px" }}>
            {summary.by_origin?.static || 0} Static • {summary.by_origin?.dynamic_creator || 0} Creator • {summary.by_origin?.dynamic_userbot || 0} Userbot
          </div>
        </div>

        <div style={cfStyles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: CF.textSecondary, fontSize: "12px" }}>
            <span>Runtime Health</span>
            <CheckCircle2 size={14} color={CF.success} />
          </div>
          <div style={{ fontSize: "24px", fontWeight: "700", color: CF.textPrimary, marginTop: "6px", fontVariantNumeric: "tabular-nums" }}>
            {((summary.by_status?.sleeping || 0) + (summary.by_status?.running || 0) + (summary.by_status?.cooldown || 0)).toLocaleString()}
          </div>
          <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "4px" }}>
            {summary.by_status?.running || 0} running now • {summary.paused_count || 0} paused
          </div>
        </div>

        <div
          onClick={() => {
            setSubView("tasks");
            setStatusFilter(summary.error_count > 0 ? "error" : "all");
          }}
          style={{
            ...cfStyles.card,
            cursor: "pointer",
            borderColor: (summary.error_count || 0) > 0 ? CF.dangerBorder : CF.borderSubtle,
          }}
          title="Click to filter tasks with active errors"
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: CF.textSecondary, fontSize: "12px" }}>
            <span>Tasks With Recent Errors</span>
            <ShieldAlert size={14} color={(summary.error_count || 0) > 0 ? CF.danger : CF.textMuted} />
          </div>
          <div style={{ fontSize: "24px", fontWeight: "700", color: (summary.error_count || 0) > 0 ? CF.danger : CF.textPrimary, marginTop: "6px" }}>
            {summary.error_count || 0}
          </div>
          <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "4px" }}>
            {recentErrors.length} error log lines captured
          </div>
        </div>

        <div style={cfStyles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: CF.textSecondary, fontSize: "12px" }}>
            <span>24h Recorded Runs</span>
            <Clock size={14} color={CF.accent} />
          </div>
          <div style={{ fontSize: "24px", fontWeight: "700", color: CF.textPrimary, marginTop: "6px", fontVariantNumeric: "tabular-nums" }}>
            {(summary.runs_24h_total || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "4px" }}>
            {summary.overridden_count || 0} live runtime overrides active
          </div>
        </div>
      </div>

      {/* AI Overview, Analysis & Audit */}
      <AdminAiAuditPanel
        domain="engine_tasks"
        defaultExpanded={true}
        externalRefreshKey={refreshSignal}
        onActionClick={(act) => {
          const text = `${act?.action || ""} ${act?.area || ""}`.toLowerCase();
          if (text.includes("log") || text.includes("journal") || text.includes("stderr")) {
            setSubView("logs");
          } else if (text.includes("paused")) {
            setSubView("tasks");
            setStatusFilter("paused");
          } else if (text.includes("overrid")) {
            setSubView("tasks");
            setStatusFilter("overridden");
          } else {
            setSubView("tasks");
            setStatusFilter("error");
          }
        }}
      />

      {/* View Switcher */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", background: CF.bgSurface, padding: "5px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}` }}>
          <button type="button" onClick={() => setSubView("tasks")} style={cfSegmentBtnStyle(subView === "tasks")}>
            All Engine Tasks ({tasks.length})
          </button>
          <button type="button" onClick={() => setSubView("logs")} style={cfSegmentBtnStyle(subView === "logs")}>
            Live Log Stream {recentErrors.length > 0 ? `(${recentErrors.length} Err)` : ""}
          </button>
          <button type="button" onClick={() => setSubView("routing")} style={cfSegmentBtnStyle(subView === "routing")}>
            Destinations & Source Pools
          </button>
        </div>

        {summary.overridden_count > 0 && subView === "tasks" && (
          <button
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === "overridden" ? "all" : "overridden"))}
            style={statusFilter === "overridden" ? cfBadgeStyle("accent") : cfStyles.btnSecondary}
          >
            <Sliders size={12} />
            <span>{summary.overridden_count} Overridden</span>
          </button>
        )}
      </div>

      {/* ================================================================ */}
      {/* SUBVIEW 1: TASKS MONITOR & CONTROL TABLE */}
      {/* ================================================================ */}
      {subView === "tasks" && (
        <>
          {/* Filter Toolbar */}
          <div
            style={{
              ...cfStyles.card,
              padding: "14px 18px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ position: "relative", flex: "1 1 260px", minWidth: "210px" }}>
                <Search size={14} color={CF.textMuted} style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)" }} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search task name, channel ID (-100...), @handle, tracker file..."
                  style={{ ...cfStyles.input, paddingLeft: "34px", paddingRight: searchTerm ? "30px" : "12px" }}
                />
                {searchTerm && (
                  <X
                    size={13}
                    color={CF.textMuted}
                    style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", cursor: "pointer" }}
                    onClick={() => setSearchTerm("")}
                  />
                )}
              </div>

              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={cfStyles.select}>
                <option value="all">All Statuses</option>
                <option value="error">Errors ({summary.by_status?.error || 0})</option>
                <option value="paused">Paused ({summary.paused_count || 0})</option>
                <option value="running">Running Now ({summary.by_status?.running || 0})</option>
                <option value="sleeping">Sleeping ({summary.by_status?.sleeping || 0})</option>
                <option value="cooldown">Cooldown / Limit ({summary.by_status?.cooldown || 0})</option>
                <option value="overridden">Live Overridden ({summary.overridden_count || 0})</option>
              </select>

              <select value={originFilter} onChange={(e) => setOriginFilter(e.target.value)} style={cfStyles.select}>
                <option value="all">All Origins</option>
                <option value="static">Static Tasks ({summary.by_origin?.static || 0})</option>
                <option value="dynamic_creator">Dynamic Creators ({summary.by_origin?.dynamic_creator || 0})</option>
                <option value="dynamic_userbot">Dynamic Userbots ({summary.by_origin?.dynamic_userbot || 0})</option>
              </select>

              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={cfStyles.select}>
                <option value="attention">Sort: Attention First</option>
                <option value="recent">Sort: Most Recent Log</option>
                <option value="runs_desc">Sort: 24h Runs (High-Low)</option>
                <option value="interval_asc">Sort: Shortest Interval</option>
                <option value="name_asc">Sort: Name (A-Z)</option>
              </select>
            </div>

            {/* Subsystem Group Filter Pills */}
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              {GROUP_OPTIONS.map((grp) => {
                const cnt = grp.id === "all" ? tasks.length : (summary.by_group?.[grp.id] || 0);
                const active = groupFilter === grp.id;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setGroupFilter(grp.id)}
                    style={{
                      ...cfSegmentBtnStyle(active),
                      padding: "5px 11px",
                      fontSize: "11px",
                      background: active ? CF.accentBg : CF.bgElevated,
                      borderColor: active ? CF.accentBorder : CF.borderSubtle,
                    }}
                  >
                    {grp.label} ({cnt})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tasks Table */}
          <div style={cfStyles.tableContainer}>
            <div style={cfStyles.panelHeader}>
              <div style={{ fontSize: "13px", fontWeight: "600", color: CF.textPrimary }}>
                Showing {paginatedTasks.length} of {filteredTasks.length} matching tasks
              </div>
              <div style={{ fontSize: "11px", color: CF.textMuted }}>
                Click Edit to modify channels, interval, captions, flags, or tracker message ID pointers live.
              </div>
            </div>

            <div className="admin-table-scroll" style={{ overflowX: "auto", width: "100%" }}>
              <table className="cf-table" style={{ ...cfStyles.table, minWidth: "1050px" }}>
                <thead>
                  <tr>
                    <th style={cfStyles.th}>Task & Class</th>
                    <th style={cfStyles.th}>Status</th>
                    <th style={cfStyles.th}>Source → Destination</th>
                    <th style={cfStyles.th}>Schedule & 24h</th>
                    <th style={cfStyles.th}>Tracker Pointer</th>
                    <th style={cfStyles.th}>Latest Activity</th>
                    <th style={{ ...cfStyles.th, textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTasks.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ ...cfStyles.td, textAlign: "center", padding: "48px 20px", color: CF.textMuted }}>
                        No tasks match the current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    paginatedTasks.map((t) => {
                      const originMeta = ORIGIN_META[t.origin] || ORIGIN_META.static;
                      const ptrCount = Object.keys(t.tracker?.pointers || {}).length;
                      const isPausing = busyTaskAction === `${t.task_name}:pause` || busyTaskAction === `${t.task_name}:resume`;
                      const isTriggering = busyTaskAction === `${t.task_name}:run_now`;

                      return (
                        <tr key={t.task_name} style={cfStyles.tr}>
                          <td style={cfStyles.td}>
                            <div style={{ fontWeight: "600", fontSize: "13px", color: CF.textPrimary, lineHeight: 1.35, maxWidth: "270px", wordBreak: "break-word" }}>
                              {t.task_name}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginTop: "5px" }}>
                              <span style={cfBadgeStyle(originMeta.tone)}>{originMeta.label}</span>
                              <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>{t.task_class}</span>
                              {t.has_overrides && <span style={cfBadgeStyle("accent")}>OVERRIDDEN</span>}
                            </div>
                          </td>

                          <td style={cfStyles.td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                              {renderTaskStatusPill(t)}
                              {t.status === "sleeping" && t.next_run_eta && (
                                <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                                  Next {formatRelTime(t.next_run_eta)}
                                </span>
                              )}
                              {t.errors_recent > 0 && t.status !== "error" && (
                                <span style={{ fontSize: "11px", color: CF.warning }}>
                                  {t.errors_recent} err in recent log
                                </span>
                              )}
                            </div>
                          </td>

                          <td style={cfStyles.td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", maxWidth: "260px" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", fontSize: "12px", fontFamily: CF.mono }}>
                                <span style={{ color: CF.textPrimary }} title={t.source_label || ""}>
                                  {t.source_label || t.source_display}
                                </span>
                                <ArrowRight size={12} color={CF.textMuted} style={{ flexShrink: 0 }} />
                                <span style={{ color: CF.accent }} title={t.dest_label || ""}>
                                  {t.dest_label || t.dest_display}
                                </span>
                              </div>
                              <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono, display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                                {t.source_label && <span>{t.source_display}</span>}
                                {t.category && <span style={cfCategoryBadgeStyle(t.category)}>{t.category}</span>}
                              </div>
                            </div>
                          </td>

                          <td style={cfStyles.td}>
                            <div style={{ fontFamily: CF.mono, fontSize: "12px", color: CF.textPrimary, fontWeight: "600" }}>
                              Every {formatDuration(t.delay_seconds)}
                            </div>
                            <div style={{ fontSize: "11px", color: CF.textSecondary, marginTop: "3px" }}>
                              {t.runs_24h} runs/24h
                              {t.creator_posts_24h !== null && (
                                <span style={{ color: t.creator_posts_24h >= (t.max_daily_posts || 5) ? CF.warning : CF.textMuted }}>
                                  {" "}• {t.creator_posts_24h}/{t.max_daily_posts || 5} posts
                                </span>
                              )}
                            </div>
                          </td>

                          <td style={cfStyles.td}>
                            {t.state_file ? (
                              <button
                                type="button"
                                onClick={() => setSelectedTaskName(t.task_name)}
                                style={{
                                  background: CF.bgElevated,
                                  border: `1px solid ${CF.borderSubtle}`,
                                  borderRadius: "10px",
                                  padding: "6px 10px",
                                  textAlign: "left",
                                  cursor: "pointer",
                                  color: CF.textPrimary,
                                  maxWidth: "205px",
                                }}
                                title="Click to inspect & edit tracker pointers"
                              >
                                <div style={{ fontSize: "12px", fontWeight: "700", fontFamily: CF.mono, color: CF.accent }}>
                                  {t.tracker?.primary_last_id !== null && t.tracker?.primary_last_id !== undefined
                                    ? `#${t.tracker.primary_last_id}`
                                    : t.tracker?.cycle_count !== null && t.tracker?.cycle_count !== undefined
                                    ? `Cycle #${t.tracker.cycle_count}`
                                    : t.tracker?.processed_count !== null && t.tracker?.processed_count !== undefined
                                    ? `${t.tracker.processed_count} items`
                                    : "Unset"}
                                  {ptrCount > 1 ? ` (+${ptrCount - 1})` : ""}
                                </div>
                                <div style={{ fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono, marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {t.state_file}
                                </div>
                                {t.tracker?.updated_at && (
                                  <div style={{ fontSize: "10px", color: CF.textSecondary, marginTop: "1px" }}>
                                    Updated {formatRelTime(t.tracker.updated_at)}
                                  </div>
                                )}
                              </button>
                            ) : (
                              <span style={{ fontSize: "11px", color: CF.textMuted }}>Stateless</span>
                            )}
                          </td>

                          <td style={cfStyles.td}>
                            <div style={{ maxWidth: "270px" }}>
                              <div
                                style={{
                                  fontSize: "12px",
                                  color: t.last_level === "error" ? CF.danger : t.last_level === "warning" ? CF.warning : CF.textSecondary,
                                  display: "-webkit-box",
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: "vertical",
                                  overflow: "hidden",
                                  lineHeight: 1.35,
                                }}
                                title={t.last_message || ""}
                              >
                                {t.last_message || "No recent log output in buffer"}
                              </div>
                              {t.last_log_at && (
                                <div style={{ fontSize: "10px", color: CF.textMuted, marginTop: "3px", fontFamily: CF.mono }}>
                                  {formatRelTime(t.last_log_at)}
                                </div>
                              )}
                            </div>
                          </td>

                          <td style={{ ...cfStyles.td, textAlign: "right" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              <button
                                type="button"
                                onClick={() => setSelectedTaskName(t.task_name)}
                                style={cfStyles.iconBtn}
                                title="Edit task settings & tracker pointer"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => openTaskLogs(t.task_name)}
                                style={cfStyles.iconBtn}
                                title="View filtered live logs for this task"
                              >
                                <Terminal size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTaskAction(t.task_name, t.paused ? "resume" : "pause")}
                                disabled={isPausing}
                                style={{
                                  ...cfStyles.iconBtn,
                                  color: t.paused ? CF.success : CF.warning,
                                  borderColor: t.paused ? CF.successBorder : CF.borderSubtle,
                                }}
                                title={t.paused ? "Resume task" : "Pause task"}
                              >
                                {isPausing ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : t.paused ? <Play size={14} /> : <Pause size={14} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTaskAction(t.task_name, "run_now", true)}
                                disabled={isTriggering}
                                style={{ ...cfStyles.iconBtn, color: CF.accent }}
                                title="Run one cycle immediately"
                              >
                                {isTriggering ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={14} />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div style={cfStyles.paginationBar}>
                <div style={{ fontSize: "12px", color: CF.textSecondary }}>
                  Page <strong style={{ color: CF.textPrimary }}>{safePage}</strong> of {totalPages}
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    style={safePage <= 1 ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    style={safePage >= totalPages ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* ================================================================ */}
      {/* SUBVIEW 2: LIVE LOG STREAM & ERROR EXPLORER */}
      {/* ================================================================ */}
      {subView === "logs" && (
        <div style={cfStyles.tableContainer}>
          <div style={cfStyles.panelHeader}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", flex: 1 }}>
              <Terminal size={16} color={CF.accent} />
              <span style={{ fontSize: "14px", fontWeight: "700", color: CF.textPrimary }}>Live Engine Log Explorer</span>
              <input
                type="text"
                placeholder="Filter by task name (e.g. VIP STAR)..."
                value={logTaskFilter}
                onChange={(e) => setLogTaskFilter(e.target.value)}
                style={{ ...cfStyles.input, maxWidth: "240px", padding: "7px 12px" }}
              />
              <input
                type="text"
                placeholder="Search message text..."
                value={logSearchText}
                onChange={(e) => setLogSearchText(e.target.value)}
                style={{ ...cfStyles.input, maxWidth: "220px", padding: "7px 12px" }}
              />
              <select value={logLevelFilter} onChange={(e) => setLogLevelFilter(e.target.value)} style={cfStyles.select}>
                <option value="all">All Levels</option>
                <option value="errors">Errors Only</option>
                <option value="warnings">Warnings & Errors</option>
                <option value="success">Successes</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => fetchLogs({ task: logTaskFilter, level: logLevelFilter, search: logSearchText, lines: 400 })}
              disabled={logsLoading}
              style={cfStyles.btnPrimary}
            >
              {logsLoading ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <RefreshCw size={13} />}
              <span>Query Logs</span>
            </button>
          </div>

          <div style={{ maxHeight: "65vh", overflowY: "auto", padding: "12px 16px", fontFamily: CF.mono, fontSize: "12px", background: CF.bgCanvas }}>
            {logsLoading && logsList.length === 0 ? (
              <div style={{ padding: "40px", textAlign: "center", color: CF.textMuted }}>Scanning forwarder logs...</div>
            ) : logsList.length === 0 ? (
              <div style={{ padding: "40px", textAlign: "center", color: CF.textMuted }}>No matching log lines in buffer.</div>
            ) : (
              logsList.map((entry, idx) => {
                const msgColor =
                  entry.level === "error"
                    ? CF.danger
                    : entry.level === "warning"
                    ? CF.warning
                    : entry.level === "success"
                    ? CF.success
                    : CF.textSecondary;
                return (
                  <div
                    key={`${entry.raw_ts}-${idx}`}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "145px 240px 1fr",
                      gap: "12px",
                      padding: "6px 8px",
                      borderBottom: `1px solid ${CF.borderSubtle}`,
                      alignItems: "start",
                    }}
                  >
                    <span style={{ color: CF.textMuted, fontSize: "11px", whiteSpace: "nowrap" }}>{entry.raw_ts}</span>
                    <button
                      type="button"
                      onClick={() => setLogTaskFilter(entry.task_name)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        textAlign: "left",
                        color: CF.accent,
                        cursor: "pointer",
                        fontFamily: CF.mono,
                        fontSize: "11px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={entry.task_name}
                    >
                      [{entry.task_name}]
                    </button>
                    <span style={{ color: msgColor, wordBreak: "break-word", lineHeight: 1.45 }}>{entry.message}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* SUBVIEW 3: DESTINATIONS & SOURCE POOLS */}
      {/* ================================================================ */}
      {subView === "routing" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "18px" }}>
          {/* Global Destinations Card */}
          <form onSubmit={handleSaveDestinations} style={{ ...cfStyles.card, display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary }}>Global Destinations</h3>
                <p style={{ margin: "3px 0 0", fontSize: "12px", color: CF.textSecondary }}>
                  Controls `data/destinations.json` (`MAIN_CHANNEL` & `VIP_CHANNEL` live targets).
                </p>
              </div>
              <Globe size={18} color={CF.accent} />
            </div>

            {Object.entries(destForm).map(([k, v]) => (
              <div key={k}>
                <label style={{ display: "block", fontSize: "11px", fontWeight: "600", color: CF.textSecondary, marginBottom: "5px", fontFamily: CF.mono }}>
                  {k}
                </label>
                <input
                  type="text"
                  value={v ?? ""}
                  onChange={(e) => setDestForm((prev) => ({ ...prev, [k]: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            ))}

            <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: "6px" }}>
              <button type="submit" disabled={savingDest} style={cfStyles.btnPrimary}>
                {savingDest ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={13} />}
                <span>Save Global Destinations</span>
              </button>
            </div>
          </form>

          {/* Source Config Pools Card */}
          <div style={{ ...cfStyles.card, display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary }}>Source Pools (`source_config.json`)</h3>
                <p style={{ margin: "3px 0 0", fontSize: "12px", color: CF.textSecondary }}>
                  Toggle, add, or remove X scraper handles & Telegram source channels live.
                </p>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => setActiveSourceSection("x_target_groups")}
                  style={cfSegmentBtnStyle(activeSourceSection === "x_target_groups")}
                >
                  X Target Groups
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSourceSection("telegram_source_groups")}
                  style={cfSegmentBtnStyle(activeSourceSection === "telegram_source_groups")}
                >
                  TG Source Groups
                </button>
              </div>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <select value={currentSourceGroupKey} onChange={(e) => setActiveSourceGroup(e.target.value)} style={cfStyles.select}>
                {availableSourceGroups.map((g) => (
                  <option key={g} value={g}>
                    {g} ({(activeGroupMap[g] || []).length})
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Filter sources..."
                value={sourceSearch}
                onChange={(e) => setSourceSearch(e.target.value)}
                style={{ ...cfStyles.input, flex: 1, minWidth: "140px", padding: "7px 12px" }}
              />
            </div>

            {/* Add New Source Item */}
            {currentSourceGroupKey && (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  placeholder={activeSourceSection === "x_target_groups" ? "X handle (e.g. username)" : "Telegram ID (-100...)"}
                  value={newSourceId}
                  onChange={(e) => setNewSourceId(e.target.value)}
                  style={{ ...cfStyles.input, flex: "1 1 160px", padding: "8px 12px", fontFamily: CF.mono }}
                />
                <input
                  type="text"
                  placeholder="Label / Name (optional)"
                  value={newSourceName}
                  onChange={(e) => setNewSourceName(e.target.value)}
                  style={{ ...cfStyles.input, flex: "1 1 140px", padding: "8px 12px" }}
                />
                <button
                  type="button"
                  disabled={!newSourceId.trim() || savingSource}
                  onClick={() =>
                    handleSourceConfigAction(activeSourceSection, currentSourceGroupKey, newSourceId.trim(), "add", {
                      name: newSourceName.trim() || undefined,
                      enabled: true,
                    })
                  }
                  style={cfStyles.btnPrimary}
                >
                  <Plus size={13} /> Add
                </button>
              </div>
            )}

            <div style={{ maxHeight: "340px", overflowY: "auto", border: `1px solid ${CF.borderSubtle}`, borderRadius: "12px" }}>
              {sourceItems.length === 0 ? (
                <div style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "12px" }}>
                  No items in this group.
                </div>
              ) : (
                sourceItems.map((item) => {
                  const idVal = item.handle ?? item.telegram_id;
                  const enabled = item.enabled !== false;
                  return (
                    <div
                      key={String(idVal)}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "9px 12px",
                        borderBottom: `1px solid ${CF.borderSubtle}`,
                        gap: "8px",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "12px", fontWeight: "600", color: enabled ? CF.textPrimary : CF.textMuted }}>
                          {item.name || String(idVal)}
                        </div>
                        <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                          {activeSourceSection === "x_target_groups" ? `@${idVal}` : String(idVal)}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <button
                          type="button"
                          disabled={savingSource}
                          onClick={() => handleSourceConfigAction(activeSourceSection, currentSourceGroupKey, idVal, "toggle")}
                          style={cfBadgeStyle(enabled ? "success" : "warning")}
                        >
                          {enabled ? "Enabled" : "Disabled"}
                        </button>
                        <button
                          type="button"
                          disabled={savingSource}
                          onClick={() => handleSourceConfigAction(activeSourceSection, currentSourceGroupKey, idVal, "remove")}
                          style={{ ...cfStyles.iconBtn, width: "28px", height: "28px", color: CF.danger }}
                          title="Remove from group"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* MODAL 1: TASK EDITOR & TRACKER POINTER MANAGER */}
      {/* ================================================================ */}
      {selectedTask && (
        <TaskEditorModal
          task={selectedTask}
          channelLabels={channelLabels}
          onClose={() => setSelectedTaskName(null)}
          onAction={handleTaskAction}
          onOpenLogs={(name) => {
            setSelectedTaskName(null);
            openTaskLogs(name);
          }}
          onSaved={() => fetchOverview(true)}
        />
      )}

      {/* ================================================================ */}
      {/* MODAL 2: PER-TASK LOG VIEWER MODAL */}
      {/* ================================================================ */}
      {logModalTask && (
        <TaskLogsModal
          taskName={logModalTask}
          onClose={() => setLogModalTask(null)}
        />
      )}

      {/* ================================================================ */}
      {/* MODAL 3: X COOKIE SESSION MANAGER MODAL */}
      {/* ================================================================ */}
      {xCookieModalFile && (
        <XCookiesModal
          cookieHealth={xCookieHealth}
          initialFile={xCookieModalFile}
          onClose={() => setXCookieModalFile(null)}
          onSaved={() => fetchOverview(false)}
        />
      )}

      {showRestartReview && (
        <AdminActionReviewModal
          title="Review & Restart telegram-forwarder.service"
          subtitle={`Daemon status: ${data?.service?.active_state || "active"} • PID ${data?.service?.main_pid || "—"} • ${data?.summary?.total_tasks || 0} managed task loops`}
          tone="danger"
          impactSummary="Gracefully restarts telegram-forwarder.service (~3–5s interruption). All paused overrides, daily post caps, and tracker pointers in state.db are preserved. Active downloads mid-step retry cleanly."
          metrics={[
            { label: "Total Tasks", value: String(data?.summary?.total_tasks || 0) },
            { label: "Running Now", value: String((data?.tasks || []).filter((t) => t.status === "running").length), tone: "info" },
            { label: "Errored", value: String(data?.summary?.error_count || 0), tone: (data?.summary?.error_count || 0) > 0 ? "danger" : "success" },
            { label: "Paused", value: String(data?.summary?.paused_count || 0), tone: "warning" },
          ]}
          items={(data?.tasks || [])
            .filter((t) => t.status === "running" || t.status === "error")
            .slice(0, 60)
            .map((t) => ({
              id: t.task_name,
              title: t.task_name,
              subtitle: `${t.group || "task"} • ${t.runs_24h || 0} runs/24h • every ${t.delay_seconds || 0}s`,
              detail: t.last_error_message || t.last_message || undefined,
              badge: t.status,
              badgeTone: t.status === "error" ? "danger" : "info",
            }))}
          confirmLabel="Restart Engine Service"
          busy={restartingService}
          onClose={() => setShowRestartReview(false)}
          onConfirm={executeRestartService}
        />
      )}
    </div>
  );
}

function TaskEditorModal({ task, channelLabels, onClose, onAction, onOpenLogs, onSaved }) {
  const cfg = task.config || {};
  const base = task.base_config || {};
  const [form, setForm] = useState(() => ({
    delay_seconds: cfg.delay_seconds ?? 1800,
    source_channel: formatChannelValueForInput(cfg.source_channel),
    dest_channel: formatChannelValueForInput(cfg.dest_channel),
    creator_channel_id: formatChannelValueForInput(cfg.creator_channel_id),
    target_handle: formatChannelValueForInput(cfg.target_handle),
    scrape_depth: cfg.scrape_depth ?? "",
    scrape_tab: cfg.scrape_tab ?? "",
    category: cfg.category ?? "",
    subscription_price: cfg.subscription_price ?? "",
    max_daily_posts: cfg.max_daily_posts ?? "",
    min_spacing_seconds: cfg.min_spacing_seconds ?? "",
    strict_videos: cfg.strict_videos,
    strict_photos: cfg.strict_photos,
    use_watermark: cfg.use_watermark,
    force_download: cfg.force_download,
    remove_handles_and_links: cfg.remove_handles_and_links,
    dynamic_duration_routing: cfg.dynamic_duration_routing,
    post_to_twitter: cfg.post_to_twitter,
    enforce_daily_limit: cfg.enforce_daily_limit,
    custom_caption: Array.isArray(cfg.custom_caption)
      ? JSON.stringify(cfg.custom_caption, null, 2)
      : typeof cfg.custom_caption === "string"
      ? cfg.custom_caption
      : "",
    cta_link: cfg.cta_link ?? "",
    api_caption_url: cfg.api_caption_url ?? "",
    note: task.overrides?.note ?? "",
  }));

  const [savingConfig, setSavingConfig] = useState(false);

  // Tracker Pointers State
  const existingPointers = task.tracker?.pointers || {};
  const [pointerEdits, setPointerEdits] = useState(() => ({ ...existingPointers }));
  const [newSourceKey, setNewSourceKey] = useState("");
  const [newSourceLastId, setNewSourceLastId] = useState("");
  const [cycleEdit, setCycleEdit] = useState(
    task.tracker?.cycle_count !== null && task.tracker?.cycle_count !== undefined
      ? String(task.tracker.cycle_count)
      : ""
  );
  const [savingTrackerKey, setSavingTrackerKey] = useState("");

  useEffect(() => {
    setPointerEdits({ ...(task.tracker?.pointers || {}) });
    if (task.tracker?.cycle_count !== null && task.tracker?.cycle_count !== undefined) {
      setCycleEdit(String(task.tracker.cycle_count));
    }
  }, [task]);

  const hasField = (k) => k in cfg || k in base || (task.overrides && k in task.overrides);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const updates = {
        delay_seconds: Math.max(5, Number(form.delay_seconds || 60)),
      };

      if (hasField("source_channel") || form.source_channel.trim() !== "") {
        updates.source_channel = parseChannelInput(form.source_channel, base.source_channel);
      }
      if (hasField("dest_channel") || form.dest_channel.trim() !== "") {
        updates.dest_channel = parseChannelInput(form.dest_channel, base.dest_channel);
      }
      if (hasField("creator_channel_id") && form.creator_channel_id.trim() !== "") {
        updates.creator_channel_id = parseChannelInput(form.creator_channel_id, base.creator_channel_id);
      }
      if (hasField("target_handle")) {
        updates.target_handle = form.target_handle.includes(",")
          ? form.target_handle.split(",").map((s) => s.trim()).filter(Boolean)
          : form.target_handle.trim();
      }
      if (hasField("scrape_depth") && form.scrape_depth !== "") {
        updates.scrape_depth = Number(form.scrape_depth);
      }
      if (hasField("scrape_tab")) {
        updates.scrape_tab = form.scrape_tab;
      }
      if (hasField("category") && form.category) {
        updates.category = form.category;
      }
      if (hasField("subscription_price")) {
        updates.subscription_price = form.subscription_price === "" ? null : Number(form.subscription_price);
      }
      if (hasField("max_daily_posts") && form.max_daily_posts !== "") {
        updates.max_daily_posts = Number(form.max_daily_posts);
      }
      if (hasField("min_spacing_seconds") && form.min_spacing_seconds !== "") {
        updates.min_spacing_seconds = Number(form.min_spacing_seconds);
      }

      for (const boolKey of [
        "strict_videos",
        "strict_photos",
        "use_watermark",
        "force_download",
        "remove_handles_and_links",
        "dynamic_duration_routing",
        "post_to_twitter",
        "enforce_daily_limit",
      ]) {
        if (hasField(boolKey) && typeof form[boolKey] === "boolean") {
          updates[boolKey] = form[boolKey];
        }
      }

      if (hasField("custom_caption") || form.custom_caption.trim() !== "") {
        const capStr = form.custom_caption.trim();
        if (capStr.startsWith("GSC_SEARCH_KEYWORDS")) {
          // Leave untouched sentinel
        } else if (!capStr) {
          updates.custom_caption = null;
        } else if (capStr.startsWith("[")) {
          updates.custom_caption = JSON.parse(capStr);
        } else {
          updates.custom_caption = capStr;
        }
      }
      if (hasField("cta_link")) updates.cta_link = form.cta_link.trim() || null;
      if (hasField("api_caption_url")) updates.api_caption_url = form.api_caption_url.trim() || null;
      if (form.note.trim()) updates.note = form.note.trim();
      else updates.note = "__UNSET__";

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/task/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          task_name: task.task_name,
          updates,
          sync_dynamic_json: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to save configuration");

      showToast("Task configuration updated (live pickup within 5s)", "success");
      await onSaved();
      onClose();
    } catch (err) {
      showToast(err.message || "Update error", "error");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveTrackerPointer = async (sourceKey, val) => {
    setSavingTrackerKey(sourceKey);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/tracker/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          state_file: task.state_file,
          source_id: String(sourceKey),
          last_id: Number(val),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to update tracker");
      showToast(`Pointer '${sourceKey}' updated to #${val}`, "success");
      await onSaved();
    } catch (err) {
      showToast(err.message || "Tracker save failed", "error");
    } finally {
      setSavingTrackerKey("");
    }
  };

  const handleDeleteTrackerKey = async (sourceKey) => {
    const ok = await showConfirm({
      title: `Remove tracker pointer '${sourceKey}'?`,
      message: `Removes '${sourceKey}' from ${task.state_file} and state.db. The task will treat that source as starting from ID 0 unless re-set.`,
      confirmText: "Delete Key",
      destructive: true,
    });
    if (!ok) return;
    setSavingTrackerKey(sourceKey);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/tracker/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          state_file: task.state_file,
          source_id: String(sourceKey),
          delete_source_key: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to delete tracker key");
      showToast(`Pointer '${sourceKey}' removed`, "success");
      await onSaved();
    } catch (err) {
      showToast(err.message || "Delete failed", "error");
    } finally {
      setSavingTrackerKey("");
    }
  };

  const handleSaveCycleCount = async () => {
    setSavingTrackerKey("__cycle__");
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/tracker/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          state_file: task.state_file,
          cycle_count: Math.max(0, Number(cycleEdit || 0)),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to update cycle count");
      showToast(`Cycle count saved as #${cycleEdit}`, "success");
      await onSaved();
    } catch (err) {
      showToast(err.message || "Save failed", "error");
    } finally {
      setSavingTrackerKey("");
    }
  };

  return (
    <div style={cfStyles.modalOverlay} onClick={onClose}>
      <div
        style={{
          ...cfStyles.modalBox,
          maxWidth: "740px",
          maxHeight: "90vh",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ ...cfStyles.modalHeader, marginBottom: 0 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "700", color: CF.textPrimary, wordBreak: "break-word" }}>
                {task.task_name}
              </h3>
              {renderTaskStatusPill(task)}
              {task.has_overrides && <span style={cfBadgeStyle("accent")}>OVERRIDDEN</span>}
            </div>
            <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono, marginTop: "4px" }}>
              {task.task_class} • group={task.group} • origin={task.origin}
            </div>
          </div>
          <button type="button" onClick={onClose} style={cfStyles.iconBtn}>
            <X size={16} />
          </button>
        </div>

        {/* Instant Control Strip */}
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", background: CF.bgCanvas, padding: "12px", borderRadius: "12px", border: `1px solid ${CF.borderSubtle}` }}>
          <button
            type="button"
            onClick={() => onAction(task.task_name, task.paused ? "resume" : "pause")}
            style={task.paused ? cfStyles.btnPrimary : cfStyles.btnSecondary}
          >
            {task.paused ? <Play size={13} /> : <Pause size={13} />}
            <span>{task.paused ? "Resume Task" : "Pause Task"}</span>
          </button>
          <button
            type="button"
            onClick={() => onAction(task.task_name, "run_now", true)}
            style={cfStyles.btnSecondary}
          >
            <Zap size={13} color={CF.accent} />
            <span>Run Cycle Now</span>
          </button>
          <button
            type="button"
            onClick={() => onAction(task.task_name, "reset_daily_limit")}
            style={cfStyles.btnSecondary}
          >
            <RotateCcw size={13} color={CF.warning} />
            <span>Reset 24h Quota ({task.runs_24h} runs)</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenLogs(task.task_name)}
            style={cfStyles.btnSecondary}
          >
            <Terminal size={13} />
            <span>View Logs</span>
          </button>
          {task.has_overrides && (
            <button
              type="button"
              onClick={() => onAction(task.task_name, "clear_overrides")}
              style={cfStyles.btnDanger}
            >
              <Trash2 size={13} />
              <span>Clear Overrides</span>
            </button>
          )}
        </div>

        {/* Last Log / Error Summary */}
        {(task.last_message || task.last_error_message) && (
          <div style={{ padding: "10px 12px", borderRadius: "10px", background: CF.bgElevated, border: `1px solid ${task.last_level === "error" ? CF.dangerBorder : CF.borderSubtle}`, fontSize: "12px" }}>
            <div style={{ color: CF.textSecondary, fontSize: "11px", marginBottom: "4px", fontFamily: CF.mono }}>
              Latest log ({formatRelTime(task.last_log_at)}):
            </div>
            <div style={{ color: task.last_level === "error" ? CF.danger : CF.textPrimary, wordBreak: "break-word" }}>
              {task.last_message}
            </div>
            {task.last_error_message && task.last_error_message !== task.last_message && (
              <div style={{ color: CF.danger, marginTop: "6px", fontSize: "11px" }}>
                Last Error ({formatRelTime(task.last_error_at)}): {task.last_error_message}
              </div>
            )}
          </div>
        )}

        {/* Section A: Runtime Config Form */}
        <form onSubmit={handleSaveConfig} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ fontSize: "12px", fontWeight: "700", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Task Parameters & Live Overrides
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
            <div>
              <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                Interval (seconds) — currently {formatDuration(form.delay_seconds)}
              </label>
              <input
                type="number"
                min={5}
                value={form.delay_seconds}
                onChange={(e) => setForm((f) => ({ ...f, delay_seconds: e.target.value }))}
                style={{ ...cfStyles.input, fontFamily: CF.mono }}
              />
              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginTop: "6px" }}>
                {INTERVAL_PRESETS.map((p) => (
                  <button
                    key={p.sec}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, delay_seconds: p.sec }))}
                    style={{
                      padding: "2px 7px",
                      borderRadius: "9999px",
                      fontSize: "10px",
                      border: `1px solid ${Number(form.delay_seconds) === p.sec ? CF.accentBorder : CF.borderSubtle}`,
                      background: Number(form.delay_seconds) === p.sec ? CF.accentBg : CF.bgElevated,
                      color: Number(form.delay_seconds) === p.sec ? CF.accent : CF.textSecondary,
                      cursor: "pointer",
                      fontFamily: CF.mono,
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {(hasField("source_channel") || hasField("target_handle")) && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  {hasField("target_handle") ? "Target X/Social Handle(s)" : "Source Channel ID(s)"}
                </label>
                {hasField("target_handle") ? (
                  <input
                    type="text"
                    value={form.target_handle}
                    onChange={(e) => setForm((f) => ({ ...f, target_handle: e.target.value }))}
                    style={{ ...cfStyles.input, fontFamily: CF.mono }}
                  />
                ) : (
                  <input
                    type="text"
                    value={form.source_channel}
                    onChange={(e) => setForm((f) => ({ ...f, source_channel: e.target.value }))}
                    placeholder="-100... (comma separated for multiple)"
                    style={{ ...cfStyles.input, fontFamily: CF.mono }}
                  />
                )}
              </div>
            )}

            {hasField("dest_channel") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  Destination Channel (`main_channel`, `vip_channel`, or `-100...`)
                </label>
                <input
                  type="text"
                  value={form.dest_channel}
                  onChange={(e) => setForm((f) => ({ ...f, dest_channel: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            )}

            {hasField("creator_channel_id") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  Creator Channel ID (`creator_channel_id`)
                </label>
                <input
                  type="text"
                  value={form.creator_channel_id}
                  onChange={(e) => setForm((f) => ({ ...f, creator_channel_id: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            )}

            {hasField("category") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  Upload Category
                </label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  style={{ ...cfStyles.input }}
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            )}

            {hasField("subscription_price") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  VIP Subscription Price (cents, e.g. 2000 = $20)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.subscription_price}
                  onChange={(e) => setForm((f) => ({ ...f, subscription_price: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            )}

            {hasField("max_daily_posts") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  Max Daily Posts (24h cap)
                </label>
                <input
                  type="number"
                  min={1}
                  value={form.max_daily_posts}
                  onChange={(e) => setForm((f) => ({ ...f, max_daily_posts: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            )}

            {hasField("min_spacing_seconds") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  Min Spacing (seconds)
                </label>
                <input
                  type="number"
                  min={60}
                  value={form.min_spacing_seconds}
                  onChange={(e) => setForm((f) => ({ ...f, min_spacing_seconds: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            )}

            {hasField("scrape_depth") && (
              <div>
                <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                  Scrape Depth
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={form.scrape_depth}
                  onChange={(e) => setForm((f) => ({ ...f, scrape_depth: e.target.value }))}
                  style={{ ...cfStyles.input, fontFamily: CF.mono }}
                />
              </div>
            )}
          </div>

          {/* Boolean Flags */}
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            {[
              ["strict_videos", "Strict Videos Only"],
              ["strict_photos", "Strict Photos Only"],
              ["use_watermark", "Watermark"],
              ["force_download", "Force Re-Download"],
              ["remove_handles_and_links", "Strip Links/@Handles"],
              ["dynamic_duration_routing", "Duration >90s VIP Rule"],
              ["post_to_twitter", "Cross-post to X"],
              ["enforce_daily_limit", "Enforce 24h Limit"],
            ].map(([k, label]) =>
              hasField(k) ? (
                <label
                  key={k}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "6px 11px",
                    borderRadius: "9999px",
                    border: `1px solid ${form[k] ? CF.accentBorder : CF.borderSubtle}`,
                    background: form[k] ? CF.accentBg : CF.bgElevated,
                    color: form[k] ? CF.textPrimary : CF.textSecondary,
                    fontSize: "12px",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(form[k])}
                    onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.checked }))}
                  />
                  <span>{label}</span>
                </label>
              ) : null
            )}
          </div>

          {hasField("custom_caption") && (
            <div>
              <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                Custom Caption (string or JSON array; clear to disable)
              </label>
              <textarea
                rows={2}
                value={form.custom_caption}
                onChange={(e) => setForm((f) => ({ ...f, custom_caption: e.target.value }))}
                style={{ ...cfStyles.input, resize: "vertical", fontFamily: CF.mono, fontSize: "12px" }}
              />
            </div>
          )}

          {hasField("cta_link") && (
            <div>
              <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
                CTA Link
              </label>
              <input
                type="text"
                value={form.cta_link}
                onChange={(e) => setForm((f) => ({ ...f, cta_link: e.target.value }))}
                style={{ ...cfStyles.input, fontFamily: CF.mono }}
              />
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "11px", color: CF.textSecondary, marginBottom: "4px" }}>
              Admin Override Note (optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Updated source channel pointer..."
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              style={cfStyles.input}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <button type="button" onClick={onClose} style={cfStyles.btnSecondary}>Cancel</button>
            <button type="submit" disabled={savingConfig} style={cfStyles.btnPrimary}>
              {savingConfig ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={13} />}
              <span>Save Task Config</span>
            </button>
          </div>
        </form>

        {/* Section B: Tracker Pointers (state_file + state.db) */}
        {task.state_file && (
          <div style={{ borderTop: `1px solid ${CF.borderSubtle}`, paddingTop: "14px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <div style={{ fontSize: "12px", fontWeight: "700", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  Tracker Pointers (`{task.state_file}`)
                </div>
                <div style={{ fontSize: "11px", color: CF.textMuted }}>
                  Updates sync both JSON file and `state.db` atomically.
                </div>
              </div>
              <Database size={16} color={CF.accent} />
            </div>

            {task.tracker?.cycle_count !== null && task.tracker?.cycle_count !== undefined && (
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <span style={{ fontSize: "12px", fontFamily: CF.mono, color: CF.textSecondary }}>cycle_count:</span>
                <input
                  type="number"
                  min={0}
                  value={cycleEdit}
                  onChange={(e) => setCycleEdit(e.target.value)}
                  style={{ ...cfStyles.input, maxWidth: "140px", fontFamily: CF.mono }}
                />
                <button
                  type="button"
                  disabled={savingTrackerKey === "__cycle__"}
                  onClick={handleSaveCycleCount}
                  style={cfStyles.btnSecondary}
                >
                  <Check size={13} /> Save
                </button>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "220px", overflowY: "auto" }}>
              {Object.entries(pointerEdits).map(([srcKey, lastVal]) => (
                <div
                  key={srcKey}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                    background: CF.bgCanvas,
                    padding: "8px 10px",
                    borderRadius: "10px",
                    border: `1px solid ${CF.borderSubtle}`,
                  }}
                >
                  <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                    <div style={{ fontSize: "12px", fontFamily: CF.mono, color: CF.textPrimary }}>{srcKey}</div>
                    {channelLabels[srcKey] && (
                      <div style={{ fontSize: "10px", color: CF.textMuted }}>{channelLabels[srcKey]}</div>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={lastVal ?? 0}
                    onChange={(e) => setPointerEdits((prev) => ({ ...prev, [srcKey]: e.target.value }))}
                    style={{ ...cfStyles.input, maxWidth: "150px", padding: "6px 10px", fontFamily: CF.mono }}
                  />
                  <button
                    type="button"
                    disabled={savingTrackerKey === srcKey}
                    onClick={() => handleSaveTrackerPointer(srcKey, pointerEdits[srcKey])}
                    style={cfStyles.btnSecondary}
                  >
                    {savingTrackerKey === srcKey ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={12} />}
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingTrackerKey === srcKey}
                    onClick={() => handleDeleteTrackerKey(srcKey)}
                    style={{ ...cfStyles.iconBtn, width: "30px", height: "30px", color: CF.danger }}
                    title="Delete pointer key"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>

            {/* Add / Set New Source Pointer Key */}
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                placeholder="New source_id (-100... or default)"
                value={newSourceKey}
                onChange={(e) => setNewSourceKey(e.target.value)}
                style={{ ...cfStyles.input, flex: "1 1 180px", padding: "7px 10px", fontFamily: CF.mono }}
              />
              <input
                type="number"
                min={0}
                placeholder="last_id"
                value={newSourceLastId}
                onChange={(e) => setNewSourceLastId(e.target.value)}
                style={{ ...cfStyles.input, maxWidth: "130px", padding: "7px 10px", fontFamily: CF.mono }}
              />
              <button
                type="button"
                disabled={!newSourceKey.trim() || newSourceLastId === "" || savingTrackerKey === newSourceKey.trim()}
                onClick={async () => {
                  await handleSaveTrackerPointer(newSourceKey.trim(), newSourceLastId);
                  setNewSourceKey("");
                  setNewSourceLastId("");
                }}
                style={cfStyles.btnSecondary}
              >
                <Plus size={13} /> Set Pointer
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TaskLogsModal({ taskName, onClose }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [level, setLevel] = useState("all");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        task: taskName,
        lines: "250",
        ...(level !== "all" ? { level } : {}),
      });
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/logs?${qs.toString()}`, {
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load task logs");
      setEntries(json.logs || []);
    } catch (err) {
      showToast(err.message || "Log load failed", "error");
    } finally {
      setLoading(false);
    }
  }, [taskName, level]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div style={cfStyles.modalOverlay} onClick={onClose}>
      <div
        style={{
          ...cfStyles.modalBox,
          maxWidth: "820px",
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ ...cfStyles.modalHeader, marginBottom: 0 }}>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary, fontFamily: CF.mono }}>
              Logs: {taskName}
            </h3>
            <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "3px" }}>
              Newest entries shown first ({entries.length} lines)
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <select value={level} onChange={(e) => setLevel(e.target.value)} style={cfStyles.select}>
              <option value="all">All Levels</option>
              <option value="errors">Errors Only</option>
              <option value="warnings">Warnings & Errors</option>
              <option value="success">Successes</option>
            </select>
            <button type="button" onClick={load} style={cfStyles.iconBtn} title="Reload logs">
              <RefreshCw size={14} style={{ animation: loading ? "spin 1s linear infinite" : "none" }} />
            </button>
            <button type="button" onClick={onClose} style={cfStyles.iconBtn}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: "280px",
            maxHeight: "65vh",
            overflowY: "auto",
            background: CF.bgCanvas,
            borderRadius: "12px",
            border: `1px solid ${CF.borderSubtle}`,
            padding: "10px 12px",
            fontFamily: CF.mono,
            fontSize: "12px",
          }}
        >
          {loading ? (
            <div style={{ padding: "40px", textAlign: "center", color: CF.textMuted }}>Loading logs...</div>
          ) : entries.length === 0 ? (
            <div style={{ padding: "40px", textAlign: "center", color: CF.textMuted }}>No log entries found for this task.</div>
          ) : (
            entries.map((entry, idx) => {
              const color =
                entry.level === "error"
                  ? CF.danger
                  : entry.level === "warning"
                  ? CF.warning
                  : entry.level === "success"
                  ? CF.success
                  : CF.textSecondary;
              return (
                <div
                  key={`${entry.raw_ts}-${idx}`}
                  style={{
                    display: "flex",
                    gap: "12px",
                    padding: "6px 4px",
                    borderBottom: `1px solid ${CF.borderSubtle}`,
                    lineHeight: 1.45,
                  }}
                >
                  <span style={{ color: CF.textMuted, fontSize: "11px", flexShrink: 0 }}>{entry.raw_ts}</span>
                  <span style={{ color, wordBreak: "break-word" }}>{entry.message}</span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

const FALLBACK_X_COOKIE_FILES = [
  "x_scraper_cookies.json",
  "x_cookies.json",
  "x_cookies_zahranaija.json",
  "x_cookies_preciou1600.json",
];

function XCookiesModal({ cookieHealth = [], initialFile = "x_scraper_cookies.json", onClose, onSaved }) {
  useScrollLock(true);
  const [selectedFile, setSelectedFile] = useState(initialFile || "x_scraper_cookies.json");
  const [cookiesText, setCookiesText] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadedFilename, setLoadedFilename] = useState("");
  const fileInputRef = useRef(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const displayedHealth = useMemo(() => {
    if (Array.isArray(cookieHealth) && cookieHealth.length > 0) return cookieHealth;
    return FALLBACK_X_COOKIE_FILES.map((filename) => ({
      filename,
      session_status: "unknown",
      task_count: 0,
      cookie_count: 0,
      has_auth_token: false,
      has_ct0: false,
    }));
  }, [cookieHealth]);

  const selectedInfo = displayedHealth.find((c) => c.filename === selectedFile) || null;

  const handleLoadJsonFile = async (e) => {
    const file = e.target?.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text.trim());
      if (!Array.isArray(parsed) || parsed.length === 0) {
        showToast("Selected file must contain a non-empty cookies JSON array", "error");
        return;
      }
      setCookiesText(JSON.stringify(parsed, null, 2));
      setLoadedFilename(file.name);
      showToast(`Loaded ${parsed.length} cookies from ${file.name}`, "success");
    } catch {
      showToast("Could not parse JSON from selected file", "error");
    }
  };

  const handleSave = async () => {
    if (!cookiesText.trim()) {
      showToast("Paste or upload an exported X cookies JSON file first", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engine-tasks/x-cookies/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          filename: selectedFile,
          cookies_json: cookiesText.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to update X cookies");
      showToast(json?.message || `Updated ${selectedFile}`, "success");
      setCookiesText("");
      setLoadedFilename("");
      await onSaved();
    } catch (err) {
      showToast(err.message || "Failed to save cookies", "error");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      style={{
        ...cfStyles.modalOverlay,
        zIndex: 1000220,
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={onClose}
    >
      <div
        className="custom-scrollbar"
        style={{
          ...cfStyles.modalBox,
          maxWidth: "740px",
          width: "96%",
          maxHeight: "90dvh",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          boxSizing: "border-box",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ ...cfStyles.modalHeader, marginBottom: 0, gap: "12px" }}>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: "15.5px", fontWeight: "700", color: CF.textPrimary }}>
              X / Twitter Session Cookies Manager
            </h3>
            <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "4px", lineHeight: 1.45 }}>
              Upload a Playwright/Cookie-Editor JSON file or paste JSON below. Scrapers auto-reload immediately without restarting.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close X cookies manager"
            style={{ ...cfStyles.iconBtn, width: "38px", height: "38px", flexShrink: 0 }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "8px" }}>
          {displayedHealth.map((c) => {
            const isSel = c.filename === selectedFile;
            const isBad = ["suspended", "logged_out", "challenged", "expired", "missing", "invalid"].includes(c.session_status);
            const tone = isBad ? "danger" : c.session_status === "ok" ? "success" : "warning";
            return (
              <button
                key={c.filename}
                type="button"
                onClick={() => setSelectedFile(c.filename)}
                style={{
                  textAlign: "left",
                  padding: "10px 12px",
                  borderRadius: "12px",
                  background: isSel ? CF.bgElevated : CF.bgCanvas,
                  border: `1px solid ${isSel ? CF.accentBorder : isBad ? CF.dangerBorder : CF.borderSubtle}`,
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  gap: "5px",
                  minWidth: 0,
                  transition: `border-color 0.18s ${CF.ease}, background 0.18s ${CF.ease}`,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", minWidth: 0 }}>
                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: "700",
                      color: CF.textPrimary,
                      fontFamily: CF.mono,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {c.filename}
                  </span>
                  <CfStatusPill tone={tone} label={c.session_status} />
                </div>
                <div style={{ fontSize: "11px", color: CF.textMuted }}>
                  {c.task_count} tasks • {c.twid ? `twid ${c.twid}` : "no twid"}
                </div>
              </button>
            );
          })}
        </div>

        {selectedInfo && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: "12px",
              background: CF.bgCanvas,
              border: `1px solid ${CF.borderSubtle}`,
              fontSize: "12px",
              color: CF.textSecondary,
              lineHeight: 1.5,
            }}
          >
            <div>
              <strong style={{ color: CF.textPrimary }}>{selectedInfo.filename}</strong>:{" "}
              {selectedInfo.session_reason || `Status: ${selectedInfo.session_status}`}
            </div>
            <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "4px" }}>
              Cookies: {selectedInfo.cookie_count} • auth_token: {selectedInfo.has_auth_token ? "Yes" : "No"} • ct0: {selectedInfo.has_ct0 ? "Yes" : "No"}
              {selectedInfo.checked_at ? ` • Checked ${formatRelTime(selectedInfo.checked_at)}` : ""}
            </div>
          </div>
        )}

        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
            <label style={{ fontSize: "12px", fontWeight: "600", color: CF.textSecondary }}>
              Cookies JSON Array for <span style={{ fontFamily: CF.mono, color: CF.textPrimary }}>{selectedFile}</span>
              {loadedFilename ? <span style={{ color: CF.success, marginLeft: "6px" }}>({loadedFilename})</span> : null}
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json,text/plain"
              style={{ display: "none" }}
              onChange={handleLoadJsonFile}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{ ...cfStyles.btnSecondary, padding: "6px 12px", fontSize: "11.5px" }}
            >
              <Upload size={13} />
              <span>Load .json file</span>
            </button>
          </div>
          <textarea
            value={cookiesText}
            onChange={(e) => {
              setCookiesText(e.target.value);
              if (loadedFilename) setLoadedFilename("");
            }}
            rows={7}
            placeholder='[{"domain": ".x.com", "name": "auth_token", "value": "..."}, {"domain": ".x.com", "name": "ct0", "value": "..."}]'
            style={{
              ...cfStyles.input,
              width: "100%",
              boxSizing: "border-box",
              fontFamily: CF.mono,
              fontSize: "11.5px",
              resize: "vertical",
              minHeight: "140px",
            }}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" onClick={onClose} style={cfStyles.btnSecondary}>
            Close
          </button>
          <button type="button" onClick={handleSave} disabled={saving} style={cfStyles.btnPrimary}>
            {saving ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
            <span>Save &amp; Hot-Reload {selectedFile}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
