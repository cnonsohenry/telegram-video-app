import React, { useState, useEffect, useMemo } from "react";
import { 
  Download, Search, RefreshCw, X, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Globe, Laptop, Smartphone, Tablet, FileDown, ExternalLink, Copy, Check, Filter,
  Calendar, Layers, ShieldCheck, Sparkles, TrendingUp, Users, Clock, Video, Eye
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";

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
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* 🟢 1. Header Section */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: "rgba(225, 29, 72, 0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Download size={20} color="#f43f5e" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "19px", fontWeight: "800", color: "#f4f4f5", letterSpacing: "-0.5px" }}>
                Video Download Intelligence & Audit Center
              </h2>
              <p style={{ margin: "2px 0 0 0", fontSize: "13px", color: "#a1a1aa" }}>
                Comprehensive tracking of who downloaded what video, exact timestamps, geo-location, IP addresses, and client device signatures.
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button 
            onClick={fetchDownloads} 
            disabled={loading}
            style={actionBtnStyle}
            title="Refresh logs"
          >
            <RefreshCw size={14} className={loading ? "spin-animation" : ""} />
            <span>Refresh</span>
          </button>

          <button 
            onClick={handleExportCSV} 
            style={{ ...actionBtnStyle, background: "rgba(56, 189, 248, 0.12)", color: "#38bdf8", borderColor: "rgba(56, 189, 248, 0.25)" }}
            title="Export filtered records to CSV"
          >
            <FileDown size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 🟢 2. KPI Summary Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <span style={kpiLabelStyle}>Total Platform Downloads</span>
              <div style={kpiValueStyle}>{(stats?.total_downloads || 0).toLocaleString()}</div>
            </div>
            <div style={{ ...kpiIconBoxStyle, background: "rgba(244, 63, 94, 0.14)" }}>
              <Download size={20} color="#f43f5e" />
            </div>
          </div>
          <div style={kpiSubtextStyle}>
            All-time completed & initiated video drops
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <span style={kpiLabelStyle}>Past 24 Hours</span>
              <div style={{ ...kpiValueStyle, color: "#34d399" }}>
                +{(stats?.today_downloads || 0).toLocaleString()}
              </div>
            </div>
            <div style={{ ...kpiIconBoxStyle, background: "rgba(52, 211, 153, 0.14)" }}>
              <TrendingUp size={20} color="#34d399" />
            </div>
          </div>
          <div style={kpiSubtextStyle}>
            Active downloads in the last 24h cycle
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <span style={kpiLabelStyle}>Unique Downloader Users</span>
              <div style={kpiValueStyle}>{(stats?.unique_users || 0).toLocaleString()}</div>
            </div>
            <div style={{ ...kpiIconBoxStyle, background: "rgba(168, 85, 247, 0.14)" }}>
              <Users size={20} color="#a855f7" />
            </div>
          </div>
          <div style={kpiSubtextStyle}>
            Verified registered members who downloaded
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <span style={kpiLabelStyle}>7-Day Velocity</span>
              <div style={kpiValueStyle}>{(stats?.week_downloads || 0).toLocaleString()}</div>
            </div>
            <div style={{ ...kpiIconBoxStyle, background: "rgba(251, 191, 36, 0.14)" }}>
              <Clock size={20} color="#fbbf24" />
            </div>
          </div>
          <div style={kpiSubtextStyle}>
            Downloads across catalog in past 7 days
          </div>
        </div>
      </div>

      {/* 🟢 3. Analytics Insight Widgets (Top Videos & Geographic Breakdown) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "20px" }}>
        
        {/* Widget A: Top Downloaded Videos */}
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Video size={18} color="#f43f5e" />
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: "#f4f4f5" }}>
                Top Downloaded Videos Leaderboard
              </h3>
            </div>
            <span style={{ fontSize: "12px", color: "#71717a" }}>Most Saved Offline</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {(!stats?.top_videos || stats.top_videos.length === 0) ? (
              <div style={{ padding: "20px", textAlign: "center", color: "#71717a", fontSize: "13px" }}>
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
                    
                    {/* Thumbnail */}
                    <div style={thumbBoxStyle}>
                      <Video size={16} color="#71717a" />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span style={{ fontSize: "13px", fontWeight: "700", color: "#f4f4f5" }}>
                          ID #{vid.video_message_id || vid.video_id}
                        </span>
                        {vid.video_category && (
                          <span style={getCategoryBadge(vid.video_category)}>
                            {vid.video_category}
                          </span>
                        )}
                      </div>
                      <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: "#a1a1aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {vid.video_caption || "Untitled drop"}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <div style={downloadCountBadgeStyle}>
                      <Download size={12} color="#f43f5e" />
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
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Globe size={18} color="#38bdf8" />
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: "#f4f4f5" }}>
                Geographic & Device Signatures
              </h3>
            </div>
            <span style={{ fontSize: "12px", color: "#71717a" }}>Client Telemetry</span>
          </div>

          {/* Device Badges */}
          <div style={{ display: "flex", gap: "8px", marginBottom: "16px", flexWrap: "wrap" }}>
            {(stats?.device_breakdown || []).map(dev => {
              const total = stats?.total_downloads || 1;
              const pct = ((dev.count / total) * 100).toFixed(0);
              const isMobile = dev.device_type === "mobile";
              const isTablet = dev.device_type === "tablet";
              const Icon = isMobile ? Smartphone : (isTablet ? Tablet : Laptop);

              return (
                <div key={dev.device_type} style={devicePillStyle}>
                  <Icon size={14} color="#a1a1aa" />
                  <span style={{ textTransform: "capitalize", color: "#f4f4f5", fontWeight: "600", fontSize: "12px" }}>
                    {dev.device_type}
                  </span>
                  <span style={{ color: "#71717a", fontSize: "11px" }}>
                    {dev.count} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>

          {/* Countries list */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {(!stats?.top_countries || stats.top_countries.length === 0) ? (
              <div style={{ padding: "20px", textAlign: "center", color: "#71717a", fontSize: "13px" }}>
                No location signatures captured yet.
              </div>
            ) : (
              stats.top_countries.slice(0, 6).map((c) => {
                const total = stats?.total_downloads || 1;
                const pct = Math.min(100, Math.round((c.count / total) * 100));

                return (
                  <div key={c.country_code} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "6px", color: "#f4f4f5", fontWeight: "600" }}>
                        <span>{getFlagEmoji(c.country_code)}</span>
                        <span>{c.country_name || c.country_code}</span>
                      </span>
                      <span style={{ color: "#a1a1aa", fontVariantNumeric: "tabular-nums" }}>
                        {c.count} downloads ({pct}%)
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

      {/* 🟢 4. Filters & Search Control Bar */}
      <div style={filterContainerStyle}>
        {/* Search */}
        <div style={searchBoxStyle}>
          <Search size={16} color="#71717a" />
          <input 
            type="text"
            placeholder="Search by username, email, video ID, caption, country, or IP..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={inputStyle}
          />
          {searchTerm && (
            <X size={15} color="#71717a" style={{ cursor: "pointer" }} onClick={() => setSearchTerm("")} />
          )}
        </div>

        {/* Category Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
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

        {/* Timeframe Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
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

        {/* Device Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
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

      {/* 🟢 5. Comprehensive Audit Table */}
      <div style={tableCardStyle}>
        <div style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Downloader (WHO)</th>
                <th style={thStyle}>Video Dropped (WHAT)</th>
                <th style={thStyle}>Location (WHERE)</th>
                <th style={thStyle}>Device & Client (HOW)</th>
                <th style={thStyle}>Timestamp (WHEN)</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "#a1a1aa" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "10px" }}>
                      <RefreshCw size={18} className="spin-animation" color="#f43f5e" />
                      <span>Loading download intelligence...</span>
                    </div>
                  </td>
                </tr>
              ) : downloads.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "#71717a" }}>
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
                            style={{ width: "34px", height: "34px", borderRadius: "50%", objectFit: "cover", background: "#27272a" }}
                            onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                          />
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <span style={{ fontWeight: "700", color: "#f4f4f5", fontSize: "13px" }}>
                                {d.username}
                              </span>
                              {d.user_role === "admin" && (
                                <span style={adminRoleBadge}>Admin</span>
                              )}
                              {d.user_is_premium && (
                                <span style={vipRoleBadge}>VIP</span>
                              )}
                            </div>
                            <span style={{ fontSize: "11px", color: "#71717a", display: "block" }}>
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
                              <span style={{ fontWeight: "700", color: "#38bdf8", fontSize: "12px" }}>
                                #{d.video_message_id || d.video_id}
                              </span>
                              {d.video_category && (
                                <span style={getCategoryBadge(d.video_category)}>
                                  {d.video_category}
                                </span>
                              )}
                              {d.is_watermarked && (
                                <span style={watermarkBadgeStyle} title="Watermarked with naijahomemade.com">
                                  Watermarked
                                </span>
                              )}
                            </div>

                            <p style={{ margin: "3px 0 0 0", fontSize: "12px", color: "#e4e4e7", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {d.video_caption || "Untitled drop"}
                            </p>

                            {d.uploader_username && (
                              <span style={{ fontSize: "11px", color: "#71717a" }}>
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
                            <span style={{ fontSize: "12px", fontWeight: "600", color: "#f4f4f5" }}>
                              {d.country_name || d.country_code || "Unknown"}
                            </span>
                            {d.city && (
                              <span style={{ fontSize: "11px", color: "#a1a1aa" }}>• {d.city}</span>
                            )}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <span style={{ fontSize: "11px", color: "#71717a", fontFamily: "monospace" }}>
                              {d.ip_address}
                            </span>
                            <button 
                              onClick={() => handleCopy(d.ip_address, d.id)} 
                              style={{ background: "transparent", border: "none", cursor: "pointer", padding: "1px", color: copiedIp === d.id ? "#34d399" : "#71717a" }}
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
                          <div style={{ width: "28px", height: "28px", borderRadius: "6px", background: "#27272a", display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <DeviceIcon size={14} color="#f43f5e" />
                          </div>

                          <div style={{ display: "flex", flexDirection: "column" }}>
                            <span style={{ fontSize: "12px", fontWeight: "600", color: "#f4f4f5", textTransform: "capitalize" }}>
                              {d.device_type} • {d.os}
                            </span>
                            <span style={{ fontSize: "11px", color: "#71717a" }}>
                              {d.browser}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* 5. Timestamp */}
                      <td style={tdStyle}>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <span style={{ fontSize: "12px", fontWeight: "600", color: "#f4f4f5" }}>
                            {timeAgo(d.downloaded_at)}
                          </span>
                          <span style={{ fontSize: "11px", color: "#71717a" }}>
                            {new Date(d.downloaded_at).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                      </td>

                      {/* 6. Inspect Action */}
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button 
                          onClick={() => setSelectedItem(d)} 
                          style={inspectBtnStyle}
                          title="View complete download payload & user-agent inspection"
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
          <div style={{ fontSize: "12px", color: "#a1a1aa" }}>
            Showing {downloads.length > 0 ? (pagination.page - 1) * pagination.limit + 1 : 0} - {Math.min(pagination.total, pagination.page * pagination.limit)} of {pagination.total.toLocaleString()} downloads
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <button 
              onClick={() => setPage(1)} 
              disabled={pagination.page <= 1}
              style={pageBtnStyle}
            >
              <ChevronsLeft size={14} />
            </button>
            <button 
              onClick={() => setPage(p => Math.max(1, p - 1))} 
              disabled={pagination.page <= 1}
              style={pageBtnStyle}
            >
              <ChevronLeft size={14} />
            </button>
            
            <span style={{ fontSize: "12px", color: "#f4f4f5", padding: "0 8px" }}>
              Page {pagination.page} of {pagination.totalPages}
            </span>

            <button 
              onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))} 
              disabled={pagination.page >= pagination.totalPages}
              style={pageBtnStyle}
            >
              <ChevronRight size={14} />
            </button>
            <button 
              onClick={() => setPage(pagination.totalPages)} 
              disabled={pagination.page >= pagination.totalPages}
              style={pageBtnStyle}
            >
              <ChevronsRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* 🟢 6. Inspection Modal (Deep telemetry inspector) */}
      {selectedItem && (
        <div style={modalOverlayStyle} onClick={() => setSelectedItem(null)}>
          <div style={modalContentStyle} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <ShieldCheck size={18} color="#f43f5e" />
                <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "800", color: "#f4f4f5" }}>
                  Download Signature Inspection #{selectedItem.id}
                </h3>
              </div>
              <button onClick={() => setSelectedItem(null)} style={closeBtnStyle}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px", maxHeight: "70vh", overflowY: "auto" }}>
              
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

// 🟢 Styles
const cardStyle = {
  background: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "14px",
  padding: "20px"
};

const actionBtnStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  padding: "8px 14px",
  background: "#27272a",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  color: "#f4f4f5",
  borderRadius: "8px",
  fontSize: "12px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const kpiCardStyle = {
  background: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "14px",
  padding: "18px 20px",
  display: "flex",
  flexDirection: "column",
  gap: "8px"
};

const kpiLabelStyle = {
  fontSize: "12px",
  fontWeight: "600",
  color: "#a1a1aa",
  textTransform: "uppercase",
  letterSpacing: "0.5px"
};

const kpiValueStyle = {
  fontSize: "26px",
  fontWeight: "800",
  color: "#f4f4f5",
  letterSpacing: "-0.5px",
  marginTop: "4px"
};

const kpiIconBoxStyle = {
  width: "38px",
  height: "38px",
  borderRadius: "10px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const kpiSubtextStyle = {
  fontSize: "11px",
  color: "#71717a"
};

const topVideoRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 10px",
  borderRadius: "8px",
  background: "rgba(255, 255, 255, 0.02)",
  border: "1px solid rgba(255, 255, 255, 0.04)",
  cursor: "pointer",
  transition: "background 0.15s ease"
};

const rankBadgeStyle = {
  fontSize: "11px",
  fontWeight: "800",
  color: "#71717a",
  width: "20px"
};

const thumbBoxStyle = {
  width: "36px",
  height: "36px",
  borderRadius: "6px",
  background: "#27272a",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const downloadCountBadgeStyle = {
  display: "flex",
  alignItems: "center",
  gap: "4px",
  background: "rgba(244, 63, 94, 0.12)",
  border: "1px solid rgba(244, 63, 94, 0.25)",
  color: "#f43f5e",
  padding: "3px 8px",
  borderRadius: "6px",
  fontSize: "11px",
  fontWeight: "800"
};

const devicePillStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  background: "#27272a",
  padding: "5px 10px",
  borderRadius: "6px",
  border: "1px solid rgba(255, 255, 255, 0.06)"
};

const progressTrackStyle = {
  height: "4px",
  width: "100%",
  background: "rgba(255, 255, 255, 0.08)",
  borderRadius: "2px",
  overflow: "hidden"
};

const progressFillStyle = {
  height: "100%",
  background: "linear-gradient(90deg, #38bdf8, #f43f5e)",
  borderRadius: "2px",
  transition: "width 0.3s ease"
};

const filterContainerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  flexWrap: "wrap",
  background: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "12px",
  padding: "12px 16px"
};

const searchBoxStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  background: "#27272a",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "8px",
  padding: "6px 12px",
  flex: 1,
  minWidth: "240px"
};

const inputStyle = {
  background: "transparent",
  border: "none",
  outline: "none",
  color: "#f4f4f5",
  fontSize: "13px",
  width: "100%"
};

const filterLabelStyle = {
  fontSize: "12px",
  color: "#a1a1aa",
  fontWeight: "600"
};

const selectStyle = {
  background: "#27272a",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  color: "#f4f4f5",
  padding: "6px 10px",
  borderRadius: "6px",
  fontSize: "12px",
  outline: "none",
  cursor: "pointer"
};

const tableCardStyle = {
  background: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "14px",
  overflow: "hidden"
};

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse",
  minWidth: "900px"
};

