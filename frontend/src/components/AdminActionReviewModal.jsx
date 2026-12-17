import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  ExternalLink,
  Info,
  Loader2,
  Search,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import { useScrollLock } from "../utils/scrollLock";
import { CF, CfStatusPill, cfBadgeStyle, cfStyles } from "./adminTheme";

/**
 * Reusable Decision-Review Modal for AdminDashboard operational & batch actions.
 * Shows full affected records, before->after diffs, thumbnails/links, and optional
 * checkbox selection so admins never have to confirm blindly.
 */
export default function AdminActionReviewModal({
  title,
  subtitle = "",
  tone = "warning", // info | warning | danger
  impactSummary = "",
  metrics = [],
  items = [],
  selectable = false,
  searchable = true,
  confirmLabel = "Confirm & Apply",
  cancelLabel = "Cancel",
  busy = false,
  onClose,
  onConfirm,
  children = null,
}) {
  useScrollLock(true);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState(() =>
    items.filter((it) => it.checked !== false).map((it) => it.id)
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        String(it.title || "").toLowerCase().includes(q) ||
        String(it.subtitle || "").toLowerCase().includes(q) ||
        String(it.detail || "").toLowerCase().includes(q) ||
        String(it.diffFrom || "").toLowerCase().includes(q) ||
        String(it.diffTo || "").toLowerCase().includes(q)
    );
  }, [items, search]);

  const toggleOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllFiltered = () => {
    const merged = new Set(selectedIds);
    filteredItems.forEach((it) => merged.add(it.id));
    setSelectedIds(Array.from(merged));
  };

  const clearSelection = () => {
    const filteredIds = new Set(filteredItems.map((it) => it.id));
    setSelectedIds((prev) => prev.filter((id) => !filteredIds.has(id)));
  };

  const isDanger = tone === "danger";
  const isWarn = tone === "warning";
  const bannerBg = isDanger ? CF.dangerBg : isWarn ? CF.warningBg : CF.infoBg;
  const bannerBd = isDanger ? CF.dangerBorder : isWarn ? CF.warningBorder : CF.infoBorder;
  const bannerCol = isDanger ? CF.danger : isWarn ? CF.warning : CF.info;

  const canConfirm = !busy && (!selectable || selectedIds.length > 0);

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100020,
        background: "rgba(0,0,0,0.74)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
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
          boxShadow: "0 24px 70px rgba(0,0,0,0.68)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: `1px solid ${CF.border}`,
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {isDanger ? (
                <ShieldAlert size={17} color={CF.danger} />
              ) : isWarn ? (
                <AlertTriangle size={17} color={CF.warning} />
              ) : (
                <Info size={17} color={CF.info} />
              )}
              <span style={{ fontSize: "15.5px", fontWeight: 700, color: CF.text }}>{title}</span>
            </div>
            {subtitle && (
              <div style={{ fontSize: "12px", color: CF.textMuted, marginTop: "4px", lineHeight: 1.45 }}>
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            style={{
              ...cfStyles.btnGhost,
              width: "34px",
              height: "34px",
              padding: 0,
              justifyContent: "center",
              flexShrink: 0,
            }}
            aria-label="Close review modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "16px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "14px" }}>
          {impactSummary && (
            <div
              style={{
                padding: "10px 13px",
                borderRadius: "10px",
                background: bannerBg,
                border: `1px solid ${bannerBd}`,
                color: bannerCol,
                fontSize: "12.5px",
                lineHeight: 1.45,
              }}
            >
              {impactSummary}
            </div>
          )}

          {metrics.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "8px" }}>
              {metrics.map((m, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: "9px 11px",
                    borderRadius: "9px",
                    background: CF.surfaceAlt,
                    border: `1px solid ${CF.border}`,
                  }}
                >
                  <div style={{ fontSize: "10.5px", color: CF.textMuted, textTransform: "uppercase" }}>{m.label}</div>
                  <div
                    style={{
                      fontSize: "14px",
                      fontWeight: 700,
                      fontFamily: CF.mono,
                      marginTop: "2px",
                      color:
                        m.tone === "danger"
                          ? CF.danger
                          : m.tone === "warning"
                            ? CF.warning
                            : m.tone === "success"
                              ? CF.success
                              : CF.text,
                    }}
                  >
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {children}

          {items.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ fontSize: "12px", fontWeight: 700, color: CF.text }}>
                  Affected Items ({filteredItems.length}
                  {items.length !== filteredItems.length ? ` of ${items.length}` : ""})
                  {selectable && (
                    <span style={{ color: CF.accent, marginLeft: "6px" }}>
                      • {selectedIds.length} selected
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  {selectable && (
                    <>
                      <button type="button" onClick={selectAllFiltered} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11px" }}>
                        Select All
                      </button>
                      <button type="button" onClick={clearSelection} style={{ ...cfStyles.btnGhost, padding: "4px 8px", fontSize: "11px" }}>
                        Clear
                      </button>
                    </>
                  )}
                  {searchable && items.length > 5 && (
                    <div style={{ position: "relative", minWidth: "180px" }}>
                      <Search size={12} color={CF.textMuted} style={{ position: "absolute", left: "9px", top: "50%", transform: "translateY(-50%)" }} />
                      <input
                        type="text"
                        placeholder="Filter items..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        style={{ ...cfStyles.input, padding: "4px 8px 4px 26px", fontSize: "11.5px", width: "100%" }}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div
                style={{
                  maxHeight: "320px",
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: "7px",
                  paddingRight: "2px",
                }}
              >
                {filteredItems.map((it) => {
                  const isChecked = !selectable || selectedSet.has(it.id);
                  return (
                    <div
                      key={it.id}
                      onClick={selectable ? () => toggleOne(it.id) : undefined}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "10px",
                        padding: "9px 11px",
                        borderRadius: "9px",
                        background: isChecked ? CF.surfaceAlt : "rgba(255,255,255,0.015)",
                        border: `1px solid ${isChecked && selectable ? CF.borderStrong : CF.border}`,
                        opacity: isChecked ? 1 : 0.55,
                        cursor: selectable ? "pointer" : "default",
                      }}
                    >
                      {selectable && (
                        <div style={{ marginTop: "2px", color: isChecked ? CF.accent : CF.textDim, flexShrink: 0 }}>
                          {isChecked ? <CheckSquare size={15} /> : <Square size={15} />}
                        </div>
                      )}

                      {it.thumbUrl && (
                        <img
                          src={it.thumbUrl}
                          alt=""
                          style={{
                            width: "54px",
                            height: "42px",
                            objectFit: "cover",
                            borderRadius: "6px",
                            background: "#09090b",
                            flexShrink: 0,
                          }}
                        />
                      )}

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "12.5px", fontWeight: 600, color: CF.text, wordBreak: "break-word" }}>
                            {it.title}
                          </span>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            {it.badge && (
                              <CfStatusPill tone={it.badgeTone || "neutral"} label={it.badge} />
                            )}
                            {it.linkUrl && (
                              <a
                                href={it.linkUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                style={{ color: CF.textMuted, display: "inline-flex" }}
                                title="Open in new tab"
                              >
                                <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                        </div>

                        {it.subtitle && (
                          <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono, marginTop: "2px" }}>
                            {it.subtitle}
                          </div>
                        )}

                        {it.detail && (
                          <div style={{ fontSize: "11.5px", color: CF.textSecondary, marginTop: "4px", lineHeight: 1.4 }}>
                            {it.detail}
                          </div>
                        )}

                        {(it.diffFrom !== undefined || it.diffTo !== undefined) && (
                          <div
                            style={{
                              marginTop: "6px",
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              flexWrap: "wrap",
                              fontSize: "11.5px",
                              fontFamily: CF.mono,
                            }}
                          >
                            <span style={{ ...cfBadgeStyle("danger"), textDecoration: "line-through" }}>
                              {it.diffFrom || "(empty)"}
                            </span>
                            <ArrowRight size={12} color={CF.textMuted} />
                            <span style={cfBadgeStyle("success")}>
                              {it.diffTo || "(default)"}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {filteredItems.length === 0 && (
                  <div style={{ padding: "16px", textAlign: "center", fontSize: "12px", color: CF.textMuted }}>
                    No items match your filter.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "12px 20px",
            borderTop: `1px solid ${CF.border}`,
            background: CF.surfaceAlt,
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: "10px",
          }}
        >
          <button type="button" onClick={onClose} disabled={busy} style={cfStyles.btnSecondary}>
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onConfirm?.(selectedIds)}
            disabled={!canConfirm}
            style={{
              ...(isDanger ? cfStyles.btnDanger : cfStyles.btnPrimary),
              opacity: canConfirm ? 1 : 0.5,
            }}
          >
            {busy && <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />}
            {selectable ? `${confirmLabel} (${selectedIds.length})` : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
