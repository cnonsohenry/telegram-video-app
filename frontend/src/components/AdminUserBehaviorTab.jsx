import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  Brain,
  Clock,
  Compass,
  Download,
  ExternalLink,
  FileDown,
  Filter,
  Flame,
  Globe,
  Layers,
  Loader2,
  MousePointerClick,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  Smartphone,
  Sparkles,
  TrendingUp,
  User,
  Users,
  X,
  Zap
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { CF, cfStyles, cfBadgeStyle, cfCategoryBadgeStyle, cfSegmentBtnStyle, CfStatusPill } from "./adminTheme";
import {
  CopyButton,
  formatBulletSectionMarkdown,
  formatActionItemText,
  formatActionsSectionMarkdown,
  formatBehaviorReportMarkdown,
} from "./adminCopyUtils";
import { AdminAiModelSelect, useSelectedAdminAiModel } from "./adminAiModels";

const EVENT_CAT_TONE = {
  conversion: "success",
  monetization: "accent",
  playback: "accent",
  engagement: "success",
  discovery: "neutral",
  social: "accent",
  auth: "warning",
  ads: "warning",
  creator: "accent",
  moderation: "danger",
  preference: "neutral",
  navigation: "neutral",
  session: "neutral",
  error: "danger",
  performance: "warning",
  support: "accent",
};