const thStyle = {
  textAlign: "left",
  padding: "12px 16px",
  color: "#71717a",
  fontSize: "11px",
  textTransform: "uppercase",
  letterSpacing: "0.5px",
  borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
  whiteSpace: "nowrap"
};

const trStyle = {
  borderBottom: "1px solid rgba(255, 255, 255, 0.04)",
  transition: "background 0.15s ease"
};

const tdStyle = {
  padding: "12px 16px",
  fontSize: "13px",
  color: "#f4f4f5",
  verticalAlign: "middle"
};

const inspectBtnStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  padding: "4px 8px",
  background: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "6px",
  color: "#38bdf8",
  fontSize: "11px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const paginationBarStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "12px 18px",
  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
  flexWrap: "wrap",
  gap: "12px"
};

const pageBtnStyle = {
  background: "#27272a",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  color: "#f4f4f5",
  padding: "5px 8px",
  borderRadius: "6px",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center"
};

const adminRoleBadge = {
  fontSize: "10px",
  fontWeight: "800",
  color: "#f43f5e",
  background: "rgba(244, 63, 94, 0.12)",
  padding: "1px 5px",
  borderRadius: "4px"
};

const vipRoleBadge = {
  fontSize: "10px",
  fontWeight: "800",
  color: "#fbbf24",
  background: "rgba(251, 191, 36, 0.12)",
  padding: "1px 5px",
  borderRadius: "4px"
};

