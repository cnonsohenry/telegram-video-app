import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Heart,
  MessageSquare,
  Bookmark,
  Users,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  FileDown,
  Search,
  Sparkles,
  Clock,
  Globe,
  Smartphone,
  Video,
  Crown,
  Bot,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Zap,
  Image as ImageIcon,
  ShieldAlert,
  BarChart3
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast, showConfirm } from "../utils/toast";
import {
  CF,
  cfStyles,
  cfBadgeStyle,
  CfStatusPill,
  cfCategoryBadgeStyle,
  cfSegmentBtnStyle
} from "./adminTheme";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";

export const ENGAGEMENT_TAB_CONFIG = {
  likes: {
    key: "likes",
    tabId: "engagement_likes",
    title: "Video Likes Intelligence",
    shortLabel: "Video Likes",
    subtitle: "Resonance rate, organic vs automation split, bookmark funnel & high-affinity creator rankings.",
    icon: Heart,
    toneColor: "#fb7185",
    exportDataset: "engagement_likes",
    secondaryLabel: "VIP Clips"
  },
  comments: {
    key: "comments",
    tabId: "engagement_comments",
    title: "Comments & Conversation Intelligence",
    shortLabel: "Comments",
    subtitle: "Discussion depth, reply threads, media replies, peak community hours & comment moderation.",
    icon: MessageSquare,
    toneColor: CF.accent,
    exportDataset: "engagement_comments",
    secondaryLabel: "Reply Threads"
  },
  saves: {
    key: "saves",
    tabId: "engagement_saves",
    title: "Bookmark Saves Intelligence",
    shortLabel: "Bookmark Saves",
    subtitle: "High-intent retention signal, VIP content save demand, save-to-like ratio & download pull-through.",
    icon: Bookmark,
    toneColor: "#fbbf24",
    exportDataset: "engagement_saves",
    secondaryLabel: "VIP Saves"
  },
  follows: {
    key: "follows",
    tabId: "engagement_follows",
    title: "Creator Follows & Funnel Intelligence",
    shortLabel: "Creator Follows",
    subtitle: "Creator audience velocity, follower-to-VIP subscription conversion, network concentration & upsells.",
    icon: Users,
    toneColor: "#4ade80",
    exportDataset: "engagement_follows",
    secondaryLabel: "Unique Creators"
  }
};

