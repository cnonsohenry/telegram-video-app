import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileCode2,
  Printer,
  Shield,
  Check,
  Database,
  Layers,
  Loader2,
  Filter,
  Calendar
} from "lucide-react";
import { CF, cfStyles, cfBadgeStyle } from "./adminTheme";
import {
  EXPORT_DATASETS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_TIME_RANGE_OPTIONS,
  filterRowsByTimeRange,
  formatIsoDateInput,
  inferInitialTimeRange,
  resolveClientTimeBounds,
  runClientViewExport,
  runServerDatasetExport
} from "../utils/adminExport";
import { showToast } from "../utils/toast";

const FORMAT_ICONS = {
  xlsx: FileSpreadsheet,
  csv: FileText,
  json: FileCode2,
  ndjson: FileCode2,
  tsv: FileText,
  html: FileText,
  print_pdf: Printer
};

export default function AdminExportModal({
  open,
  onClose,
  initialDataset = "overview",
  context = {},
  onExportComplete
}) {
  const [dataset, setDataset] = useState(initialDataset || "overview");
  const [format, setFormat] = useState("xlsx");
  const [scope, setScope] = useState("server"); // "server" | "view"
  const [maskPii, setMaskPii] = useState(false);
  const [rowLimit, setRowLimit] = useState(10000);
  const [selectedCols, setSelectedCols] = useState([]);
  const [timeRange, setTimeRange] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [exporting, setExporting] = useState(false);
  const openSessionRef = useRef({ wasOpen: false, dataset: null });

  const activeMeta = EXPORT_DATASETS[dataset] || EXPORT_DATASETS.overview;
  const isInitialDataset = dataset === initialDataset;
  const viewRows = useMemo(
    () => (isInitialDataset && Array.isArray(context.currentViewRows) ? context.currentViewRows : []),
    [isInitialDataset, context.currentViewRows]
  );
  const hasViewRows = viewRows.length > 0 && !activeMeta.multiSheet;

  useEffect(() => {
    if (!open) {
      openSessionRef.current = { wasOpen: false, dataset: null };
      return;
    }
    const nextDataset = initialDataset || "overview";
    const isFreshSession = !openSessionRef.current.wasOpen || openSessionRef.current.dataset !== nextDataset;
    if (!isFreshSession) return;
    openSessionRef.current = { wasOpen: true, dataset: nextDataset };

    setDataset(nextDataset);
    const meta = EXPORT_DATASETS[nextDataset];
    setSelectedCols((meta?.columns || []).map(c => c.key));
    setScope("server");
    setFormat(nextDataset === "all_workspaces" || nextDataset === "overview" || nextDataset === "search" ? "xlsx" : "csv");
    const initRange = inferInitialTimeRange(context.filters || {});
    setTimeRange(initRange.timeRange);
    setStartDate(initRange.startDate);
    setEndDate(initRange.endDate);
  }, [open, initialDataset, context.filters]);

  useEffect(() => {
    const meta = EXPORT_DATASETS[dataset];
    setSelectedCols((meta?.columns || []).map(c => c.key));
    if (dataset !== initialDataset) {
      setScope("server");
    }
  }, [dataset, initialDataset]);

  const timeBounds = useMemo(
    () => resolveClientTimeBounds({ timeRange, startDate, endDate }),
    [timeRange, startDate, endDate]
  );
  const filteredViewRows = useMemo(
    () => filterRowsByTimeRange(viewRows, dataset, { timeRange, startDate, endDate }),
    [viewRows, dataset, timeRange, startDate, endDate]
  );

  const effectiveScope = !hasViewRows || format === "xlsx" ? "server" : scope;
  const filterTags = useMemo(() => {
    const tags = [];
    if (timeBounds.isBounded) {
      tags.push(`period: ${timeBounds.label}`);
    }
    if (isInitialDataset && context.filters) {
      for (const [k, v] of Object.entries(context.filters)) {
        if (v !== null && v !== undefined && v !== "" && v !== "all" && !["subSection", "timeframe", "timeRange", "startDate", "endDate"].includes(k)) {
          tags.push(`${k}: ${v}`);
        }
      }
    }
    return tags;
  }, [isInitialDataset, context.filters, timeBounds.isBounded, timeBounds.label]);

  if (!open) return null;

  const todayIso = formatIsoDateInput(new Date());

  const applyCustomQuickRange = (presetType) => {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    setTimeRange("custom");
    if (presetType === "this_month") {
      setStartDate(formatIsoDateInput(new Date(Date.UTC(y, m, 1))));
      setEndDate(todayIso);
    } else if (presetType === "last_month") {
      const prevStart = new Date(Date.UTC(y, m - 1, 1));
      const prevEnd = new Date(Date.UTC(y, m, 0));
      setStartDate(formatIsoDateInput(prevStart));
      setEndDate(formatIsoDateInput(prevEnd));
    } else if (presetType === "ytd") {
      setStartDate(`${y}-01-01`);
      setEndDate(todayIso);
    }
  };

  const toggleColumn = (key) => {
    setSelectedCols(prev => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev;
        return prev.filter(k => k !== key);
      }
      return [...prev, key];
    });
  };

  const selectAllColumns = () => {
    setSelectedCols((activeMeta.columns || []).map(c => c.key));
  };

  const selectCoreColumns = () => {
    const core = (activeMeta.columns || []).filter(c => c.core).map(c => c.key);
    setSelectedCols(core.length > 0 ? core : (activeMeta.columns || []).map(c => c.key));
  };

  const handleRunExport = async () => {
    if (!timeBounds.isValid) {
      showToast(timeBounds.error || "Please choose a valid custom date range", "error");
      return;
    }
    setExporting(true);
    try {
      let result;
      if (effectiveScope === "view" && hasViewRows) {
        const chosenCols = (activeMeta.columns || []).filter(c => selectedCols.includes(c.key));
        result = runClientViewExport({
          dataset,
          format,
          columns: chosenCols,
          rows: viewRows,
          maskPii,
          adminUsername: context.adminUsername || "admin",
          timeRange,
          startDate,
          endDate
        });
      } else {
        result = await runServerDatasetExport({
          dataset,
          format,
          selectedColumnKeys: activeMeta.columns?.length > 0 ? selectedCols : null,
          maskPii,
          filters: isInitialDataset ? (context.filters || {}) : {},
          sortConfig: isInitialDataset ? context.sortConfig : null,
          limit: rowLimit,
          timeRange,
          startDate,
          endDate
        });
      }

      const countText = result.rowCount !== null && result.rowCount !== undefined
        ? `${Number(result.rowCount).toLocaleString()} rows`
        : "ready";
      showToast(`Exported ${activeMeta.shortLabel} (${countText})`, "success");
      if (onExportComplete) {
        onExportComplete({
          dataset,
          label: activeMeta.shortLabel,
          format: result.format,
          rowCount: result.rowCount,
          timeRange: timeBounds.label,
          filename: result.filename,
          exportedAt: new Date().toISOString()
        });
      }
      onClose();
    } catch (err) {
      showToast(err.message || "Export failed", "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      style={{ ...cfStyles.modalOverlay, zIndex: 1000020 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) onClose();
      }}
    >
      <div
        style={{
          ...cfStyles.modalBox,
          maxWidth: "700px",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          padding: 0,
          overflow: "hidden"
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 22px",
            borderBottom: `1px solid ${CF.borderSubtle}`,
            background: "rgba(255, 255, 255, 0.025)"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "10px",
                background: CF.accentBg,
                border: `1px solid ${CF.accentBorder}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center"
              }}
            >
              <FileDown size={16} color={CF.accent} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                Enterprise Data Export Suite
              </h2>
              <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
                Formula-safe multi-format export with active filter scoping & PII governance.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            style={{ ...cfStyles.iconBtn, width: "28px", height: "28px" }}
            aria-label="Close export modal"
          >
            <X size={15} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "18px 20px", display: "flex", flexDirection: "column", gap: "18px" }}>
          {/* 1. Dataset Selection */}
          <div>
            <div style={sectionLabelStyle}>
              <Database size={12} color={CF.accent} /> 1. Target Dataset & Workspace
            </div>
            <select
              value={dataset}
              onChange={(e) => setDataset(e.target.value)}
              disabled={exporting || context.lockDataset}
              style={{ ...cfStyles.input, cursor: context.lockDataset ? "default" : "pointer", fontWeight: "600" }}
            >
              {Object.values(EXPORT_DATASETS).map((ds) => {
                if (ds.id === "creator_notes" && initialDataset !== "creator_notes") return null;
                if (ds.id === "search" && initialDataset !== "search") return null;
                return (
                  <option key={ds.id} value={ds.id}>
                    {ds.label} {ds.id === initialDataset ? "(Active Context)" : ""}
                  </option>
                );
              })}
            </select>
            <div style={{ marginTop: "6px", fontSize: "12px", color: CF.textSecondary }}>
              {activeMeta.description}
            </div>
          </div>

          {/* 2. Time Range & Period Filter */}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
              <div style={{ ...sectionLabelStyle, marginBottom: 0 }}>
                <Calendar size={12} color={CF.accent} /> 2. Time Range ({activeMeta.dateLabel || "Created At"})
              </div>
              <span style={{ fontSize: "11px", fontFamily: CF.mono, color: timeBounds.isValid ? (timeBounds.isBounded ? CF.accent : CF.textMuted) : CF.danger }}>
                {timeBounds.label}
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: "6px" }}>
              {EXPORT_TIME_RANGE_OPTIONS.map((opt) => {
                const active = timeRange === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={exporting}
                    onClick={() => {
                      setTimeRange(opt.id);
                      if (opt.id === "custom" && !startDate && !endDate) {
                        setStartDate(formatIsoDateInput(Date.now() - 29 * 86400000));
                        setEndDate(todayIso);
                      }
                    }}
                    style={{
                      ...scopeBtnStyle(active),
                      padding: "8px 11px",
                      transition: `all 0.18s ${CF.ease}`
                    }}
                  >
                    <span style={{ fontSize: "12px", fontWeight: "600" }}>{opt.label}</span>
                    <span style={{ fontSize: "10px", opacity: 0.78, color: active ? CF.textSecondary : CF.textMuted }}>{opt.hint}</span>
                  </button>
                );
              })}
            </div>

            {timeRange === "custom" && (
              <div
                style={{
                  marginTop: "10px",
                  padding: "14px",
                  borderRadius: "14px",
                  background: CF.bgCanvas,
                  border: `1px solid ${timeBounds.isValid ? CF.accentBorder : CF.dangerBorder}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px"
                }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "10px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "10.5px", fontWeight: "600", color: CF.textSecondary, marginBottom: "4px", textTransform: "uppercase" }}>
                      Start Date (UTC)
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      max={endDate || todayIso}
                      disabled={exporting}
                      onChange={(e) => setStartDate(e.target.value)}
                      style={{ ...cfStyles.input, colorScheme: "dark", fontFamily: CF.mono, fontSize: "12px" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "10.5px", fontWeight: "600", color: CF.textSecondary, marginBottom: "4px", textTransform: "uppercase" }}>
                      End Date (UTC)
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      min={startDate || undefined}
                      max={todayIso}
                      disabled={exporting}
                      onChange={(e) => setEndDate(e.target.value)}
                      style={{ ...cfStyles.input, colorScheme: "dark", fontFamily: CF.mono, fontSize: "12px" }}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "10.5px", color: CF.textMuted }}>Quick jump:</span>
                    <button type="button" onClick={() => applyCustomQuickRange("this_month")} style={miniPresetBtnStyle}>
                      This Month
                    </button>
                    <button type="button" onClick={() => applyCustomQuickRange("last_month")} style={miniPresetBtnStyle}>
                      Last Month
                    </button>
                    <button type="button" onClick={() => applyCustomQuickRange("ytd")} style={miniPresetBtnStyle}>
                      Year to Date
                    </button>
                  </div>
                  {!timeBounds.isValid && (
                    <span style={{ fontSize: "11px", color: CF.danger, fontWeight: "600" }}>
                      {timeBounds.error}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 3. Scope & Row Cap */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
            <div>
              <div style={sectionLabelStyle}>
                <Layers size={12} color={CF.accent} /> 3. Record Scope
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => setScope("server")}
                  style={{
                    ...scopeBtnStyle(effectiveScope === "server"),
                    flex: 1
                  }}
                >
                  <span>Full Dataset</span>
                  <span style={{ fontSize: "10px", opacity: 0.8 }}>
                    {isInitialDataset && !timeBounds.isBounded && context.totalMatchingCount !== undefined
                      ? `${Number(context.totalMatchingCount).toLocaleString()} total`
                      : "Server Query"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => hasViewRows && format !== "xlsx" && setScope("view")}
                  disabled={!hasViewRows || format === "xlsx"}
                  title={format === "xlsx" ? "Excel (.xlsx) builds cleanly from Server Query" : !hasViewRows ? "Available when rows are loaded in table view" : "Export only visible page rows matching period"}
                  style={{
                    ...scopeBtnStyle(effectiveScope === "view"),
                    flex: 1,
                    opacity: !hasViewRows || format === "xlsx" ? 0.45 : 1,
                    cursor: !hasViewRows || format === "xlsx" ? "not-allowed" : "pointer"
                  }}
                >
                  <span>Current View</span>
                  <span style={{ fontSize: "10px", opacity: 0.8 }}>
                    {hasViewRows ? `${filteredViewRows.length}${timeBounds.isBounded ? " in range" : " loaded"}` : "N/A"}
                  </span>
                </button>
              </div>
            </div>

            <div>
              <div style={sectionLabelStyle}>Server Row Cap</div>
              <select
                value={rowLimit}
                onChange={(e) => setRowLimit(Number(e.target.value))}
                disabled={effectiveScope === "view" || exporting}
                style={{ ...cfStyles.input, opacity: effectiveScope === "view" ? 0.5 : 1 }}
              >
                <option value={1000}>Up to 1,000 rows (Fast)</option>
                <option value={5000}>Up to 5,000 rows</option>
                <option value={10000}>Up to 10,000 rows (Standard)</option>
                <option value={25000}>Up to 25,000 rows (Max Audit)</option>
              </select>
            </div>
          </div>

          {/* Active Filters Banner */}
          {filterTags.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
                padding: "10px 14px",
                borderRadius: "12px",
                background: CF.bgElevated,
                border: `1px solid ${CF.borderSubtle}`
              }}
            >
              <span style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "600", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                <Filter size={11} color={CF.accent} /> Active Scope & Filters:
              </span>
              {filterTags.map(tag => (
                <span key={tag} style={{ ...cfBadgeStyle("accent"), fontFamily: CF.mono, fontSize: "10.5px" }}>
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* 4. Format Selector */}
          <div>
            <div style={sectionLabelStyle}>4. Output Format</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "8px" }}>
              {EXPORT_FORMAT_OPTIONS.map((opt) => {
                const IconComp = FORMAT_ICONS[opt.id] || FileText;
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    disabled={exporting}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: "3px",
                      padding: "10px 12px",
                      borderRadius: "12px",
                      background: active ? CF.accentBg : CF.bgElevated,
                      border: `1px solid ${active ? CF.accentBorder : CF.borderSubtle}`,
                      color: active ? CF.textPrimary : CF.textSecondary,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: `all 0.18s ${CF.ease}`
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: "600", color: active ? CF.accent : CF.textPrimary }}>
                        <IconComp size={13} /> {opt.label}
                      </span>
                      <span style={{ fontSize: "10px", fontFamily: CF.mono, color: active ? CF.accent : CF.textMuted }}>
                        {opt.ext}
                      </span>
                    </div>
                    <span style={{ fontSize: "10.5px", color: CF.textMuted }}>{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Column Selection (for single-table datasets) */}
          {Array.isArray(activeMeta.columns) && activeMeta.columns.length > 0 && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
                <div style={{ ...sectionLabelStyle, marginBottom: 0 }}>
                  5. Field Selection ({selectedCols.length}/{activeMeta.columns.length} columns)
                </div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button type="button" onClick={selectCoreColumns} style={miniPresetBtnStyle}>
                    Core Fields
                  </button>
                  <button type="button" onClick={selectAllColumns} style={miniPresetBtnStyle}>
                    Select All
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "6px",
                  padding: "12px",
                  borderRadius: "14px",
                  background: CF.bgCanvas,
                  border: `1px solid ${CF.borderSubtle}`,
                  maxHeight: "155px",
                  overflowY: "auto"
                }}
              >
                {activeMeta.columns.map((col) => {
                  const included = selectedCols.includes(col.key);
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => toggleColumn(col.key)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "5px 11px",
                        borderRadius: "9999px",
                        border: `1px solid ${included ? CF.accentBorder : CF.borderSubtle}`,
                        background: included ? CF.accentBg : CF.bgElevated,
                        color: included ? CF.textPrimary : CF.textMuted,
                        fontSize: "11.5px",
                        fontWeight: included ? "600" : "500",
                        cursor: "pointer",
                        transition: `all 0.16s ${CF.ease}`
                      }}
                    >
                      {included && <Check size={11} color={CF.accent} />}
                      <span>{col.label}</span>
                      {col.pii && (
                        <span style={{ fontSize: "9px", padding: "1px 5px", borderRadius: "9999px", background: CF.warningBg, color: CF.warning, fontFamily: CF.mono }}>
                          PII
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. Privacy & Governance Control */}
          <label
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              padding: "12px 16px",
              borderRadius: "14px",
              background: maskPii ? CF.warningBg : CF.bgElevated,
              border: `1px solid ${maskPii ? CF.warningBorder : CF.borderSubtle}`,
              cursor: "pointer"
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Shield size={16} color={maskPii ? CF.warning : CF.textSecondary} />
              <div>
                <div style={{ fontSize: "12.5px", fontWeight: "600", color: CF.textPrimary }}>
                  Redact Sensitive PII (Emails, IPs & Sender Names)
                </div>
                <div style={{ fontSize: "11px", color: CF.textMuted }}>
                  Masks values as e.g. al***@domain.com and 102.89.*.* before download for external sharing.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={maskPii}
              onChange={(e) => setMaskPii(e.target.checked)}
              style={{ width: "16px", height: "16px", accentColor: CF.accent, cursor: "pointer" }}
            />
          </label>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "14px 20px",
            borderTop: `1px solid ${CF.borderSubtle}`,
            background: CF.bgSurface,
            gap: "12px",
            flexWrap: "wrap"
          }}
        >
          <div style={{ fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
            Target: <strong style={{ color: CF.textPrimary }}>{activeMeta.shortLabel}</strong> • {timeBounds.label} • {format.toUpperCase()}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              onClick={onClose}
              disabled={exporting}
              style={cfStyles.btnSecondary}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleRunExport}
              disabled={exporting || !timeBounds.isValid}
              style={{ ...cfStyles.btnPrimary, minWidth: "155px", opacity: exporting || !timeBounds.isValid ? 0.6 : 1 }}
            >
              {exporting ? (
                <>
                  <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <FileDown size={14} />
                  <span>{format === "print_pdf" ? "Prepare Print / PDF" : `Download ${format.toUpperCase()}`}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const sectionLabelStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "11px",
  fontWeight: "600",
  color: CF.textSecondary,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
  marginBottom: "8px"
};

const scopeBtnStyle = (active) => ({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "2px",
  padding: "8px 12px",
  borderRadius: "12px",
  border: `1px solid ${active ? CF.accentBorder : CF.borderSubtle}`,
  background: active ? CF.accentBg : CF.bgElevated,
  color: active ? CF.accent : CF.textSecondary,
  fontSize: "12px",
  fontWeight: "600",
  cursor: "pointer",
  transition: `all 0.18s ${CF.ease}`
});

const miniPresetBtnStyle = {
  background: CF.bgElevated,
  border: `1px solid ${CF.borderSubtle}`,
  color: CF.textSecondary,
  padding: "4px 10px",
  borderRadius: "9999px",
  fontSize: "11px",
  fontWeight: "600",
  cursor: "pointer",
  transition: `all 0.16s ${CF.ease}`
};
