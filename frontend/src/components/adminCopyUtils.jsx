import React, { useState, useRef, useEffect } from "react";
import { Copy, Check } from "lucide-react";
import { CF } from "./adminTheme";
import { showToast } from "../utils/toast";

/**
 * Copies plain text or Markdown reliably across Clipboard API and legacy execCommand fallback.
 */
export async function copyTextToClipboard(text) {
  const value = String(text ?? "").trim();
  if (!value) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to legacy textarea selection copy
  }
  try {
    if (typeof document !== "undefined") {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return Boolean(ok);
    }
  } catch {
    return false;
  }
  return false;
}

export function formatBulletSectionMarkdown(title, items = []) {
  const clean = (Array.isArray(items) ? items : [])
    .map((x) => String(x ?? "").trim())
    .filter(Boolean);
  if (!clean.length) return "";
  return `### ${title}\n${clean.map((x) => `- ${x}`).join("\n")}`;
}

export function formatActionItemText(act) {
  if (!act || typeof act !== "object") return "";
  const prio = String(act.priority || "MEDIUM").toUpperCase();
  const area = act.area ? `[${act.area}] ` : "";
  const impact = act.expected_impact ? ` — Expected impact: ${act.expected_impact}` : "";
  return `- [${prio}] ${area}${act.action || ""}${impact}`.trim();
}

export function formatActionsSectionMarkdown(title, actions = []) {
  const lines = (Array.isArray(actions) ? actions : [])
    .map(formatActionItemText)
    .filter(Boolean);
  if (!lines.length) return "";
  return `### ${title}\n${lines.join("\n")}`;
}

export function formatDomainAuditMarkdown({ title, domain, report, analysis, metrics = [] }) {
  if (!analysis) return "";
  const lines = [
    `## ${title || `${domain || "Platform"} AI Overview & Audit`}`,
    `Health: **${analysis.health_score ?? "--"}/100 (${analysis.health_grade || "Unknown"})** | Window: \`${report?.time_window || "default"}\` | Model: \`${report?.model_used || "llm"}\`${report?.created_at ? ` | Generated: ${report.created_at}` : ""}`,
    "",
    `### Executive Summary`,
    `**${analysis.headline || report?.headline || ""}**`,
    analysis.executive_summary || report?.summary_text || "",
  ];

  if (Array.isArray(metrics) && metrics.length > 0) {
    lines.push("", "### Live Metrics Snapshot");
    for (const m of metrics) {
      lines.push(`- **${m.label}**: ${m.value}`);
    }
  }

  const sections = [
    formatBulletSectionMarkdown("Key Metrics & Overview", analysis.key_findings),
    formatBulletSectionMarkdown("Audit Checks & Anomalies", analysis.audit_findings),
    formatBulletSectionMarkdown("Risks & Bottlenecks", analysis.risks_and_bottlenecks),
    formatBulletSectionMarkdown("Optimization Opportunities", analysis.opportunities),
    formatActionsSectionMarkdown("Prioritized Action Plan", analysis.recommended_actions),
  ].filter(Boolean);

  for (const s of sections) {
    lines.push("", s);
  }
  if (analysis.confidence_note) {
    lines.push("", `_Confidence Note: ${analysis.confidence_note}_`);
  }
  return lines.join("\n").trim();
}

export function formatBehaviorReportMarkdown({ report, isUserScope = false }) {
  if (!report) return "";
  const a = report.analysis_json || {};
  const lines = [
    `## Behavioral AI Report (${report.focus_area || "comprehensive"})`,
    `Window: \`${report.time_window || "7d"}\` | Model: \`${report.model_used || "llm"}\`${report.created_at ? ` | Generated: ${report.created_at}` : ""}`,
    "",
    `### Executive Briefing`,
    `**${a.headline || report.headline || ""}**`,
    a.executive_summary || report.summary_text || "",
  ];

  if (isUserScope && a.user_persona_profile) {
    const p = a.user_persona_profile;
    lines.push(
      "",
      `### User Persona Profile`,
      `- Segment: ${p.segment || "Member"} | Intent: ${p.intent_level || "Low"} | Churn Risk: ${p.churn_risk || "Low"}`,
      p.summary ? `- ${p.summary}` : ""
    );
  }

  const sections = [
    formatBulletSectionMarkdown("Key Quantified Findings", a.key_findings),
    formatBulletSectionMarkdown("Engagement Patterns", a.engagement_patterns),
    formatBulletSectionMarkdown("Retention & Churn Risks", a.retention_churn_risks),
    formatBulletSectionMarkdown("Monetization Opportunities", a.monetization_opportunities),
    formatBulletSectionMarkdown("Content & Search Gaps", a.content_search_gaps),
    formatActionsSectionMarkdown("Prioritized Recommended Actions", a.recommended_actions),
  ].filter(Boolean);

  for (const s of sections) {
    lines.push("", s);
  }
  if (a.confidence_note) {
    lines.push("", `_Signal Coverage: ${a.confidence_note}_`);
  }
  return lines.filter((l, i, arr) => l !== "" || arr[i - 1] !== "").join("\n").trim();
}

/**
 * Calm inline copy pill with temporary Copied state feedback and stopPropagation guard.
 */
export function CopyButton({
  text,
  getText,
  label = "Copy",
  copiedLabel = "Copied",
  toastLabel,
  title = "Copy section to clipboard",
  compact = false,
  style = {},
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = typeof getText === "function" ? getText() : text;
    if (!payload) {
      showToast("Nothing to copy yet", "warning");
      return;
    }
    const ok = await copyTextToClipboard(payload);
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1800);
      showToast(toastLabel ? `${toastLabel} copied` : "Copied to clipboard", "success");
    } else {
      showToast("Clipboard copy failed — select text manually", "error");
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={title}
      aria-label={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        padding: compact ? "4px 9px" : "6px 12px",
        borderRadius: "9999px",
        fontSize: compact ? "11px" : "11.5px",
        fontWeight: "600",
        cursor: "pointer",
        background: copied ? CF.successBg : "rgba(255, 255, 255, 0.04)",
        border: `1px solid ${copied ? CF.successBorder : CF.borderSubtle}`,
        color: copied ? CF.success : CF.textSecondary,
        transition: `all 0.16s ${CF.ease}`,
        whiteSpace: "nowrap",
        flexShrink: 0,
        ...style,
      }}
    >
      {copied ? <Check size={compact ? 11 : 12} /> : <Copy size={compact ? 11 : 12} />}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
