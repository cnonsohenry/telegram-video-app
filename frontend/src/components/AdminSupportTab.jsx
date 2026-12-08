import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  EyeOff,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Wifi,
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { copyToClipboard, showToast } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { CF, cfStyles, cfBadgeStyle, cfSegmentBtnStyle, CfStatusPill } from "./adminTheme";
import { AiReportCard } from "./AdminUserBehaviorTab";

const TICKET_CATEGORIES = [
  { id: "", label: "All Categories" },
  { id: "playback", label: "Playback" },
  { id: "upload", label: "Upload / Story" },
  { id: "kyc", label: "KYC" },
  { id: "payment", label: "Payment / Stars" },
  { id: "account", label: "Account / Login" },
  { id: "suggestion", label: "Suggestion" },
  { id: "other", label: "Other" },
];

const ISSUE_KINDS = [
  { id: "", label: "All Error Types" },
  { id: "react_crash", label: "React Crash" },
  { id: "js_error", label: "JS Error" },
  { id: "promise_error", label: "Promise Reject" },
  { id: "playback_error", label: "Playback Error" },
  { id: "playback_stall", label: "Stall (>4s)" },
  { id: "api_error", label: "API 5xx / Network" },
  { id: "upload_error", label: "Upload Fail" },
];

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

function formatClock(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(11, 19);
}