const watermarkBadgeStyle = {
  fontSize: "10px",
  fontWeight: "700",
  color: "#34d399",
  background: "rgba(52, 211, 153, 0.12)",
  border: "1px solid rgba(52, 211, 153, 0.25)",
  padding: "1px 5px",
  borderRadius: "4px"
};

function getCategoryBadge(cat) {
  const c = String(cat).toLowerCase();
  const colors = {
    premium: { color: "#f43f5e", bg: "rgba(244, 63, 94, 0.12)" },
    baddies: { color: "#a855f7", bg: "rgba(168, 85, 247, 0.12)" },
    knacks: { color: "#38bdf8", bg: "rgba(56, 189, 248, 0.12)" },
    hotties: { color: "#fb923c", bg: "rgba(251, 146, 60, 0.12)" },
    amateurs: { color: "#34d399", bg: "rgba(52, 211, 153, 0.12)" }
  };
  const theme = colors[c] || { color: "#a1a1aa", bg: "#27272a" };
  return {
    fontSize: "10px",
    fontWeight: "800",
    textTransform: "uppercase",
    color: theme.color,
    background: theme.bg,
    padding: "1px 5px",
    borderRadius: "4px"
  };
}

// Modal styles
const modalOverlayStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.8)",
  backdropFilter: "blur(8px)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 1000000,
  padding: "16px"
};

