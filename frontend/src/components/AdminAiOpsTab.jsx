import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  DollarSign,
  Flame,
  Gauge,
  History,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Wrench,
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

function formatTokens(n) {
  const val = Number(n || 0);
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1000) return `${(val / 1000).toFixed(1)}K`;
  return String(val);
}

function formatUsd(n, decimals = 4) {
  const val = Number(n || 0);
  if (!Number.isFinite(val)) return "$0.00";
  if (val === 0) return "$0.00";
  if (val < 0.001) return `$${val.toFixed(5)}`;
  if (val < 0.1) return `$${val.toFixed(Math.min(4, decimals))}`;
  return `$${val.toFixed(2)}`;
}

function formatPricePerM(inP, outP) {
  const a = Number(inP || 0);
  const b = Number(outP || 0);
  if (a === 0 && b === 0) return "free/est";
  const fmt = (v) => (v < 0.1 ? v.toFixed(3) : v < 1 ? v.toFixed(2) : v.toFixed(1));
  return `$${fmt(a)} / $${fmt(b)} per 1M`;
}

function toneForEventStatus(st) {
  if (st === "ok" || st === "probe_ok") return "success";
  if (st === "fallback" || st === "refusal" || st === "rate_limited") return "warning";
  if (st === "disabled") return "neutral";
  return "danger";
}

function labelForEventStatus(st) {
  const map = {
    ok: "OK",
    probe_ok: "Probe OK",
    fallback: "Fallback",
    refusal: "Refusal Stripped",
    rate_limited: "Rate Limited",
    deprecated: "404 Dead",
    error: "Error",
    disabled: "Paused",
  };
  return map[st] || st || "Unknown";
}

const GROUP_META = {
  content: { label: "Content", color: CF.accent },
  classification: { label: "Classification", color: CF.info },
  intelligence: { label: "Intelligence", color: "#a78bfa" },
  operations: { label: "Operations", color: CF.success },
};

/* ============================================================
   Portaled Modal: Configure AI Pipeline Models & Parameters
   ============================================================ */