export default function AdminSupportTab({ onOpenCountChange, onInspectUser }) {
  const [hours, setHours] = useState(168);
  const [viewMode, setViewMode] = useState("all"); // "all" | "tickets" | "issues"
  const [statusFilter, setStatusFilter] = useState("open");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [issueKindFilter, setIssueKindFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [diag, setDiag] = useState(null);
  const [uxBriefs, setUxBriefs] = useState([]);
  const [selectedBriefIdx, setSelectedBriefIdx] = useState(0);
  const [showBriefPanel, setShowBriefPanel] = useState(true);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [showTelegramSetup, setShowTelegramSetup] = useState(false);
  const [tgChatIdInput, setTgChatIdInput] = useState("");
  const [savingTgConfig, setSavingTgConfig] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sendingTest, setSendingTest] = useState(false);
  const [busyKey, setBusyKey] = useState(null);

  const [expandedIssueIds, setExpandedIssueIds] = useState({});
  const [expandedTicketIds, setExpandedTicketIds] = useState({});
  const [replyDrafts, setReplyDrafts] = useState({});
  const [replyChannels, setReplyChannels] = useState({});

  const onOpenCountChangeRef = useRef(onOpenCountChange);
  useEffect(() => {
    onOpenCountChangeRef.current = onOpenCountChange;
  }, [onOpenCountChange]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("status", statusFilter);
      params.set("hours", String(hours));
      if (searchQuery) params.set("search", searchQuery);
      if (categoryFilter) params.set("category", categoryFilter);
      if (issueKindFilter) params.set("issue_kind", issueKindFilter);

      const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
      const [res, briefsRes] = await Promise.all([
        fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/diagnostics?${params.toString()}`, { headers }),
        fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/ai-reports?scope=platform&focusArea=ux_friction&limit=4`, { headers }),
      ]);
      if (!res.ok) throw new Error("Failed to load diagnostics");
      const json = await res.json();
      setDiag(json);
      if (json.alert_channels?.current_admin_tg_id) {
        setTgChatIdInput((prev) => prev || json.alert_channels.current_admin_tg_id);
      }
      if (json.counts && typeof onOpenCountChangeRef.current === "function") {
        onOpenCountChangeRef.current(json.counts);
      }
      if (briefsRes.ok) {
        const bJson = await briefsRes.json();
        setUxBriefs(bJson.reports || []);
      }
    } catch (err) {
      showToast(err.message || "Error loading Issues & Support", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, hours, searchQuery, categoryFilter, issueKindFilter]);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  const getDefaultChannel = (t) => {
    if (replyChannels[t.id]) return replyChannels[t.id];
    if (t.user_id) return "dm";
    if (t.contact_email) return "email";
    return "none";
  };

  const handleIssueStatus = async (issue, nextStatus) => {
    setBusyKey(`issue-${issue.id}`);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/issues/${issue.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error("Failed to update issue status");
      showToast(`Issue marked ${nextStatus}`, "success");
      loadDiagnostics();
    } catch (err) {
      showToast(err.message || "Update failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleTicketUpdate = async (ticket, nextStatus, shouldSendReply = false) => {
    setBusyKey(`ticket-${ticket.id}`);
    try {
      const text = String(replyDrafts[ticket.id] || "").trim();
      const chosenChannel = shouldSendReply ? getDefaultChannel(ticket) : "none";

      if (shouldSendReply && chosenChannel !== "none" && !text && nextStatus !== "resolved") {
        showToast("Write a reply message before sending.", "warning");
        setBusyKey(null);
        return;
      }

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/tickets/${ticket.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          admin_note: text || undefined,
          reply_message: text || undefined,
          reply_channel: chosenChannel,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to update ticket");

      if (json.delivered_channel === "dm") {
        showToast("Reply sent to user DM & notification", "success");
      } else if (json.delivered_channel === "email") {
        showToast("Email reply delivered & ticket updated", "success");
      } else if (json.delivered_channel === "in_app") {
        showToast("In-app notification sent & ticket updated", "success");
      } else {
        showToast(`Ticket marked ${nextStatus.replace("_", " ")}`, "success");
      }

      if (shouldSendReply) {
        setReplyDrafts((prev) => ({ ...prev, [ticket.id]: "" }));
      }
      loadDiagnostics();
    } catch (err) {
      showToast(err.message || "Ticket update failed", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenerateUxBrief = async () => {
    if (generatingBrief) return;
    setGeneratingBrief(true);
    try {
      const timeRange = hours <= 24 ? "24h" : hours <= 168 ? "7d" : "30d";
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/ai-analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          scope: "platform",
          focusArea: "ux_friction",
          timeRange,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.report) throw new Error(json.error || "Failed to generate UX brief");
      setUxBriefs((prev) => [json.report, ...prev.slice(0, 3)]);
      setSelectedBriefIdx(0);
      setShowBriefPanel(true);
      showToast("AI UX Friction Briefing generated", "success");
    } catch (err) {
      showToast(err.message || "Could not run UX AI synthesis", "error");
    } finally {
      setGeneratingBrief(false);
    }
  };

  const handleSaveTelegramConfig = async (e) => {
    if (e) e.preventDefault();
    if (savingTgConfig) return;
    setSavingTgConfig(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/telegram-config`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({ telegram_chat_id: tgChatIdInput.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "Could not connect Telegram alerts");
      showToast(
        json.cleared ? "Telegram alert chat cleared" : "Telegram alerts connected! Check your bot chat.",
        "success"
      );
      setShowTelegramSetup(false);
      loadDiagnostics();
    } catch (err) {
      showToast(err.message || "Failed to save Telegram Chat ID", "error");
    } finally {
      setSavingTgConfig(false);
    }
  };

  const handleSendTestAlert = async () => {
    if (sendingTest) return;
    setSendingTest(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/behavior/test-alert`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "Test alert failed");
      const r = json.results || {};
      showToast(
        `Test sent (AdminDashboard: ${r.in_app || 0}, Telegram: ${r.telegram || 0})`,
        "success"
      );
    } catch (err) {
      showToast(err.message || "Failed to send test alert", "error");
    } finally {
      setSendingTest(false);
    }
  };

  const handleCopyTicketBrief = (t) => {
    const trail = Array.isArray(t.breadcrumbs)
      ? t.breadcrumbs.map((b) => `- ${formatClock(b.at)} [${b.path || "/"}] ${b.event}${b.target ? ` (${b.target})` : ""}`).join("\n")
      : "None";
    const ctx = t.client_context ? JSON.stringify(t.client_context, null, 2) : "{}";
    const md = [
      `### User Bug Report #${t.id} (${t.category})`,
      `- **User:** ${t.resolved_username ? `@${t.resolved_username} (id=${t.user_id})` : t.contact_email || "Guest"}`,
      `- **Device / Geo:** ${[t.device_type, t.os, t.browser, t.country_code].filter(Boolean).join(" · ") || "Unknown"}`,
      `- **Page:** ${t.page_path || "/"}`,
      `- **Summary:** ${t.summary || "—"}`,
      `- **Message:** ${t.message}`,
      `\n**Breadcrumbs:**\n${trail}`,
      `\n**Client Context:**\n\`\`\`json\n${ctx}\n\`\`\``,
    ].join("\n");
    copyToClipboard(md, "Bug brief copied — paste it to debug!");
  };

  const handleCopyIssueBrief = (g) => {
    const md = [
      `### Auto-Detected Issue #${g.id} (${g.issue_kind})`,
      `- **Title:** ${g.title}`,
      `- **Impact:** ${g.affected_actors_count} unique users · ${g.occurrence_count} total hits`,
      `- **Component / Route:** ${g.sample_component || "—"} @ ${g.sample_route || "/"}`,
      `- **Sample Device:** ${g.sample_device || "—"}`,
      g.sample_stack ? `\n**Stack Trace:**\n\`\`\`\n${g.sample_stack}\n\`\`\`` : "",
    ]
      .filter(Boolean)
      .join("\n");
    copyToClipboard(md, "Error brief copied!");
  };

  const issues = diag?.issues || [];
  const tickets = diag?.tickets || [];
  const counts = diag?.counts || { open_issues: 0, open_tickets: 0 };
  const qoe = diag?.playback_qoe || {};
  const channels = diag?.alert_channels || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Top Toolbar */}
      <div
        style={{
          ...cfStyles.card,
          padding: "14px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <ShieldAlert size={16} color={counts.open_tickets + counts.open_issues > 0 ? CF.warning : CF.success} />
            <h3 style={{ margin: 0, fontSize: "15.5px", fontWeight: "700", color: CF.textPrimary }}>
              Issues &amp; Support Inbox
            </h3>
            {counts.open_tickets > 0 && <CfStatusPill tone="danger" label={`${counts.open_tickets} open tickets`} />}
            {counts.open_issues > 0 && <CfStatusPill tone="warning" label={`${counts.open_issues} active errors`} />}
          </div>
          <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "3px" }}>
            Investigate user friction with session breadcrumbs, reply via DM/Email/In-App, and track playback health.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          {[
            { id: 24, label: "24h" },
            { id: 168, label: "7d" },
            { id: 720, label: "30d" },
            { id: 2160, label: "90d" },
          ].map((w) => (
            <button key={w.id} type="button" onClick={() => setHours(w.id)} style={cfSegmentBtnStyle(hours === w.id)}>
              {w.label}
            </button>
          ))}
          <span style={cfBadgeStyle("success")}>
            <Bell size={11} style={{ marginRight: "4px" }} />
            Dashboard: Live
          </span>
          <button
            type="button"
            onClick={() => setShowTelegramSetup((v) => !v)}
            style={{
              ...cfBadgeStyle(channels.telegram_active ? "success" : "warning"),
              cursor: "pointer",
            }}
            title="Configure Telegram alert recipient"
          >
            <Send size={11} style={{ marginRight: "4px" }} />
            {channels.telegram_active ? `Telegram: On (${channels.telegram_recipients})` : "Setup Telegram Alerts"}
          </button>
          <button
            type="button"
            onClick={handleSendTestAlert}
            disabled={sendingTest}
            style={cfStyles.btnSecondary}
            title="Dispatch a test alert to Dashboard & Telegram"
          >
            {sendingTest ? <Loader2 size={12} className="spin" /> : <Send size={12} color={CF.accent} />}
            <span>Test Alert</span>
          </button>
          <button type="button" onClick={loadDiagnostics} disabled={loading} style={cfStyles.btnSecondary} title="Refresh">
            <RefreshCw size={12} className={loading ? "spin" : ""} />
          </button>
        </div>
      </div>

      {/* Telegram Alert Setup Drawer */}
      {(showTelegramSetup || (diag && !channels.telegram_active)) && (
        <form
          onSubmit={handleSaveTelegramConfig}
          style={{
            ...cfStyles.cardMuted,
            padding: "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ fontSize: "12px", color: CF.textSecondary, lineHeight: "1.45" }}>
            <strong style={{ color: CF.textPrimary }}>Telegram Alerts (Email alerts disabled):</strong>{" "}
            {channels.telegram_bot_username ? (
              <>
                Open{" "}
                <a
                  href={`https://t.me/${channels.telegram_bot_username}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: CF.accent, fontWeight: "600" }}
                >
                  @{channels.telegram_bot_username}
                </a>
                , tap <strong>Start</strong>, then paste your numeric Chat ID (from @userinfobot):
              </>
            ) : (
              "Message your configured Telegram bot (/start) and paste your numeric Chat ID below:"
            )}
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="text"
              value={tgChatIdInput}
              onChange={(e) => setTgChatIdInput(e.target.value)}
              placeholder="Numeric Telegram Chat ID..."
              style={{ ...cfStyles.input, width: "190px", fontSize: "12px", padding: "6px 10px" }}
            />
            <button type="submit" disabled={savingTgConfig} style={{ ...cfStyles.btnPrimary, padding: "6px 13px", fontSize: "12px" }}>
              {savingTgConfig ? "Verifying..." : "Save & Verify"}
            </button>
          </div>
        </form>
      )}

      {/* KPI Health Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "12px" }}>
        {[
          {
            label: "Open Bug Tickets",
            val: String(counts.open_tickets || 0),
            sub: `${tickets.length} matching filter`,
            tone: Number(counts.open_tickets || 0) > 0 ? CF.danger : CF.success,
          },
          {
            label: "Active Crash / Error Groups",
            val: String(counts.open_issues || 0),
            sub: `${qoe.client_crashes || 0} crashes · ${qoe.api_upload_errors || 0} API/upload fails`,
            tone: Number(counts.open_issues || 0) > 0 ? CF.warning : CF.success,
          },
          {
            label: "Playback Error Rate",
            val: `${qoe.playback_error_rate_pct ?? 0}%`,
            sub: `${qoe.playback_errors || 0} fails / ${qoe.total_plays || 0} plays`,
            tone: Number(qoe.playback_error_rate_pct || 0) >= 3 ? CF.danger : CF.success,
          },
          {
            label: "Stalls (>4s) & Start Speed",
            val: `${qoe.playback_stalls || 0}`,
            sub: qoe.avg_ttff_ms ? `Avg TTFF ${qoe.avg_ttff_ms}ms` : "Collecting start latency",
            tone: Number(qoe.playback_stalls || 0) > 10 ? CF.warning : CF.textPrimary,
          },
        ].map((card) => (
          <div key={card.label} style={{ ...cfStyles.card, padding: "14px 16px" }}>
            <div style={{ fontSize: "11.5px", color: CF.textSecondary, fontWeight: "600" }}>{card.label}</div>
            <div style={{ fontSize: "22px", fontWeight: "700", color: card.tone, fontFamily: CF.mono, marginTop: "4px" }}>
              {card.val}
            </div>
            <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "3px" }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Device QoE Strip */}
      {(qoe.by_device || []).length > 0 && (
        <div style={{ ...cfStyles.card, padding: "12px 16px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: "11.5px", color: CF.textSecondary, fontWeight: "600", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <Wifi size={13} color={CF.accent} />
            Playback by Device:
          </span>
          {qoe.by_device.map((d) => (
            <span key={d.device_type} style={cfBadgeStyle(d.errors > 0 ? "warning" : "neutral")}>
              {d.device_type}: {d.plays} plays · {d.errors} err · {d.stalls} stalls
            </span>
          ))}
        </div>
      )}

      {/* AI UX-Friction Daily Synthesis Card */}
      <div style={{ ...cfStyles.card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <Brain size={15} color={CF.accent} />
            <h4 style={{ margin: 0, fontSize: "14px", fontWeight: "700", color: CF.textPrimary }}>
              AI UX-Friction Briefing
            </h4>
            <span style={{ fontSize: "11.5px", color: CF.textMuted }}>
              Ranks top playback, crash, KYC/upload, and bug-ticket problems automatically (also runs daily at 08:30 UTC).
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            {uxBriefs.slice(0, 3).map((b, idx) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setSelectedBriefIdx(idx);
                  setShowBriefPanel(true);
                }}
                style={cfSegmentBtnStyle(showBriefPanel && selectedBriefIdx === idx)}
              >
                {b.time_window} · {formatRelTime(b.created_at)}
              </button>
            ))}
            {uxBriefs.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBriefPanel((v) => !v)}
                style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11.5px" }}
              >
                {showBriefPanel ? "Hide" : "Show"}
              </button>
            )}
            <button
              type="button"
              onClick={handleGenerateUxBrief}
              disabled={generatingBrief}
              style={{ ...cfStyles.btnPrimary, padding: "6px 13px", fontSize: "12px", opacity: generatingBrief ? 0.65 : 1 }}
            >
              {generatingBrief ? <Loader2 size={13} className="spin" /> : <Brain size={13} />}
              <span>{generatingBrief ? "Synthesizing..." : "Generate UX Brief"}</span>
            </button>
          </div>
        </div>

        {showBriefPanel && uxBriefs[selectedBriefIdx] && (
          <AiReportCard report={uxBriefs[selectedBriefIdx]} compact />
        )}
      </div>

      {/* Search & Filter Bar */}
      <div
        style={{
          ...cfStyles.card,
          padding: "12px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {[
            { id: "all", label: `All (${tickets.length + issues.length})` },
            { id: "tickets", label: `User Tickets (${tickets.length})` },
            { id: "issues", label: `Auto Errors (${issues.length})` },
          ].map((m) => (
            <button key={m.id} type="button" onClick={() => setViewMode(m.id)} style={cfSegmentBtnStyle(viewMode === m.id)}>
              {m.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
          {["open", "in_progress", "resolved", "ignored", "all"].map((st) => (
            <button key={st} type="button" onClick={() => setStatusFilter(st)} style={cfSegmentBtnStyle(statusFilter === st)}>
              {st === "in_progress" ? "In Progress" : st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", width: "100%", marginTop: "2px" }}>
          <div style={{ position: "relative", flex: 1, minWidth: "220px" }}>
            <Search size={13} color={CF.textMuted} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search message, @username, error title, route, component..."
              style={{ ...cfStyles.input, width: "100%", paddingLeft: "30px", boxSizing: "border-box" }}
            />
          </div>

          {viewMode !== "issues" && (
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={cfStyles.select}>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          )}

          {viewMode !== "tickets" && (
            <select value={issueKindFilter} onChange={(e) => setIssueKindFilter(e.target.value)} style={cfStyles.select}>
              {ISSUE_KINDS.map((k) => (
                <option key={k.id} value={k.id}>{k.label}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* SECTION 1: USER TICKETS */}
      {(viewMode === "all" || viewMode === "tickets") && (
        <div style={{ ...cfStyles.card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <h4 style={{ margin: 0, fontSize: "14px", fontWeight: "700", color: CF.textPrimary, display: "flex", alignItems: "center", gap: "7px" }}>
              <MessageSquare size={15} color={CF.accent} />
              User Bug Reports &amp; Feedback ({tickets.length})
            </h4>
          </div>

          {tickets.length === 0 ? (
            <div style={{ ...cfStyles.cardMuted, padding: "18px", fontSize: "12.5px", color: CF.textMuted, textAlign: "center" }}>
              No user tickets match this filter.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {tickets.map((t) => {
                const isExpanded = Boolean(expandedTicketIds[t.id]);
                const activeChan = getDefaultChannel(t);
                const breadcrumbs = Array.isArray(t.breadcrumbs) ? t.breadcrumbs : [];
                const clientCtx = t.client_context && typeof t.client_context === "object" ? t.client_context : {};
                const statusTone =
                  t.status === "resolved" ? "success" : t.status === "in_progress" ? "warning" : "danger";

                return (
                  <div
                    key={t.id}
                    style={{
                      ...cfStyles.cardMuted,
                      padding: "14px 16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                    }}
                  >
                    {/* Header Row */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        {t.user_id && (
                          <img
                            src={resolveAvatar({ avatar_url: t.avatar_url, username: t.resolved_username, id: t.user_id })}
                            onError={handleAvatarError}
                            alt=""
                            style={{ width: "26px", height: "26px", borderRadius: "50%", objectFit: "cover" }}
                          />
                        )}
                        <CfStatusPill tone={statusTone} label={t.status.replace("_", " ")} />
                        <span style={cfBadgeStyle("accent")}>{t.category}</span>
                        {t.resolved_username ? (
                          <button
                            type="button"
                            onClick={() => onInspectUser && t.user_id && onInspectUser(t.user_id)}
                            style={{ background: "none", border: "none", padding: 0, color: CF.accent, fontWeight: "700", fontSize: "12.5px", cursor: t.user_id ? "pointer" : "default" }}
                            title="Inspect user behavioral dossier"
                          >
                            @{t.resolved_username}
                          </button>
                        ) : (
                          <span style={{ fontSize: "12px", color: CF.textSecondary }}>
                            {t.contact_email || "Guest viewer"}
                          </span>
                        )}
                        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                          #{t.id} · {[t.device_type, t.os, t.browser, t.country_code].filter(Boolean).join(" · ") || "Unknown"} · {formatRelTime(t.created_at)}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>{t.page_path || "/"}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyTicketBrief(t)}
                          style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11px" }}
                          title="Copy formatted Markdown brief"
                        >
                          <Copy size={11} />
                          <span>Copy Brief</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedTicketIds((p) => ({ ...p, [t.id]: !p[t.id] }))}
                          style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11px" }}
                        >
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          <span>Context ({breadcrumbs.length})</span>
                        </button>
                      </div>
                    </div>

                    {t.summary && (
                      <div style={{ fontSize: "11.5px", color: CF.textMuted }}>{t.summary}</div>
                    )}

                    <div style={{ fontSize: "13.5px", color: CF.textPrimary, lineHeight: "1.5", whiteSpace: "pre-wrap" }}>
                      {t.message}
                    </div>

                    {/* Expanded Session Breadcrumbs + Client Context */}
                    {isExpanded && (
                      <div
                        style={{
                          backgroundColor: "#0a0b0d",
                          borderRadius: "10px",
                          padding: "12px 14px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px",
                          border: `1px solid ${CF.borderSubtle}`,
                        }}
                      >
                        {Object.keys(clientCtx).length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                            {Object.entries(clientCtx).map(([k, v]) => (
                              <span key={k} style={cfBadgeStyle(k.includes("error") ? "danger" : "neutral")}>
                                {k}: {String(v)}
                              </span>
                            ))}
                          </div>
                        )}
                        <div>
                          <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "700", marginBottom: "6px", fontFamily: CF.mono }}>
                            SESSION BREADCRUMBS (LATEST {breadcrumbs.length})
                          </div>
                          {breadcrumbs.length === 0 ? (
                            <div style={{ fontSize: "11.5px", color: CF.textMuted }}>No breadcrumb trail captured.</div>
                          ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                              {breadcrumbs.map((b, idx) => (
                                <div key={`${b.at || idx}-${b.event}`} style={{ fontSize: "11.5px", fontFamily: CF.mono, color: CF.textSecondary, display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                  <span style={{ color: CF.textMuted }}>{formatClock(b.at) || `#${idx + 1}`}</span>
                                  <span style={{ color: CF.accent }}>{b.event}</span>
                                  {b.target && <span style={{ color: CF.textPrimary }}>target={b.target}</span>}
                                  {b.path && <span style={{ color: CF.textMuted }}>on {b.path}</span>}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Reply & Status Action Bar */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", borderTop: `1px solid ${CF.borderSubtle}`, paddingTop: "10px" }}>
                      {t.admin_note && (
                        <div style={{ fontSize: "12px", color: CF.success }}>
                          Last Note{t.reply_channel ? ` (${t.reply_channel})` : ""}: {t.admin_note}
                        </div>
                      )}

                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                        {t.user_id && (
                          <>
                            <button
                              type="button"
                              onClick={() => setReplyChannels((p) => ({ ...p, [t.id]: "dm" }))}
                              style={cfSegmentBtnStyle(activeChan === "dm")}
                            >
                              <MessageSquare size={11} style={{ marginRight: "4px" }} />
                              Reply via DM
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyChannels((p) => ({ ...p, [t.id]: "in_app" }))}
                              style={cfSegmentBtnStyle(activeChan === "in_app")}
                            >
                              <Bell size={11} style={{ marginRight: "4px" }} />
                              In-App Notice
                            </button>
                          </>
                        )}
                        {t.contact_email && (
                          <button
                            type="button"
                            onClick={() => setReplyChannels((p) => ({ ...p, [t.id]: "email" }))}
                            style={cfSegmentBtnStyle(activeChan === "email")}
                          >
                            <Mail size={11} style={{ marginRight: "4px" }} />
                            Email ({t.contact_email})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setReplyChannels((p) => ({ ...p, [t.id]: "none" }))}
                          style={cfSegmentBtnStyle(activeChan === "none")}
                        >
                          Internal Note Only
                        </button>
                      </div>

                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                        <input
                          type="text"
                          value={replyDrafts[t.id] ?? ""}
                          onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder={
                            activeChan === "dm"
                              ? "Write a DM reply (or leave blank for standard resolution notice)..."
                              : activeChan === "email"
                                ? `Write an email reply to ${t.contact_email}...`
                                : activeChan === "in_app"
                                  ? "Write an in-app update for this user..."
                                  : "Add internal triage note..."
                          }
                          style={{ ...cfStyles.input, flex: 1, minWidth: "220px", fontSize: "12px", padding: "7px 11px" }}
                        />

                        {activeChan !== "none" && (
                          <button
                            type="button"
                            disabled={busyKey === `ticket-${t.id}`}
                            onClick={() => handleTicketUpdate(t, "resolved", true)}
                            style={{ ...cfStyles.btnPrimary, padding: "7px 12px", fontSize: "11.5px" }}
                          >
                            <Send size={12} />
                            <span>Send &amp; Resolve</span>
                          </button>
                        )}

                        {t.status !== "in_progress" && t.status !== "resolved" && (
                          <button
                            type="button"
                            disabled={busyKey === `ticket-${t.id}`}
                            onClick={() => handleTicketUpdate(t, "in_progress", activeChan !== "none" && Boolean((replyDrafts[t.id] || "").trim()))}
                            style={{ ...cfStyles.btnSecondary, padding: "7px 11px", fontSize: "11.5px" }}
                          >
                            <Clock size={12} color={CF.warning} />
                            <span>In Progress</span>
                          </button>
                        )}

                        {t.status !== "resolved" ? (
                          <button
                            type="button"
                            disabled={busyKey === `ticket-${t.id}`}
                            onClick={() => handleTicketUpdate(t, "resolved", false)}
                            style={{ ...cfStyles.btnSecondary, padding: "7px 11px", fontSize: "11.5px", color: CF.success }}
                          >
                            <CheckCircle2 size={12} />
                            <span>Resolve</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey === `ticket-${t.id}`}
                            onClick={() => handleTicketUpdate(t, "open", false)}
                            style={{ ...cfStyles.btnSecondary, padding: "7px 11px", fontSize: "11.5px" }}
                          >
                            <span>Reopen</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: AUTO-DETECTED ERROR GROUPS */}
      {(viewMode === "all" || viewMode === "issues") && (
        <div style={{ ...cfStyles.card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: "10px" }}>
          <h4 style={{ margin: 0, fontSize: "14px", fontWeight: "700", color: CF.textPrimary, display: "flex", alignItems: "center", gap: "7px" }}>
            <AlertTriangle size={15} color={CF.warning} />
            Auto-Detected Crashes, Stalls &amp; API Errors ({issues.length})
          </h4>

          {issues.length === 0 ? (
            <div style={{ ...cfStyles.cardMuted, padding: "18px", fontSize: "12.5px", color: CF.textMuted, textAlign: "center" }}>
              No error groups match this filter.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {issues.map((g) => {
                const isExpanded = Boolean(expandedIssueIds[g.id]);
                const tone =
                  g.status === "resolved"
                    ? "success"
                    : g.status === "ignored"
                      ? "neutral"
                      : g.issue_kind === "react_crash"
                        ? "danger"
                        : "warning";

                return (
                  <div key={g.id} style={{ ...cfStyles.cardMuted, padding: "12px 14px", display: "flex", flexDirection: "column", gap: "6px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", minWidth: 0, flex: 1 }}>
                        <CfStatusPill tone={tone} label={g.issue_kind} mono />
                        <span style={{ fontSize: "13px", fontWeight: "600", color: CF.textPrimary, wordBreak: "break-word" }}>
                          {g.title}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0, flexWrap: "wrap" }}>
                        <span style={cfBadgeStyle("neutral")}>
                          {g.affected_actors_count} user{g.affected_actors_count === 1 ? "" : "s"} · {g.occurrence_count}x
                        </span>
                        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                          last {formatRelTime(g.last_seen_at)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyIssueBrief(g)}
                          style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11px" }}
                          title="Copy formatted brief"
                        >
                          <Copy size={11} />
                        </button>
                        {g.sample_stack && (
                          <button
                            type="button"
                            onClick={() => setExpandedIssueIds((p) => ({ ...p, [g.id]: !p[g.id] }))}
                            style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11px" }}
                          >
                            {isExpanded ? "Hide Stack" : "Stack"}
                          </button>
                        )}
                        {g.status !== "resolved" ? (
                          <button
                            type="button"
                            disabled={busyKey === `issue-${g.id}`}
                            onClick={() => handleIssueStatus(g, "resolved")}
                            style={{ ...cfStyles.btnSecondary, padding: "4px 10px", fontSize: "11px", color: CF.success }}
                          >
                            Resolve
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey === `issue-${g.id}`}
                            onClick={() => handleIssueStatus(g, "open")}
                            style={{ ...cfStyles.btnSecondary, padding: "4px 10px", fontSize: "11px" }}
                          >
                            Reopen
                          </button>
                        )}
                        {g.status === "open" && (
                          <button
                            type="button"
                            disabled={busyKey === `issue-${g.id}`}
                            onClick={() => handleIssueStatus(g, "ignored")}
                            style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11px", color: CF.textMuted }}
                            title="Ignore this error fingerprint"
                          >
                            <EyeOff size={11} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                      {[g.sample_component, g.sample_route, g.sample_device, `first ${formatRelTime(g.first_seen_at)}`].filter(Boolean).join(" · ")}
                    </div>

                    {isExpanded && g.sample_stack && (
                      <pre
                        style={{
                          margin: "4px 0 0 0",
                          padding: "10px",
                          borderRadius: "8px",
                          backgroundColor: "#0a0b0d",
                          color: "#fca5a5",
                          fontSize: "11px",
                          fontFamily: CF.mono,
                          overflowX: "auto",
                          whiteSpace: "pre-wrap",
                          maxHeight: "200px",
                        }}
                      >
                        {g.sample_stack}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
