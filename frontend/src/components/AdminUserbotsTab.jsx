import React, { useMemo, useState } from "react";
import {
  Bot,
  Search,
  RefreshCw,
  FileDown,
  Eye,
  Edit3,
  Trash2,
  Ban,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  Repeat,
  Heart,
  Bookmark,
  UserPlus,
  Video,
  Users,
  ChevronUp,
  ChevronDown,
  X,
  Send,
  Loader2,
  MapPin
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import {
  CF,
  cfStyles,
  cfBadgeStyle,
  CfStatusPill,
  cfCategoryBadgeStyle,
  cfSegmentBtnStyle
} from "./adminTheme";

const ACTION_TONE_MAP = {
  post: { tone: "accent", label: "POST", Icon: Video },
  comment: { tone: "success", label: "COMMENT", Icon: MessageSquare },
  repost: { tone: "warning", label: "REPOST", Icon: Repeat },
  like: { tone: "danger", label: "LIKE", Icon: Heart },
  save: { tone: "neutral", label: "SAVE", Icon: Bookmark },
  follow: { tone: "accent", label: "FOLLOW", Icon: UserPlus }
};

function formatRelTime(dateStr) {
  if (!dateStr) return "Never";
  const diffSec = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

export default function AdminUserbotsTab({
  userbots = [],
  stats = null,
  recentActivity = [],
  loading = false,
  onRefresh,
  onToggleBan,
  onEditUserbot,
  onDeleteUserbot,
  onOpenExport
}) {
  const [subView, setSubView] = useState("fleet"); // "fleet" | "activity"
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "active" | "banned"
  const [actionFilter, setActionFilter] = useState("all"); // "all" | "post" | "comment" | "repost" | "like" | "save" | "follow"
  const [sortConfig, setSortConfig] = useState({ key: "posts_count", direction: "desc" });
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 20;

  // Dossier Inspector Modal State
  const [selectedBot, setSelectedBot] = useState(null);
  const [detailTab, setDetailTab] = useState("videos"); // "videos" | "comments" | "following"
  const [detailData, setDetailData] = useState({ videos: [], comments: [], following: [] });
  const [detailLoading, setDetailLoading] = useState(false);

  const openInspector = async (bot) => {
    setSelectedBot(bot);
    setDetailTab("videos");
    setDetailData({ videos: [], comments: [], following: [] });
    setDetailLoading(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/userbots/${bot.id}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      if (res.ok) {
        const data = await res.json();
        setDetailData({
          videos: data.videos || [],
          comments: data.comments || [],
          following: data.following || []
        });
      } else {
        showToast("Failed to load userbot activity details", "error");
      }
    } catch {
      showToast("Error fetching userbot details", "error");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSort = (key) => {
    setSortConfig((prev) => ({
      key,
      direction: prev.key === key && prev.direction === "desc" ? "asc" : "desc"
    }));
    setPage(1);
  };

  const filteredBots = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = (userbots || []).filter((b) => {
      if (statusFilter === "active" && b.is_banned) return false;
      if (statusFilter === "banned" && !b.is_banned) return false;
      if (!q) return true;
      return (
        (b.username || "").toLowerCase().includes(q) ||
        (b.display_name || "").toLowerCase().includes(q) ||
        (b.creator_bio || "").toLowerCase().includes(q) ||
        (b.source_channel || "").toLowerCase().includes(q)
      );
    });
    const dir = sortConfig.direction === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const k = sortConfig.key;
      if (k === "username") {
        return String(a.username || "").localeCompare(String(b.username || "")) * dir;
      }
      if (k === "last_action_at" || k === "created_at") {
        const tA = a[k] ? new Date(a[k]).getTime() : 0;
        const tB = b[k] ? new Date(b[k]).getTime() : 0;
        return (tA - tB) * dir;
      }
      return (Number(a[k] || 0) - Number(b[k] || 0)) * dir;
    });
  }, [userbots, searchTerm, statusFilter, sortConfig]);

  const filteredActivity = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (recentActivity || []).filter((ev) => {
      if (actionFilter !== "all" && ev.action_type !== actionFilter) return false;
      if (!q) return true;
      return (
        (ev.userbot_username || "").toLowerCase().includes(q) ||
        (ev.userbot_display_name || "").toLowerCase().includes(q) ||
        (ev.target_label || "").toLowerCase().includes(q) ||
        (ev.detail || "").toLowerCase().includes(q)
      );
    });
  }, [recentActivity, actionFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredBots.length / ITEMS_PER_PAGE));
  const pagedBots = filteredBots.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const st = stats || {};
  const fleetEngagementsTotal =
    (st.total_likes || 0) + (st.total_comments || 0) + (st.total_reposts || 0) + (st.total_saves || 0);
  const fleetEngagements24h =
    (st.likes_24h || 0) + (st.comments_24h || 0) + (st.reposts_24h || 0) + (st.saves_24h || 0) + (st.follows_24h || 0);

  const SortArrows = ({ colKey }) => (
    <span style={{ display: "inline-flex", flexDirection: "column", verticalAlign: "middle", marginLeft: "4px", opacity: sortConfig.key === colKey ? 1 : 0.3 }}>
      {sortConfig.key === colKey && sortConfig.direction === "asc"
        ? <ChevronUp size={11} color={CF.accent} />
        : <ChevronDown size={11} color={sortConfig.key === colKey ? CF.accent : CF.textMuted} />}
    </span>
  );

  const triggerExport = () => {
    if (!onOpenExport) return;
    if (subView === "activity") {
      onOpenExport({
        dataset: "userbot_activity",
        filters: { actionType: actionFilter, search: searchTerm.trim() },
        currentViewRows: filteredActivity,
        totalMatchingCount: filteredActivity.length
      });
    } else {
      onOpenExport({
        dataset: "userbots",
        filters: { status: statusFilter, search: searchTerm.trim() },
        sortConfig,
        currentViewRows: filteredBots,
        totalMatchingCount: filteredBots.length
      });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Header & View Controls */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div style={{ width: "34px", height: "34px", borderRadius: "10px", background: CF.accentBg, border: `1px solid ${CF.accentBorder}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Bot size={17} color={CF.accent} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
              Autonomous Community Userbots Fleet
            </h2>
            <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
              Monitor userbot community uploads, AI comments, reposts, saves, follow graphs & status controls.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: "4px", background: CF.bgSurface, padding: "4px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}` }}>
            <button type="button" onClick={() => setSubView("fleet")} style={cfSegmentBtnStyle(subView === "fleet")}>
              Fleet Roster ({filteredBots.length})
            </button>
            <button type="button" onClick={() => setSubView("activity")} style={cfSegmentBtnStyle(subView === "activity")}>
              Recent Activity ({filteredActivity.length})
            </button>
          </div>

          <button type="button" onClick={onRefresh} disabled={loading} style={cfStyles.btnSecondary} title="Refresh userbot telemetry">
            <RefreshCw size={13} className={loading ? "spin-animation" : ""} />
            <span>Refresh</span>
          </button>

          <button type="button" onClick={triggerExport} style={cfStyles.btnPrimary} title="Export Userbot Fleet or Activity Log">
            <FileDown size={13} />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
        <div style={kpiCardStyle}>
          <div style={kpiHeaderStyle}>
            <span>Active Fleet</span>
            <Bot size={14} color={CF.accent} />
          </div>
          <div style={kpiValStyle}>
            {(st.active_userbots || 0).toLocaleString()}
            <span style={{ fontSize: "13px", color: CF.textMuted, fontWeight: "500" }}> / {(st.total_userbots || 0).toLocaleString()}</span>
          </div>
          <div style={kpiSubStyle}>
            {st.banned_userbots > 0 ? `${st.banned_userbots} suspended accounts` : "All fleet members operational"}
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={kpiHeaderStyle}>
            <span>Community Drops</span>
            <Video size={14} color={CF.textMuted} />
          </div>
          <div style={kpiValStyle}>{(st.total_posts || 0).toLocaleString()}</div>
          <div style={kpiSubStyle}>
            +{(st.posts_24h || 0).toLocaleString()} in 24h • {(st.total_views || 0).toLocaleString()} views
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={kpiHeaderStyle}>
            <span>Comments & Reposts</span>
            <MessageSquare size={14} color={CF.success} />
          </div>
          <div style={kpiValStyle}>{((st.total_comments || 0) + (st.total_reposts || 0)).toLocaleString()}</div>
          <div style={kpiSubStyle}>
            {(st.total_comments || 0).toLocaleString()} comments ({st.comments_24h || 0} 24h) • {(st.total_reposts || 0).toLocaleString()} reposts
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={kpiHeaderStyle}>
            <span>Likes & Saves</span>
            <Heart size={14} color={CF.danger} />
          </div>
          <div style={kpiValStyle}>{((st.total_likes || 0) + (st.total_saves || 0)).toLocaleString()}</div>
          <div style={kpiSubStyle}>
            {(st.total_likes || 0).toLocaleString()} likes • {(st.total_saves || 0).toLocaleString()} saves ({fleetEngagements24h} 24h actions)
          </div>
        </div>

        <div style={kpiCardStyle}>
          <div style={kpiHeaderStyle}>
            <span>Social Graph</span>
            <Users size={14} color={CF.textMuted} />
          </div>
          <div style={kpiValStyle}>{(st.total_followers || 0).toLocaleString()}</div>
          <div style={kpiSubStyle}>
            Followers gained • {(st.total_follows || 0).toLocaleString()} following ({fleetEngagementsTotal.toLocaleString()} total interactions)
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <div className="cf-focus-wrap" style={{ display: "flex", alignItems: "center", gap: "6px", background: CF.bgElevated, padding: "7px 14px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}`, transition: `all 0.18s ${CF.ease}` }}>
            <Search size={13} color={CF.textMuted} />
            <input
              type="text"
              placeholder={subView === "fleet" ? "Search @handle, bio, Telegram source..." : "Filter activity by @bot, clip, comment..."}
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
              style={{ background: "transparent", border: "none", color: CF.textPrimary, fontSize: "12px", outline: "none", width: "230px" }}
            />
            {searchTerm && <X size={12} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => { setSearchTerm(""); setPage(1); }} />}
          </div>

          {subView === "fleet" ? (
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              style={cfStyles.select}
            >
              <option value="all">All Statuses ({userbots.length})</option>
              <option value="active">Active Only ({userbots.filter(b => !b.is_banned).length})</option>
              <option value="banned">Suspended Only ({userbots.filter(b => b.is_banned).length})</option>
            </select>
          ) : (
            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
              {["all", "post", "comment", "repost", "like", "save", "follow"].map((act) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => setActionFilter(act)}
                  style={{
                    ...cfSegmentBtnStyle(actionFilter === act),
                    padding: "5px 10px",
                    fontSize: "11px",
                    textTransform: "uppercase"
                  }}
                >
                  {act === "all" ? "All" : act}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
          {subView === "fleet"
            ? `Showing ${pagedBots.length} of ${filteredBots.length} userbots`
            : `${filteredActivity.length} logged events`}
        </div>
      </div>

      {/* Main Content Area */}
      {subView === "fleet" ? (
        <div style={cfStyles.tableContainer}>
          <div style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
            <table className="cf-table" style={{ ...cfStyles.table, minWidth: "1160px" }}>
              <thead>
                <tr>
                  <th onClick={() => handleSort("username")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Userbot Profile <SortArrows colKey="username" />
                  </th>
                  <th style={cfStyles.th}>Status</th>
                  <th onClick={() => handleSort("posts_count")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Posts <SortArrows colKey="posts_count" />
                  </th>
                  <th onClick={() => handleSort("total_views")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Views <SortArrows colKey="total_views" />
                  </th>
                  <th onClick={() => handleSort("comments_count")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Comments <SortArrows colKey="comments_count" />
                  </th>
                  <th onClick={() => handleSort("reposts_count")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Reposts <SortArrows colKey="reposts_count" />
                  </th>
                  <th onClick={() => handleSort("likes_count")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Likes / Saves <SortArrows colKey="likes_count" />
                  </th>
                  <th onClick={() => handleSort("followers_count")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Social <SortArrows colKey="followers_count" />
                  </th>
                  <th onClick={() => handleSort("engagements_24h")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    24h Pulse <SortArrows colKey="engagements_24h" />
                  </th>
                  <th onClick={() => handleSort("last_action_at")} style={{ ...cfStyles.th, cursor: "pointer" }}>
                    Last Active <SortArrows colKey="last_action_at" />
                  </th>
                  <th style={{ ...cfStyles.th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && pagedBots.length === 0 ? (
                  <tr>
                    <td colSpan={11} style={{ padding: "40px", textAlign: "center", color: CF.textMuted }}>
                      Loading autonomous userbot telemetry...
                    </td>
                  </tr>
                ) : pagedBots.length === 0 ? (
                  <tr>
                    <td colSpan={11} style={{ padding: "40px", textAlign: "center", color: CF.textMuted }}>
                      No userbot accounts match your current filter.
                    </td>
                  </tr>
                ) : (
                  pagedBots.map((bot) => (
                    <tr key={bot.id} style={cfStyles.tr}>
                      <td style={{ ...cfStyles.td, maxWidth: "290px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <img
                            src={bot.avatar_url || "/assets/default-avatar.png"}
                            alt=""
                            onClick={() => openInspector(bot)}
                            style={{ width: "34px", height: "34px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}`, cursor: "pointer", flexShrink: 0 }}
                            onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              <button
                                type="button"
                                onClick={() => openInspector(bot)}
                                style={{ background: "transparent", border: "none", padding: 0, color: CF.textPrimary, fontWeight: "600", fontSize: "13px", cursor: "pointer", textAlign: "left" }}
                              >
                                {bot.display_name || bot.username}
                              </button>
                              <span style={{ ...cfBadgeStyle("accent"), fontSize: "9.5px", padding: "1px 5px", fontFamily: CF.mono }}>BOT</span>
                            </div>
                            <div style={{ fontSize: "11px", color: CF.accent, fontFamily: CF.mono }}>@{bot.username}</div>
                            {bot.creator_bio && (
                              <div style={{ fontSize: "11px", color: CF.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "225px", marginTop: "1px" }}>
                                {bot.creator_bio}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td style={cfStyles.td}>
                        <CfStatusPill
                          tone={bot.is_banned ? "danger" : "success"}
                          label={bot.is_banned ? "Suspended" : "Active"}
                        />
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                        <span style={{ fontWeight: "600", color: CF.textPrimary }}>{bot.posts_count.toLocaleString()}</span>
                        {bot.posts_24h > 0 && (
                          <div style={{ fontSize: "10.5px", color: CF.success }}>+{bot.posts_24h} 24h</div>
                        )}
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontWeight: "600", color: CF.textPrimary }}>
                        {(bot.total_views || 0).toLocaleString()}
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                        <span style={{ color: CF.textPrimary, fontWeight: "600" }}>{bot.comments_count}</span>
                        {bot.comments_24h > 0 && <span style={{ fontSize: "10.5px", color: CF.success }}> (+{bot.comments_24h})</span>}
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                        <span style={{ color: CF.textPrimary, fontWeight: "600" }}>{bot.reposts_count}</span>
                        {bot.reposts_24h > 0 && <span style={{ fontSize: "10.5px", color: CF.warning }}> (+{bot.reposts_24h})</span>}
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "12px" }}>
                        <span style={{ color: CF.textPrimary }}>{bot.likes_count}</span>
                        <span style={{ color: CF.textMuted }}> / {bot.saves_count}</span>
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "12px" }}>
                        <div style={{ color: CF.textPrimary }}>{bot.followers_count} followers</div>
                        <div style={{ fontSize: "10.5px", color: CF.textMuted }}>{bot.following_count} following</div>
                      </td>

                      <td style={cfStyles.td}>
                        <span style={{ ...cfBadgeStyle(bot.engagements_24h > 0 || bot.posts_24h > 0 ? "success" : "neutral"), fontFamily: CF.mono }}>
                          {(bot.engagements_24h + bot.posts_24h)} actions
                        </span>
                      </td>

                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "11.5px", color: CF.textSecondary }}>
                        <div>{formatRelTime(bot.last_action_at)}</div>
                        <div style={{ fontSize: "10px", color: CF.textMuted }}>Joined {new Date(bot.created_at).toLocaleDateString()}</div>
                      </td>

                      <td style={{ ...cfStyles.td, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: "5px" }}>
                          <button type="button" onClick={() => openInspector(bot)} style={cfStyles.iconBtn} title="Inspect Userbot Activity">
                            <Eye size={13} color={CF.accent} />
                          </button>
                          <button type="button" onClick={() => onEditUserbot && onEditUserbot(bot)} style={cfStyles.iconBtn} title="Edit Profile / Persona">
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleBan && onToggleBan(bot)}
                            style={{ ...cfStyles.iconBtn, color: bot.is_banned ? CF.success : CF.warning }}
                            title={bot.is_banned ? "Restore Userbot" : "Suspend Userbot"}
                          >
                            {bot.is_banned ? <CheckCircle2 size={13} /> : <Ban size={13} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: bot.username }))}
                            style={cfStyles.iconBtn}
                            title="View Public Profile"
                          >
                            <ExternalLink size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteUserbot && onDeleteUserbot(bot)}
                            style={{ ...cfStyles.iconBtn, color: CF.danger }}
                            title="Delete Userbot"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredBots.length > ITEMS_PER_PAGE && (
            <div style={cfStyles.paginationBar}>
              <span style={{ fontSize: "12px", color: CF.textMuted }}>
                Page <strong style={{ color: CF.textPrimary }}>{page}</strong> of {totalPages}
              </span>
              <div style={{ display: "flex", gap: "6px" }}>
                <button type="button" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} style={page <= 1 ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}>
                  Prev
                </button>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))} style={page >= totalPages ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}>
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={cfStyles.card}>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {filteredActivity.length === 0 ? (
              <div style={{ textAlign: "center", padding: "36px", color: CF.textMuted, fontSize: "13px" }}>
                No autonomous userbot activity matches your filter yet.
              </div>
            ) : (
              filteredActivity.map((ev) => {
                const cfg = ACTION_TONE_MAP[ev.action_type] || ACTION_TONE_MAP.post;
                const botMatch = userbots.find(b => Number(b.id) === Number(ev.userbot_id));
                return (
                  <div
                    key={ev.activity_id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "11px 14px",
                      borderRadius: "12px",
                      background: CF.bgElevated,
                      border: `1px solid ${CF.borderSubtle}`,
                      flexWrap: "wrap"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                      <img
                        src={ev.userbot_avatar || "/assets/default-avatar.png"}
                        alt=""
                        style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}`, flexShrink: 0 }}
                        onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <CfStatusPill tone={cfg.tone} label={cfg.label} mono />
                          <button
                            type="button"
                            onClick={() => botMatch && openInspector(botMatch)}
                            style={{ background: "transparent", border: "none", padding: 0, fontWeight: "600", color: CF.textPrimary, fontSize: "12.5px", fontFamily: CF.mono, cursor: botMatch ? "pointer" : "default" }}
                          >
                            @{ev.userbot_username}
                          </button>
                          <span style={{ fontSize: "12px", color: CF.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "360px" }}>
                            {ev.target_label}
                          </span>
                        </div>
                        {ev.detail && (
                          <div style={{ fontSize: "11.5px", color: CF.textMuted, marginTop: "3px", wordBreak: "break-word" }}>
                            {ev.action_type === "comment" ? `"${ev.detail}"` : ev.detail}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ textAlign: "right", fontFamily: CF.mono, flexShrink: 0 }}>
                      <div style={{ fontSize: "11px", fontWeight: "600", color: CF.textPrimary }}>{formatRelTime(ev.created_at)}</div>
                      <div style={{ fontSize: "10px", color: CF.textMuted }}>{new Date(ev.created_at).toLocaleString()}</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Userbot Detail Inspector Modal */}
      {selectedBot && (
        <div
          style={{ ...cfStyles.modalOverlay, zIndex: 1000010 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedBot(null);
          }}
        >
          <div style={{ ...cfStyles.modalBox, maxWidth: "690px", maxHeight: "90vh", display: "flex", flexDirection: "column", padding: 0, overflow: "hidden" }}>
            <div style={{ ...cfStyles.modalHeader, padding: "16px 20px", margin: 0, background: "rgba(255, 255, 255, 0.025)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                <img
                  src={selectedBot.avatar_url || "/assets/default-avatar.png"}
                  alt=""
                  style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                  onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
                    <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                      {selectedBot.display_name || selectedBot.username}
                    </h2>
                    <CfStatusPill tone="accent" label="USERBOT" mono />
                    <CfStatusPill tone={selectedBot.is_banned ? "danger" : "success"} label={selectedBot.is_banned ? "Suspended" : "Active"} />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "4px", fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono, flexWrap: "wrap" }}>
                    <span style={{ color: CF.accent }}>@{selectedBot.username}</span>
                    <span>ID #{selectedBot.id}</span>
                    {selectedBot.source_channel && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <Send size={11} color={CF.accent} /> {selectedBot.source_channel}
                      </span>
                    )}
                    {selectedBot.location && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                        <MapPin size={11} /> {selectedBot.location}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                {onOpenExport && (
                  <button
                    type="button"
                    onClick={() => onOpenExport({
                      dataset: "userbot_activity",
                      filters: { userbotId: selectedBot.id },
                      currentViewRows: (recentActivity || []).filter(a => Number(a.userbot_id) === Number(selectedBot.id)),
                      totalMatchingCount: (recentActivity || []).filter(a => Number(a.userbot_id) === Number(selectedBot.id)).length
                    })}
                    style={{ ...cfStyles.btnSecondary, padding: "5px 9px", fontSize: "11px" }}
                  >
                    <FileDown size={12} color={CF.accent} />
                    <span>Export Log</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onEditUserbot && onEditUserbot(selectedBot)}
                  style={{ ...cfStyles.btnSecondary, padding: "5px 9px", fontSize: "11px" }}
                >
                  <Edit3 size={12} />
                  <span>Edit</span>
                </button>
                <button type="button" onClick={() => setSelectedBot(null)} style={{ ...cfStyles.iconBtn, width: "28px", height: "28px" }}>
                  <X size={14} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: "14px" }}>
              {selectedBot.creator_bio && (
                <div style={{ background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, borderRadius: "12px", padding: "12px 14px", fontSize: "12.5px", color: CF.textSecondary, lineHeight: 1.5 }}>
                  {selectedBot.creator_bio}
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: "8px" }}>
                <div style={miniStatBoxStyle}>
                  <div style={miniStatLabelStyle}>Posts</div>
                  <div style={miniStatValStyle}>{selectedBot.posts_count}</div>
                </div>
                <div style={miniStatBoxStyle}>
                  <div style={miniStatLabelStyle}>Total Views</div>
                  <div style={miniStatValStyle}>{(selectedBot.total_views || 0).toLocaleString()}</div>
                </div>
                <div style={miniStatBoxStyle}>
                  <div style={miniStatLabelStyle}>Comments</div>
                  <div style={miniStatValStyle}>{selectedBot.comments_count}</div>
                </div>
                <div style={miniStatBoxStyle}>
                  <div style={miniStatLabelStyle}>Reposts</div>
                  <div style={miniStatValStyle}>{selectedBot.reposts_count}</div>
                </div>
                <div style={miniStatBoxStyle}>
                  <div style={miniStatLabelStyle}>Likes / Saves</div>
                  <div style={miniStatValStyle}>{selectedBot.likes_count} / {selectedBot.saves_count}</div>
                </div>
                <div style={miniStatBoxStyle}>
                  <div style={miniStatLabelStyle}>Followers / Following</div>
                  <div style={miniStatValStyle}>{selectedBot.followers_count} / {selectedBot.following_count}</div>
                </div>
              </div>

              <div style={{ display: "flex", gap: "4px", borderBottom: `1px solid ${CF.borderSubtle}`, paddingBottom: "8px" }}>
                <button type="button" onClick={() => setDetailTab("videos")} style={cfSegmentBtnStyle(detailTab === "videos")}>
                  Community Uploads ({detailData.videos.length})
                </button>
                <button type="button" onClick={() => setDetailTab("comments")} style={cfSegmentBtnStyle(detailTab === "comments")}>
                  Comments ({detailData.comments.length})
                </button>
                <button type="button" onClick={() => setDetailTab("following")} style={cfSegmentBtnStyle(detailTab === "following")}>
                  Following ({detailData.following.length})
                </button>
              </div>

              {detailLoading ? (
                <div style={{ padding: "28px", textAlign: "center", color: CF.textMuted, fontSize: "12px" }}>
                  <Loader2 size={18} style={{ animation: "spin 1s linear infinite", display: "block", margin: "0 auto 8px auto" }} />
                  Loading userbot records...
                </div>
              ) : detailTab === "videos" ? (
                detailData.videos.length === 0 ? (
                  <div style={{ textAlign: "center", padding: "24px", color: CF.textMuted, fontSize: "12px" }}>No community videos uploaded yet.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {detailData.videos.map((v) => (
                      <div key={v.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "10px 12px", background: CF.bgElevated, borderRadius: "12px", border: `1px solid ${CF.borderSubtle}` }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                          <img
                            src={v.thumbnail_url || "/assets/default-avatar.png"}
                            alt=""
                            style={{ width: "38px", height: "38px", borderRadius: "8px", objectFit: "cover", border: `1px solid ${CF.borderSubtle}` }}
                            onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "360px" }}>
                              {v.caption || `Video #${v.message_id}`}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "3px" }}>
                              <span style={cfCategoryBadgeStyle(v.category)}>{v.category || "community"}</span>
                              <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                                {Number(v.views || 0).toLocaleString()} views • {v.likes_count || 0} likes • {v.comments_count || 0} comments
                              </span>
                            </div>
                          </div>
                        </div>
                        <span style={{ fontSize: "10.5px", color: CF.textMuted, fontFamily: CF.mono }}>{formatRelTime(v.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )
              ) : detailTab === "comments" ? (
                detailData.comments.length === 0 ? (
                  <div style={{ textAlign: "center", padding: "24px", color: CF.textMuted, fontSize: "12px" }}>No comments posted by this userbot yet.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {detailData.comments.map((c) => (
                      <div key={c.id} style={{ padding: "11px 13px", background: CF.bgElevated, borderRadius: "12px", border: `1px solid ${CF.borderSubtle}` }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono, marginBottom: "4px" }}>
                          <span>On: {c.video_caption}</span>
                          <span>{formatRelTime(c.created_at)}</span>
                        </div>
                        <div style={{ fontSize: "12.5px", color: CF.textPrimary }}>{c.content}</div>
                      </div>
                    ))}
                  </div>
                )
              ) : detailData.following.length === 0 ? (
                <div style={{ textAlign: "center", padding: "24px", color: CF.textMuted, fontSize: "12px" }}>Not following any accounts yet.</div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))", gap: "8px" }}>
                  {detailData.following.map((f) => (
                    <div key={f.id} style={{ padding: "10px 12px", background: CF.bgElevated, borderRadius: "12px", border: `1px solid ${CF.borderSubtle}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary }}>{f.target_display_name || f.target_username}</div>
                        <div style={{ fontSize: "11px", color: CF.accent, fontFamily: CF.mono }}>@{f.target_username}</div>
                      </div>
                      <CfStatusPill tone={f.target_is_userbot ? "accent" : f.target_is_creator ? "success" : "neutral"} label={f.target_is_userbot ? "BOT" : f.target_is_creator ? "CREATOR" : "USER"} mono />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const kpiCardStyle = {
  background: CF.bgSurface,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "16px",
  padding: "16px 18px",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  transition: `border-color 0.2s ${CF.ease}`
};

const kpiHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: "11px",
  fontWeight: "600",
  color: CF.textSecondary,
  textTransform: "uppercase",
  letterSpacing: "0.05em"
};

const kpiValStyle = {
  fontSize: "22px",
  fontWeight: "600",
  color: CF.textPrimary,
  fontVariantNumeric: "tabular-nums"
};

const kpiSubStyle = {
  fontSize: "11.5px",
  color: CF.textMuted,
  fontVariantNumeric: "tabular-nums"
};

const miniStatBoxStyle = {
  background: CF.bgElevated,
  border: `1px solid ${CF.borderSubtle}`,
  borderRadius: "12px",
  padding: "10px 12px"
};

const miniStatLabelStyle = {
  fontSize: "10px",
  color: CF.textMuted,
  textTransform: "uppercase",
  fontWeight: "600"
};

const miniStatValStyle = {
  fontSize: "14px",
  fontWeight: "600",
  color: CF.textPrimary,
  fontFamily: CF.mono,
  marginTop: "2px"
};
