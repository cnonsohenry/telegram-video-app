import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  CheckSquare,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Globe,
  Layers,
  Loader2,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Wand2,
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

function formatDurationSec(sec) {
  const s = Math.round(Number(sec || 0));
  if (!s) return "0s";
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}m ${r}s`;
}

function copyText(text, label = "Copied") {
  if (!text) return;
  navigator.clipboard?.writeText(String(text)).then(
    () => showToast(label, "success"),
    () => showToast("Copy failed", "error")
  );
}

/* ============================================================
   Portaled Modal: Edit Page / Category SEO Meta Override
   ============================================================ */
function PageMetaEditModal({ page, publicOrigin, onClose, onSaved }) {
  useScrollLock(true);
  const [title, setTitle] = useState(page.title || "");
  const [description, setDescription] = useState(page.description || "");
  const [heading, setHeading] = useState(page.heading || "");
  const [intro, setIntro] = useState(page.intro || "");
  const [robots, setRobots] = useState(page.robots || "index, follow, max-image-preview:large, max-video-preview:-1");
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      showToast("Title and meta description are required.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/page-meta/save`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          page_key: page.key,
          title: title.trim(),
          description: description.trim(),
          heading: heading.trim(),
          intro: intro.trim(),
          robots: robots.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save SEO override");
      showToast(`Saved live SEO metadata for ${page.label}`, "success");
      onSaved();
      onClose();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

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
      <form
        onSubmit={handleSave}
        style={{
          width: "100%",
          maxWidth: "680px",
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
        <div style={{ padding: "16px 20px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div>
            <div style={{ fontSize: "15px", fontWeight: 700, color: CF.text }}>Edit SEO Metadata — {page.label}</div>
            <div style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono, marginTop: "2px" }}>
              {publicOrigin}{page.path}
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ ...cfStyles.btnGhost, width: "34px", height: "34px", padding: 0, justifyContent: "center" }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: "18px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "14px" }}>
          {/* Live SERP Preview */}
          <div style={{ padding: "12px 14px", borderRadius: "10px", background: "#0d0f12", border: `1px solid ${CF.border}` }}>
            <div style={{ fontSize: "10.5px", color: CF.textMuted, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: "6px" }}>
              Live Google SERP Preview
            </div>
            <div style={{ fontSize: "12px", color: "#9aa0a6", marginBottom: "3px", wordBreak: "break-all" }}>
              {publicOrigin}{page.path}
            </div>
            <div style={{ fontSize: "17px", color: "#8ab4f8", fontWeight: 500, lineHeight: 1.3 }}>
              {title || "Untitled Page"}
            </div>
            <div style={{ fontSize: "12.5px", color: "#bdc1c6", marginTop: "4px", lineHeight: 1.45 }}>
              {description || "No description set."}
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text }}>Meta Title</label>
              <span style={{ fontSize: "11px", fontFamily: CF.mono, color: title.length >= 25 && title.length <= 68 ? CF.success : CF.warning }}>
                {title.length} / 65 chars
              </span>
            </div>
            <input
              type="text"
              value={title}
              maxLength={160}
              onChange={(e) => setTitle(e.target.value)}
              style={{ ...cfStyles.input, width: "100%" }}
            />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text }}>Meta Description</label>
              <span style={{ fontSize: "11px", fontFamily: CF.mono, color: description.length >= 65 && description.length <= 165 ? CF.success : CF.warning }}>
                {description.length} / 160 chars
              </span>
            </div>
            <textarea
              rows={3}
              value={description}
              maxLength={320}
              onChange={(e) => setDescription(e.target.value)}
              style={{ ...cfStyles.input, width: "100%", resize: "vertical" }}
            />
          </div>

          <div>
            <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text, display: "block", marginBottom: "5px" }}>
              SSR H1 Heading
            </label>
            <input
              type="text"
              value={heading}
              maxLength={180}
              onChange={(e) => setHeading(e.target.value)}
              style={{ ...cfStyles.input, width: "100%" }}
            />
          </div>

          <div>
            <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text, display: "block", marginBottom: "5px" }}>
              SSR Intro Copy (Crawler Visible)
            </label>
            <textarea
              rows={2}
              value={intro}
              maxLength={400}
              onChange={(e) => setIntro(e.target.value)}
              style={{ ...cfStyles.input, width: "100%", resize: "vertical" }}
            />
          </div>

          <div>
            <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text, display: "block", marginBottom: "5px" }}>
              Robots Directive
            </label>
            <select value={robots} onChange={(e) => setRobots(e.target.value)} style={{ ...cfStyles.input, width: "100%", fontFamily: CF.mono, fontSize: "12px" }}>
              <option value="index, follow, max-image-preview:large, max-video-preview:-1">index, follow (Rich Video &amp; Image Previews)</option>
              <option value="index, follow">index, follow (Standard)</option>
              <option value="noindex, follow">noindex, follow (Hide from Search Results)</option>
              <option value="noindex, nofollow">noindex, nofollow</option>
            </select>
          </div>
        </div>

        <div style={{ padding: "12px 20px", borderTop: `1px solid ${CF.border}`, background: CF.surfaceAlt, display: "flex", justifyContent: "flex-end", gap: "10px" }}>
          <button type="button" onClick={onClose} disabled={saving} style={cfStyles.btnSecondary}>
            Cancel
          </button>
          <button type="submit" disabled={saving} style={cfStyles.btnPrimary}>
            {saving ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
            Save Live Override
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

/* ============================================================
   Portaled Modal: Instant Video Preview Inside Admin Dashboard
   ============================================================ */
function VideoQuickPreviewModal({ video, publicOrigin, onClose, onEditSeo }) {
  useScrollLock(true);
  const embedUrl = `${APP_CONFIG.apiUrl}/embed/${encodeURIComponent(video.message_id)}`;
  const watchUrl = `${publicOrigin}/v/${encodeURIComponent(video.message_id)}`;

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100040,
        background: "rgba(0,0,0,0.8)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "700px",
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
          background: CF.surface,
          border: `1px solid ${CF.borderStrong}`,
          borderRadius: "14px",
          overflow: "hidden",
          boxShadow: "0 24px 70px rgba(0,0,0,0.72)",
        }}
      >
        <div style={{ padding: "14px 18px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "14.5px", fontWeight: 700, color: CF.text }}>
              Video Preview — /v/{video.message_id}
            </div>
            <div style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono, marginTop: "2px" }}>
              {video.uploader_username ? `@${video.uploader_username}` : "unknown"} • {video.category} •{" "}
              {Number(video.views || 0).toLocaleString()} views • {video.duration ? `${Math.round(video.duration)}s` : "no duration"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <a
              href={watchUrl}
              target="_blank"
              rel="noreferrer"
              style={{ ...cfStyles.btnGhost, padding: "5px 9px", fontSize: "11.5px", textDecoration: "none" }}
            >
              <ExternalLink size={12} /> Watch Page
            </a>
            <button type="button" onClick={onClose} style={{ ...cfStyles.btnGhost, width: "32px", height: "32px", padding: 0, justifyContent: "center" }}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div style={{ background: "#000", position: "relative", width: "100%", aspectRatio: "16 / 9", maxHeight: "380px" }}>
          <iframe
            src={embedUrl}
            title={`Preview ${video.message_id}`}
            style={{ width: "100%", height: "100%", border: "none", display: "block" }}
            allow="autoplay; fullscreen"
          />
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: "8px", overflowY: "auto" }}>
          <div>
            <div style={{ fontSize: "11px", color: CF.textMuted, textTransform: "uppercase", fontWeight: 600 }}>Current Caption</div>
            <div style={{ fontSize: "13px", color: CF.text, marginTop: "2px" }}>
              {video.caption || <em style={{ color: CF.warning }}>Empty caption</em>}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: CF.textMuted, textTransform: "uppercase", fontWeight: 600 }}>Current SEO Description</div>
            <div style={{ fontSize: "12.5px", color: video.seo_description ? CF.textSecondary : CF.danger, marginTop: "2px", lineHeight: 1.45 }}>
              {video.seo_description || "Missing seo_description"}
            </div>
          </div>
        </div>

        <div style={{ padding: "10px 18px", borderTop: `1px solid ${CF.border}`, background: CF.surfaceAlt, display: "flex", justifyContent: "flex-end", gap: "8px" }}>
          {onEditSeo && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditSeo(video);
              }}
              style={cfStyles.btnPrimary}
            >
              <Edit3 size={13} /> Edit / AI Draft SEO
            </button>
          )}
          <button type="button" onClick={onClose} style={cfStyles.btnSecondary}>Close</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ============================================================
   Portaled 2-Stage Studio: Inspect Videos -> Draft AI SEO -> Approve
   ============================================================ */
