import React, { useState, useEffect, useMemo } from "react";
import { 
  Download, Search, RefreshCw, X, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Globe, Laptop, Smartphone, Tablet, FileDown, ExternalLink, Copy, Check, Filter,
  Calendar, Layers, ShieldCheck, Sparkles, TrendingUp, Users, Clock, Video, Eye
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import { CF, cfStyles, cfBadgeStyle, CfStatusPill, cfCategoryBadgeStyle } from "./adminTheme";

export default function AdminDownloadsTab({ overviewStats }) {
  const [downloads, setDownloads] = useState([]);
  const [stats, setStats] = useState(null);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [timeframeFilter, setTimeframeFilter] = useState("all");
  const [deviceFilter, setDeviceFilter] = useState("all");
  const [page, setPage] = useState(1);

  // Detail Modal & Copy State
  const [selectedItem, setSelectedItem] = useState(null);
  const [copiedIp, setCopiedIp] = useState(null);

  // Fetch download intelligence
  const fetchDownloads = async () => {
    setLoading(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
      const searchParam = searchTerm.trim() ? `&search=${encodeURIComponent(searchTerm.trim())}` : "";
      const catParam = categoryFilter !== "all" ? `&category=${encodeURIComponent(categoryFilter)}` : "";
      const tfParam = timeframeFilter !== "all" ? `&timeframe=${encodeURIComponent(timeframeFilter)}` : "";
      const devParam = deviceFilter !== "all" ? `&device=${encodeURIComponent(deviceFilter)}` : "";

      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/admin/downloads?page=${page}&limit=25${searchParam}${catParam}${tfParam}${devParam}`,
        { headers }
      );

      if (!res.ok) {
        throw new Error("Failed to load video download audit data");
      }

      const data = await res.json();
      setDownloads(data.downloads || []);
      setPagination(data.pagination || { total: 0, page: 1, limit: 25, totalPages: 1 });
      if (data.stats) setStats(data.stats);
    } catch (err) {
      setError(err.message || "Error loading downloads");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDownloads();
  }, [page, categoryFilter, timeframeFilter, deviceFilter]);

  // Debounced search
  useEffect(() => {
    const handler = setTimeout(() => {
      setPage(1);
      fetchDownloads();
    }, 350);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  const handleCopy = (text, id) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedIp(id);
    showToast("Copied to clipboard", "success");
    setTimeout(() => setCopiedIp(null), 2000);
  };

  // Convert country code into flag emoji
  const getFlagEmoji = (code) => {
    if (!code || code.length !== 2 || code === "XX" || code === "UNKNOWN") return "🌐";
    try {
      return code
        .toUpperCase()
        .split("")
        .map(char => String.fromCodePoint(char.charCodeAt(0) + 127397))
        .join("");
    } catch (e) {
      return "🌐";
    }
  };

  // Relative time helper
  const timeAgo = (dateStr) => {
    if (!dateStr) return "";
    const seconds = Math.floor((new Date() - new Date(dateStr)) / 1000);
    if (seconds < 60) return `${Math.max(1, seconds)}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(dateStr).toLocaleDateString();
  };

  // Export current list to CSV
  const handleExportCSV = () => {
    if (!downloads || downloads.length === 0) {
      showToast("No downloads data to export", "info");
      return;
    }

    const headers = ["Download ID", "Username", "Email", "Role", "Video ID", "Message ID", "Category", "Creator", "Country", "City", "IP Address", "Device", "OS", "Browser", "Watermarked", "Downloaded At UTC"];
    const rows = downloads.map(d => [
      d.id,
      `"${(d.username || "").replace(/"/g, '""')}"`,
      `"${(d.user_email || "").replace(/"/g, '""')}"`,
      d.user_role || "user",
      d.video_id || "",
      `"${(d.video_message_id || "").replace(/"/g, '""')}"`,
      d.video_category || "",
      `"${(d.uploader_username || "").replace(/"/g, '""')}"`,
      `"${(d.country_name || "").replace(/"/g, '""')}"`,
      `"${(d.city || "").replace(/"/g, '""')}"`,
      d.ip_address || "",
      d.device_type || "",
      d.os || "",
      d.browser || "",
      d.is_watermarked ? "Yes" : "No",
      new Date(d.downloaded_at).toISOString()
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `naijahomemade_downloads_audit_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("CSV exported successfully", "success");
  };

  const categories = ["all", "baddies", "premium", "knacks", "hotties", "amateurs", "college", "shots"];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Header Section */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div style={{ width: "32px", height: "32px", borderRadius: "6px", background: CF.accentBg, border: `1px solid ${CF.accentBorder}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Download size={16} color={CF.accent} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
              Download Intelligence & Audit Log
            </h2>
            <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
              Track authenticated downloads, watermarked R2 drops, geo-location metadata, and client signatures.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            onClick={fetchDownloads}
            disabled={loading}
            style={actionBtnStyle}
            title="Refresh logs"
          >
            <RefreshCw size={13} className={loading ? "spin-animation" : ""} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportCSV}
            style={{ ...cfStyles.btnPrimary, padding: "7px 12px" }}
            title="Export filtered records to CSV"
          >
            <FileDown size={13} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={kpiLabelStyle}>Total Downloads</span>
            <Download size={15} color={CF.textMuted} />
          </div>
          <div style={kpiValueStyle}>{(stats?.total_downloads || 0).toLocaleString()}</div>
          <div style={kpiSubtextStyle}>All-time completed & initiated drops</div>
        </div>

        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={kpiLabelStyle}>Past 24 Hours</span>
            <TrendingUp size={15} color={CF.accent} />
          </div>
          <div style={{ ...kpiValueStyle, color: CF.accent }}>
            +{(stats?.today_downloads || 0).toLocaleString()}
          </div>
          <div style={kpiSubtextStyle}>Active downloads in the last 24h cycle</div>
        </div>

        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={kpiLabelStyle}>Unique Members</span>
            <Users size={15} color={CF.textMuted} />
          </div>
          <div style={kpiValueStyle}>{(stats?.unique_users || 0).toLocaleString()}</div>
          <div style={kpiSubtextStyle}>Verified accounts with download activity</div>
        </div>

        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={kpiLabelStyle}>7-Day Velocity</span>
            <Clock size={15} color={CF.textMuted} />
          </div>
          <div style={kpiValueStyle}>{(stats?.week_downloads || 0).toLocaleString()}</div>
          <div style={kpiSubtextStyle}>Downloads across catalog in past 7 days</div>
        </div>
      </div>

      {/* Analytics Insight Widgets */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "16px" }}>
        {/* Widget A: Top Downloaded Videos */}
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Video size={15} color={CF.accent} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                Top Downloaded Videos
              </h3>
            </div>
            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>MOST SAVED</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {(!stats?.top_videos || stats.top_videos.length === 0) ? (
              <div style={{ padding: "20px", textAlign: "center", color: CF.textMuted, fontSize: "13px" }}>
                No video download records available yet.
              </div>
            ) : (
              stats.top_videos.map((vid, idx) => (
                <div
                  key={vid.video_id || idx}
                  onClick={() => setSearchTerm(String(vid.video_message_id || vid.video_id))}
                  style={topVideoRowStyle}
                  title="Click to filter audit logs by this video"
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: 0 }}>
                    <div style={rankBadgeStyle}>#{idx + 1}</div>
                    <div style={thumbBoxStyle}>
                      <Video size={14} color={CF.textMuted} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                          #{vid.video_message_id || vid.video_id}
                        </span>
                        {vid.video_category && (
                          <span style={cfCategoryBadgeStyle(vid.video_category)}>
                            {vid.video_category}
                          </span>
                        )}
                      </div>
                      <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: CF.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {vid.video_caption || "Untitled drop"}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <div style={downloadCountBadgeStyle}>
                      <Download size={11} color={CF.accent} />
                      <span>{Number(vid.download_count).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Widget B: Geographic & Device Signatures */}
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Globe size={15} color={CF.textSecondary} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                Geographic & Device Signatures
              </h3>
            </div>
            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>TELEMETRY</span>
          </div>

          {/* Device Badges */}
          <div style={{ display: "flex", gap: "8px", marginBottom: "14px", flexWrap: "wrap" }}>
            {(stats?.device_breakdown || []).map(dev => {
              const total = stats?.total_downloads || 1;
              const pct = ((dev.count / total) * 100).toFixed(0);
              const isMobile = dev.device_type === "mobile";
              const isTablet = dev.device_type === "tablet";
              const Icon = isMobile ? Smartphone : (isTablet ? Tablet : Laptop);

              return (
                <div key={dev.device_type} style={devicePillStyle}>
                  <Icon size={13} color={CF.textMuted} />
                  <span style={{ textTransform: "capitalize", color: CF.textPrimary, fontWeight: "600", fontSize: "12px" }}>
                    {dev.device_type}
                  </span>
                  <span style={{ color: CF.textMuted, fontSize: "11px", fontFamily: CF.mono }}>
                    {dev.count} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>

          {/* Countries list */}
          <div style={{ display: "flex", flexDirection: "column", gap: "9px" }}>
            {(!stats?.top_countries || stats.top_countries.length === 0) ? (
              <div style={{ padding: "20px", textAlign: "center", color: CF.textMuted, fontSize: "13px" }}>
                No location signatures captured yet.
              </div>
            ) : (
              stats.top_countries.slice(0, 6).map((c) => {
                const total = stats?.total_downloads || 1;
                const pct = Math.min(100, Math.round((c.count / total) * 100));

                return (
                  <div key={c.country_code} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "6px", color: CF.textPrimary, fontWeight: "500" }}>
                        <span>{getFlagEmoji(c.country_code)}</span>
                        <span>{c.country_name || c.country_code}</span>
                      </span>
                      <span style={{ color: CF.textSecondary, fontFamily: CF.mono, fontVariantNumeric: "tabular-nums" }}>
                        {c.count} ({pct}%)
                      </span>
                    </div>

                    <div style={progressTrackStyle}>
                      <div style={{ ...progressFillStyle, width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Filters & Search Control Bar */}
      <div style={filterContainerStyle}>
        <div style={searchBoxStyle}>
          <Search size={14} color={CF.textMuted} />
          <input
            type="text"
            placeholder="Search by username, email, video ID, caption, country, or IP..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={inputStyle}
          />
          {searchTerm && (
            <X size={13} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => setSearchTerm("")} />
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={filterLabelStyle}>Category:</span>
          <select
            value={categoryFilter}
            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
            style={selectStyle}
          >
            {categories.map(cat => (
              <option key={cat} value={cat}>
                {cat === "all" ? "All Categories" : cat.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={filterLabelStyle}>Timeframe:</span>
          <select
            value={timeframeFilter}
            onChange={(e) => { setTimeframeFilter(e.target.value); setPage(1); }}
            style={selectStyle}
          >
            <option value="all">All Time</option>
            <option value="today">Past 24 Hours</option>
            <option value="7d">Past 7 Days</option>
            <option value="30d">Past 30 Days</option>
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={filterLabelStyle}>Device:</span>
          <select
            value={deviceFilter}
            onChange={(e) => { setDeviceFilter(e.target.value); setPage(1); }}
            style={selectStyle}
          >
            <option value="all">All Devices</option>
            <option value="mobile">Mobile (Phones)</option>
            <option value="desktop">Desktop / Laptops</option>
            <option value="tablet">Tablets</option>
          </select>
        </div>
      </div>

      {/* Comprehensive Audit Table */}
      <div style={tableCardStyle}>
        <div style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
          <table className="cf-table" style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Downloader</th>
                <th style={thStyle}>Video Dropped</th>
                <th style={thStyle}>Location / IP</th>
                <th style={thStyle}>Client Device</th>
                <th style={thStyle}>Timestamp</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ padding: "36px", textAlign: "center", color: CF.textSecondary }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "10px" }}>
                      <RefreshCw size={16} className="spin-animation" color={CF.accent} />
                      <span>Loading download telemetry...</span>
                    </div>
                  </td>
                </tr>
              ) : downloads.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: "36px", textAlign: "center", color: CF.textMuted }}>
                    No download audit records found matching your filters.
                  </td>
                </tr>
              ) : (
                downloads.map((d) => {
                  const flag = getFlagEmoji(d.country_code);
                  const isMobile = d.device_type === "mobile";
                  const isTablet = d.device_type === "tablet";
                  const DeviceIcon = isMobile ? Smartphone : (isTablet ? Tablet : Laptop);

                  return (
                    <tr key={d.id} style={trStyle}>
                      {/* 1. Downloader Info */}
                      <td style={tdStyle}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <img
                            src={d.user_avatar || "/assets/default-avatar.png"}
                            alt={d.username}
                            style={{ width: "30px", height: "30px", borderRadius: "6px", objectFit: "cover", background: CF.bgElevated, border: `1px solid ${CF.borderStrong}` }}
                            onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                          />
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>
                                {d.username}
                              </span>
                              {d.user_role === "admin" && (
                                <CfStatusPill tone="danger" label="Admin" />
                              )}
                              {d.user_is_premium && (
                                <CfStatusPill tone="accent" label="VIP" />
                              )}
                            </div>
                            <span style={{ fontSize: "11px", color: CF.textMuted, display: "block", fontFamily: CF.mono }}>
                              {d.user_email || `User #${d.user_id}`}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 2. Video Info */}
                      <td style={tdStyle}>
                        <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", maxWidth: "280px" }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <span style={{ fontWeight: "600", color: CF.accent, fontSize: "12px", fontFamily: CF.mono }}>
                                #{d.video_message_id || d.video_id}
                              </span>
                              {d.video_category && (
                                <span style={cfCategoryBadgeStyle(d.video_category)}>
                                  {d.video_category}
                                </span>
                              )}
                              {d.is_watermarked && (
                                <CfStatusPill tone="success" label="Watermarked" />
                              )}
                            </div>

                            <p style={{ margin: "3px 0 0 0", fontSize: "12px", color: CF.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {d.video_caption || "Untitled drop"}
                            </p>

                            {d.uploader_username && (
                              <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                                Creator: @{d.uploader_username}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 3. Location Info */}
                      <td style={tdStyle}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <span style={{ fontSize: "14px" }}>{flag}</span>
                            <span style={{ fontSize: "12px", fontWeight: "500", color: CF.textPrimary }}>
                              {d.country_name || d.country_code || "Unknown"}
                            </span>
                            {d.city && (
                              <span style={{ fontSize: "11px", color: CF.textMuted }}>• {d.city}</span>
                            )}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                              {d.ip_address}
                            </span>
                            <button
                              onClick={() => handleCopy(d.ip_address, d.id)}
                              style={{ background: "transparent", border: "none", cursor: "pointer", padding: "1px", color: copiedIp === d.id ? CF.success : CF.textMuted }}
                              title="Copy IP Address"
                            >
                              {copiedIp === d.id ? <Check size={11} /> : <Copy size={11} />}
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* 4. Client & Device Signature */}
                      <td style={tdStyle}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div style={{ width: "26px", height: "26px", borderRadius: "6px", background: CF.bgElevated, border: `1px solid ${CF.borderStrong}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <DeviceIcon size={13} color={CF.textMuted} />
                          </div>

                          <div style={{ display: "flex", flexDirection: "column" }}>
                            <span style={{ fontSize: "12px", fontWeight: "500", color: CF.textPrimary, textTransform: "capitalize" }}>
                              {d.device_type} • {d.os}
                            </span>
                            <span style={{ fontSize: "11px", color: CF.textMuted }}>
                              {d.browser}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 5. Timestamp */}
                      <td style={tdStyle}>
                        <div style={{ display: "flex", flexDirection: "column", fontFamily: CF.mono }}>
                          <span style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary }}>
                            {timeAgo(d.downloaded_at)}
                          </span>
                          <span style={{ fontSize: "11px", color: CF.textMuted }}>
                            {new Date(d.downloaded_at).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                      </td>

                      {/* 6. Inspect Action */}
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button
                          onClick={() => setSelectedItem(d)}
                          style={inspectBtnStyle}
                          title="Inspect telemetry & user-agent payload"
                        >
                          <Eye size={13} />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div style={paginationBarStyle}>
          <div style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
            Showing {downloads.length > 0 ? (pagination.page - 1) * pagination.limit + 1 : 0}–{Math.min(pagination.total, pagination.page * pagination.limit)} of {pagination.total.toLocaleString()} downloads
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <button
              onClick={() => setPage(1)}
              disabled={pagination.page <= 1}
              style={pageBtnStyle}
            >
              <ChevronsLeft size={13} />
            </button>
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={pagination.page <= 1}
              style={pageBtnStyle}
            >
              <ChevronLeft size={13} />
            </button>

            <span style={{ fontSize: "12px", color: CF.textPrimary, fontFamily: CF.mono, padding: "0 8px" }}>
              {pagination.page} / {pagination.totalPages}
            </span>

            <button
              onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
              disabled={pagination.page >= pagination.totalPages}
              style={pageBtnStyle}
            >
              <ChevronRight size={13} />
            </button>
            <button
              onClick={() => setPage(pagination.totalPages)}
              disabled={pagination.page >= pagination.totalPages}
              style={pageBtnStyle}
            >
              <ChevronsRight size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Inspection Modal */}
      {selectedItem && (
        <div style={modalOverlayStyle} onClick={() => setSelectedItem(null)}>
          <div style={modalContentStyle} onClick={(e) => e.stopPropagation()}>
            <div style={{ ...cfStyles.modalHeader, marginBottom: "16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <ShieldCheck size={16} color={CF.accent} />
                <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                  Download Signature #{selectedItem.id}
                </h3>
              </div>
              <button onClick={() => setSelectedItem(null)} style={closeBtnStyle}>
                <X size={15} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px", maxHeight: "70vh", overflowY: "auto" }}>
              
              {/* Downloader Details */}
              <div style={modalSectionStyle}>
                <span style={modalSectionTitleStyle}>User Identity & Authentication</span>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Username:</span>
                  <span style={modalFieldValueStyle}>@{selectedItem.username} (User ID: {selectedItem.user_id})</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Email:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.user_email || "N/A"}</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Account Role:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.user_role}</span>
                </div>
              </div>

              {/* Video Details */}
              <div style={modalSectionStyle}>
                <span style={modalSectionTitleStyle}>Video Target</span>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Message ID:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.video_message_id || selectedItem.video_id}</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Category:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.video_category}</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Creator:</span>
                  <span style={modalFieldValueStyle}>@{selectedItem.uploader_username || "System Catalog"}</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Watermark:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.is_watermarked ? "Dynamic watermark applied (naijahomemade.com)" : "Raw source"}</span>
                </div>
              </div>

              {/* Geolocation Details */}
              <div style={modalSectionStyle}>
                <span style={modalSectionTitleStyle}>Location & Network</span>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Country:</span>
                  <span style={modalFieldValueStyle}>{getFlagEmoji(selectedItem.country_code)} {selectedItem.country_name} ({selectedItem.country_code})</span>
                </div>
                {selectedItem.city && (
                  <div style={modalRowStyle}>
                    <span style={modalFieldLabelStyle}>City:</span>
                    <span style={modalFieldValueStyle}>{selectedItem.city}</span>
                  </div>
                )}
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Client IP:</span>
                  <span style={{ ...modalFieldValueStyle, fontFamily: "monospace" }}>{selectedItem.ip_address}</span>
                </div>
              </div>

              {/* Raw User Agent */}
              <div style={modalSectionStyle}>
                <span style={modalSectionTitleStyle}>Client User Agent Signature</span>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Device:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.device_type} ({selectedItem.os})</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Browser:</span>
                  <span style={modalFieldValueStyle}>{selectedItem.browser}</span>
                </div>
                <div style={{ marginTop: "6px" }}>
                  <span style={modalFieldLabelStyle}>Raw User-Agent String:</span>
                  <div style={uaBoxStyle}>
                    {selectedItem.user_agent}
                  </div>
                </div>
              </div>

              {/* Timestamp */}
              <div style={modalSectionStyle}>
                <span style={modalSectionTitleStyle}>Audit Timestamp</span>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Timestamp (UTC):</span>
                  <span style={modalFieldValueStyle}>{new Date(selectedItem.downloaded_at).toUTCString()}</span>
                </div>
                <div style={modalRowStyle}>
                  <span style={modalFieldLabelStyle}>Local Time:</span>
                  <span style={modalFieldValueStyle}>{new Date(selectedItem.downloaded_at).toLocaleString()}</span>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// Enterprise Cloudflare Dark Styles
const cardStyle = cfStyles.card;

const actionBtnStyle = cfStyles.btnSecondary;

const kpiCardStyle = {
  background: CF.bgSurface,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "6px",
  padding: "16px 18px",
  display: "flex",
  flexDirection: "column",
  gap: "6px"
};

const kpiLabelStyle = {
  fontSize: "11px",
  fontWeight: "600",
  color: CF.textSecondary,
  textTransform: "uppercase",
  letterSpacing: "0.05em"
};

const kpiValueStyle = {
  fontSize: "24px",
  fontWeight: "600",
  color: CF.textPrimary,
  letterSpacing: "-0.02em",
  fontVariantNumeric: "tabular-nums"
};

const kpiSubtextStyle = {
  fontSize: "12px",
  color: CF.textMuted
};

const topVideoRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 10px",
  borderRadius: "6px",
  background: CF.bgElevated,
  border: `1px solid ${CF.borderSubtle}`,
  cursor: "pointer",
  transition: "border-color 0.12s ease"
};

const rankBadgeStyle = {
  fontSize: "11px",
  fontWeight: "600",
  fontFamily: CF.mono,
  color: CF.textMuted,
  width: "22px"
};

const thumbBoxStyle = {
  width: "32px",
  height: "32px",
  borderRadius: "4px",
  background: CF.bgCanvas,
  border: `1px solid ${CF.borderStrong}`,
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const downloadCountBadgeStyle = {
  display: "flex",
  alignItems: "center",
  gap: "4px",
  background: CF.accentBg,
  border: `1px solid ${CF.accentBorder}`,
  color: CF.accent,
  padding: "3px 8px",
  borderRadius: "4px",
  fontSize: "11px",
  fontWeight: "600",
  fontFamily: CF.mono
};

const devicePillStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  background: CF.bgElevated,
  padding: "5px 10px",
  borderRadius: "6px",
  border: `1px solid ${CF.borderSubtle}`
};

const progressTrackStyle = {
  height: "5px",
  width: "100%",
  background: CF.bgCanvas,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "3px",
  overflow: "hidden"
};

const progressFillStyle = {
  height: "100%",
  background: CF.accent,
  borderRadius: "2px",
  transition: "width 0.3s ease"
};

const filterContainerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  flexWrap: "wrap",
  background: CF.bgSurface,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "6px",
  padding: "12px 16px"
};

const searchBoxStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  background: CF.bgElevated,
  border: `1px solid ${CF.borderStrong}`,
  borderRadius: "6px",
  padding: "6px 10px",
  flex: 1,
  minWidth: "240px"
};

const inputStyle = {
  background: "transparent",
  border: "none",
  outline: "none",
  color: CF.textPrimary,
  fontSize: "12px",
  width: "100%"
};

const filterLabelStyle = {
  fontSize: "12px",
  color: CF.textSecondary,
  fontWeight: "500"
};

const selectStyle = cfStyles.select;
const tableCardStyle = cfStyles.tableContainer;
const tableStyle = { ...cfStyles.table, minWidth: "900px" };
const thStyle = cfStyles.th;
const trStyle = cfStyles.tr;
const tdStyle = cfStyles.td;

const inspectBtnStyle = {
  ...cfStyles.btnSecondary,
  padding: "4px 9px",
  fontSize: "11px"
};

const paginationBarStyle = cfStyles.paginationBar;
const pageBtnStyle = cfStyles.pageBtn;

const modalOverlayStyle = { ...cfStyles.modalOverlay, zIndex: 1000000 };

const modalContentStyle = {
  ...cfStyles.modalBox,
  maxWidth: "600px"
};

const closeBtnStyle = cfStyles.iconBtn;

const modalSectionStyle = {
  background: CF.bgElevated,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "6px",
  padding: "12px 14px",
  display: "flex",
  flexDirection: "column",
  gap: "6px"
};

const modalSectionTitleStyle = {
  fontSize: "11px",
  fontWeight: "600",
  color: CF.textMuted,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
  marginBottom: "4px"
};

const modalRowStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: "12px",
  gap: "10px"
};

const modalFieldLabelStyle = {
  color: CF.textSecondary,
  fontWeight: "500"
};

const modalFieldValueStyle = {
  color: CF.textPrimary,
  fontWeight: "600",
  textAlign: "right"
};

const uaBoxStyle = {
  marginTop: "4px",
  padding: "8px 10px",
  background: CF.bgCanvas,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "6px",
  fontSize: "11px",
  color: CF.textSecondary,
  fontFamily: CF.mono,
  wordBreak: "break-all",
  lineHeight: 1.4
};