function formatRelTime(dateStr) {
  if (!dateStr) return "—";
  const sec = Math.max(1, Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

function getCountryFlag(code) {
  if (!code || code.length !== 2 || code === "XX" || code === "UNKNOWN") return "🌐";
  try {
    return code
      .toUpperCase()
      .split("")
      .map((c) => String.fromCodePoint(c.charCodeAt(0) + 127397))
      .join("");
  } catch {
    return "🌐";
  }
}

function getThumbSrc(cloudflareId, chatId, messageId) {
  if (cloudflareId && cloudflareId !== "none" && !String(cloudflareId).startsWith("r2:")) {
    return `https://videodelivery.net/${String(cloudflareId).split("?")[0]}/thumbnails/thumbnail.jpg?time=1s&height=160`;
  }
  if (chatId && messageId) {
    return `${APP_CONFIG.apiUrl}/api/thumbnail?chat_id=${encodeURIComponent(chatId)}&message_id=${encodeURIComponent(messageId)}`;
  }
  return "/assets/default-avatar.png";
}

function TrajectoryChart({ data = [], accentColor }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div style={{ padding: "40px 16px", textAlign: "center", color: CF.textMuted, fontSize: "13px" }}>
        No trajectory points recorded for this timeframe.
      </div>
    );
  }

  const width = 760;
  const height = 210;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const maxVal = Math.max(4, ...data.map((d) => Number(d.total || 0)));

  const xPos = (i) => (data.length <= 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW);
  const yPos = (val) => padT + innerH - (Math.max(0, Number(val || 0)) / maxVal) * innerH;

  const totalPath = data.map((d, i) => `${i === 0 ? "M" : "L"} ${xPos(i).toFixed(1)} ${yPos(d.total).toFixed(1)}`).join(" ");
  const organicPath = data.map((d, i) => `${i === 0 ? "M" : "L"} ${xPos(i).toFixed(1)} ${yPos(d.organic).toFixed(1)}`).join(" ");
  const organicArea = `${organicPath} L ${xPos(data.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${xPos(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const yTicks = [0, 0.5, 1].map((t) => Math.round(maxVal * t));
  const hovered = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const labelStride = Math.max(1, Math.ceil(data.length / 8));

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", overflow: "visible", display: "block" }}>
        <defs>
          <linearGradient id="nhmEngOrganicGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((tv, idx) => {
          const yy = yPos(tv);
          return (
            <g key={idx}>
              <line x1={padL} y1={yy} x2={width - padR} y2={yy} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
              <text x={padL - 8} y={yy + 4} textAnchor="end" fill={CF.textMuted} fontSize="10" fontFamily={CF.mono}>
                {tv >= 1000 ? `${(tv / 1000).toFixed(1)}k` : tv}
              </text>
            </g>
          );
        })}

        <path d={organicArea} fill="url(#nhmEngOrganicGrad)" />
        <path d={totalPath} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.6" strokeDasharray="4 3" />
        <path d={organicPath} fill="none" stroke={accentColor} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />

        {data.map((d, i) => {
          const cx = xPos(i);
          const cy = yPos(d.organic);
          return (
            <g key={d.date || i}>
              {i % labelStride === 0 && (
                <text x={cx} y={height - 8} textAnchor="middle" fill={CF.textMuted} fontSize="10" fontFamily={CF.mono}>
                  {d.label}
                </text>
              )}
              <rect
                x={cx - innerW / Math.max(data.length * 2, 12)}
                y={padT}
                width={innerW / Math.max(data.length, 6)}
                height={innerH}
                fill="transparent"
                style={{ cursor: "crosshair" }}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              />
              {hoverIdx === i && (
                <>
                  <line x1={cx} y1={padT} x2={cx} y2={padT + innerH} stroke="rgba(255,255,255,0.18)" />
                  <circle cx={cx} cy={yPos(d.total)} r="3.5" fill="#9ca3af" />
                  <circle cx={cx} cy={cy} r="4.5" fill={accentColor} stroke="#0a0b0d" strokeWidth="1.5" />
                </>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div
          style={{
            position: "absolute",
            top: 8,
            right: 12,
            background: "rgba(17, 18, 21, 0.96)",
            border: `1px solid ${CF.borderStrong}`,
            borderRadius: "10px",
            padding: "8px 12px",
            fontSize: "11px",
            fontFamily: CF.mono,
            pointerEvents: "none",
            boxShadow: "0 8px 24px rgba(0,0,0,0.5)"
          }}
        >
          <div style={{ color: CF.textPrimary, fontWeight: "700", marginBottom: "4px" }}>{hovered.label} ({hovered.date})</div>
          <div style={{ color: accentColor }}>Organic Humans: {Number(hovered.organic || 0).toLocaleString()}</div>
          <div style={{ color: CF.textSecondary }}>Userbot Fleet: {Number(hovered.userbot || 0).toLocaleString()}</div>
          <div style={{ color: CF.textMuted }}>Total: {Number(hovered.total || 0).toLocaleString()} • VIP actors: {Number(hovered.vip_actors || 0).toLocaleString()}</div>
        </div>
      )}
    </div>
  );
}

function HourlyHeatmap({ hours = [], accentColor }) {
  const maxVal = Math.max(1, ...hours.map((h) => Number(h.organic || h.total || 0)));
  const peakHour = hours.reduce((best, cur) => (cur.organic > (best?.organic ?? -1) ? cur : best), null);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px" }}>
        <span style={{ color: CF.textSecondary }}>
          Peak Organic Hour:{" "}
          <strong style={{ color: CF.textPrimary, fontFamily: CF.mono }}>
            {peakHour ? `${String(peakHour.hour).padStart(2, "0")}:00 UTC (${peakHour.organic.toLocaleString()})` : "—"}
          </strong>
        </span>
        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>24H DISTRIBUTION</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24, minmax(0, 1fr))", gap: "3px", alignItems: "end", height: "86px", paddingTop: "8px" }}>
        {hours.map((h) => {
          const val = Number(h.organic || 0);
          const pct = Math.max(6, Math.round((val / maxVal) * 100));
          const isPeak = peakHour && h.hour === peakHour.hour && val > 0;
          return (
            <div
              key={h.hour}
              title={`${String(h.hour).padStart(2, "0")}:00 UTC — ${val.toLocaleString()} organic / ${Number(h.total || 0).toLocaleString()} total`}
              style={{
                height: `${pct}%`,
                borderRadius: "4px 4px 2px 2px",
                background: isPeak ? accentColor : val > 0 ? "rgba(120, 178, 224, 0.35)" : "rgba(255,255,255,0.06)",
                transition: `height 0.25s ${CF.ease}`
              }}
            />
          );
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono }}>
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
    </div>
  );
}

function SegmentBars({ title, icon: IconComp, items = [], labelKey, valueKey = "actions", emptyText, onRowClick }) {
  const maxVal = Math.max(1, ...items.map((x) => Number(x[valueKey] || 0)));
  return (
    <div style={cfStyles.card}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
        {IconComp && <IconComp size={15} color={CF.accent} />}
        <h3 style={{ margin: 0, fontSize: "13.5px", fontWeight: "600", color: CF.textPrimary }}>{title}</h3>
      </div>
      {items.length === 0 ? (
        <div style={{ padding: "18px 8px", textAlign: "center", fontSize: "12px", color: CF.textMuted }}>{emptyText || "No data in window."}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {items.slice(0, 7).map((item, idx) => {
            const label = String(item[labelKey] || "Unknown");
            const val = Number(item[valueKey] || 0);
            const pct = Math.max(2, Math.round((val / maxVal) * 100));
            return (
              <div
                key={`${label}-${idx}`}
                onClick={() => onRowClick && onRowClick(item)}
                style={{ cursor: onRowClick ? "pointer" : "default" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", marginBottom: "4px" }}>
                  <span style={{ color: CF.textPrimary, fontWeight: "500", textTransform: labelKey === "device" || labelKey === "category" ? "capitalize" : "none" }}>
                    {labelKey === "country" ? `${getCountryFlag(label)} ${label}` : label}
                  </span>
                  <span style={{ color: CF.textSecondary, fontFamily: CF.mono, fontSize: "11px" }}>
                    {val.toLocaleString()} ({item.share_pct}%)
                  </span>
                </div>
                <div style={{ height: "5px", borderRadius: "9999px", background: CF.bgCanvas, overflow: "hidden" }}>
                  <div style={{ width: `${pct}%`, height: "100%", borderRadius: "9999px", background: idx === 0 ? CF.accent : "#64748b" }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminEngagementTab({
  type = "likes",
  onSelectType,
  onBackToOverview,
  onInspectUser,
  onOpenExport
}) {
  const cfg = ENGAGEMENT_TAB_CONFIG[type] || ENGAGEMENT_TAB_CONFIG.likes;
  const IconMain = cfg.icon;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [timeframe, setTimeframe] = useState("30d");
  const [actorFilter, setActorFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [deletingCommentId, setDeletingCommentId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setDebouncedSearch(searchInput.trim());
    }, 320);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
    setCategoryFilter("all");
  }, [type]);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = localStorage.getItem("token");
      const params = new URLSearchParams({
        timeframe,
        actor: actorFilter,
        category: categoryFilter,
        page: String(page),
        limit: "25"
      });
      if (debouncedSearch) params.set("search", debouncedSearch);

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engagement/${encodeURIComponent(cfg.key)}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || "Failed to load engagement analytics");
      }
      const payload = await res.json();
      setData(payload);
    } catch (err) {
      setError(err.message || "Error loading engagement telemetry");
    } finally {
      setLoading(false);
    }
  }, [cfg.key, timeframe, actorFilter, categoryFilter, debouncedSearch, page]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handleDeleteComment = async (commentId) => {
    const ok = await showConfirm({
      title: "Delete Comment",
      message: `Permanently delete comment #${commentId} and update video comment count?`,
      confirmText: "Delete",
      destructive: true
    });
    if (!ok) return;
    setDeletingCommentId(commentId);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/engagement/comments/${commentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Failed to delete comment");
      showToast("Comment removed cleanly", "success");
      fetchAnalytics();
    } catch (err) {
      showToast(err.message || "Delete failed", "error");
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleExport = () => {
    if (!onOpenExport) return;
    onOpenExport({
      dataset: cfg.exportDataset,
      filters: {
        timeframe,
        actor: actorFilter,
        category: categoryFilter,
        search: debouncedSearch
      },
      currentViewRows: data?.stream || [],
      totalMatchingCount: data?.pagination?.total || 0
    });
  };

  const summary = data?.summary || {};
  const trajectory = data?.trajectory || [];
  const hourly = data?.hourly_heatmap || [];
  const categories = data?.category_breakdown || [];
  const segments = data?.audience_segments || { tiers: [], countries: [], devices: [] };
  const topVideos = data?.top_videos || [];
  const topCreators = data?.top_creators || [];
  const opportunities = data?.opportunities || [];
  const powerUsers = data?.power_users || [];
  const insights = data?.insights || [];
  const stream = data?.stream || [];
  const pagination = data?.pagination || { total: 0, page: 1, totalPages: 1 };

  const kpiCards = useMemo(() => {
    const growthBadge =
      summary.growth_pct !== null && summary.growth_pct !== undefined
        ? `${summary.growth_pct >= 0 ? "+" : ""}${summary.growth_pct}% vs prior`
        : "Selected window";

    const list = [
      {
        label: `${cfg.shortLabel} (${timeframe.toUpperCase()})`,
        value: Number(summary.period_total || 0).toLocaleString(),
        sub: `All-time: ${Number(summary.all_time_total || 0).toLocaleString()} • ${growthBadge}`,
        accent: true
      },
      {
        label: "Organic Human vs Fleet",
        value: `${Number(summary.organic_share_pct || 0)}% Organic`,
        sub: `${Number(summary.period_organic || 0).toLocaleString()} humans • ${Number(summary.period_userbot || 0).toLocaleString()} userbots`
      },
      {
        label: "24h / 7d Velocity",
        value: `+${Number(summary.vel_24h || 0).toLocaleString()}`,
        sub: `${Number(summary.vel_24h_organic || 0).toLocaleString()} organic today • ${Number(summary.vel_7d || 0).toLocaleString()} in 7d`
      },
      {
        label: "Unique Actors & VIP Share",
        value: Number(summary.unique_actors || 0).toLocaleString(),
        sub: `${summary.vip_actor_share_pct || 0}% VIP members • ${summary.avg_actions_per_actor || 0} avg/user`
      }
    ];

    if (cfg.key === "likes") {
      list.push(
        {
          label: "Like-to-View Resonance",
          value: `${summary.conversion_rate_pct || 0}%`,
          sub: `Across ${Number(summary.unique_targets || 0).toLocaleString()} liked clips (${summary.vip_content_share_pct || 0}% VIP)`
        },
        {
          label: "Bookmark & Download Funnel",
          value: `${summary.bookmark_overlap_pct || 0}% Saved`,
          sub: `${Number(summary.bookmark_overlap_count || 0).toLocaleString()} also saved • ${Number(summary.download_overlap_count || 0).toLocaleString()} downloaded`
        }
      );
    } else if (cfg.key === "comments") {
      list.push(
        {
          label: "Reply Thread Depth",
          value: `${summary.reply_ratio_pct || 0}% Replies`,
          sub: `${Number(summary.root_count || 0).toLocaleString()} root • ${Number(summary.reply_count || 0).toLocaleString()} replies`
        },
        {
          label: "Media & Quality Signal",
          value: `${Number(summary.media_comment_count || 0).toLocaleString()} Media`,
          sub: `Avg ${summary.avg_comment_length || 0} chars • ${Number(summary.total_comment_likes || 0).toLocaleString()} comment likes`
        }
      );
    } else if (cfg.key === "saves") {
      list.push(
        {
          label: "Save-to-Like Intent Ratio",
          value: `${summary.save_to_like_ratio_pct || 0}%`,
          sub: `${summary.vip_content_share_pct || 0}% saved on VIP clips • ${Number(summary.unique_targets || 0).toLocaleString()} videos`
        },
        {
          label: "Download Pull-Through",
          value: `${summary.download_overlap_pct || 0}% Downloaded`,
          sub: `${Number(summary.download_overlap_count || 0).toLocaleString()} saves converted into file downloads`
        }
      );
    } else {
      list.push(
        {
          label: "Follow → VIP Sub Conversion",
          value: `${summary.sub_conversion_pct || 0}%`,
          sub: `${Number(summary.sub_converted_pairs || 0).toLocaleString()} follow pairs active in VIP subs`
        },
        {
          label: "Creator Graph Concentration",
          value: `${summary.top10_concentration_pct || 0}% Top-10`,
          sub: `${summary.managed_share_pct || 0}% Telegram Managed • ${summary.web_share_pct || 0}% Web Creators`
        }
      );
    }
    return list;
  }, [cfg, summary, timeframe]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Top Breadcrumb + Sibling Lens Switcher */}
      <div style={{ ...cfStyles.card, padding: "16px 20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {onBackToOverview && (
              <button
                type="button"
                onClick={onBackToOverview}
                style={{ ...cfStyles.btnSecondary, padding: "7px 12px" }}
                title="Return to Platform Overview"
              >
                <ArrowLeft size={14} />
                <span>Overview</span>
              </button>
            )}
            <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: CF.bgElevated, border: `1px solid ${CF.borderStrong}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <IconMain size={17} color={cfg.toneColor} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: "700", color: CF.textPrimary }}>{cfg.title}</h2>
              <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: CF.textMuted }}>{cfg.subtitle}</p>
            </div>
          </div>

          {/* Sibling Engagement Switcher Pills */}
          <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", background: CF.bgCanvas, padding: "4px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}` }}>
            {Object.values(ENGAGEMENT_TAB_CONFIG).map((item) => {
              const TabIcon = item.icon;
              const isCur = item.key === cfg.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectType && onSelectType(item.tabId)}
                  style={{
                    ...cfSegmentBtnStyle(isCur),
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "6px 12px"
                  }}
                >
                  <TabIcon size={12} color={isCur ? item.toneColor : CF.textMuted} />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Filter Toolbar */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between", paddingTop: "12px", borderTop: `1px solid ${CF.borderSubtle}` }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
            {/* Timeframe */}
            <div style={{ display: "flex", gap: "3px", background: CF.bgCanvas, padding: "3px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}` }}>
              {[
                { id: "24h", label: "24H" },
                { id: "7d", label: "7D" },
                { id: "30d", label: "30D" },
                { id: "90d", label: "90D" },
                { id: "all", label: "ALL" }
              ].map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => { setPage(1); setTimeframe(tf.id); }}
                  style={{ ...cfSegmentBtnStyle(timeframe === tf.id), padding: "5px 10px", fontFamily: CF.mono, fontSize: "11px" }}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Organic vs Automation Split */}
            <div style={{ display: "flex", gap: "3px", background: CF.bgCanvas, padding: "3px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}` }}>
              {[
                { id: "all", label: "All Users" },
                { id: "organic", label: "Organic Humans" },
                { id: "userbot", label: "Userbot Fleet" }
              ].map((af) => (
                <button
                  key={af.id}
                  type="button"
                  onClick={() => { setPage(1); setActorFilter(af.id); }}
                  style={{ ...cfSegmentBtnStyle(actorFilter === af.id), padding: "5px 11px", fontSize: "11px" }}
                >
                  {af.label}
                </button>
              ))}
            </div>

            {/* Niche / Category Select */}
            <select
              value={categoryFilter}
              onChange={(e) => { setPage(1); setCategoryFilter(e.target.value); }}
              style={cfStyles.select}
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.category} ({c.count.toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, borderRadius: "9999px", padding: "6px 12px", minWidth: "210px" }}>
              <Search size={13} color={CF.textMuted} />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={cfg.key === "comments" ? "Search user, video, comment..." : "Search user, creator, video..."}
                style={{ background: "transparent", border: "none", outline: "none", color: CF.textPrimary, fontSize: "12px", width: "100%" }}
              />
            </div>
            <button type="button" onClick={fetchAnalytics} disabled={loading} style={cfStyles.btnSecondary}>
              <RefreshCw size={13} style={{ animation: loading ? "spin 1s linear infinite" : "none" }} />
              <span>Refresh</span>
            </button>
            <button type="button" onClick={handleExport} style={{ ...cfStyles.btnPrimary, padding: "7px 14px" }}>
              <FileDown size={13} />
              <span>Export</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div style={{ ...cfStyles.card, borderColor: CF.dangerBorder, background: CF.dangerBg, color: CF.danger, fontSize: "13px" }}>
          {error}
        </div>
      )}

      {/* Executive Business Growth Takeaways */}
      {insights.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "10px" }}>
          {insights.map((ins, i) => (
            <div
              key={i}
              style={{
                background: ins.tone === "warning" ? CF.warningBg : ins.tone === "success" ? CF.successBg : CF.accentBg,
                border: `1px solid ${ins.tone === "warning" ? CF.warningBorder : ins.tone === "success" ? CF.successBorder : CF.accentBorder}`,
                borderRadius: "14px",
                padding: "13px 16px"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: "700", color: CF.textPrimary, marginBottom: "4px" }}>
                <Zap size={13} color={ins.tone === "warning" ? CF.warning : ins.tone === "success" ? CF.success : CF.accent} />
                <span>{ins.title}</span>
              </div>
              <div style={{ fontSize: "12px", color: CF.textSecondary, lineHeight: "1.45" }}>{ins.detail}</div>
            </div>
          ))}
        </div>
      )}

      {/* 6-Card Business KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
        {kpiCards.map((k, idx) => (
          <div key={idx} style={{ ...cfStyles.card, padding: "16px 18px" }}>
            <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.05em" }}>{k.label}</div>
            <div style={{ fontSize: "21px", fontWeight: "700", color: k.accent ? cfg.toneColor : CF.textPrimary, margin: "6px 0 4px 0", fontFamily: CF.mono }}>
              {k.value}
            </div>
            <div style={{ fontSize: "11.5px", color: CF.textSecondary }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Trajectory + 24H Peak Activity Heatmap */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "16px" }}>
        <div style={cfStyles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <BarChart3 size={15} color={cfg.toneColor} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                {cfg.shortLabel} Velocity Trajectory
              </h3>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
              <span style={{ color: cfg.toneColor }}>● Organic</span>
              <span>┄ Total</span>
            </div>
          </div>
          <TrajectoryChart data={trajectory} accentColor={cfg.toneColor} />
        </div>

        <div style={cfStyles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Clock size={15} color={CF.accent} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                Time-of-Day Engagement Rhythm (UTC)
              </h3>
            </div>
          </div>
          <HourlyHeatmap hours={hourly} accentColor={cfg.toneColor} />
          <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: `1px solid ${CF.borderSubtle}`, display: "flex", justifyContent: "space-between", fontSize: "12px", color: CF.textSecondary }}>
            <span>Verified Email Actors: <strong style={{ color: CF.textPrimary, fontFamily: CF.mono }}>{Number(summary.verified_actors || 0).toLocaleString()}</strong></span>
            <span>VIP Actors: <strong style={{ color: CF.accent, fontFamily: CF.mono }}>{Number(summary.vip_actors || 0).toLocaleString()}</strong></span>
          </div>
        </div>
      </div>

      {/* 4-Column Segmentation Strip: Category Demand, Account Tiers, Geos, Devices */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px" }}>
        <SegmentBars
          title={cfg.key === "follows" ? "Creator Niche Demand" : "Category Demand Share"}
          icon={Sparkles}
          items={categories}
          labelKey="category"
          valueKey="count"
          onRowClick={(c) => { setPage(1); setCategoryFilter(c.category); }}
        />
        <SegmentBars
          title="Actor Tier Attribution"
          icon={Crown}
          items={segments.tiers}
          labelKey="label"
          valueKey="actions"
        />
        <SegmentBars
          title="Top Human Geographies"
          icon={Globe}
          items={segments.countries}
          labelKey="country"
          valueKey="actions"
        />
        <SegmentBars
          title="Human Signup Devices"
          icon={Smartphone}
          items={segments.devices}
          labelKey="device"
          valueKey="actions"
        />
      </div>

      {/* Top Creators + Monetization Funnel + Power Users */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: "16px" }}>
        {/* Top Creators Receiving Engagement & Monetization Conversion */}
        <div style={cfStyles.tableContainer}>
          <div style={cfStyles.panelHeader}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Crown size={15} color={CF.accent} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                Creator Conversion & Growth Leaderboard
              </h3>
            </div>
            {opportunities.length > 0 && (
              <CfStatusPill tone="warning" label={`${opportunities.length} UPSELL OPS`} mono />
            )}
          </div>
          <div className="admin-table-scroll" style={{ overflowX: "auto" }}>
            <table className="cf-table" style={cfStyles.table}>
              <thead>
                <tr>
                  <th style={cfStyles.th}>Creator</th>
                  <th style={cfStyles.th}>Organic / Total</th>
                  <th style={cfStyles.th}>VIP Subs</th>
                  <th style={cfStyles.th}>Conv %</th>
                  <th style={cfStyles.th}>Price</th>
                </tr>
              </thead>
              <tbody>
                {topCreators.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ ...cfStyles.td, textAlign: "center", color: CF.textMuted, padding: "28px" }}>
                      No creator engagement data matches current filters.
                    </td>
                  </tr>
                ) : (
                  topCreators.map((c) => {
                    const isUpsell = !c.is_managed && Number(c.organic_actions || 0) >= 3 && (Number(c.active_subs || 0) === 0 || Number(c.subscription_price || 0) === 0);
                    return (
                      <tr key={c.creator_id} style={cfStyles.tr}>
                        <td style={cfStyles.td}>
                          <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                            <img
                              src={c.avatar_url || "/assets/default-avatar.png"}
                              alt=""
                              style={{ width: "30px", height: "30px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                              onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                            />
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "4px", fontWeight: "600", fontSize: "12.5px" }}>
                                <span>{c.display_name || c.username}</span>
                                {c.is_verified && <TwitterVerifiedBadge size={12} />}
                              </div>
                              <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                                @{c.username} • {c.is_managed ? "TG" : "WEB"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                          <strong style={{ color: cfg.toneColor }}>{Number(c.organic_actions || 0).toLocaleString()}</strong>
                          <span style={{ color: CF.textMuted }}> / {Number(c.period_actions || 0).toLocaleString()}</span>
                        </td>
                        <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                          {Number(c.active_subs || 0).toLocaleString()}
                        </td>
                        <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                          {isUpsell ? (
                            <span style={{ ...cfBadgeStyle("warning"), fontSize: "10px", padding: "2px 7px" }}>Upsell</span>
                          ) : (
                            <span>{c.paid_sub_conversion_pct || 0}%</span>
                          )}
                        </td>
                        <td style={{ ...cfStyles.td, fontFamily: CF.mono, color: CF.textSecondary }}>
                          {c.subscription_price > 0 ? `${c.subscription_price}★` : "Free"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* High-Intent Power Users (Click to open User Behavior Dossier) */}
        <div style={cfStyles.tableContainer}>
          <div style={cfStyles.panelHeader}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Users size={15} color={CF.accent} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                High-Intent Power Users & Advocates
              </h3>
            </div>
            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>CLICK USER FOR DOSSIER</span>
          </div>
          <div className="admin-table-scroll" style={{ overflowX: "auto" }}>
            <table className="cf-table" style={cfStyles.table}>
              <thead>
                <tr>
                  <th style={cfStyles.th}>User</th>
                  <th style={cfStyles.th}>Actions</th>
                  <th style={cfStyles.th}>Tier / Stars</th>
                  <th style={cfStyles.th}>Geo / Subs</th>
                  <th style={cfStyles.th}>Last Seen</th>
                </tr>
              </thead>
              <tbody>
                {powerUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ ...cfStyles.td, textAlign: "center", color: CF.textMuted, padding: "28px" }}>
                      No active users in this filter window.
                    </td>
                  </tr>
                ) : (
                  powerUsers.map((u) => (
                    <tr
                      key={u.user_id}
                      onClick={() => onInspectUser && u.user_id && onInspectUser(u.user_id)}
                      style={{ ...cfStyles.tr, cursor: onInspectUser && u.user_id ? "pointer" : "default" }}
                      title="Inspect User Behavioral Dossier"
                    >
                      <td style={cfStyles.td}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <img
                            src={u.avatar_url || "/assets/default-avatar.png"}
                            alt=""
                            style={{ width: "28px", height: "28px", borderRadius: "50%", objectFit: "cover" }}
                            onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                          />
                          <div>
                            <div style={{ fontWeight: "600", fontSize: "12.5px", color: CF.textPrimary }}>
                              @{u.username || `user_${u.user_id}`}
                            </div>
                            <div style={{ fontSize: "10.5px", color: CF.textMuted }}>
                              {u.is_userbot ? "🤖 Userbot" : u.email_verified ? "Verified Human" : "Unverified"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontWeight: "700", color: cfg.toneColor }}>
                        {Number(u.period_actions || 0).toLocaleString()}
                      </td>
                      <td style={cfStyles.td}>
                        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                          {u.is_userbot ? (
                            <CfStatusPill tone="neutral" label="BOT" mono />
                          ) : u.is_premium ? (
                            <CfStatusPill tone="accent" label="VIP" mono />
                          ) : (
                            <span style={{ ...cfBadgeStyle("neutral"), fontSize: "10px" }}>FREE</span>
                          )}
                          <span style={{ fontSize: "11px", color: CF.textSecondary, fontFamily: CF.mono }}>{Number(u.stars_balance || 0)}★</span>
                        </div>
                      </td>
                      <td style={{ ...cfStyles.td, fontSize: "11.5px", color: CF.textSecondary, fontFamily: CF.mono }}>
                        {getCountryFlag(u.signup_country)} {u.signup_country || "??"} • {u.creator_subs_count || 0} subs
                      </td>
                      <td style={{ ...cfStyles.td, fontSize: "11.5px", color: CF.textMuted, fontFamily: CF.mono }}>
                        {formatRelTime(u.last_action_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Top Performing Videos (For Likes, Comments, Saves) */}
      {cfg.key !== "follows" && (
        <div style={cfStyles.tableContainer}>
          <div style={cfStyles.panelHeader}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Video size={15} color={cfg.toneColor} />
              <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                Top Performing Content by {cfg.shortLabel}
              </h3>
            </div>
            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
              TOP {topVideos.length} CLIPS IN WINDOW
            </span>
          </div>
          <div className="admin-table-scroll" style={{ overflowX: "auto" }}>
            <table className="cf-table" style={{ ...cfStyles.table, minWidth: "900px" }}>
              <thead>
                <tr>
                  <th style={cfStyles.th}>Video Clip</th>
                  <th style={cfStyles.th}>Creator</th>
                  <th style={cfStyles.th}>Category</th>
                  <th style={cfStyles.th}>Period Actions</th>
                  <th style={cfStyles.th}>Conv vs Views</th>
                  <th style={cfStyles.th}>All-Time Signal Funnel</th>
                </tr>
              </thead>
              <tbody>
                {topVideos.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ ...cfStyles.td, textAlign: "center", color: CF.textMuted, padding: "28px" }}>
                      No video interactions match these filters.
                    </td>
                  </tr>
                ) : (
                  topVideos.map((v) => (
                    <tr key={v.message_id} style={cfStyles.tr}>
                      <td style={cfStyles.td}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", maxWidth: "300px" }}>
                          <img
                            src={getThumbSrc(v.cloudflare_id, v.chat_id, v.message_id)}
                            alt=""
                            style={{ width: "36px", height: "48px", borderRadius: "6px", objectFit: "cover", background: CF.bgElevated, flexShrink: 0 }}
                            onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: "600", fontSize: "12.5px", color: CF.textPrimary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {v.caption || "Untitled clip"}
                            </div>
                            <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                              #{v.message_id} • {Number(v.views || 0).toLocaleString()} views
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "12px" }}>
                        @{v.creator_username}
                      </td>
                      <td style={cfStyles.td}>
                        <span style={cfCategoryBadgeStyle(v.category)}>{v.category}</span>
                      </td>
                      <td style={{ ...cfStyles.td, fontFamily: CF.mono }}>
                        <strong style={{ color: cfg.toneColor }}>{Number(v.organic_actions || 0).toLocaleString()}</strong>
                        <span style={{ color: CF.textMuted }}> / {Number(v.period_actions || 0).toLocaleString()}</span>
                      </td>
                      <td style={{ ...cfStyles.td, fontFamily: CF.mono, color: CF.accent }}>
                        {v.action_rate_pct}%
                      </td>
                      <td style={{ ...cfStyles.td, fontSize: "11.5px", fontFamily: CF.mono, color: CF.textSecondary }}>
                        ❤ {v.all_likes} • ★ {v.all_saves} • 💬 {v.all_comments} • ⬇ {v.all_downloads}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Chronological Searchable Audit Stream */}
      <div style={cfStyles.tableContainer}>
        <div style={cfStyles.panelHeader}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <IconMain size={15} color={cfg.toneColor} />
            <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
              Live Chronological {cfg.shortLabel} Telemetry Stream
            </h3>
          </div>
          <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
            {Number(pagination.total || 0).toLocaleString()} MATCHING EVENTS
          </span>
        </div>
        <div className="admin-table-scroll" style={{ overflowX: "auto" }}>
          <table className="cf-table" style={{ ...cfStyles.table, minWidth: "960px" }}>
            <thead>
              <tr>
                <th style={cfStyles.th}>Actor</th>
                <th style={cfStyles.th}>Attribution & Geo</th>
                <th style={cfStyles.th}>{cfg.key === "follows" ? "Followed Creator" : cfg.key === "comments" ? "Comment & Target Video" : "Target Video"}</th>
                <th style={cfStyles.th}>Funnel Signal</th>
                <th style={cfStyles.th}>Timestamp</th>
                {cfg.key === "comments" && <th style={cfStyles.th}>Moderate</th>}
              </tr>
            </thead>
            <tbody>
              {loading && stream.length === 0 ? (
                <tr>
                  <td colSpan={cfg.key === "comments" ? 6 : 5} style={{ ...cfStyles.td, textAlign: "center", padding: "36px", color: CF.textMuted }}>
                    Loading engagement telemetry...
                  </td>
                </tr>
              ) : stream.length === 0 ? (
                <tr>
                  <td colSpan={cfg.key === "comments" ? 6 : 5} style={{ ...cfStyles.td, textAlign: "center", padding: "36px", color: CF.textMuted }}>
                    No events found for the selected filters.
                  </td>
                </tr>
              ) : (
                stream.map((row) => (
                  <tr key={`${cfg.key}-${row.event_id}`} style={cfStyles.tr}>
                    <td style={cfStyles.td}>
                      <div
                        onClick={() => onInspectUser && row.user_id && onInspectUser(row.user_id)}
                        style={{ display: "flex", alignItems: "center", gap: "8px", cursor: onInspectUser && row.user_id ? "pointer" : "default" }}
                        title="Open User Behavior Dossier"
                      >
                        <img
                          src={row.actor_avatar_url || "/assets/default-avatar.png"}
                          alt=""
                          style={{ width: "28px", height: "28px", borderRadius: "50%", objectFit: "cover" }}
                          onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                        />
                        <div>
                          <div style={{ fontWeight: "600", fontSize: "12.5px", color: CF.textPrimary }}>
                            {row.actor_display_name || row.actor_username || `user_${row.user_id}`}
                          </div>
                          <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                            @{row.actor_username || row.user_id}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={cfStyles.td}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        {row.actor_is_userbot ? (
                          <CfStatusPill tone="neutral" label="USERBOT" mono />
                        ) : row.actor_is_premium ? (
                          <CfStatusPill tone="accent" label="VIP HUMAN" mono />
                        ) : (
                          <CfStatusPill tone="success" label="ORGANIC" mono />
                        )}
                        <span style={{ fontSize: "11px", color: CF.textSecondary, fontFamily: CF.mono }}>
                          {getCountryFlag(row.actor_country)} {row.actor_country || "??"} • {row.actor_device || "web"}
                        </span>
                      </div>
                    </td>
                    <td style={{ ...cfStyles.td, maxWidth: "360px" }}>
                      {cfg.key === "follows" ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontWeight: "600", fontFamily: CF.mono, color: CF.textPrimary }}>@{row.creator_username || row.target_creator_id}</span>
                          {row.creator_is_verified && <TwitterVerifiedBadge size={12} />}
                          <span style={{ ...cfBadgeStyle(row.creator_is_managed ? "neutral" : "accent"), fontSize: "10px" }}>
                            {row.creator_category || "Creator"} • {row.creator_is_managed ? "TG" : "WEB"}
                          </span>
                        </div>
                      ) : (
                        <div>
                          {cfg.key === "comments" && (
                            <div style={{ fontSize: "12.5px", color: CF.textPrimary, marginBottom: "4px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                              {row.comment_parent_id && <span style={{ color: CF.accent, fontFamily: CF.mono, marginRight: "5px" }}>↳ Reply:</span>}
                              {row.comment_content}
                              {row.comment_media_url && (
                                <span style={{ ...cfBadgeStyle("accent"), marginLeft: "6px", fontSize: "10px", padding: "1px 6px" }}>
                                  <ImageIcon size={10} /> Media
                                </span>
                              )}
                            </div>
                          )}
                          <div style={{ fontSize: "11.5px", color: CF.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <span style={{ ...cfCategoryBadgeStyle(row.video_category), marginRight: "6px", fontSize: "10px" }}>{row.video_category}</span>
                            {row.video_caption || `#${row.message_id}`} <span style={{ color: CF.textMuted }}>by @{row.creator_username || "creator"}</span>
                          </div>
                        </div>
                      )}
                    </td>
                    <td style={cfStyles.td}>
                      {cfg.key === "follows" && (
                        row.has_subscribed ? <CfStatusPill tone="success" label="CONVERTED VIP SUB" mono /> : <span style={{ fontSize: "11.5px", color: CF.textMuted }}>Free Follower</span>
                      )}
                      {cfg.key === "saves" && (
                        row.converted_download ? <CfStatusPill tone="success" label="DOWNLOADED" mono /> : <span style={{ fontSize: "11.5px", color: CF.textMuted }}>Saved in Library</span>
                      )}
                      {cfg.key === "likes" && (
                        row.also_saved ? <CfStatusPill tone="accent" label="LIKED + SAVED" mono /> : <span style={{ fontSize: "11.5px", color: CF.textMuted }}>{Number(row.video_views || 0).toLocaleString()} views</span>
                      )}
                      {cfg.key === "comments" && (
                        <span style={{ fontSize: "11.5px", fontFamily: CF.mono, color: CF.textSecondary }}>👍 {row.comment_likes || 0} likes</span>
                      )}
                    </td>
                    <td style={{ ...cfStyles.td, fontFamily: CF.mono, fontSize: "11.5px", color: CF.textMuted, whiteSpace: "nowrap" }}>
                      <div>{formatRelTime(row.created_at)}</div>
                      <div style={{ fontSize: "10px" }}>{new Date(row.created_at).toLocaleString()}</div>
                    </td>
                    {cfg.key === "comments" && (
                      <td style={cfStyles.td}>
                        <button
                          type="button"
                          disabled={deletingCommentId === row.event_id}
                          onClick={() => handleDeleteComment(row.event_id)}
                          style={{ ...cfStyles.iconBtn, borderColor: CF.dangerBorder, color: CF.danger }}
                          title="Delete Comment"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div style={cfStyles.paginationBar}>
          <span style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
            Page {pagination.page} of {pagination.totalPages} ({Number(pagination.total || 0).toLocaleString()} rows)
          </span>
          <div style={{ display: "flex", gap: "6px" }}>
            <button type="button" disabled={page <= 1} onClick={() => setPage(1)} style={page <= 1 ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}>
              <ChevronsLeft size={14} />
            </button>
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} style={page <= 1 ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}>
              <ChevronLeft size={14} />
            </button>
            <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))} style={page >= pagination.totalPages ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}>
              <ChevronRight size={14} />
            </button>
            <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage(pagination.totalPages)} style={page >= pagination.totalPages ? cfStyles.pageBtnDisabled : cfStyles.pageBtn}>
              <ChevronsRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
