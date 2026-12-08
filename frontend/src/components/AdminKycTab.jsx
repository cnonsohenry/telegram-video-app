import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  ShieldCheck,
  RefreshCw,
  CheckCircle,
  XCircle,
  Search,
  AlertTriangle,
  Eye,
  X,
  Clock,
  ChevronLeft,
  ChevronRight,
  Loader2
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import KycMediaImage from "./KycMediaImage";
import { CF, cfStyles, CfStatusPill, cfSegmentBtnStyle } from "./adminTheme";

const ID_TYPE_LABELS = {
  national_id: "National ID / NIN",
  passport: "Passport",
  drivers_license: "Driver's License",
  voters_card: "Voter's Card (PVC)"
};

const QUICK_REJECTION_REASONS = [
  "Government ID photo is blurry, dark, or details are unreadable.",
  "Verification selfie does not clearly match the face on the uploaded ID.",
  "Government ID appears cropped, edited, or obstructed.",
  "Date of birth or legal name does not match the uploaded document.",
  "Suspected duplicate or third-party identity document."
];

function computeAgeYears(dobValue) {
  if (!dobValue) return null;
  const dob = new Date(dobValue);
  if (Number.isNaN(dob.getTime())) return null;
  return Math.floor((Date.now() - dob.getTime()) / (1000 * 60 * 60 * 24 * 365.25));
}

