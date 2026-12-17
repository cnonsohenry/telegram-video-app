import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Brain,
  Sparkles,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  TrendingUp,
  Wrench,
  Clock,
  History,
  Activity,
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import { CF, cfStyles, CfStatusPill, cfBadgeStyle, cfSegmentBtnStyle } from "./adminTheme";
import {
  CopyButton,
  formatBulletSectionMarkdown,
  formatActionItemText,
  formatActionsSectionMarkdown,
  formatDomainAuditMarkdown,
} from "./adminCopyUtils";
import { AdminAiModelSelect, useSelectedAdminAiModel } from "./adminAiModels";

const DOMAIN_META = {
  engine_tasks: {
    title: "Engine Automation AI Overview & Audit",
    group: "Operations",
    defaultWindow: "24h",
  },
  cookies: {
    title: "Session Cookies & Auth Fleet AI Overview & Audit",
    group: "Operations",
    defaultWindow: "24h",
  },
  ai_ops: {
    title: "AI Operations, Models & Spend AI Overview & Audit",
    group: "Operations",
    defaultWindow: "7d",
  },
  seo: {
    title: "SEO, Indexing & Organic Growth AI Overview & Audit",
    group: "Operations",
    defaultWindow: "7d",
  },
  overview: {
    title: "Executive Platform AI Overview & Audit",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  stories: {
    title: "Stories & Views AI Audit",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  downloads: {
    title: "Downloads & Watermark AI Audit",
    group: "Telemetry",
    defaultWindow: "7d",
  },
  engagement_likes: {
    title: "Likes Engagement AI Audit",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  engagement_comments: {
    title: "Comments Engagement AI Audit",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  engagement_saves: {
    title: "Bookmark Saves AI Audit",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  engagement_follows: {
    title: "Creator Follows AI Audit",
    group: "Telemetry",
    defaultWindow: "30d",
  },
  creators: {
    title: "Creator Roster & CRM AI Audit",
    group: "Operations",
    defaultWindow: "30d",
  },
  userbots: {
    title: "Userbot Fleet AI Audit",
    group: "Operations",
    defaultWindow: "7d",
  },
  videos: {
    title: "Content Catalog & Policy AI Audit",
    group: "Operations",
    defaultWindow: "30d",
  },
  users: {
    title: "User Growth & Verification AI Audit",
    group: "Operations",
    defaultWindow: "30d",
  },
  transactions: {
    title: "Revenue, Ledger & Payouts AI Audit",
    group: "Finance & Trust",
    defaultWindow: "30d",
  },
  kyc: {
    title: "18+ KYC Queue & Fraud AI Audit",
    group: "Finance & Trust",
    defaultWindow: "30d",
  },
  support: {
    title: "Support, Crashes & Playback QoE AI Audit",
    group: "Finance & Trust",
    defaultWindow: "7d",
  },
  moderation: {
    title: "Moderation & Safety Queue AI Audit",
    group: "Finance & Trust",
    defaultWindow: "30d",
  },
};

const WINDOW_OPTIONS = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "all", label: "All" },
];

function getAuthHeaders() {
  const token = localStorage.getItem("auth_token") || localStorage.getItem("token") || "";
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

function toneForHealth(score, grade) {
  const s = Number(score);
  if (grade === "Action Needed" || (Number.isFinite(s) && s < 62)) return "danger";
  if (grade === "Watch" || (Number.isFinite(s) && s < 82)) return "warning";
  return "success";
}

function metricDotColor(tone) {
  if (tone === "good") return CF.success;
  if (tone === "warn") return CF.warning;
  if (tone === "bad") return CF.danger;
  return CF.accent;
}

function priorityVariant(priority) {
  const p = String(priority || "").toUpperCase();
  if (p === "HIGH") return "danger";
  if (p === "MEDIUM") return "warning";
  return "accent";
}

function formatRelTime(isoStr) {
  if (!isoStr) return "";
  const ts = new Date(isoStr).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function ListSectionCard({ icon, title, items, emptyText, accentColor = CF.accent }) {
  return (
    <div
      style={{
        background: CF.bgElevated,
        border: `1px solid ${CF.borderSubtle}`,
        borderRadius: "14px",
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "12px",
            fontWeight: "700",
            color: CF.textPrimary,
            letterSpacing: "0.02em",
          }}
        >
          <span style={{ color: accentColor, display: "inline-flex" }}>{icon}</span>
          <span>{title}</span>
        </div>
        {Array.isArray(items) && items.length > 0 && (
          <CopyButton
            compact
            text={formatBulletSectionMarkdown(title, items)}
            toastLabel={title}
            title={`Copy ${title}`}
          />
        )}
      </div>
      {Array.isArray(items) && items.length > 0 ? (
        <ul
          style={{
            margin: 0,
            paddingLeft: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
          }}
        >
          {items.map((item, idx) => (
            <li
              key={idx}
              style={{
                fontSize: "12.5px",
                lineHeight: 1.5,
                color: CF.textSecondary,
              }}
            >
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <div style={{ fontSize: "12px", color: CF.textMuted }}>{emptyText}</div>
      )}
    </div>
  );
}

export default function AdminAiAuditPanel({
  domain,
  title,
  defaultExpanded = false,
  externalRefreshKey = 0,
  onActionClick,
}) {
  const meta = DOMAIN_META[domain] || {
    title: `${domain} AI Overview & Audit`,
    group: "Operations",
    defaultWindow: "30d",
  };

  const [expanded, setExpanded] = useState(Boolean(defaultExpanded));
  const [timeRange, setTimeRange] = useState(meta.defaultWindow || "30d");
  const [reports, setReports] = useState([]);
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState("");
  const { selectedModel, setSelectedModel, models: aiModels, selectedModelMeta } = useSelectedAdminAiModel();
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setTimeRange(DOMAIN_META[domain]?.defaultWindow || "30d");
    setExpanded(Boolean(defaultExpanded));
    setError("");
  }, [domain, defaultExpanded]);

  const fetchHistory = useCallback(async () => {
    if (!domain) return;
    setLoadingHistory(true);
    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/admin/ai-audit/reports?domain=${encodeURIComponent(domain)}&limit=8`,
        { headers: getAuthHeaders() }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!mountedRef.current) return;
      const list = Array.isArray(json.reports) ? json.reports : [];
      setReports(list);
      setSelectedReportId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id || null;
      });
    } catch (err) {
      if (mountedRef.current) {
        setReports([]);
      }
    } finally {
      if (mountedRef.current) setLoadingHistory(false);
    }
  }, [domain]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory, externalRefreshKey]);

  const runAiAudit = async (overrideRange) => {
    const activeRange = overrideRange || timeRange;
    setAnalyzing(true);
    setExpanded(true);
    setError("");
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/ai-audit/analyze`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          domain,
          timeRange: activeRange,
          model: selectedModel,
          forceRefresh: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.report) {
        throw new Error(json.error || `AI audit failed (${res.status})`);
      }
      if (!mountedRef.current) return;
      const newRep = json.report;
      setReports((prev) => [newRep, ...prev.filter((r) => r.id !== newRep.id)].slice(0, 8));
      setSelectedReportId(newRep.id);
      showToast("AI Overview & Audit completed", "success");
    } catch (err) {
      if (mountedRef.current) {
        setError(err.message || "Failed to generate AI audit");
        showToast(err.message || "Failed to generate AI audit", "error");
      }
    } finally {
      if (mountedRef.current) setAnalyzing(false);
    }
  };

  const activeReport = reports.find((r) => r.id === selectedReportId) || reports[0] || null;
  const analysis = activeReport?.analysis || null;
  const healthScore = analysis?.health_score;
  const healthGrade = analysis?.health_grade || (healthScore != null ? (healthScore >= 82 ? "Healthy" : healthScore >= 62 ? "Watch" : "Action Needed") : null);
  const healthTone = healthGrade ? toneForHealth(healthScore, healthGrade) : "neutral";
  const metrics = Array.isArray(activeReport?.metrics) ? activeReport.metrics : [];

  return (
    <div
      style={{
        ...cfStyles.card,
        padding: expanded ? "18px 20px" : "14px 18px",
        borderColor: analyzing ? CF.accentBorder : CF.borderSubtle,
        background: CF.bgSurface,
        display: "flex",
        flexDirection: "column",
        gap: expanded ? "16px" : "8px",
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div
          onClick={() => setExpanded((v) => !v)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            cursor: "pointer",
            minWidth: "240px",
            flex: "1 1 300px",
          }}
        >
          <div
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "10px",
              background: CF.accentBg,
              border: `1px solid ${CF.accentBorder}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Brain size={17} color={CF.accent} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span
                style={{
                  fontSize: "14px",
                  fontWeight: "700",
                  color: CF.textPrimary,
                  fontFamily: CF.display,
                }}
              >
                {title || meta.title}
              </span>
              <span style={cfBadgeStyle("neutral")}>{meta.group}</span>
              {analysis && healthGrade && (
                <CfStatusPill
                  tone={healthTone}
                  label={`${healthScore ?? "--"}/100 · ${healthGrade}`}
                  mono
                />
              )}
              {activeReport?.created_at && (
                <span
                  style={{
                    fontSize: "11px",
                    color: CF.textMuted,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <Clock size={11} />
                  {formatRelTime(activeReport.created_at)}
                </span>
              )}
            </div>
            {!expanded && (
              <div
                style={{
                  fontSize: "12px",
                  color: activeReport ? CF.textSecondary : CF.textMuted,
                  marginTop: "3px",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {activeReport?.headline ||
                  (loadingHistory
                    ? "Loading latest AI audit status..."
                    : "Click Run AI Audit for live overview, anomaly checks & action recommendations.")}
              </div>
            )}
          </div>
        </div>

        {/* Right Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "2px",
              background: CF.bgElevated,
              padding: "3px",
              borderRadius: "9999px",
              border: `1px solid ${CF.borderSubtle}`,
            }}
          >
            {WINDOW_OPTIONS.map((w) => (
              <button
                key={w.id}
                type="button"
                disabled={analyzing}
                onClick={() => setTimeRange(w.id)}
                style={{
                  ...cfSegmentBtnStyle(timeRange === w.id),
                  padding: "4px 10px",
                  fontSize: "11px",
                }}
              >
                {w.label}
              </button>
            ))}
          </div>

          <AdminAiModelSelect
            value={selectedModel}
            onChange={setSelectedModel}
            models={aiModels}
            disabled={analyzing}
            compact
          />

          {reports.length > 1 && expanded && (
            <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
              <History
                size={12}
                color={CF.textMuted}
                style={{ position: "absolute", left: "10px", pointerEvents: "none" }}
              />
              <select
                value={activeReport?.id || ""}
                onChange={(e) => setSelectedReportId(Number(e.target.value))}
                style={{
                  ...cfStyles.select,
                  paddingLeft: "28px",
                  fontSize: "11px",
                }}
                aria-label="Select AI Audit History"
              >
                {reports.map((r, idx) => (
                  <option key={r.id} value={r.id}>
                    {idx === 0 ? "Latest" : `Run #${reports.length - idx}`} · {r.time_window} ·{" "}
                    {formatRelTime(r.created_at)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {analysis && (
            <CopyButton
              label="Copy All"
              toastLabel="Full AI audit"
              title="Copy full AI audit report as Markdown"
              getText={() =>
                formatDomainAuditMarkdown({
                  title: title || meta.title,
                  domain,
                  report: activeReport,
                  analysis,
                  metrics,
                })
              }
            />
          )}

          <button
            type="button"
            disabled={analyzing}
            onClick={() => runAiAudit()}
            style={{
              ...cfStyles.btnPrimary,
              opacity: analyzing ? 0.7 : 1,
            }}
          >
            {analyzing ? (
              <RefreshCw size={13} style={{ animation: "spin 1s linear infinite" }} />
            ) : (
              <Sparkles size={13} />
            )}
            <span>{analyzing ? "Auditing..." : activeReport ? "Re-run AI Audit" : "Run AI Audit"}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            style={cfStyles.iconBtn}
            title={expanded ? "Collapse AI Audit" : "Expand AI Audit"}
            aria-label={expanded ? "Collapse AI Audit" : "Expand AI Audit"}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {/* Expanded Body */}
      {expanded && (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {error && (
            <div
              style={{
                background: CF.dangerBg,
                border: `1px solid ${CF.dangerBorder}`,
                borderRadius: "12px",
                padding: "10px 14px",
                color: CF.danger,
                fontSize: "12.5px",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <AlertTriangle size={14} />
              <span>{error}</span>
            </div>
          )}

          {analyzing && !analysis && (
            <div
              style={{
                background: CF.bgElevated,
                border: `1px solid ${CF.accentBorder}`,
                borderRadius: "14px",
                padding: "20px",
                display: "flex",
                alignItems: "center",
                gap: "12px",
                color: CF.textSecondary,
                fontSize: "13px",
              }}
            >
              <RefreshCw size={16} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} />
              <span>
                Collecting live telemetry, scanning anomalies, and synthesizing executive audit for{" "}
                <strong style={{ color: CF.textPrimary }}>{meta.title}</strong> using{" "}
                <strong style={{ color: CF.accent }}>{selectedModelMeta?.label || selectedModel}</strong>...
              </span>
            </div>
          )}

          {!analyzing && !analysis && !loadingHistory && (
            <div
              style={{
                background: CF.bgElevated,
                border: `1px dashed ${CF.borderStrong}`,
                borderRadius: "14px",
                padding: "18px 20px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              <div>
                <div style={{ fontSize: "13px", fontWeight: "600", color: CF.textPrimary }}>
                  No saved AI audit report yet for this section
                </div>
                <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "3px" }}>
                  Run an instant AI Overview, Deep Analysis, and Operational Audit grounded in live database & engine metrics.
                </div>
              </div>
              <button type="button" onClick={() => runAiAudit()} style={cfStyles.btnSecondary}>
                <Sparkles size={13} color={CF.accent} />
                <span>Generate First Audit</span>
              </button>
            </div>
          )}

          {analysis && (
            <>
              {/* Live Metric Snapshot Strip */}
              {metrics.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                    <span style={{ fontSize: "11px", fontWeight: "700", color: CF.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                      Live Metrics Snapshot
                    </span>
                    <CopyButton
                      compact
                      label="Copy Metrics"
                      toastLabel="Metrics snapshot"
                      title="Copy metrics snapshot"
                      getText={() =>
                        `### ${title || meta.title} — Metrics (${activeReport?.time_window || timeRange})\n${metrics
                          .map((m) => `- **${m.label}**: ${m.value}`)
                          .join("\n")}`
                      }
                    />
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                      gap: "10px",
                    }}
                  >
                    {metrics.map((m, i) => (
                      <div
                        key={i}
                        style={{
                          background: CF.bgElevated,
                          border: `1px solid ${CF.borderSubtle}`,
                          borderRadius: "12px",
                          padding: "10px 12px",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "11px",
                            color: CF.textMuted,
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <span
                            style={{
                              width: "6px",
                              height: "6px",
                              borderRadius: "50%",
                              background: metricDotColor(m.tone),
                            }}
                          />
                          <span>{m.label}</span>
                        </div>
                        <div
                          style={{
                            fontSize: "16px",
                            fontWeight: "700",
                            color: CF.textPrimary,
                            fontFamily: CF.mono,
                            marginTop: "4px",
                          }}
                        >
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Headline & Executive Synthesis */}
              <div
                style={{
                  background: CF.bgElevated,
                  border: `1px solid ${CF.borderSubtle}`,
                  borderLeft: `3px solid ${
                    healthTone === "danger" ? CF.danger : healthTone === "warning" ? CF.warning : CF.accent
                  }`,
                  borderRadius: "14px",
                  padding: "16px 18px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "10px",
                  }}
                >
                  <div
                    style={{
                      fontSize: "15px",
                      fontWeight: "700",
                      color: CF.textPrimary,
                      lineHeight: 1.35,
                    }}
                  >
                    {analysis.headline || activeReport?.headline}
                  </div>
                  <CopyButton
                    compact
                    label="Copy Summary"
                    toastLabel="Executive summary"
                    title="Copy headline & executive summary"
                    getText={() =>
                      `### ${title || meta.title} (${healthScore ?? "--"}/100 · ${healthGrade || "Audit"})\n**${
                        analysis.headline || activeReport?.headline || ""
                      }**\n${analysis.executive_summary || activeReport?.summary_text || ""}`
                    }
                  />
                </div>
                <p
                  style={{
                    margin: "8px 0 0",
                    fontSize: "13px",
                    lineHeight: 1.6,
                    color: CF.textSecondary,
                  }}
                >
                  {analysis.executive_summary || activeReport?.summary_text}
                </p>
              </div>

              {/* 4-Panel Analysis & Audit Breakdown */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  gap: "12px",
                }}
              >
                <ListSectionCard
                  icon={<Activity size={14} />}
                  title="Key Metrics & Overview"
                  items={analysis.key_findings}
                  emptyText="No KPI summary points returned."
                  accentColor={CF.accent}
                />
                <ListSectionCard
                  icon={<ShieldAlert size={14} />}
                  title="Audit Checks & Anomalies"
                  items={analysis.audit_findings}
                  emptyText="No anomalies detected in this audit window."
                  accentColor={CF.warning}
                />
                <ListSectionCard
                  icon={<AlertTriangle size={14} />}
                  title="Risks & Bottlenecks"
                  items={analysis.risks_and_bottlenecks}
                  emptyText="No major operational bottlenecks flagged."
                  accentColor={CF.danger}
                />
                <ListSectionCard
                  icon={<TrendingUp size={14} />}
                  title="Optimization Opportunities"
                  items={analysis.opportunities}
                  emptyText="No immediate optimization notes."
                  accentColor={CF.success}
                />
              </div>

              {/* Recommended Actions */}
              {Array.isArray(analysis.recommended_actions) && analysis.recommended_actions.length > 0 && (
                <div
                  style={{
                    background: CF.bgElevated,
                    border: `1px solid ${CF.borderSubtle}`,
                    borderRadius: "14px",
                    padding: "14px 16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        fontSize: "12px",
                        fontWeight: "700",
                        color: CF.textPrimary,
                      }}
                    >
                      <Wrench size={14} color={CF.accent} />
                      <span>Prioritized Action Plan</span>
                    </div>
                    <CopyButton
                      compact
                      label="Copy Actions"
                      toastLabel="Action plan"
                      title="Copy all recommended actions"
                      getText={() =>
                        formatActionsSectionMarkdown("Prioritized Action Plan", analysis.recommended_actions)
                      }
                    />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {analysis.recommended_actions.map((act, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: "12px",
                          padding: "10px 12px",
                          background: CF.bgSurface,
                          border: `1px solid ${CF.borderSubtle}`,
                          borderRadius: "10px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginBottom: "4px" }}>
                            <CfStatusPill
                              tone={priorityVariant(act.priority)}
                              label={act.priority || "MEDIUM"}
                              mono
                            />
                            {act.area && <span style={cfBadgeStyle("neutral")}>{act.area}</span>}
                          </div>
                          <div style={{ fontSize: "13px", fontWeight: "600", color: CF.textPrimary, lineHeight: 1.45 }}>
                            {act.action}
                          </div>
                          {act.expected_impact && (
                            <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "3px" }}>
                              Impact: {act.expected_impact}
                            </div>
                          )}
                        </div>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          <CopyButton
                            compact
                            toastLabel="Action item"
                            title="Copy this action item"
                            getText={() => formatActionItemText(act)}
                          />
                          {typeof onActionClick === "function" && (
                            <button
                              type="button"
                              onClick={() => onActionClick(act)}
                              style={{ ...cfStyles.btnSecondary, padding: "5px 11px", fontSize: "11px" }}
                            >
                              <span>Inspect</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer Grounding Note */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                  fontSize: "11px",
                  color: CF.textMuted,
                  paddingTop: "2px",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <CheckCircle2 size={12} color={CF.success} />
                  <span>{analysis.confidence_note || "Grounded in live production telemetry"}</span>
                </span>
                <span style={{ fontFamily: CF.mono }}>
                  {activeReport?.model_used || "llm"} · window:{activeReport?.time_window || timeRange}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