const modalContentStyle = {
  background: "#18181b",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  borderRadius: "16px",
  padding: "24px",
  width: "100%",
  maxWidth: "600px",
  boxShadow: "0 20px 40px rgba(0, 0, 0, 0.8)"
};

const closeBtnStyle = {
  background: "#27272a",
  border: "none",
  color: "#a1a1aa",
  borderRadius: "6px",
  width: "28px",
  height: "28px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const modalSectionStyle = {
  background: "rgba(255, 255, 255, 0.02)",
  border: "1px solid rgba(255, 255, 255, 0.05)",
  borderRadius: "10px",
  padding: "12px 14px",
  display: "flex",
  flexDirection: "column",
  gap: "6px"
};

const modalSectionTitleStyle = {
  fontSize: "11px",
  fontWeight: "800",
  color: "#71717a",
  textTransform: "uppercase",
  letterSpacing: "0.5px",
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
  color: "#a1a1aa",
  fontWeight: "500"
};

const modalFieldValueStyle = {
  color: "#f4f4f5",
  fontWeight: "600",
  textAlign: "right"
};

const uaBoxStyle = {
  marginTop: "4px",
  padding: "8px 10px",
  background: "#09090b",
  border: "1px solid rgba(255, 255, 255, 0.06)",
  borderRadius: "6px",
  fontSize: "11px",
  color: "#a1a1aa",
  fontFamily: "monospace",
  wordBreak: "break-all",
  lineHeight: 1.4
};