function formatDurationCompact(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function formatRelTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function AiReportCard({ report, isUserScope = false, compact = false }) {
  if (!report) return null;
  const a = report.analysis_json || {};
  const findings = Array.isArray(a.key_findings) ? a.key_findings : [];
  const patterns = Array.isArray(a.engagement_patterns) ? a.engagement_patterns : [];
  const risks = Array.isArray(a.retention_churn_risks) ? a.retention_churn_risks : [];
  const opps = Array.isArray(a.monetization_opportunities) ? a.monetization_opportunities : [];
  const gaps = Array.isArray(a.content_search_gaps) ? a.content_search_gaps : [];
  const actions = Array.isArray(a.recommended_actions) ? a.recommended_actions : [];
  const persona = a.user_persona_profile;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{
        padding: compact ? "14px 16px" : "18px 20px",
        borderRadius: CF.radiusMd,
        background: "linear-gradient(135deg, rgba(120,178,224,0.10) 0%, rgba(16,18,24,0.92) 100%)",
        border: `1px solid ${CF.accentBorder}`,
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={cfBadgeStyle("accent")}>
              <Sparkles size={11} style={{ marginRight: "4px" }} />
              {report.model_used || "AI Intelligence"}
            </span>
            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
              {report.focus_area || "comprehensive"} · {report.time_window || "7d"} · {formatRelTime(report.created_at)}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            {isUserScope && persona && (
              <>
                <CfStatusPill tone="accent" label={persona.segment || "Member"} />
                <CfStatusPill tone={persona.intent_level === "High" ? "success" : "neutral"} label={`Intent: ${persona.intent_level || "Low"}`} />
                <CfStatusPill tone={persona.churn_risk === "High" ? "danger" : persona.churn_risk === "Medium" ? "warning" : "success"} label={`Churn Risk: ${persona.churn_risk || "Low"}`} />
              </>
            )}
            <CopyButton
              compact
              label="Copy Summary"
              toastLabel="Executive briefing"
              title="Copy headline & executive summary"
              getText={() =>
                `### Behavioral Briefing (${report.focus_area || "comprehensive"} · ${report.time_window || "7d"})\n**${
                  a.headline || report.headline || ""
                }**\n${a.executive_summary || report.summary_text || ""}${
                  isUserScope && persona?.summary ? `\nPersona: ${persona.summary}` : ""
                }`
              }
            />
            <CopyButton
              compact
              label="Copy All"
              toastLabel="Full behavioral AI report"
              title="Copy full behavioral AI report as Markdown"
              getText={() => formatBehaviorReportMarkdown({ report, isUserScope })}
            />
          </div>
        </div>
        <h3 style={{ margin: "0 0 6px 0", fontSize: compact ? "15px" : "17px", fontWeight: "700", color: CF.textPrimary, letterSpacing: "-0.02em" }}>
          {a.headline || report.headline || "Behavioral Executive Briefing"}
        </h3>
        <p style={{ margin: 0, fontSize: "13px", lineHeight: "1.6", color: CF.textSecondary }}>
          {a.executive_summary || report.summary_text}
        </p>
        {isUserScope && persona?.summary && (
          <div style={{ marginTop: "8px", fontSize: "12px", color: CF.accent, fontFamily: CF.mono }}>
            Persona: {persona.summary}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "12px" }}>
        {[
          { title: "Key Quantified Findings", items: findings, tone: "accent" },
          { title: "Engagement Patterns", items: patterns, tone: "neutral" },
          { title: "Retention & Churn Risks", items: risks, tone: "danger" },
          { title: "Monetization Opportunities", items: opps, tone: "success" },
          { title: "Content & Search Gaps", items: gaps, tone: "warning" },
        ].filter((b) => b.items.length > 0).map((block) => (
          <div key={block.title} style={{ ...cfStyles.cardMuted, padding: "14px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", fontWeight: "700", color: CF.textPrimary, letterSpacing: "-0.01em" }}>
                {block.title}
              </span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <CfStatusPill tone={block.tone} label={String(block.items.length)} mono />
                <CopyButton
                  compact
                  text={formatBulletSectionMarkdown(block.title, block.items)}
                  toastLabel={block.title}
                  title={`Copy ${block.title}`}
                />
              </div>
            </div>
            <ul style={{ margin: 0, paddingLeft: "16px", display: "flex", flexDirection: "column", gap: "6px" }}>
              {block.items.map((item, idx) => (
                <li key={idx} style={{ fontSize: "12px", lineHeight: "1.5", color: CF.textSecondary }}>
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {actions.length > 0 && (
        <div style={{ ...cfStyles.cardMuted, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "10px" }}>
            <div style={{ fontSize: "12px", fontWeight: "700", color: CF.textPrimary, display: "flex", alignItems: "center", gap: "6px" }}>
              <Zap size={13} color={CF.accent} />
              Prioritized Recommended Actions
            </div>
            <CopyButton
              compact
              label="Copy Actions"
              toastLabel="Recommended actions"
              title="Copy all recommended actions"
              getText={() => formatActionsSectionMarkdown("Prioritized Recommended Actions", actions)}
            />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {actions.map((act, i) => (
              <div key={i} style={{
                display: "flex", alignItems: "flex-start", gap: "10px", padding: "10px 12px",
                borderRadius: CF.radiusSm, background: "rgba(255,255,255,0.025)", border: `1px solid ${CF.borderSubtle}`
              }}>
                <CfStatusPill
                  tone={act.priority === "HIGH" ? "danger" : act.priority === "MEDIUM" ? "warning" : "neutral"}
                  label={act.priority || "MEDIUM"}
                  mono
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "12.5px", fontWeight: "600", color: CF.textPrimary }}>
                    <span style={{ color: CF.accent, marginRight: "6px" }}>[{act.area || "Product"}]</span>
                    {act.action}
                  </div>
                  {act.expected_impact && (
                    <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "3px" }}>
                      Expected impact: {act.expected_impact}
                    </div>
                  )}
                </div>
                <CopyButton
                  compact
                  toastLabel="Action item"
                  title="Copy this action item"
                  getText={() => formatActionItemText(act)}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {a.confidence_note && (
        <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
          Signal Coverage: {a.confidence_note}
        </div>
      )}
    </div>
  );
}

export function UserBehaviorDossierModal({ userId, onClose, onAiReportSaved }) {
  const [dossier, setDossier] = useState(null);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState("timeline"); // "timeline" | "sessions"
  const [selectedReportIdx, setSelectedReportIdx] = useState(0);
  const { selectedModel, setSelectedModel, models: aiModels } = useSelectedAdminAiModel();

  const loadDossier = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/users/${userId}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      if (!res.ok) throw new Error("Failed to load user dossier");
      const data = await res.json();
      setDossier(data);
      setSelectedReportIdx(0);
    } catch (err) {
      showToast(err.message || "Could not load user behavior dossier", "error");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadDossier();
  }, [loadDossier]);

  const handleAnalyzeUser = async () => {
    if (!userId || analyzing) return;
    setAnalyzing(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/ai-analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          scope: "user",
          targetUserId: userId,
          timeRange: "all",
          focusArea: "comprehensive",
          model: selectedModel,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.report) throw new Error(data.error || "AI analysis failed");
      setDossier((prev) =>
        prev ? { ...prev, ai_reports: [data.report, ...(prev.ai_reports || [])] } : prev
      );
      setSelectedReportIdx(0);
      if (onAiReportSaved) onAiReportSaved(data.report);
      showToast("User AI intelligence dossier generated", "success");
    } catch (err) {
      showToast(err.message || "Failed to generate user AI dossier", "error");
    } finally {
      setAnalyzing(false);
    }
  };

  if (!userId) return null;

  const u = dossier?.user;
  const st = dossier?.stats || {};
  const reports = dossier?.ai_reports || [];
  const activeReport = reports[selectedReportIdx] || reports[0] || null;
  const maxHourEvents = Math.max(1, ...(dossier?.hourly_heatmap || []).map((h) => Number(h.events || 0)));

  return createPortal(
    <div style={cfStyles.modalOverlay} onClick={onClose}>
      <div
        style={{
          ...cfStyles.modalBox,
          maxWidth: "1020px",
          width: "95vw",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{
          padding: "18px 22px",
          borderBottom: `1px solid ${CF.borderSubtle}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {u && (
              <img
                src={resolveAvatar(u)}
                onError={handleAvatarError}
                alt={u.username}
                style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderDefault}` }}
              />
            )}
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "700", color: CF.textPrimary }}>
                  {u ? `@${u.username}` : `User #${userId}`}
                </h3>
                {u?.is_vip && <CfStatusPill tone="accent" label="VIP" />}
                {u?.is_creator && <CfStatusPill tone="success" label="Creator" />}
                {u?.is_banned && <CfStatusPill tone="danger" label="Banned" />}
              </div>
              <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "2px", fontFamily: CF.mono }}>
                {u ? `${u.display_name || u.username} · Stars: ${Number(u.stars_balance || 0).toLocaleString()} · Origin: ${u.signup_source || "web"} (${u.signup_country || "??"} / ${u.signup_device || "??"}) · Last active: ${formatRelTime(u.last_active_at || u.created_at)}` : "Loading user behavioral telemetry..."}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <AdminAiModelSelect
              value={selectedModel}
              onChange={setSelectedModel}
              models={aiModels}
              disabled={loading || analyzing}
              compact
            />
            <button
              type="button"
              onClick={handleAnalyzeUser}
              disabled={loading || analyzing}
              style={{ ...cfStyles.btnPrimary, opacity: loading || analyzing ? 0.6 : 1 }}
            >
              {analyzing ? <Loader2 size={14} className="spin" /> : <Brain size={14} />}
              <span>{analyzing ? "Analyzing..." : "AI Analyze User"}</span>
            </button>
            <button type="button" onClick={onClose} style={cfStyles.btnIcon} aria-label="Close dossier">
              <X size={16} />
            </button>
          </div>
        </div>

        <div style={{ padding: "18px 22px", overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: "18px" }}>
          {loading ? (
            <div style={{ padding: "48px 0", textAlign: "center", color: CF.textMuted, fontSize: "13px" }}>
              <Loader2 size={22} className="spin" style={{ marginBottom: "8px" }} />
              <div>Loading full user behavior dossier...</div>
            </div>
          ) : dossier ? (
            <>
              {/* AI Summary inside Dossier */}
              {activeReport ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {reports.length > 1 && (
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>SAVED AI DOSSIERS:</span>
                      {reports.map((rep, idx) => (
                        <button
                          key={rep.id}
                          type="button"
                          onClick={() => setSelectedReportIdx(idx)}
                          style={cfSegmentBtnStyle(idx === selectedReportIdx)}
                        >
                          {formatRelTime(rep.created_at)}
                        </button>
                      ))}
                    </div>
                  )}
                  <AiReportCard report={activeReport} isUserScope compact />
                </div>
              ) : (
                <div style={{
                  ...cfStyles.cardMuted,
                  padding: "14px 16px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  flexWrap: "wrap",
                }}>
                  <div style={{ fontSize: "13px", color: CF.textSecondary }}>
                    No AI behavioral analysis generated for <strong style={{ color: CF.textPrimary }}>@{u?.username}</strong> yet.
                  </div>
                  <button type="button" onClick={handleAnalyzeUser} disabled={analyzing} style={cfStyles.btnSecondary}>
                    <Sparkles size={13} color={CF.accent} />
                    <span>Generate AI Dossier Now</span>
                  </button>
                </div>
              )}

              {/* KPI Grid */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
                {[
                  { label: "Total Events", val: Number(st.total_events || 0).toLocaleString(), sub: `${st.total_sessions || 0} sessions` },
                  { label: "Avg Session", val: formatDurationCompact(st.avg_session_sec), sub: `${formatDurationCompact(st.total_session_sec)} total` },
                  { label: "Video Plays", val: Number(st.video_plays || 0).toLocaleString(), sub: `${Number(st.completion_rate || 0).toFixed(1)}% completion` },
                  { label: "Social / Engagements", val: Number((st.likes_saves || 0) + (st.shares || 0) + (st.comments || 0)).toLocaleString(), sub: `${st.shares || 0} shares · ${st.downloads || 0} dl` },
                  { label: "Searches & Views", val: `${st.searches || 0} / ${st.profile_views || 0}`, sub: `${st.skips || 0} quick skips` },
                  { label: "Money Intent / Paid", val: `${st.monetization_intents || 0} / ${st.conversions || 0}`, sub: "intents / conversions" },
                ].map((k) => (
                  <div key={k.label} style={{ ...cfStyles.cardMuted, padding: "12px 14px" }}>
                    <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "600", marginBottom: "4px" }}>{k.label}</div>
                    <div style={{ fontSize: "18px", fontWeight: "700", color: CF.textPrimary, fontFamily: CF.mono }}>{k.val}</div>
                    <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "2px" }}>{k.sub}</div>
                  </div>
                ))}
              </div>

              {/* Affinity + 24h UTC Curve */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px" }}>
                <div style={{ ...cfStyles.cardMuted, padding: "14px 16px" }}>
                  <div style={{ fontSize: "12px", fontWeight: "700", color: CF.textPrimary, marginBottom: "10px" }}>
                    Category Affinities & Search Intent
                  </div>
                  {(dossier.category_affinities || []).length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "7px", marginBottom: "12px" }}>
                      {dossier.category_affinities.slice(0, 6).map((c) => {
                        const topCount = dossier.category_affinities[0]?.events || 1;
                        return (
                          <div key={c.category}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", marginBottom: "3px" }}>
                              <span style={cfCategoryBadgeStyle(c.category)}>{c.category}</span>
                              <span style={{ color: CF.textMuted, fontFamily: CF.mono }}>{c.events} events</span>
                            </div>
                            <div style={{ height: "5px", borderRadius: "9999px", background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                              <div style={{ width: `${Math.min(100, (c.events / topCount) * 100)}%`, height: "100%", background: CF.accent }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ fontSize: "12px", color: CF.textMuted, marginBottom: "10px" }}>No category signals recorded yet.</div>
                  )}
                  {(dossier.recent_searches || []).length > 0 && (
                    <div>
                      <div style={{ fontSize: "11px", color: CF.textMuted, marginBottom: "6px", fontFamily: CF.mono }}>SEARCH QUERIES</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                        {dossier.recent_searches.slice(0, 10).map((q) => (
                          <span key={q.query} style={cfBadgeStyle("neutral")}>
                            "{q.query}" ({q.count})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ ...cfStyles.cardMuted, padding: "14px 16px" }}>
                  <div style={{ fontSize: "12px", fontWeight: "700", color: CF.textPrimary, marginBottom: "10px" }}>
                    24h Activity Rhythm (UTC) & Top Actions
                  </div>
                  <div style={{ display: "flex", alignItems: "flex-end", gap: "3px", height: "72px", marginBottom: "12px", paddingTop: "8px" }}>
                    {(dossier.hourly_heatmap || []).map((h) => (
                      <div
                        key={h.hour}
                        title={`${String(h.hour).padStart(2, "0")}:00 UTC — ${h.events} events`}
                        style={{
                          flex: 1,
                          height: `${Math.max(8, Math.round((h.events / maxHourEvents) * 100))}%`,
                          borderRadius: "3px 3px 0 0",
                          background: h.events > 0 ? CF.accent : "rgba(255,255,255,0.06)",
                          opacity: h.events > 0 ? Math.max(0.4, h.events / maxHourEvents) : 0.4,
                        }}
                      />
                    ))}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                    {(dossier.top_event_types || []).slice(0, 8).map((ev) => (
                      <span key={ev.event_type} style={cfBadgeStyle(EVENT_CAT_TONE[ev.event_category] || "neutral")}>
                        {ev.event_type}: {ev.count}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sub-tab Switcher: Chronological Events vs Sessions */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button type="button" onClick={() => setActiveSubTab("timeline")} style={cfSegmentBtnStyle(activeSubTab === "timeline")}>
                    Activity Timeline ({(dossier.timeline || []).length})
                  </button>
                  <button type="button" onClick={() => setActiveSubTab("sessions")} style={cfSegmentBtnStyle(activeSubTab === "sessions")}>
                    Sessions ({(dossier.sessions || []).length})
                  </button>
                </div>
              </div>

              {activeSubTab === "timeline" ? (
                <div style={{ borderRadius: CF.radiusSm, border: `1px solid ${CF.borderSubtle}`, overflow: "hidden" }}>
                  <div style={{ overflowX: "auto", maxHeight: "320px" }}>
                    <table className="cf-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: "700px" }}>
                      <thead>
                        <tr>
                          <th style={thS}>Time</th>
                          <th style={thS}>Event</th>
                          <th style={thS}>Category</th>
                          <th style={thS}>Target</th>
                          <th style={thS}>Page</th>
                          <th style={thS}>Source / Device</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(dossier.timeline || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "12.5px" }}>
                              No activity events captured for this user yet.
                            </td>
                          </tr>
                        ) : (
                          dossier.timeline.map((ev) => (
                            <tr key={ev.id} style={trS}>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textMuted }}>{formatRelTime(ev.created_at)}</td>
                              <td style={tdS}>
                                <CfStatusPill tone={EVENT_CAT_TONE[ev.event_category] || "neutral"} label={ev.event_type} mono />
                              </td>
                              <td style={{ ...tdS, fontSize: "12px", color: CF.textSecondary }}>{ev.category || ev.event_category}</td>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11.5px", color: CF.textPrimary }}>
                                {ev.target_type ? `${ev.target_type}:${ev.target_id || "—"}` : ev.target_id || "—"}
                              </td>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textMuted }}>{ev.page_path || "/"}</td>
                              <td style={{ ...tdS, fontSize: "11.5px", color: CF.textMuted }}>
                                {ev.source || "client"} · {ev.device_type || "—"} · {ev.country_code || "—"}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div style={{ borderRadius: CF.radiusSm, border: `1px solid ${CF.borderSubtle}`, overflow: "hidden" }}>
                  <div style={{ overflowX: "auto", maxHeight: "320px" }}>
                    <table className="cf-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: "700px" }}>
                      <thead>
                        <tr>
                          <th style={thS}>Started</th>
                          <th style={thS}>Duration</th>
                          <th style={thS}>Events / Views</th>
                          <th style={thS}>Entry Path</th>
                          <th style={thS}>Referrer / UTM</th>
                          <th style={thS}>Location & Client</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(dossier.sessions || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "12.5px" }}>
                              No recorded web sessions yet.
                            </td>
                          </tr>
                        ) : (
                          dossier.sessions.map((s) => (
                            <tr key={s.session_id} style={trS}>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textMuted }}>{formatRelTime(s.last_seen_at)}</td>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "12px", fontWeight: "600", color: CF.textPrimary }}>{formatDurationCompact(s.duration_seconds)}</td>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "12px" }}>{s.event_count} ev / {s.page_views} pv</td>
                              <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textSecondary }}>{s.entry_path || "/"}</td>
                              <td style={{ ...tdS, fontSize: "11.5px", color: CF.textMuted }}>{s.utm_source || s.referrer || "Direct"}</td>
                              <td style={{ ...tdS, fontSize: "11.5px", color: CF.textMuted }}>{s.country_code || "—"} · {s.device_type || "—"} / {s.browser || "—"}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

const thS = {
  padding: "10px 14px",
  fontSize: "10.5px",
  fontWeight: "600",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  color: CF.textMuted,
  textAlign: "left",
  borderBottom: `1px solid ${CF.borderSubtle}`,
  background: "rgba(255,255,255,0.02)",
};

const tdS = {
  padding: "10px 14px",
  fontSize: "12.5px",
  color: CF.textPrimary,
  borderBottom: `1px solid ${CF.borderSubtle}`,
  verticalAlign: "middle",
};

const trS = {
  transition: "background 0.15s ease",
};

export default function AdminUserBehaviorTab({ onOpenExport, onInspectUser, onOpenSupportTab }) {
  const [timeRange, setTimeRange] = useState("7d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [focusArea, setFocusArea] = useState("comprehensive");
  const [intelLens, setIntelLens] = useState("overview");
  const [eventCatFilter, setEventCatFilter] = useState("");
  const [streamSearch, setStreamSearch] = useState("");

  const [data, setData] = useState(null);
  const [diagSummary, setDiagSummary] = useState(null);
  const [reports, setReports] = useState([]);
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const { selectedModel, setSelectedModel, models: aiModels } = useSelectedAdminAiModel();

  const loadBehaviorOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("timeRange", timeRange);
      if (timeRange === "custom") {
        if (startDate) params.set("startDate", startDate);
        if (endDate) params.set("endDate", endDate);
      }
      if (eventCatFilter) params.set("eventCategory", eventCatFilter);
      if (streamSearch.trim()) params.set("search", streamSearch.trim());

      const hoursMap = { "24h": 24, "7d": 168, "30d": 720, "90d": 2160, "1y": 2160, all: 2160, custom: 168 };
      const diagHours = hoursMap[timeRange] || 168;

      const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
      const [ovRes, rptRes, diagRes] = await Promise.all([
        fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/overview?${params.toString()}`, { headers }),
        fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/ai-reports?scope=platform&limit=10`, { headers }),
        fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/diagnostics?status=open&hours=${diagHours}`, { headers }),
      ]);
      if (!ovRes.ok) throw new Error("Failed to load behavioral intelligence");
      const ovJson = await ovRes.json();
      setData(ovJson);

      if (diagRes.ok) {
        setDiagSummary(await diagRes.json());
      }

      if (rptRes.ok) {
        const rptJson = await rptRes.json();
        const rpts = rptJson.reports || [];
        setReports(rpts);
        if (rpts.length > 0 && !selectedReportId) {
          setSelectedReportId(rpts[0].id);
        }
      }
    } catch (err) {
      showToast(err.message || "Error loading behavior intelligence", "error");
    } finally {
      setLoading(false);
    }
  }, [timeRange, startDate, endDate, eventCatFilter, streamSearch, selectedReportId]);

  useEffect(() => {
    loadBehaviorOverview();
  }, [loadBehaviorOverview]);

  const handleRunPlatformAi = async () => {
    if (analyzing) return;
    setAnalyzing(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/ai-analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          scope: "platform",
          timeRange,
          startDate: timeRange === "custom" ? startDate : undefined,
          endDate: timeRange === "custom" ? endDate : undefined,
          focusArea,
          model: selectedModel,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.report) throw new Error(json.error || "AI analysis failed");
      setReports((prev) => [json.report, ...prev]);
      setSelectedReportId(json.report.id);
      showToast("AI behavioral intelligence report ready", "success");
    } catch (err) {
      showToast(err.message || "Could not run AI analysis", "error");
    } finally {
      setAnalyzing(false);
    }
  };

  const activeReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) || reports[0] || null,
    [reports, selectedReportId]
  );

  const summary = data?.summary || {};
  const intel = data?.telemetry_intelligence || {};
  const authFunnel = intel.auth_otp_funnel || {};
  const moneyFunnel = intel.monetization_funnel || {};
  const adStats = intel.ad_telemetry || {};
  const discCtr = intel.discovery_ctr || {};
  const perfQoe = intel.performance_cdn_qoe || {};
  const vitals = perfQoe.web_vitals || {};
  const dmMetrics = intel.dm_paywall_metrics || {};
  const creatorPipe = intel.creator_pipeline || {};
  const funnel = data?.conversion_funnel || [];
  const funnelMax = Math.max(1, ...funnel.map((f) => Number(f.count || 0)));
  const maxHour = Math.max(1, ...(data?.hourly_heatmap || []).map((h) => Number(h.events || 0)));
  const intentCount = funnel.find((f) => f.key === "intent")?.count || 0;
  const convertedCount = funnel.find((f) => f.key === "converted")?.count || 0;
  const intentConvPct = intentCount > 0 ? ((convertedCount / intentCount) * 100).toFixed(1) : "0.0";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Toolbar: Time Range, Focus & AI Trigger */}
      <div style={{
        ...cfStyles.card,
        padding: "14px 16px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        flexWrap: "wrap",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          {[
            { id: "24h", label: "24h" },
            { id: "7d", label: "7d" },
            { id: "30d", label: "30d" },
            { id: "90d", label: "90d" },
            { id: "1y", label: "1y" },
            { id: "all", label: "All Time" },
            { id: "custom", label: "Custom" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTimeRange(opt.id)}
              style={cfSegmentBtnStyle(timeRange === opt.id)}
            >
              {opt.label}
            </button>
          ))}
          {timeRange === "custom" && (
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginLeft: "4px" }}>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={{ ...cfStyles.input, padding: "5px 8px", fontSize: "12px" }} />
              <span style={{ color: CF.textMuted, fontSize: "12px" }}>to</span>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} style={{ ...cfStyles.input, padding: "5px 8px", fontSize: "12px" }} />
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <select value={focusArea} onChange={(e) => setFocusArea(e.target.value)} style={cfStyles.select}>
            <option value="comprehensive">AI Focus: Comprehensive</option>
            <option value="ux_friction">AI Focus: UX Friction &amp; Bugs</option>
            <option value="retention">AI Focus: Retention &amp; Churn</option>
            <option value="monetization">AI Focus: Monetization</option>
            <option value="discovery">AI Focus: Content &amp; Search Gaps</option>
          </select>

          <AdminAiModelSelect
            value={selectedModel}
            onChange={setSelectedModel}
            models={aiModels}
            disabled={analyzing}
          />

          <button
            type="button"
            onClick={handleRunPlatformAi}
            disabled={analyzing}
            style={{ ...cfStyles.btnPrimary, opacity: analyzing ? 0.65 : 1 }}
          >
            {analyzing ? <Loader2 size={14} className="spin" /> : <Brain size={14} />}
            <span>{analyzing ? "Synthesizing AI Briefing..." : "Run AI Analysis"}</span>
          </button>

          <button type="button" onClick={loadBehaviorOverview} disabled={loading} style={cfStyles.btnSecondary} title="Reload telemetry">
            <RefreshCw size={13} className={loading ? "spin" : ""} />
          </button>

          {onOpenExport && (
            <button
              type="button"
              onClick={() => onOpenExport({
                dataset: "behavior_events",
                filters: { timeRange, startDate, endDate },
                currentViewRows: data?.recent_events || [],
                totalMatchingCount: summary.total_events || 0,
              })}
              style={cfStyles.btnSecondary}
            >
              <FileDown size={13} color={CF.accent} />
              <span>Export</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
        {[
          {
            title: "Captured Events",
            value: Number(summary.total_events || 0).toLocaleString(),
            sub: `${summary.authenticated_events_pct || 0}% from logged-in users`,
            icon: <Activity size={15} color={CF.accent} />,
          },
          {
            title: "Active Actors",
            value: Number(summary.unique_actors || 0).toLocaleString(),
            sub: `${Number(summary.unique_users || 0).toLocaleString()} registered accounts`,
            icon: <Users size={15} color={CF.success} />,
          },
          {
            title: "Sessions & Dwell",
            value: Number(summary.total_sessions || 0).toLocaleString(),
            sub: `Avg ${formatDurationCompact(summary.avg_session_duration_sec)} · ${summary.avg_events_per_session || 0} ev/sess`,
            icon: <Clock size={15} color={CF.accent} />,
          },
          {
            title: "Money Intent -> Paid",
            value: `${convertedCount.toLocaleString()} / ${intentCount.toLocaleString()}`,
            sub: `${intentConvPct}% intent-to-paid conversion`,
            icon: <TrendingUp size={15} color={CF.success} />,
          },
        ].map((card) => (
          <div key={card.title} style={{ ...cfStyles.card, padding: "16px 18px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", color: CF.textSecondary, fontWeight: "600" }}>{card.title}</span>
              {card.icon}
            </div>
            <div style={{ fontSize: "24px", fontWeight: "700", color: CF.textPrimary, fontFamily: CF.mono, letterSpacing: "-0.02em" }}>
              {card.value}
            </div>
            <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Live Health & Triage Bridge Banner */}
      {diagSummary && (
        <div
          style={{
            ...cfStyles.card,
            padding: "12px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <ShieldAlert
              size={15}
              color={(diagSummary.counts?.open_tickets || 0) + (diagSummary.counts?.open_issues || 0) > 0 ? CF.warning : CF.success}
            />
            <span style={{ fontSize: "13px", fontWeight: "700", color: CF.textPrimary }}>Platform Friction Pulse:</span>
            <CfStatusPill
              tone={diagSummary.counts?.open_tickets > 0 ? "danger" : "success"}
              label={`${diagSummary.counts?.open_tickets || 0} open tickets`}
            />
            <CfStatusPill
              tone={diagSummary.counts?.open_issues > 0 ? "warning" : "success"}
              label={`${diagSummary.counts?.open_issues || 0} active error groups`}
            />
            <span style={cfBadgeStyle(Number(diagSummary.playback_qoe?.playback_error_rate_pct || 0) >= 3 ? "danger" : "neutral")}>
              Playback Err: {diagSummary.playback_qoe?.playback_error_rate_pct ?? 0}% · Stalls: {diagSummary.playback_qoe?.playback_stalls || 0}
            </span>
          </div>
          {onOpenSupportTab && (
            <button type="button" onClick={onOpenSupportTab} style={cfStyles.btnSecondary}>
              <span>Open Issues &amp; Support</span>
            </button>
          )}
        </div>
      )}

      {/* Telemetry Lens Switcher + Blind-Spot Growth Pulse Strip */}
      <div style={{
        ...cfStyles.card,
        padding: "12px 16px",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            {[
              { id: "overview", label: "Overview & AI" },
              { id: "funnels_ads", label: "Auth, Money & Ads" },
              { id: "discovery_perf", label: "CTR, Web Vitals, CDN, DMs & Creators" },
            ].map((tabOpt) => (
              <button
                key={tabOpt.id}
                type="button"
                onClick={() => setIntelLens(tabOpt.id)}
                style={cfSegmentBtnStyle(intelLens === tabOpt.id)}
              >
                {tabOpt.label}
              </button>
            ))}
          </div>
          <span style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
            8-pillar real-user telemetry · click any lens above to inspect
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "10px" }}>
          {[
            {
              label: "Impression CTR",
              val: discCtr.card_impressions > 0 ? `${discCtr.impression_ctr_pct ?? 0}%` : "Collecting",
              sub: `${Number(discCtr.card_impressions || 0).toLocaleString()} imp -> ${Number(discCtr.video_opens || 0).toLocaleString()} opens`,
              lens: "discovery_perf",
            },
            {
              label: "Search CTR & Depth",
              val: `${discCtr.search_ctr_pct ?? 0}%`,
              sub: `${Number(discCtr.search_result_clicks || 0).toLocaleString()} clicks · max p.${discCtr.max_feed_page || 1}`,
              lens: "discovery_perf",
            },
            {
              label: "Ad-Blocker & Ads",
              val: adStats.adblock_probes > 0 ? `${adStats.adblock_rate_pct ?? 0}%` : "Collecting",
              sub: `${Number(adStats.ad_triggers || 0).toLocaleString()} ad triggers · ${Number(adStats.adblock_probes || 0).toLocaleString()} probes`,
              lens: "funnels_ads",
            },
            {
              label: "Auth -> OTP Verified",
              val: `${Number(authFunnel.email_verified || 0).toLocaleString()}`,
              sub: `${Number(authFunnel.signup_complete || 0).toLocaleString()} signups · ${Number(authFunnel.otp_send_failed || 0) + Number(authFunnel.otp_verify_failed || 0)} OTP errs`,
              lens: "funnels_ads",
            },
            {
              label: "Web Vitals (p75 LCP)",
              val: vitals.p75_lcp_ms ? `${vitals.p75_lcp_ms}ms` : "Collecting",
              sub: `INP: ${vitals.p75_inp_ms ? `${vitals.p75_inp_ms}ms` : "—"} · CLS: ${vitals.avg_cls ?? "—"}`,
              lens: "discovery_perf",
            },
            {
              label: "DM Paywall & Uploads",
              val: `${Number(dmMetrics.dm_paywall_blocked || 0).toLocaleString()} blocks`,
              sub: `${Number(dmMetrics.dm_paywall_unlock_click || 0).toLocaleString()} unlocks · ${creatorPipe.upload_success_rate_pct ?? 0}% upl OK`,
              lens: "discovery_perf",
            },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setIntelLens(p.lens)}
              style={{
                ...cfStyles.cardMuted,
                padding: "11px 13px",
                textAlign: "left",
                cursor: "pointer",
                border: `1px solid ${intelLens === p.lens ? CF.accentBorder : CF.borderSubtle}`,
              }}
            >
              <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "600" }}>{p.label}</div>
              <div style={{ fontSize: "17px", fontWeight: "700", color: CF.textPrimary, fontFamily: CF.mono, marginTop: "3px" }}>
                {p.val}
              </div>
              <div style={{ fontSize: "10.5px", color: CF.textSecondary, marginTop: "3px" }}>{p.sub}</div>
            </button>
          ))}
        </div>
      </div>

      {/* LENS: AUTH, MONETIZATION & ADS DEEP-DIVE */}
      {intelLens === "funnels_ads" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: "14px" }}>
          <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
              Auth &amp; OTP Drop-Off Funnel
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
              {[
                ["Age Gate Shown -> Entered / Left", `${Number(authFunnel.age_gate_view || 0)} -> ${Number(authFunnel.age_gate_enter || 0)} / ${Number(authFunnel.age_gate_leave || 0)}`, "neutral"],
                ["Login Prompts Shown", authFunnel.login_prompt_shown, "neutral"],
                ["Prompt CTA Clicked (Signup / Login)", authFunnel.login_prompt_cta, "accent"],
                ["Prompt Dismissed", authFunnel.login_prompt_dismiss, "neutral"],
                ["Signup Role Selected (Step 1)", authFunnel.auth_step_role || authFunnel.signup_start, "accent"],
                ["Email & Password Step (Step 2)", authFunnel.auth_step_credentials, "accent"],
                ["Username Step (Step 3)", authFunnel.auth_step_identity, "accent"],
                ["Auth Modal Abandoned", authFunnel.auth_modal_abandon, "warning"],
                ["Signups Completed", authFunnel.signup_complete, "success"],
                ["Logins Succeeded / Failed", `${Number(authFunnel.login_success || 0)} / ${Number(authFunnel.login_failed || 0)}`, "neutral"],
                ["OTP Modal Opened -> Code Sent", `${Number(authFunnel.otp_modal_open || 0)} -> ${Number(authFunnel.otp_code_sent || 0)}`, "accent"],
                ["OTP Send Fail / Verify Fail", `${Number(authFunnel.otp_send_failed || 0)} / ${Number(authFunnel.otp_verify_failed || 0)}`, "danger"],
                ["OTP Abandoned", authFunnel.otp_modal_abandon, "warning"],
                ["Emails Verified", authFunnel.email_verified, "success"],
              ].map(([lbl, val, tone]) => (
                <div key={lbl} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: "6px", borderBottom: `1px solid ${CF.borderSubtle}` }}>
                  <span style={{ color: CF.textSecondary }}>{lbl}</span>
                  <span style={{ ...cfBadgeStyle(tone), fontFamily: CF.mono }}>
                    {typeof val === "number" ? val.toLocaleString() : (val || 0)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
              Monetization &amp; Checkout Abandonment
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
              {[
                ["VIP Paywall Views", moneyFunnel.paywall_view, "neutral"],
                ["VIP Paywall Abandoned", moneyFunnel.paywall_abandon, "warning"],
                ["Stars Store Opens", moneyFunnel.star_store_open, "accent"],
                ["Creator Subscribe Modal Opens", moneyFunnel.subscribe_modal_open, "accent"],
                ["Tip / Gift Modal Opens", moneyFunnel.tip_modal_open, "accent"],
                ["PPV Unlock Modal Opens", moneyFunnel.ppv_modal_open, "accent"],
                ["Checkout Starts (Tap Pay)", moneyFunnel.checkout_start, "accent"],
                ["Checkout Abandoned", moneyFunnel.checkout_abandon, "danger"],
                ["Checkout / Spend Errors", moneyFunnel.checkout_error, "danger"],
                ["VIP Checkouts Completed", moneyFunnel.checkout_complete, "success"],
                ["Subscriptions Created", moneyFunnel.subscription_created, "success"],
                ["PPV Video Unlocks", moneyFunnel.video_unlock, "success"],
                ["Tips / Gifts Sent", moneyFunnel.tip_sent, "success"],
              ].map(([lbl, val, tone]) => (
                <div key={lbl} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: "6px", borderBottom: `1px solid ${CF.borderSubtle}` }}>
                  <span style={{ color: CF.textSecondary }}>{lbl}</span>
                  <span style={{ ...cfBadgeStyle(tone), fontFamily: CF.mono }}>
                    {Number(val || 0).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
              Ad Yield, Latency &amp; Ad-Blocker Rate
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
              {[
                ["Total Ad Triggers", adStats.ad_triggers, "accent"],
                ["Smartlink Opens", adStats.smartlink_triggers, "neutral"],
                ["Story Interstitials (5968872)", adStats.story_interstitial_shows, "accent"],
                ["Story Ads Closed", adStats.ad_closes, "neutral"],
                ["Avg Story Ad Dwell", adStats.avg_story_ad_ms ? `${adStats.avg_story_ad_ms} ms` : "—", "neutral"],
                ["Ad Returns (Tab Back)", adStats.ad_returns, "success"],
                ["Avg Ad Return Latency", adStats.avg_ad_return_ms ? `${adStats.avg_ad_return_ms} ms` : "—", "neutral"],
                ["Non-Exempt Probes", adStats.adblock_probes, "neutral"],
                ["Ad-Blocker Detected", `${Number(adStats.adblock_detected_count || 0).toLocaleString()} (${adStats.adblock_rate_pct ?? 0}%)`, Number(adStats.adblock_rate_pct || 0) >= 25 ? "danger" : "warning"],
              ].map(([lbl, val, tone]) => (
                <div key={lbl} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: "6px", borderBottom: `1px solid ${CF.borderSubtle}` }}>
                  <span style={{ color: CF.textSecondary }}>{lbl}</span>
                  <span style={{ ...cfBadgeStyle(tone), fontFamily: CF.mono }}>
                    {typeof val === "number" ? val.toLocaleString() : val}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LENS: DISCOVERY CTR, PERFORMANCE/CDN, DM PAYWALL & CREATOR PIPELINE */}
      {intelLens === "discovery_perf" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: "14px" }}>
            <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
                Feed Impression CTR &amp; Scroll Depth
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>Thumbnail Impressions</span>
                  <span style={{ fontFamily: CF.mono, fontWeight: "700" }}>{Number(discCtr.card_impressions || 0).toLocaleString()}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>Video Opens / Overall CTR</span>
                  <span style={{ ...cfBadgeStyle("success"), fontFamily: CF.mono }}>
                    {Number(discCtr.video_opens || 0).toLocaleString()} ({discCtr.impression_ctr_pct ?? 0}%)
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>Pagination Depth Events</span>
                  <span style={{ fontFamily: CF.mono }}>
                    {Number(discCtr.feed_depth_events || 0).toLocaleString()} · avg p.{discCtr.avg_feed_page ?? 1} / max p.{discCtr.max_feed_page ?? 1}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>Search Executes -&gt; Result Clicks</span>
                  <span style={{ ...cfBadgeStyle("accent"), fontFamily: CF.mono }}>
                    {Number(discCtr.search_executes || 0).toLocaleString()} -&gt; {Number(discCtr.search_result_clicks || 0).toLocaleString()} ({discCtr.search_ctr_pct ?? 0}%)
                  </span>
                </div>
                {(discCtr.by_surface || []).length > 0 && (
                  <div style={{ marginTop: "6px", borderTop: `1px solid ${CF.borderSubtle}`, paddingTop: "8px", display: "flex", flexDirection: "column", gap: "6px" }}>
                    <div style={{ fontSize: "11px", color: CF.textMuted, textTransform: "uppercase", fontWeight: "700" }}>By Feed Surface</div>
                    {discCtr.by_surface.map((s) => (
                      <div key={s.surface} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontFamily: CF.mono }}>
                        <span style={{ color: CF.textPrimary }}>{s.surface}</span>
                        <span style={{ color: CF.textSecondary }}>{Number(s.impressions).toLocaleString()} impressions</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
                DM Paywall Demand &amp; Creator Uploads
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
                {[
                  ["Direct Messages Sent (Window)", dmMetrics.dm_messages_sent, "accent"],
                  ["Creator Replies / Active Threads", `${Number(dmMetrics.creator_replies || 0)} / ${Number(dmMetrics.active_threads || 0)}`, "success"],
                  ["DM Paywall Blocked Attempts", dmMetrics.dm_paywall_blocked, "warning"],
                  ["DM Paywall Subscribe Clicks", dmMetrics.dm_paywall_unlock_click, "accent"],
                  ["DM Shared Post Opens", dmMetrics.dm_shared_post_click, "success"],
                  ["Creator Setup Opened -> KYC Submits", `${Number(creatorPipe.setup_opens || 0)} -> ${Number(creatorPipe.kyc_submits || 0)}`, "accent"],
                  ["Creator KYC Errors", creatorPipe.kyc_errors, creatorPipe.kyc_errors > 0 ? "danger" : "neutral"],
                  ["Upload Starts -> Completes", `${Number(creatorPipe.upload_starts || 0)} -> ${Number(creatorPipe.upload_completes || 0)} (${creatorPipe.upload_success_rate_pct ?? 0}%)`, "success"],
                  ["Upload Errors / Cancels", `${Number(creatorPipe.upload_errors || 0)} / ${Number(creatorPipe.upload_cancels || 0)}`, creatorPipe.upload_errors > 0 ? "danger" : "neutral"],
                  ["Avg Upload Duration", creatorPipe.avg_upload_duration_ms ? `${(creatorPipe.avg_upload_duration_ms / 1000).toFixed(1)}s` : "—", "neutral"],
                ].map(([lbl, val, tone]) => (
                  <div key={lbl} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: "5px", borderBottom: `1px solid ${CF.borderSubtle}` }}>
                    <span style={{ color: CF.textSecondary }}>{lbl}</span>
                    <span style={{ ...cfBadgeStyle(tone), fontFamily: CF.mono }}>
                      {typeof val === "number" ? val.toLocaleString() : val}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
                Real-User Mobile Web Vitals
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>Measured Page Sessions</span>
                  <span style={{ fontFamily: CF.mono, fontWeight: "700" }}>{Number(vitals.samples || 0).toLocaleString()}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>LCP (Avg / p75)</span>
                  <span style={{ ...cfBadgeStyle(vitals.p75_lcp_ms > 2500 ? "warning" : "success"), fontFamily: CF.mono }}>
                    {vitals.avg_lcp_ms ? `${vitals.avg_lcp_ms}ms` : "—"} / {vitals.p75_lcp_ms ? `${vitals.p75_lcp_ms}ms` : "—"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>INP Latency (Avg / p75)</span>
                  <span style={{ ...cfBadgeStyle(vitals.p75_inp_ms > 200 ? "warning" : "success"), fontFamily: CF.mono }}>
                    {vitals.avg_inp_ms ? `${vitals.avg_inp_ms}ms` : "—"} / {vitals.p75_inp_ms ? `${vitals.p75_inp_ms}ms` : "—"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: CF.textSecondary }}>Cumulative Layout Shift (CLS)</span>
                  <span style={{ ...cfBadgeStyle((vitals.avg_cls || 0) > 0.1 ? "warning" : "success"), fontFamily: CF.mono }}>
                    {vitals.avg_cls ?? "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "14px" }}>
            <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
                CDN / Storage Node QoE (R2 vs Stream vs Worker)
              </h3>
              {(perfQoe.by_storage_node || []).length === 0 ? (
                <div style={{ fontSize: "12.5px", color: CF.textMuted }}>Collecting storage-tagged playback telemetry...</div>
              ) : (
                <table className="cf-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={thS}>Node</th>
                      <th style={thS}>TTFF Count</th>
                      <th style={thS}>Avg TTFF</th>
                      <th style={thS}>p95 TTFF</th>
                      <th style={thS}>Stalls / Errs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perfQoe.by_storage_node.map((n) => (
                      <tr key={n.storage_node} style={trS}>
                        <td style={{ ...tdS, fontFamily: CF.mono, fontWeight: "700" }}>{n.storage_node}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{n.ttff_samples.toLocaleString()}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{n.avg_ttff_ms ? `${n.avg_ttff_ms}ms` : "—"}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{n.p95_ttff_ms ? `${n.p95_ttff_ms}ms` : "—"}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{n.stalls} / {n.errors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
              <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
                Playback Speed by Network Effective Type
              </h3>
              {(perfQoe.by_network_type || []).length === 0 ? (
                <div style={{ fontSize: "12.5px", color: CF.textMuted }}>Collecting connection-type telemetry...</div>
              ) : (
                <table className="cf-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={thS}>Network</th>
                      <th style={thS}>TTFF Count</th>
                      <th style={thS}>Avg TTFF</th>
                      <th style={thS}>Stalls</th>
                      <th style={thS}>Errors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perfQoe.by_network_type.map((net) => (
                      <tr key={net.effective_type} style={trS}>
                        <td style={{ ...tdS, fontFamily: CF.mono, fontWeight: "700" }}>{net.effective_type}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{net.ttff_samples.toLocaleString()}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{net.avg_ttff_ms ? `${net.avg_ttff_ms}ms` : "—"}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{net.stalls}</td>
                        <td style={{ ...tdS, fontFamily: CF.mono }}>{net.errors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* AI Executive Intelligence Panel */}
      <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Sparkles size={16} color={CF.accent} />
            <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary }}>
              AI Behavioral & Product Intelligence Briefing
            </h3>
          </div>
          {reports.length > 0 && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              {reports.slice(0, 5).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedReportId(r.id)}
                  style={cfSegmentBtnStyle(activeReport?.id === r.id)}
                >
                  {r.focus_area} · {formatRelTime(r.created_at)}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeReport ? (
          <AiReportCard report={activeReport} />
        ) : (
          <div style={{ ...cfStyles.cardMuted, padding: "22px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "14px", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                Ready to summarize stored user behavior with AI
              </div>
              <div style={{ fontSize: "12.5px", color: CF.textMuted, marginTop: "3px" }}>
                Synthesizes session cadence, watch completion rates, conversion funnel dropoffs, share channels, and search gaps into an executive plan.
              </div>
            </div>
            <button type="button" onClick={handleRunPlatformAi} disabled={analyzing} style={cfStyles.btnPrimary}>
              <Brain size={14} />
              <span>Generate First AI Briefing</span>
            </button>
          </div>
        )}
      </div>

      {/* Conversion Funnel + 24h Hourly Curve */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "14px" }}>
        <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
            <Layers size={15} color={CF.accent} />
            <h3 style={{ margin: 0, fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>Behavioral Conversion Funnel</h3>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {funnel.map((stage, idx) => {
              const pct = funnelMax > 0 ? Math.max(4, Math.round((stage.count / funnelMax) * 100)) : 4;
              const prevCount = idx > 0 ? funnel[idx - 1].count : null;
              const stepPct = prevCount && prevCount > 0 ? `${((stage.count / prevCount) * 100).toFixed(1)}% step` : null;
              return (
                <div key={stage.key}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                    <span style={{ color: CF.textPrimary, fontWeight: "600" }}>{stage.label}</span>
                    <span style={{ color: CF.textMuted, fontFamily: CF.mono }}>
                      {Number(stage.count || 0).toLocaleString()} {stepPct ? `· ${stepPct}` : ""}
                    </span>
                  </div>
                  <div style={{ height: "8px", borderRadius: "9999px", background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                    <div style={{
                      width: `${pct}%`,
                      height: "100%",
                      borderRadius: "9999px",
                      background: stage.key === "converted" ? CF.success : CF.accent,
                    }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Clock size={15} color={CF.accent} />
              <h3 style={{ margin: 0, fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>Hourly Activity Curve (UTC)</h3>
            </div>
            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>00:00 – 23:00</span>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "4px", height: "130px", paddingTop: "10px" }}>
            {(data?.hourly_heatmap || []).map((h) => (
              <div
                key={h.hour}
                title={`${String(h.hour).padStart(2, "0")}:00 UTC — ${h.events} events (${h.unique_actors} actors)`}
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  height: "100%",
                  justifyContent: "flex-end",
                }}
              >
                <div style={{
                  width: "100%",
                  height: `${Math.max(6, Math.round((h.events / maxHour) * 100))}%`,
                  borderRadius: "4px 4px 0 0",
                  background: h.events > 0 ? CF.accent : "rgba(255,255,255,0.06)",
                  opacity: h.events > 0 ? Math.max(0.35, h.events / maxHour) : 0.45,
                }} />
              </div>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10.5px", color: CF.textMuted, fontFamily: CF.mono, marginTop: "6px" }}>
            <span>00h</span>
            <span>06h</span>
            <span>12h</span>
            <span>18h</span>
            <span>23h</span>
          </div>
        </div>
      </div>

      {/* Category Matrix + Search Intelligence + Share/Geo/Device */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "14px" }}>
        <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
            Category Consumption & Completion
          </h3>
          {(data?.category_engagement || []).length === 0 ? (
            <div style={{ fontSize: "12.5px", color: CF.textMuted }}>Collecting playback metrics by category...</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "9px" }}>
              {data.category_engagement.slice(0, 8).map((c) => (
                <div key={c.category} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                  <span style={cfCategoryBadgeStyle(c.category)}>{c.category}</span>
                  <div style={{ flex: 1, fontSize: "11.5px", color: CF.textMuted, textAlign: "right", fontFamily: CF.mono }}>
                    {c.plays} plays · <strong style={{ color: CF.textPrimary }}>{c.completion_rate}%</strong> done · {c.engagements} eng
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
            Search Demand & Unfilled Queries
          </h3>
          {(data?.search_intelligence?.top_queries || []).length === 0 ? (
            <div style={{ fontSize: "12.5px", color: CF.textMuted }}>No search queries captured in this window.</div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {data.search_intelligence.top_queries.map((q) => (
                <span key={q.query} style={cfBadgeStyle(q.zero_result_searches > 0 ? "danger" : "neutral")}>
                  "{q.query}" · {q.searches}x {q.zero_result_searches > 0 ? "(0 res)" : ""}
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
          <h3 style={{ margin: "0 0 12px 0", fontSize: "14.5px", fontWeight: "700", color: CF.textPrimary }}>
            Share Channels, Devices & Top Geo
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {(data?.share_channels || []).map((s) => (
                <span key={s.channel} style={cfBadgeStyle("accent")}>Share: {s.channel} ({s.count})</span>
              ))}
              {(data?.device_breakdown || []).map((d) => (
                <span key={d.device_type} style={cfBadgeStyle("neutral")}>{d.device_type}: {d.sessions}</span>
              ))}
              {(data?.geo_breakdown || []).slice(0, 6).map((g) => (
                <span key={`${g.country_code}-${g.country_name}`} style={cfBadgeStyle("success")}>
                  {g.country_name} ({g.sessions})
                </span>
              ))}
            </div>
            {(data?.traffic_sources || []).length > 0 && (
              <div style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
                Top origins: {data.traffic_sources.slice(0, 4).map((t) => `${t.source} (${t.sessions})`).join(" · ")}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Top Active Users Leaderboard */}
      <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "12px", flexWrap: "wrap" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary }}>
              Most Active Users & Engagement Score
            </h3>
            <div style={{ fontSize: "12px", color: CF.textMuted }}>
              Click any account to inspect their full behavioral dossier, timeline, sessions & run User AI Analysis.
            </div>
          </div>
          {onOpenExport && (
            <button type="button" onClick={() => onOpenExport({ dataset: "user_sessions", filters: { timeRange } })} style={cfStyles.btnSecondary}>
              <FileDown size={13} color={CF.accent} />
              <span>Export Sessions</span>
            </button>
          )}
        </div>

        <div style={{ borderRadius: CF.radiusSm, border: `1px solid ${CF.borderSubtle}`, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table className="cf-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: "820px" }}>
              <thead>
                <tr>
                  <th style={thS}>User</th>
                  <th style={thS}>Score</th>
                  <th style={thS}>Events / Sess</th>
                  <th style={thS}>Plays</th>
                  <th style={thS}>Engagements</th>
                  <th style={thS}>Money Intent</th>
                  <th style={thS}>Geo / Device</th>
                  <th style={thS}>Last Seen</th>
                  <th style={thS}>Dossier</th>
                </tr>
              </thead>
              <tbody>
                {(data?.top_active_users || []).length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "12.5px" }}>
                      Registered user activity will appear here as events accumulate.
                    </td>
                  </tr>
                ) : (
                  data.top_active_users.map((u) => (
                    <tr key={u.id} style={trS}>
                      <td style={tdS}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <img src={resolveAvatar(u)} onError={handleAvatarError} alt="" style={{ width: "28px", height: "28px", borderRadius: "50%", objectFit: "cover" }} />
                          <div>
                            <div style={{ fontWeight: "600", fontSize: "12.5px", color: CF.textPrimary }}>@{u.username}</div>
                            <div style={{ fontSize: "11px", color: CF.textMuted }}>{u.is_vip ? "VIP" : u.is_creator ? "Creator" : "Member"}</div>
                          </div>
                        </div>
                      </td>
                      <td style={{ ...tdS, fontFamily: CF.mono, fontWeight: "700", color: CF.accent }}>{u.engagement_score}</td>
                      <td style={{ ...tdS, fontFamily: CF.mono }}>{u.events_count} / {u.sessions_count}</td>
                      <td style={{ ...tdS, fontFamily: CF.mono }}>{u.watches_count}</td>
                      <td style={{ ...tdS, fontFamily: CF.mono }}>{u.engagements_count}</td>
                      <td style={{ ...tdS, fontFamily: CF.mono }}>
                        {u.money_intent_count > 0 ? <CfStatusPill tone="success" label={String(u.money_intent_count)} mono /> : "0"}
                      </td>
                      <td style={{ ...tdS, fontSize: "11.5px", color: CF.textMuted }}>{u.last_country || u.signup_country || "—"} · {u.last_device || u.signup_device || "—"}</td>
                      <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textMuted }}>{formatRelTime(u.last_event_at || u.last_active_at)}</td>
                      <td style={tdS}>
                        <button
                          type="button"
                          onClick={() => onInspectUser && onInspectUser(u.id)}
                          style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11.5px" }}
                        >
                          <Brain size={12} color={CF.accent} />
                          <span>Inspect & AI</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Live Filterable Activity Stream */}
      <div style={{ ...cfStyles.card, padding: "18px 20px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "12px", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary }}>
            Live Behavioral Event Stream
          </h3>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select value={eventCatFilter} onChange={(e) => setEventCatFilter(e.target.value)} style={cfStyles.select}>
              <option value="">All Categories</option>
              <option value="session">Session</option>
              <option value="navigation">Navigation</option>
              <option value="playback">Playback</option>
              <option value="discovery">Discovery</option>
              <option value="engagement">Engagement</option>
              <option value="social">Social</option>
              <option value="monetization">Monetization Intent</option>
              <option value="conversion">Conversions</option>
              <option value="auth">Auth &amp; OTP</option>
              <option value="ads">Ads &amp; Ad-Blocker</option>
              <option value="creator">Creator KYC &amp; Uploads</option>
              <option value="preference">Preferences</option>
              <option value="error">Errors &amp; Crashes</option>
              <option value="performance">Playback QoE</option>
              <option value="support">Bug Reports</option>
            </select>
            <input
              type="text"
              placeholder="Search event, target, page..."
              value={streamSearch}
              onChange={(e) => setStreamSearch(e.target.value)}
              style={{ ...cfStyles.input, minWidth: "200px" }}
            />
          </div>
        </div>

        <div style={{ borderRadius: CF.radiusSm, border: `1px solid ${CF.borderSubtle}`, overflow: "hidden" }}>
          <div style={{ overflowX: "auto", maxHeight: "380px" }}>
            <table className="cf-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: "860px" }}>
              <thead>
                <tr>
                  <th style={thS}>Time</th>
                  <th style={thS}>Actor</th>
                  <th style={thS}>Event</th>
                  <th style={thS}>Target</th>
                  <th style={thS}>Detail / Category</th>
                  <th style={thS}>Path</th>
                  <th style={thS}>Client</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recent_events || []).length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "12.5px" }}>
                      No matching behavioral events in the selected window.
                    </td>
                  </tr>
                ) : (
                  data.recent_events.map((ev) => (
                    <tr key={ev.id} style={trS}>
                      <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textMuted }}>{formatRelTime(ev.created_at)}</td>
                      <td style={tdS}>
                        {ev.user_id ? (
                          <button
                            type="button"
                            onClick={() => onInspectUser && onInspectUser(ev.user_id)}
                            style={{
                              background: "none", border: "none", padding: 0, cursor: "pointer",
                              color: CF.accent, fontWeight: "600", fontFamily: CF.mono, fontSize: "12px",
                            }}
                          >
                            @{ev.username || `user_${ev.user_id}`}
                          </button>
                        ) : (
                          <span style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
                            anon:{String(ev.viewer_id || "—").slice(0, 10)}
                          </span>
                        )}
                      </td>
                      <td style={tdS}>
                        <CfStatusPill tone={EVENT_CAT_TONE[ev.event_category] || "neutral"} label={ev.event_type} mono />
                      </td>
                      <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11.5px", color: CF.textPrimary }}>
                        {ev.target_type ? `${ev.target_type}:${ev.target_id || "—"}` : ev.target_id || "—"}
                      </td>
                      <td style={{ ...tdS, fontSize: "12px", color: CF.textSecondary }}>{ev.category || ev.event_category}</td>
                      <td style={{ ...tdS, fontFamily: CF.mono, fontSize: "11px", color: CF.textMuted }}>{ev.page_path || "/"}</td>
                      <td style={{ ...tdS, fontSize: "11.5px", color: CF.textMuted }}>
                        {ev.source || "client"} · {ev.country_code || "—"} · {ev.device_type || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