function BatchSeoEnrichModal({ candidates = [], publicOrigin, onClose, onSaved, onPreviewVideo }) {
  useScrollLock(true);
  const [stage, setStage] = useState("select"); // select | review
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState(() =>
    candidates.slice(0, 10).map((v) => v.message_id)
  );
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState([]); // [{ ...item, approved, editedDesc }]

  const categories = useMemo(() => {
    const s = new Set(candidates.map((v) => v.category).filter(Boolean));
    return ["all", ...Array.from(s)];
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((v) => {
      if (catFilter !== "all" && v.category !== catFilter) return false;
      if (!q) return true;
      return (
        String(v.message_id || "").toLowerCase().includes(q) ||
        String(v.caption || "").toLowerCase().includes(q) ||
        String(v.uploader_username || "").toLowerCase().includes(q) ||
        String(v.category || "").toLowerCase().includes(q)
      );
    });
  }, [candidates, catFilter, search]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleId = (id) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 25) {
        showToast("Select up to 25 videos per batch for fast review.", "info");
        return prev;
      }
      return [...prev, id];
    });
  };

  const quickSelectTop = (n) => {
    setSelectedIds(filteredCandidates.slice(0, n).map((v) => v.message_id));
  };

  const handleGenerateDrafts = async () => {
    if (!selectedIds.length) {
      showToast("Select at least one video first.", "error");
      return;
    }
    setGenerating(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/batch-enrich`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ message_ids: selectedIds, dry_run: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to generate AI SEO drafts");
      const items = (json.items || []).map((it) => ({
        ...it,
        approved: Boolean(it.ok && it.proposed_seo_description),
        editedDesc: it.proposed_seo_description || "",
      }));
      setDrafts(items);
      setStage("review");
      showToast(
        `Generated ${json.enriched}/${json.attempted} AI draft previews — review before saving.`,
        json.enriched > 0 ? "success" : "warning"
      );
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setGenerating(false);
    }
  };

  const approvedDrafts = useMemo(
    () => drafts.filter((d) => d.approved && String(d.editedDesc || "").trim().length >= 10),
    [drafts]
  );

  const handleSaveApproved = async () => {
    if (!approvedDrafts.length) {
      showToast("Approve at least one valid draft to save.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/batch-save`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          items: approvedDrafts.map((d) => ({
            message_id: d.message_id,
            seo_description: d.editedDesc.trim(),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save approved SEO descriptions");
      showToast(`Saved ${json.saved} approved SEO description(s) live!`, "success");
      onSaved();
      onClose();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100010,
        background: "rgba(0,0,0,0.75)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !generating && !saving) onClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "880px",
          maxHeight: "92vh",
          display: "flex",
          flexDirection: "column",
          background: CF.surface,
          border: `1px solid ${CF.borderStrong}`,
          borderRadius: "14px",
          overflow: "hidden",
          boxShadow: "0 24px 70px rgba(0,0,0,0.7)",
        }}
      >
        {/* Header */}
        <div style={{ padding: "15px 20px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <Wand2 size={16} color={CF.accent} />
              <span style={{ fontSize: "15.5px", fontWeight: 700, color: CF.text }}>
                Batch AI SEO Enrich Studio
              </span>
              <CfStatusPill
                tone={stage === "select" ? "info" : "warning"}
                label={stage === "select" ? "Step 1 of 2: Inspect & Select Videos" : "Step 2 of 2: Review, Edit & Approve Drafts"}
              />
            </div>
            <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "3px" }}>
              {stage === "select"
                ? "Watch or inspect any video below, pick exact clips, then generate draft previews without modifying the database."
                : "Review and edit every AI-generated SEO description below. Nothing is saved until you click Approve & Save."}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={generating || saving}
            style={{ ...cfStyles.btnGhost, width: "34px", height: "34px", padding: 0, justifyContent: "center" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        {stage === "select" ? (
          <div style={{ padding: "14px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "12px" }}>
            {/* Filter & Quick Select Controls */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                <button type="button" onClick={() => quickSelectTop(5)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>Top 5</button>
                <button type="button" onClick={() => quickSelectTop(10)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>Top 10</button>
                <button type="button" onClick={() => quickSelectTop(15)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>Top 15</button>
                <button type="button" onClick={() => setSelectedIds([])} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>Clear</button>
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  style={{ ...cfStyles.input, padding: "4px 8px", fontSize: "11.5px" }}
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>{c === "all" ? "All Categories" : c}</option>
                  ))}
                </select>
              </div>
              <div style={{ position: "relative", minWidth: "210px", flex: "0 1 260px" }}>
                <Search size={13} color={CF.textMuted} style={{ position: "absolute", left: "9px", top: "50%", transform: "translateY(-50%)" }} />
                <input
                  type="text"
                  placeholder="Search video ID, @creator, caption..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ ...cfStyles.input, width: "100%", padding: "5px 8px 5px 28px", fontSize: "12px" }}
                />
              </div>
            </div>

            {/* Candidate Video Cards with Thumbnails & Play Preview */}
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {filteredCandidates.map((v) => {
                const isSel = selectedSet.has(v.message_id);
                const thumbUrl = `${APP_CONFIG.apiUrl}${v.thumbnail_url || `/og-thumb/${encodeURIComponent(v.message_id)}.jpg`}`;
                return (
                  <div
                    key={v.message_id}
                    onClick={() => toggleId(v.message_id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: isSel ? CF.surfaceAlt : "rgba(255,255,255,0.015)",
                      border: `1px solid ${isSel ? CF.accentBorder : CF.border}`,
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ color: isSel ? CF.accent : CF.textDim, flexShrink: 0 }}>
                      {isSel ? <CheckSquare size={16} /> : <Square size={16} />}
                    </div>

                    {/* Thumbnail + Play Trigger */}
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        onPreviewVideo?.(v);
                      }}
                      style={{
                        position: "relative",
                        width: "84px",
                        height: "54px",
                        borderRadius: "8px",
                        overflow: "hidden",
                        background: "#09090b",
                        flexShrink: 0,
                        border: `1px solid ${CF.border}`,
                      }}
                      title="Click to watch video preview"
                    >
                      <img
                        src={thumbUrl}
                        alt=""
                        loading="lazy"
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                      <div
                        style={{
                          position: "absolute",
                          inset: 0,
                          background: "rgba(0,0,0,0.35)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Play size={16} color="#fff" fill="#fff" />
                      </div>
                    </div>

                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
                        <span style={{ fontFamily: CF.mono, fontSize: "12px", fontWeight: 700, color: CF.text }}>
                          /v/{v.message_id}
                        </span>
                        <span style={cfBadgeStyle("neutral")}>{v.category}</span>
                        <span style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
                          {Number(v.views || 0).toLocaleString()} views
                        </span>
                        {v.uploader_username && (
                          <span style={{ fontSize: "11.5px", color: CF.accent }}>@{v.uploader_username}</span>
                        )}
                        <span style={{ fontSize: "11px", color: CF.textDim }}>
                          {v.duration ? `${Math.round(v.duration)}s` : "no dur"}
                        </span>
                      </div>
                      <div style={{ fontSize: "12.5px", color: CF.textSecondary, marginTop: "3px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {v.caption || <em style={{ color: CF.warning }}>Empty caption</em>}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPreviewVideo?.(v);
                      }}
                      style={{ ...cfStyles.btnGhost, padding: "5px 8px", fontSize: "11.5px", flexShrink: 0 }}
                    >
                      <Eye size={12} /> Watch
                    </button>
                  </div>
                );
              })}
              {filteredCandidates.length === 0 && (
                <div style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "12.5px" }}>
                  No missing-SEO videos match your current filter.
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Stage 2: Review & Edit Drafts */
          <div style={{ padding: "14px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "12px" }}>
            {drafts.map((d, idx) => {
              const thumbUrl = `${APP_CONFIG.apiUrl}${d.thumbnail_url || `/og-thumb/${encodeURIComponent(d.message_id)}.jpg`}`;
              return (
                <div
                  key={d.message_id}
                  style={{
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: d.approved ? CF.surfaceAlt : "rgba(255,255,255,0.015)",
                    border: `1px solid ${!d.ok ? CF.dangerBorder : d.approved ? CF.successBorder : CF.border}`,
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    opacity: d.approved || !d.ok ? 1 : 0.6,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                      <button
                        type="button"
                        onClick={() =>
                          setDrafts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, approved: !item.approved } : item))
                          )
                        }
                        disabled={!d.ok}
                        style={{ background: "none", border: "none", padding: 0, cursor: d.ok ? "pointer" : "not-allowed", color: d.approved ? CF.success : CF.textDim }}
                      >
                        {d.approved ? <CheckSquare size={17} /> : <Square size={17} />}
                      </button>

                      <div
                        onClick={() => onPreviewVideo?.(d)}
                        style={{ position: "relative", width: "68px", height: "44px", borderRadius: "7px", overflow: "hidden", cursor: "pointer", flexShrink: 0, background: "#000" }}
                        title="Click to watch video"
                      >
                        <img src={thumbUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <Play size={14} color="#fff" fill="#fff" />
                        </div>
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span style={{ fontFamily: CF.mono, fontWeight: 700, fontSize: "12px", color: CF.text }}>/v/{d.message_id}</span>
                          <span style={cfBadgeStyle("neutral")}>{d.category}</span>
                          <span style={{ fontSize: "11px", color: CF.textMuted }}>{Number(d.views || 0).toLocaleString()} views</span>
                        </div>
                        <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "2px" }}>
                          Caption: {d.caption || <em>(empty)</em>}
                        </div>
                      </div>
                    </div>

                    <CfStatusPill
                      tone={!d.ok ? "danger" : d.approved ? "success" : "neutral"}
                      label={!d.ok ? "AI Skipped" : d.approved ? "Approved to Save" : "Excluded"}
                    />
                  </div>

                  {d.ok ? (
                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px", fontSize: "11px", color: CF.textMuted }}>
                        <span>Proposed SEO Description (editable)</span>
                        <span style={{ fontFamily: CF.mono }}>{d.editedDesc.length} chars</span>
                      </div>
                      <textarea
                        rows={3}
                        value={d.editedDesc}
                        onChange={(e) =>
                          setDrafts((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, editedDesc: e.target.value } : item))
                          )
                        }
                        style={{ ...cfStyles.input, width: "100%", fontSize: "12.5px", lineHeight: 1.45 }}
                      />
                    </div>
                  ) : (
                    <div style={{ fontSize: "12px", color: CF.danger }}>
                      {d.error || "AI returned empty/refused draft — skipped."}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Footer */}
        <div style={{ padding: "12px 20px", borderTop: `1px solid ${CF.border}`, background: CF.surfaceAlt, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
          <div>
            {stage === "review" ? (
              <button type="button" onClick={() => setStage("select")} disabled={saving} style={cfStyles.btnGhost}>
                <ArrowLeft size={13} /> Back to Video Picker
              </button>
            ) : (
              <span style={{ fontSize: "12px", color: CF.textMuted }}>
                <strong style={{ color: CF.text }}>{selectedIds.length}</strong> of {candidates.length} candidate videos selected (max 25)
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" onClick={onClose} disabled={generating || saving} style={cfStyles.btnSecondary}>
              Cancel
            </button>
            {stage === "select" ? (
              <button
                type="button"
                onClick={handleGenerateDrafts}
                disabled={generating || selectedIds.length === 0}
                style={{ ...cfStyles.btnPrimary, opacity: selectedIds.length === 0 ? 0.5 : 1 }}
              >
                {generating ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Wand2 size={14} />}
                {generating ? "Generating Draft Previews..." : `Generate Draft Previews (${selectedIds.length})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSaveApproved}
                disabled={saving || approvedDrafts.length === 0}
                style={{ ...cfStyles.btnPrimary, opacity: approvedDrafts.length === 0 ? 0.5 : 1 }}
              >
                {saving ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
                Approve &amp; Save ({approvedDrafts.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ============================================================
   Portaled Modal: Edit Single Video SEO Fields (with Video Preview + Dry-Run AI Draft)
   ============================================================ */
function VideoSeoEditModal({ video, onClose, onSaved, onPreviewVideo }) {
  useScrollLock(true);
  const [caption, setCaption] = useState(video.caption || "");
  const [seoDesc, setSeoDesc] = useState(video.seo_description || "");
  const [searchPhrase, setSearchPhrase] = useState(video.search_phrase || "");
  const [saving, setSaving] = useState(false);
  const [expanding, setExpanding] = useState(false);

  const thumbUrl = `${APP_CONFIG.apiUrl}${video.thumbnail_url || `/og-thumb/${encodeURIComponent(video.message_id)}.jpg`}`;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/video/update`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          message_id: video.message_id,
          caption,
          seo_description: seoDesc,
          search_phrase: searchPhrase,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      showToast(`Updated SEO fields for /v/${video.message_id}`, "success");
      onSaved();
      onClose();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleAiExpandDraft = async () => {
    setExpanding(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/video/ai-expand`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ message_id: video.message_id, dry_run: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "AI expand failed");
      if (json.proposed_seo_description) {
        setSeoDesc(json.proposed_seo_description);
      }
      showToast("AI draft generated — review or edit below, then click Save.", "info");
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setExpanding(false);
    }
  };

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100020,
        background: "rgba(0,0,0,0.72)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !expanding) onClose();
      }}
    >
      <form
        onSubmit={handleSave}
        style={{
          width: "100%",
          maxWidth: "660px",
          background: CF.surface,
          border: `1px solid ${CF.borderStrong}`,
          borderRadius: "14px",
          overflow: "hidden",
          boxShadow: "0 24px 70px rgba(0,0,0,0.65)",
        }}
      >
        <div style={{ padding: "15px 18px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
            <div
              onClick={() => onPreviewVideo?.(video)}
              style={{ position: "relative", width: "74px", height: "48px", borderRadius: "8px", overflow: "hidden", cursor: "pointer", flexShrink: 0, background: "#000", border: `1px solid ${CF.border}` }}
              title="Click to watch video"
            >
              <img src={thumbUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Play size={15} color="#fff" fill="#fff" />
              </div>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "14.5px", fontWeight: 700, color: CF.text }}>Edit Video SEO Metadata</div>
              <div style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
                /v/{video.message_id} • {video.category} • {Number(video.views || 0).toLocaleString()} views
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ ...cfStyles.btnGhost, width: "32px", height: "32px", padding: 0, justifyContent: "center" }}>
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div>
            <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text, display: "block", marginBottom: "5px" }}>
              Caption / H1 Source ({caption.length} chars)
            </label>
            <textarea rows={2} value={caption} onChange={(e) => setCaption(e.target.value)} style={{ ...cfStyles.input, width: "100%" }} />
          </div>

          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "5px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text }}>
                SEO Description ({seoDesc.length} chars)
              </label>
              <button
                type="button"
                onClick={handleAiExpandDraft}
                disabled={expanding}
                style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11.5px" }}
              >
                {expanding ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Wand2 size={12} />}
                Generate AI Draft
              </button>
            </div>
            <textarea rows={4} value={seoDesc} onChange={(e) => setSeoDesc(e.target.value)} style={{ ...cfStyles.input, width: "100%" }} />
          </div>

          <div>
            <label style={{ fontSize: "12px", fontWeight: 600, color: CF.text, display: "block", marginBottom: "5px" }}>
              Target Search Phrase / Keywords (optional)
            </label>
            <input
              type="text"
              placeholder="e.g. lagos baddie homemade dance clip"
              value={searchPhrase}
              onChange={(e) => setSearchPhrase(e.target.value)}
              style={{ ...cfStyles.input, width: "100%" }}
            />
          </div>
        </div>

        <div style={{ padding: "12px 18px", borderTop: `1px solid ${CF.border}`, background: CF.surfaceAlt, display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <button type="button" onClick={() => onPreviewVideo?.(video)} style={cfStyles.btnGhost}>
            <Play size={13} /> Watch Video
          </button>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" onClick={onClose} style={cfStyles.btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} style={cfStyles.btnPrimary}>
              {saving ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Save size={14} />}
              Save Video SEO
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}

/* ============================================================
   Main Dedicated Page: SEO, Indexing & Organic Growth
   ============================================================ */
export default function AdminSeoTab({ refreshSignal = 0, onSeoMetaChange }) {
  const [windowKey, setWindowKey] = useState("7d");
  const [subTab, setSubTab] = useState("technical"); // technical | metadata | content | organic | sitemaps
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // Live Googlebot URL Inspector
  const [inspectPath, setInspectPath] = useState("/");
  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState(null);

  // Sitewide 12-endpoint Crawl Audit
  const [crawlAuditing, setCrawlAuditing] = useState(false);
  const [crawlResult, setCrawlResult] = useState(null);

  // Work Queue & Modals
  const [queueMode, setQueueMode] = useState("missing_seo"); // missing_seo | thin_caption
  const [editingPage, setEditingPage] = useState(null);
  const [editingVideo, setEditingVideo] = useState(null);
  const [previewVideo, setPreviewVideo] = useState(null);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [cacheReviewTarget, setCacheReviewTarget] = useState(null); // null | "all" | "sitemaps" | "feed" | "creators"
  const [resetPageReview, setResetPageReview] = useState(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [resettingPage, setResettingPage] = useState(false);
  const [pageSearch, setPageSearch] = useState("");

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
          `${APP_CONFIG.apiUrl}/api/admin/seo/overview?window=${encodeURIComponent(windowKey)}&refresh=${forceRefresh ? "1" : "0"}`,
          { headers: getAuthHeaders() }
        );
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        if (!mountedRef.current) return;
        setData(json);
        setError("");
        if (onSeoMetaChange) {
          onSeoMetaChange({
            overall_seo_score: json.summary?.overall_seo_score ?? 100,
            total_sitemap_urls: json.summary?.total_sitemap_urls ?? 0,
            missing_seo_desc: json.summary?.missing_seo_desc ?? 0,
            alerts_count: json.summary?.alerts_count ?? 0,
          });
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err.message || "Failed to load SEO overview");
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [windowKey, onSeoMetaChange]
  );

  useEffect(() => {
    fetchOverview({ silent: false, forceRefresh: false });
  }, [fetchOverview, refreshSignal]);

  const handleInspectUrl = async (targetPath) => {
    const p = String(targetPath ?? inspectPath ?? "/").trim() || "/";
    setInspectPath(p);
    setSubTab("technical");
    setInspecting(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/inspect-url`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ path: p }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Inspection failed");
      setInspectResult(json);
    } catch (err) {
      showToast(err.message || "URL inspection failed", "error");
    } finally {
      setInspecting(false);
    }
  };

  const handleRunCrawlAudit = async () => {
    setCrawlAuditing(true);
    setSubTab("technical");
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/crawl-audit`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Crawl audit failed");
      setCrawlResult(json);
      showToast(
        json.failed === 0
          ? `All ${json.total} Googlebot crawl checks passed!`
          : `${json.passed}/${json.total} passed (${json.failed} issue${json.failed > 1 ? "s" : ""} found)`,
        json.failed === 0 ? "success" : "warning"
      );
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setCrawlAuditing(false);
    }
  };

  const handleExecuteClearCache = async (target = "all") => {
    setClearingCache(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/cache/clear`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ target }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cache clear failed");
      showToast(`Cleared ${json.cleared ?? 0} cached SEO/sitemap entries (${target})`, "success");
      setCacheReviewTarget(null);
      fetchOverview({ silent: true, forceRefresh: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setClearingCache(false);
    }
  };

  const handleExecuteResetPageMeta = async (page) => {
    setResettingPage(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/page-meta/reset`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({ page_key: page.key }),
      });
      if (!res.ok) throw new Error("Reset failed");
      showToast(`Reverted ${page.label} to default SEO tags`, "success");
      setResetPageReview(null);
      fetchOverview({ silent: true, forceRefresh: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setResettingPage(false);
    }
  };

  const handleResetBotCounters = async () => {
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/admin/seo/bots/reset`, {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({}),
      });
      showToast("Reset live crawler counters", "success");
      fetchOverview({ silent: true, forceRefresh: false });
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  const summary = data?.summary || {};
  const alerts = data?.alerts || [];
  const sitemaps = data?.sitemaps || [];
  const categories = data?.categories || [];
  const dupCaptions = data?.duplicate_captions || [];
  const managedPages = data?.managed_pages || [];
  const workQueue = data?.work_queue || {};
  const organic = data?.organic || {};
  const searchDemand = data?.search_demand || {};
  const botTelemetry = data?.bot_telemetry || {};
  const cacheStats = data?.cache_stats || {};
  const publicOrigin = data?.public_origin || "https://naijahomemade.com";

  const filteredPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    return managedPages.filter(
      (p) =>
        !q ||
        p.label.toLowerCase().includes(q) ||
        p.path.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q)
    );
  }, [managedPages, pageSearch]);

  if (loading && !data) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "80px 20px", gap: "10px", color: CF.textMuted }}>
        <Loader2 size={20} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} />
        <span>Loading SEO indexability, sitemaps, organic search &amp; crawler telemetry...</span>
      </div>
    );
  }

  const scoreTone =
    (summary.overall_seo_score ?? 100) >= 82
      ? "success"
      : (summary.overall_seo_score ?? 100) >= 62
        ? "warning"
        : "danger";

  const activeQueueList =
    queueMode === "missing_seo"
      ? workQueue.missing_seo_videos || []
      : workQueue.thin_caption_videos || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* 1. Dedicated SEO AI Overview & Audit */}
      <AdminAiAuditPanel domain="seo" defaultExpanded={true} />

      {/* 2. Command Header Bar */}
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
            <Globe size={18} color={CF.accent} />
            <span style={{ fontSize: "15px", fontWeight: 700, color: CF.text }}>
              SEO, Indexing &amp; Organic Growth Hub
            </span>
          </div>
          <CfStatusPill
            tone={scoreTone}
            label={`${summary.overall_seo_score ?? 0}/100 • ${summary.health_grade || "—"}`}
          />
          {data?.generated_at && (
            <span style={{ fontSize: "11.5px", color: CF.textMuted }}>
              Updated {formatRelTime(data.generated_at)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", background: CF.surfaceAlt, border: `1px solid ${CF.border}`, borderRadius: "8px", padding: "2px" }}>
            {["24h", "7d", "30d"].map((w) => (
              <button key={w} type="button" onClick={() => setWindowKey(w)} style={cfSegmentBtnStyle(windowKey === w)}>
                {w}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRunCrawlAudit}
            disabled={crawlAuditing}
            style={{ ...cfStyles.btnPrimary, padding: "7px 11px", fontSize: "12px" }}
          >
            {crawlAuditing ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Radar size={13} />}
            Run Live Crawl Audit
          </button>

          {(summary.missing_seo_desc || 0) > 0 && (
            <button
              type="button"
              onClick={() => setShowBatchModal(true)}
              style={{ ...cfStyles.btnSecondary, padding: "7px 11px", fontSize: "12px", borderColor: CF.accentBorder, color: CF.accent }}
            >
              <Wand2 size={13} />
              Review &amp; AI Enrich ({summary.missing_seo_desc})
            </button>
          )}

          <button
            type="button"
            onClick={() => setCacheReviewTarget("all")}
            disabled={clearingCache}
            style={{ ...cfStyles.btnSecondary, padding: "7px 10px", fontSize: "12px" }}
            title="Inspect & purge Sitemap, Feed SSR & Creator SSR caches"
          >
            <Trash2 size={13} /> Review &amp; Purge Cache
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
        <div style={{ padding: "12px 14px", borderRadius: "10px", background: CF.dangerBg, border: `1px solid ${CF.dangerBorder}`, color: CF.danger, fontSize: "13px", display: "flex", alignItems: "center", gap: "8px" }}>
          <AlertTriangle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Executive KPI Strip (6 Cards) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
        {/* Card 1: Indexable Footprint */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Indexable Footprint</span>
            <Globe size={14} color={CF.info} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {Number(summary.total_sitemap_urls || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            {Number(summary.indexable_video_urls || 0).toLocaleString()} videos • {Number(summary.indexable_creators || 0).toLocaleString()} creators
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: CF.textDim }}>
            +{Number(summary.new_indexable_7d || 0).toLocaleString()} new (7d) • {Number(summary.premium_noindex_videos || 0).toLocaleString()} VIP noindex
          </div>
        </div>

        {/* Card 2: Video Metadata Hygiene */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Video SEO Descriptions</span>
            <Sparkles size={14} color={CF.success} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {summary.seo_desc_pct ?? 0}%
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            {Number(summary.missing_seo_desc || 0).toLocaleString()} missing • Duration: <strong style={{ color: CF.text }}>{summary.duration_pct ?? 0}%</strong>
          </div>
          <div style={{ marginTop: "8px", height: "5px", borderRadius: "999px", background: CF.surfaceAlt, overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, Number(summary.seo_desc_pct || 0))}%`, height: "100%", background: Number(summary.seo_desc_pct || 0) >= 98 ? CF.success : CF.warning }} />
          </div>
        </div>

        {/* Card 3: Creator Profile SEO */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Creator Profile SEO</span>
            <ShieldCheck size={14} color="#a78bfa" />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {summary.creator_bio_pct ?? 0}%
            <span style={{ fontSize: "12px", fontWeight: 500, color: CF.textMuted }}> bios</span>
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            Avatars: <strong style={{ color: CF.text }}>{summary.creator_avatar_pct ?? 0}%</strong> • {summary.private_creators || 0} private
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: CF.textDim }}>
            {Number(summary.creators_with_bio || 0).toLocaleString()} / {Number(summary.indexable_creators || 0).toLocaleString()} rich ProfilePages
          </div>
        </div>

        {/* Card 4: Organic Search Traffic */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Organic Search ({windowKey})</span>
            <TrendingUp size={14} color={CF.success} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {Number(summary.organic_sessions_window || 0).toLocaleString()}
            <span style={{ fontSize: "12px", fontWeight: 600, color: CF.success, marginLeft: "6px" }}>
              {summary.organic_share_pct ?? 0}%
            </span>
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            of {Number(summary.total_sessions_window || 0).toLocaleString()} tracked sessions
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: CF.textDim }}>
            Top engine: {organic.engines?.[0]?.engine || "—"}
          </div>
        </div>

        {/* Card 5: Internal Search Demand & Gaps */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Search Demand ({windowKey})</span>
            <Search size={14} color={CF.warning} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {Number(summary.total_searches_window || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            {Number(summary.unique_queries_window || 0).toLocaleString()} unique queries
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: (summary.zero_result_rate_pct || 0) >= 25 ? CF.warning : CF.textDim }}>
            Zero-result gap: <strong>{summary.zero_result_rate_pct ?? 0}%</strong> ({Number(summary.zero_result_searches || 0).toLocaleString()})
          </div>
        </div>

        {/* Card 6: Live Crawlers & Sitemaps */}
        <div style={{ ...cfStyles.card, padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
            <span style={{ fontSize: "11.5px", color: CF.textMuted, fontWeight: 600 }}>Live Bots &amp; Sitemaps</span>
            <Bot size={14} color={CF.accent} />
          </div>
          <div style={{ fontSize: "22px", fontWeight: 800, color: CF.text, fontFamily: CF.mono }}>
            {Number(botTelemetry.total_hits || 0).toLocaleString()}
            <span style={{ fontSize: "12px", fontWeight: 500, color: CF.textMuted }}> bot hits</span>
          </div>
          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "4px" }}>
            2xx: {botTelemetry.by_status?.["2xx"] || 0} • 4xx: {botTelemetry.by_status?.["4xx"] || 0} •{" "}
            <span style={{ color: (botTelemetry.by_status?.["5xx"] || 0) > 0 ? CF.danger : CF.textMuted }}>
              5xx: {botTelemetry.by_status?.["5xx"] || 0}
            </span>
          </div>
          <div style={{ marginTop: "6px", fontSize: "11px", color: CF.textDim }}>
            {summary.sitemap_video_pages || 1} video sitemap shards • {cacheStats.sitemap_entries || 0} cached
          </div>
        </div>
      </div>

      {/* 4. Proactive Alerts Strip */}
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
                <div style={{ display: "flex", alignItems: "flex-start", gap: "9px", flex: 1, minWidth: 0 }}>
                  <ShieldAlert size={15} color={col} style={{ marginTop: "2px", flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: "12.5px", fontWeight: 700, color: col }}>{a.title}</div>
                    <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "2px" }}>{a.detail}</div>
                  </div>
                </div>
                {a.action === "batch_enrich" && (
                  <button
                    type="button"
                    onClick={() => setShowBatchModal(true)}
                    style={{ ...cfStyles.btnPrimary, padding: "6px 11px", fontSize: "12px" }}
                  >
                    <Wand2 size={13} /> Review &amp; Select Videos
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 5. Workspace Sub-Tabs */}
      <div style={{ display: "flex", gap: "4px", background: CF.surface, border: `1px solid ${CF.border}`, borderRadius: "10px", padding: "4px", flexWrap: "wrap" }}>
        {[
          { id: "technical", label: "URL Inspector & Crawl Audit", icon: <Radar size={14} /> },
          { id: "metadata", label: `Page Meta Editor (${managedPages.length})`, icon: <Edit3 size={14} /> },
          { id: "content", label: `Video SEO Queue (${summary.missing_seo_desc ?? 0})`, icon: <Sparkles size={14} /> },
          { id: "organic", label: "Organic & Keyword Gaps", icon: <TrendingUp size={14} /> },
          { id: "sitemaps", label: `Sitemaps & Bots (${botTelemetry.total_hits ?? 0})`, icon: <FileCode2 size={14} /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            style={{
              ...cfSegmentBtnStyle(subTab === t.id),
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
            }}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ========================================================
          SUB-TAB 1: LIVE GOOGLEBOT URL INSPECTOR & CRAWL SUITE
          ======================================================== */}
      {subTab === "technical" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* URL Inspector */}
          <div style={{ ...cfStyles.card, padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text, display: "flex", alignItems: "center", gap: "7px" }}>
                  <Search size={15} color={CF.accent} /> Live Googlebot SSR &amp; Schema Inspector
                </div>
                <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "2px" }}>
                  Fetches any route live as Googlebot to validate HTTP code, canonical, robots/noindex, JSON-LD schema, and OG thumbnails.
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                type="text"
                value={inspectPath}
                onChange={(e) => setInspectPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleInspectUrl(inspectPath);
                }}
                placeholder="Enter path e.g. /, /explore, /?cat=knacks, /v/12345, /@username, /sitemap.xml"
                style={{ ...cfStyles.input, flex: "1 1 300px", fontFamily: CF.mono, fontSize: "12.5px" }}
              />
              <button
                type="button"
                onClick={() => handleInspectUrl(inspectPath)}
                disabled={inspecting}
                style={cfStyles.btnPrimary}
              >
                {inspecting ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : <Zap size={14} />}
                Inspect as Googlebot
              </button>
            </div>

            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {["/", "/explore", "/?cat=knacks", "/?cat=baddies", "/?cat=premium", "/robots.txt", "/sitemap.xml", "/sitemaps/videos-1.xml"].map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => handleInspectUrl(qp)}
                  style={{ ...cfStyles.btnGhost, padding: "4px 9px", fontSize: "11.5px", fontFamily: CF.mono }}
                >
                  {qp}
                </button>
              ))}
            </div>

            {inspectResult && (
              <div style={{ marginTop: "4px", display: "flex", flexDirection: "column", gap: "12px" }}>
                {inspectResult.kind === "html" ? (
                  <>
                    {/* SERP Preview Card */}
                    <div style={{ padding: "14px 16px", borderRadius: "10px", background: "#0d0f12", border: `1px solid ${CF.border}` }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "10.5px", color: CF.textMuted, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                          Google SERP &amp; Social Card Preview
                        </span>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          <CfStatusPill tone={inspectResult.status === 200 ? "success" : "danger"} label={`HTTP ${inspectResult.status}`} />
                          <CfStatusPill tone={inspectResult.is_noindex ? "warning" : "success"} label={inspectResult.is_noindex ? "NOINDEX" : "INDEXABLE"} />
                          <span style={{ ...cfBadgeStyle("neutral"), fontFamily: CF.mono }}>{inspectResult.latency_ms}ms</span>
                        </div>
                      </div>
                      <div style={{ fontSize: "12px", color: "#9aa0a6", marginBottom: "3px", wordBreak: "break-all" }}>
                        {inspectResult.canonical || inspectResult.public_url}
                      </div>
                      <div style={{ fontSize: "17px", color: "#8ab4f8", fontWeight: 500, lineHeight: 1.3 }}>
                        {inspectResult.title || "(Missing <title>)"}
                      </div>
                      <div style={{ fontSize: "12.5px", color: "#bdc1c6", marginTop: "4px", lineHeight: 1.45 }}>
                        {inspectResult.meta_description || "(Missing meta description)"}
                      </div>
                      {inspectResult.h1 && (
                        <div style={{ marginTop: "8px", fontSize: "11.5px", color: CF.textMuted }}>
                          <strong>H1:</strong> {inspectResult.h1} • <strong>H2 tags:</strong> {inspectResult.h2_count}
                        </div>
                      )}
                    </div>

                    {/* Technical Check Grid */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "8px" }}>
                      {(inspectResult.checks || []).map((c, i) => (
                        <div
                          key={i}
                          style={{
                            padding: "10px 12px",
                            borderRadius: "9px",
                            background: c.status === "fail" ? CF.dangerBg : c.status === "warn" ? CF.warningBg : CF.surfaceAlt,
                            border: `1px solid ${c.status === "fail" ? CF.dangerBorder : c.status === "warn" ? CF.warningBorder : CF.border}`,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                            <span style={{ fontSize: "11.5px", fontWeight: 700, color: CF.text }}>{c.label}</span>
                            <CfStatusPill
                              tone={c.status === "pass" ? "success" : c.status === "warn" ? "warning" : "danger"}
                              label={c.status.toUpperCase()}
                            />
                          </div>
                          <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "4px", wordBreak: "break-word" }}>
                            {c.detail}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={{ padding: "12px 14px", borderRadius: "10px", background: CF.surfaceAlt, border: `1px solid ${CF.border}` }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
                      <CfStatusPill tone={inspectResult.status === 200 ? "success" : "danger"} label={`HTTP ${inspectResult.status}`} />
                      <span style={{ fontFamily: CF.mono, fontSize: "12px", color: CF.text }}>{inspectResult.path}</span>
                      <span style={{ fontFamily: CF.mono, fontSize: "11.5px", color: CF.textMuted }}>
                        {inspectResult.latency_ms}ms • {(inspectResult.bytes / 1024).toFixed(1)} KB
                      </span>
                      {inspectResult.url_count > 0 && <span style={cfBadgeStyle("info")}>{inspectResult.url_count.toLocaleString()} URLs</span>}
                      {inspectResult.video_tag_count > 0 && <span style={cfBadgeStyle("success")}>{inspectResult.video_tag_count.toLocaleString()} Video Tags</span>}
                    </div>
                    <pre style={{ margin: 0, maxHeight: "220px", overflow: "auto", fontSize: "11px", fontFamily: CF.mono, color: CF.textSecondary, whiteSpace: "pre-wrap" }}>
                      {inspectResult.preview_snippet}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sitewide 12-URL Technical Crawl Audit */}
          <div style={{ ...cfStyles.card, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>
                  Sitewide Googlebot Technical Crawl Suite (12 Critical Routes)
                </div>
                <div style={{ fontSize: "12px", color: CF.textMuted }}>
                  Verifies robots.txt, all sitemap shards, WebSite/VideoObject/ProfilePage JSON-LD, VIP noindex, OG thumbnail 200s, and soft-404 protection.
                </div>
              </div>
              <button type="button" onClick={handleRunCrawlAudit} disabled={crawlAuditing} style={cfStyles.btnSecondary}>
                {crawlAuditing ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} /> : <Radar size={13} />}
                {crawlResult ? "Re-run Audit" : "Run Audit Now"}
              </button>
            </div>

            {crawlResult ? (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                  <thead>
                    <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                      <th style={{ padding: "10px 14px" }}>Check</th>
                      <th style={{ padding: "10px 10px" }}>Path</th>
                      <th style={{ padding: "10px 10px" }}>Result</th>
                      <th style={{ padding: "10px 10px" }}>HTTP / ms</th>
                      <th style={{ padding: "10px 10px" }}>Schema / Info</th>
                      <th style={{ padding: "10px 14px", textAlign: "right" }}>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(crawlResult.results || []).map((r) => (
                      <tr key={r.label} style={{ borderTop: `1px solid ${CF.border}` }}>
                        <td style={{ padding: "10px 14px", fontWeight: 600, color: CF.text }}>{r.label}</td>
                        <td style={{ padding: "10px 10px", fontFamily: CF.mono, fontSize: "11.5px", color: CF.textSecondary }}>{r.path}</td>
                        <td style={{ padding: "10px 10px" }}>
                          <CfStatusPill tone={r.passed ? "success" : "danger"} label={r.passed ? "PASS" : "FAIL"} />
                        </td>
                        <td style={{ padding: "10px 10px", fontFamily: CF.mono, fontSize: "12px", color: CF.textSecondary }}>
                          {r.status} • {r.latency_ms}ms
                        </td>
                        <td style={{ padding: "10px 10px", fontSize: "11.5px", color: r.issues?.length ? CF.danger : CF.textMuted }}>
                          {r.issues?.length
                            ? r.issues.join(" • ")
                            : r.schema_types?.length
                              ? r.schema_types.join(", ")
                              : r.url_count
                                ? `${r.url_count.toLocaleString()} entries`
                                : r.is_noindex
                                  ? "noindex enforced"
                                  : "OK"}
                        </td>
                        <td style={{ padding: "10px 14px", textAlign: "right" }}>
                          <button type="button" onClick={() => handleInspectUrl(r.path)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: "24px", textAlign: "center", color: CF.textMuted, fontSize: "13px" }}>
                Click <strong>Run Live Crawl Audit</strong> above to test all 12 core SEO endpoints live as Googlebot.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 2: PAGE & CATEGORY META EDITOR
          ======================================================== */}
      {subTab === "metadata" && (
        <div style={{ ...cfStyles.card, overflow: "hidden" }}>
          <div style={{ padding: "14px 16px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>
                Live SSR Page &amp; Category SEO Metadata Overrides
              </div>
              <div style={{ fontSize: "12px", color: CF.textMuted }}>
                Changes apply immediately to Googlebot SSR &lt;title&gt;, meta description, H1, intro copy, and robots tags.
              </div>
            </div>
            <div style={{ position: "relative", minWidth: "220px" }}>
              <Search size={13} color={CF.textMuted} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)" }} />
              <input
                type="text"
                placeholder="Filter page or category..."
                value={pageSearch}
                onChange={(e) => setPageSearch(e.target.value)}
                style={{ ...cfStyles.input, width: "100%", paddingLeft: "30px", fontSize: "12px" }}
              />
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
              <thead>
                <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                  <th style={{ padding: "10px 14px" }}>Page / Route</th>
                  <th style={{ padding: "10px 10px" }}>Title &amp; Meta Description</th>
                  <th style={{ padding: "10px 10px" }}>Lengths</th>
                  <th style={{ padding: "10px 10px" }}>Status</th>
                  <th style={{ padding: "10px 14px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredPages.map((p) => (
                  <tr key={p.key} style={{ borderTop: `1px solid ${CF.border}` }}>
                    <td style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 700, color: CF.text }}>{p.label}</div>
                      <div style={{ fontSize: "11px", fontFamily: CF.mono, color: CF.textDim }}>{p.path}</div>
                    </td>
                    <td style={{ padding: "10px 10px", maxWidth: "460px" }}>
                      <div style={{ fontWeight: 600, color: "#93c5fd", lineHeight: 1.35 }}>{p.title}</div>
                      <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "3px", lineHeight: 1.4 }}>{p.description}</div>
                    </td>
                    <td style={{ padding: "10px 10px", whiteSpace: "nowrap", fontFamily: CF.mono, fontSize: "11.5px" }}>
                      <div style={{ color: p.title_len >= 25 && p.title_len <= 70 ? CF.success : CF.warning }}>T: {p.title_len}c</div>
                      <div style={{ color: p.desc_len >= 65 && p.desc_len <= 165 ? CF.success : CF.warning }}>D: {p.desc_len}c</div>
                    </td>
                    <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                      {p.has_override ? (
                        <CfStatusPill tone="warning" label="Custom" />
                      ) : (
                        <CfStatusPill tone="neutral" label="Default" />
                      )}
                    </td>
                    <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: "6px" }}>
                        <button type="button" onClick={() => handleInspectUrl(p.path)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>
                          Inspect
                        </button>
                        <button type="button" onClick={() => setEditingPage(p)} style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11.5px" }}>
                          <Edit3 size={12} /> Edit
                        </button>
                        {p.has_override && (
                          <button type="button" onClick={() => setResetPageReview(p)} style={{ ...cfStyles.btnGhost, padding: "4px 7px" }} title="Review & reset to default">
                            <RotateCcw size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 3: VIDEO SEO WORK QUEUE, CATEGORY HEALTH & DUPES
          ======================================================== */}
      {subTab === "content" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Actionable Video SEO Queue */}
          <div style={{ ...cfStyles.card, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <button type="button" onClick={() => setQueueMode("missing_seo")} style={cfSegmentBtnStyle(queueMode === "missing_seo")}>
                  Missing SEO Desc ({summary.missing_seo_desc ?? 0})
                </button>
                <button type="button" onClick={() => setQueueMode("thin_caption")} style={cfSegmentBtnStyle(queueMode === "thin_caption")}>
                  Thin Captions &lt;12c ({summary.thin_captions ?? 0})
                </button>
              </div>
              {(summary.missing_seo_desc || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setShowBatchModal(true)}
                  style={{ ...cfStyles.btnPrimary, padding: "6px 11px", fontSize: "12px" }}
                >
                  <Wand2 size={13} />
                  Review &amp; Batch AI Enrich
                </button>
              )}
            </div>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                    <th style={{ padding: "9px 14px" }}>Video Preview</th>
                    <th style={{ padding: "9px 10px" }}>Category</th>
                    <th style={{ padding: "9px 10px" }}>Views</th>
                    <th style={{ padding: "9px 10px" }}>Caption &amp; SEO Description</th>
                    <th style={{ padding: "9px 14px", textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeQueueList.map((v) => {
                    const thumbUrl = `${APP_CONFIG.apiUrl}${v.thumbnail_url || `/og-thumb/${encodeURIComponent(v.message_id)}.jpg`}`;
                    return (
                      <tr key={v.message_id} style={{ borderTop: `1px solid ${CF.border}` }}>
                        <td style={{ padding: "9px 14px", whiteSpace: "nowrap" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <div
                              onClick={() => setPreviewVideo(v)}
                              style={{
                                position: "relative",
                                width: "70px",
                                height: "46px",
                                borderRadius: "7px",
                                overflow: "hidden",
                                background: "#09090b",
                                border: `1px solid ${CF.border}`,
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                              title="Click to watch video preview"
                            >
                              <img src={thumbUrl} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                              <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.32)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                <Play size={14} color="#fff" fill="#fff" />
                              </div>
                            </div>
                            <div>
                              <div style={{ fontFamily: CF.mono, fontWeight: 600, color: CF.text }}>/v/{v.message_id}</div>
                              <div style={{ fontSize: "11px", color: CF.textDim }}>
                                {v.uploader_username ? `@${v.uploader_username}` : "—"} • {v.duration ? `${Math.round(v.duration)}s` : "no dur"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: "9px 10px" }}>
                          <span style={cfBadgeStyle("neutral")}>{v.category}</span>
                        </td>
                        <td style={{ padding: "9px 10px", fontFamily: CF.mono, color: CF.text }}>
                          {Number(v.views || 0).toLocaleString()}
                        </td>
                        <td style={{ padding: "9px 10px", maxWidth: "380px" }}>
                          <div style={{ color: CF.text, fontWeight: 500 }}>
                            {v.caption ? v.caption.slice(0, 90) : <em style={{ color: CF.warning }}>Empty caption</em>}
                          </div>
                          <div style={{ fontSize: "11.5px", color: v.seo_description ? CF.textMuted : CF.danger, marginTop: "2px" }}>
                            {v.seo_description ? v.seo_description.slice(0, 120) : "Missing seo_description"}
                          </div>
                        </td>
                        <td style={{ padding: "9px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: "6px" }}>
                            <button
                              type="button"
                              onClick={() => setPreviewVideo(v)}
                              style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}
                            >
                              <Play size={12} /> Watch
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingVideo(v)}
                              style={{ ...cfStyles.btnSecondary, padding: "4px 9px", fontSize: "11.5px" }}
                            >
                              <Wand2 size={12} /> Draft &amp; Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInspectUrl(`/v/${encodeURIComponent(v.message_id)}`)}
                              style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}
                            >
                              Inspect
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {activeQueueList.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ padding: "24px", textAlign: "center", color: CF.success }}>
                        <CheckCircle2 size={16} style={{ verticalAlign: "middle", marginRight: "6px" }} />
                        100% clean — zero public videos in this SEO remediation queue!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Category Coverage + Duplicate Captions */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
            <div style={{ ...cfStyles.card, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px", borderBottom: `1px solid ${CF.border}`, fontSize: "13.5px", fontWeight: 700, color: CF.text }}>
                Category Indexability &amp; Metadata Coverage
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "10.5px", textTransform: "uppercase" }}>
                    <th style={{ padding: "8px 14px" }}>Category</th>
                    <th style={{ padding: "8px 10px" }}>Videos</th>
                    <th style={{ padding: "8px 10px" }}>SEO Desc</th>
                    <th style={{ padding: "8px 10px" }}>No Dur</th>
                    <th style={{ padding: "8px 14px", textAlign: "right" }}>Views</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.category} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "8px 14px", fontWeight: 600, color: CF.text }}>{c.category}</td>
                      <td style={{ padding: "8px 10px", fontFamily: CF.mono, color: CF.textSecondary }}>{c.total_videos.toLocaleString()}</td>
                      <td style={{ padding: "8px 10px", fontFamily: CF.mono, color: c.missing_seo_desc > 0 ? CF.warning : CF.success }}>
                        {c.seo_desc_pct}% ({c.missing_seo_desc} miss)
                      </td>
                      <td style={{ padding: "8px 10px", fontFamily: CF.mono, color: c.missing_duration > 50 ? CF.warning : CF.textDim }}>
                        {c.missing_duration.toLocaleString()}
                      </td>
                      <td style={{ padding: "8px 14px", textAlign: "right", fontFamily: CF.mono, color: CF.textMuted }}>
                        {c.total_views.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ ...cfStyles.card, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px", borderBottom: `1px solid ${CF.border}`, fontSize: "13.5px", fontWeight: 700, color: CF.text }}>
                Repetitive / Duplicate Caption Clusters (4+ copies)
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "10.5px", textTransform: "uppercase" }}>
                    <th style={{ padding: "8px 14px" }}>Repeated Caption</th>
                    <th style={{ padding: "8px 10px" }}>Copies</th>
                    <th style={{ padding: "8px 14px", textAlign: "right" }}>Combined Views</th>
                  </tr>
                </thead>
                <tbody>
                  {dupCaptions.map((d, i) => (
                    <tr key={i} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "8px 14px", color: CF.textSecondary }}>{d.caption_text}</td>
                      <td style={{ padding: "8px 10px", fontFamily: CF.mono, color: CF.warning, fontWeight: 700 }}>{d.copies}x</td>
                      <td style={{ padding: "8px 14px", textAlign: "right", fontFamily: CF.mono, color: CF.textMuted }}>{d.total_views.toLocaleString()}</td>
                    </tr>
                  ))}
                  {dupCaptions.length === 0 && (
                    <tr>
                      <td colSpan={3} style={{ padding: "20px", textAlign: "center", color: CF.textMuted }}>No duplicate caption clusters detected.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 4: ORGANIC TRAFFIC, LANDING PAGES & KEYWORD GAPS
          ======================================================== */}
      {subTab === "organic" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Channels + Search Engines */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px" }}>
            <div style={{ ...cfStyles.card, padding: "16px" }}>
              <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text, marginBottom: "12px" }}>
                Acquisition Channels ({windowKey})
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {(organic.channels || []).map((ch) => (
                  <div key={ch.channel}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", marginBottom: "4px" }}>
                      <span style={{ fontWeight: 600, color: CF.text }}>{ch.channel}</span>
                      <span style={{ fontFamily: CF.mono, color: CF.textSecondary }}>
                        {ch.sessions.toLocaleString()} ({ch.share_pct}%) • {formatDurationSec(ch.avg_duration_sec)}
                      </span>
                    </div>
                    <div style={{ height: "6px", borderRadius: "999px", background: CF.surfaceAlt, overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${Math.min(100, ch.share_pct)}%`,
                          height: "100%",
                          background: ch.channel === "Organic Search" ? CF.success : ch.channel === "Social" ? CF.accent : CF.info,
                        }}
                      />
                    </div>
                  </div>
                ))}
                {(!organic.channels || organic.channels.length === 0) && (
                  <div style={{ fontSize: "12px", color: CF.textMuted }}>No session traffic recorded in this window.</div>
                )}
              </div>
            </div>

            <div style={{ ...cfStyles.card, padding: "16px" }}>
              <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text, marginBottom: "12px" }}>
                Search Engine Breakdown ({windowKey})
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {(organic.engines || []).map((eng) => (
                  <div key={eng.engine} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 10px", borderRadius: "8px", background: CF.surfaceAlt, border: `1px solid ${CF.border}` }}>
                    <span style={{ fontWeight: 600, color: CF.text, fontSize: "12.5px" }}>{eng.engine}</span>
                    <span style={{ fontFamily: CF.mono, fontSize: "12px", color: CF.textSecondary }}>
                      {eng.sessions.toLocaleString()} ({eng.share_pct}%) • avg {formatDurationSec(eng.avg_duration_sec)}
                    </span>
                  </div>
                ))}
                {(!organic.engines || organic.engines.length === 0) && (
                  <div style={{ fontSize: "12px", color: CF.textMuted }}>No search engine referrer sessions recorded in {windowKey} yet.</div>
                )}
              </div>
            </div>
          </div>

          {/* Top Organic Landing Pages */}
          <div style={{ ...cfStyles.card, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: `1px solid ${CF.border}`, fontSize: "13.5px", fontWeight: 700, color: CF.text }}>
              Top Organic Search Landing Pages ({windowKey})
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                    <th style={{ padding: "9px 14px" }}>Landing Path</th>
                    <th style={{ padding: "9px 10px" }}>Organic Sessions</th>
                    <th style={{ padding: "9px 10px" }}>Avg Time</th>
                    <th style={{ padding: "9px 10px" }}>Pages / Visit</th>
                    <th style={{ padding: "9px 10px" }}>Bounce %</th>
                    <th style={{ padding: "9px 14px", textAlign: "right" }}>Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {(organic.top_landings || []).map((lp) => (
                    <tr key={lp.landing_path} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "9px 14px", fontFamily: CF.mono, color: CF.text }}>{lp.landing_path}</td>
                      <td style={{ padding: "9px 10px", fontFamily: CF.mono, fontWeight: 700, color: CF.success }}>{lp.sessions.toLocaleString()}</td>
                      <td style={{ padding: "9px 10px", fontFamily: CF.mono, color: CF.textSecondary }}>{formatDurationSec(lp.avg_duration_sec)}</td>
                      <td style={{ padding: "9px 10px", fontFamily: CF.mono, color: CF.textSecondary }}>{lp.avg_pages}</td>
                      <td style={{ padding: "9px 10px", fontFamily: CF.mono, color: lp.bounce_rate_pct >= 75 ? CF.warning : CF.textSecondary }}>{lp.bounce_rate_pct}%</td>
                      <td style={{ padding: "9px 14px", textAlign: "right" }}>
                        <button type="button" onClick={() => handleInspectUrl(lp.landing_path)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(!organic.top_landings || organic.top_landings.length === 0) && (
                    <tr>
                      <td colSpan={6} style={{ padding: "20px", textAlign: "center", color: CF.textMuted }}>No organic landing pages logged in {windowKey}.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Search Demand & Zero-Result Keyword Gaps */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px" }}>
            <div style={{ ...cfStyles.card, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px", borderBottom: `1px solid ${CF.border}`, fontSize: "13.5px", fontWeight: 700, color: CF.text }}>
                Top Searched Keywords ({windowKey})
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "10.5px", textTransform: "uppercase" }}>
                    <th style={{ padding: "8px 14px" }}>Keyword Query</th>
                    <th style={{ padding: "8px 10px" }}>Searches</th>
                    <th style={{ padding: "8px 14px", textAlign: "right" }}>Avg Results</th>
                  </tr>
                </thead>
                <tbody>
                  {(searchDemand.top_queries || []).map((q) => (
                    <tr key={q.query} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "8px 14px", fontWeight: 600, color: CF.text }}>{q.query}</td>
                      <td style={{ padding: "8px 10px", fontFamily: CF.mono, color: CF.textSecondary }}>{q.searches.toLocaleString()}</td>
                      <td style={{ padding: "8px 14px", textAlign: "right", fontFamily: CF.mono, color: q.avg_results < 2 ? CF.warning : CF.success }}>{q.avg_results}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ ...cfStyles.card, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px", borderBottom: `1px solid ${CF.border}`, fontSize: "13.5px", fontWeight: 700, color: CF.warning }}>
                Zero-Result Keyword Opportunities ({windowKey})
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "10.5px", textTransform: "uppercase" }}>
                    <th style={{ padding: "8px 14px" }}>Unmet Query (0 Results)</th>
                    <th style={{ padding: "8px 10px" }}>Searches</th>
                    <th style={{ padding: "8px 14px", textAlign: "right" }}>Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {(searchDemand.zero_result_gaps || []).map((q) => (
                    <tr key={q.query} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "8px 14px", fontWeight: 600, color: CF.text }}>{q.query}</td>
                      <td style={{ padding: "8px 10px", fontFamily: CF.mono, color: CF.warning, fontWeight: 700 }}>{q.searches.toLocaleString()}</td>
                      <td style={{ padding: "8px 14px", textAlign: "right", color: CF.textDim }}>{formatRelTime(q.last_searched_at)}</td>
                    </tr>
                  ))}
                  {(!searchDemand.zero_result_gaps || searchDemand.zero_result_gaps.length === 0) && (
                    <tr>
                      <td colSpan={3} style={{ padding: "20px", textAlign: "center", color: CF.textMuted }}>No zero-result search gaps in {windowKey}.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB 5: SITEMAPS, ROBOTS.TXT & LIVE CRAWLER BOTS
          ======================================================== */}
      {subTab === "sitemaps" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Sitemaps + Cache Controls */}
          <div style={{ ...cfStyles.card, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px", borderBottom: `1px solid ${CF.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>XML Sitemaps &amp; SSR Cache Controls</div>
                <div style={{ fontSize: "11.5px", color: CF.textMuted }}>
                  Cached: {cacheStats.sitemap_entries || 0} sitemaps • {cacheStats.feed_ssr_entries || 0} feed snapshots • {cacheStats.creator_ssr_entries || 0} creator SSRs • {cacheStats.override_entries || 0} DB overrides
                </div>
              </div>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <button type="button" onClick={() => setCacheReviewTarget("sitemaps")} disabled={clearingCache} style={{ ...cfStyles.btnSecondary, padding: "5px 9px", fontSize: "11.5px" }}>
                  Purge Sitemaps
                </button>
                <button type="button" onClick={() => setCacheReviewTarget("all")} disabled={clearingCache} style={{ ...cfStyles.btnSecondary, padding: "5px 9px", fontSize: "11.5px" }}>
                  Purge All SEO Caches
                </button>
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                <thead>
                  <tr style={{ background: CF.surfaceAlt, color: CF.textMuted, textAlign: "left", fontSize: "11px", textTransform: "uppercase" }}>
                    <th style={{ padding: "9px 14px" }}>Sitemap</th>
                    <th style={{ padding: "9px 10px" }}>Public URL</th>
                    <th style={{ padding: "9px 10px" }}>Est. URLs</th>
                    <th style={{ padding: "9px 14px", textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sitemaps.map((sm) => (
                    <tr key={sm.key} style={{ borderTop: `1px solid ${CF.border}` }}>
                      <td style={{ padding: "9px 14px", fontWeight: 600, color: CF.text }}>{sm.label}</td>
                      <td style={{ padding: "9px 10px", fontFamily: CF.mono, fontSize: "11.5px", color: CF.textSecondary }}>{sm.url}</td>
                      <td style={{ padding: "9px 10px", fontFamily: CF.mono, color: CF.text }}>
                        {sm.est_urls != null ? sm.est_urls.toLocaleString() : `${sitemaps.length - 1} shards`}
                      </td>
                      <td style={{ padding: "9px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: "6px" }}>
                          <button type="button" onClick={() => handleInspectUrl(sm.path)} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>
                            Inspect XML
                          </button>
                          <button type="button" onClick={() => copyText(sm.url, "Sitemap URL copied")} style={{ ...cfStyles.btnGhost, padding: "4px 7px" }} title="Copy URL">
                            <Copy size={12} />
                          </button>
                          <a href={sm.url} target="_blank" rel="noreferrer" style={{ ...cfStyles.btnGhost, padding: "4px 7px", textDecoration: "none" }} title="Open live XML">
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Crawler Bots + Robots.txt */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px", alignItems: "start" }}>
            <div style={{ ...cfStyles.card, padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <div>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>Live Search &amp; Social Bot Traffic</div>
                  <div style={{ fontSize: "11.5px", color: CF.textMuted }}>
                    Since {formatRelTime(botTelemetry.started_at)} • {Number(botTelemetry.total_hits || 0).toLocaleString()} hits
                  </div>
                </div>
                <button type="button" onClick={handleResetBotCounters} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>
                  Reset
                </button>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {Object.entries(botTelemetry.by_bot || {})
                  .sort((a, b) => b[1] - a[1])
                  .map(([botName, hits]) => (
                    <span key={botName} style={{ ...cfBadgeStyle("info"), fontFamily: CF.mono }}>
                      {botName}: {hits}
                    </span>
                  ))}
                {Object.keys(botTelemetry.by_bot || {}).length === 0 && (
                  <span style={{ fontSize: "12px", color: CF.textMuted }}>Waiting for incoming search engine / link-preview bot hits...</span>
                )}
              </div>

              <div style={{ maxHeight: "280px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
                {(botTelemetry.recent || []).slice(0, 30).map((hit, i) => (
                  <div
                    key={`${hit.at}-${i}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "7px 10px",
                      borderRadius: "8px",
                      background: CF.surfaceAlt,
                      border: `1px solid ${CF.border}`,
                      fontSize: "11.5px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0, flex: 1 }}>
                      <CfStatusPill
                        tone={hit.status >= 500 ? "danger" : hit.status >= 400 ? "warning" : "success"}
                        label={String(hit.status)}
                      />
                      <span style={{ fontWeight: 600, color: CF.text, whiteSpace: "nowrap" }}>{hit.bot}</span>
                      <span style={{ fontFamily: CF.mono, color: CF.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {hit.path}
                      </span>
                    </div>
                    <span style={{ fontFamily: CF.mono, color: CF.textDim, whiteSpace: "nowrap" }}>
                      {hit.latency_ms}ms • {formatRelTime(hit.at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ ...cfStyles.card, padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ fontSize: "14px", fontWeight: 700, color: CF.text }}>Active robots.txt Rules</div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button type="button" onClick={() => copyText(data?.robots_txt, "robots.txt copied")} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px" }}>
                    <Copy size={12} /> Copy
                  </button>
                  <a href={`${publicOrigin}/robots.txt`} target="_blank" rel="noreferrer" style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11.5px", textDecoration: "none" }}>
                    <ExternalLink size={12} /> Open
                  </a>
                </div>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "12px",
                  borderRadius: "9px",
                  background: CF.surfaceAlt,
                  border: `1px solid ${CF.border}`,
                  fontFamily: CF.mono,
                  fontSize: "11.5px",
                  color: CF.textSecondary,
                  maxHeight: "340px",
                  overflow: "auto",
                  lineHeight: 1.5,
                }}
              >
                {data?.robots_txt || ""}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showBatchModal && (
        <BatchSeoEnrichModal
          candidates={workQueue.missing_seo_videos || []}
          publicOrigin={publicOrigin}
          onClose={() => setShowBatchModal(false)}
          onSaved={() => fetchOverview({ silent: true, forceRefresh: true })}
          onPreviewVideo={(vid) => setPreviewVideo(vid)}
        />
      )}
      {previewVideo && (
        <VideoQuickPreviewModal
          video={previewVideo}
          publicOrigin={publicOrigin}
          onClose={() => setPreviewVideo(null)}
          onEditSeo={(vid) => setEditingVideo(vid)}
        />
      )}
      {editingPage && (
        <PageMetaEditModal
          page={editingPage}
          publicOrigin={publicOrigin}
          onClose={() => setEditingPage(null)}
          onSaved={() => fetchOverview({ silent: true, forceRefresh: true })}
        />
      )}
      {editingVideo && (
        <VideoSeoEditModal
          video={editingVideo}
          onClose={() => setEditingVideo(null)}
          onSaved={() => fetchOverview({ silent: true, forceRefresh: true })}
          onPreviewVideo={(vid) => setPreviewVideo(vid)}
        />
      )}
      {cacheReviewTarget && (
        <AdminActionReviewModal
          title="Review & Purge SEO / Sitemap Caches"
          subtitle="Select which in-memory SSR and XML sitemap caches to rebuild on the next crawler hit."
          tone="info"
          impactSummary="Purging caches is safe and causes zero downtime; affected sitemaps or SSR snapshots regenerate cleanly from PostgreSQL on the next request."
          metrics={[
            { label: "Sitemap Shards", value: String(cacheStats.sitemap_entries || 0) },
            { label: "Feed SSR", value: String(cacheStats.feed_ssr_entries || 0) },
            { label: "Creator SSR", value: String(cacheStats.creator_ssr_entries || 0) },
            { label: "DB Overrides", value: String(cacheStats.override_entries || 0) },
          ]}
          items={(cacheStats.sitemap_keys || []).map((k) => ({
            id: k,
            title: `Cached Sitemap Key: ${k}`,
            subtitle: "1h singleflight XML cache",
            badge: "Cached",
            badgeTone: "info",
          }))}
          confirmLabel={`Purge (${cacheReviewTarget})`}
          busy={clearingCache}
          onClose={() => setCacheReviewTarget(null)}
          onConfirm={() => handleExecuteClearCache(cacheReviewTarget)}
        >
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {[
              { id: "all", label: "All Caches" },
              { id: "sitemaps", label: "Sitemaps Only" },
              { id: "feed", label: "Feed SSR Only" },
              { id: "creators", label: "Creator SSR Only" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCacheReviewTarget(opt.id)}
                style={cfSegmentBtnStyle(cacheReviewTarget === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </AdminActionReviewModal>
      )}
      {resetPageReview && (
        <AdminActionReviewModal
          title={`Revert ${resetPageReview.label} to Default SEO Tags?`}
          subtitle={`${publicOrigin}${resetPageReview.path}`}
          tone="warning"
          impactSummary="Removes the custom database override from seo_meta_overrides and immediately restores canonical defaults on Googlebot SSR."
          items={[
            {
              id: "title",
              title: "Meta Title",
              diffFrom: resetPageReview.title,
              diffTo: "Canonical Default Title",
            },
            {
              id: "desc",
              title: "Meta Description",
              diffFrom: resetPageReview.description,
              diffTo: "Canonical Default Description",
            },
            {
              id: "robots",
              title: "Robots Directive",
              diffFrom: resetPageReview.robots,
              diffTo: "index, follow, max-image-preview:large, max-video-preview:-1",
            },
          ]}
          confirmLabel="Revert to Default"
          busy={resettingPage}
          onClose={() => setResetPageReview(null)}
          onConfirm={() => handleExecuteResetPageMeta(resetPageReview)}
        />
      )}
    </div>
  );
}