export default function AdminKycTab({ onPendingCountChange }) {
  const [statusFilter, setStatusFilter] = useState("pending");
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState([]);
  const [counts, setCounts] = useState({ total_count: 0, pending_count: 0, verified_count: 0, rejected_count: 0 });
  const [totalPages, setTotalPages] = useState(1);
  const [actioningId, setActioningId] = useState(null);
  const [decisionBanner, setDecisionBanner] = useState(null);

  // Side-by-side inspection modal
  const [inspectItem, setInspectItem] = useState(null);
  // Rejection composer modal
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState(QUICK_REJECTION_REASONS[0]);

  // Keep latest parent callback in a ref so parent state updates never re-trigger fetches
  const onPendingCountChangeRef = useRef(onPendingCountChange);
  useEffect(() => {
    onPendingCountChangeRef.current = onPendingCountChange;
  }, [onPendingCountChange]);

  const fetchSeqRef = useRef(0);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === searchTerm) return;
    const timer = setTimeout(() => {
      setPage(1);
      setSearchTerm(trimmed);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput, searchTerm]);

  const fetchRequests = useCallback(async ({ silent = false } = {}) => {
    const reqId = ++fetchSeqRef.current;
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const token = localStorage.getItem("token");
      const params = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        limit: "20"
      });
      if (searchTerm) params.set("search", searchTerm);

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/kyc/requests?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load KYC queue");
      if (reqId !== fetchSeqRef.current) return;

      const nextRequests = data.requests || [];
      const nextCounts = data.counts || { total_count: 0, pending_count: 0, verified_count: 0, rejected_count: 0 };
      const nextTotalPages = Math.max(1, Number(data.total_pages || 1));

      setRequests(nextRequests);
      setCounts(nextCounts);
      setTotalPages(nextTotalPages);
      onPendingCountChangeRef.current?.(Number(nextCounts.pending_count || 0));

      if (page > nextTotalPages && nextRequests.length === 0) {
        setPage(nextTotalPages);
      }
    } catch (err) {
      if (reqId === fetchSeqRef.current) {
        showToast(err.message || "Could not load KYC queue", "error");
      }
    } finally {
      if (reqId === fetchSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [statusFilter, searchTerm, page]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleDecision = async (kycRow, decision, customReason = "") => {
    if (!kycRow?.id || actioningId) return;
    setActioningId(kycRow.id);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/kyc/${kycRow.id}/decision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          decision,
          reason: decision === "reject" ? customReason.trim() : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update KYC decision");

      const prevStatus = kycRow.status;
      const nextStatus = decision === "approve" ? "verified" : "rejected";
      const trimmedReason = customReason.trim();
      const actionVerb =
        decision === "approve"
          ? "Approved 18+ KYC"
          : prevStatus === "verified"
            ? "Revoked 18+ KYC verification"
            : "Rejected KYC submission";

      setRequests((prev) => {
        if (statusFilter === "all") {
          return prev.map((row) =>
            row.id === kycRow.id
              ? {
                  ...row,
                  status: nextStatus,
                  rejection_reason: decision === "approve" ? null : trimmedReason
                }
              : row
          );
        }
        return prev.filter((row) => row.id !== kycRow.id);
      });

      setCounts((prev) => {
        const next = { ...prev };
        if (prevStatus === "pending") next.pending_count = Math.max(0, Number(prev.pending_count || 0) - 1);
        if (prevStatus === "verified") next.verified_count = Math.max(0, Number(prev.verified_count || 0) - 1);
        if (prevStatus === "rejected") next.rejected_count = Math.max(0, Number(prev.rejected_count || 0) - 1);
        if (nextStatus === "verified") next.verified_count = Number(next.verified_count || 0) + 1;
        if (nextStatus === "rejected") next.rejected_count = Number(next.rejected_count || 0) + 1;
        return next;
      });

      setDecisionBanner({
        tone: decision === "approve" ? "success" : "info",
        title: `${actionVerb} for @${kycRow.username}`,
        detail:
          decision === "approve"
            ? "Creator verification badge and monetization access are now active."
            : `Reason recorded: ${trimmedReason || "Rejected by moderator"}`,
        targetTab: nextStatus
      });

      showToast(`${actionVerb} for @${kycRow.username}`, decision === "approve" ? "success" : "info");
      setRejectTarget(null);
      if (inspectItem?.id === kycRow.id) setInspectItem(null);
      await fetchRequests({ silent: true });
    } catch (err) {
      const msg = err.message || "Failed to process KYC decision";
      setDecisionBanner({
        tone: "error",
        title: `Could not update KYC for @${kycRow.username}`,
        detail: msg
      });
      showToast(msg, "error");
    } finally {
      setActioningId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Header & Toolbar */}
      <div style={cfStyles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <ShieldCheck size={17} color={CF.accent} />
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                Creator 18+ Identity KYC Queue
              </h2>
            </div>
            <p style={{ margin: "3px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
              Verify government ID photos against live selfies, check age compliance, and review duplicate fraud signals.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            {[
              { id: "pending", label: "Pending", count: counts.pending_count },
              { id: "verified", label: "Approved", count: counts.verified_count },
              { id: "rejected", label: "Rejected", count: counts.rejected_count },
              { id: "all", label: "All", count: counts.total_count }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setStatusFilter(f.id);
                  setPage(1);
                }}
                style={{ ...cfSegmentBtnStyle(statusFilter === f.id), fontVariantNumeric: "tabular-nums" }}
              >
                {f.label} ({f.count || 0})
              </button>
            ))}

            <button
              type="button"
              onClick={() => fetchRequests({ silent: true })}
              disabled={loading || refreshing}
              style={{ ...cfStyles.btnSecondary, padding: "6px 10px" }}
              title="Refresh KYC Queue"
            >
              <RefreshCw size={13} color={CF.accent} className={loading || refreshing ? "nhm-spin" : undefined} />
            </button>
          </div>
        </div>

        {/* Search row */}
        <div style={{ marginTop: "12px", position: "relative", maxWidth: "360px" }}>
          <Search size={14} color={CF.textMuted} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)" }} />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search @username, legal name, country, ID #..."
            style={{
              width: "100%",
              padding: "8px 12px 8px 34px",
              borderRadius: "6px",
              border: `1px solid ${CF.borderStrong}`,
              background: CF.bgCanvas,
              color: CF.textPrimary,
              fontSize: "12.5px",
              outline: "none",
              boxSizing: "border-box"
            }}
          />
        </div>
      </div>

      {/* Decision Confirmation / Error Feedback Banner */}
      {decisionBanner && (
        <div
          style={{
            ...cfStyles.card,
            background:
              decisionBanner.tone === "success"
                ? CF.successBg
                : decisionBanner.tone === "error"
                  ? CF.dangerBg
                  : CF.bgSurface,
            borderColor:
              decisionBanner.tone === "success"
                ? CF.successBorder
                : decisionBanner.tone === "error"
                  ? CF.dangerBorder
                  : CF.borderStrong,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
            padding: "12px 16px"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: "220px", flex: 1 }}>
            {decisionBanner.tone === "success" ? (
              <CheckCircle size={17} color={CF.success} style={{ flexShrink: 0 }} />
            ) : (
              <AlertTriangle
                size={17}
                color={decisionBanner.tone === "error" ? CF.danger : CF.accent}
                style={{ flexShrink: 0 }}
              />
            )}
            <div>
              <div style={{ fontSize: "13px", fontWeight: "700", color: CF.textPrimary }}>
                {decisionBanner.title}
              </div>
              {decisionBanner.detail && (
                <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "2px" }}>
                  {decisionBanner.detail}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {decisionBanner.targetTab && statusFilter !== decisionBanner.targetTab && statusFilter !== "all" && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter(decisionBanner.targetTab);
                  setPage(1);
                }}
                style={{
                  ...cfStyles.btnSecondary,
                  padding: "5px 10px",
                  fontSize: "12px"
                }}
              >
                {decisionBanner.targetTab === "verified" ? "View Approved" : "View Rejected"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setDecisionBanner(null)}
              style={{ ...cfStyles.btnSecondary, padding: "5px" }}
              title="Dismiss message"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Queue List */}
      {loading && requests.length === 0 ? (
        <div style={{ ...cfStyles.card, display: "flex", justifyContent: "center", padding: "48px 20px" }}>
          <RefreshCw size={24} color={CF.accent} className="nhm-spin" />
        </div>
      ) : requests.length === 0 ? (
        <div style={{ ...cfStyles.card, textAlign: "center", padding: "52px 20px" }}>
          <CheckCircle size={32} color={CF.success} style={{ margin: "0 auto 10px auto" }} />
          <h3 style={{ margin: "0 0 4px 0", fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
            {statusFilter === "pending" ? "No Pending KYC Reviews" : "No Matching KYC Requests"}
          </h3>
          <p style={{ margin: 0, fontSize: "12.5px", color: CF.textMuted }}>
            {statusFilter === "pending"
              ? "All submitted creator verification requests have been processed."
              : "Try adjusting your status tab or search filter."}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {requests.map((r) => {
            const age = computeAgeYears(r.date_of_birth);
            const hasFraudFlag = Boolean(r.has_duplicate_photo || r.has_duplicate_id_number);
            const dobFormatted = r.date_of_birth ? new Date(r.date_of_birth).toISOString().slice(0, 10) : "N/A";
            return (
              <div
                key={r.id}
                style={{
                  ...cfStyles.card,
                  borderColor: hasFraudFlag ? CF.dangerBorder : CF.borderSubtle,
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                  {/* Left: Account & Identity Details */}
                  <div style={{ display: "flex", gap: "12px", alignItems: "flex-start", minWidth: "240px", flex: 1 }}>
                    <img
                      src={r.avatar_url || "/assets/default-avatar.png"}
                      alt=""
                      onError={(e) => { e.currentTarget.src = "/assets/default-avatar.png"; }}
                      style={{
                        width: "40px",
                        height: "40px",
                        borderRadius: "50%",
                        objectFit: "cover",
                        border: `1px solid ${CF.borderStrong}`,
                        flexShrink: 0
                      }}
                    />
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span style={{ fontWeight: "700", color: CF.textPrimary, fontSize: "14px" }}>
                          {r.full_legal_name}
                        </span>
                        <span style={{ fontFamily: CF.mono, fontSize: "12px", color: CF.textSecondary }}>
                          @{r.username}
                        </span>
                        <CfStatusPill
                          tone={r.status === "verified" ? "success" : r.status === "rejected" ? "danger" : "warning"}
                          label={r.status === "verified" ? "Approved" : r.status === "rejected" ? "Rejected" : "Pending"}
                        />
                        {r.has_duplicate_photo && (
                          <span style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "2px 8px",
                            borderRadius: "9999px",
                            fontSize: "11px",
                            fontWeight: "600",
                            background: CF.dangerBg,
                            color: CF.danger,
                            border: `1px solid ${CF.dangerBorder}`
                          }}>
                            <AlertTriangle size={11} /> Duplicate Photo
                          </span>
                        )}
                        {r.has_duplicate_id_number && (
                          <span style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "2px 8px",
                            borderRadius: "9999px",
                            fontSize: "11px",
                            fontWeight: "600",
                            background: CF.dangerBg,
                            color: CF.danger,
                            border: `1px solid ${CF.dangerBorder}`
                          }}>
                            <AlertTriangle size={11} /> Duplicate ID #
                          </span>
                        )}
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "12px", color: CF.textMuted }}>
                        <span>{r.email}</span>
                        <span>•</span>
                        <span>
                          DOB: <strong style={{ color: CF.textSecondary }}>{dobFormatted}</strong>
                          {age !== null && ` (${age} yrs)`}
                        </span>
                        <span>•</span>
                        <span>{r.country}</span>
                        <span>•</span>
                        <span>{ID_TYPE_LABELS[r.id_type] || r.id_type}</span>
                        {r.id_number && (
                          <>
                            <span>•</span>
                            <span style={{ fontFamily: CF.mono, color: CF.textSecondary }}>#{r.id_number}</span>
                          </>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                        <Clock size={11} />
                        <span>Submitted {new Date(r.updated_at || r.created_at).toLocaleString()}</span>
                        {r.reviewed_by_username && r.reviewed_at && (
                          <span>• Reviewed by @{r.reviewed_by_username}</span>
                        )}
                      </div>

                      {r.status === "rejected" && r.rejection_reason && (
                        <div style={{
                          marginTop: "4px",
                          padding: "6px 10px",
                          borderRadius: "6px",
                          background: CF.dangerBg,
                          border: `1px solid ${CF.dangerBorder}`,
                          color: CF.danger,
                          fontSize: "12px"
                        }}>
                          Reason: {r.rejection_reason}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Private Media Previews + Actions */}
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", gap: "8px" }}>
                      {[
                        { label: "ID Front", src: r.id_front_url },
                        { label: "Selfie", src: r.selfie_url },
                        ...(r.id_back_url ? [{ label: "ID Back", src: r.id_back_url }] : [])
                      ].map((img) => (
                        <button
                          key={img.label}
                          type="button"
                          onClick={() => setInspectItem(r)}
                          style={{
                            padding: 0,
                            border: `1px solid ${CF.borderStrong}`,
                            borderRadius: "8px",
                            overflow: "hidden",
                            background: CF.bgCanvas,
                            cursor: "pointer",
                            position: "relative",
                            width: "76px",
                            height: "54px"
                          }}
                          title={`Inspect ${img.label} side-by-side`}
                        >
                          <KycMediaImage
                            src={img.src}
                            alt={img.label}
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                          <span style={{
                            position: "absolute",
                            left: "4px",
                            bottom: "4px",
                            padding: "1px 5px",
                            borderRadius: "4px",
                            background: "rgba(0,0,0,0.72)",
                            color: "#f4f4f5",
                            fontSize: "9.5px",
                            fontWeight: "600"
                          }}>
                            {img.label}
                          </span>
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <button
                        type="button"
                        onClick={() => setInspectItem(r)}
                        style={{ ...cfStyles.btnSecondary, padding: "7px 10px" }}
                      >
                        <Eye size={13} /> Inspect
                      </button>

                      {r.status !== "verified" && (
                        <button
                          type="button"
                          disabled={actioningId === r.id}
                          onClick={() => handleDecision(r, "approve")}
                          style={{
                            ...cfStyles.btnSecondary,
                            background: CF.successBg,
                            color: CF.success,
                            borderColor: CF.successBorder,
                            padding: "7px 12px",
                            opacity: actioningId === r.id ? 0.65 : 1,
                            cursor: actioningId === r.id ? "wait" : "pointer"
                          }}
                        >
                          {actioningId === r.id ? (
                            <><Loader2 size={13} className="nhm-spin" /> Approving...</>
                          ) : (
                            <><CheckCircle size={13} /> Approve</>
                          )}
                        </button>
                      )}

                      {r.status !== "rejected" && (
                        <button
                          type="button"
                          disabled={actioningId === r.id}
                          onClick={() => {
                            setRejectTarget(r);
                            setRejectReason(QUICK_REJECTION_REASONS[0]);
                          }}
                          style={{
                            ...cfStyles.btnSecondary,
                            background: CF.dangerBg,
                            color: CF.danger,
                            borderColor: CF.dangerBorder,
                            padding: "7px 12px",
                            opacity: actioningId === r.id ? 0.55 : 1
                          }}
                        >
                          <XCircle size={13} /> {r.status === "verified" ? "Revoke" : "Reject"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            style={{ ...cfStyles.btnSecondary, opacity: page <= 1 ? 0.45 : 1 }}
          >
            <ChevronLeft size={14} /> Prev
          </button>
          <span style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
            Page {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            style={{ ...cfStyles.btnSecondary, opacity: page >= totalPages ? 0.45 : 1 }}
          >
            Next <ChevronRight size={14} />
          </button>
        </div>
      )}

      {/* Side-by-Side Document vs Selfie Lightbox Modal */}
      {inspectItem && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100000,
            background: "rgba(0,0,0,0.82)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px"
          }}
          onClick={() => setInspectItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "920px",
              maxHeight: "90vh",
              overflowY: "auto",
              background: CF.bgSurface,
              border: `1px solid ${CF.borderStrong}`,
              borderRadius: "12px",
              padding: "20px",
              display: "flex",
              flexDirection: "column",
              gap: "16px"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "700", color: CF.textPrimary }}>
                  {inspectItem.full_legal_name} (@{inspectItem.username})
                </h3>
                <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "3px" }}>
                  DOB: {inspectItem.date_of_birth ? new Date(inspectItem.date_of_birth).toISOString().slice(0, 10) : "N/A"} ({computeAgeYears(inspectItem.date_of_birth)} yrs) • {inspectItem.country} • {ID_TYPE_LABELS[inspectItem.id_type] || inspectItem.id_type}
                  {inspectItem.id_number ? ` • #${inspectItem.id_number}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                style={{ ...cfStyles.btnSecondary, padding: "6px" }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{
              display: "grid",
              gridTemplateColumns: inspectItem.id_back_url ? "repeat(auto-fit, minmax(240px, 1fr))" : "repeat(auto-fit, minmax(300px, 1fr))",
              gap: "14px"
            }}>
              {[
                { label: "Government ID (Front)", src: inspectItem.id_front_url },
                { label: "Verification Selfie", src: inspectItem.selfie_url },
                ...(inspectItem.id_back_url ? [{ label: "Government ID (Back)", src: inspectItem.id_back_url }] : [])
              ].map((doc) => (
                <div
                  key={doc.label}
                  style={{
                    background: CF.bgCanvas,
                    border: `1px solid ${CF.borderSubtle}`,
                    borderRadius: "10px",
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column"
                  }}
                >
                  <div style={{ padding: "8px 12px", fontSize: "12px", fontWeight: "600", color: CF.textSecondary, borderBottom: `1px solid ${CF.borderSubtle}` }}>
                    {doc.label}
                  </div>
                  <KycMediaImage
                    src={doc.src}
                    alt={doc.label}
                    style={{ width: "100%", maxHeight: "420px", objectFit: "contain", background: "#090a0d" }}
                  />
                </div>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", flexWrap: "wrap" }}>
              {inspectItem.status !== "rejected" && (
                <button
                  type="button"
                  disabled={actioningId === inspectItem.id}
                  onClick={() => {
                    setRejectTarget(inspectItem);
                    setRejectReason(QUICK_REJECTION_REASONS[0]);
                  }}
                  style={{
                    ...cfStyles.btnSecondary,
                    background: CF.dangerBg,
                    color: CF.danger,
                    borderColor: CF.dangerBorder,
                    padding: "8px 14px",
                    opacity: actioningId === inspectItem.id ? 0.55 : 1
                  }}
                >
                  <XCircle size={14} /> {inspectItem.status === "verified" ? "Revoke Verification" : "Reject"}
                </button>
              )}
              {inspectItem.status !== "verified" && (
                <button
                  type="button"
                  disabled={actioningId === inspectItem.id}
                  onClick={() => handleDecision(inspectItem, "approve")}
                  style={{
                    ...cfStyles.btnSecondary,
                    background: CF.successBg,
                    color: CF.success,
                    borderColor: CF.successBorder,
                    padding: "8px 16px",
                    opacity: actioningId === inspectItem.id ? 0.65 : 1,
                    cursor: actioningId === inspectItem.id ? "wait" : "pointer"
                  }}
                >
                  {actioningId === inspectItem.id ? (
                    <><Loader2 size={14} className="nhm-spin" /> Approving...</>
                  ) : (
                    <><CheckCircle size={14} /> Approve KYC</>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rejection / Revocation Reason Modal */}
      {rejectTarget && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100001,
            background: "rgba(0,0,0,0.8)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px"
          }}
          onClick={() => setRejectTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "460px",
              background: CF.bgSurface,
              border: `1px solid ${CF.borderStrong}`,
              borderRadius: "12px",
              padding: "20px",
              display: "flex",
              flexDirection: "column",
              gap: "12px"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: CF.textPrimary }}>
                {rejectTarget.status === "verified" ? "Revoke Verification" : "Reject KYC"} · @{rejectTarget.username}
              </h3>
              <button type="button" onClick={() => setRejectTarget(null)} style={{ ...cfStyles.btnSecondary, padding: "5px" }}>
                <X size={15} />
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {QUICK_REJECTION_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRejectReason(preset)}
                  style={{
                    padding: "5px 9px",
                    borderRadius: "6px",
                    border: `1px solid ${rejectReason === preset ? CF.dangerBorder : CF.borderSubtle}`,
                    background: rejectReason === preset ? CF.dangerBg : CF.bgCanvas,
                    color: rejectReason === preset ? CF.danger : CF.textSecondary,
                    fontSize: "11px",
                    textAlign: "left",
                    cursor: "pointer"
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              maxLength={400}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain what the creator should fix before resubmitting..."
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: "8px",
                border: `1px solid ${CF.borderStrong}`,
                background: CF.bgCanvas,
                color: CF.textPrimary,
                fontSize: "13px",
                outline: "none",
                resize: "vertical",
                boxSizing: "border-box"
              }}
            />

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" onClick={() => setRejectTarget(null)} style={cfStyles.btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                disabled={actioningId === rejectTarget.id}
                onClick={() => handleDecision(rejectTarget, "reject", rejectReason)}
                style={{
                  ...cfStyles.btnSecondary,
                  background: CF.dangerBg,
                  color: CF.danger,
                  borderColor: CF.dangerBorder,
                  opacity: actioningId === rejectTarget.id ? 0.65 : 1,
                  cursor: actioningId === rejectTarget.id ? "wait" : "pointer"
                }}
              >
                {actioningId === rejectTarget.id ? (
                  <><Loader2 size={13} className="nhm-spin" /> Processing...</>
                ) : (
                  "Confirm Reject"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
