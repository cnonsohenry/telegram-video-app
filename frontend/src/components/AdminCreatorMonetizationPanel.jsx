import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  DollarSign,
  Layers,
  AlertTriangle,
  TrendingUp,
  Wrench,
  Loader2,
  Video,
  CheckCircle2,
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import { CF, cfStyles, cfBadgeStyle, CfStatusPill, cfSegmentBtnStyle } from "./adminTheme";
import AdminActionReviewModal from "./AdminActionReviewModal";

const WINDOW_OPTIONS = [
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 90, label: "90d" },
];

const SEVERITY_TONE = {
  CRITICAL: "danger",
  HIGH: "warning",
  MEDIUM: "neutral",
};

const ACTION_LABELS = {
  zero_unverified_prices: "Zero Unverified Prices",
  demote_unverified_vip_videos: "Demote Unverified VIP Clips",
  expire_stale_subscriptions: "Expire Stale Subs",
};

function fmtUsd(v) {
  const n = Number(v || 0);
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function fmtNgn(v) {
  return `₦${Math.round(Number(v || 0)).toLocaleString()}`;
}

export default function AdminCreatorMonetizationPanel({ onSelectCreatorFilter, onAfterRemediation }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(true);
  const [remediatingAction, setRemediatingAction] = useState(null);
  const [remediationReview, setRemediationReview] = useState(null);
  const [copied, setCopied] = useState(false);

  const fetchReconciliation = useCallback(async (targetDays = days) => {
    setLoading(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/admin/creators/monetization-reconciliation?days=${targetDays}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load monetization reconciliation");
      }
      setData(json);
    } catch (err) {
      setError(err.message || "Failed to load reconciliation");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    fetchReconciliation(days);
  }, [days, fetchReconciliation]);

  const handleRunRemediation = (actions, title, message) => {
    setRemediationReview({ actions, title, message });
  };

  const executeRemediation = async (selectedActions) => {
    const actions =
      Array.isArray(selectedActions) && selectedActions.length > 0
        ? selectedActions
        : remediationReview?.actions || [];
    if (!actions.length) return;

    const actionKey = actions.join(",");
    setRemediatingAction(actionKey);
    try {
      const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/reconcile-monetization`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ actions, days }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Remediation failed");
      }
      if (json.reconciliation) setData(json.reconciliation);
      const r = json.remediation || {};
      const parts = [];
      if (r.zeroed_creators > 0) parts.push(`${r.zeroed_creators} unverified prices reset to 0`);
      if (r.demoted_vip_videos > 0) parts.push(`${r.demoted_vip_videos} unverified VIP clips moved to community`);
      if (r.expired_subscriptions > 0) parts.push(`${r.expired_subscriptions} stale subs marked expired`);
      showToast(parts.length ? `Reconciled: ${parts.join(" · ")}` : "No matching gaps to remediate.", "success");
      setRemediationReview(null);
      if (onAfterRemediation) onAfterRemediation();
    } catch (err) {
      showToast(err.message || "Remediation failed", "error");
    } finally {
      setRemediatingAction(null);
    }
  };

  const handleCopyReport = async () => {
    if (!data) return;
    const el = data.eligibility || {};
    const pr = data.pricing_and_tiers || {};
    const ct = data.content_readiness || {};
    const cv = data.conversions_and_revenue || {};
    const pe = data.paywall_efficiency || {};
    const gaps = data.control_gaps || [];

    const lines = [
      `## Creator Monetization Reconciliation (${data.window_days}d Window)`,
      `- **Monetized Creators**: ${el.monetized_creators} / ${el.total_creators} total (${el.eligible_monetized_total} eligible [${el.managed_monetized} managed, ${el.verified_web_monetized} verified web], ${el.ineligible_monetized_total} ineligible unverified)`,
      `- **Pricing & Tiers**: Min ${pr.min_price_stars}★ · Median ${pr.median_price_stars}★ · Avg ${pr.avg_price_stars}★ · Max ${pr.max_price_stars}★ (${pr.below_min_deposit} below $10 min deposit, ${pr.below_crypto_min} below ~$18 crypto min, ${pr.distinct_price_points_managed} managed price points)`,
      `- **VIP Content Readiness**: ${ct.healthy_vip_3plus} healthy (>=3 VIP), ${ct.thin_vip_1_2} thin (1-2 VIP), ${ct.empty_paywall_0_vip} empty paywalls (${ct.empty_paywall_pct}%), ${ct.unverified_web_vip_videos_total} unverified web VIP clips`,
      `- **Paid Conversions & Revenue**: ${cv.converting_creators_all_time}/${el.monetized_creators} creators converting (${cv.creator_conversion_rate_pct}%), ${cv.active_subs_paid} active paid subs, ${cv.active_subs_comped_zero} comped ($0), ${cv.stale_expired_marked_active} stale expired. All-time realized: ${fmtUsd(cv.tx_approved_all_time?.total_usd)} + ${fmtNgn(cv.tx_approved_all_time?.total_ngn)}; ${data.window_days}d realized: ${fmtUsd(cv.tx_approved_window?.total_usd)} + ${fmtNgn(cv.tx_approved_window?.total_ngn)}`,
      `- **Paywall Efficiency (${data.window_days}d)**: ${pe.total_monetization_intents} modal intents -> ${pe.checkout_starts} checkouts (${pe.modal_to_checkout_pct}%) -> ${pe.intent_to_paid_pct}% intent-to-paid | ${fmtUsd(pe.uncaptured_invoices_window?.total_uncaptured_usd)} uncaptured checkout invoices`,
      `- **Ledger Parity**: earned_stars=${cv.ledger_parity?.sum_earned_stars || 0}★ vs expected=${cv.ledger_parity?.expected_sub_plus_tip_stars || 0}★ (gap ${cv.ledger_parity?.parity_gap_stars || 0}★, ${cv.ledger_parity?.star_ledger_rows || 0} star_ledger rows)`,
      ``,
      `### Control Gaps (${gaps.length})`,
      ...gaps.map((g) => `- [${g.severity}] ${g.title} — ${g.detail}`),
    ];

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      showToast("Monetization reconciliation copied to clipboard", "success");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast("Failed to copy summary", "error");
    }
  };

  const el = data?.eligibility || {};
  const pr = data?.pricing_and_tiers || {};
  const ct = data?.content_readiness || {};
  const cv = data?.conversions_and_revenue || {};
  const pe = data?.paywall_efficiency || {};
  const gaps = data?.control_gaps || [];
  const autoActions = [...new Set(gaps.map((g) => g.remediation_action).filter(Boolean))];
  const criticalCount = gaps.filter((g) => g.severity === "CRITICAL").length;

  return (
    <div
      style={{
        ...cfStyles.card,
        padding: 0,
        marginBottom: "18px",
        overflow: "hidden",
        borderColor: criticalCount > 0 ? CF.dangerBorder : CF.borderSubtle,
      }}
    >
      {/* Panel Header */}
      <div style={cfStyles.panelHeader}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <div
            style={{
              width: "30px",
              height: "30px",
              borderRadius: "10px",
              background: criticalCount > 0 ? CF.dangerBg : CF.accentBg,
              border: `1px solid ${criticalCount > 0 ? CF.dangerBorder : CF.accentBorder}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {criticalCount > 0 ? (
              <ShieldAlert size={15} color={CF.danger} />
            ) : (
              <ShieldCheck size={15} color={CF.accent} />
            )}
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "14px", fontWeight: "700", color: CF.textPrimary }}>
                Monetization Reconciliation &amp; Paywall Efficiency
              </span>
              {data && (
                <CfStatusPill
                  tone={criticalCount > 0 ? "danger" : gaps.length > 0 ? "warning" : "success"}
                  label={
                    criticalCount > 0
                      ? `${criticalCount} Critical Gap${criticalCount > 1 ? "s" : ""}`
                      : gaps.length > 0
                        ? `${gaps.length} Advisory`
                        : "Controls Reconciled"
                  }
                />
              )}
            </div>
            <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "2px" }}>
              Live audit across verification eligibility, pricing tiers, VIP vault readiness, paid conversions &amp; realized revenue
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: "4px", background: CF.bgElevated, padding: "3px", borderRadius: "10px", border: `1px solid ${CF.borderSubtle}` }}>
            {WINDOW_OPTIONS.map((w) => (
              <button
                key={w.days}
                type="button"
                onClick={() => setDays(w.days)}
                style={{
                  ...cfSegmentBtnStyle(days === w.days),
                  padding: "4px 9px",
                  fontSize: "11px",
                }}
              >
                {w.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopyReport}
            disabled={!data}
            style={{ ...cfStyles.btnSecondary, padding: "6px 10px", fontSize: "11.5px" }}
            title="Copy Markdown reconciliation summary"
          >
            {copied ? <Check size={13} color={CF.success} /> : <Copy size={13} color={CF.accent} />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchReconciliation(days)}
            disabled={loading}
            style={{ ...cfStyles.btnSecondary, padding: "6px 10px", fontSize: "11.5px" }}
            title="Refresh reconciliation"
          >
            <RefreshCw size={13} color={CF.accent} style={{ animation: loading ? "spin 1s linear infinite" : "none" }} />
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            style={{ ...cfStyles.btnSecondary, padding: "6px 10px", fontSize: "11.5px" }}
          >
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: "12px 20px", background: CF.dangerBg, color: CF.danger, fontSize: "12.5px", borderBottom: `1px solid ${CF.borderSubtle}` }}>
          {error}
        </div>
      )}

      {loading && !data ? (
        <div style={{ padding: "24px 20px", display: "flex", alignItems: "center", gap: "10px", color: CF.textSecondary, fontSize: "13px" }}>
          <Loader2 size={16} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} />
          Reconciling monetized creators, KYC eligibility, pricing tiers, and paywall revenue...
        </div>
      ) : data && (
        <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* 4-Column Reconciliation KPI Strip */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
            {/* 1. Eligibility */}
            <div style={{ background: CF.bgElevated, border: `1px solid ${el.ineligible_monetized_total > 0 ? CF.dangerBorder : CF.borderSubtle}`, borderRadius: "12px", padding: "13px 15px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                <span>Eligible Monetized</span>
                <ShieldCheck size={13} color={el.ineligible_monetized_total > 0 ? CF.danger : CF.success} />
              </div>
              <div style={{ fontSize: "21px", fontWeight: "700", fontFamily: CF.mono, color: CF.textPrimary, marginTop: "6px" }}>
                {el.eligible_monetized_total}
                <span style={{ fontSize: "13px", color: CF.textMuted, fontWeight: "500" }}> / {el.monetized_creators}</span>
              </div>
              <div style={{ fontSize: "11.5px", color: el.ineligible_monetized_total > 0 ? CF.danger : CF.textSecondary, marginTop: "4px" }}>
                {el.managed_monetized} managed · {el.verified_web_monetized} verified web
                {el.ineligible_monetized_total > 0 ? ` · ${el.ineligible_monetized_total} unverified` : " · 0 ineligible"}
              </div>
            </div>

            {/* 2. VIP Vault Readiness */}
            <div style={{ background: CF.bgElevated, border: `1px solid ${ct.empty_paywall_0_vip > 0 ? CF.warningBorder : CF.borderSubtle}`, borderRadius: "12px", padding: "13px 15px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                <span>VIP Vault Readiness</span>
                <Video size={13} color={ct.empty_paywall_0_vip > 0 ? CF.warning : CF.success} />
              </div>
              <div style={{ fontSize: "21px", fontWeight: "700", fontFamily: CF.mono, color: CF.textPrimary, marginTop: "6px" }}>
                {ct.has_any_vip}
                <span style={{ fontSize: "13px", color: CF.textMuted, fontWeight: "500" }}> ({ct.has_any_vip_pct}%)</span>
              </div>
              <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "4px" }}>
                {ct.healthy_vip_3plus} healthy (3+) · {ct.thin_vip_1_2} thin ·{" "}
                <button
                  type="button"
                  onClick={() => onSelectCreatorFilter?.("empty_paywall")}
                  style={{ background: "none", border: "none", padding: 0, color: CF.warning, cursor: "pointer", fontWeight: "600", fontSize: "11.5px", textDecoration: "underline" }}
                >
                  {ct.empty_paywall_0_vip} empty (0 VIP)
                </button>
              </div>
            </div>

            {/* 3. Paid Conversions & Realized Revenue */}
            <div style={{ background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, borderRadius: "12px", padding: "13px 15px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                <span>Paid Creator Conversion</span>
                <DollarSign size={13} color={CF.accent} />
              </div>
              <div style={{ fontSize: "21px", fontWeight: "700", fontFamily: CF.mono, color: CF.textPrimary, marginTop: "6px" }}>
                {cv.creator_conversion_rate_pct}%
                <span style={{ fontSize: "12.5px", color: CF.textMuted, fontWeight: "500" }}> ({cv.converting_creators_all_time}/{el.monetized_creators})</span>
              </div>
              <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "4px" }}>
                All-time: <strong style={{ color: CF.textPrimary }}>{fmtUsd(cv.tx_approved_all_time?.total_usd)}</strong> +{" "}
                <strong style={{ color: CF.textPrimary }}>{fmtNgn(cv.tx_approved_all_time?.total_ngn)}</strong> · {days}d:{" "}
                <strong style={{ color: cv.tx_approved_window?.total_usd > 0 ? CF.success : CF.danger }}>
                  {fmtUsd(cv.tx_approved_window?.total_usd)}
                </strong>
              </div>
            </div>

            {/* 4. Paywall Efficiency */}
            <div style={{ background: CF.bgElevated, border: `1px solid ${pe.intent_to_paid_pct === 0 && pe.total_monetization_intents > 0 ? CF.dangerBorder : CF.borderSubtle}`, borderRadius: "12px", padding: "13px 15px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                <span>Paywall Efficiency ({days}d)</span>
                <TrendingUp size={13} color={pe.intent_to_paid_pct > 0 ? CF.success : CF.danger} />
              </div>
              <div style={{ fontSize: "21px", fontWeight: "700", fontFamily: CF.mono, color: CF.textPrimary, marginTop: "6px" }}>
                {pe.intent_to_paid_pct}%
                <span style={{ fontSize: "12.5px", color: CF.textMuted, fontWeight: "500" }}> intent→paid</span>
              </div>
              <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "4px" }}>
                {pe.total_monetization_intents?.toLocaleString()} opens → {pe.checkout_starts?.toLocaleString()} checkouts ·{" "}
                <span style={{ color: CF.warning }}>{fmtUsd(pe.uncaptured_invoices_window?.total_uncaptured_usd)}</span> uncaptured
              </div>
            </div>
          </div>

          {/* Control Gaps & Safe Remediation Strip */}
          {gaps.length > 0 ? (
            <div style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${CF.borderSubtle}`, borderRadius: "12px", padding: "12px 14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12px", fontWeight: "700", color: CF.textPrimary }}>
                  <AlertTriangle size={14} color={criticalCount > 0 ? CF.danger : CF.warning} />
                  <span>Identified Monetization Control Gaps ({gaps.length})</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  {el.ineligible_monetized_total > 0 && onSelectCreatorFilter && (
                    <button
                      type="button"
                      onClick={() => onSelectCreatorFilter("unverified_paid")}
                      style={{ ...cfStyles.btnSecondary, padding: "4px 10px", fontSize: "11px" }}
                    >
                      Filter Unverified w/ Price ({el.ineligible_monetized_total})
                    </button>
                  )}
                  {autoActions.length > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(remediatingAction)}
                      onClick={() =>
                        handleRunRemediation(
                          autoActions,
                          "Apply Safe Monetization Remediation",
                          `This will execute ${autoActions.map((a) => ACTION_LABELS[a] || a).join(", ")}. Prior subscription prices are logged in Creator CRM notes for full auditability. Managed creators and verified KYC creators are never modified.`
                        )
                      }
                      style={{
                        ...cfStyles.btnSecondary,
                        padding: "5px 11px",
                        fontSize: "11.5px",
                        background: CF.dangerBg,
                        borderColor: CF.dangerBorder,
                        color: CF.danger,
                        fontWeight: "600",
                      }}
                    >
                      {remediatingAction === autoActions.join(",") ? (
                        <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                      ) : (
                        <Wrench size={12} />
                      )}
                      <span>Remediate {autoActions.length} Automated Gap{autoActions.length > 1 ? "s" : ""}</span>
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                {gaps.map((g) => (
                  <div
                    key={g.code}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      flexWrap: "wrap",
                      padding: "8px 10px",
                      borderRadius: "9px",
                      background: CF.bgElevated,
                      border: `1px solid ${CF.borderSubtle}`,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", flex: 1, minWidth: "240px" }}>
                      <span style={{ ...cfBadgeStyle(SEVERITY_TONE[g.severity] || "neutral"), fontSize: "9.5px", padding: "2px 7px", marginTop: "1px" }}>
                        {g.severity}
                      </span>
                      <div>
                        <div style={{ fontSize: "12.5px", fontWeight: "600", color: CF.textPrimary }}>{g.title}</div>
                        <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "2px" }}>{g.detail}</div>
                      </div>
                    </div>
                    {g.remediation_action && (
                      <button
                        type="button"
                        disabled={Boolean(remediatingAction)}
                        onClick={() =>
                          handleRunRemediation(
                            [g.remediation_action],
                            ACTION_LABELS[g.remediation_action] || "Remediate Gap",
                            `${g.title}. ${g.detail} Apply this safe, audited remediation now?`
                          )
                        }
                        style={{ ...cfStyles.btnSecondary, padding: "4px 10px", fontSize: "11px", color: CF.accent }}
                      >
                        {remediatingAction === g.remediation_action ? (
                          <Loader2 size={11} style={{ animation: "spin 1s linear infinite" }} />
                        ) : (
                          <Wrench size={11} />
                        )}
                        <span>{ACTION_LABELS[g.remediation_action] || "Fix"}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 14px", borderRadius: "10px", background: CF.successBg, border: `1px solid ${CF.successBorder}`, color: CF.success, fontSize: "12.5px" }}>
              <CheckCircle2 size={15} />
              <span>Zero monetization control gaps detected across verification eligibility, pricing floors, and subscriptions.</span>
            </div>
          )}

          {/* Expanded Deep-Dive: Pricing Tiers + Revenue & Ledger Parity */}
          {expanded && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "14px" }}>
              {/* Left: Pricing & Tier Distribution */}
              <div style={{ background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, borderRadius: "12px", padding: "14px 16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", flexWrap: "wrap", gap: "6px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px", fontWeight: "700", color: CF.textPrimary }}>
                    <Layers size={14} color={CF.accent} />
                    <span>VIP Subscription Pricing &amp; Tier Bands</span>
                  </div>
                  <span style={{ fontSize: "11px", fontFamily: CF.mono, color: CF.textMuted }}>
                    Avg {Number(pr.avg_price_stars || 0).toLocaleString()}★ · Med {Number(pr.median_price_stars || 0).toLocaleString()}★
                  </span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {(pr.tier_bands || []).map((b) => {
                    const barColor =
                      b.status === "anomaly" ? CF.danger : b.status === "warn" ? CF.warning : CF.accent;
                    return (
                      <div key={b.band} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11.5px", gap: "8px" }}>
                          <span style={{ color: CF.textSecondary }}>
                            {b.label}{" "}
                            <span style={{ color: CF.textMuted, fontFamily: CF.mono }}>({b.ppv_unlock_stars}★ PPV)</span>
                          </span>
                          <span style={{ fontFamily: CF.mono, color: CF.textPrimary, fontWeight: "600", whiteSpace: "nowrap" }}>
                            {b.total_count}{" "}
                            <span style={{ color: CF.textMuted, fontWeight: "400" }}>
                              ({b.managed_count}M/{b.web_count}W · {b.share_pct}%)
                            </span>
                          </span>
                        </div>
                        <div style={{ width: "100%", height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                          <div
                            style={{
                              width: `${Math.min(100, Math.max(b.total_count > 0 ? 2 : 0, b.share_pct))}%`,
                              height: "100%",
                              borderRadius: "999px",
                              background: barColor,
                              transition: `width 0.3s ${CF.ease}`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ marginTop: "10px", paddingTop: "9px", borderTop: `1px solid ${CF.borderSubtle}`, fontSize: "11px", color: CF.textMuted, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                  <span>Managed price points: <strong style={{ color: CF.textSecondary }}>{pr.distinct_price_points_managed}</strong></span>
                  <span>Below $10 deposit: <strong style={{ color: pr.below_min_deposit > 0 ? CF.warning : CF.success }}>{pr.below_min_deposit}</strong></span>
                  <span>Below ~$18 crypto: <strong style={{ color: pr.below_crypto_min > 0 ? CF.warning : CF.success }}>{pr.below_crypto_min}</strong></span>
                </div>
              </div>

              {/* Right: Revenue Reconciliation, Ledger Parity & Top Demand */}
              <div style={{ background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, borderRadius: "12px", padding: "14px 16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px", fontWeight: "700", color: CF.textPrimary }}>
                    <DollarSign size={14} color={CF.accent} />
                    <span>Revenue &amp; Ledger Reconciliation</span>
                  </div>
                  <span style={{ fontSize: "11px", fontFamily: CF.mono, color: CF.textMuted }}>
                    Active Paid Subs: {cv.active_subs_paid} · Comped: {cv.active_subs_comped_zero}
                  </span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "11.5px" }}>
                  <div style={{ padding: "8px 10px", borderRadius: "8px", background: CF.bgSurface, border: `1px solid ${CF.borderSubtle}` }}>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px" }}>Platform VIP (All-Time)</div>
                    <div style={{ fontFamily: CF.mono, fontWeight: "700", color: CF.textPrimary, marginTop: "2px" }}>
                      {fmtUsd(cv.tx_approved_all_time?.platform_vip_crypto_usd)} + {fmtNgn(cv.tx_approved_all_time?.platform_vip_ngn_sum)}
                    </div>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px", marginTop: "2px" }}>
                      {cv.tx_approved_all_time?.platform_vip_crypto_count} crypto · {cv.tx_approved_all_time?.platform_vip_ngn_count} bank
                    </div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: "8px", background: CF.bgSurface, border: `1px solid ${CF.borderSubtle}` }}>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px" }}>Creator Subs &amp; Tips</div>
                    <div style={{ fontFamily: CF.mono, fontWeight: "700", color: CF.textPrimary, marginTop: "2px" }}>
                      {fmtUsd(cv.tx_approved_all_time?.creator_sub_usd)} subs · {fmtUsd(cv.tips_all_time?.usd)} tips
                    </div>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px", marginTop: "2px" }}>
                      {cv.ppv_unlocks_all_time?.count || 0} PPV unlocks · {cv.tx_approved_all_time?.star_topup_count || 0} top-ups
                    </div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: "8px", background: CF.bgSurface, border: `1px solid ${CF.borderSubtle}` }}>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px" }}>Uncaptured Demand ({days}d)</div>
                    <div style={{ fontFamily: CF.mono, fontWeight: "700", color: CF.warning, marginTop: "2px" }}>
                      {fmtUsd(pe.uncaptured_invoices_window?.total_uncaptured_usd)}
                    </div>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px", marginTop: "2px" }}>
                      {pe.uncaptured_invoices_window?.expired_creator_sub_count || 0} exp sub · {pe.uncaptured_invoices_window?.expired_star_topup_count || 0} exp + {pe.uncaptured_invoices_window?.pending_star_topup_count || 0} wait top-up
                    </div>
                  </div>
                  <div style={{ padding: "8px 10px", borderRadius: "8px", background: CF.bgSurface, border: `1px solid ${cv.ledger_parity?.parity_gap_stars > 0 ? CF.warningBorder : CF.borderSubtle}` }}>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px" }}>Earned Stars Ledger Parity</div>
                    <div style={{ fontFamily: CF.mono, fontWeight: "700", color: cv.ledger_parity?.parity_gap_stars > 0 ? CF.warning : CF.success, marginTop: "2px" }}>
                      {Number(cv.ledger_parity?.sum_earned_stars || 0).toLocaleString()}★ / {Number(cv.ledger_parity?.expected_sub_plus_tip_stars || 0).toLocaleString()}★
                    </div>
                    <div style={{ color: CF.textMuted, fontSize: "10.5px", marginTop: "2px" }}>
                      {cv.ledger_parity?.star_ledger_rows || 0} star_ledger rows
                    </div>
                  </div>
                </div>

                {/* Top Paywall Demand Creators */}
                {(pe.top_demand_creators || []).length > 0 && (
                  <div>
                    <div style={{ fontSize: "11px", fontWeight: "700", color: CF.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "6px" }}>
                      Top Paywall Demand ({days}d · Modal Opens vs Subs)
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(pe.top_demand_creators || []).slice(0, 5).map((tc) => (
                        <div
                          key={tc.username}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: "11.5px",
                            padding: "5px 8px",
                            borderRadius: "7px",
                            background: CF.bgSurface,
                            gap: "8px",
                          }}
                        >
                          <span style={{ fontFamily: CF.mono, color: CF.textPrimary, fontWeight: "600" }}>
                            @{tc.username}
                            <span style={{ color: CF.textMuted, fontWeight: "400" }}> · {Number(tc.subscription_price || 0).toLocaleString()}★</span>
                          </span>
                          <span style={{ fontFamily: CF.mono, color: CF.textSecondary, whiteSpace: "nowrap" }}>
                            {tc.ppv_opens} PPV · {tc.sub_opens} sub ·{" "}
                            <strong style={{ color: tc.active_subs > 0 ? CF.success : CF.textMuted }}>{tc.active_subs} fans</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {remediationReview && (
        <AdminActionReviewModal
          title={remediationReview.title || "Review Monetization Remediation"}
          subtitle="Select exactly which compliance fixes to execute. Prior subscription prices are logged in Creator CRM notes for auditability."
          tone="danger"
          impactSummary={remediationReview.message}
          selectable={remediationReview.actions.length > 1}
          metrics={[
            { label: "Unverified Paid", value: String(el.ineligible_monetized_total || 0), tone: el.ineligible_monetized_total > 0 ? "danger" : "success" },
            { label: "Empty Paywalls", value: String(ct.empty_paywall_0_vip || 0), tone: ct.empty_paywall_0_vip > 0 ? "warning" : "neutral" },
            { label: "Active Gaps", value: String(gaps.length) },
          ]}
          items={remediationReview.actions.map((act) => {
            const matchedGap = gaps.find((g) => g.remediation_action === act);
            return {
              id: act,
              title: ACTION_LABELS[act] || act,
              subtitle: matchedGap ? matchedGap.title : act,
              detail: matchedGap?.detail || "Managed creators and verified 18+ KYC creators are never modified.",
              badge: matchedGap?.severity || "SAFE",
              badgeTone: SEVERITY_TONE[matchedGap?.severity] || "warning",
              checked: true,
            };
          })}
          confirmLabel="Apply Selected Fixes"
          busy={Boolean(remediatingAction)}
          onClose={() => setRemediationReview(null)}
          onConfirm={executeRemediation}
        />
      )}
    </div>
  );
}