function AiTaskConfigModal({ task, catalog, onClose, onSaved }) {
  useScrollLock(true);
  const [enabled, setEnabled] = useState(Boolean(task.enabled));
  const [models, setModels] = useState(() => [...(task.models || [])]);
  const [weights, setWeights] = useState(() => {
    const w = {};
    (task.models_detail || []).forEach((m) => {
      if (m.weight != null) w[m.id] = m.weight;
    });
    return w;
  });
  const [temperature, setTemperature] = useState(String(task.temperature ?? 0.7));
  const [maxTokens, setMaxTokens] = useState(String(task.max_tokens ?? 200));
  const [catalogSearch, setCatalogSearch] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [saving, setSaving] = useState(false);

  const isWeighted = task.routing_mode === "weighted";

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return (catalog || [])
      .filter((m) => !models.includes(m.id))
      .filter((m) => !q || m.id.toLowerCase().includes(q) || (m.name || "").toLowerCase().includes(q) || (m.provider || "").includes(q))
      .slice(0, 24);
  }, [catalog, models, catalogSearch]);

  const moveModel = (idx, delta) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= models.length) return;
    const copy = [...models];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setModels(copy);
  };

  const removeModel = (mid) => {
    if (models.length <= 1) {
      showToast("Keep at least one model in the routing list.", "error");
      return;
    }
    setModels((prev) => prev.filter((m) => m !== mid));
  };

  const addModel = (mid) => {
    const clean = String(mid || "").trim();
    if (!clean) return;
    if (models.includes(clean)) {
      showToast("Model is already in this pipeline's list.", "info");
      return;
    }
    setModels((prev) => [...prev, clean]);
    if (isWeighted && !weights[clean]) {
      setWeights((prev) => ({ ...prev, [clean]: 0.1 }));
    }
    setCustomModel("");
  };

  const handleSave = async () => {
    if (!models.length) {
      showToast("Add at least one model before saving.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        task_id: task.id,
        enabled,
        models,
        temperature: Number(temperature),
        max_tokens: Number(maxTokens),
      };
      if (isWeighted) {
        const cleanW = {};
        models.forEach((m) => {
          cleanW[m] = Math.max(0.01, Number(weights[m] ?? 0.1));
        });
        payload.weights = cleanW;
      }
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/task/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.detail || "Failed to update AI task config");
      showToast(`Saved live routing config for ${task.label}`, "success");
      onSaved();
      onClose();
    } catch (err) {
      showToast(err.message || "Update failed", "error");
    } finally {
      setSaving(false);
    }
  };

  const catalogById = useMemo(() => {
    const map = {};
    (catalog || []).forEach((m) => {
      map[m.id] = m;
    });
    (task.models_detail || []).forEach((m) => {
      if (!map[m.id]) map[m.id] = m;
    });
    return map;
  }, [catalog, task]);

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        background: "rgba(0,0,0,0.72)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "740px",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          background: CF.surface,
          border: `1px solid ${CF.borderStrong}`,
          borderRadius: "14px",
          overflow: "hidden",
          boxShadow: "0 24px 70px rgba(0,0,0,0.65)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: `1px solid ${CF.border}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <Sliders size={16} color={CF.accent} />
              <span style={{ fontSize: "15px", fontWeight: 700, color: CF.text }}>{task.label}</span>
              <span style={cfBadgeStyle(isWeighted ? "warning" : "info")}>
                {isWeighted ? "Weighted Pool" : "Ordered Fallback Chain"}
              </span>
            </div>
            <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "3px" }}>
              {task.description}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              ...cfStyles.btnGhost,
              width: "34px",
              height: "34px",
              padding: 0,
              justifyContent: "center",
            }}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "18px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "18px" }}>
          {/* Enable + Params */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px" }}>
            <div style={{ background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "10px", padding: "12px" }}>
              <div style={{ fontSize: "11px", fontWeight: 600, color: CF.textMuted, textTransform: "uppercase", marginBottom: "8px" }}>
                Pipeline Status
              </div>
              <button
                type="button"
                onClick={() => setEnabled((v) => !v)}
                style={{
                  ...(enabled ? cfStyles.btnPrimary : cfStyles.btnDanger),
                  width: "100%",
                  justifyContent: "center",
                  padding: "8px 12px",
                }}
              >
                {enabled ? <Play size={13} /> : <Pause size={13} />}
                {enabled ? "Active (Live AI)" : "Paused (Fallback Only)"}
              </button>
            </div>
            <div style={{ background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "10px", padding: "12px" }}>
              <label style={{ fontSize: "11px", fontWeight: 600, color: CF.textMuted, textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                Temperature (0.0 – 2.0)
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="2"
                value={temperature}
                onChange={(e) => setTemperature(e.target.value)}
                style={{ ...cfStyles.input, width: "100%", fontFamily: CF.mono }}
              />
            </div>
            <div style={{ background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "10px", padding: "12px" }}>
              <label style={{ fontSize: "11px", fontWeight: 600, color: CF.textMuted, textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                Max Output Tokens
              </label>
              <input
                type="number"
                step="10"
                min="10"
                max="16000"
                value={maxTokens}
                onChange={(e) => setMaxTokens(e.target.value)}
                style={{ ...cfStyles.input, width: "100%", fontFamily: CF.mono }}
              />
            </div>
          </div>

          {/* Active Model Chain */}
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", fontWeight: 700, color: CF.text }}>
                Configured Models ({models.length})
              </span>
              <span style={{ fontSize: "11px", color: CF.textMuted }}>
                {isWeighted ? "Higher weight = picked more often" : "Tried strictly top-to-bottom on errors or refusals"}
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {models.map((mid, idx) => {
                const info = catalogById[mid];
                const isDead = info && info.is_live === false;
                const isGroq = mid.startsWith("groq/");
                return (
                  <div
                    key={mid}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      padding: "9px 12px",
                      borderRadius: "9px",
                      background: isDead ? CF.dangerBg : CF.surfaceAlt,
                      border: `1px solid ${isDead ? CF.dangerBorder : CF.border}`,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontFamily: CF.mono,
                          color: CF.textDim,
                          width: "20px",
                          textAlign: "center",
                        }}
                      >
                        #{idx + 1}
                      </span>
                      <span style={cfBadgeStyle(isGroq ? "info" : "neutral")}>
                        {isGroq ? "Groq" : "OR"}
                      </span>
                      <span style={{ fontSize: "12.5px", fontFamily: CF.mono, color: CF.text, fontWeight: 600, wordBreak: "break-all" }}>
                        {mid}
                      </span>
                      {isDead && <span style={cfBadgeStyle("danger")}>404 Dead</span>}
                      {info && info.is_live !== false && (
                        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                          {formatPricePerM(info.prompt_per_m, info.completion_per_m)}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      {isWeighted && (
                        <input
                          type="number"
                          step="0.05"
                          min="0.01"
                          max="1"
                          value={weights[mid] ?? 0.1}
                          onChange={(e) => setWeights((prev) => ({ ...prev, [mid]: e.target.value }))}
                          title="Selection weight"
                          style={{ ...cfStyles.input, width: "68px", padding: "4px 7px", fontSize: "12px", fontFamily: CF.mono }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => moveModel(idx, -1)}
                        disabled={idx === 0}
                        style={{ ...cfStyles.btnGhost, padding: "4px 6px", opacity: idx === 0 ? 0.35 : 1 }}
                        title="Move up"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveModel(idx, 1)}
                        disabled={idx === models.length - 1}
                        style={{ ...cfStyles.btnGhost, padding: "4px 6px", opacity: idx === models.length - 1 ? 0.35 : 1 }}
                        title="Move down"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeModel(mid)}
                        style={{ ...cfStyles.btnGhost, padding: "4px 6px", color: CF.danger }}
                        title="Remove model"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Add Model from Live Catalog or Custom */}
          <div style={{ background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "10px", padding: "12px" }}>
            <div style={{ fontSize: "12px", fontWeight: 700, color: CF.text, marginBottom: "8px" }}>
              Add Model from Verified Live Catalog
            </div>
            <div style={{ display: "flex", gap: "8px", marginBottom: "10px", flexWrap: "wrap" }}>
              <div style={{ position: "relative", flex: 1, minWidth: "200px" }}>
                <Search size={13} color={CF.textMuted} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
                <input
                  type="text"
                  placeholder="Filter live OpenRouter / Groq models..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  style={{ ...cfStyles.input, width: "100%", paddingLeft: "30px", fontSize: "12.5px" }}
                />
              </div>
              <div style={{ display: "flex", gap: "6px", flex: 1, minWidth: "220px" }}>
                <input
                  type="text"
                  placeholder="Or enter custom ID (e.g. groq/...)"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  style={{ ...cfStyles.input, flex: 1, fontSize: "12px", fontFamily: CF.mono }}
                />
                <button
                  type="button"
                  onClick={() => addModel(customModel)}
                  disabled={!customModel.trim()}
                  style={{ ...cfStyles.btnSecondary, padding: "6px 10px" }}
                >
                  <Plus size={13} /> Add
                </button>
              </div>
            </div>
            <div style={{ maxHeight: "170px", overflowY: "auto", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "6px" }}>
              {filteredCatalog.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => addModel(m.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    padding: "7px 10px",
                    borderRadius: "8px",
                    border: `1px solid ${CF.border}`,
                    background: CF.surface,
                    color: CF.text,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "11.5px", fontFamily: CF.mono, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.id}
                    </div>
                    <div style={{ fontSize: "10.5px", color: CF.textMuted, fontFamily: CF.mono }}>
                      {formatPricePerM(m.prompt_per_m, m.completion_per_m)}
                      {m.supports_vision ? " • Vision" : ""}
                    </div>
                  </div>
                  <Plus size={14} color={CF.accent} style={{ flexShrink: 0 }} />
                </button>
              ))}
              {filteredCatalog.length === 0 && (
                <div style={{ fontSize: "12px", color: CF.textMuted, padding: "8px" }}>
                  No additional catalog models match your search.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "12px 20px",
            borderTop: `1px solid ${CF.border}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: "10px",
            background: CF.surfaceAlt,
          }}
        >
          <button type="button" onClick={onClose} disabled={saving} style={cfStyles.btnSecondary}>
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving} style={cfStyles.btnPrimary}>
            {saving ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
            Save Live Config
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ============================================================
   Main Dedicated Page: AI Operations, Models, Tokens & Spend
   ============================================================ */
export default function AdminAiOpsTab({ refreshSignal = 0, onAiOpsMetaChange }) {
  const [windowKey, setWindowKey] = useState("7d");
  const [subTab, setSubTab] = useState("pipelines"); // pipelines | models | activity | governance
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Filters
  const [groupFilter, setGroupFilter] = useState("all");
  const [taskSearch, setTaskSearch] = useState("");
  const [activityStatusFilter, setActivityStatusFilter] = useState("all");
  const [activityTaskFilter, setActivityTaskFilter] = useState("all");
  const [activitySearch, setActivitySearch] = useState("");
  const [chartMetric, setChartMetric] = useState("tokens"); // cost | tokens | calls

  // Interactive states
  const [editingTask, setEditingTask] = useState(null);
  const [reviewAction, setReviewAction] = useState(null); // { type: 'pause_task'|'reset_task'|'repair'|'clear_activity', task? }
  const [togglingTaskId, setTogglingTaskId] = useState(null);
  const [repairing, setRepairing] = useState(false);
  const [clearingLog, setClearingLog] = useState(false);
  const [resettingTask, setResettingTask] = useState(false);
  const [probingModel, setProbingModel] = useState(null);
  const [probeResult, setProbeResult] = useState(null);
  const [customProbeModel, setCustomProbeModel] = useState("openai/gpt-4o-mini");

  // Budget form state
  const [budgetForm, setBudgetForm] = useState({
    daily_budget_usd: "2.00",
    monthly_budget_usd: "25.00",
    low_credit_alert_usd: "5.00",
    auto_pause_nonessential_on_budget: false,
  });
  const [savingBudget, setSavingBudget] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchOverview = useCallback(
    async ({ silent = false, forceRefresh = false } = {}) => {
      if (!silent) setLoading((prev) => (data ? prev : true));
      if (forceRefresh) setRefreshing(true);
      try {
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/admin/ai-ops/overview?window=${encodeURIComponent(windowKey)}&refresh=${forceRefresh ? "1" : "0"}`,
          { headers: getAuthHeaders() }
        );
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || json.detail || `HTTP ${res.status}`);
        if (!mountedRef.current) return;
        setData(json);
        setError("");
        if (json.budget) {
          setBudgetForm({
            daily_budget_usd: String(json.budget.daily_budget_usd ?? 2),
            monthly_budget_usd: String(json.budget.monthly_budget_usd ?? 25),
            low_credit_alert_usd: String(json.budget.low_credit_alert_usd ?? 5),
            auto_pause_nonessential_on_budget: Boolean(json.budget.auto_pause_nonessential_on_budget),
          });
        }
        if (onAiOpsMetaChange) {
          onAiOpsMetaChange({
            remaining_credits_usd: json.providers?.openrouter?.remaining_credits_usd,
            deprecated_models_count: json.summary?.deprecated_models_count || 0,
            alerts_count: json.summary?.alerts_count || 0,
            overall_health_score: json.summary?.overall_health_score ?? 100,
          });
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err.message || "Failed to load AI Operations telemetry");
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [windowKey, onAiOpsMetaChange]
  );

  useEffect(() => {
    fetchOverview({ silent: false, forceRefresh: false });
  }, [fetchOverview, refreshSignal]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchOverview({ silent: true, forceRefresh: false });
      }
    }, 30000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchOverview]);

  const executeToggleTask = async (task, nextEnabled) => {
    setTogglingTaskId(task.id);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/task/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ task_id: task.id, enabled: nextEnabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update pipeline");
      showToast(`${task.label} ${nextEnabled ? "resumed" : "paused"}`, "success");
      setReviewAction(null);
      fetchOverview({ silent: true, forceRefresh: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setTogglingTaskId(null);
    }
  };

  const handleToggleTask = (task) => {
    const nextEnabled = !task.enabled;
    if (!nextEnabled) {
      setReviewAction({ type: "pause_task", task });
      return;
    }
    executeToggleTask(task, true);
  };

  const handleResetTask = (task) => {
    setReviewAction({ type: "reset_task", task });
  };

  const executeResetTask = async (task) => {
    setResettingTask(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/config/reset`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ task_id: task.id }),
      });
      if (!res.ok) throw new Error("Reset failed");
      showToast(`Reset ${task.label} to defaults`, "success");
      setReviewAction(null);
      fetchOverview({ silent: true, forceRefresh: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setResettingTask(false);
    }
  };

  const handleRepairDeprecated = () => {
    setReviewAction({ type: "repair" });
  };

  const executeRepairDeprecated = async () => {
    setRepairing(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/repair-deprecated`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Auto-repair failed");
      showToast(
        json.repaired_count > 0
          ? `Repaired ${json.repaired_count} deprecated model reference(s)`
          : "All configured models are already live!",
        "success"
      );
      setReviewAction(null);
      fetchOverview({ silent: true, forceRefresh: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setRepairing(false);
    }
  };

  const handleProbeModel = async (modelId) => {
    const clean = String(modelId || "").trim();
    if (!clean) return;
    setProbingModel(clean);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/probe-model`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ model: clean }),
      });
      const json = await res.json();
      setProbeResult(json);
      if (json.success) {
        showToast(`${clean} OK in ${json.latency_ms}ms (${json.total_tokens} tok • ${formatUsd(json.cost_usd, 5)})`, "success");
      } else {
        showToast(`${clean} probe failed: ${json.error || `HTTP ${json.http_status}`}`, "error");
      }
      fetchOverview({ silent: true, forceRefresh: false });
    } catch (err) {
      showToast(err.message || "Probe failed", "error");
    } finally {
      setProbingModel(null);
    }
  };

  const handleSaveBudget = async (e) => {
    e.preventDefault();
    setSavingBudget(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/budget/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          daily_budget_usd: Number(budgetForm.daily_budget_usd),
          monthly_budget_usd: Number(budgetForm.monthly_budget_usd),
          low_credit_alert_usd: Number(budgetForm.low_credit_alert_usd),
          auto_pause_nonessential_on_budget: Boolean(budgetForm.auto_pause_nonessential_on_budget),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save budget guardrails");
      showToast("AI budget guardrails updated", "success");
      fetchOverview({ silent: true, forceRefresh: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setSavingBudget(false);
    }
  };

  const handleClearActivity = () => {
    setReviewAction({ type: "clear_activity" });
  };

  const executeClearActivity = async () => {
    setClearingLog(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-ops/activity/clear`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Failed to clear activity log");
      showToast("Rolling AI activity log cleared", "success");
      setReviewAction(null);
      fetchOverview({ silent: true, forceRefresh: false });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setClearingLog(false);
    }
  };

  const summary = data?.summary || {};
  const orProv = data?.providers?.openrouter || {};
  const groqProv = data?.providers?.groq || {};
  const budget = data?.budget || {};
  const alerts = data?.alerts || [];
  const tasks = data?.tasks || [];
  const modelsBreakdown = data?.models_breakdown || [];
  const dailySeries = data?.daily_series || [];
  const timeline = data?.activity_timeline || [];
  const auditReports = data?.audit_reports || {};
  const catalog = data?.available_catalog || [];

  const filteredTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    return tasks.filter((t) => {
      if (groupFilter !== "all" && t.group !== groupFilter) return false;
      if (!q) return true;
      return (
        t.label.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.models || []).some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [tasks, groupFilter, taskSearch]);

  const filteredTimeline = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return timeline.filter((ev) => {
      if (activityStatusFilter !== "all") {
        if (activityStatusFilter === "ok" && ev.status !== "ok" && ev.status !== "probe_ok") return false;
        if (activityStatusFilter !== "ok" && ev.status !== activityStatusFilter) return false;
      }
      if (activityTaskFilter !== "all" && ev.task_type !== activityTaskFilter) return false;
      if (!q) return true;
      return (
        String(ev.model || "").toLowerCase().includes(q) ||
        String(ev.task_type || "").toLowerCase().includes(q) ||
        String(ev.target || "").toLowerCase().includes(q) ||
        String(ev.detail || "").toLowerCase().includes(q)
      );
    });
  }, [timeline, activityStatusFilter, activityTaskFilter, activitySearch]);

  const chartMax = useMemo(() => {
    const vals = dailySeries.map((d) =>
      chartMetric === "cost" ? Number(d.cost_usd || 0) : chartMetric === "tokens" ? Number(d.total_tokens || 0) : Number(d.calls || 0)
    );
    return Math.max(vals.length ? Math.max(...vals) : 0, chartMetric === "cost" ? 0.001 : 1);
  }, [dailySeries, chartMetric]);

  if (loading && !data) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "80px 20px", gap: "10px", color: CF.textMuted }}>
        <Loader2 size={20} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} />
        <span>Loading live AI billing, models, tokens &amp; telemetry...</span>
      </div>
    );
  }

  const scoreTone =
    (summary.overall_health_score ?? 100) >= 82
      ? "success"
      : (summary.overall_health_score ?? 100) >= 62
        ? "warning"
        : "danger";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* 1. Dedicated AI Overview & Audit Panel */}
      <AdminAiAuditPanel domain="ai_ops" defaultExpanded={true} />

      {/* 2. Command Header Toolbar */}
      <div
        style={{
          ...cfStyles.card,
          padding: "14px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Bot size={18} color={CF.accent} />
            <span style={{ fontSize: "15px", fontWeight: 700, color: CF.text }}>
              AI Models, Tokens &amp; Spend Control Plane
            </span>
          </div>
          <CfStatusPill
            tone={scoreTone}
            label={`${summary.overall_health_score ?? 0}/100 • ${summary.health_grade || "—"}`}
          />
          {data?.generated_at && (
            <span style={{ fontSize: "11.5px", color: CF.textMuted }}>
              Updated {formatRelTime(data.generated_at)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {/* Window Switcher */}
          <div style={{ display: "flex", background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "8px", padding: "2px" }}>
            {["24h", "7d", "30d"].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowKey(w)}
                style={cfSegmentBtnStyle(windowKey === w)}
              >
                {w}
              </button>
            ))}
          </div>

          {summary.deprecated_models_count > 0 && (
            <button
              type="button"
              onClick={handleRepairDeprecated}
              disabled={repairing}
              style={{ ...cfStyles.btnDanger, padding: "7px 11px", fontSize: "12px" }}
            >
              {repairing ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Wrench size={13} />}
              Auto-Repair {summary.deprecated_models_count} Dead Model{summary.deprecated_models_count > 1 ? "s" : ""}
            </button>
          )}

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            style={{
              ...(autoRefresh ? cfStyles.btnSecondary : cfStyles.btnGhost),
              padding: "7px 10px",
              fontSize: "12px",
              borderColor: autoRefresh ? CF.successBorder : CF.border,
              color: autoRefresh ? CF.success : CF.textMuted,
            }}
            title="Toggle 30-second live refresh"
          >
            <Activity size={13} />
            {autoRefresh ? "Live 30s" : "Manual"}
          </button>

          <button
            type="button"
            onClick={() => fetchOverview({ silent: false, forceRefresh: true })}
            disabled={refreshing}
            style={{ ...cfStyles.btnSecondary, padding: "7px 11px", fontSize: "12px" }}
          >
            <RefreshCw size={13} style={refreshing ? { animation: "spin 1s linear infinite" } : undefined} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: "12px 14px",
            borderRadius: "10px",
            background: CF.dangerBg,
            border: `1px solid ${CF.dangerBorder}`,
            color: CF.danger,
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <AlertTriangle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Executive KPI Strip (6 Cards) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
        {/* Card 1: OpenRouter Credit Balance */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>OpenRouter Balance</span>
            <DollarSign size={14} color={CF.success} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            ${Number(orProv.remaining_credits_usd || 0).toFixed(2)}
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px", display: "flex", justifyContent: "space-between" }}>
            <span>of ${Number(orProv.total_credits_usd || 0).toFixed(2)} credits</span>
            <span style={{ color: (orProv.projected_runway_days ?? 999) < 14 ? CF.danger : CF.success, fontWeight: 600 }}>
              {orProv.projected_runway_days != null ? `~${orProv.projected_runway_days}d runway` : "—"}
            </span>
          </div>
          <div style={{ marginTop: "8px", height: "5px", borderRadius: "999px", background: CF.surfaceAlt, overflow: "hidden" }}>
            <div
              style={{
                width: `${Math.min(100, Number(orProv.credits_used_pct || 0))}%`,
                height: "100%",
                background: Number(orProv.credits_used_pct || 0) >= 88 ? CF.danger : Number(orProv.credits_used_pct || 0) >= 70 ? CF.warning : CF.success,
              }}
            />
          </div>
        </div>

        {/* Card 2: Live Spend Burn */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Live Spend Burn</span>
            <Flame size={14} color={CF.warning} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {formatUsd(orProv.usage_daily_usd, 3)}
            <span style={{ fontSize: "12px", fontWeight: 500, color: CF.textMuted }}> / today</span>
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <span>7d: <strong style={{ color: CF.text }}>{formatUsd(orProv.usage_weekly_usd, 2)}</strong></span>
            <span>30d: <strong style={{ color: CF.text }}>{formatUsd(orProv.usage_monthly_usd, 2)}</strong></span>
          </div>
          <div style={{ marginTop: "8px", fontSize: "11px", color: budget.budget_status === "exceeded" ? CF.danger : CF.textDim }}>
            Daily cap: {budget.daily_used_pct || 0}% of ${Number(budget.daily_budget_usd || 2).toFixed(2)}
          </div>
        </div>

        {/* Card 3: Token Consumption */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Tokens ({windowKey})</span>
            <Coins size={14} color={CF.info} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {formatTokens(summary.total_tokens)}
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            In {formatTokens(summary.prompt_tokens)} • Out {formatTokens(summary.completion_tokens)}
          </div>
          <div style={{ marginTop: "8px", fontSize: "11px", color: CF.textDim }}>
            Tracked window cost: <strong style={{ color: CF.text }}>{formatUsd(summary.tracked_cost_usd, 4)}</strong>
          </div>
        </div>

        {/* Card 4: Calls & Reliability */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Calls &amp; Reliability ({windowKey})</span>
            <ShieldCheck size={14} color={summary.error_rate_pct >= 10 ? CF.danger : CF.success} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {Number(summary.total_calls || 0).toLocaleString()}
            <span style={{ fontSize: "12px", fontWeight: 600, color: CF.success, marginLeft: "6px" }}>
              {summary.success_rate_pct ?? 100}% ok
            </span>
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px", display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <span>Fallbacks: <strong style={{ color: CF.text }}>{summary.fallback_count || 0}</strong></span>
            <span>Refusals: <strong style={{ color: (summary.refusal_count || 0) > 0 ? CF.warning : CF.text }}>{summary.refusal_count || 0}</strong></span>
          </div>
          <div style={{ marginTop: "8px", fontSize: "11px", color: (summary.error_count || 0) > 0 ? CF.danger : CF.textDim }}>
            Errors: {summary.error_count || 0} • 429s: {summary.rate_limit_count || 0}
          </div>
        </div>

        {/* Card 5: Latency & Providers */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Latency &amp; Providers</span>
            <Gauge size={14} color="#a78bfa" />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {summary.avg_latency_ms ? `${summary.avg_latency_ms}ms` : "—"}
          </div>
          <div style={{ display: "flex", gap: "6px", marginTop: "6px", flexWrap: "wrap" }}>
            <span style={cfBadgeStyle(orProv.status === "ok" ? "success" : "danger")}>
              OR • {orProv.live_catalog_count || 0} live
            </span>
            <span style={cfBadgeStyle(groqProv.status === "ok" ? "success" : "warning")}>
              Groq • {groqProv.live_catalog_count || 0} live
            </span>
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: CF.textDim }}>
            Free quota left: {Number(orProv.free_daily_remaining || 0).toLocaleString()}/day
          </div>
        </div>

        {/* Card 6: Pipelines & Audits */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Pipelines &amp; Audits</span>
            <Cpu size={14} color={CF.accent} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {summary.active_tasks_count ?? 0} / {summary.total_tasks ?? 0}
            <span style={{ fontSize: "12px", fontWeight: 500, color: CF.textMuted }}> active</span>
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            AI Audits ({windowKey}): <strong style={{ color: CF.text }}>{auditReports.total_window ?? 0}</strong> ({auditReports.total_all_time ?? 0} total)
          </div>
          <div style={{ marginTop: "8px", fontSize: "11px", color: (summary.deprecated_models_count || 0) > 0 ? CF.danger : CF.success }}>
            {(summary.deprecated_models_count || 0) > 0
              ? `${summary.deprecated_models_count} dead model slot(s) need swap`
              : "100% configured models verified live"}
          </div>
        </div>
      </div>

      {/* 4. Proactive Risk Alerts Strip */}
      {alerts.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {alerts.map((a, idx) => {
            const isDanger = a.severity === "danger";
            const isWarn = a.severity === "warning";
            const bg = isDanger ? CF.dangerBg : isWarn ? CF.warningBg : CF.infoBg;
            const bd = isDanger ? CF.dangerBorder : isWarn ? CF.warningBorder : CF.infoBorder;
            const col = isDanger ? CF.danger : isWarn ? CF.warning : CF.info;
            return (
              <div
                key={idx}
                style={{
                  padding: "10px 14px",
                  borderRadius: "10px",
                  background: bg,
                  border: `1px solid ${bd}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: "9px", minWidth: 0, flex: 1 }}>
                  <ShieldAlert size={15} color={col} style={{ marginTop: "2px", flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: "12.5px", fontWeight: 700, color: col }}>{a.title}</div>
                    <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "2px" }}>{a.detail}</div>
                  </div>
                </div>
                {a.action === "repair_deprecated" && (
                  <button
                    type="button"
                    onClick={handleRepairDeprecated}
                    disabled={repairing}
                    style={{ ...cfStyles.btnDanger, padding: "6px 11px", fontSize: "12px" }}
                  >
                    <Wrench size={13} /> Auto-Repair Now
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 5. Workspace Sub-Tabs */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: "4px", background: CF.surface, border: `1px solid ${CF.border}`, borderRadius: "10px", padding: "4px", flexWrap: "wrap" }}>
          {[
            { id: "pipelines", label: `AI Pipelines (${tasks.length})`, icon: <Layers size={14} /> },
            { id: "models", label: `Models & Trends (${modelsBreakdown.length})`, icon: <Coins size={14} /> },
            { id: "activity", label: `Live Activity (${timeline.length})`, icon: <Activity size={14} /> },
            { id: "governance", label: `Budget & Audits (${auditReports.total_all_time ?? 0})`, icon: <Settings2 size={14} /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              style={{
                ...cfSegmentBtnStyle(subTab === tab.id),
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ========================================================
          SUB-TAB 1: AI PIPELINES & LIVE ROUTING
          ======================================================== */}
      {subTab === "pipelines" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {["all", "content", "classification", "intelligence", "operations"].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupFilter(g)}
                  style={cfSegmentBtnStyle(groupFilter === g)}
                >
                  {g === "all" ? "All Groups" : GROUP_META[g]?.label || g}
                </button>
              ))}
            </div>
            <div style={{ position: "relative", minWidth: "240px", flex: "0 1 320px" }}>
              <Search size={14} color={CF.textMuted} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
              <input
                type="text"
                placeholder="Search AI pipeline or model..."
                value={taskSearch}
                onChange={(e) => setTaskSearch(e.target.value)}
                style={{ ...cfStyles.input, width: "100%", paddingLeft: "32px", fontSize: "12.5px" }}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(430px, 1fr))", gap: "14px" }}>
            {filteredTasks.map((task) => {
              const st = task.stats || {};
              const primaryModel = task.models?.[0] || "";
              const gMeta = GROUP_META[task.group] || { label: task.group, color: CF.textMuted };
              return (
                <div
                  key={task.id}
                  style={{
                    ...cfStyles.card,
                    padding: "16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    borderColor: task.deprecated_count > 0 ? CF.dangerBorder : !task.enabled ? CF.warningBorder : CF.border,
                  }}
                >
                  {/* Top Header */}
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>{task.label}</span>
                        <span style={{ ...cfBadgeStyle("neutral"), color: gMeta.color }}>{gMeta.label}</span>
                        {task.essential && <span style={cfBadgeStyle("info")}>Essential</span>}
                        {task.has_override && <span style={cfBadgeStyle("warning")}>Custom</span>}
                      </div>
                      <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "4px", lineHeight: 1.45 }}>
                        {task.description}
                      </div>
                    </div>
                    <CfStatusPill
                      tone={!task.enabled ? "warning" : task.deprecated_count > 0 ? "danger" : "success"}
                      label={!task.enabled ? "Paused" : task.deprecated_count > 0 ? `${task.deprecated_count} Dead` : "Active"}
                    />
                  </div>

                  {/* Endpoints & Service Meta */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "11px", color: CF.textDim }}>
                    <span style={{ fontFamily: CF.mono, color: CF.textSecondary }}>{task.service}</span>
                    <span>•</span>
                    <span>{task.routing_mode === "weighted" ? "Weighted Pool" : "Fallback Chain"}</span>
                    <span>•</span>
                    <span style={{ fontFamily: CF.mono }}>temp {task.temperature}</span>
                    <span>•</span>
                    <span style={{ fontFamily: CF.mono }}>max {task.max_tokens} tok</span>
                  </div>

                  {/* Configured Models Chips */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {(task.models_detail || []).map((m, idx) => (
                      <div
                        key={m.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "4px 8px",
                          borderRadius: "7px",
                          fontSize: "11px",
                          fontFamily: CF.mono,
                          background: !m.is_live ? CF.dangerBg : idx === 0 ? CF.surfaceAlt : "rgba(255,255,255,0.02)",
                          border: `1px solid ${!m.is_live ? CF.dangerBorder : idx === 0 ? CF.borderStrong : CF.border}`,
                          color: !m.is_live ? CF.danger : CF.text,
                        }}
                        title={`${m.provider.toUpperCase()} • ${formatPricePerM(m.prompt_per_m, m.completion_per_m)} • ctx ${m.context_length?.toLocaleString?.() || "—"}`}
                      >
                        <span
                          style={{
                            width: "6px",
                            height: "6px",
                            borderRadius: "999px",
                            background: !m.is_live ? CF.danger : m.provider === "groq" ? CF.info : CF.success,
                          }}
                        />
                        <span>{m.id}</span>
                        {m.weight != null && <span style={{ color: CF.textMuted }}>({Math.round(m.weight * 100)}%)</span>}
                        {!m.is_live && <span style={{ fontWeight: 700 }}>404</span>}
                      </div>
                    ))}
                  </div>

                  {/* Telemetry Strip */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                      gap: "8px",
                      padding: "9px 10px",
                      borderRadius: "9px",
                      background: CF.surfaceAlt,
                      border: `1px solid ${CF.border}`,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "10.5px", color: CF.textMuted }}>Calls ({windowKey})</div>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: CF.text, fontFamily: CF.mono }}>
                        {Number(st.calls || 0).toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: "10.5px", color: CF.textMuted }}>Tokens</div>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: CF.text, fontFamily: CF.mono }}>
                        {formatTokens(st.total_tokens)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: "10.5px", color: CF.textMuted }}>Tracked Cost</div>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: CF.text, fontFamily: CF.mono }}>
                        {formatUsd(st.cost_usd, 4)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: "10.5px", color: CF.textMuted }}>Latency / Err</div>
                      <div style={{ fontSize: "13px", fontWeight: 700, color: (st.errors || 0) > 0 ? CF.danger : CF.text, fontFamily: CF.mono }}>
                        {st.avg_latency_ms ? `${st.avg_latency_ms}ms` : "—"}
                        {(st.errors || 0) > 0 ? ` • ${st.errors}e` : ""}
                      </div>
                    </div>
                  </div>

                  {/* Actions Row */}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", paddingTop: "2px" }}>
                    <span style={{ fontSize: "11px", color: CF.textDim }}>
                      Last call: {formatRelTime(st.last_call_at)}
                      {(st.refusals || 0) > 0 ? ` • ${st.refusals} refusal(s)` : ""}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => handleToggleTask(task)}
                        disabled={togglingTaskId === task.id}
                        style={{
                          ...(task.enabled ? cfStyles.btnGhost : cfStyles.btnPrimary),
                          padding: "5px 9px",
                          fontSize: "11.5px",
                        }}
                      >
                        {togglingTaskId === task.id ? (
                          <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                        ) : task.enabled ? (
                          <Pause size={12} />
                        ) : (
                          <Play size={12} />
                        )}
                        {task.enabled ? "Pause" : "Resume"}
                      </button>

                      {primaryModel && (
                        <button
                          type="button"
                          onClick={() => handleProbeModel(primaryModel)}
                          disabled={probingModel === primaryModel}
                          style={{ ...cfStyles.btnSecondary, padding: "5px 9px", fontSize: "11.5px" }}
                          title={`Live probe ${primaryModel}`}
                        >
                          {probingModel === primaryModel ? (
                            <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                          ) : (
                            <Zap size={12} />
                          )}
                          Probe
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setEditingTask(task)}
                        style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11.5px" }}
                      >
                        <Sliders size={12} /> Configure
                      </button>

                      {task.has_override && (
                        <button
                          type="button"
                          onClick={() => handleResetTask(task)}
                          style={{ ...cfStyles.btnGhost, padding: "5px 7px", fontSize: "11.5px" }}
                          title="Reset to verified defaults"
                        >
                          <RotateCcw size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 2: MODELS, PRICING, DAILY TREND & LIVE PROBE
          ======================================================== */}
      {subTab === "models" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Daily Trend Card */}
          <div style={{ ...cfStyles.card, padding: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "14px" }}>
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>
                  Daily AI Usage Trend ({dailySeries.length} Days)
                </div>
                <div style={{ fontSize: "11.5px", color: CF.textMuted }}>
                  Tracked telemetry across fastapi-twitter &amp; telegram-forwarder
                </div>
              </div>
              <div style={{ display: "flex", gap: "4px", background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "8px", padding: "2px" }}>
                {[
                  { id: "tokens", label: "Tokens" },
                  { id: "cost", label: "Spend ($)" },
                  { id: "calls", label: "Calls" },
                ].map((m) => (
                  <button key={m.id} type="button" onClick={() => setChartMetric(m.id)} style={cfSegmentBtnStyle(chartMetric === m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "flex-end", gap: "6px", height: "130px", paddingTop: "10px" }}>
              {dailySeries.map((day) => {
                const rawVal =
                  chartMetric === "cost"
                    ? Number(day.cost_usd || 0)
                    : chartMetric === "tokens"
                      ? Number(day.total_tokens || 0)
                      : Number(day.calls || 0);
                const pctH = rawVal > 0 ? Math.max(8, Math.round((rawVal / chartMax) * 100)) : 3;
                const labelVal =
                  chartMetric === "cost"
                    ? formatUsd(rawVal, 4)
                    : chartMetric === "tokens"
                      ? formatTokens(rawVal)
                      : String(rawVal);
                return (
                  <div
                    key={day.date}
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      height: "100%",
                      gap: "4px",
                      minWidth: 0,
                    }}
                    title={`${day.date}: ${day.calls} calls • ${formatTokens(day.total_tokens)} tok • ${formatUsd(day.cost_usd, 4)} • ${day.errors} err`}
                  >
                    <div
                      style={{
                        width: "100%",
                        maxWidth: "34px",
                        height: `${pctH}%`,
                        borderRadius: "5px 5px 2px 2px",
                        background:
                          rawVal === 0
                            ? CF.surfaceAlt
                            : day.errors > 0
                              ? `linear-gradient(180deg, ${CF.warning}, ${CF.accent})`
                              : `linear-gradient(180deg, ${CF.accent}, ${CF.info})`,
                        transition: "height 0.25s ease",
                      }}
                    />
                    <span style={{ fontSize: "9.5px", color: CF.textDim, fontFamily: CF.mono, whiteSpace: "nowrap" }}>
                      {day.date.slice(5)}
                    </span>
                    <span style={{ fontSize: "9px", color: CF.textMuted, fontFamily: CF.mono, display: dailySeries.length > 16 ? "none" : "block" }}>
                      {rawVal > 0 ? labelVal : "·"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Model Probe Runner */}
          <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
            <div style={{ fontSize: "13px", fontWeight: 700, color: CF.text, marginBottom: "8px", display: "flex", alignItems: "center", gap: "7px" }}>
              <Zap size={14} color={CF.accent} />
              Live Model Latency &amp; Connectivity Probe
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <select
                value={customProbeModel}
                onChange={(e) => setCustomProbeModel(e.target.value)}
                style={{ ...cfStyles.input, flex: "1 1 280px", fontFamily: CF.mono, fontSize: "12.5px" }}
              >
                {catalog.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} ({formatPricePerM(m.prompt_per_m, m.completion_per_m)})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleProbeModel(customProbeModel)}
                disabled={Boolean(probingModel)}
                style={cfStyles.btnPrimary}
              >
                {probingModel ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={14} />}
                Run 8-Token Probe
              </button>
            </div>
            {probeResult && (
              <div
                style={{
                  marginTop: "10px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: probeResult.success ? CF.successBg : CF.dangerBg,
                  border: `1px solid ${probeResult.success ? CF.successBorder : CF.dangerBorder}`,
                  fontSize: "12px",
                  color: CF.text,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ fontFamily: CF.mono }}>
                  <strong>{probeResult.model}</strong> ({probeResult.provider}) —{" "}
                  {probeResult.success
                    ? `HTTP 200 • ${probeResult.latency_ms}ms • ${probeResult.total_tokens} tok • ${formatUsd(probeResult.cost_usd, 6)} • "${probeResult.reply_preview}"`
                    : `FAILED (${probeResult.http_status || "err"}): ${probeResult.error}`}
                </div>
                <CfStatusPill tone={probeResult.success ? "success" : "danger"} label={probeResult.success ? "Healthy" : "Failed"} />
              </div>
            )}
          </div>

          {/* Models Breakdown Table */}
          <div style={{ ...cfStyles.card, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px", borderBottom: `1px solid ${CF.border}`, fontSize: "13.5px", fontWeight: 700, color: CF.text }}>
              Model Cost, Latency &amp; Availability Leaderboard ({windowKey})
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                    <th style={{ padding: "10px 14px" }}>Model</th>
                    <th style={{ padding: "10px 10px" }}>Status</th>
                    <th style={{ padding: "10px 10px" }}>Live Pricing</th>
                    <th style={{ padding: "10px 10px" }}>Calls</th>
                    <th style={{ padding: "10px 10px" }}>Tokens</th>
                    <th style={{ padding: "10px 10px" }}>Tracked Spend</th>
                    <th style={{ padding: "10px 10px" }}>Avg Latency</th>
                    <th style={{ padding: "10px 10px" }}>Err / Ref</th>
                    <th style={{ padding: "10px 14px", textAlign: "right" }}>Test</th>
                  </tr>
                </thead>
                <tbody>
                  {modelsBreakdown.map((m) => (
                    <tr key={m.model} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "10px 14px" }}>
                        <div style={{ fontFamily: CF.mono, fontWeight: 600, color: CF.text }}>{m.model}</div>
                        {m.used_by_tasks?.length > 0 && (
                          <div style={{ fontSize: "10.5px", color: CF.textDim, marginTop: "2px" }}>
                            Used by: {m.used_by_tasks.join(", ")}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "10px 10px" }}>
                        <CfStatusPill tone={m.is_live ? "success" : "danger"} label={m.is_live ? "Live" : "404 Dead"} />
                      </td>
                      <td style={{ padding: "10px 10px", fontFamily: CF.mono, fontSize: "11.5px", color: CF.textSecondary }}>
                        {formatPricePerM(m.prompt_per_m, m.completion_per_m)}
                      </td>
                      <td style={{ padding: "10px 10px", fontFamily: CF.mono, color: CF.text }}>{m.calls.toLocaleString()}</td>
                      <td style={{ padding: "10px 10px", fontFamily: CF.mono, color: CF.textSecondary }}>{formatTokens(m.total_tokens)}</td>
                      <td style={{ padding: "10px 10px", fontFamily: CF.mono, color: CF.text }}>{formatUsd(m.cost_usd, 5)}</td>
                      <td style={{ padding: "10px 10px", fontFamily: CF.mono, color: CF.textSecondary }}>
                        {m.avg_latency_ms ? `${m.avg_latency_ms}ms` : "—"}
                      </td>
                      <td style={{ padding: "10px 10px", fontFamily: CF.mono }}>
                        <span style={{ color: m.errors > 0 ? CF.danger : CF.textDim }}>{m.errors}e</span>
                        {" / "}
                        <span style={{ color: m.refusals > 0 ? CF.warning : CF.textDim }}>{m.refusals}r</span>
                      </td>
                      <td style={{ padding: "10px 14px", textAlign: "right" }}>
                        <button
                          type="button"
                          onClick={() => handleProbeModel(m.model)}
                          disabled={probingModel === m.model}
                          style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}
                        >
                          {probingModel === m.model ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={12} />}
                          Probe
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 3: LIVE ACTIVITY, FALLBACKS & REFUSALS STREAM
          ======================================================== */}
      {subTab === "activity" && (
        <div style={{ ...cfStyles.card, overflow: "hidden" }}>
          <div
            style={{
              padding: "14px 16px",
              borderBottom: `1px solid ${CF.border}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", flex: 1 }}>
              <select
                value={activityStatusFilter}
                onChange={(e) => setActivityStatusFilter(e.target.value)}
                style={{ ...cfStyles.input, fontSize: "12px", padding: "6px 10px" }}
              >
                <option value="all">All Statuses</option>
                <option value="ok">OK / Probe OK</option>
                <option value="fallback">Fallbacks</option>
                <option value="refusal">Refusals Stripped</option>
                <option value="deprecated">404 Dead Model</option>
                <option value="rate_limited">Rate Limited (429)</option>
                <option value="error">Errors</option>
                <option value="disabled">Paused</option>
              </select>

              <select
                value={activityTaskFilter}
                onChange={(e) => setActivityTaskFilter(e.target.value)}
                style={{ ...cfStyles.input, fontSize: "12px", padding: "6px 10px" }}
              >
                <option value="all">All AI Tasks</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
                <option value="model_probe">Live Model Probes</option>
              </select>

              <div style={{ position: "relative", flex: "1 1 200px", maxWidth: "300px" }}>
                <Search size={13} color={CF.textMuted} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
                <input
                  type="text"
                  placeholder="Search model, target, detail..."
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  style={{ ...cfStyles.input, width: "100%", paddingLeft: "30px", fontSize: "12px" }}
                />
              </div>
            </div>

            <button type="button" onClick={handleClearActivity} style={{ ...cfStyles.btnGhost, fontSize: "12px", color: CF.textMuted }}>
              <Trash2 size={13} /> Clear Log
            </button>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                  <th style={{ padding: "9px 14px" }}>Time</th>
                  <th style={{ padding: "9px 10px" }}>Pipeline</th>
                  <th style={{ padding: "9px 10px" }}>Model</th>
                  <th style={{ padding: "9px 10px" }}>Status</th>
                  <th style={{ padding: "9px 10px" }}>Tokens / Cost</th>
                  <th style={{ padding: "9px 10px" }}>Latency</th>
                  <th style={{ padding: "9px 14px" }}>Target &amp; Detail</th>
                </tr>
              </thead>
              <tbody>
                {filteredTimeline.slice(0, 120).map((ev, i) => (
                  <tr key={`${ev.ts}-${i}`} style={{ borderTop: `1px solid ${CF.border}` }}>
                    <td style={{ padding: "9px 14px", whiteSpace: "nowrap", color: CF.textMuted, fontFamily: CF.mono, fontSize: "11px" }}>
                      {formatRelTime(ev.at)}
                    </td>
                    <td style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                      <span style={cfBadgeStyle("neutral")}>{ev.task_type}</span>
                    </td>
                    <td style={{ padding: "9px 10px", fontFamily: CF.mono, color: CF.text }}>
                      {ev.model}
                      {ev.requested_model && ev.requested_model !== ev.model && (
                        <div style={{ fontSize: "10px", color: CF.warning }}>fallback from {ev.requested_model}</div>
                      )}
                    </td>
                    <td style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                      <CfStatusPill tone={toneForEventStatus(ev.status)} label={labelForEventStatus(ev.status)} />
                    </td>
                    <td style={{ padding: "9px 10px", fontFamily: CF.mono, whiteSpace: "nowrap", color: CF.textSecondary }}>
                      {ev.total_tokens > 0 ? (
                        <>
                          {formatTokens(ev.total_tokens)}{" "}
                          <span style={{ color: CF.textDim }}>({formatUsd(ev.cost_usd, 5)})</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td style={{ padding: "9px 10px", fontFamily: CF.mono, whiteSpace: "nowrap", color: CF.textMuted }}>
                      {ev.latency_ms ? `${ev.latency_ms}ms` : "—"}
                    </td>
                    <td style={{ padding: "9px 14px", color: CF.textSecondary, maxWidth: "360px" }}>
                      {ev.target && (
                        <span style={{ color: CF.accent, fontFamily: CF.mono, marginRight: "6px" }}>{ev.target}</span>
                      )}
                      <span>{ev.detail || "—"}</span>
                    </td>
                  </tr>
                ))}
                {filteredTimeline.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ padding: "28px", textAlign: "center", color: CF.textMuted }}>
                      No AI activity events match your current filters yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 4: BUDGET GUARDRAILS & ADMIN AI AUDIT HISTORY
          ======================================================== */}
      {subTab === "governance" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px", alignItems: "start" }}>
          {/* Budget & Safety Circuit Breaker */}
          <form onSubmit={handleSaveBudget} style={{ ...cfStyles.card, padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <ShieldCheck size={16} color={CF.accent} />
              <span style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>Spend Budget &amp; Safety Guardrails</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
              <div>
                <label style={{ fontSize: "11px", color: CF.textMuted, display: "block", marginBottom: "5px" }}>
                  Daily Budget Cap ($)
                </label>
                <input
                  type="number"
                  step="0.25"
                  min="0.1"
                  value={budgetForm.daily_budget_usd}
                  onChange={(e) => setBudgetForm((p) => ({ ...p, daily_budget_usd: e.target.value }))}
                  style={{ ...cfStyles.input, width: "100%", fontFamily: CF.mono }}
                />
              </div>
              <div>
                <label style={{ fontSize: "11px", color: CF.textMuted, display: "block", marginBottom: "5px" }}>
                  Monthly Budget Cap ($)
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={budgetForm.monthly_budget_usd}
                  onChange={(e) => setBudgetForm((p) => ({ ...p, monthly_budget_usd: e.target.value }))}
                  style={{ ...cfStyles.input, width: "100%", fontFamily: CF.mono }}
                />
              </div>
              <div>
                <label style={{ fontSize: "11px", color: CF.textMuted, display: "block", marginBottom: "5px" }}>
                  Low-Credit Alert ($)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={budgetForm.low_credit_alert_usd}
                  onChange={(e) => setBudgetForm((p) => ({ ...p, low_credit_alert_usd: e.target.value }))}
                  style={{ ...cfStyles.input, width: "100%", fontFamily: CF.mono }}
                />
              </div>
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "10px",
                padding: "11px 12px",
                borderRadius: "9px",
                background: CF.surfaceAlt,
                border: `1px solid ${CF.border}`,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={budgetForm.auto_pause_nonessential_on_budget}
                onChange={(e) => setBudgetForm((p) => ({ ...p, auto_pause_nonessential_on_budget: e.target.checked }))}
                style={{ marginTop: "3px" }}
              />
              <div>
                <div style={{ fontSize: "12.5px", fontWeight: 600, color: CF.text }}>
                  Auto-Pause Non-Essential AI when Daily Budget is Reached
                </div>
                <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "2px" }}>
                  Pauses Creative Captions, Highlights, and Persona synthesis (falling back to safe deterministic pools) while keeping Category Router, Payment Verifier, and Admin AI Audits online.
                </div>
              </div>
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" disabled={savingBudget} style={cfStyles.btnPrimary}>
                {savingBudget ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
                Save Guardrails
              </button>
            </div>
          </form>

          {/* Admin AI Audit History Summary */}
          <div style={{ ...cfStyles.card, padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <History size={16} color="#a78bfa" />
                <span style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>
                  Admin AI Audit Reports ({auditReports.total_all_time ?? 0})
                </span>
              </div>
              <span style={cfBadgeStyle("info")}>{auditReports.total_window ?? 0} in {windowKey}</span>
            </div>

            {auditReports.by_model?.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {auditReports.by_model.map((bm) => (
                  <span key={bm.model} style={{ ...cfBadgeStyle("neutral"), fontFamily: CF.mono }}>
                    {bm.model}: {bm.runs}
                  </span>
                ))}
              </div>
            )}

            <div style={{ maxHeight: "340px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
              {(auditReports.recent || []).map((rep) => (
                <div
                  key={rep.id}
                  style={{
                    padding: "10px 12px",
                    borderRadius: "9px",
                    background: CF.surfaceAlt,
                    border: `1px solid ${CF.border}`,
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <span style={cfBadgeStyle("info")}>{rep.domain}</span>
                      {rep.health_score != null && (
                        <CfStatusPill
                          tone={rep.health_score >= 82 ? "success" : rep.health_score >= 62 ? "warning" : "danger"}
                          label={`${rep.health_score}/100`}
                        />
                      )}
                      <span style={{ fontSize: "11px", fontFamily: CF.mono, color: CF.textMuted }}>
                        {rep.model_used || "deterministic"}
                      </span>
                    </div>
                    <span style={{ fontSize: "11px", color: CF.textDim }}>
                      {formatRelTime(rep.created_at)}
                    </span>
                  </div>
                  <div style={{ fontSize: "12.5px", color: CF.text, fontWeight: 500 }}>
                    {rep.headline || "AI Audit Report"}
                  </div>
                </div>
              ))}
              {(!auditReports.recent || auditReports.recent.length === 0) && (
                <div style={{ fontSize: "12px", color: CF.textMuted, padding: "12px 0" }}>
                  No saved Admin AI Audit reports yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Portaled Task Config Modal */}
      {editingTask && (
        <AiTaskConfigModal
          task={editingTask}
          catalog={catalog}
          onClose={() => setEditingTask(null)}
          onSaved={() => fetchOverview({ silent: true, forceRefresh: true })}
        />
      )}

      {/* Decision-Review Modals (Zero Blind Actions) */}
      {reviewAction?.type === "repair" && (
        <AdminActionReviewModal
          title="Review Deprecated Model Replacements"
          subtitle="Verify each retired/404 model swap before updating runtime routing across affected AI pipelines."
          tone="danger"
          impactSummary="Replaces dead models returning HTTP 404 with verified live models immediately (no service restart needed)."
          metrics={[
            { label: "Dead Model Refs", value: String((data?.deprecated_models || []).length), tone: "danger" },
            { label: "Live OR Models", value: String(orProv.live_catalog_count || 0), tone: "success" },
            { label: "Live Groq Models", value: String(groqProv.live_catalog_count || 0), tone: "success" },
          ]}
          items={(data?.deprecated_models || []).map((d, idx) => ({
            id: `${d.task_id}:${d.model}:${idx}`,
            title: d.task_label || d.task_id,
            subtitle: `Task ID: ${d.task_id}`,
            diffFrom: d.model,
            diffTo: d.suggested_replacement,
            badge: "404 Dead",
            badgeTone: "danger",
          }))}
          confirmLabel="Apply All Swaps"
          busy={repairing}
          onClose={() => setReviewAction(null)}
          onConfirm={executeRepairDeprecated}
        />
      )}

      {reviewAction?.type === "pause_task" && reviewAction.task && (
        <AdminActionReviewModal
          title={`Review & Pause "${reviewAction.task.label}"?`}
          subtitle={`Service: ${reviewAction.task.service} • Group: ${reviewAction.task.group}`}
          tone={reviewAction.task.essential ? "danger" : "warning"}
          impactSummary={
            reviewAction.task.essential
              ? "This is an ESSENTIAL AI pipeline. Pausing it immediately stops LLM calls on these endpoints and forces deterministic fallbacks until resumed."
              : "Pausing stops LLM token spend for this pipeline and falls back cleanly to safe heuristic/pool defaults until resumed."
          }
          metrics={[
            { label: `Calls (${windowKey})`, value: String(reviewAction.task.stats?.calls || 0) },
            { label: "Tokens", value: formatTokens(reviewAction.task.stats?.total_tokens) },
            { label: "Tracked Spend", value: formatUsd(reviewAction.task.stats?.cost_usd, 4) },
            { label: "Essential", value: reviewAction.task.essential ? "YES" : "No", tone: reviewAction.task.essential ? "danger" : "neutral" },
          ]}
          items={(reviewAction.task.endpoints || []).map((ep) => ({
            id: ep,
            title: ep,
            subtitle: `Models: ${(reviewAction.task.models || []).slice(0, 3).join(", ")}`,
            badge: "Will Pause",
            badgeTone: "warning",
          }))}
          confirmLabel="Pause Pipeline"
          busy={togglingTaskId === reviewAction.task.id}
          onClose={() => setReviewAction(null)}
          onConfirm={() => executeToggleTask(reviewAction.task, false)}
        />
      )}

      {reviewAction?.type === "reset_task" && reviewAction.task && (
        <AdminActionReviewModal
          title={`Reset "${reviewAction.task.label}" to Verified Defaults?`}
          subtitle="Removes your custom runtime override and restores the canonical model chain, temperature, and max tokens."
          tone="warning"
          items={(reviewAction.task.models || []).map((m, i) => ({
            id: `${m}:${i}`,
            title: `Current Model #${i + 1}: ${m}`,
            subtitle: `temp ${reviewAction.task.temperature} • max ${reviewAction.task.max_tokens} tok`,
            badge: "Custom Override",
            badgeTone: "warning",
          }))}
          confirmLabel="Reset to Defaults"
          busy={resettingTask}
          onClose={() => setReviewAction(null)}
          onConfirm={() => executeResetTask(reviewAction.task)}
        />
      )}

      {reviewAction?.type === "clear_activity" && (
        <AdminActionReviewModal
          title="Clear Rolling AI Activity Stream?"
          subtitle="Removes recent per-call rows from ai_activity_log.json while preserving daily spend/token rollups and PostgreSQL audit reports."
          tone="danger"
          impactSummary="Daily trend charts, OpenRouter billing figures, and saved Admin AI Audit reports are NOT affected."
          metrics={[
            { label: "Activity Rows", value: String(timeline.length) },
            { label: "Errors in Window", value: String(summary.error_count || 0), tone: summary.error_count > 0 ? "danger" : "success" },
            { label: "Refusals", value: String(summary.refusal_count || 0), tone: summary.refusal_count > 0 ? "warning" : "neutral" },
          ]}
          items={timeline.slice(0, 8).map((ev, i) => ({
            id: `${ev.ts}-${i}`,
            title: `${ev.task_type} • ${ev.model}`,
            subtitle: `${formatRelTime(ev.at)} • ${formatTokens(ev.total_tokens)} tok • ${formatUsd(ev.cost_usd, 5)}`,
            detail: ev.detail,
            badge: labelForEventStatus(ev.status),
            badgeTone: toneForEventStatus(ev.status),
          }))}
          confirmLabel="Clear Rolling Log"
          busy={clearingLog}
          onClose={() => setReviewAction(null)}
          onConfirm={executeClearActivity}
        />
      )}
    </div>
  );
}
