import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { 
  LayoutDashboard, Users, CreditCard, LogOut, TrendingUp, ShieldCheck, 
  Clock, RefreshCw, UploadCloud, Video, Search, Edit3, Trash2, ChevronUp, ChevronDown, X, AlertTriangle, Menu,
  PlayCircle, Eye, PieChart, Activity, Star, Percent, Sparkles, CheckCircle, Heart, ExternalLink, DollarSign,
  Flag, ShieldAlert, BarChart3, Database, Layers, ArrowUpRight, Check,
  Radio, Music, Calendar, Play, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ArrowRightLeft,
  FileText, MessageSquare, Send, Zap, Tag, Loader2, Download, FileDown, Bot, Brain,
  PanelLeftClose, PanelLeftOpen, KeyRound, Globe
} from "lucide-react";
import AdminUpload from "./AdminUpload"; 
import AdminDownloadsTab from "./AdminDownloadsTab"; 
import AdminEngagementTab from "./AdminEngagementTab";
import AdminUserbotsTab from "./AdminUserbotsTab";
import AdminUserBehaviorTab, { UserBehaviorDossierModal } from "./AdminUserBehaviorTab";
import AdminSupportTab from "./AdminSupportTab";
import AdminExportModal from "./AdminExportModal";
import AdminKycTab from "./AdminKycTab";
import AdminTasksTab from "./AdminTasksTab";
import AdminCookiesTab from "./AdminCookiesTab";
import AdminAiOpsTab from "./AdminAiOpsTab";
import AdminSeoTab from "./AdminSeoTab";
import AdminAiAuditPanel from "./AdminAiAuditPanel";
import AdminCreatorMonetizationPanel from "./AdminCreatorMonetizationPanel";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge"; 
import { APP_CONFIG } from "../config";
import { showToast, showConfirm } from "../utils/toast";
import {
  CF,
  cfStyles,
  cfBadgeStyle,
  CfStatusPill,
  CF_CATEGORY_COLORS,
  cfCategoryBadgeStyle,
  cfSegmentBtnStyle
} from "./adminTheme";

const ADMIN_TAB_META = {
  overview: { section: "Analytics", title: "Overview" },
  behavior: { section: "Analytics", title: "Behavior & AI Intelligence" },
  stories: { section: "Analytics", title: "Story Intelligence" },
  downloads: { section: "Analytics", title: "Download Audit" },
  engagement_likes: { section: "Engagement Telemetry", title: "Video Likes Intelligence" },
  engagement_comments: { section: "Engagement Telemetry", title: "Comments & Conversation Intelligence" },
  engagement_saves: { section: "Engagement Telemetry", title: "Bookmark Saves Intelligence" },
  engagement_follows: { section: "Engagement Telemetry", title: "Creator Follows & Funnel Intelligence" },
  creators: { section: "Operations", title: "Creators & CRM" },
  userbots: { section: "Operations", title: "Autonomous Userbots" },
  tasks: { section: "Operations", title: "Engine Tasks" },
  cookies: { section: "Operations", title: "Cookies & Sessions" },
  ai_ops: { section: "Operations", title: "AI Models & Spend" },
  seo: { section: "Operations", title: "SEO & Indexing" },
  videos: { section: "Operations", title: "Content Catalog" },
  users: { section: "Operations", title: "User Accounts" },
  transactions: { section: "Finance & Trust", title: "Transactions" },
  kyc: { section: "Finance & Trust", title: "KYC Review Queue" },
  support: { section: "Finance & Trust", title: "Issues & Support" },
  moderation: { section: "Finance & Trust", title: "Incident Queue" }
};

const SidebarCollapsedCtx = React.createContext(false);

export default function AdminDashboard({ user, onLogout }) {
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== "undefined") {
      if (window.__pendingAdminTab) {
        const t = window.__pendingAdminTab;
        window.__pendingAdminTab = null;
        return t;
      }
      const p = new URLSearchParams(window.location.search).get("adminTab");
      if (p) return p;
    }
    return "overview";
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  // Search
  const [searchQuery, setSearchQuery] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState(null);
  const [isSearching, setIsSearching] = useState(false);

  // Sorting & Pagination
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' });
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 25;
  
  // UI Overlays
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("admin_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 900 : false
  );
  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("admin_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 900px)");
    const onChange = (e) => setIsMobileViewport(Boolean(e.matches));
    setIsMobileViewport(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b" && !isMobileViewport) {
        const tag = (document.activeElement?.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || document.activeElement?.isContentEditable) {
          return;
        }
        e.preventDefault();
        toggleSidebarCollapsed();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileViewport, toggleSidebarCollapsed]);
  const isRailCollapsed = sidebarCollapsed && !isMobileViewport;
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null); 
  const [editingCreator, setEditingCreator] = useState(null);
  const [updatingCreatorId, setUpdatingCreatorId] = useState(null);
  const [deleteWarning, setDeleteWarning] = useState(null); 
  const [actioningReportId, setActioningReportId] = useState(null);
  const [exportModalConfig, setExportModalConfig] = useState(null); // { dataset, filters, sortConfig, currentViewRows, totalMatchingCount }
  const [inspectBehaviorUserId, setInspectBehaviorUserId] = useState(null);

  // Analytics & Stats State
  const [statsData, setStatsData] = useState(null);
  const [engineTasksMeta, setEngineTasksMeta] = useState(null);
  const [tasksRefreshSignal, setTasksRefreshSignal] = useState(0);
  const [cookiesMeta, setCookiesMeta] = useState(null);
  const [cookiesRefreshSignal, setCookiesRefreshSignal] = useState(0);
  const [aiOpsMeta, setAiOpsMeta] = useState(null);
  const [aiOpsRefreshSignal, setAiOpsRefreshSignal] = useState(0);
  const [seoMeta, setSeoMeta] = useState(null);
  const [seoRefreshSignal, setSeoRefreshSignal] = useState(0);
  const handleKycPendingCountChange = useCallback((nextCount) => {
    setStatsData((prev) => {
      if (!prev?.overview) return prev;
      const normalizedNext = Number(nextCount || 0);
      if (Number(prev.overview.pending_kyc ?? 0) === normalizedNext) return prev;
      return { ...prev, overview: { ...prev.overview, pending_kyc: normalizedNext } };
    });
  }, []);
  const handleSupportCountChange = useCallback((counts) => {
    const openIssues = Number(counts?.open_issues || 0);
    const openTickets = Number(counts?.open_tickets || 0);
    const total = openIssues + openTickets;
    setStatsData((prev) => {
      if (!prev?.overview) return prev;
      if (
        Number(prev.overview.open_issues ?? 0) === openIssues &&
        Number(prev.overview.open_tickets ?? 0) === openTickets
      ) {
        return prev;
      }
      return {
        ...prev,
        overview: {
          ...prev.overview,
          open_issues: openIssues,
          open_tickets: openTickets,
          open_diagnostics: total,
        },
      };
    });
  }, []);
  const [chartTimeframe, setChartTimeframe] = useState("30"); // "7", "14", "30"
  const [chartMetric, setChartMetric] = useState("signups"); // "signups", "uploads", "stories", "revenue"
  const [selectedCategoryDetail, setSelectedCategoryDetail] = useState(null);

  // Story Intelligence State
  const [storyAnalytics, setStoryAnalytics] = useState(null);
  const [storySubTab, setStorySubTab] = useState("creators"); // "creators" | "catalog" | "feed"
  const [storyFilter, setStoryFilter] = useState("all"); // "all" | "active" | "expired"
  const [storyCreatorFilter, setStoryCreatorFilter] = useState("all");
  const [storySearchTerm, setStorySearchTerm] = useState("");
  const [storiesPage, setStoriesPage] = useState(1);
  const [storiesLimit, setStoriesLimit] = useState(15);
  const [storiesData, setStoriesData] = useState({ stories: [], total: 0, total_pages: 1 });
  const [storiesLoading, setStoriesLoading] = useState(false);
  const [viewersModalData, setViewersModalData] = useState(null); // { type: 'story'|'creator', item, viewers: [], loading: boolean }
  const [storyPreviewModal, setStoryPreviewModal] = useState(null); // story to preview
  const [viewerSearchFilter, setViewerSearchFilter] = useState("");
  const [creatorStorySearch, setCreatorStorySearch] = useState("");
  const [creatorStorySort, setCreatorStorySort] = useState("views_24h"); // "views_24h" | "views_7d" | "views_30d" | "total_views" | "unique_viewers"
  const [creatorStoryPage, setCreatorStoryPage] = useState(1);
  const [creatorStoryLimit, setCreatorStoryLimit] = useState(10);
  const [storyFeedPage, setStoryFeedPage] = useState(1);
  const [storyFeedLimit, setStoryFeedLimit] = useState(10);
  const [viewersModalPage, setViewersModalPage] = useState(1);
  const [viewersModalLimit, setViewersModalLimit] = useState(10);

  // Lists & Server-side Paginated Data
  const [usersData, setUsersData] = useState({ users: [], total: 0, total_pages: 1 });
  const [userSearchTerm, setUserSearchTerm] = useState("");
  const [userTierFilter, setUserTierFilter] = useState("all");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [userAccountTypeFilter, setUserAccountTypeFilter] = useState("all");
  const [bankSettings, setBankSettings] = useState({
    enabled: false,
    bank_name: "",
    account_number: "",
    account_name: "",
    ngn_per_usd: 1200,
    instructions: ""
  });
  const [bankSettingsOpen, setBankSettingsOpen] = useState(false);
  const [savingBankSettings, setSavingBankSettings] = useState(false);
  const [approvingTxId, setApprovingTxId] = useState(null);
  const [userbotsData, setUserbotsData] = useState({ userbots: [], stats: null, recent_activity: [] });
  const [userbotsLoading, setUserbotsLoading] = useState(false);
  const [creatorsList, setCreatorsList] = useState([]);
  const [creatorStats, setCreatorStats] = useState(null);
  const [creatorFilter, setCreatorFilter] = useState("all");
  const [creatorCategoryFilter, setCreatorCategoryFilter] = useState("all");
  const [syncingTelegram, setSyncingTelegram] = useState(false);
  const [syncingSingleCreator, setSyncingSingleCreator] = useState(false);

  // 🟢 Creator CRM & Notes State
  const [selectedCrmCreator, setSelectedCrmCreator] = useState(null);
  const [crmNotes, setCrmNotes] = useState([]);
  const [crmNotesLoading, setCrmNotesLoading] = useState(false);
  const [newNoteText, setNewNoteText] = useState("");
  const [newNoteTag, setNewNoteTag] = useState("general");
  const [addingNote, setAddingNote] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState(null);

  const [txData, setTxData] = useState({ transactions: [], total: 0, total_pages: 1 });
  const [txCurrencyFilter, setTxCurrencyFilter] = useState("all"); // "all", "USD", "NGN"
  const [txStatusFilter, setTxStatusFilter] = useState("all");
  const [reconcilingCrypto, setReconcilingCrypto] = useState(false);
  const [verifyingTxId, setVerifyingTxId] = useState(null);

  const [videosData, setVideosData] = useState({ videos: [], total: 0, total_views: 0, total_pages: 1 });
  const [videoCategoryFilter, setVideoCategoryFilter] = useState("all");
  const [videoSourceFilter, setVideoSourceFilter] = useState("all"); // "all" | "creator" | "userbot"
  const [videoSearchTerm, setVideoSearchTerm] = useState("");

  const [reportsList, setReportsList] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportStatusFilter, setReportStatusFilter] = useState("pending");
  const [reportCounts, setReportCounts] = useState({ pending_count: 0, actioned_count: 0, dismissed_count: 0, total_count: 0 });

  // Debounced Global Search
  useEffect(() => {
    if (!searchQuery.trim()) {
      setGlobalSearchResults(null);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/search?q=${encodeURIComponent(searchQuery)}`, {
          headers: { 'Authorization': `Bearer ${localStorage.getItem("token")}` }
        });
        if (res.ok) {
          setGlobalSearchResults(await res.json());
        }
      } catch (err) {
        console.error("Global search error:", err);
      } finally {
        setIsSearching(false);
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Main Data Fetcher
  const fetchData = async () => {
    if (searchQuery) return;
    setLoading(true);
    setError("");
    try {
      const headers = { 'Authorization': `Bearer ${localStorage.getItem("token")}` };
      const baseUrl = APP_CONFIG.apiUrl;

      if (activeTab === "overview") {
        const res = await fetch(`${baseUrl}/api/admin/stats`, { headers });
        if (!res.ok) throw new Error("Failed to load dashboard statistics");
        const data = await res.json();
        setStatsData(data);
      } else if (activeTab === "stories") {
        setStoriesLoading(true);
        const [analyticsRes, storiesRes] = await Promise.all([
          fetch(`${baseUrl}/api/admin/story-analytics`, { headers }),
          fetch(`${baseUrl}/api/admin/stories?page=${storiesPage}&limit=${storiesLimit}&status=${storyFilter}${storyCreatorFilter !== 'all' ? `&creator=${encodeURIComponent(storyCreatorFilter)}` : ''}${storySearchTerm ? `&search=${encodeURIComponent(storySearchTerm)}` : ''}`, { headers })
        ]);
        if (analyticsRes.ok) {
          setStoryAnalytics(await analyticsRes.json());
        }
        if (storiesRes.ok) {
          setStoriesData(await storiesRes.json());
        }
        setStoriesLoading(false);
      } else if (activeTab === "creators") {
        const res = await fetch(`${baseUrl}/api/admin/creators`, { headers });
        if (!res.ok) throw new Error("Failed to load creators & CRM data");
        const data = await res.json();
        setCreatorsList(data.creators || []);
        setCreatorStats(data.stats || null);
      } else if (activeTab === "userbots") {
        setUserbotsLoading(true);
        const res = await fetch(`${baseUrl}/api/admin/userbots`, { headers });
        if (!res.ok) {
          setUserbotsLoading(false);
          throw new Error("Failed to load userbots telemetry");
        }
        const data = await res.json();
        setUserbotsData({
          userbots: data.userbots || [],
          stats: data.stats || null,
          recent_activity: data.recent_activity || []
        });
        setUserbotsLoading(false);
      } else if (activeTab === "videos") {
        const catParam = videoCategoryFilter !== "all" ? `&category=${encodeURIComponent(videoCategoryFilter)}` : "";
        const sourceParam = videoSourceFilter !== "all" ? `&source=${encodeURIComponent(videoSourceFilter)}` : "";
        const searchParam = videoSearchTerm.trim() ? `&search=${encodeURIComponent(videoSearchTerm.trim())}` : "";
        const res = await fetch(`${baseUrl}/api/admin/all-videos?page=${currentPage}&limit=${ITEMS_PER_PAGE}${catParam}${sourceParam}${searchParam}`, { headers });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setVideosData({ videos: data, total: data.length, total_views: 0, total_pages: 1 });
          } else {
            setVideosData({
              videos: data.videos || [],
              total: data.total || 0,
              total_views: data.total_views || 0,
              total_pages: data.total_pages || 1
            });
          }
        }
      } else if (activeTab === "users") {
        const searchParam = userSearchTerm.trim() ? `&search=${encodeURIComponent(userSearchTerm.trim())}` : "";
        const tierParam = userTierFilter !== "all" ? `&tier=${encodeURIComponent(userTierFilter)}` : "";
        const roleParam = userRoleFilter !== "all" ? `&role=${encodeURIComponent(userRoleFilter)}` : "";
        const typeParam = userAccountTypeFilter !== "all" ? `&accountType=${encodeURIComponent(userAccountTypeFilter)}` : "";
        const res = await fetch(`${baseUrl}/api/admin/users?page=${currentPage}&limit=${ITEMS_PER_PAGE}${searchParam}${tierParam}${roleParam}${typeParam}`, { headers });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setUsersData({ users: data, total: data.length, total_pages: 1 });
          } else {
            setUsersData({
              users: data.users || [],
              total: data.total || 0,
              total_pages: data.total_pages || 1
            });
          }
        }
      } else if (activeTab === "transactions") {
        const currParam = txCurrencyFilter !== "all" ? `&currency=${txCurrencyFilter}` : "";
        const statParam = txStatusFilter !== "all" ? `&status=${txStatusFilter}` : "";
        const [res, payCfgRes] = await Promise.all([
          fetch(`${baseUrl}/api/admin/transactions?page=${currentPage}&limit=${ITEMS_PER_PAGE}${currParam}${statParam}`, { headers }),
          fetch(`${baseUrl}/api/admin/payment-settings`, { headers }).catch(() => null),
        ]);
        if (payCfgRes && payCfgRes.ok) {
          const payCfg = await payCfgRes.json();
          if (payCfg?.bank_transfer) {
            setBankSettings((prev) => ({ ...prev, ...payCfg.bank_transfer }));
          }
        }
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setTxData({ transactions: data, total: data.length, total_pages: 1 });
          } else {
            setTxData({
              transactions: data.transactions || [],
              total: data.total || 0,
              total_pages: data.total_pages || 1
            });
          }
        }
      } else if (activeTab === "moderation") {
        setReportsLoading(true);
        const res = await fetch(`${baseUrl}/api/admin/reports?status=${reportStatusFilter}`, { headers });
        if (res.ok) {
          const data = await res.json();
          setReportsList(data.reports || []);
          if (data.counts) setReportCounts(data.counts);
        }
        setReportsLoading(false);
      } else if (activeTab === "tasks") {
        setTasksRefreshSignal((n) => n + 1);
      } else if (activeTab === "cookies") {
        setCookiesRefreshSignal((n) => n + 1);
      } else if (activeTab === "ai_ops") {
        setAiOpsRefreshSignal((n) => n + 1);
      } else if (activeTab === "seo") {
        setSeoRefreshSignal((n) => n + 1);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const onOpenAdminTab = (e) => {
      const target = e?.detail;
      if (typeof target === "string" && ADMIN_TAB_META[target]) {
        setActiveTab(target);
      }
    };
    window.addEventListener("openAdminTab", onOpenAdminTab);
    return () => window.removeEventListener("openAdminTab", onOpenAdminTab);
  }, []);

  useEffect(() => { 
    setSearchQuery(""); 
    setCurrentPage(1);
    fetchData(); 
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === "videos" || activeTab === "users" || activeTab === "transactions") {
      fetchData();
    }
  }, [currentPage, videoCategoryFilter, videoSourceFilter, userTierFilter, userRoleFilter, userAccountTypeFilter, txCurrencyFilter, txStatusFilter]);

  const prevAdminSearchRef = useRef({ user: "", video: "" });
  useEffect(() => {
    const prev = prevAdminSearchRef.current;
    if (prev.user === userSearchTerm && prev.video === videoSearchTerm) return;
    prevAdminSearchRef.current = { user: userSearchTerm, video: videoSearchTerm };
    if (activeTab !== "users" && activeTab !== "videos") return;
    const t = setTimeout(() => {
      if (currentPage !== 1) setCurrentPage(1);
      else fetchData();
    }, 320);
    return () => clearTimeout(t);
  }, [userSearchTerm, videoSearchTerm, activeTab]);

  useEffect(() => {
    if (activeTab === "moderation") {
      fetchData();
    }
  }, [reportStatusFilter]);

  // Story catalog page/filter reload
  const fetchStoriesCatalogOnly = async () => {
    try {
      const headers = { 'Authorization': `Bearer ${localStorage.getItem("token")}` };
      const statusParam = storyFilter !== "all" ? `&status=${storyFilter}` : "";
      const creatorParam = storyCreatorFilter !== "all" ? `&creator=${encodeURIComponent(storyCreatorFilter)}` : "";
      const searchParam = storySearchTerm.trim() ? `&search=${encodeURIComponent(storySearchTerm.trim())}` : "";
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/stories?page=${storiesPage}&limit=${storiesLimit}${statusParam}${creatorParam}${searchParam}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setStoriesData({
          stories: data.stories || [],
          total: data.total || 0,
          total_pages: data.total_pages || 1
        });
      }
    } catch (err) {
      console.error("Failed to load stories catalog:", err);
    }
  };

  useEffect(() => {
    if (activeTab === "stories") {
      fetchStoriesCatalogOnly();
    }
  }, [storiesPage, storiesLimit, storyFilter, storyCreatorFilter]);

  // Viewers Modal Openers
  const handleOpenStoryViewers = async (story) => {
    setViewersModalData({ type: 'story', item: story, viewers: [], loading: true });
    setViewerSearchFilter("");
    setViewersModalPage(1);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/stories/${story.id}/viewers`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      if (res.ok) {
        const data = await res.json();
        setViewersModalData({ type: 'story', item: data.story || story, viewers: data.viewers || [], loading: false });
      } else {
        showToast("Failed to fetch story viewers", "error");
        setViewersModalData(null);
      }
    } catch (err) {
      showToast("Error loading viewers: " + err.message, "error");
      setViewersModalData(null);
    }
  };

  const handleOpenCreatorStoryViewers = async (creator) => {
    const uname = creator.creator_username || creator.username;
    setViewersModalData({ type: 'creator', item: creator, viewers: [], loading: true });
    setViewerSearchFilter("");
    setViewersModalPage(1);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/${uname}/story-viewers`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      if (res.ok) {
        const data = await res.json();
        setViewersModalData({ type: 'creator', item: creator, viewers: data.viewers || [], loading: false });
      } else {
        showToast("Failed to fetch creator viewers", "error");
        setViewersModalData(null);
      }
    } catch (err) {
      showToast("Error loading creator viewers: " + err.message, "error");
      setViewersModalData(null);
    }
  };

  // Sorting helper
  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') direction = 'desc';
    setSortConfig({ key, direction });
  };

  const sortData = (data) => {
    if (!sortConfig.key || !Array.isArray(data)) return data;
    return [...data].sort((a, b) => {
      let valA = a[sortConfig.key];
      let valB = b[sortConfig.key];
      if (valA === null || valA === undefined) valA = 0;
      if (valB === null || valB === undefined) valB = 0;
      if (typeof valA === 'string' && isNaN(Number(valA))) {
        valA = valA.toLowerCase();
        valB = (valB || '').toString().toLowerCase();
      } else if (!isNaN(Number(valA)) && !isNaN(Number(valB))) {
        valA = Number(valA);
        valB = Number(valB);
      }
      if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
      if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  };

  const SortIcon = ({ columnKey }) => {
    if (sortConfig.key !== columnKey) return <ChevronDown size={13} color={CF.textMuted} style={{ marginLeft: "4px" }} />;
    return sortConfig.direction === 'asc'
      ? <ChevronUp size={13} color={CF.accent} style={{ marginLeft: "4px" }} />
      : <ChevronDown size={13} color={CF.accent} style={{ marginLeft: "4px" }} />;
  };

  // Creators filtering
  const filteredCreators = useMemo(() => {
    return creatorsList.filter(c => {
      const price = Number(c.subscription_price || 0);
      const isKycVerified = c.is_managed || (Boolean(c.is_verified) && Boolean(c.email_verified) && String(c.kyc_status || "").toLowerCase() === "verified");
      if (creatorFilter === "verified" && !c.is_verified) return false;
      if (creatorFilter === "unverified" && c.is_verified) return false;
      if (creatorFilter === "paid" && price === 0) return false;
      if (creatorFilter === "free" && price > 0) return false;
      if (creatorFilter === "unverified_paid" && !(price > 0 && !isKycVerified)) return false;
      if (creatorFilter === "empty_paywall" && !(price > 0 && Number(c.vip_posts_count || 0) === 0)) return false;
      if (creatorFilter === "converting" && Number(c.subscribers_count || 0) === 0) return false;
      if (creatorFilter === "telegram" && !c.is_managed) return false;
      if (creatorFilter === "web" && c.is_managed) return false;
      if (creatorCategoryFilter !== "all" && c.creator_category !== creatorCategoryFilter) return false;
      return true;
    });
  }, [creatorsList, creatorFilter, creatorCategoryFilter]);

  const processedCreators = useMemo(() => sortData(filteredCreators), [filteredCreators, sortConfig]);
  const paginatedCreators = processedCreators.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);
  const totalCreatorPages = Math.max(1, Math.ceil(processedCreators.length / ITEMS_PER_PAGE));

  const creatorAnalytics = useMemo(() => {
    const total = creatorStats?.total_creators || creatorsList.length;
    const verified = creatorStats?.verified_creators || creatorsList.filter(c => c.is_verified).length;
    const managed = creatorStats?.managed_creators ?? creatorsList.filter(c => c.is_managed).length;
    const totalSubs = creatorStats?.total_active_subscriptions || creatorsList.reduce((sum, c) => sum + (Number(c.subscribers_count) || 0), 0);
    const totalSubRev = (creatorStats?.total_sub_revenue_usd || creatorsList.reduce((sum, c) => sum + (Number(c.subscription_revenue_usd) || 0), 0)).toFixed(2);
    const totalTips = creatorStats?.total_tips_ngn || creatorsList.reduce((sum, c) => sum + (Number(c.tips_total) || 0), 0);
    return { total, verified, managed, totalSubs, totalSubRev, totalTips };
  }, [creatorsList, creatorStats]);

  // Sorted & Filtered Story Creators
  const filteredStoryCreators = useMemo(() => {
    if (!storyAnalytics?.creators) return [];
    let list = storyAnalytics.creators.filter(c => {
      if (!creatorStorySearch.trim()) return true;
      const q = creatorStorySearch.toLowerCase();
      return (c.creator_username || "").toLowerCase().includes(q) || (c.display_name || "").toLowerCase().includes(q) || (c.creator_category || "").toLowerCase().includes(q);
    });

    return list.sort((a, b) => {
      if (creatorStorySort === "views_24h") return (b.views_24h || 0) - (a.views_24h || 0);
      if (creatorStorySort === "views_7d") return (b.views_7d || 0) - (a.views_7d || 0);
      if (creatorStorySort === "views_30d") return (b.views_30d || 0) - (a.views_30d || 0);
      if (creatorStorySort === "total_views") return (b.total_views || 0) - (a.total_views || 0);
      if (creatorStorySort === "unique_viewers") return (b.unique_viewers || 0) - (a.unique_viewers || 0);
      if (creatorStorySort === "active_stories") return (b.active_stories || 0) - (a.active_stories || 0);
      return 0;
    });
  }, [storyAnalytics, creatorStorySearch, creatorStorySort]);

  // Story Creators Pagination
  const totalCreatorStoryPages = Math.max(1, Math.ceil(filteredStoryCreators.length / creatorStoryLimit));
  const paginatedStoryCreators = useMemo(() => {
    const start = (creatorStoryPage - 1) * creatorStoryLimit;
    return filteredStoryCreators.slice(start, start + creatorStoryLimit);
  }, [filteredStoryCreators, creatorStoryPage, creatorStoryLimit]);

  useEffect(() => {
    setCreatorStoryPage(1);
  }, [creatorStorySearch, creatorStorySort, creatorStoryLimit]);

  // Story Feed Pagination
  const recentStoryViews = storyAnalytics?.recent_views || [];
  const totalFeedPages = Math.max(1, Math.ceil(recentStoryViews.length / storyFeedLimit));
  const paginatedRecentViews = useMemo(() => {
    const start = (storyFeedPage - 1) * storyFeedLimit;
    return recentStoryViews.slice(start, start + storyFeedLimit);
  }, [recentStoryViews, storyFeedPage, storyFeedLimit]);

  // Viewers Modal Pagination & Filtering
  const filteredModalViewers = useMemo(() => {
    if (!viewersModalData?.viewers) return [];
    if (!viewerSearchFilter.trim()) return viewersModalData.viewers;
    const q = viewerSearchFilter.toLowerCase();
    return viewersModalData.viewers.filter(v => 
      (v.username || "").toLowerCase().includes(q) ||
      (v.display_name || "").toLowerCase().includes(q) ||
      (v.email || "").toLowerCase().includes(q)
    );
  }, [viewersModalData, viewerSearchFilter]);

  const totalModalViewersPages = Math.max(1, Math.ceil(filteredModalViewers.length / viewersModalLimit));
  const paginatedModalViewers = useMemo(() => {
    const start = (viewersModalPage - 1) * viewersModalLimit;
    return filteredModalViewers.slice(start, start + viewersModalLimit);
  }, [filteredModalViewers, viewersModalPage, viewersModalLimit]);

  useEffect(() => {
    setViewersModalPage(1);
  }, [viewerSearchFilter, viewersModalLimit]);

  // Smooth Horizontal Scrolling Support on Tables (Shift + Wheel)
  const handleTableWheel = (e) => {
    // Only scroll table horizontally if user explicitly holds Shift
    if (e.shiftKey && Math.abs(e.deltaY) > 0) {
      e.currentTarget.scrollLeft += e.deltaY;
      e.preventDefault();
    }
    // Never hijack standard vertical wheel (e.deltaY) so the dashboard page can scroll freely and smoothly!
  };

  const scrollTable = (containerId, direction) => {
    const el = document.getElementById(containerId);
    if (el) {
      el.scrollBy({ left: direction === 'left' ? -350 : 350, behavior: 'smooth' });
    }
  };

  const renderTableScrollControls = (tableContainerId, totalCols = 10) => (
    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
      <span style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "500", fontFamily: CF.mono, display: "inline-flex", alignItems: "center", gap: "4px" }}>
        <ArrowRightLeft size={12} color={CF.textMuted} />
        <span className="hide-on-mobile">{totalCols} cols</span>
      </span>
      <button
        type="button"
        onClick={() => scrollTable(tableContainerId, 'left')}
        style={tableNavBtnStyle}
        title="Scroll table left"
      >
        <ChevronLeft size={14} />
      </button>
      <button
        type="button"
        onClick={() => scrollTable(tableContainerId, 'right')}
        style={tableNavBtnStyle}
        title="Scroll table right"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  );

  // Executive Reusable Pagination Component
  const renderPagination = ({
    currentPage,
    totalPages,
    totalItems,
    itemsPerPage,
    onPageChange,
    onLimitChange,
    limitOptions = [10, 20, 50],
    itemLabel = "items"
  }) => {
    if (totalItems === 0) return null;

    const startItem = Math.min((currentPage - 1) * itemsPerPage + 1, totalItems);
    const endItem = Math.min(currentPage * itemsPerPage, totalItems);

    const getPageNumbers = () => {
      if (totalPages <= 5) {
        return Array.from({ length: totalPages }, (_, i) => i + 1);
      }
      if (currentPage <= 3) {
        return [1, 2, 3, 4, '...', totalPages];
      }
      if (currentPage >= totalPages - 2) {
        return [1, '...', totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
      }
      return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
    };

    const pageNumbers = getPageNumbers();

    return (
      <div style={paginationStyle}>
        {/* Left: Range text & Limit selector */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <span style={pageTextStyle}>
            Showing <strong style={{ color: CF.textPrimary, fontVariantNumeric: "tabular-nums" }}>{startItem.toLocaleString()}</strong>–<strong style={{ color: CF.textPrimary, fontVariantNumeric: "tabular-nums" }}>{endItem.toLocaleString()}</strong> of <strong style={{ color: CF.textPrimary, fontVariantNumeric: "tabular-nums" }}>{totalItems.toLocaleString()}</strong> {itemLabel}
          </span>

          {onLimitChange && (
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ fontSize: "11px", color: CF.textMuted }}>Rows:</span>
              <select
                value={itemsPerPage}
                onChange={(e) => {
                  onLimitChange(Number(e.target.value));
                  onPageChange(1);
                }}
                style={{
                  background: CF.bgElevated,
                  border: `1px solid ${CF.borderSubtle}`,
                  borderRadius: "9999px",
                  color: CF.textPrimary,
                  padding: "4px 10px",
                  fontSize: "11px",
                  outline: "none",
                  cursor: "pointer"
                }}
              >
                {limitOptions.map(opt => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Right: Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <button
            disabled={currentPage === 1}
            onClick={() => onPageChange(1)}
            style={currentPage === 1 ? pageBtnDisabledStyle : pageBtnStyle}
            title="First page"
          >
            <ChevronsLeft size={13} />
          </button>
          <button
            disabled={currentPage === 1}
            onClick={() => onPageChange(currentPage - 1)}
            style={currentPage === 1 ? pageBtnDisabledStyle : pageBtnStyle}
            title="Previous page"
          >
            <ChevronLeft size={13} />
          </button>

          {pageNumbers.map((p, idx) => (
            p === '...' ? (
              <span key={`ellipsis-${idx}`} style={{ color: CF.textMuted, padding: "0 4px", fontSize: "12px" }}>…</span>
            ) : (
              <button
                key={`page-${p}`}
                onClick={() => onPageChange(p)}
                style={{
                  ...pageBtnStyle,
                  background: currentPage === p ? CF.accentBg : CF.bgElevated,
                  borderColor: currentPage === p ? CF.accentBorder : CF.borderSubtle,
                  color: currentPage === p ? CF.accent : CF.textSecondary,
                  fontWeight: currentPage === p ? "700" : "500",
                  fontVariantNumeric: "tabular-nums",
                  padding: "5px 10px",
                  minWidth: "30px",
                  justifyContent: "center"
                }}
              >
                {p}
              </button>
            )
          ))}

          <button
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            style={currentPage >= totalPages ? pageBtnDisabledStyle : pageBtnStyle}
            title="Next page"
          >
            <ChevronRight size={13} />
          </button>
          <button
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(totalPages)}
            style={currentPage >= totalPages ? pageBtnDisabledStyle : pageBtnStyle}
            title="Last page"
          >
            <ChevronsRight size={13} />
          </button>
        </div>
      </div>
    );
  };

  // Creator Actions
  const handleToggleVerify = async (creator) => {
    const nextState = !creator.is_verified;
    setUpdatingCreatorId(creator.id);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creator/${creator.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`
        },
        body: JSON.stringify({ is_verified: nextState })
      });
      const data = await res.json();
      if (data.success) {
        setCreatorsList(prev => prev.map(c => c.id === creator.id ? { ...c, is_verified: nextState } : c));
        showToast(`Creator verification updated`, "success");
      }
    } catch (err) {
      showToast("Failed to update verification", "error");
    } finally {
      setUpdatingCreatorId(null);
    }
  };

  const handleToggleCreatorStatus = async (creator) => {
    const nextState = !creator.is_creator;
    setUpdatingCreatorId(creator.id);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creator/${creator.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`
        },
        body: JSON.stringify({ is_creator: nextState })
      });
      const data = await res.json();
      if (data.success) {
        setCreatorsList(prev => prev.map(c => c.id === creator.id ? { ...c, is_creator: nextState } : c));
        showToast(`Creator status updated`, "success");
      }
    } catch (err) {
      showToast("Failed to update creator status", "error");
    } finally {
      setUpdatingCreatorId(null);
    }
  };

  const handleSaveCreatorEdit = async (e) => {
    e.preventDefault();
    if (!editingCreator) return;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creator/${editingCreator.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`
        },
        body: JSON.stringify({
          display_name: editingCreator.display_name,
          username: editingCreator.username,
          source_channel: editingCreator.source_channel,
          telegram_user_id: editingCreator.telegram_user_id,
          creator_category: editingCreator.creator_category,
          subscription_price: Number(editingCreator.subscription_price),
          creator_bio: editingCreator.creator_bio,
          is_verified: editingCreator.is_verified,
          is_creator: editingCreator.is_creator,
          is_managed: editingCreator.is_managed,
          avatar_url: editingCreator.avatar_url,
          banner_url: editingCreator.banner_url
        })
      });
      const data = await res.json();
      if (data.success) {
        setCreatorsList(prev => prev.map(c => c.id === editingCreator.id ? { ...c, ...data.creator } : c));
        setEditingCreator(null);
        showToast("Creator updated successfully!", "success");
      } else {
        showToast(data.error || "Failed to update creator", "error");
      }
    } catch (err) {
      showToast("Failed to update creator: " + err.message, "error");
    }
  };

  const handleFetchTelegramProfile = async () => {
    if (!editingCreator || !editingCreator.id) return;
    const channelInput = (editingCreator.source_channel || "").trim();
    if (!channelInput && !editingCreator.telegram_user_id) {
      showToast("Please enter a Telegram channel handle first.", "error");
      return;
    }

    setSyncingSingleCreator(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creator/${editingCreator.id}/sync-telegram`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`
        },
        body: JSON.stringify({ source_channel: channelInput })
      });
      const data = await res.json();
      if (data.success && data.creator) {
        setEditingCreator(prev => ({ ...prev, ...data.creator }));
        setCreatorsList(prev => prev.map(c => c.id === editingCreator.id ? { ...c, ...data.creator } : c));
        showToast("Fetched creator profile from Telegram!", "success");
      } else {
        showToast(data.error || "Failed to fetch from Telegram", "error");
      }
    } catch (err) {
      showToast("Error syncing from Telegram: " + err.message, "error");
    } finally {
      setSyncingSingleCreator(false);
    }
  };

  const handleSyncTelegramCreators = async () => {
    setSyncingTelegram(true);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/sync-telegram`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Successfully synced ${data.count} Telegram creator(s)!`, "success");
        fetchData();
      } else {
        showToast(data.error || "Failed to sync Telegram creators", "error");
      }
    } catch (err) {
      showToast("Failed to sync Telegram creators: " + err.message, "error");
    } finally {
      setSyncingTelegram(false);
    }
  };

  // 🟢 Creator CRM: Open Dossier & Fetch Notes
  const handleOpenCreatorCrm = async (creator) => {
    setSelectedCrmCreator(creator);
    setCrmNotes([]);
    setCrmNotesLoading(true);
    setNewNoteText("");
    setNewNoteTag("general");
    try {
      const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/${creator.id}/notes`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setCrmNotes(data.notes || []);
      }
    } catch (err) {
      console.error("[FETCH CREATOR NOTES ERROR]", err);
      showToast("Failed to load notes", "error");
    } finally {
      setCrmNotesLoading(false);
    }
  };

  // 🟢 Creator CRM: Add Note
  const handleAddCreatorNote = async (e) => {
    if (e) e.preventDefault();
    if (!selectedCrmCreator || !newNoteText.trim()) return;

    setAddingNote(true);
    try {
      const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/${selectedCrmCreator.id}/notes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          note_text: newNoteText.trim(),
          tag: newNoteTag
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.note) {
          setCrmNotes(prev => [data.note, ...prev]);
          setNewNoteText("");
          // Optimistically bump creator notes_count in the list
          setCreatorsList(prev => prev.map(c => 
            c.id === selectedCrmCreator.id ? { ...c, notes_count: (c.notes_count || 0) + 1 } : c
          ));
          showToast("Private note added", "success");
        }
      } else {
        showToast("Failed to save note", "error");
      }
    } catch (err) {
      showToast("Error saving note: " + err.message, "error");
    } finally {
      setAddingNote(false);
    }
  };

  // 🟢 Creator CRM: Delete Note
  const handleDeleteCreatorNote = async (noteId) => {
    const confirmed = await showConfirm({
      title: "Delete private note?",
      message: "Permanently delete this private CRM note?",
      confirmText: "Delete",
      destructive: true
    });
    if (!confirmed) return;
    setDeletingNoteId(noteId);
    try {
      const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/creators/notes/${noteId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setCrmNotes(prev => prev.filter(n => n.id !== noteId));
        setCreatorsList(prev => prev.map(c => 
          c.id === selectedCrmCreator?.id ? { ...c, notes_count: Math.max(0, (c.notes_count || 1) - 1) } : c
        ));
        showToast("Note deleted", "success");
      } else {
        showToast("Failed to delete note", "error");
      }
    } catch (err) {
      showToast("Error deleting note", "error");
    } finally {
      setDeletingNoteId(null);
    }
  };

  // Human-readable relative time helper
  const formatTimeAgo = (dateStr) => {
    if (!dateStr) return "Never";
    const diff = Date.now() - new Date(dateStr).getTime();
    if (diff < 0) return "Just now";
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(diff / 3600000);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(diff / 86400000);
    if (days < 30) return `${days}d ago`;
    return new Date(dateStr).toLocaleDateString();
  };

  // Video / User / Userbot Edit & Delete Handlers
  const handleToggleUserbotBan = async (bot) => {
    try {
      const nextBanned = !bot.is_banned;
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/user/${bot.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify({
          is_banned: nextBanned,
          ban_reason: nextBanned ? "Suspended by Admin from Userbot Command Center" : ""
        })
      });
      if (res.ok) {
        setUserbotsData(prev => ({
          ...prev,
          userbots: prev.userbots.map(u => Number(u.id) === Number(bot.id)
            ? { ...u, is_banned: nextBanned, status: nextBanned ? "Suspended" : "Active" }
            : u),
          stats: prev.stats ? {
            ...prev.stats,
            active_userbots: Math.max(0, (prev.stats.active_userbots || 0) + (nextBanned ? -1 : 1)),
            banned_userbots: Math.max(0, (prev.stats.banned_userbots || 0) + (nextBanned ? 1 : -1))
          } : prev.stats
        }));
        showToast(`${nextBanned ? "Suspended" : "Restored"} @${bot.username}`, "success");
      } else {
        showToast("Failed to update userbot status", "error");
      }
    } catch {
      showToast("Error updating userbot status", "error");
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      const endpoint = editingItem.type === 'video' ? `/api/admin/video/${editingItem.data.id}` : `/api/admin/user/${editingItem.data.id}`;
      const payload = editingItem.type === 'video' 
        ? { caption: editingItem.data.caption, category: editingItem.data.category }
        : {
            role: editingItem.data.role,
            is_premium: editingItem.data.is_premium,
            is_banned: editingItem.data.is_banned,
            ban_reason: editingItem.data.ban_reason,
            ...(editingItem.type === 'userbot' || editingItem.data.is_userbot ? {
              display_name: editingItem.data.display_name,
              creator_bio: editingItem.data.creator_bio,
              location: editingItem.data.location,
              source_channel: editingItem.data.source_channel
            } : {})
          };

      const res = await fetch(`${APP_CONFIG.apiUrl}${endpoint}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        if (editingItem.type === 'video') {
          setVideosData(prev => ({
            ...prev,
            videos: prev.videos.map(v => v.id === editingItem.data.id ? { ...v, ...editingItem.data } : v)
          }));
          window.dispatchEvent(new CustomEvent('videoUpdated', {
            detail: {
              id: editingItem.data.id,
              message_id: editingItem.data.message_id,
              caption: editingItem.data.caption,
              category: editingItem.data.category
            }
          }));
        } else {
          const savedJson = await res.json().catch(() => ({}));
          const updatedUser = savedJson?.user ? { ...editingItem.data, ...savedJson.user } : editingItem.data;
          setUsersData(prev => ({
            ...prev,
            users: prev.users.map(u => u.id === editingItem.data.id ? { ...u, ...updatedUser } : u)
          }));
          setUserbotsData(prev => ({
            ...prev,
            userbots: (prev.userbots || []).map(b => Number(b.id) === Number(editingItem.data.id)
              ? { ...b, ...updatedUser, status: updatedUser.is_banned ? "Suspended" : "Active" }
              : b)
          }));
        }
        setEditingItem(null);
        showToast("Changes saved successfully!", "success");
      } else {
        showToast("Failed to save changes.", "error");
      }
    } catch (err) { 
      showToast("Error saving changes.", "error"); 
    }
  };

  const handleDelete = async () => {
    try {
      const endpoint = deleteWarning.type === 'video' ? `/api/admin/video/${deleteWarning.id}` : `/api/admin/user/${deleteWarning.id}`;
      const res = await fetch(`${APP_CONFIG.apiUrl}${endpoint}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${localStorage.getItem("token")}` }
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        if (deleteWarning.type === 'video') {
          const delIdStr = String(deleteWarning.id);
          setVideosData(prev => ({
            ...prev,
            videos: prev.videos.filter(v => String(v.id) !== delIdStr && String(v.message_id) !== delIdStr),
            total: Math.max(0, prev.total - 1)
          }));
          window.dispatchEvent(new CustomEvent('videoDeleted', { detail: deleteWarning.id }));
        } else {
          const delUserIdStr = String(deleteWarning.id);
          setUsersData(prev => ({
            ...prev,
            users: prev.users.filter(u => String(u.id) !== delUserIdStr),
            total: Math.max(0, prev.total - 1)
          }));
          setUserbotsData(prev => ({
            ...prev,
            userbots: (prev.userbots || []).filter(b => String(b.id) !== delUserIdStr),
            stats: prev.stats ? {
              ...prev.stats,
              total_userbots: Math.max(0, (prev.stats.total_userbots || 1) - 1)
            } : prev.stats
          }));
        }
        setDeleteWarning(null);
        showToast(data.message || "Item and associated assets permanently deleted!", "success");
      } else {
        showToast(data.error || "Failed to delete item.", "error");
        setDeleteWarning(null);
      }
    } catch (err) { 
      showToast("Error deleting item.", "error"); 
      setDeleteWarning(null);
    }
  };

  // Moderation Actions
  const handleDismissReport = async (reportId) => {
    setActioningReportId(reportId);
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/reports/${reportId}/dismiss`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setReportsList(prev => prev.filter(r => r.id !== reportId));
        setReportCounts(prev => ({
          ...prev,
          pending_count: Math.max(0, (prev.pending_count || 1) - 1),
          dismissed_count: (prev.dismissed_count || 0) + 1
        }));
        setOverview(prev => ({
          ...prev,
          pending_reports: Math.max(0, (prev.pending_reports || 1) - 1)
        }));
        showToast(data.message || "Report dismissed.", "info");
      } else {
        showToast(data.error || "Failed to dismiss report", "error");
      }
    } catch (err) {
      showToast("Failed to dismiss report", "error");
    } finally {
      setActioningReportId(null);
    }
  };

  const handleDeleteReportedVideo = async (reportId) => {
    setActioningReportId(reportId);
    try {
      const targetReport = reportsList.find(r => r.id === reportId);
      const targetMessageId = targetReport?.message_id;

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/reports/${reportId}/delete-video`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setReportsList(prev => prev.filter(r => r.id !== reportId));
        setReportCounts(prev => ({
          ...prev,
          pending_count: Math.max(0, (prev.pending_count || 1) - 1),
          actioned_count: (prev.actioned_count || 0) + 1
        }));
        setOverview(prev => ({
          ...prev,
          pending_reports: Math.max(0, (prev.pending_reports || 1) - 1),
          total_videos: Math.max(0, (prev.total_videos || 1) - 1)
        }));
        if (targetMessageId) {
          window.dispatchEvent(new CustomEvent('videoDeleted', { detail: targetMessageId }));
        }
        showToast(data.message || "Video permanently deleted and R2 purged.", "success");
      } else {
        showToast(data.error || "Failed to delete video", "error");
      }
    } catch (err) {
      showToast("Failed to delete video", "error");
    } finally {
      setActioningReportId(null);
    }
  };

  const handleBanCreatorReport = async (reportId) => {
    setActioningReportId(reportId);
    try {
      const targetReport = reportsList.find(r => r.id === reportId);
      const targetMessageId = targetReport?.message_id;

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/reports/${reportId}/ban-creator`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setReportsList(prev => prev.filter(r => r.id !== reportId));
        setReportCounts(prev => ({
          ...prev,
          pending_count: Math.max(0, (prev.pending_count || 1) - 1),
          actioned_count: (prev.actioned_count || 0) + 1
        }));
        setOverview(prev => ({
          ...prev,
          pending_reports: Math.max(0, (prev.pending_reports || 1) - 1)
        }));
        if (targetMessageId) {
          window.dispatchEvent(new CustomEvent('videoDeleted', { detail: targetMessageId }));
        }
        showToast(data.message || "Creator banned and video removed.", "success");
      } else {
        showToast(data.error || "Failed to ban creator", "error");
      }
    } catch (err) {
      showToast("Failed to ban creator", "error");
    } finally {
      setActioningReportId(null);
    }
  };

  const openExportModal = (overrideConfig = null) => {
    if (overrideConfig && typeof overrideConfig === "object") {
      setExportModalConfig({
        dataset: overrideConfig.dataset || "overview",
        filters: overrideConfig.filters || {},
        sortConfig: overrideConfig.sortConfig || null,
        currentViewRows: overrideConfig.currentViewRows || null,
        totalMatchingCount: overrideConfig.totalMatchingCount,
        lockDataset: Boolean(overrideConfig.lockDataset)
      });
      return;
    }

    if (searchQuery.trim()) {
      setExportModalConfig({
        dataset: "search",
        filters: { q: searchQuery.trim() },
        currentViewRows: null,
        totalMatchingCount: (globalSearchResults?.users?.length || 0) + (globalSearchResults?.videos?.length || 0) + (globalSearchResults?.creators?.length || 0) + (globalSearchResults?.transactions?.length || 0)
      });
      return;
    }

    if (activeTab === "stories") {
      if (storySubTab === "catalog") {
        setExportModalConfig({
          dataset: "stories",
          filters: { status: storyFilter, creator: storyCreatorFilter, search: storySearchTerm.trim() },
          currentViewRows: storiesData.stories || [],
          totalMatchingCount: storiesData.total
        });
      } else if (storySubTab === "feed") {
        setExportModalConfig({
          dataset: "story_views",
          filters: {},
          currentViewRows: paginatedRecentViews,
          totalMatchingCount: recentStoryViews.length
        });
      } else {
        setExportModalConfig({
          dataset: "story_creators",
          filters: { search: creatorStorySearch.trim() },
          sortConfig: { key: creatorStorySort, direction: "desc" },
          currentViewRows: filteredStoryCreators,
          totalMatchingCount: filteredStoryCreators.length
        });
      }
      return;
    }

    if (activeTab === "downloads") {
      setExportModalConfig({ dataset: "downloads", filters: {}, currentViewRows: null });
      return;
    }

    if (activeTab === "creators") {
      setExportModalConfig({
        dataset: "creators",
        filters: { filter: creatorFilter, category: creatorCategoryFilter },
        sortConfig,
        currentViewRows: processedCreators,
        totalMatchingCount: processedCreators.length
      });
      return;
    }

    if (activeTab === "userbots") {
      setExportModalConfig({
        dataset: "userbots",
        filters: {},
        currentViewRows: userbotsData.userbots || [],
        totalMatchingCount: (userbotsData.userbots || []).length
      });
      return;
    }

    if (activeTab === "videos") {
      setExportModalConfig({
        dataset: "videos",
        filters: { category: videoCategoryFilter, source: videoSourceFilter, search: videoSearchTerm.trim() },
        sortConfig,
        currentViewRows: videosData.videos || [],
        totalMatchingCount: videosData.total
      });
      return;
    }

    if (activeTab === "users") {
      setExportModalConfig({
        dataset: "users",
        filters: { search: userSearchTerm.trim(), tier: userTierFilter, role: userRoleFilter, accountType: userAccountTypeFilter },
        sortConfig,
        currentViewRows: usersData.users || [],
        totalMatchingCount: usersData.total
      });
      return;
    }

    if (activeTab === "transactions") {
      setExportModalConfig({
        dataset: "transactions",
        filters: { currency: txCurrencyFilter, status: txStatusFilter },
        sortConfig,
        currentViewRows: txData.transactions || [],
        totalMatchingCount: txData.total
      });
      return;
    }

    if (activeTab === "moderation") {
      setExportModalConfig({
        dataset: "reports",
        filters: { status: reportStatusFilter },
        currentViewRows: reportsList || [],
        totalMatchingCount: reportsList.length
      });
      return;
    }

    setExportModalConfig({
      dataset: "overview",
      filters: {},
      currentViewRows: timeSeries
    });
  };

  const handleTabSwitch = (tab) => {
    setActiveTab(tab);
    setSidebarOpen(false); 
  };

  if (!user || user.role !== 'admin') {
    return (
      <div style={errorScreenStyle}>
        <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: CF.dangerBg, border: `1px solid ${CF.dangerBorder}`, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "16px" }}>
          <ShieldCheck size={24} color={CF.danger} />
        </div>
        <h2 style={{ margin: "0 0 6px 0", color: CF.textPrimary, fontSize: "18px", fontWeight: "600", letterSpacing: "-0.2px" }}>Administrator Access Required</h2>
        <p style={{ color: CF.textSecondary, marginBottom: "22px", fontSize: "13px" }}>Your current session lacks permission to access the control plane.</p>
        <button onClick={onLogout} style={goBackBtnStyle}>Return to Application</button>
      </div>
    );
  }

  if (showUploadModal) return <AdminUpload onClose={() => setShowUploadModal(false)} />;

  const overview = statsData?.overview || {};
  const financials = statsData?.financials || {};
  const categories = statsData?.categories || [];
  const storage = statsData?.storage || {};
  const timeSeries = statsData?.time_series || [];
  const topCreators = statsData?.top_creators || [];
  const activeMeta = ADMIN_TAB_META[activeTab] || { section: "Console", title: activeTab };

  return (
    <div style={dashboardContainerStyle} className="admin-dashboard-root">
      <style>{`
        .admin-dashboard-root {
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
          bottom: 0 !important;
          width: 100vw !important;
          height: 100% !important;
          height: 100dvh !important;
          max-height: 100dvh !important;
          overflow: hidden !important;
          z-index: 999999 !important;
          touch-action: pan-y !important;
        }

        .admin-main-content {
          flex: 1 1 0% !important;
          display: flex !important;
          flex-direction: column !important;
          height: 100% !important;
          max-height: 100% !important;
          min-height: 0 !important;
          min-width: 0 !important;
          width: 100% !important;
          position: relative !important;
          overflow: hidden !important;
        }

        .content-area {
          flex: 1 1 0% !important;
          height: 100% !important;
          max-height: 100% !important;
          min-height: 0 !important;
          min-width: 0 !important;
          width: 100% !important;
          overflow-y: auto !important;
          overflow-x: hidden !important;
          -webkit-overflow-scrolling: touch !important;
          touch-action: pan-y !important;
          overscroll-behavior-y: contain !important;
        }

        @keyframes adminFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @keyframes adminModalIn {
          from { opacity: 0; transform: translate3d(0, 10px, 0) scale(0.985); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }

        @keyframes adminTabFlow {
          from { opacity: 0; transform: translate3d(0, 6px, 0); }
          to { opacity: 1; transform: translate3d(0, 0, 0); }
        }

        .admin-calm-tab-panel {
          animation: adminTabFlow 0.22s ${CF.ease};
        }

        .cf-table tbody tr:hover {
          background: ${CF.bgHover} !important;
        }

        .cf-nav-item:hover {
          background: rgba(255, 255, 255, 0.045) !important;
          color: ${CF.textPrimary} !important;
        }

        .cf-focus-input:focus,
        .cf-focus-wrap:focus-within {
          border-color: ${CF.borderFocus} !important;
          box-shadow: 0 0 0 3px rgba(120, 178, 224, 0.14) !important;
        }

        .admin-calm-card {
          transition: border-color 0.22s ${CF.ease}, background 0.22s ${CF.ease}, box-shadow 0.24s ${CF.ease};
        }

        .admin-calm-card:hover {
          border-color: ${CF.borderStrong} !important;
        }

        .admin-engagement-card {
          cursor: pointer;
          transition: border-color 0.2s ${CF.ease}, background 0.2s ${CF.ease}, transform 0.2s ${CF.ease};
        }

        .admin-engagement-card:hover {
          border-color: ${CF.accentBorder} !important;
          background: rgba(120, 178, 224, 0.06) !important;
          transform: translateY(-1px);
        }

        .hamburger-btn, .mobile-close-btn { display: none; background: transparent; border: none; color: ${CF.textPrimary}; cursor: pointer; padding: 6px; border-radius: 50%; }
        .mobile-overlay { display: none; pointer-events: none; }
        .desktop-sidebar-toggle {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 30px;
          height: 30px;
          border-radius: 8px;
          background: transparent;
          border: 1px solid transparent;
          color: ${CF.textMuted};
          cursor: pointer;
          flex-shrink: 0;
          transition: all 0.18s ${CF.ease};
        }
        .desktop-sidebar-toggle:hover {
          background: rgba(255, 255, 255, 0.06);
          color: ${CF.textPrimary};
          border-color: ${CF.borderSubtle};
        }
        .admin-sidebar {
          transition: width 0.24s ${CF.ease}, padding 0.24s ${CF.ease};
        }
        .admin-sidebar.collapsed {
          width: 66px !important;
          padding: 16px 10px !important;
        }
        
        .admin-dashboard-root ::-webkit-scrollbar {
          display: block !important;
          width: 6px !important;
          height: 7px !important;
        }

        .admin-dashboard-root ::-webkit-scrollbar-track {
          background: transparent !important;
        }

        .admin-dashboard-root ::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.14) !important;
          border-radius: 9999px !important;
        }

        .admin-dashboard-root ::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.26) !important;
        }

        .admin-table-scroll {
          overflow-x: auto !important;
          overflow-y: visible !important;
          width: 100% !important;
          scrollbar-width: thin !important;
          scrollbar-color: rgba(255, 255, 255, 0.16) transparent !important;
          touch-action: pan-x pan-y !important;
        }

        .admin-table-scroll::-webkit-scrollbar {
          display: block !important;
          height: 8px !important;
        }

        .admin-table-scroll::-webkit-scrollbar-track {
          background: transparent !important;
          border-top: 1px solid ${CF.borderSubtle} !important;
        }

        .admin-table-scroll::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.14) !important;
          border-radius: 9999px !important;
        }

        .admin-table-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.26) !important;
        }

        @media (max-width: 900px) {
          .admin-sidebar, .admin-sidebar.collapsed { position: fixed !important; left: -100%; width: 248px !important; padding: 18px 14px !important; transition: left 0.26s ${CF.ease}; z-index: 999999; height: 100dvh; box-shadow: 16px 0 48px rgba(0,0,0,0.75); }
          .admin-sidebar.open, .admin-sidebar.collapsed.open { left: 0; }
          .desktop-sidebar-toggle { display: none !important; }
          .hamburger-btn { display: inline-flex; align-items: center; justify-content: center; }
          .mobile-close-btn { display: inline-flex; align-items: center; justify-content: center; }
          .mobile-overlay.open { display: block; position: fixed; inset: 0; background: rgba(6,8,12,0.62); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); z-index: 999998; pointer-events: auto; }
          .top-bar-container { flex-direction: column !important; align-items: stretch !important; gap: 10px; padding: 12px 16px !important; }
          .header-title-group { width: 100%; justify-content: space-between; }
          .search-container { width: 100% !important; margin-left: 0 !important; }
          .top-bar-actions { width: 100%; display: flex; gap: 8px; }
          .top-bar-actions button { flex: 1; justify-content: center; }
          .content-area { padding: 16px !important; }
          .hide-on-mobile { display: none; }
        }
      `}</style>

      {/* Mobile Drawer Overlay */}
      <div className={`mobile-overlay ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />

      {/* Enterprise Cloudflare-style Control Plane Sidebar */}
      <SidebarCollapsedCtx.Provider value={isRailCollapsed}>
      <div className={`admin-sidebar ${sidebarOpen ? 'open' : ''} ${isRailCollapsed ? 'collapsed' : ''}`} style={sidebarStyle}>
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", overflowY: "auto", overflowX: "hidden", paddingBottom: "16px" }}>
          <div style={{ display: "flex", justifyContent: isRailCollapsed ? "center" : "space-between", alignItems: "center", paddingBottom: "14px", borderBottom: `1px solid ${CF.borderSubtle}`, minHeight: "34px" }}>
            {isRailCollapsed ? (
              <button
                type="button"
                className="desktop-sidebar-toggle"
                onClick={toggleSidebarCollapsed}
                title="Expand navigation pane (Ctrl+B)"
                aria-label="Expand left pane"
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "10px",
                  background: CF.accentBg,
                  border: `1px solid ${CF.accentBorder}`,
                  color: CF.accent,
                }}
              >
                <PanelLeftOpen size={17} />
              </button>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <div style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "10px",
                    background: CF.accentBg,
                    border: `1px solid ${CF.accentBorder}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: CF.accent,
                    fontWeight: "700",
                    fontSize: "13px",
                    fontFamily: CF.mono,
                    flexShrink: 0
                  }}>
                    {(APP_CONFIG.appNamePrefix || "NH").slice(0, 2).toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={logoStyle}>
                      {APP_CONFIG.appNamePrefix || "Naija"}
                      <span style={{ color: CF.accent, marginLeft: "4px" }}>Console</span>
                    </div>
                    <div style={{ fontSize: "10px", color: CF.textMuted, fontWeight: "600", fontFamily: CF.mono, letterSpacing: "0.06em" }}>CONTROL PLANE</div>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "2px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="desktop-sidebar-toggle"
                    onClick={toggleSidebarCollapsed}
                    title="Collapse navigation pane (Ctrl+B)"
                    aria-label="Collapse left pane"
                  >
                    <PanelLeftClose size={16} />
                  </button>
                  <button className="mobile-close-btn" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={18} /></button>
                </div>
              </>
            )}
          </div>
          
          <div style={{ display: "flex", flexDirection: "column", gap: isRailCollapsed ? "12px" : "18px" }}>
            {/* Section 1: Analytics & Telemetry */}
            <div>
              <SidebarGroupLabel label="Analytics & Telemetry" />
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <SidebarBtn active={activeTab === "overview" && !searchQuery} onClick={() => handleTabSwitch("overview")} icon={<LayoutDashboard size={15} />} label="Overview" />
                <SidebarBtn
                  active={activeTab === "behavior" && !searchQuery}
                  onClick={() => handleTabSwitch("behavior")}
                  icon={<Brain size={15} />}
                  label="Behavior & AI"
                  badge="AI"
                  badgeTone="accent"
                />
                <SidebarBtn
                  active={activeTab === "stories" && !searchQuery}
                  onClick={() => handleTabSwitch("stories")}
                  icon={<Radio size={15} />}
                  label="Story Intelligence"
                  badge={overview.active_stories > 0 ? `${overview.active_stories} Live` : null}
                  badgeTone="success"
                />
                <SidebarBtn
                  active={activeTab === "downloads" && !searchQuery}
                  onClick={() => handleTabSwitch("downloads")}
                  icon={<Download size={15} />}
                  label="Download Audit"
                  badge={overview.today_downloads > 0 ? `${overview.today_downloads} Today` : null}
                  count={overview.total_downloads}
                />
                <SidebarBtn
                  active={activeTab === "engagement_likes" && !searchQuery}
                  onClick={() => handleTabSwitch("engagement_likes")}
                  icon={<Heart size={15} />}
                  label="Video Likes"
                  badge={overview.likes_24h > 0 ? `+${overview.likes_24h}` : null}
                  count={overview.total_likes}
                />
                <SidebarBtn
                  active={activeTab === "engagement_comments" && !searchQuery}
                  onClick={() => handleTabSwitch("engagement_comments")}
                  icon={<MessageSquare size={15} />}
                  label="Comments"
                  badge={overview.comments_24h > 0 ? `+${overview.comments_24h}` : null}
                  count={overview.total_comments}
                />
                <SidebarBtn
                  active={activeTab === "engagement_saves" && !searchQuery}
                  onClick={() => handleTabSwitch("engagement_saves")}
                  icon={<Star size={15} />}
                  label="Bookmark Saves"
                  badge={overview.saves_24h > 0 ? `+${overview.saves_24h}` : null}
                  count={overview.total_saves}
                />
                <SidebarBtn
                  active={activeTab === "engagement_follows" && !searchQuery}
                  onClick={() => handleTabSwitch("engagement_follows")}
                  icon={<Users size={15} />}
                  label="Creator Follows"
                  badge={overview.follows_24h > 0 ? `+${overview.follows_24h}` : null}
                  count={overview.total_follows}
                />
              </div>
            </div>

            {/* Section 2: Operations & Directory */}
            <div>
              <SidebarGroupLabel label="Operations" />
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <SidebarBtn active={activeTab === "creators" && !searchQuery} onClick={() => handleTabSwitch("creators")} icon={<Sparkles size={15} />} label="Creators & CRM" count={overview.total_creators} />
                <SidebarBtn
                  active={activeTab === "userbots" && !searchQuery}
                  onClick={() => handleTabSwitch("userbots")}
                  icon={<Bot size={15} />}
                  label="Userbots"
                  badge={overview.active_userbots > 0 ? `${overview.active_userbots} Live` : null}
                  badgeTone="accent"
                  count={overview.total_userbots}
                />
                <SidebarBtn
                  active={activeTab === "tasks" && !searchQuery}
                  onClick={() => handleTabSwitch("tasks")}
                  icon={<Layers size={15} />}
                  label="Engine Tasks"
                  badge={engineTasksMeta?.error_count > 0 ? `${engineTasksMeta.error_count} Err` : null}
                  badgeTone="danger"
                  count={engineTasksMeta?.total_tasks || null}
                />
                <SidebarBtn
                  active={activeTab === "cookies" && !searchQuery}
                  onClick={() => handleTabSwitch("cookies")}
                  icon={<KeyRound size={15} />}
                  label="Cookies & Sessions"
                  badge={
                    cookiesMeta?.critical_count > 0
                      ? `${cookiesMeta.critical_count} Err`
                      : cookiesMeta?.expiring_soon_count > 0
                        ? `${cookiesMeta.expiring_soon_count} Exp`
                        : null
                  }
                  badgeTone={cookiesMeta?.critical_count > 0 ? "danger" : "warning"}
                  count={cookiesMeta ? `${cookiesMeta.healthy_count}/${cookiesMeta.total_slots}` : null}
                />
                <SidebarBtn
                  active={activeTab === "ai_ops" && !searchQuery}
                  onClick={() => handleTabSwitch("ai_ops")}
                  icon={<Brain size={15} />}
                  label="AI Models & Spend"
                  badge={
                    aiOpsMeta?.deprecated_models_count > 0
                      ? `${aiOpsMeta.deprecated_models_count} Dead`
                      : aiOpsMeta?.alerts_count > 0
                        ? `${aiOpsMeta.alerts_count} Alert`
                        : null
                  }
                  badgeTone={aiOpsMeta?.deprecated_models_count > 0 ? "danger" : "warning"}
                  count={
                    aiOpsMeta?.remaining_credits_usd != null
                      ? `$${Number(aiOpsMeta.remaining_credits_usd).toFixed(2)}`
                      : null
                  }
                />
                <SidebarBtn
                  active={activeTab === "seo" && !searchQuery}
                  onClick={() => handleTabSwitch("seo")}
                  icon={<Globe size={15} />}
                  label="SEO & Indexing"
                  badge={
                    seoMeta?.missing_seo_desc > 0
                      ? `${seoMeta.missing_seo_desc} Miss`
                      : null
                  }
                  badgeTone={seoMeta?.missing_seo_desc >= 150 ? "danger" : "warning"}
                  count={
                    seoMeta?.overall_seo_score != null
                      ? `${seoMeta.overall_seo_score}%`
                      : null
                  }
                />
                <SidebarBtn active={activeTab === "videos" && !searchQuery} onClick={() => handleTabSwitch("videos")} icon={<Video size={15} />} label="Content Catalog" count={overview.total_videos} />
                <SidebarBtn active={activeTab === "users" && !searchQuery} onClick={() => handleTabSwitch("users")} icon={<Users size={15} />} label="User Accounts" count={overview.total_users} />
              </div>
            </div>

            {/* Section 3: Finance & Trust */}
            <div>
              <SidebarGroupLabel label="Finance & Trust" />
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <SidebarBtn active={activeTab === "transactions" && !searchQuery} onClick={() => handleTabSwitch("transactions")} icon={<CreditCard size={15} />} label="Transactions" />
                <SidebarBtn
                  active={activeTab === "kyc" && !searchQuery}
                  onClick={() => handleTabSwitch("kyc")}
                  icon={<ShieldCheck size={15} />}
                  label="KYC Queue"
                  badge={overview.pending_kyc > 0 ? overview.pending_kyc : null}
                  badgeTone="warning"
                />
                <SidebarBtn
                  active={activeTab === "support" && !searchQuery}
                  onClick={() => handleTabSwitch("support")}
                  icon={<ShieldAlert size={15} />}
                  label="Issues & Support"
                  badge={overview.open_diagnostics > 0 ? overview.open_diagnostics : null}
                  badgeTone={overview.open_tickets > 0 ? "danger" : "warning"}
                />
                <SidebarBtn
                  active={activeTab === "moderation" && !searchQuery}
                  onClick={() => handleTabSwitch("moderation")}
                  icon={<Flag size={15} />}
                  label="Incident Queue"
                  badge={overview.pending_reports > 0 ? overview.pending_reports : null}
                  badgeTone="danger"
                />
              </div>
            </div>
          </div>
        </div>

        <div style={{ borderTop: `1px solid ${CF.borderSubtle}`, paddingTop: "14px" }}>
          {isRailCollapsed ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
              <div
                title={`@${user.username} · Administrator`}
                style={{ width: "34px", height: "34px", borderRadius: "50%", background: CF.accentBg, border: `1px solid ${CF.accentBorder}`, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "700", color: CF.accent, fontSize: "12px", fontFamily: CF.mono }}
              >
                {user.username ? user.username.charAt(0).toUpperCase() : "A"}
              </div>
              <button
                onClick={onLogout}
                title="Exit Console"
                aria-label="Exit Console"
                style={{ ...logoutBtnStyle, width: "40px", height: "36px", padding: 0, justifyContent: "center" }}
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px", padding: "0 2px" }}>
                <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: CF.accentBg, border: `1px solid ${CF.accentBorder}`, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "700", color: CF.accent, fontSize: "12px", fontFamily: CF.mono, flexShrink: 0 }}>
                  {user.username ? user.username.charAt(0).toUpperCase() : "A"}
                </div>
                <div style={{ overflow: "hidden", flex: 1 }}>
                  <div style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: CF.mono }}>
                    @{user.username}
                  </div>
                  <div style={{ fontSize: "11px", color: CF.textMuted }}>Administrator</div>
                </div>
              </div>
              <button onClick={onLogout} style={logoutBtnStyle}><LogOut size={14} /> Exit Console</button>
            </>
          )}
        </div>
      </div>
      </SidebarCollapsedCtx.Provider>

      {/* Main Content Area */}
      <div className="admin-main-content" style={mainContentStyle}>
        {/* Top Enterprise Header & Breadcrumb Bar */}
        <div className="top-bar-container" style={topBarStyle}>
          <div className="header-title-group" style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", flex: 1, minWidth: 0 }}>
            <button className="hamburger-btn" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
              <Menu size={20} />
            </button>
            <button
              type="button"
              className="desktop-sidebar-toggle"
              onClick={toggleSidebarCollapsed}
              title={isRailCollapsed ? "Expand navigation pane (Ctrl+B)" : "Collapse navigation pane (Ctrl+B)"}
              aria-label={isRailCollapsed ? "Expand left pane" : "Collapse left pane"}
            >
              {isRailCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", minWidth: 0 }}>
              <span className="hide-on-mobile" style={{ color: CF.textMuted, fontWeight: "500" }}>NaijaHomemade</span>
              <span className="hide-on-mobile" style={{ color: CF.borderStrong }}>/</span>
              <span className="hide-on-mobile" style={{ color: CF.textSecondary, fontWeight: "500" }}>{activeMeta.section}</span>
              <span className="hide-on-mobile" style={{ color: CF.borderStrong }}>/</span>
              <h1 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary, letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>
                {searchQuery ? "Global Search" : activeMeta.title}
              </h1>
            </div>
            
            {/* Command Search Bar */}
            <div className="search-container cf-focus-wrap" style={searchBarStyle}>
              <Search size={14} color={CF.textMuted} style={{ flexShrink: 0 }} />
              <input 
                type="text" 
                placeholder="Search users, videos, creators..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                style={searchInputStyle} 
              />
              {searchQuery && <X size={13} color={CF.textMuted} style={{ cursor: "pointer", flexShrink: 0 }} onClick={() => setSearchQuery("")} />}
            </div>
          </div>
          
          <div className="top-bar-actions" style={{ display: "flex", gap: "8px", flexShrink: 0 }}>
            <button onClick={() => openExportModal()} style={refreshBtnStyle} title="Open Enterprise Export Suite">
              <FileDown size={14} color={CF.accent} />
              <span className="hide-on-mobile">Export</span>
            </button>
            <button onClick={fetchData} style={refreshBtnStyle} disabled={loading || !!searchQuery} title="Refresh workspace telemetry">
              <RefreshCw size={14} style={{ animation: loading ? "spin 1s linear infinite" : "none" }} /> 
              <span className="hide-on-mobile">Refresh</span>
            </button>
            <button onClick={() => setShowUploadModal(true)} style={uploadBtnStyle}>
              <UploadCloud size={14} /> <span>Upload Media</span>
            </button>
          </div>
        </div>

        {/* Content Viewport */}
        <div className="content-area" style={contentAreaStyle}>
          {/* Global Search Results Override */}
          {searchQuery.trim() ? (
            isSearching ? (
              <div style={centerFlex}><RefreshCw size={28} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} /></div>
            ) : globalSearchResults ? (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "18px" }}>
                  <div style={{ color: CF.textSecondary, fontSize: "13px" }}>
                    Search results for <strong style={{ color: CF.textPrimary, fontFamily: CF.mono }}>"{searchQuery}"</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => openExportModal({ dataset: "search", filters: { q: searchQuery.trim() } })}
                    style={cfStyles.btnSecondary}
                  >
                    <FileDown size={13} color={CF.accent} />
                    <span>Export Results</span>
                  </button>
                </div>

                {/* Users Found */}
                <h3 style={{ color: CF.textPrimary, fontSize: "13px", fontWeight: "600", marginBottom: "10px", display: "flex", alignItems: "center", gap: "8px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                  <Users size={14} color={CF.textMuted} /> Users ({globalSearchResults.users?.length || 0})
                </h3>
                {globalSearchResults.users?.length > 0 && (
                  <div style={{ ...tableContainerStyle, marginBottom: "24px" }}>
                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "850px" }}>
                        <thead>
                          <tr>
                            <th style={thStyle}>Username</th>
                            <th style={thStyle}>Email</th>
                            <th style={thStyle}>Tier</th>
                            <th style={thStyle}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {globalSearchResults.users.map(u => (
                            <tr key={u.id} style={trStyle}>
                              <td style={{ ...tdStyle, fontWeight: "600" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                  <span>{u.username}</span>
                                  {u.is_userbot && <CfStatusPill tone="accent" label="Userbot" mono />}
                                </div>
                              </td>
                              <td style={{ ...tdStyle, color: CF.textSecondary, fontFamily: CF.mono, fontSize: "12px" }}>{u.email}</td>
                              <td style={tdStyle}>
                                {u.is_premium ? (
                                  <CfStatusPill
                                    tone="accent"
                                    label={Number(u.active_subscriptions_count || 0) > 1 ? `VIP · ${u.active_subscriptions_count}` : "VIP"}
                                  />
                                ) : (
                                  <span style={freeBadge}>Free</span>
                                )}
                              </td>
                              <td style={tdStyle}>
                                <div style={{ display: "flex", gap: "6px" }}>
                                  <button onClick={() => setEditingItem({ type: u.is_userbot ? 'userbot' : 'user', data: u })} style={iconBtnStyle} title="Edit User"><Edit3 size={14} /></button>
                                  <button onClick={() => setDeleteWarning({ type: 'user', id: u.id, name: u.username })} style={{ ...iconBtnStyle, color: CF.danger }} title="Delete"><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Videos Found */}
                <h3 style={{ color: CF.textPrimary, fontSize: "13px", fontWeight: "600", marginBottom: "10px", display: "flex", alignItems: "center", gap: "8px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                  <Video size={14} color={CF.textMuted} /> Videos ({globalSearchResults.videos?.length || 0})
                </h3>
                {globalSearchResults.videos?.length > 0 && (
                  <div style={{ ...tableContainerStyle, marginBottom: "24px" }}>
                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "850px" }}>
                        <thead>
                          <tr>
                            <th style={thStyle}>Preview</th>
                            <th style={thStyle}>Caption</th>
                            <th style={thStyle}>Category</th>
                            <th style={thStyle}>Views</th>
                            <th style={thStyle}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {globalSearchResults.videos.map(v => (
                            <tr key={v.id} style={trStyle}>
                              <td style={tdStyle}>
                                <img src={v.thumbnail_url || '/assets/default-avatar.png'} alt="" style={{ width: "40px", height: "40px", objectFit: "cover", borderRadius: "8px", border: `1px solid ${CF.borderSubtle}` }} />
                              </td>
                              <td style={{ ...tdStyle, fontWeight: "500", maxWidth: "300px" }}>{v.caption || "Untitled"}</td>
                              <td style={tdStyle}><span style={cfCategoryBadgeStyle(v.category)}>{v.category}</span></td>
                              <td style={{ ...tdStyle, fontFamily: CF.mono, fontSize: "12px" }}>{(v.views || 0).toLocaleString()}</td>
                              <td style={tdStyle}>
                                <div style={{ display: "flex", gap: "6px" }}>
                                  <button onClick={() => setEditingItem({ type: 'video', data: v })} style={iconBtnStyle} title="Edit"><Edit3 size={14} /></button>
                                  <button onClick={() => setDeleteWarning({ type: 'video', id: v.id, name: v.caption })} style={{ ...iconBtnStyle, color: CF.danger }} title="Delete"><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Creators Found */}
                {globalSearchResults.creators?.length > 0 && (
                  <>
                    <h3 style={{ color: CF.textPrimary, fontSize: "13px", fontWeight: "600", marginBottom: "10px", display: "flex", alignItems: "center", gap: "8px", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                      <Sparkles size={14} color={CF.textMuted} /> Creators ({globalSearchResults.creators.length})
                    </h3>
                    <div style={{ ...tableContainerStyle, marginBottom: "24px" }}>
                      <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                        <table className="cf-table" style={{ ...tableStyle, minWidth: "850px" }}>
                          <thead>
                            <tr>
                              <th style={thStyle}>Creator</th>
                              <th style={thStyle}>Category</th>
                              <th style={thStyle}>Monthly Rate</th>
                              <th style={thStyle}>Verified</th>
                              <th style={thStyle}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {globalSearchResults.creators.map(c => (
                              <tr key={c.id} style={trStyle}>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                    <img src={c.avatar_url || '/assets/default-avatar.png'} alt="" style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }} />
                                    <div>
                                      <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>{c.display_name || c.username}</div>
                                      <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{c.username}</div>
                                    </div>
                                  </div>
                                </td>
                                <td style={{ ...tdStyle, color: CF.textSecondary }}>{c.creator_category || "Creator"}</td>
                                <td style={{ ...tdStyle, fontFamily: CF.mono, color: Number(c.subscription_price) > 0 ? CF.accent : CF.textMuted, fontWeight: "600" }}>
                                  {Number(c.subscription_price) > 0 ? `${Number(c.subscription_price).toLocaleString()} Stars/mo` : "Free"}
                                </td>
                                <td style={tdStyle}>
                                  {c.is_verified ? <TwitterVerifiedBadge size={14} /> : <span style={{ color: CF.textMuted, fontSize: "12px" }}>Unverified</span>}
                                </td>
                                <td style={tdStyle}>
                                  <button onClick={() => window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: c.username }))} style={iconBtnStyle} title="View Public Profile">
                                    <ExternalLink size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : <div style={centerFlex}><p style={{ color: CF.textMuted }}>No results found.</p></div>
          ) : loading && !statsData && !storyAnalytics && activeTab !== "support" ? (
            <div style={centerFlex}><RefreshCw size={28} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} /></div>
          ) : (
            <>
              {/* 🟢 OVERVIEW TAB: EXECUTIVE INTELLIGENCE & INTERACTIVE CHARTS */}
              <div key={activeTab} className="admin-calm-tab-panel">
              {activeTab !== "behavior" && activeTab !== "tasks" && activeTab !== "cookies" && activeTab !== "ai_ops" && activeTab !== "seo" && (
                <div style={{ marginBottom: "20px" }}>
                  <AdminAiAuditPanel
                    key={activeTab}
                    domain={activeTab}
                    defaultExpanded={activeTab === "overview"}
                  />
                </div>
              )}
              {activeTab === "overview" && statsData && (
                <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                  
                  {/* Row 1: Primary KPI Spec Strip */}
                  <div style={gridStatsStyle}>
                    <StatCard
                      title="Catalog Videos"
                      value={(overview.total_videos || 0).toLocaleString()}
                      subtitle={`${(overview.total_views || 0).toLocaleString()} total impressions`}
                      icon={<Video size={15} color={CF.textMuted} />}
                    />
                    <StatCard
                      title="Registered Users"
                      value={(overview.total_users || 0).toLocaleString()}
                      subtitle={`${overview.premium_users || 0} VIP subscribers (${financials.active_subscriptions || 0} passes)`}
                      icon={<Users size={15} color={CF.textMuted} />}
                    />
                    <StatCard
                      title="Approved USD Crypto"
                      value={`$${(financials.approved_usd || 0).toFixed(2)}`}
                      subtitle={`${financials.approved_usd_count || 0} orders • $${(financials.pending_crypto_usd || 0).toLocaleString()} pending`}
                      icon={<TrendingUp size={15} color={CF.textMuted} />}
                    />
                    <StatCard
                      title="Approved NGN Bank"
                      value={`₦${(financials.approved_ngn || 0).toLocaleString()}`}
                      subtitle={`${financials.approved_ngn_count || 0} transfers • ₦${(financials.pending_bank_ngn || 0).toLocaleString()} pending`}
                      icon={<CreditCard size={15} color={CF.textMuted} />}
                    />
                    <StatCard
                      title="Video Downloads"
                      value={(overview.total_downloads || 0).toLocaleString()}
                      subtitle={`${overview.today_downloads || 0} completed in last 24h`}
                      icon={<Download size={15} color={CF.textMuted} />}
                    />
                    <div
                      onClick={() => handleTabSwitch("userbots")}
                      style={{ cursor: "pointer" }}
                      title="Click to open Userbot Command Center"
                    >
                      <StatCard
                        title="Autonomous Userbots"
                        value={`${(overview.active_userbots || 0).toLocaleString()} / ${(overview.total_userbots || 0).toLocaleString()}`}
                        subtitle={`${(overview.userbot_posts_total || 0).toLocaleString()} community drops • ${(overview.userbot_engagements_24h || 0).toLocaleString()} 24h actions`}
                        icon={<Bot size={15} color={CF.accent} />}
                      />
                    </div>
                  </div>

                  {/* Row 2: Interactive Platform Growth Chart */}
                  <div style={cardContainerStyle}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px", flexWrap: "wrap", gap: "12px" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <BarChart3 size={16} color={CF.accent} />
                          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                            Platform Trajectory
                          </h2>
                        </div>
                        <p style={{ margin: "3px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
                          Rolling time-series telemetry across core acquisition and ingest vectors.
                        </p>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                        {/* Metric Selector */}
                        <div style={{ display: "flex", gap: "4px", background: CF.bgCanvas, borderRadius: "9999px", padding: "4px", border: `1px solid ${CF.borderSubtle}` }}>
                          {[
                            { id: "signups", label: "Signups" },
                            { id: "uploads", label: "Uploads" },
                            { id: "stories", label: "24h Stories" },
                            { id: "revenue", label: "USD Revenue" }
                          ].map(m => (
                            <button
                              key={m.id}
                              onClick={() => setChartMetric(m.id)}
                              style={{
                                border: "none",
                                background: chartMetric === m.id ? CF.accentBg : "transparent",
                                color: chartMetric === m.id ? CF.accent : CF.textSecondary,
                                padding: "6px 13px",
                                borderRadius: "9999px",
                                fontSize: "12px",
                                fontWeight: chartMetric === m.id ? "600" : "500",
                                cursor: "pointer",
                                transition: `all 0.18s ${CF.ease}`
                              }}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {/* Timeframe Selector */}
                        <div style={{ display: "flex", gap: "3px", background: CF.bgCanvas, borderRadius: "9999px", padding: "4px", border: `1px solid ${CF.borderSubtle}` }}>
                          {[
                            { id: "7", label: "7D" },
                            { id: "14", label: "14D" },
                            { id: "30", label: "30D" }
                          ].map(tf => (
                            <button
                              key={tf.id}
                              onClick={() => setChartTimeframe(tf.id)}
                              style={{
                                border: "none",
                                background: chartTimeframe === tf.id ? CF.accentBg : "transparent",
                                color: chartTimeframe === tf.id ? CF.accent : CF.textMuted,
                                padding: "6px 11px",
                                borderRadius: "9999px",
                                fontSize: "11px",
                                fontWeight: "600",
                                fontFamily: CF.mono,
                                cursor: "pointer",
                                transition: `all 0.18s ${CF.ease}`
                              }}
                            >
                              {tf.label}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => openExportModal({ dataset: "overview", filters: { timeframe: chartTimeframe }, currentViewRows: timeSeries.slice(-parseInt(chartTimeframe)) })}
                          style={{ ...cfStyles.btnSecondary, padding: "5px 10px" }}
                          title="Export Overview KPIs, Time-Series, Categories & Top Creators"
                        >
                          <FileDown size={13} color={CF.accent} />
                          <span>Export</span>
                        </button>
                      </div>
                    </div>

                    {/* SVG Interactive Chart Component */}
                    <InteractiveTimeSeriesChart 
                      data={timeSeries.slice(-parseInt(chartTimeframe))} 
                      metric={chartMetric} 
                    />
                  </div>

                  {/* Row 3: Category Distribution & Storage Architecture */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "16px" }}>
                    
                    {/* Category Breakdown */}
                    <div style={cardContainerStyle}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <PieChart size={16} color={CF.textSecondary} />
                          <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                            Catalog Distribution
                          </h3>
                        </div>
                        <span style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>{(overview.total_videos || 0).toLocaleString()} items</span>
                      </div>

                      {/* Stacked Proportional Bar */}
                      <CategoryDistributionBar 
                        categories={categories} 
                        totalVideos={overview.total_videos || 1} 
                        onSelectCategory={(cat) => setSelectedCategoryDetail(cat)}
                        selectedCategory={selectedCategoryDetail}
                      />

                      {/* Category Grid Tiles */}
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: "8px", marginTop: "14px" }}>
                        {categories.slice(0, 8).map(c => {
                          const pct = (((c.count || 0) / (overview.total_videos || 1)) * 100).toFixed(1);
                          const isVip = String(c.category).toLowerCase() === "premium" || String(c.category).toLowerCase() === "vip";
                          return (
                            <div 
                              key={c.category}
                              onClick={() => {
                                setVideoCategoryFilter(c.category);
                                setActiveTab("videos");
                              }}
                              style={{
                                background: CF.bgElevated,
                                border: `1px solid ${CF.borderSubtle}`,
                                borderRadius: "12px",
                                padding: "10px 12px",
                                cursor: "pointer",
                                transition: `border-color 0.18s ${CF.ease}, background 0.18s ${CF.ease}`
                              }}
                              title="Click to inspect videos in this category"
                            >
                              <div style={{ fontSize: "12px", fontWeight: "600", color: isVip ? CF.accent : CF.textPrimary, textTransform: "capitalize", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span>{c.category}</span>
                                <span style={{ color: CF.textMuted, fontSize: "11px", fontFamily: CF.mono }}>{pct}%</span>
                              </div>
                              <div style={{ fontSize: "11px", color: CF.textSecondary, marginTop: "3px", fontVariantNumeric: "tabular-nums" }}>
                                {c.count.toLocaleString()} vids • {(c.views || 0).toLocaleString()} views
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Infrastructure & Engagement Health */}
                    <div style={cardContainerStyle}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
                        <Database size={16} color={CF.textSecondary} />
                        <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                          Infrastructure & Community Velocity
                        </h3>
                      </div>

                      {/* Storage Distribution */}
                      <div style={{ marginBottom: "18px" }}>
                        <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "600", marginBottom: "8px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                          Storage Pipeline Architecture
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                          <StorageRow 
                            name="Cloudflare R2 Storage (Direct CDN)" 
                            count={storage.r2 || 0} 
                            total={overview.total_videos || 1} 
                            color={CF.accent} 
                          />
                          <StorageRow 
                            name="Cloudflare Stream HLS Nodes" 
                            count={storage.stream || 0} 
                            total={overview.total_videos || 1} 
                            color="#e5e7eb" 
                          />
                          <StorageRow 
                            name="Telegram Fast CDN Fallback" 
                            count={storage.telegram || 0} 
                            total={overview.total_videos || 1} 
                            color="#6b7280" 
                          />
                        </div>
                      </div>

                      {/* Engagement Ratios */}
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                          <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                            Platform Engagement Telemetry
                          </div>
                          <span style={{ fontSize: "10.5px", color: CF.accent, fontFamily: CF.mono }}>Click metric to inspect</span>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "8px" }}>
                          <EngagementCard
                            title="Video Likes"
                            count={overview.total_likes || 0}
                            delta24h={overview.likes_24h}
                            icon={<Heart size={13} color="#fb7185" />}
                            onClick={() => handleTabSwitch("engagement_likes")}
                          />
                          <EngagementCard
                            title="Comments"
                            count={overview.total_comments || 0}
                            delta24h={overview.comments_24h}
                            icon={<MessageSquare size={13} color={CF.accent} />}
                            onClick={() => handleTabSwitch("engagement_comments")}
                          />
                          <EngagementCard
                            title="Bookmark Saves"
                            count={overview.total_saves || 0}
                            delta24h={overview.saves_24h}
                            icon={<Star size={13} color="#fbbf24" />}
                            onClick={() => handleTabSwitch("engagement_saves")}
                          />
                          <EngagementCard
                            title="Creator Follows"
                            count={overview.total_follows || 0}
                            delta24h={overview.follows_24h}
                            icon={<Users size={13} color="#4ade80" />}
                            onClick={() => handleTabSwitch("engagement_follows")}
                          />
                        </div>

                        <div
                          onClick={() => handleTabSwitch("userbots")}
                          style={{
                            marginTop: "10px",
                            background: CF.accentBg,
                            border: `1px solid ${CF.accentBorder}`,
                            borderRadius: "14px",
                            padding: "12px 14px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "10px",
                            cursor: "pointer",
                            transition: `background 0.18s ${CF.ease}, border-color 0.18s ${CF.ease}`
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <Bot size={15} color={CF.accent} />
                            <div>
                              <div style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary }}>
                                Userbot Fleet: {overview.active_userbots || 0} Active • {overview.userbot_posts_total || 0} Posts
                              </div>
                              <div style={{ fontSize: "11px", color: CF.textSecondary, fontFamily: CF.mono }}>
                                +{overview.userbot_posts_24h || 0} posts & {overview.userbot_engagements_24h || 0} engagements in last 24h
                              </div>
                            </div>
                          </div>
                          <span style={{ fontSize: "11px", fontWeight: "600", color: CF.accent, display: "inline-flex", alignItems: "center", gap: "3px" }}>
                            Inspect Fleet <ArrowUpRight size={12} />
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Row 4: Top Creators Performance Leaderboard */}
                  <div style={tableContainerStyle}>
                    <div style={cfStyles.panelHeader}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <Sparkles size={15} color={CF.accent} />
                        <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                          Top Content Producers
                        </h3>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => openExportModal({ dataset: "overview", filters: { subSection: "top_creators" }, currentViewRows: topCreators })}
                          style={{ ...cfStyles.btnSecondary, padding: "5px 10px" }}
                          title="Export Top Producers"
                        >
                          <FileDown size={13} color={CF.accent} />
                          <span>Export</span>
                        </button>
                        <button 
                          onClick={() => handleTabSwitch("creators")} 
                          style={{ ...cfStyles.btnSecondary, padding: "5px 10px", color: CF.accent, borderColor: CF.accentBorder, background: CF.accentBg }}
                        >
                          View All {overview.total_creators || 0} Creators <ArrowUpRight size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "850px" }}>
                        <thead>
                          <tr>
                            <th style={thStyle}>Rank & Creator</th>
                            <th style={thStyle}>Type</th>
                            <th style={thStyle}>Category</th>
                            <th style={thStyle}>Total Views</th>
                            <th style={thStyle}>Videos</th>
                            <th style={thStyle}>Active Subscribers</th>
                            <th style={thStyle}>Followers</th>
                            <th style={thStyle}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {topCreators.map((c, idx) => (
                            <tr key={c.id} style={trStyle}>
                              <td style={tdStyle}>
                                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                  <span style={{ fontSize: "11px", fontWeight: "600", fontFamily: CF.mono, color: idx === 0 ? CF.accent : CF.textMuted, width: "22px" }}>
                                    #{idx + 1}
                                  </span>
                                  <img 
                                    src={c.avatar_url || '/assets/default-avatar.png'} 
                                    alt="" 
                                    style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }} 
                                    onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                                  />
                                  <div>
                                    <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                      <span style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>{c.display_name || c.username}</span>
                                      {c.is_verified && <TwitterVerifiedBadge size={13} />}
                                    </div>
                                    <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{c.username}</span>
                                  </div>
                                </div>
                              </td>
                              <td style={tdStyle}>
                                {c.is_managed ? (
                                  <span style={cfBadgeStyle("neutral")}>TELEGRAM</span>
                                ) : (
                                  <span style={cfBadgeStyle("accent")}>WEB</span>
                                )}
                              </td>
                              <td style={tdStyle}>
                                <span style={{ color: CF.textSecondary, fontSize: "12px", textTransform: "capitalize" }}>{c.creator_category || "Creator"}</span>
                              </td>
                              <td style={{ ...tdStyle, fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                                {Number(c.total_views || 0).toLocaleString()}
                              </td>
                              <td style={{ ...tdStyle, color: CF.textSecondary, fontFamily: CF.mono }}>{c.total_posts || 0}</td>
                              <td style={{ ...tdStyle, fontWeight: "600", fontFamily: CF.mono, color: Number(c.active_subs) > 0 ? CF.success : CF.textMuted }}>
                                {c.active_subs || 0} VIP
                              </td>
                              <td style={{ ...tdStyle, color: CF.textSecondary, fontFamily: CF.mono }}>{c.followers_count || 0}</td>
                              <td style={tdStyle}>
                                <button 
                                  onClick={() => window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: c.username }))}
                                  style={iconBtnStyle} 
                                  title="View Public Profile"
                                >
                                  <ExternalLink size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                </div>
              )}

              {/* 🟢 STORY VIEWS & STATUS INTELLIGENCE TAB */}
              {activeTab === "stories" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                  {/* Row 1: Story Pulse KPIs */}
                  <div style={gridStatsStyle}>
                    <StatCard 
                      title="Total Story Views" 
                      value={(storyAnalytics?.summary?.total_views || 0).toLocaleString()} 
                      subtitle={`${(storyAnalytics?.summary?.views_30d || 0).toLocaleString()} in rolling 30 days`}
                      icon={<Eye size={15} color={CF.textMuted} />} 
                    />
                    <StatCard 
                      title="Today's Views (24h)" 
                      value={(storyAnalytics?.summary?.views_24h || 0).toLocaleString()} 
                      subtitle={`${storyAnalytics?.summary?.unique_viewers_24h || 0} unique viewers active today`}
                      icon={<TrendingUp size={15} color={CF.textMuted} />} 
                    />
                    <StatCard 
                      title="Weekly Views (7d)" 
                      value={(storyAnalytics?.summary?.views_7d || 0).toLocaleString()} 
                      subtitle="7-day rolling story engagement"
                      icon={<Calendar size={15} color={CF.textMuted} />} 
                    />
                    <StatCard 
                      title="Live Active Stories" 
                      value={`${storyAnalytics?.summary?.active_stories_count || 0} Stories`} 
                      subtitle={`Across ${storyAnalytics?.summary?.active_creators_count || 0} creators (Avg ${storyAnalytics?.summary?.avg_views_per_story || 0}/story)`}
                      icon={<Radio size={15} color={CF.accent} />} 
                    />
                  </div>

                  {/* Subtab Navigator */}
                  <div style={{ display: "flex", gap: "8px", borderBottom: `1px solid ${CF.borderSubtle}`, paddingBottom: "12px", flexWrap: "wrap" }}>
                    {[
                      { id: "creators", label: "Creator Performance (24h / 7d / 30d)", icon: <Users size={14} /> },
                      { id: "catalog", label: `Story Catalog (${storiesData.total || 0})`, icon: <PlayCircle size={14} /> },
                      { id: "feed", label: `Live Viewers Feed (${storyAnalytics?.recent_views?.length || 0})`, icon: <Activity size={14} /> }
                    ].map(st => (
                      <button
                        key={st.id}
                        onClick={() => setStorySubTab(st.id)}
                        style={{
                          ...cfSegmentBtnStyle(storySubTab === st.id),
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "7px",
                          padding: "7px 14px"
                        }}
                      >
                        {st.icon} {st.label}
                      </button>
                    ))}
                  </div>

                  {/* SUBTAB 1: CREATOR STORY VIEWS (DAY / WEEK / MONTH) */}
                  {storySubTab === "creators" && (
                    <div>
                      {/* Search & Sort Bar */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "12px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                          <div className="cf-focus-wrap" style={{ display: "flex", alignItems: "center", gap: "8px", background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, padding: "7px 14px", borderRadius: "9999px", width: "260px", transition: `all 0.18s ${CF.ease}` }}>
                            <Search size={14} color={CF.textMuted} />
                            <input 
                              type="text" 
                              placeholder="Filter creators by handle or name..." 
                              value={creatorStorySearch} 
                              onChange={(e) => setCreatorStorySearch(e.target.value)} 
                              style={{ background: "transparent", border: "none", color: CF.textPrimary, outline: "none", width: "100%", fontSize: "12px" }}
                            />
                            {creatorStorySearch && <X size={12} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => setCreatorStorySearch("")} />}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span style={{ fontSize: "12px", color: CF.textMuted, fontWeight: "500" }}>Sort:</span>
                            <select
                              value={creatorStorySort}
                              onChange={(e) => setCreatorStorySort(e.target.value)}
                              style={cfStyles.select}
                            >
                              <option value="views_24h">Today's Views (24h)</option>
                              <option value="views_7d">This Week's Views (7d)</option>
                              <option value="views_30d">This Month's Views (30d)</option>
                              <option value="total_views">All-Time Story Views</option>
                              <option value="unique_viewers">Unique Viewers Base</option>
                              <option value="active_stories">Active Stories Live</option>
                            </select>
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => openExportModal({ dataset: "story_creators", filters: { search: creatorStorySearch.trim() }, sortConfig: { key: creatorStorySort, direction: "desc" }, currentViewRows: filteredStoryCreators, totalMatchingCount: filteredStoryCreators.length })}
                            style={{ ...cfStyles.btnSecondary, padding: "5px 10px" }}
                            title="Export Creator Story Performance"
                          >
                            <FileDown size={13} color={CF.accent} />
                            <span>Export</span>
                          </button>
                          {/* Horizontal Table Scroll Controls */}
                          {renderTableScrollControls("creator-story-table-container", 10)}
                        </div>
                      </div>

                      {/* Creators Story Analytics Table */}
                      <div style={tableContainerStyle}>
                        <div 
                          id="creator-story-table-container"
                          className="admin-table-scroll" 
                          onWheel={handleTableWheel}
                          style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}
                        >
                          <table className="cf-table" style={{ ...tableStyle, minWidth: "1100px" }}>
                            <thead>
                              <tr>
                                <th style={thStyle}>Creator Profile</th>
                                <th style={thStyle}>Category</th>
                                <th style={thStyle}>Stories Status</th>
                                <th style={{ ...thStyle, color: CF.accent }}>Today (24h)</th>
                                <th style={thStyle}>Week (7d)</th>
                                <th style={thStyle}>Month (30d)</th>
                                <th style={thStyle}>Total Views</th>
                                <th style={thStyle}>Unique Viewers</th>
                                <th style={thStyle}>Last Story</th>
                                <th style={thStyle}>Viewers List</th>
                              </tr>
                            </thead>
                            <tbody>
                              {paginatedStoryCreators.length === 0 ? (
                                <tr>
                                  <td colSpan={10} style={{ ...tdStyle, textAlign: "center", padding: "36px", color: CF.textMuted }}>
                                    No creator matches found.
                                  </td>
                                </tr>
                              ) : (
                                paginatedStoryCreators.map((c, i) => (
                                  <tr key={c.creator_username || i} style={trStyle}>
                                    <td style={tdStyle}>
                                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                        <img 
                                          src={c.avatar_url || '/assets/default-avatar.png'} 
                                          alt="" 
                                          style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                                          onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                                        />
                                        <div>
                                          <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                            <span style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>{c.display_name || c.creator_username}</span>
                                            {c.is_verified && <TwitterVerifiedBadge size={13} />}
                                          </div>
                                          <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "2px" }}>
                                            <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{c.creator_username}</span>
                                            <span style={{ ...cfBadgeStyle(c.is_managed ? "neutral" : "accent"), fontSize: "9px", padding: "1px 5px" }}>
                                              {c.is_managed ? "TELEGRAM" : "WEB"}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                    <td style={tdStyle}>
                                      <span style={cfBadgeStyle("neutral")}>
                                        {c.creator_category || "Creator"}
                                      </span>
                                    </td>
                                    <td style={tdStyle}>
                                      <div style={{ fontSize: "12px", color: CF.textPrimary, fontWeight: "600", fontFamily: CF.mono }}>
                                        {c.total_stories_posted || 0} total
                                      </div>
                                      <div style={{ fontSize: "11px", marginTop: "3px" }}>
                                        {c.active_stories > 0 ? (
                                          <CfStatusPill tone="success" label={`${c.active_stories} Active`} mono />
                                        ) : (
                                          <span style={{ color: CF.textMuted, fontFamily: CF.mono }}>0 active</span>
                                        )}
                                      </div>
                                    </td>
                                    <td style={tdStyle}>
                                      <span style={{ ...cfBadgeStyle("accent"), fontFamily: CF.mono, fontWeight: "600" }}>
                                        {(c.views_24h || 0).toLocaleString()}
                                      </span>
                                    </td>
                                    <td style={{ ...tdStyle, fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                                      {(c.views_7d || 0).toLocaleString()}
                                    </td>
                                    <td style={{ ...tdStyle, fontWeight: "500", color: CF.textSecondary, fontFamily: CF.mono }}>
                                      {(c.views_30d || 0).toLocaleString()}
                                    </td>
                                    <td style={{ ...tdStyle, fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                                      {(c.total_views || 0).toLocaleString()}
                                    </td>
                                    <td style={{ ...tdStyle, color: CF.textSecondary, fontFamily: CF.mono }}>
                                      {(c.unique_viewers || 0).toLocaleString()} users
                                    </td>
                                    <td style={{ ...tdStyle, color: CF.textMuted, fontSize: "11px", whiteSpace: "nowrap", fontFamily: CF.mono }}>
                                      {formatRelativeTime(c.last_story_at)}
                                    </td>
                                    <td style={tdStyle}>
                                      <button
                                        onClick={() => handleOpenCreatorStoryViewers(c)}
                                        style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11px" }}
                                        title="View list of all users who watched this creator's stories"
                                      >
                                        <Users size={13} color={CF.accent} /> Viewers
                                      </button>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>

                        {/* Pagination Bar */}
                        {renderPagination({
                          currentPage: creatorStoryPage,
                          totalPages: totalCreatorStoryPages,
                          totalItems: filteredStoryCreators.length,
                          itemsPerPage: creatorStoryLimit,
                          onPageChange: setCreatorStoryPage,
                          onLimitChange: setCreatorStoryLimit,
                          limitOptions: [10, 20, 50],
                          itemLabel: "creators"
                        })}
                      </div>
                    </div>
                  )}

                  {/* SUBTAB 2: STORY CATALOG & REAL-TIME STATUS */}
                  {storySubTab === "catalog" && (
                    <div>
                      {/* Filter Bar */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                          {/* Status Filter */}
                          <div style={{ display: "flex", gap: "4px", background: CF.bgSurface, borderRadius: "9999px", padding: "4px", border: `1px solid ${CF.borderSubtle}` }}>
                            {[
                              { id: "all", label: "All Stories" },
                              { id: "active", label: `Active (${storyAnalytics?.summary?.active_stories_count || 0})` },
                              { id: "expired", label: "Expired" }
                            ].map(sf => (
                              <button
                                key={sf.id}
                                onClick={() => { setStoryFilter(sf.id); setStoriesPage(1); }}
                                style={{
                                  border: "none",
                                  background: storyFilter === sf.id ? CF.accentBg : "transparent",
                                  color: storyFilter === sf.id ? CF.accent : CF.textSecondary,
                                  padding: "6px 12px",
                                  borderRadius: "9999px",
                                  fontSize: "12px",
                                  fontWeight: storyFilter === sf.id ? "600" : "500",
                                  cursor: "pointer",
                                  transition: `all 0.18s ${CF.ease}`
                                }}
                              >
                                {sf.label}
                              </button>
                            ))}
                          </div>

                          {/* Creator Filter Dropdown */}
                          <select
                            value={storyCreatorFilter}
                            onChange={(e) => { setStoryCreatorFilter(e.target.value); setStoriesPage(1); }}
                            style={cfStyles.select}
                          >
                            <option value="all">All Creators</option>
                            {(storyAnalytics?.creators || []).map(c => (
                              <option key={c.creator_username} value={c.creator_username}>
                                @{c.creator_username} ({c.active_stories || 0} active)
                              </option>
                            ))}
                          </select>

                          {/* Search Input */}
                          <div className="cf-focus-wrap" style={{ display: "flex", alignItems: "center", gap: "6px", background: CF.bgElevated, padding: "7px 14px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}`, transition: `all 0.18s ${CF.ease}` }}>
                            <Search size={13} color={CF.textMuted} />
                            <input
                              type="text"
                              placeholder="Search anthem or handle..."
                              value={storySearchTerm}
                              onChange={(e) => setStorySearchTerm(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { setStoriesPage(1); fetchStoriesCatalogOnly(); } }}
                              style={{ background: "transparent", border: "none", color: CF.textPrimary, fontSize: "12px", outline: "none", width: "180px" }}
                            />
                            {storySearchTerm && <X size={12} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => { setStorySearchTerm(""); setStoriesPage(1); }} />}
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                          <div style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
                            Total: <strong style={{ color: CF.textPrimary }}>{storiesData.total.toLocaleString()}</strong>
                          </div>
                          <button
                            type="button"
                            onClick={() => openExportModal({ dataset: "stories", filters: { status: storyFilter, creator: storyCreatorFilter, search: storySearchTerm.trim() }, currentViewRows: storiesData.stories || [], totalMatchingCount: storiesData.total })}
                            style={{ ...cfStyles.btnSecondary, padding: "5px 10px" }}
                            title="Export Story Catalog"
                          >
                            <FileDown size={13} color={CF.accent} />
                            <span>Export</span>
                          </button>
                          {renderTableScrollControls("catalog-story-table-container", 9)}
                        </div>
                      </div>

                      {/* Stories Catalog Table */}
                      <div style={tableContainerStyle}>
                        <div 
                          id="catalog-story-table-container"
                          className="admin-table-scroll" 
                          onWheel={handleTableWheel}
                          style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}
                        >
                          <table className="cf-table" style={{ ...tableStyle, minWidth: "1150px" }}>
                            <thead>
                              <tr>
                                <th style={thStyle}>Preview</th>
                                <th style={thStyle}>Creator</th>
                                <th style={thStyle}>Lifecycle Status</th>
                                <th style={thStyle}>Audio Track</th>
                                <th style={thStyle}>Duration</th>
                                <th style={thStyle}>Views</th>
                                <th style={thStyle}>Unique Viewers</th>
                                <th style={thStyle}>Created</th>
                                <th style={thStyle}>Inspect</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(storiesData.stories || []).map(s => {
                                const isActive = s.is_currently_active;
                                return (
                                  <tr key={s.id} style={trStyle}>
                                    <td style={tdStyle}>
                                      <div 
                                        onClick={() => setStoryPreviewModal(s)}
                                        style={{ 
                                          width: "44px", 
                                          height: "58px", 
                                          borderRadius: "8px", 
                                          background: CF.bgElevated, 
                                          position: "relative", 
                                          overflow: "hidden", 
                                          cursor: "pointer",
                                          border: isActive ? `1px solid ${CF.success}` : `1px solid ${CF.borderSubtle}`
                                        }}
                                        title="Preview vertical story clip"
                                      >
                                        <img 
                                          src={s.thumbnail_url || '/assets/default-avatar.png'} 
                                          alt="" 
                                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                                          onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                                        />
                                        <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                          <Play size={14} color={CF.textPrimary} fill={CF.textPrimary} />
                                        </div>
                                      </div>
                                    </td>
                                    <td style={tdStyle}>
                                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                        <img 
                                          src={s.avatar_url || '/assets/default-avatar.png'} 
                                          alt="" 
                                          style={{ width: "30px", height: "30px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                                          onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                                        />
                                        <div>
                                          <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px", display: "flex", alignItems: "center", gap: "4px" }}>
                                            {s.display_name || s.username}
                                            {s.is_verified && <TwitterVerifiedBadge size={12} />}
                                          </div>
                                          <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{s.username}</div>
                                        </div>
                                      </div>
                                    </td>
                                    <td style={tdStyle}>
                                      {isActive ? (
                                        <div>
                                          <CfStatusPill tone="success" label="ACTIVE" mono />
                                          <div style={{ fontSize: "11px", color: CF.textSecondary, marginTop: "3px", fontFamily: CF.mono }}>
                                            {formatTimeRemaining(s.seconds_remaining)}
                                          </div>
                                        </div>
                                      ) : (
                                        <div>
                                          <CfStatusPill tone="neutral" label="EXPIRED" mono />
                                          <div style={{ fontSize: "11px", color: CF.textMuted, marginTop: "3px", fontFamily: CF.mono }}>
                                            {new Date(s.expires_at).toLocaleDateString()}
                                          </div>
                                        </div>
                                      )}
                                    </td>
                                    <td style={{ ...tdStyle, maxWidth: "220px" }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                        <Music size={12} color={CF.accent} style={{ flexShrink: 0 }} />
                                        <span style={{ fontSize: "12px", color: CF.textPrimary, fontWeight: "500", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                          {s.sound_title || "Original Audio"}
                                        </span>
                                      </div>
                                    </td>
                                    <td style={{ ...tdStyle, color: CF.textSecondary, fontSize: "12px", fontFamily: CF.mono }}>
                                      {s.duration || 0}s
                                    </td>
                                    <td style={tdStyle}>
                                      <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px", fontFamily: CF.mono }}>
                                        {(s.view_count || 0).toLocaleString()}
                                      </div>
                                      {s.views_24h > 0 && (
                                        <div style={{ fontSize: "11px", color: CF.success, fontFamily: CF.mono }}>
                                          +{s.views_24h} 24h
                                        </div>
                                      )}
                                    </td>
                                    <td style={{ ...tdStyle, color: CF.textSecondary, fontWeight: "500", fontFamily: CF.mono }}>
                                      {(s.unique_viewers || 0).toLocaleString()}
                                    </td>
                                    <td style={{ ...tdStyle, color: CF.textMuted, fontSize: "11px", whiteSpace: "nowrap", fontFamily: CF.mono }}>
                                      {new Date(s.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                    </td>
                                    <td style={tdStyle}>
                                      <button
                                        onClick={() => handleOpenStoryViewers(s)}
                                        style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11px" }}
                                        title="Inspect list of users who watched this story"
                                      >
                                        <Eye size={13} color={CF.accent} /> Viewers ({s.view_count || 0})
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {/* Rich Pagination Bar */}
                        {renderPagination({
                          currentPage: storiesPage,
                          totalPages: storiesData.total_pages,
                          totalItems: storiesData.total,
                          itemsPerPage: storiesLimit,
                          onPageChange: setStoriesPage,
                          onLimitChange: setStoriesLimit,
                          limitOptions: [10, 15, 25, 50],
                          itemLabel: "stories"
                        })}
                      </div>
                    </div>
                  )}

                  {/* SUBTAB 3: LIVE VIEWERS TELEMETRY FEED */}
                  {storySubTab === "feed" && (
                    <div style={tableContainerStyle}>
                      <div style={cfStyles.panelHeader}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <Activity size={15} color={CF.accent} />
                            <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                              Story Views Event Stream
                            </h3>
                          </div>
                          <p style={{ margin: "3px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
                            Recent authenticated playback events across all creator status reels.
                          </p>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => openExportModal({ dataset: "story_views", filters: {}, currentViewRows: paginatedRecentViews, totalMatchingCount: recentStoryViews.length })}
                            style={{ ...cfStyles.btnSecondary, padding: "5px 10px" }}
                            title="Export Story Views Telemetry"
                          >
                            <FileDown size={13} color={CF.accent} />
                            <span>Export</span>
                          </button>
                          {renderTableScrollControls("feed-story-table-container", 7)}
                        </div>
                      </div>

                      <div 
                        id="feed-story-table-container"
                        className="admin-table-scroll" 
                        onWheel={handleTableWheel}
                        style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}
                      >
                        <table className="cf-table" style={{ ...tableStyle, minWidth: "1000px" }}>
                          <thead>
                            <tr>
                              <th style={thStyle}>Viewer Member</th>
                              <th style={thStyle}>Tier</th>
                              <th style={thStyle}>Story Creator</th>
                              <th style={thStyle}>Audio Track</th>
                              <th style={thStyle}>State</th>
                              <th style={thStyle}>Timestamp</th>
                              <th style={thStyle}>Preview</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paginatedRecentViews.length === 0 ? (
                              <tr>
                                <td colSpan={7} style={{ ...tdStyle, textAlign: "center", padding: "36px", color: CF.textMuted }}>
                                  No live story view telemetry recorded yet.
                                </td>
                              </tr>
                            ) : (
                              paginatedRecentViews.map(rv => (
                              <tr key={rv.view_id} style={trStyle}>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                    <img 
                                      src={rv.viewer_avatar_url || '/assets/default-avatar.png'} 
                                      alt="" 
                                      style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                                      onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                                    />
                                    <div>
                                      <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>
                                        {rv.viewer_display_name || rv.viewer_username || "Registered User"}
                                      </div>
                                      <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                                        {rv.viewer_email || `@${rv.viewer_username}`}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  {rv.viewer_is_premium ? (
                                    <CfStatusPill tone="accent" label="VIP" />
                                  ) : (
                                    <span style={freeBadge}>Standard</span>
                                  )}
                                </td>
                                <td style={tdStyle}>
                                  <span style={{ fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono, fontSize: "12px" }}>
                                    @{rv.creator_username}
                                  </span>
                                </td>
                                <td style={{ ...tdStyle, maxWidth: "200px" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                    <Music size={12} color={CF.accent} style={{ flexShrink: 0 }} />
                                    <span style={{ fontSize: "12px", color: CF.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      {rv.sound_title || "Audio"}
                                    </span>
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  {rv.is_currently_active ? (
                                    <CfStatusPill tone="success" label="ACTIVE" mono />
                                  ) : (
                                    <CfStatusPill tone="neutral" label="EXPIRED" mono />
                                  )}
                                </td>
                                <td style={{ ...tdStyle, color: CF.textPrimary, fontSize: "12px", whiteSpace: "nowrap", fontFamily: CF.mono }}>
                                  <div>{formatRelativeTime(rv.viewed_at)}</div>
                                  <div style={{ fontSize: "10px", color: CF.textMuted }}>
                                    {new Date(rv.viewed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  <button
                                    onClick={() => setStoryPreviewModal({
                                      video_url: rv.video_url,
                                      sound_title: rv.sound_title,
                                      username: rv.creator_username,
                                      display_name: rv.creator_display_name
                                    })}
                                    style={iconBtnStyle}
                                    title="Preview Story Video"
                                  >
                                    <Play size={13} color={CF.accent} fill={CF.accent} />
                                  </button>
                                </td>
                              </tr>
                            )))}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Bar */}
                      {renderPagination({
                        currentPage: storyFeedPage,
                        totalPages: totalFeedPages,
                        totalItems: recentStoryViews.length,
                        itemsPerPage: storyFeedLimit,
                        onPageChange: setStoryFeedPage,
                        onLimitChange: setStoryFeedLimit,
                        limitOptions: [10, 20, 30],
                        itemLabel: "views"
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 🟢 MODERATION & REPORTS QUEUE TAB */}
              {activeTab === "moderation" && (
                <div>
                  <div style={{ ...cardContainerStyle, marginBottom: "16px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <ShieldAlert size={17} color={CF.accent} />
                          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                            Incident & Moderation Queue
                          </h2>
                        </div>
                        <p style={{ margin: "3px 0 0 0", fontSize: "12px", color: CF.textMuted }}>
                          Review flagged community submissions, copyright claims, and policy violations.
                        </p>
                      </div>

                      {/* Status Filter Tabs */}
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                        {[
                          { id: "pending", label: "Pending", count: reportCounts.pending_count },
                          { id: "actioned_deleted", label: "Deleted", count: reportCounts.actioned_count },
                          { id: "dismissed", label: "Dismissed", count: reportCounts.dismissed_count },
                          { id: "all", label: "All Reports", count: reportCounts.total_count }
                        ].map(f => {
                          const isActive = reportStatusFilter === f.id;
                          return (
                            <button
                              key={f.id}
                              onClick={() => setReportStatusFilter(f.id)}
                              style={{ ...cfSegmentBtnStyle(isActive), fontVariantNumeric: "tabular-nums" }}
                            >
                              {f.label} ({f.count || 0})
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => openExportModal({ dataset: "reports", filters: { status: reportStatusFilter }, currentViewRows: reportsList || [], totalMatchingCount: reportsList.length })}
                          style={{ ...cfStyles.btnSecondary, padding: "5px 10px" }}
                          title="Export Incident & Moderation Queue"
                        >
                          <FileDown size={13} color={CF.accent} />
                          <span>Export</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {reportsLoading ? (
                    <div style={centerFlex}><RefreshCw size={28} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} /></div>
                  ) : reportsList.length === 0 ? (
                    <div style={{ ...cardContainerStyle, textAlign: "center", padding: "52px 20px" }}>
                      <CheckCircle size={32} color={CF.success} style={{ margin: "0 auto 10px auto" }} />
                      <h3 style={{ margin: "0 0 4px 0", color: CF.textPrimary, fontSize: "15px", fontWeight: "600" }}>Queue Clear</h3>
                      <p style={{ color: CF.textMuted, fontSize: "13px", margin: 0 }}>
                        {reportStatusFilter === "pending" ? "All reported items have been reviewed and resolved." : "No reports match this status filter."}
                      </p>
                    </div>
                  ) : (
                    <div style={tableContainerStyle}>
                      <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                        <table className="cf-table" style={{ ...tableStyle, minWidth: "1000px" }}>
                          <thead>
                            <tr>
                              <th style={thStyle}>Reported Item</th>
                              <th style={thStyle}>Uploader</th>
                              <th style={thStyle}>Reason</th>
                              <th style={thStyle}>Reported By</th>
                              <th style={thStyle}>Flagged</th>
                              <th style={thStyle}>Resolution</th>
                            </tr>
                          </thead>
                          <tbody>
                            {reportsList.map(r => (
                              <tr key={r.id} style={trStyle}>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                    <div style={{ width: "44px", height: "44px", borderRadius: "8px", background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, overflow: "hidden", flexShrink: 0, position: "relative" }}>
                                      {r.cloudflare_id && r.cloudflare_id !== "none" && !r.cloudflare_id.startsWith("r2:") ? (
                                        <img src={`https://videodelivery.net/${r.cloudflare_id.split('?')[0]}/thumbnails/thumbnail.jpg?time=1s&height=200`} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                      ) : (
                                        <img src={`${APP_CONFIG.apiUrl}/api/thumbnail?chat_id=${r.chat_id}&message_id=${r.message_id}`} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={(e) => { e.target.src = "/assets/default-avatar.png"; }} />
                                      )}
                                    </div>
                                    <div style={{ maxWidth: "260px" }}>
                                      <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                        {r.caption || "Untitled clip"}
                                      </div>
                                      <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "3px" }}>
                                        <span style={cfCategoryBadgeStyle(r.category || "video")}>
                                          {r.category || "video"}
                                        </span>
                                        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                                          {r.views || 0} views
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>
                                    {r.uploader_display_name || r.uploader_username || "Unknown"}
                                  </div>
                                  {r.uploader_username && <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{r.uploader_username}</div>}
                                </td>
                                <td style={tdStyle}>
                                  <CfStatusPill tone="danger" label={r.reason || "Inappropriate Content"} />
                                  {r.details && <div style={{ fontSize: "11px", color: CF.textSecondary, marginTop: "4px" }}>{r.details}</div>}
                                </td>
                                <td style={tdStyle}>
                                  <div style={{ fontSize: "12px", color: CF.textPrimary }}>{r.reporter_username || "Anonymous"}</div>
                                  <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>{r.reporter_email || "N/A"}</div>
                                </td>
                                <td style={{ ...tdStyle, color: CF.textMuted, fontSize: "12px", whiteSpace: "nowrap", fontFamily: CF.mono }}>
                                  {new Date(r.created_at).toLocaleDateString()}
                                </td>
                                <td style={tdStyle}>
                                  {r.status === "actioned_deleted" ? (
                                    <CfStatusPill tone="success" label="Deleted" />
                                  ) : r.status === "actioned_banned" ? (
                                    <CfStatusPill tone="danger" label="Banned" />
                                  ) : r.status === "dismissed" ? (
                                    <CfStatusPill tone="neutral" label="Dismissed" />
                                  ) : (
                                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                      <button
                                        disabled={actioningReportId === r.id}
                                        onClick={() => handleDismissReport(r.id)}
                                        style={{ ...reportActionBtn, background: CF.bgElevated, color: CF.textSecondary, borderColor: CF.borderStrong }}
                                        title="Ignore and dismiss this report"
                                      >
                                        Dismiss
                                      </button>
                                      <button
                                        disabled={actioningReportId === r.id}
                                        onClick={() => handleDeleteReportedVideo(r.id)}
                                        style={{ ...reportActionBtn, background: CF.warningBg, color: CF.warning, borderColor: CF.warningBorder }}
                                        title="Remove video from catalog and purge R2"
                                      >
                                        Delete Video
                                      </button>
                                      <button
                                        disabled={actioningReportId === r.id}
                                        onClick={() => handleBanCreatorReport(r.id)}
                                        style={{ ...reportActionBtn, background: CF.dangerBg, color: CF.danger, borderColor: CF.dangerBorder }}
                                        title="Ban creator account & delete video"
                                      >
                                        Ban Creator
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 🟢 DOWNLOAD INTELLIGENCE & AUDIT TAB */}
              {activeTab === "downloads" && (
                <AdminDownloadsTab overviewStats={overview} onOpenExport={openExportModal} />
              )}

              {/* 🟢 PLATFORM ENGAGEMENT INTELLIGENCE DRILL-DOWNS */}
              {activeTab.startsWith("engagement_") && (
                <AdminEngagementTab
                  type={activeTab.replace("engagement_", "")}
                  onSelectType={(nextTab) => handleTabSwitch(nextTab)}
                  onBackToOverview={() => handleTabSwitch("overview")}
                  onInspectUser={(uid) => setInspectBehaviorUserId(uid)}
                  onOpenExport={openExportModal}
                />
              )}

              {/* 🟢 CREATOR 18+ KYC VERIFICATION QUEUE TAB */}
              {activeTab === "kyc" && (
                <AdminKycTab onPendingCountChange={handleKycPendingCountChange} />
              )}

              {/* 🟢 BEHAVIOR & AI INTELLIGENCE TAB */}
              {activeTab === "behavior" && (
                <AdminUserBehaviorTab
                  onOpenExport={openExportModal}
                  onInspectUser={(uid) => setInspectBehaviorUserId(uid)}
                  onOpenSupportTab={() => handleTabSwitch("support")}
                />
              )}

              {/* 🟢 ISSUES & USER SUPPORT TRIAGE TAB */}
              {activeTab === "support" && (
                <AdminSupportTab
                  onOpenCountChange={handleSupportCountChange}
                  onInspectUser={(uid) => setInspectBehaviorUserId(uid)}
                />
              )}

              {/* 🟢 ENGINE TASKS & AUTOMATION CONTROL TAB */}
              {activeTab === "tasks" && (
                <AdminTasksTab
                  refreshSignal={tasksRefreshSignal}
                  onOverviewMetaChange={setEngineTasksMeta}
                />
              )}

              {/* 🍪 DEDICATED COOKIES & SESSIONS COMMAND CENTER */}
              {activeTab === "cookies" && (
                <AdminCookiesTab
                  refreshSignal={cookiesRefreshSignal}
                  onCookiesMetaChange={setCookiesMeta}
                  onOpenTasksTab={() => handleTabSwitch("tasks")}
                />
              )}

              {/* 🧠 DEDICATED AI MODELS, TOKENS, SPEND & OPS COMMAND CENTER */}
              {activeTab === "ai_ops" && (
                <AdminAiOpsTab
                  refreshSignal={aiOpsRefreshSignal}
                  onAiOpsMetaChange={setAiOpsMeta}
                />
              )}

              {/* 🔎 DEDICATED SEO, INDEXING & ORGANIC GROWTH COMMAND CENTER */}
              {activeTab === "seo" && (
                <AdminSeoTab
                  refreshSignal={seoRefreshSignal}
                  onSeoMetaChange={setSeoMeta}
                />
              )}

              {/* 🟢 AUTONOMOUS USERBOTS FLEET TAB */}
              {activeTab === "userbots" && (
                <AdminUserbotsTab
                  userbots={userbotsData.userbots}
                  stats={userbotsData.stats}
                  recentActivity={userbotsData.recent_activity}
                  loading={userbotsLoading}
                  onRefresh={fetchData}
                  onToggleBan={handleToggleUserbotBan}
                  onEditUserbot={(bot) => setEditingItem({ type: "userbot", data: { ...bot } })}
                  onDeleteUserbot={(bot) => setDeleteWarning({ type: "user", id: bot.id, name: `@${bot.username}` })}
                  onOpenExport={openExportModal}
                />
              )}

              {/* 🟢 CREATORS TAB */}
              {activeTab === "creators" && (
                <>
                  <div style={{ ...gridStatsStyle, marginBottom: "20px" }}>
                    <StatCard 
                      title="Total Creators" 
                      value={creatorAnalytics.total} 
                      subtitle={`${creatorAnalytics.managed} Telegram + ${creatorAnalytics.total - creatorAnalytics.managed} Web`}
                      icon={<Sparkles size={15} color={CF.textMuted} />} 
                    />
                    <StatCard 
                      title="Verified Badges" 
                      value={creatorAnalytics.verified} 
                      subtitle={`${Math.round((creatorAnalytics.verified / (creatorAnalytics.total || 1)) * 100)}% verification rate`}
                      icon={<CheckCircle size={15} color={CF.textMuted} />} 
                    />
                    <StatCard 
                      title="Active VIP Fans" 
                      value={creatorAnalytics.totalSubs} 
                      subtitle="Recurring fan memberships"
                      icon={<Users size={15} color={CF.textMuted} />} 
                    />
                    <StatCard 
                      title="Total Gifts Volume" 
                      value={`${Number(creatorAnalytics.totalTips).toLocaleString()} Stars`} 
                      subtitle="Collectible fan gifts in Stars"
                      icon={<Heart size={15} color={CF.accent} />} 
                    />
                  </div>

                  <AdminCreatorMonetizationPanel
                    onSelectCreatorFilter={(nextFilter) => {
                      setCreatorFilter(nextFilter);
                      setCurrentPage(1);
                    }}
                    onAfterRemediation={() => fetchData()}
                  />

                  {/* Filter Toolbar */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {[
                        { id: "all", label: "All Creators" },
                        { id: "telegram", label: "Telegram Funnels" },
                        { id: "web", label: "Web Creators" },
                        { id: "verified", label: "Verified Only" },
                        { id: "unverified", label: "Unverified" },
                        { id: "paid", label: "Paid Subscriptions" },
                        { id: "unverified_paid", label: "Unverified w/ Price" },
                        { id: "empty_paywall", label: "Empty Paywall (0 VIP)" },
                        { id: "converting", label: "Converting" },
                        { id: "free", label: "Free Follow" }
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => { setCreatorFilter(f.id); setCurrentPage(1); }}
                          style={cfSegmentBtnStyle(creatorFilter === f.id)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={handleSyncTelegramCreators}
                        disabled={syncingTelegram}
                        style={{
                          ...cfStyles.btnSecondary,
                          cursor: syncingTelegram ? "not-allowed" : "pointer",
                          opacity: syncingTelegram ? 0.6 : 1
                        }}
                        title="Scan Telegram uploaders and sync into managed creators"
                      >
                        <RefreshCw size={13} color={CF.accent} style={{ animation: syncingTelegram ? "spin 1s linear infinite" : "none" }} />
                        {syncingTelegram ? "Syncing..." : "Sync Telegram Channels"}
                      </button>

                      <select
                        value={creatorCategoryFilter}
                        onChange={(e) => { setCreatorCategoryFilter(e.target.value); setCurrentPage(1); }}
                        style={cfStyles.select}
                      >
                        <option value="all">All Categories</option>
                        <option value="Creator">General Creator</option>
                        <option value="Model">Model</option>
                        <option value="Influencer">Influencer</option>
                        <option value="Dancer">Dancer</option>
                        <option value="Fitness">Fitness</option>
                        <option value="Blogger">Blogger</option>
                        <option value="Musician">Musician</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => openExportModal({ dataset: "creators", filters: { filter: creatorFilter, category: creatorCategoryFilter }, sortConfig, currentViewRows: processedCreators, totalMatchingCount: processedCreators.length })}
                        style={cfStyles.btnSecondary}
                        title="Export Creators & CRM Roster"
                      >
                        <FileDown size={13} color={CF.accent} />
                        <span>Export</span>
                      </button>
                    </div>
                  </div>

                  {/* Creators Table */}
                  <div style={tableContainerStyle}>
                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "1050px" }}>
                        <thead>
                          <tr>
                            <th onClick={() => handleSort('display_name')} style={{ ...thStyle, cursor: "pointer" }}>
                              Creator <SortIcon columnKey="display_name" />
                            </th>
                            <th onClick={() => handleSort('creator_category')} style={{ ...thStyle, cursor: "pointer" }}>
                              Category <SortIcon columnKey="creator_category" />
                            </th>
                            <th onClick={() => handleSort('subscription_price')} style={{ ...thStyle, cursor: "pointer" }}>
                              Monthly Rate <SortIcon columnKey="subscription_price" />
                            </th>
                            <th onClick={() => handleSort('subscribers_count')} style={{ ...thStyle, cursor: "pointer" }}>
                              VIP Fans <SortIcon columnKey="subscribers_count" />
                            </th>
                            <th onClick={() => handleSort('tips_total')} style={{ ...thStyle, cursor: "pointer" }}>
                              Gifts Received <SortIcon columnKey="tips_total" />
                            </th>
                            <th onClick={() => handleSort('posts_count')} style={{ ...thStyle, cursor: "pointer" }}>
                              Posts / Views <SortIcon columnKey="posts_count" />
                            </th>
                            <th onClick={() => handleSort('posts_24h')} style={{ ...thStyle, cursor: "pointer" }}>
                              Vital Signs (24h) <SortIcon columnKey="posts_24h" />
                            </th>
                            <th style={thStyle}>Verification</th>
                            <th style={thStyle}>Status</th>
                            <th style={thStyle}>CRM & Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedCreators.length === 0 ? (
                            <tr>
                              <td colSpan={10} style={{ ...tdStyle, textAlign: "center", padding: "36px 16px", color: CF.textMuted }}>
                                No creators matching this filter.
                              </td>
                            </tr>
                          ) : (
                            paginatedCreators.map(c => (
                              <tr key={c.id} style={trStyle}>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                    <img 
                                      src={c.avatar_url || '/assets/default-avatar.png'} 
                                      alt="" 
                                      style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                                      onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                                    />
                                    <div>
                                      <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                        <span style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>{c.display_name || c.username}</span>
                                        {c.is_verified && <TwitterVerifiedBadge size={13} />}
                                      </div>
                                      <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "2px" }}>
                                        <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{c.username}</span>
                                        <span style={{ ...cfBadgeStyle(c.is_managed ? "neutral" : "accent"), fontSize: "9px", padding: "1px 6px" }}>
                                          {c.is_managed ? "TELEGRAM" : "WEB"}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  <span style={cfBadgeStyle("neutral")}>
                                    {c.creator_category || "Creator"}
                                  </span>
                                </td>
                                <td style={{ ...tdStyle, fontWeight: "600", fontFamily: CF.mono }}>
                                  {Number(c.subscription_price) > 0 ? (
                                    <span style={{ color: CF.accent }}>{Number(c.subscription_price).toLocaleString()} Stars/mo</span>
                                  ) : (
                                    <span style={{ color: CF.textMuted }}>Free</span>
                                  )}
                                </td>
                                <td style={{ ...tdStyle, fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                                  {c.subscribers_count || 0}
                                </td>
                                <td style={tdStyle}>
                                  <span style={{ fontWeight: "600", color: CF.accent, fontFamily: CF.mono }}>{(c.tips_total || 0).toLocaleString()} Stars</span>
                                  <span style={{ display: "block", fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono }}>{c.tips_count || 0} gifts</span>
                                </td>
                                <td style={tdStyle}>
                                  <span style={{ fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>{c.posts_count || 0} posts</span>
                                  <span style={{ display: "block", fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono }}>
                                    {(c.total_views || 0).toLocaleString()} views ·{" "}
                                    <span style={{ color: Number(c.vip_posts_count || 0) > 0 ? CF.accent : (Number(c.subscription_price || 0) > 0 ? CF.warning : CF.textMuted) }}>
                                      {Number(c.vip_posts_count || 0)} VIP
                                    </span>
                                  </span>
                                </td>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                      {Number(c.posts_24h || 0) >= 3 ? (
                                        <CfStatusPill tone="success" label={`${c.posts_24h}/5`} mono />
                                      ) : Number(c.posts_24h || 0) >= 1 ? (
                                        <CfStatusPill tone="warning" label={`${c.posts_24h}/5`} mono />
                                      ) : (
                                        <CfStatusPill tone="danger" label="0/5" mono />
                                      )}
                                      {Number(c.active_stories_count || 0) > 0 && (
                                        <span title={`${c.active_stories_count} active stories`} style={{ ...cfBadgeStyle("accent"), fontSize: "10px", padding: "2px 6px", fontFamily: CF.mono }}>
                                          <Zap size={10} />
                                          {c.active_stories_count}
                                        </span>
                                      )}
                                    </div>
                                    <span style={{ fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono }}>
                                      Last: {formatTimeAgo(c.last_posted_at)}
                                    </span>
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleVerify(c)}
                                      disabled={updatingCreatorId === c.id}
                                      style={{
                                        ...cfStyles.btnSecondary,
                                        padding: "4px 9px",
                                        fontSize: "11px",
                                        background: c.is_verified ? CF.accentBg : CF.bgElevated,
                                        borderColor: c.is_verified ? CF.accentBorder : CF.borderStrong,
                                        color: c.is_verified ? CF.accent : CF.textMuted
                                      }}
                                    >
                                      {c.is_verified ? <TwitterVerifiedBadge size={12} /> : <CheckCircle size={12} color={CF.textMuted} />}
                                      <span>{c.is_verified ? "Verified" : "Unverified"}</span>
                                    </button>
                                    {!c.is_managed && (
                                      <span style={{ fontSize: "10px", fontFamily: CF.mono, color: c.kyc_status === "verified" ? (c.has_kyc_doc ? CF.success : CF.warning) : CF.textMuted }}>
                                        {c.kyc_status === "verified"
                                          ? (c.has_kyc_doc ? "KYC Doc ✓" : "Manual KYC")
                                          : `KYC: ${c.kyc_status || "none"}`}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td style={tdStyle}>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleCreatorStatus(c)}
                                    disabled={updatingCreatorId === c.id}
                                    style={{
                                      ...cfBadgeStyle(c.is_creator ? "success" : "danger"),
                                      cursor: "pointer"
                                    }}
                                  >
                                    <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: c.is_creator ? CF.success : CF.danger }} />
                                    <span>{c.is_creator ? "Active" : "Disabled"}</span>
                                  </button>
                                </td>
                                <td style={tdStyle}>
                                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                                    <button 
                                      type="button"
                                      onClick={() => handleOpenCreatorCrm(c)}
                                      style={{
                                        ...cfStyles.btnSecondary,
                                        padding: "4px 8px",
                                        fontSize: "11px",
                                        background: Number(c.notes_count || 0) > 0 ? CF.accentBg : CF.bgElevated,
                                        borderColor: Number(c.notes_count || 0) > 0 ? CF.accentBorder : CF.borderStrong,
                                        color: Number(c.notes_count || 0) > 0 ? CF.accent : CF.textPrimary
                                      }}
                                      title="Open Creator CRM & Deal Dossier"
                                    >
                                      <FileText size={12} />
                                      <span>CRM</span>
                                      {Number(c.notes_count || 0) > 0 && (
                                        <span style={{ background: CF.accent, color: CF.accentTextOnFill, borderRadius: "9999px", padding: "0 6px", fontSize: "9px", fontWeight: "700", fontFamily: CF.mono }}>
                                          {c.notes_count}
                                        </span>
                                      )}
                                    </button>
                                    <button 
                                      type="button"
                                      onClick={() => setEditingCreator(c)} 
                                      style={iconBtnStyle} 
                                      title="Edit Creator"
                                    >
                                      <Edit3 size={14} />
                                    </button>
                                    <button 
                                      type="button"
                                      onClick={() => window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: c.username }))} 
                                      style={iconBtnStyle} 
                                      title="Preview Public Profile"
                                    >
                                      <ExternalLink size={14} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                    {renderPagination({
                      currentPage,
                      totalPages: totalCreatorPages,
                      totalItems: processedCreators.length,
                      itemsPerPage: ITEMS_PER_PAGE,
                      onPageChange: setCurrentPage,
                      itemLabel: "creators"
                    })}
                  </div>
                </>
              )}

              {/* 🟢 VIDEOS TAB */}
              {activeTab === "videos" && (
                <>
                  <div style={{ ...gridStatsStyle, marginBottom: "20px" }}>
                    <StatCard title="Catalog Clips" value={(videosData.total || 0).toLocaleString()} subtitle="Indexed video records" icon={<PlayCircle size={15} color={CF.textMuted} />} />
                    <StatCard title="Aggregate Plays" value={(videosData.total_views || overview.total_views || 0).toLocaleString()} subtitle="Platform impressions" icon={<Eye size={15} color={CF.textMuted} />} />
                    <StatCard title="Active 24h Stories" value={overview.active_stories || 0} subtitle={`${overview.active_story_creators || 0} creators live`} icon={<Activity size={15} color={CF.textMuted} />} />
                    <StatCard title="Cloudflare R2 Ratio" value={`${Math.round(((storage.r2 || 0) / (overview.total_videos || 1)) * 100)}%`} subtitle={`${(storage.r2 || 0).toLocaleString()} clips in R2`} icon={<Database size={15} color={CF.accent} />} />
                  </div>

                  {/* Filter & Search Bar */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <select
                        value={videoCategoryFilter}
                        onChange={(e) => { setVideoCategoryFilter(e.target.value); setCurrentPage(1); }}
                        style={cfStyles.select}
                      >
                        <option value="all">All Categories ({videosData.total.toLocaleString()})</option>
                        {categories.map(c => (
                          <option key={c.category} value={c.category}>{c.category.charAt(0).toUpperCase() + c.category.slice(1)} ({c.count})</option>
                        ))}
                      </select>

                      <select
                        value={videoSourceFilter}
                        onChange={(e) => { setVideoSourceFilter(e.target.value); setCurrentPage(1); }}
                        style={cfStyles.select}
                      >
                        <option value="all">All Uploaders</option>
                        <option value="creator">Creators Only</option>
                        <option value="userbot">Userbots Only</option>
                      </select>

                      <div className="cf-focus-wrap" style={{ display: "flex", alignItems: "center", gap: "6px", background: CF.bgElevated, padding: "7px 14px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}`, transition: `all 0.18s ${CF.ease}` }}>
                        <Search size={13} color={CF.textMuted} />
                        <input
                          type="text"
                          placeholder="Search captions..."
                          value={videoSearchTerm}
                          onChange={(e) => setVideoSearchTerm(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { setCurrentPage(1); fetchData(); } }}
                          style={{ background: "transparent", border: "none", color: CF.textPrimary, fontSize: "12px", outline: "none", width: "180px" }}
                        />
                        {videoSearchTerm && <X size={12} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => { setVideoSearchTerm(""); setCurrentPage(1); }} />}
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                      <div style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
                        Showing {(videosData.videos || []).length} of {videosData.total.toLocaleString()} clips
                      </div>
                      <button
                        type="button"
                        onClick={() => openExportModal({ dataset: "videos", filters: { category: videoCategoryFilter, source: videoSourceFilter, search: videoSearchTerm.trim() }, sortConfig, currentViewRows: videosData.videos || [], totalMatchingCount: videosData.total })}
                        style={cfStyles.btnSecondary}
                        title="Export Content Catalog"
                      >
                        <FileDown size={13} color={CF.accent} />
                        <span>Export</span>
                      </button>
                    </div>
                  </div>

                  <div style={tableContainerStyle}>
                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "1050px" }}>
                        <thead>
                          <tr>
                            <th style={thStyle}>Preview</th>
                            <th onClick={() => handleSort('caption')} style={{ ...thStyle, cursor: "pointer" }}>Caption & Uploader <SortIcon columnKey="caption" /></th>
                            <th onClick={() => handleSort('category')} style={{ ...thStyle, cursor: "pointer" }}>Category <SortIcon columnKey="category" /></th>
                            <th onClick={() => handleSort('views')} style={{ ...thStyle, cursor: "pointer" }}>Views <SortIcon columnKey="views" /></th>
                            <th onClick={() => handleSort('created_at')} style={{ ...thStyle, cursor: "pointer" }}>Uploaded <SortIcon columnKey="created_at" /></th>
                            <th style={thStyle}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(videosData.videos || []).map(v => (
                            <tr key={v.id} style={trStyle}>
                              <td style={tdStyle}>
                                <img src={v.thumbnail_url || '/assets/default-avatar.png'} alt="" style={{ width: "40px", height: "40px", objectFit: "cover", borderRadius: "8px", border: `1px solid ${CF.borderSubtle}` }} onError={(e) => { e.target.src = "/assets/default-avatar.png"; }} />
                              </td>
                              <td style={{ ...tdStyle, fontWeight: "500", minWidth: "220px", maxWidth: "340px" }}>
                                <div>{v.caption || "Untitled"}</div>
                                {(v.uploader_username || v.uploader_is_userbot) && (
                                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "4px" }}>
                                    {v.uploader_username && (
                                      <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>@{v.uploader_username}</span>
                                    )}
                                    {v.uploader_is_userbot && <CfStatusPill tone="accent" label="USERBOT" mono />}
                                    {v.is_community && !v.uploader_is_userbot && <CfStatusPill tone="neutral" label="COMMUNITY" mono />}
                                  </div>
                                )}
                              </td>
                              <td style={tdStyle}>
                                <span style={cfCategoryBadgeStyle(v.category)}>
                                  {v.category}
                                </span>
                              </td>
                              <td style={{ ...tdStyle, fontWeight: "600", fontFamily: CF.mono }}>{(v.views || 0).toLocaleString()}</td>
                              <td style={{ ...tdStyle, color: CF.textMuted, minWidth: "110px", fontSize: "12px", fontFamily: CF.mono }}>{new Date(v.created_at).toLocaleDateString()}</td>
                              <td style={tdStyle}>
                                <div style={{ display: "flex", gap: "6px" }}>
                                  <button onClick={() => setEditingItem({ type: 'video', data: v })} style={iconBtnStyle} title="Edit Caption/Category"><Edit3 size={14} /></button>
                                  <button onClick={() => setDeleteWarning({ type: 'video', id: v.id, name: v.caption })} style={{ ...iconBtnStyle, color: CF.danger }} title="Delete Clip"><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {renderPagination({
                      currentPage,
                      totalPages: videosData.total_pages,
                      totalItems: videosData.total,
                      itemsPerPage: ITEMS_PER_PAGE,
                      onPageChange: setCurrentPage,
                      itemLabel: "clips"
                    })}
                  </div>
                </>
              )}

              {/* 🟢 USERS TAB */}
              {activeTab === "users" && (
                <>
                  <div style={{ ...gridStatsStyle, marginBottom: "20px" }}>
                    <StatCard title="Registered Accounts" value={(usersData.total || 0).toLocaleString()} subtitle="Total identity records" icon={<Users size={15} color={CF.textMuted} />} />
                    <StatCard
                      title="VIP Subscribers"
                      value={overview.premium_users || 0}
                      subtitle={`${financials.active_subscriptions || 0} active passes • ${Math.round(((overview.premium_users || 0) / (usersData.total || 1)) * 100)}% of users`}
                      icon={<Star size={15} color={CF.accent} />}
                    />
                    <StatCard
                      title="Creators"
                      value={(overview.total_creators || 0).toLocaleString()}
                      subtitle={`${overview.managed_creators || 0} managed • ${overview.web_creators || 0} web`}
                      icon={<Sparkles size={15} color={CF.textMuted} />}
                    />
                    <StatCard title="Admin Accounts" value="1" subtitle="Privileged access" icon={<ShieldCheck size={15} color={CF.textMuted} />} />
                  </div>

                  {/* Users Filter & Export Bar */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <div className="cf-focus-wrap" style={{ display: "flex", alignItems: "center", gap: "6px", background: CF.bgElevated, padding: "7px 14px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}`, transition: `all 0.18s ${CF.ease}` }}>
                        <Search size={13} color={CF.textMuted} />
                        <input
                          type="text"
                          placeholder="Search username or email..."
                          value={userSearchTerm}
                          onChange={(e) => setUserSearchTerm(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { setCurrentPage(1); fetchData(); } }}
                          style={{ background: "transparent", border: "none", color: CF.textPrimary, fontSize: "12px", outline: "none", width: "190px" }}
                        />
                        {userSearchTerm && <X size={12} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => { setUserSearchTerm(""); setCurrentPage(1); }} />}
                      </div>

                      <select
                        value={userAccountTypeFilter}
                        onChange={(e) => { setUserAccountTypeFilter(e.target.value); setCurrentPage(1); }}
                        style={cfStyles.select}
                      >
                        <option value="all">All Account Types</option>
                        <option value="userbot">Userbots Only ({overview.total_userbots || 0})</option>
                        <option value="organic">Organic Users</option>
                        <option value="creator">Creators ({overview.total_creators || 0})</option>
                        <option value="admin">Admins</option>
                      </select>

                      <select
                        value={userTierFilter}
                        onChange={(e) => { setUserTierFilter(e.target.value); setCurrentPage(1); }}
                        style={cfStyles.select}
                      >
                        <option value="all">All Tiers</option>
                        <option value="premium">VIP Subscribers</option>
                        <option value="free">Free Accounts</option>
                      </select>

                      <select
                        value={userRoleFilter}
                        onChange={(e) => { setUserRoleFilter(e.target.value); setCurrentPage(1); }}
                        style={cfStyles.select}
                      >
                        <option value="all">All Roles</option>
                        <option value="user">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                      <div style={{ fontSize: "12px", color: CF.textMuted, fontFamily: CF.mono }}>
                        Showing {(usersData.users || []).length} of {(usersData.total || 0).toLocaleString()} accounts
                      </div>
                      <button
                        type="button"
                        onClick={() => openExportModal({ dataset: "users", filters: { search: userSearchTerm.trim(), tier: userTierFilter, role: userRoleFilter, accountType: userAccountTypeFilter }, sortConfig, currentViewRows: usersData.users || [], totalMatchingCount: usersData.total })}
                        style={cfStyles.btnSecondary}
                        title="Export User Accounts"
                      >
                        <FileDown size={13} color={CF.accent} />
                        <span>Export</span>
                      </button>
                    </div>
                  </div>

                  <div style={tableContainerStyle}>
                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "1050px" }}>
                        <thead>
                          <tr>
                            <th onClick={() => handleSort('username')} style={{ ...thStyle, cursor: "pointer" }}>Username <SortIcon columnKey="username" /></th>
                            <th onClick={() => handleSort('email')} style={{ ...thStyle, cursor: "pointer" }}>Email <SortIcon columnKey="email" /></th>
                            <th style={thStyle}>Type</th>
                            <th onClick={() => handleSort('is_premium')} style={{ ...thStyle, cursor: "pointer" }}>Tier <SortIcon columnKey="is_premium" /></th>
                            <th onClick={() => handleSort('role')} style={{ ...thStyle, cursor: "pointer" }}>Role <SortIcon columnKey="role" /></th>
                            <th style={thStyle}>Last Active</th>
                            <th onClick={() => handleSort('created_at')} style={{ ...thStyle, cursor: "pointer" }}>Joined <SortIcon columnKey="created_at" /></th>
                            <th style={thStyle}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(usersData.users || []).map(u => (
                            <tr key={u.id} style={trStyle}>
                              <td style={{ ...tdStyle, fontWeight: "600", fontFamily: CF.mono, fontSize: "12px" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                  <span>{u.username}</span>
                                  {u.is_banned && <CfStatusPill tone="danger" label="Banned" />}
                                </div>
                              </td>
                              <td style={{ ...tdStyle, color: CF.textSecondary, fontFamily: CF.mono, fontSize: "12px" }}>{u.email}</td>
                              <td style={tdStyle}>
                                {u.is_userbot ? (
                                  <CfStatusPill tone="accent" label="Userbot" mono />
                                ) : (u.is_creator || u.is_managed) ? (
                                  <CfStatusPill tone="success" label="Creator" mono />
                                ) : (
                                  <span style={freeBadge}>Member</span>
                                )}
                              </td>
                              <td style={tdStyle}>
                                {u.is_premium ? (
                                  <CfStatusPill
                                    tone="accent"
                                    label={Number(u.active_subscriptions_count || 0) > 1 ? `VIP · ${u.active_subscriptions_count}` : "VIP"}
                                  />
                                ) : (
                                  <span style={freeBadge}>Free</span>
                                )}
                              </td>
                              <td style={tdStyle}>
                                {u.role === 'admin' ? <CfStatusPill tone="danger" label="Admin" /> : <span style={{ color: CF.textSecondary, textTransform: "capitalize", fontSize: "12px" }}>{u.role}</span>}
                              </td>
                              <td style={{ ...tdStyle, color: CF.textMuted, minWidth: "125px", fontSize: "11.5px", fontFamily: CF.mono }}>
                                {u.last_active_at ? new Date(u.last_active_at).toLocaleDateString() : "—"}
                                {u.signup_source ? <span style={{ display: "block", fontSize: "10px", opacity: 0.7 }}>{u.signup_source}{u.signup_country ? ` · ${u.signup_country}` : ""}</span> : null}
                              </td>
                              <td style={{ ...tdStyle, color: CF.textMuted, minWidth: "110px", fontSize: "12px", fontFamily: CF.mono }}>{new Date(u.created_at).toLocaleDateString()}</td>
                              <td style={tdStyle}>
                                <div style={{ display: "flex", gap: "6px" }}>
                                  <button onClick={() => setInspectBehaviorUserId(u.id)} style={{ ...iconBtnStyle, color: CF.accent }} title="Inspect Behavior & AI Dossier"><Brain size={14} /></button>
                                  <button onClick={() => setEditingItem({ type: u.is_userbot ? 'userbot' : 'user', data: u })} style={iconBtnStyle} title="Edit User Tier/Role"><Edit3 size={14} /></button>
                                  <button onClick={() => setDeleteWarning({ type: 'user', id: u.id, name: u.username })} style={{ ...iconBtnStyle, color: CF.danger }} title="Delete Account"><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {renderPagination({
                      currentPage,
                      totalPages: usersData.total_pages,
                      totalItems: usersData.total,
                      itemsPerPage: ITEMS_PER_PAGE,
                      onPageChange: setCurrentPage,
                      itemLabel: "users"
                    })}
                  </div>
                </>
              )}

              {/* 🟢 TRANSACTIONS TAB */}
              {activeTab === "transactions" && (
                <>
                  <div style={{ ...gridStatsStyle, marginBottom: "20px" }}>
                    <StatCard 
                      title="Approved USD Crypto" 
                      value={`$${(financials.approved_usd || 0).toFixed(2)}`} 
                      subtitle={`${financials.approved_usd_count || 0} completed orders`} 
                      icon={<TrendingUp size={15} color={CF.success} />} 
                    />
                    <StatCard 
                      title="Pending USD Crypto" 
                      value={`$${(financials.pending_crypto_usd || 0).toLocaleString()}`} 
                      subtitle={`${financials.pending_crypto_count || 0} awaiting block confirmation`} 
                      icon={<Clock size={15} color={CF.warning} />} 
                    />
                    <StatCard 
                      title="Approved NGN Bank" 
                      value={`₦${(financials.approved_ngn || 0).toLocaleString()}`} 
                      subtitle={`${financials.approved_ngn_count || 0} settled bank transfers`} 
                      icon={<CreditCard size={15} color={CF.accent} />} 
                    />
                    <StatCard 
                      title="Pending NGN Bank" 
                      value={`₦${(financials.pending_bank_ngn || 0).toLocaleString()}`} 
                      subtitle={`${financials.pending_bank_count || 0} transfers awaiting proof`} 
                      icon={<Clock size={15} color={CF.textMuted} />} 
                    />
                  </div>

                  {/* Live Bank Transfer & Payment Rails Settings Card */}
                  <div style={{
                    marginBottom: "14px",
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: CF.surface,
                    border: `1px solid ${bankSettings.enabled && bankSettings.account_number ? "rgba(52, 211, 153, 0.28)" : CF.border}`,
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "13px", fontWeight: "700", color: CF.text }}>
                          Payment Rails &amp; NGN Bank Transfer
                        </span>
                        <CfStatusPill
                          tone={bankSettings.enabled && bankSettings.account_number ? "success" : "warning"}
                          label={bankSettings.enabled && bankSettings.account_number ? `Bank Active (${bankSettings.bank_name || "NGN"})` : "Bank Disabled"}
                        />
                        <CfStatusPill tone="success" label="Telegram Card/Apple Pay Live" />
                        <CfStatusPill tone="success" label="Crypto Live (BSC/TON/LTC/TRC20)" />
                      </div>
                      <button
                        type="button"
                        onClick={() => setBankSettingsOpen((o) => !o)}
                        style={cfStyles.btnSecondary}
                      >
                        <span>{bankSettingsOpen ? "Hide Bank Settings" : (bankSettings.account_number ? "Edit Bank Account" : "Configure Bank Transfer")}</span>
                      </button>
                    </div>

                    {bankSettingsOpen && (
                      <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: `1px solid ${CF.border}`, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "10px" }}>
                        <div>
                          <div style={{ fontSize: "11px", color: CF.textMuted, marginBottom: "4px", fontFamily: CF.mono }}>BANK NAME (e.g. OPay, Moniepoint, GTBank)</div>
                          <input
                            type="text"
                            value={bankSettings.bank_name || ""}
                            onChange={(e) => setBankSettings((s) => ({ ...s, bank_name: e.target.value }))}
                            placeholder="OPay / Moniepoint / GTBank"
                            style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", background: CF.bg, border: `1px solid ${CF.border}`, color: CF.text, fontSize: "12.5px", boxSizing: "border-box" }}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: "11px", color: CF.textMuted, marginBottom: "4px", fontFamily: CF.mono }}>ACCOUNT NUMBER</div>
                          <input
                            type="text"
                            value={bankSettings.account_number || ""}
                            onChange={(e) => setBankSettings((s) => ({ ...s, account_number: e.target.value }))}
                            placeholder="10-digit account number"
                            style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", background: CF.bg, border: `1px solid ${CF.border}`, color: CF.text, fontSize: "12.5px", fontFamily: CF.mono, boxSizing: "border-box" }}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: "11px", color: CF.textMuted, marginBottom: "4px", fontFamily: CF.mono }}>ACCOUNT NAME</div>
                          <input
                            type="text"
                            value={bankSettings.account_name || ""}
                            onChange={(e) => setBankSettings((s) => ({ ...s, account_name: e.target.value }))}
                            placeholder="Account holder name"
                            style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", background: CF.bg, border: `1px solid ${CF.border}`, color: CF.text, fontSize: "12.5px", boxSizing: "border-box" }}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: "11px", color: CF.textMuted, marginBottom: "4px", fontFamily: CF.mono }}>NGN PER $1 USD</div>
                          <input
                            type="number"
                            value={bankSettings.ngn_per_usd || 1200}
                            onChange={(e) => setBankSettings((s) => ({ ...s, ngn_per_usd: Number(e.target.value || 1200) }))}
                            style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", background: CF.bg, border: `1px solid ${CF.border}`, color: CF.text, fontSize: "12.5px", fontFamily: CF.mono, boxSizing: "border-box" }}
                          />
                        </div>
                        <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginTop: "4px" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: CF.text, cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={Boolean(bankSettings.enabled)}
                              onChange={(e) => setBankSettings((s) => ({ ...s, enabled: e.target.checked }))}
                            />
                            <span>Enable Bank Transfer rail live inside Checkout / Star Store</span>
                          </label>
                          <button
                            type="button"
                            disabled={savingBankSettings}
                            onClick={async () => {
                              setSavingBankSettings(true);
                              try {
                                const token = localStorage.getItem("token");
                                const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/payment-settings`, {
                                  method: "PUT",
                                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                  body: JSON.stringify(bankSettings)
                                });
                                const data = await res.json();
                                if (!res.ok || !data.success) throw new Error(data.error || "Failed to save bank settings");
                                setBankSettings(data.bank_transfer);
                                showToast(
                                  data.bank_transfer.enabled
                                    ? "Bank Transfer rail is now LIVE in checkout!"
                                    : "Payment settings saved (Bank Transfer disabled).",
                                  "success"
                                );
                              } catch (err) {
                                showToast(err.message || "Could not save bank settings", "error");
                              } finally {
                                setSavingBankSettings(false);
                              }
                            }}
                            style={{ ...cfStyles.btnPrimary, opacity: savingBankSettings ? 0.65 : 1 }}
                          >
                            {savingBankSettings ? "Saving..." : "Save Bank Settings"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Currency & Status Filter */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {[
                        { id: "all", label: "All Currencies" },
                        { id: "USD", label: "USD Crypto (< ₦1k)" },
                        { id: "NGN", label: "NGN Bank (≥ ₦1k)" }
                      ].map(c => (
                        <button
                          key={c.id}
                          onClick={() => { setTxCurrencyFilter(c.id); setCurrentPage(1); }}
                          style={cfSegmentBtnStyle(txCurrencyFilter === c.id)}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                      {[
                        { id: "all", label: "All Statuses" },
                        { id: "APPROVED", label: "Approved" },
                        { id: "PENDING", label: "Pending" },
                        { id: "EXPIRED", label: "Expired" },
                        { id: "FAILED", label: "Failed" }
                      ].map(s => (
                        <button
                          key={s.id}
                          onClick={() => { setTxStatusFilter(s.id); setCurrentPage(1); }}
                          style={cfSegmentBtnStyle(txStatusFilter === s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={reconcilingCrypto}
                        onClick={async () => {
                          setReconcilingCrypto(true);
                          try {
                            const token = localStorage.getItem("token");
                            const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/transactions/reconcile`, {
                              method: "POST",
                              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                              body: JSON.stringify({ lookbackDays: 45, batchLimit: 400 }),
                            });
                            const data = await res.json();
                            if (!res.ok || !data.success) throw new Error(data.error || "Reconciliation failed");
                            const s = data.summary || {};
                            showToast(
                              `Reconciled ${s.checked || 0} invoices: ${s.approved || 0} approved, ${(s.expired || 0) + (s.legacy_expired || 0)} expired, ${(s.failed || 0) + (s.orphan_failed || 0)} failed`,
                              "success"
                            );
                            const statsRes = await fetch(`${APP_CONFIG.apiUrl}/api/admin/stats`, {
                              headers: { Authorization: `Bearer ${token}` },
                            });
                            if (statsRes.ok) setStatsData(await statsRes.json());
                            await fetchData();
                          } catch (err) {
                            showToast(err.message || "Crypto reconciliation failed", "error");
                          } finally {
                            setReconcilingCrypto(false);
                          }
                        }}
                        style={{ ...cfStyles.btnSecondary, opacity: reconcilingCrypto ? 0.65 : 1 }}
                        title="Sync pending crypto invoices live against NOWPayments & fulfill any missed settlements"
                      >
                        <RefreshCw size={13} color={CF.accent} style={reconcilingCrypto ? { animation: "spin 1s linear infinite" } : undefined} />
                        <span>{reconcilingCrypto ? "Reconciling..." : "Reconcile Crypto"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openExportModal({ dataset: "transactions", filters: { currency: txCurrencyFilter, status: txStatusFilter }, sortConfig, currentViewRows: txData.transactions || [], totalMatchingCount: txData.total })}
                        style={cfStyles.btnSecondary}
                        title="Export Financial Transactions Ledger"
                      >
                        <FileDown size={13} color={CF.accent} />
                        <span>Export</span>
                      </button>
                    </div>
                  </div>

                  <div style={tableContainerStyle}>
                    <div className="admin-table-scroll" onWheel={handleTableWheel} style={{ overflowX: "auto", width: "100%", WebkitOverflowScrolling: "touch" }}>
                      <table className="cf-table" style={{ ...tableStyle, minWidth: "1050px" }}>
                        <thead>
                          <tr>
                            <th onClick={() => handleSort('username')} style={{ ...thStyle, cursor: "pointer" }}>User <SortIcon columnKey="username" /></th>
                            <th onClick={() => handleSort('amount')} style={{ ...thStyle, cursor: "pointer" }}>Amount <SortIcon columnKey="amount" /></th>
                            <th onClick={() => handleSort('payment_method')} style={{ ...thStyle, cursor: "pointer" }}>Method / Rail <SortIcon columnKey="payment_method" /></th>
                            <th onClick={() => handleSort('status')} style={{ ...thStyle, cursor: "pointer" }}>Status <SortIcon columnKey="status" /></th>
                            <th onClick={() => handleSort('created_at')} style={{ ...thStyle, cursor: "pointer" }}>Timestamp <SortIcon columnKey="created_at" /></th>
                            <th style={thStyle}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(txData.transactions || []).map(tx => {
                            const isNgn = Number(tx.amount) >= 1000;
                            const isTgStars = String(tx.sender_name || "").toUpperCase() === "TELEGRAM_STARS";
                            const st = String(tx.status || "PENDING").toUpperCase();
                            const canVerifyCrypto = !isNgn && !isTgStars && (st === "PENDING" || st === "WAITING");
                            const canApproveBank = isNgn && (st === "PENDING" || st === "WAITING");
                            return (
                              <tr key={tx.id} style={trStyle}>
                                <td style={{ ...tdStyle, fontWeight: "600", fontFamily: CF.mono, fontSize: "12px" }}>
                                  <div>{tx.username || tx.email || "Unknown User"}</div>
                                  {isNgn && tx.sender_name && (
                                    <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "400", marginTop: "2px" }}>
                                      Sender: {tx.sender_name}
                                    </div>
                                  )}
                                </td>
                                <td style={{ ...tdStyle, fontWeight: "600", minWidth: "140px", fontFamily: CF.mono }}>
                                  {isNgn ? `₦${Number(tx.amount).toLocaleString()}` : `$${Number(tx.amount).toFixed(2)}`}
                                  {tx.crypto_currency && (
                                    <div style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "400" }}>
                                      {tx.crypto_amount ? `${tx.crypto_amount} ` : ""}{tx.crypto_currency?.toUpperCase()}
                                    </div>
                                  )}
                                </td>
                                <td style={tdStyle}>
                                  <span style={{ ...cfBadgeStyle("neutral"), fontFamily: CF.mono }}>
                                    {isNgn ? "BANK TRANSFER" : isTgStars ? "TELEGRAM STARS" : `${(tx.crypto_currency || 'CRYPTO').toUpperCase()}`}
                                  </span>
                                  {tx.transaction_type && (
                                    <div style={{ fontSize: "10.5px", color: CF.textMuted, marginTop: "3px", fontFamily: CF.mono }}>
                                      {tx.transaction_type}
                                    </div>
                                  )}
                                </td>
                                <td style={tdStyle}>
                                  {st === 'APPROVED' && <CfStatusPill tone="success" label="Approved" />}
                                  {st === 'WAITING' && <CfStatusPill tone="warning" label="Awaiting" />}
                                  {st === 'PENDING' && <CfStatusPill tone="warning" label="Pending" />}
                                  {st === 'EXPIRED' && <CfStatusPill tone="neutral" label="Expired" />}
                                  {st === 'PARTIALLY_PAID' && <CfStatusPill tone="warning" label="Partial" />}
                                  {(st === 'FAILED' || st === 'REFUNDED') && <CfStatusPill tone="danger" label={st === 'REFUNDED' ? "Refunded" : "Failed"} />}
                                </td>
                                <td style={{ ...tdStyle, color: CF.textMuted, minWidth: "150px", fontSize: "12px", fontFamily: CF.mono }}>
                                  {new Date(tx.created_at).toLocaleString()}
                                </td>
                                <td style={tdStyle}>
                                  {canApproveBank ? (
                                    <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap" }}>
                                      <button
                                        type="button"
                                        disabled={approvingTxId === tx.id}
                                        onClick={async () => {
                                          setApprovingTxId(tx.id);
                                          try {
                                            const token = localStorage.getItem("token");
                                            const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/transactions/${tx.id}/approve`, {
                                              method: "POST",
                                              headers: { Authorization: `Bearer ${token}` },
                                            });
                                            const data = await res.json();
                                            if (!res.ok || !data.success) throw new Error(data.error || "Approval failed");
                                            showToast(
                                              data.auto_fulfilled?.fulfilled
                                                ? `Approved TX #${tx.id} & auto-unlocked ${data.auto_fulfilled.label}!`
                                                : `Approved TX #${tx.id} (+${data.stars_credited || 0} Stars credited)!`,
                                              "success"
                                            );
                                            await fetchData();
                                          } catch (err) {
                                            showToast(err.message || "Approval failed", "error");
                                          } finally {
                                            setApprovingTxId(null);
                                          }
                                        }}
                                        style={{ ...cfStyles.btnPrimary, padding: "4px 10px", fontSize: "11px" }}
                                      >
                                        {approvingTxId === tx.id ? "..." : "Approve"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={approvingTxId === tx.id}
                                        onClick={async () => {
                                          setApprovingTxId(tx.id);
                                          try {
                                            const token = localStorage.getItem("token");
                                            const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/transactions/${tx.id}/reject`, {
                                              method: "POST",
                                              headers: { Authorization: `Bearer ${token}` },
                                            });
                                            const data = await res.json();
                                            if (!res.ok || !data.success) throw new Error(data.error || "Reject failed");
                                            showToast(`Marked TX #${tx.id} as Failed.`, "info");
                                            await fetchData();
                                          } catch (err) {
                                            showToast(err.message || "Reject failed", "error");
                                          } finally {
                                            setApprovingTxId(null);
                                          }
                                        }}
                                        style={{ ...cfStyles.btnSecondary, padding: "4px 8px", fontSize: "11px" }}
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  ) : canVerifyCrypto ? (
                                    <button
                                      type="button"
                                      disabled={verifyingTxId === tx.id}
                                      onClick={async () => {
                                        setVerifyingTxId(tx.id);
                                        try {
                                          const token = localStorage.getItem("token");
                                          const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/transactions/${tx.id}/verify`, {
                                            method: "POST",
                                            headers: { Authorization: `Bearer ${token}` },
                                          });
                                          const data = await res.json();
                                          if (!res.ok || !data.success) throw new Error(data.error || "Verify failed");
                                          showToast(`TX #${tx.id}: ${data.result?.db_status || "checked"} (${data.result?.np_status || "live"})`, "success");
                                          await fetchData();
                                        } catch (err) {
                                          showToast(err.message || "Failed to verify TX", "error");
                                        } finally {
                                          setVerifyingTxId(null);
                                        }
                                      }}
                                      style={{ ...cfStyles.btnSecondary, padding: "4px 10px", fontSize: "11px" }}
                                    >
                                      {verifyingTxId === tx.id ? "Checking..." : "Verify"}
                                    </button>
                                  ) : (
                                    <span style={{ color: CF.textMuted, fontSize: "11px", fontFamily: CF.mono }}>
                                      {tx.np_status || "—"}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {renderPagination({
                      currentPage,
                      totalPages: txData.total_pages,
                      totalItems: txData.total,
                      itemsPerPage: ITEMS_PER_PAGE,
                      onPageChange: setCurrentPage,
                      itemLabel: "orders"
                    })}
                  </div>
                </>
              )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* STORY VIEWERS INSPECTOR MODAL */}
      {viewersModalData && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, maxWidth: "560px", maxHeight: "88vh", display: "flex", flexDirection: "column" }}>
            <div style={modalHeaderStyle}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <Users size={16} color={CF.accent} />
                  <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                    {viewersModalData.type === 'story' ? `Story Viewers (#${viewersModalData.item.id})` : `Story Viewers (@${viewersModalData.item.creator_username || viewersModalData.item.username})`}
                  </h2>
                </div>
                {viewersModalData.type === 'story' && viewersModalData.item.sound_title && (
                  <div style={{ fontSize: "12px", color: CF.textSecondary, marginTop: "3px", display: "flex", alignItems: "center", gap: "5px" }}>
                    <Music size={12} color={CF.accent} /> {viewersModalData.item.sound_title}
                  </div>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => openExportModal({
                    dataset: "story_views",
                    filters: {
                      ...(viewersModalData.type === 'story'
                        ? { storyId: viewersModalData.item.id }
                        : { creator: viewersModalData.item.creator_username || viewersModalData.item.username }),
                      search: viewerSearchFilter.trim()
                    },
                    currentViewRows: filteredModalViewers,
                    totalMatchingCount: filteredModalViewers.length
                  })}
                  style={{ ...cfStyles.btnSecondary, padding: "5px 10px", fontSize: "11px" }}
                  title="Export Story Viewers"
                >
                  <FileDown size={12} color={CF.accent} />
                  <span>Export Viewers</span>
                </button>
                <button type="button" onClick={() => setViewersModalData(null)} style={{ ...iconBtnStyle, width: "28px", height: "28px" }}>
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div style={{ display: "flex", gap: "20px", background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, borderRadius: "6px", padding: "10px 14px", marginBottom: "12px" }}>
              <div>
                <div style={{ fontSize: "10px", color: CF.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: "0.05em" }}>Total Views</div>
                <div style={{ fontSize: "15px", fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                  {(viewersModalData.viewers || []).length}
                </div>
              </div>
              <div>
                <div style={{ fontSize: "10px", color: CF.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: "0.05em" }}>Unique Viewers</div>
                <div style={{ fontSize: "15px", fontWeight: "600", color: CF.success, fontFamily: CF.mono }}>
                  {new Set((viewersModalData.viewers || []).map(v => v.user_id)).size} users
                </div>
              </div>
              {viewersModalData.type === 'story' && viewersModalData.item.expires_at && (
                <div>
                  <div style={{ fontSize: "10px", color: CF.textMuted, textTransform: "uppercase", fontWeight: "600", letterSpacing: "0.05em" }}>Status</div>
                  <div style={{ marginTop: "2px" }}>
                    <CfStatusPill tone={viewersModalData.item.is_currently_active ? "success" : "neutral"} label={viewersModalData.item.is_currently_active ? "ACTIVE" : "EXPIRED"} mono />
                  </div>
                </div>
              )}
            </div>

            {/* Filter Search */}
            <div className="cf-focus-wrap" style={{ marginBottom: "12px", display: "flex", alignItems: "center", gap: "8px", background: CF.bgElevated, padding: "8px 14px", borderRadius: "9999px", border: `1px solid ${CF.borderSubtle}`, transition: `all 0.18s ${CF.ease}` }}>
              <Search size={13} color={CF.textMuted} />
              <input
                type="text"
                placeholder="Search viewers by name, @handle or email..."
                value={viewerSearchFilter}
                onChange={(e) => setViewerSearchFilter(e.target.value)}
                style={{ background: "transparent", border: "none", color: CF.textPrimary, outline: "none", width: "100%", fontSize: "12px" }}
              />
              {viewerSearchFilter && <X size={12} color={CF.textMuted} style={{ cursor: "pointer" }} onClick={() => setViewerSearchFilter("")} />}
            </div>

            {/* Viewers List */}
            <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
              {viewersModalData.loading ? (
                <div style={{ padding: "36px", textAlign: "center" }}><RefreshCw size={24} color={CF.accent} style={{ animation: "spin 1s linear infinite" }} /></div>
              ) : filteredModalViewers.length === 0 ? (
                <div style={{ textAlign: "center", padding: "36px 20px", color: CF.textMuted, fontSize: "13px" }}>
                  {viewerSearchFilter ? "No matching viewers found." : "No views recorded yet for this story."}
                </div>
              ) : (
                paginatedModalViewers.map(v => (
                  <div
                    key={v.view_id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      background: CF.bgElevated,
                      borderRadius: "12px",
                      padding: "10px 14px",
                      border: `1px solid ${CF.borderSubtle}`
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <img
                        src={v.avatar_url || '/assets/default-avatar.png'}
                        alt=""
                        style={{ width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                        onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                      />
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "13px" }}>
                            {v.display_name || v.username || "Anonymous"}
                          </span>
                          {v.is_premium ? (
                            <span style={{ ...premiumBadge, fontSize: "9px", padding: "1px 5px" }}>VIP</span>
                          ) : (
                            <span style={{ ...freeBadge, fontSize: "9px", padding: "1px 5px" }}>FREE</span>
                          )}
                        </div>
                        <div style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                          {v.email || `@${v.username}`}
                        </div>
                        {v.sound_title && (
                          <div style={{ fontSize: "10px", color: CF.textSecondary, marginTop: "2px" }}>
                            Track: {v.sound_title}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ textAlign: "right", fontFamily: CF.mono }}>
                      <div style={{ fontSize: "11px", fontWeight: "600", color: CF.textPrimary }}>
                        {formatRelativeTime(v.viewed_at)}
                      </div>
                      <div style={{ fontSize: "10px", color: CF.textMuted, marginTop: "1px" }}>
                        {new Date(v.viewed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Modal Pagination */}
            {filteredModalViewers.length > viewersModalLimit && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${CF.borderSubtle}`, paddingTop: "12px", marginTop: "10px" }}>
                <span style={{ fontSize: "11px", color: CF.textMuted, fontFamily: CF.mono }}>
                  Showing {Math.min((viewersModalPage - 1) * viewersModalLimit + 1, filteredModalViewers.length)}–{Math.min(viewersModalPage * viewersModalLimit, filteredModalViewers.length)} of {filteredModalViewers.length}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <button
                    disabled={viewersModalPage === 1}
                    onClick={() => setViewersModalPage(p => p - 1)}
                    style={viewersModalPage === 1 ? pageBtnDisabledStyle : pageBtnStyle}
                    title="Previous"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span style={{ fontSize: "11px", color: CF.textPrimary, fontWeight: "600", fontFamily: CF.mono, padding: "0 4px" }}>
                    {viewersModalPage} / {totalModalViewersPages}
                  </span>
                  <button
                    disabled={viewersModalPage >= totalModalViewersPages}
                    onClick={() => setViewersModalPage(p => p + 1)}
                    style={viewersModalPage >= totalModalViewersPages ? pageBtnDisabledStyle : pageBtnStyle}
                    title="Next"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STORY VIDEO PLAYER PREVIEW MODAL */}
      {storyPreviewModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, maxWidth: "400px", padding: "16px", background: CF.bgSurface }}>
            <div style={{ ...modalHeaderStyle, marginBottom: "12px", paddingBottom: "10px" }}>
              <div>
                <div style={{ fontWeight: "600", color: CF.textPrimary, fontSize: "14px", fontFamily: CF.mono }}>
                  @{storyPreviewModal.username} Story Reel
                </div>
                {storyPreviewModal.sound_title && (
                  <div style={{ fontSize: "11px", color: CF.textSecondary, display: "flex", alignItems: "center", gap: "4px", marginTop: "2px" }}>
                    <Music size={11} color={CF.accent} /> {storyPreviewModal.sound_title}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => setStoryPreviewModal(null)} style={{ ...iconBtnStyle, width: "28px", height: "28px" }}>
                <X size={15} />
              </button>
            </div>

            <div style={{ width: "100%", maxHeight: "72vh", borderRadius: "14px", border: `1px solid ${CF.borderSubtle}`, overflow: "hidden", background: "#000", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <video
                src={storyPreviewModal.video_url}
                controls
                controlsList="nodownload noplaybackrate"
                disablePictureInPicture
                autoPlay
                playsInline
                onContextMenu={(e) => e.preventDefault()}
                style={{ width: "100%", maxHeight: "72vh", objectFit: "contain" }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Item Edit Modal */}
      {editingItem && (
        <div style={modalOverlayStyle}>
          <form onSubmit={handleSaveEdit} style={{ ...modalBoxStyle, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={modalHeaderStyle}>
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                Edit {editingItem.type === 'video' ? 'Video Metadata' : editingItem.type === 'userbot' ? `Userbot @${editingItem.data.username}` : 'User Privileges'}
              </h2>
              <button type="button" onClick={() => setEditingItem(null)} style={{ ...iconBtnStyle, width: "28px", height: "28px" }}>
                <X size={15} />
              </button>
            </div>

            {editingItem.type === 'video' ? (
              <>
                <div style={inputGroupStyle}>
                  <label style={labelStyle}>Caption</label>
                  <textarea
                    rows={4}
                    value={editingItem.data.caption || ""}
                    onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, caption: e.target.value}})}
                    style={{ ...formInputStyle, minHeight: "90px", resize: "vertical", fontFamily: "inherit", lineHeight: "1.5" }}
                    placeholder="Enter video caption, hashtags, and mentions..."
                  />
                </div>
                <div style={inputGroupStyle}>
                  <label style={labelStyle}>Category</label>
                  <select value={editingItem.data.category || ""} onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, category: e.target.value}})} style={formInputStyle}>
                    {APP_CONFIG.categories?.map((cat) => (
                      <option key={cat} value={cat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</option>
                    ))}
                    <option value="premium">Premium</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                {(editingItem.type === 'userbot' || editingItem.data.is_userbot) && (
                  <>
                    <div style={inputGroupStyle}>
                      <label style={labelStyle}>Display Name</label>
                      <input
                        type="text"
                        value={editingItem.data.display_name || ""}
                        onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, display_name: e.target.value}})}
                        style={formInputStyle}
                      />
                    </div>
                    <div style={inputGroupStyle}>
                      <label style={labelStyle}>Persona Bio</label>
                      <textarea
                        rows={3}
                        value={editingItem.data.creator_bio || ""}
                        onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, creator_bio: e.target.value}})}
                        style={{ ...formInputStyle, resize: "vertical", fontFamily: "inherit" }}
                      />
                    </div>
                    <div style={inputGroupStyle}>
                      <label style={labelStyle}>Location</label>
                      <input
                        type="text"
                        value={editingItem.data.location || ""}
                        onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, location: e.target.value}})}
                        style={formInputStyle}
                      />
                    </div>
                    <div style={inputGroupStyle}>
                      <label style={labelStyle}>Telegram Source Channel ID</label>
                      <input
                        type="text"
                        value={editingItem.data.source_channel || ""}
                        onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, source_channel: e.target.value}})}
                        style={formInputStyle}
                      />
                    </div>
                  </>
                )}
                <div style={inputGroupStyle}>
                  <label style={labelStyle}>User Role</label>
                  <select value={editingItem.data.role || "user"} onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, role: e.target.value}})} style={formInputStyle}>
                    <option value="user">Standard User</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
                <div style={inputGroupStyle}>
                  <label style={labelStyle}>VIP Status</label>
                  <select value={editingItem.data.is_premium ? "true" : "false"} onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, is_premium: e.target.value === "true"}})} style={formInputStyle}>
                    <option value="false">Free Account</option>
                    <option value="true">VIP Subscriber</option>
                  </select>
                </div>
                <div style={inputGroupStyle}>
                  <label style={labelStyle}>Account Moderation Status</label>
                  <select value={editingItem.data.is_banned ? "true" : "false"} onChange={e => setEditingItem({...editingItem, data: {...editingItem.data, is_banned: e.target.value === "true"}})} style={formInputStyle}>
                    <option value="false">Active / Normal</option>
                    <option value="true">Banned / Suspended</option>
                  </select>
                </div>
              </>
            )}
            <button type="submit" style={saveBtnStyle}>Save Changes</button>
          </form>
        </div>
      )}

      {/* Creator Edit Modal */}
      {editingCreator && (
        <div style={modalOverlayStyle}>
          <form onSubmit={handleSaveCreatorEdit} style={{ ...modalBoxStyle, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={modalHeaderStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Sparkles size={15} color={CF.accent} />
                <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                  Edit Creator @{editingCreator.username}
                </h2>
              </div>
              <button type="button" onClick={() => setEditingCreator(null)} style={{ ...iconBtnStyle, width: "28px", height: "28px" }}>
                <X size={15} />
              </button>
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Display Name</label>
              <input
                type="text"
                value={editingCreator.display_name || ""}
                onChange={e => setEditingCreator({ ...editingCreator, display_name: e.target.value })}
                style={formInputStyle}
              />
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Username (@handle)</label>
              <input
                type="text"
                value={editingCreator.username || ""}
                onChange={e => setEditingCreator({ ...editingCreator, username: e.target.value })}
                style={formInputStyle}
              />
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Creator Origin</label>
              <select
                value={editingCreator.is_managed ? "true" : "false"}
                onChange={e => setEditingCreator({ ...editingCreator, is_managed: e.target.value === "true" })}
                style={formInputStyle}
              >
                <option value="true">Telegram Funnel / Managed Creator</option>
                <option value="false">Registered Web Creator</option>
              </select>
            </div>

            <div style={inputGroupStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <label style={labelStyle}>Telegram Channel / Handle</label>
                <button
                  type="button"
                  disabled={syncingSingleCreator}
                  onClick={handleFetchTelegramProfile}
                  style={{
                    ...cfStyles.btnSecondary,
                    padding: "3px 8px",
                    fontSize: "11px",
                    color: CF.accent,
                    borderColor: CF.accentBorder,
                    background: CF.accentBg,
                    cursor: syncingSingleCreator ? "not-allowed" : "pointer"
                  }}
                >
                  <RefreshCw size={11} className={syncingSingleCreator ? "animate-spin" : ""} />
                  {syncingSingleCreator ? "Fetching..." : "Fetch Telegram Profile"}
                </button>
              </div>
              <input
                type="text"
                value={editingCreator.source_channel || ""}
                onChange={e => setEditingCreator({ ...editingCreator, source_channel: e.target.value })}
                placeholder="@channel_name or https://t.me/channel_name"
                style={formInputStyle}
              />
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Category</label>
              <select
                value={editingCreator.creator_category || "Creator"}
                onChange={e => setEditingCreator({ ...editingCreator, creator_category: e.target.value })}
                style={formInputStyle}
              >
                <option value="Creator">General Creator</option>
                <option value="Model">Model</option>
                <option value="Influencer">Influencer</option>
                <option value="Dancer">Dancer</option>
                <option value="Fitness">Fitness</option>
                <option value="Blogger">Blogger</option>
                <option value="Musician">Musician</option>
              </select>
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Monthly Subscription Price (Stars · 100 Stars = $1)</label>
              <input
                type="number"
                min={0}
                step={100}
                value={editingCreator.subscription_price || 0}
                onChange={e => setEditingCreator({ ...editingCreator, subscription_price: e.target.value })}
                style={formInputStyle}
              />
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Official Verified Badge</label>
              <select
                value={editingCreator.is_verified ? "true" : "false"}
                onChange={e => setEditingCreator({ ...editingCreator, is_verified: e.target.value === "true" })}
                style={formInputStyle}
              >
                <option value="true">Verified Checkmark</option>
                <option value="false">Unverified</option>
              </select>
            </div>

            <div style={inputGroupStyle}>
              <label style={labelStyle}>Bio / Description</label>
              <textarea
                rows={3}
                value={editingCreator.creator_bio || ""}
                onChange={e => setEditingCreator({ ...editingCreator, creator_bio: e.target.value })}
                style={{ ...formInputStyle, resize: "none" }}
              />
            </div>

            <button type="submit" style={saveBtnStyle}>Save Creator Profile</button>
          </form>
        </div>
      )}

      {/* Creator CRM & Deal Dossier Modal */}
      {selectedCrmCreator && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, maxWidth: "680px", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", padding: "0" }}>
            {/* Header */}
            <div style={{ ...modalHeaderStyle, padding: "18px 22px", borderBottom: `1px solid ${CF.borderSubtle}`, margin: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <img
                  src={selectedCrmCreator.avatar_url || '/assets/default-avatar.png'}
                  alt=""
                  style={{ width: "44px", height: "44px", borderRadius: "50%", objectFit: "cover", border: `1px solid ${CF.borderStrong}` }}
                  onError={(e) => { e.target.src = "/assets/default-avatar.png"; }}
                />
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <h2 style={{ margin: 0, fontSize: "15px", fontWeight: "600", color: CF.textPrimary }}>
                      {selectedCrmCreator.display_name || selectedCrmCreator.username}
                    </h2>
                    {selectedCrmCreator.is_verified && <TwitterVerifiedBadge size={14} />}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "4px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "12px", color: CF.textSecondary, fontFamily: CF.mono }}>@{selectedCrmCreator.username}</span>
                    <span style={cfBadgeStyle("neutral")}>
                      {selectedCrmCreator.creator_category || "Creator"}
                    </span>
                    <span style={cfBadgeStyle(selectedCrmCreator.is_managed ? "neutral" : "accent")}>
                      {selectedCrmCreator.is_managed ? "TELEGRAM MANAGED" : "WEB CREATOR"}
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {selectedCrmCreator.source_channel && (
                  <a
                    href={selectedCrmCreator.source_channel.startsWith("http") ? selectedCrmCreator.source_channel : `https://t.me/${selectedCrmCreator.source_channel.replace(/^@/, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ ...cfStyles.btnSecondary, textDecoration: "none", padding: "6px 10px", fontSize: "11px" }}
                    title="Open Source Telegram Channel"
                  >
                    <Send size={12} color={CF.accent} />
                    <span>Telegram</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => openExportModal({
                    dataset: "creator_notes",
                    filters: { creatorId: selectedCrmCreator.id },
                    currentViewRows: crmNotes,
                    totalMatchingCount: crmNotes.length
                  })}
                  style={{ ...cfStyles.btnSecondary, padding: "6px 10px", fontSize: "11px" }}
                  title="Export Creator CRM Dossier & Private Notes"
                >
                  <FileDown size={12} color={CF.accent} />
                  <span>Export Dossier</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: selectedCrmCreator.username }))}
                  style={{ ...cfStyles.btnSecondary, padding: "6px 10px", fontSize: "11px" }}
                  title="View Public Profile"
                >
                  <ExternalLink size={12} />
                  <span>Profile</span>
                </button>
                <button type="button" onClick={() => setSelectedCrmCreator(null)} style={{ ...iconBtnStyle, width: "28px", height: "28px" }}>
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Modal Scrollable Body */}
            <div style={{ flex: 1, overflowY: "auto", padding: "18px 22px" }}>
              {/* Vital Signs Grid */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "10px", marginBottom: "20px" }}>
                <div style={{ background: CF.bgElevated, padding: "12px 14px", borderRadius: "14px", border: `1px solid ${CF.borderSubtle}` }}>
                  <div style={{ fontSize: "11px", color: CF.textSecondary, fontWeight: "600", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "0.04em" }}>24h Output</div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{
                      fontSize: "18px",
                      fontWeight: "600",
                      fontFamily: CF.mono,
                      color: Number(selectedCrmCreator.posts_24h || 0) >= 3 ? CF.success : Number(selectedCrmCreator.posts_24h || 0) >= 1 ? CF.warning : CF.danger
                    }}>
                      {selectedCrmCreator.posts_24h || 0}/5
                    </span>
                    <span style={{ fontSize: "11px", color: CF.textMuted }}>posts</span>
                  </div>
                  <div style={{ fontSize: "10px", color: CF.textMuted, marginTop: "2px", fontFamily: CF.mono }}>
                    Last: {formatTimeAgo(selectedCrmCreator.last_posted_at)}
                  </div>
                </div>

                <div style={{ background: CF.bgElevated, padding: "12px 14px", borderRadius: "14px", border: `1px solid ${CF.borderSubtle}` }}>
                  <div style={{ fontSize: "11px", color: CF.textSecondary, fontWeight: "600", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "0.04em" }}>Active Stories</div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "18px", fontWeight: "600", color: CF.accent, fontFamily: CF.mono }}>
                      {selectedCrmCreator.active_stories_count || 0}
                    </span>
                    <span style={{ fontSize: "11px", color: CF.textMuted }}>reels live</span>
                  </div>
                  <div style={{ fontSize: "10px", color: CF.textMuted, marginTop: "2px" }}>
                    24h rolling window
                  </div>
                </div>

                <div style={{ background: CF.bgElevated, padding: "12px 14px", borderRadius: "14px", border: `1px solid ${CF.borderSubtle}` }}>
                  <div style={{ fontSize: "11px", color: CF.textSecondary, fontWeight: "600", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "0.04em" }}>VIP Members</div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "18px", fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono }}>
                      {selectedCrmCreator.subscribers_count || 0}
                    </span>
                    <span style={{ fontSize: "11px", color: CF.textMuted }}>fans</span>
                  </div>
                  <div style={{ fontSize: "10px", color: CF.accent, marginTop: "2px", fontFamily: CF.mono }}>
                    {Number(selectedCrmCreator.subscription_price || 0) > 0 ? `${Number(selectedCrmCreator.subscription_price).toLocaleString()} Stars/mo` : "Free membership"}
                  </div>
                </div>

                <div style={{ background: CF.bgElevated, padding: "12px 14px", borderRadius: "14px", border: `1px solid ${CF.borderSubtle}` }}>
                  <div style={{ fontSize: "11px", color: CF.textSecondary, fontWeight: "600", marginBottom: "4px", textTransform: "uppercase", letterSpacing: "0.04em" }}>Gifts & Catalog</div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "18px", fontWeight: "600", color: CF.accent, fontFamily: CF.mono }}>
                      {(selectedCrmCreator.tips_total || 0).toLocaleString()} Stars
                    </span>
                  </div>
                  <div style={{ fontSize: "10px", color: CF.textMuted, marginTop: "2px", fontFamily: CF.mono }}>
                    {selectedCrmCreator.posts_count || 0} vids • {(selectedCrmCreator.total_views || 0).toLocaleString()} views
                  </div>
                </div>
              </div>

              {/* Private Notes & Deal Dossier */}
              <div style={{ marginBottom: "14px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                  <FileText size={15} color={CF.accent} />
                  <h3 style={{ margin: 0, fontSize: "14px", fontWeight: "600", color: CF.textPrimary }}>
                    Confidential Dossier & Pipeline Log
                  </h3>
                </div>
                <p style={{ margin: "0 0 12px 0", fontSize: "12px", color: CF.textMuted }}>
                  Internal staff notes for negotiated terms, payout agreements, and VIP requests.
                </p>

                {/* Add Note Form */}
                <form onSubmit={handleAddCreatorNote} style={{ background: CF.bgElevated, padding: "14px", borderRadius: "14px", border: `1px solid ${CF.borderSubtle}`, marginBottom: "16px" }}>
                  {/* Tag Pills */}
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "10px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "11px", fontWeight: "600", color: CF.textMuted, display: "inline-flex", alignItems: "center", gap: "3px", marginRight: "4px" }}>
                      <Tag size={11} /> Tag:
                    </span>
                    {[
                      { id: "general", label: "#general", tone: "neutral" },
                      { id: "deal", label: "#deal", tone: "warning" },
                      { id: "payout", label: "#payout", tone: "success" },
                      { id: "contact", label: "#contact", tone: "accent" },
                      { id: "reminder", label: "#reminder", tone: "danger" }
                    ].map(t => {
                      const active = newNoteTag === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setNewNoteTag(t.id)}
                          style={{
                            ...cfBadgeStyle(active ? t.tone : "neutral"),
                            borderColor: active ? (t.tone === "neutral" ? CF.textSecondary : undefined) : CF.borderSubtle,
                            color: active ? CF.textPrimary : CF.textMuted,
                            cursor: "pointer"
                          }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
                    rows={3}
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Write a private note, agreement, reminder, or payout update..."
                    style={{
                      ...formInputStyle,
                      background: CF.bgCanvas,
                      resize: "none",
                      fontFamily: "inherit",
                      marginBottom: "10px"
                    }}
                  />

                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="submit"
                      disabled={addingNote || !newNoteText.trim()}
                      style={{
                        ...cfStyles.btnPrimary,
                        cursor: addingNote || !newNoteText.trim() ? "not-allowed" : "pointer",
                        opacity: addingNote || !newNoteText.trim() ? 0.55 : 1
                      }}
                    >
                      {addingNote ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                      <span>{addingNote ? "Saving..." : "Add Private Note"}</span>
                    </button>
                  </div>
                </form>

                {/* Notes Feed Timeline */}
                <div>
                  <div style={{ fontSize: "12px", fontWeight: "600", color: CF.textSecondary, marginBottom: "10px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>Dossier History ({crmNotes.length})</span>
                    {crmNotesLoading && <span style={{ fontSize: "11px", color: CF.textMuted }}>Refreshing...</span>}
                  </div>

                  {crmNotesLoading && crmNotes.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "28px 0", color: CF.textMuted, fontSize: "12px" }}>
                      <Loader2 size={18} className="animate-spin" style={{ margin: "0 auto 8px auto", display: "block" }} />
                      Loading creator dossier...
                    </div>
                  ) : crmNotes.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "28px 0", background: CF.bgElevated, borderRadius: "14px", border: `1px dashed ${CF.borderStrong}`, color: CF.textMuted, fontSize: "12px" }}>
                      <MessageSquare size={22} style={{ margin: "0 auto 8px auto", opacity: 0.5, display: "block" }} />
                      No private notes yet. Record terms, Telegram details, or reminders above.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "260px", overflowY: "auto", paddingRight: "4px" }}>
                      {crmNotes.map(n => {
                        const toneMap = { deal: "warning", payout: "success", contact: "accent", reminder: "danger", general: "neutral" };
                        const tagTone = toneMap[n.tag || "general"] || "neutral";

                        return (
                          <div
                            key={n.id}
                            style={{
                              background: CF.bgElevated,
                              border: `1px solid ${CF.borderSubtle}`,
                              borderRadius: "12px",
                              padding: "11px 13px"
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <CfStatusPill tone={tagTone} label={`#${n.tag || "general"}`} mono />
                                <span style={{ fontSize: "11px", fontWeight: "600", color: CF.textPrimary }}>
                                  {n.admin_username || "Admin"}
                                </span>
                                <span style={{ fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono }}>
                                  {formatTimeAgo(n.created_at)}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleDeleteCreatorNote(n.id)}
                                disabled={deletingNoteId === n.id}
                                style={{
                                  background: "transparent",
                                  border: "none",
                                  color: CF.textMuted,
                                  cursor: deletingNoteId === n.id ? "not-allowed" : "pointer",
                                  padding: "2px 4px",
                                  display: "flex",
                                  alignItems: "center"
                                }}
                                title="Delete note"
                              >
                                {deletingNoteId === n.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                              </button>
                            </div>

                            <div style={{ fontSize: "12px", color: CF.textPrimary, lineHeight: "1.5", whiteSpace: "pre-wrap" }}>
                              {n.note_text}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteWarning && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, textAlign: "center", maxWidth: "360px" }}>
            <div style={{ width: "44px", height: "44px", borderRadius: "50%", background: CF.dangerBg, border: `1px solid ${CF.dangerBorder}`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px auto" }}>
              <AlertTriangle size={20} color={CF.danger} />
            </div>
            <h2 style={{ margin: "0 0 6px 0", color: CF.textPrimary, fontSize: "15px", fontWeight: "600" }}>Confirm Deletion</h2>
            <p style={{ color: CF.textSecondary, fontSize: "13px", marginBottom: "18px" }}>
              Permanently delete <strong style={{ color: CF.textPrimary }}>"{deleteWarning.name}"</strong>? This action cannot be reversed.
            </p>
            <div style={{ display: "flex", gap: "8px" }}>
              <button onClick={() => setDeleteWarning(null)} style={{ ...cfStyles.btnSecondary, flex: 1, padding: "9px 12px" }}>
                Cancel
              </button>
              <button onClick={handleDelete} style={{ ...cfStyles.btnDanger, flex: 1, padding: "9px 12px" }}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Enterprise Data Export Modal */}
      <AdminExportModal
        open={Boolean(exportModalConfig)}
        onClose={() => setExportModalConfig(null)}
        initialDataset={exportModalConfig?.dataset || "overview"}
        context={{
          filters: exportModalConfig?.filters || {},
          sortConfig: exportModalConfig?.sortConfig || null,
          currentViewRows: exportModalConfig?.currentViewRows || null,
          totalMatchingCount: exportModalConfig?.totalMatchingCount,
          lockDataset: exportModalConfig?.lockDataset,
          adminUsername: user?.username || "admin"
        }}
      />

      {/* User Behavioral & AI Intelligence Dossier Modal */}
      {inspectBehaviorUserId && (
        <UserBehaviorDossierModal
          userId={inspectBehaviorUserId}
          onClose={() => setInspectBehaviorUserId(null)}
        />
      )}
    </div>
  );
}

// -------------------------------------------------------------
// Interactive SVG Time-Series Chart Component
// -------------------------------------------------------------
function InteractiveTimeSeriesChart({ data = [], metric = "signups" }) {
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const containerRef = useRef(null);

  if (!data || data.length === 0) {
    return (
      <div style={{ height: "200px", display: "flex", alignItems: "center", justifyContent: "center", color: CF.textMuted, fontSize: "13px" }}>
        No historical telemetry available for this timeframe.
      </div>
    );
  }

  // Restrained Cloudflare Analytics metric palette
  const config = {
    signups: { label: "User Registrations", color: CF.accent, fillGradient: "signupsGrad" },
    uploads: { label: "Catalog Video Uploads", color: "#e5e7eb", fillGradient: "uploadsGrad" },
    stories: { label: "24h Stories Published", color: "#94a3b8", fillGradient: "storiesGrad" },
    revenue: { label: "USD Crypto Revenue", color: CF.success, fillGradient: "revenueGrad" }
  }[metric] || { label: "Metric", color: CF.accent, fillGradient: "signupsGrad" };

  const values = data.map(d => {
    if (metric === "revenue") return Number(d.usd_rev || 0);
    return Number(d[metric] || 0);
  });

  const total = values.reduce((sum, v) => sum + v, 0);
  const avg = Math.round(total / values.length);
  const maxVal = Math.max(...values, 5);
  const peakDayIdx = values.indexOf(Math.max(...values));
  const peakDate = data[peakDayIdx]?.label || "N/A";
  const peakVal = values[peakDayIdx] || 0;

  // Chart coordinates
  const width = 800;
  const height = 220;
  const paddingX = 40;
  const paddingTop = 20;
  const paddingBottom = 30;
  const chartW = width - paddingX * 2;
  const chartH = height - paddingTop - paddingBottom;

  const points = data.map((d, i) => {
    const x = paddingX + (i / Math.max(1, data.length - 1)) * chartW;
    const y = paddingTop + chartH - (values[i] / maxVal) * chartH;
    return { x, y, value: values[i], date: d.label || d.date, rawDate: d.date };
  });

  let pathD = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cpX1 = p0.x + (p1.x - p0.x) / 2;
    const cpY1 = p0.y;
    const cpX2 = p0.x + (p1.x - p0.x) / 2;
    const cpY2 = p1.y;
    pathD += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${p1.x} ${p1.y}`;
  }

  const areaD = `${pathD} L ${points[points.length - 1].x} ${paddingTop + chartH} L ${points[0].x} ${paddingTop + chartH} Z`;

  const handleMouseMove = (e) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const svgX = (mouseX / rect.width) * width;

    let closest = points[0];
    let minDist = Math.abs(points[0].x - svgX);
    for (let p of points) {
      const dist = Math.abs(p.x - svgX);
      if (dist < minDist) {
        minDist = dist;
        closest = p;
      }
    }
    setHoveredPoint(closest);
  };

  return (
    <div>
      {/* Mini KPI summary bar */}
      <div style={{ display: "flex", gap: "28px", marginBottom: "14px", flexWrap: "wrap" }}>
        <div>
          <span style={{ fontSize: "11px", color: CF.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: "600" }}>Range Total</span>
          <div style={{ fontSize: "16px", fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono, marginTop: "2px" }}>
            {metric === "revenue" ? `$${total.toFixed(2)}` : total.toLocaleString()}
          </div>
        </div>
        <div>
          <span style={{ fontSize: "11px", color: CF.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: "600" }}>Daily Average</span>
          <div style={{ fontSize: "16px", fontWeight: "600", color: CF.textPrimary, fontFamily: CF.mono, marginTop: "2px" }}>
            {metric === "revenue" ? `$${avg}/d` : `${avg}/d`}
          </div>
        </div>
        <div>
          <span style={{ fontSize: "11px", color: CF.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: "600" }}>Peak Velocity</span>
          <div style={{ fontSize: "16px", fontWeight: "600", color: config.color, fontFamily: CF.mono, marginTop: "2px" }}>
            {metric === "revenue" ? `$${peakVal.toFixed(2)}` : peakVal.toLocaleString()} <span style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "500" }}>({peakDate})</span>
          </div>
        </div>
      </div>

      {/* Responsive SVG Container */}
      <div 
        ref={containerRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredPoint(null)}
        style={{ position: "relative", width: "100%", height: "220px", cursor: "crosshair" }}
      >
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ width: "100%", height: "100%", overflow: "visible" }}>
          <defs>
            <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={config.color} stopOpacity="0.18" />
              <stop offset="100%" stopColor={config.color} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {[0, 0.5, 1].map((ratio, i) => {
            const y = paddingTop + chartH * (1 - ratio);
            return (
              <g key={i}>
                <line x1={paddingX} y1={y} x2={width - paddingX} y2={y} stroke={CF.borderSubtle} strokeDasharray="3 3" />
                <text x={paddingX - 8} y={y + 3} fill={CF.textMuted} fontSize="10" textAnchor="end" fontFamily={CF.mono}>
                  {metric === "revenue" ? `$${Math.round(maxVal * ratio)}` : Math.round(maxVal * ratio)}
                </text>
              </g>
            );
          })}

          {/* Area Fill */}
          <path d={areaD} fill="url(#chartGradient)" />

          {/* Line Stroke */}
          <path d={pathD} fill="none" stroke={config.color} strokeWidth="2" strokeLinecap="round" />

          {/* X-axis date labels */}
          {points.filter((_, i) => i % Math.ceil(points.length / 6) === 0 || i === points.length - 1).map((p, i) => (
            <text key={i} x={p.x} y={height - 8} fill={CF.textMuted} fontSize="10" textAnchor="middle" fontFamily={CF.mono}>
              {p.date}
            </text>
          ))}

          {/* Hover Crosshair & Dot */}
          {hoveredPoint && (
            <g>
              <line x1={hoveredPoint.x} y1={paddingTop} x2={hoveredPoint.x} y2={paddingTop + chartH} stroke={CF.borderStrong} strokeDasharray="2 2" />
              <circle cx={hoveredPoint.x} cy={hoveredPoint.y} r="4.5" fill={config.color} stroke={CF.bgCanvas} strokeWidth="2" />
            </g>
          )}
        </svg>

        {/* Floating Tooltip */}
        {hoveredPoint && (
          <div 
            style={{
              position: "absolute",
              left: `${(hoveredPoint.x / width) * 100}%`,
              top: `${Math.max(10, ((hoveredPoint.y - 45) / height) * 100)}%`,
              transform: "translate(-50%, -50%)",
              background: "rgba(17, 18, 21, 0.92)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              border: `1px solid ${CF.borderStrong}`,
              borderRadius: "12px",
              padding: "8px 12px",
              pointerEvents: "none",
              boxShadow: "0 8px 24px rgba(0,0,0,0.65)",
              whiteSpace: "nowrap",
              zIndex: 10
            }}
          >
            <div style={{ fontSize: "10px", color: CF.textMuted, fontFamily: CF.mono }}>{hoveredPoint.date}</div>
            <div style={{ fontSize: "13px", fontWeight: "600", color: config.color, fontFamily: CF.mono, marginTop: "1px" }}>
              {metric === "revenue" ? `$${hoveredPoint.value.toFixed(2)}` : hoveredPoint.value.toLocaleString()} {config.label.split(" ")[0]}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// Proportional Category Distribution Bar
// -------------------------------------------------------------
function CategoryDistributionBar({ categories = [], totalVideos = 1, onSelectCategory, selectedCategory }) {
  const palette = [CF.accent, "#e5e7eb", "#9ca3af", "#6b7280", "#4b5563", "#d1d5db", "#52525b", "#3f3f46"];

  return (
    <div>
      <div style={{ display: "flex", height: "8px", borderRadius: "9999px", overflow: "hidden", background: CF.bgCanvas, gap: "2px", border: `1px solid ${CF.borderSubtle}` }}>
        {categories.map((c, i) => {
          const pct = Math.max(0.5, ((c.count || 0) / totalVideos) * 100);
          const key = String(c.category || "").toLowerCase();
          const color = CF_CATEGORY_COLORS[key] || palette[i % palette.length];
          const isSelected = selectedCategory?.category === c.category;
          return (
            <div
              key={c.category}
              onClick={() => onSelectCategory(c)}
              style={{
                width: `${pct}%`,
                background: color,
                opacity: selectedCategory ? (isSelected ? 1 : 0.3) : 0.9,
                cursor: "pointer",
                transition: `opacity 0.18s ${CF.ease}`
              }}
              title={`${c.category}: ${c.count.toLocaleString()} videos (${pct.toFixed(1)}%)`}
            />
          );
        })}
      </div>

      {selectedCategory && (
        <div style={{ marginTop: "10px", background: CF.bgElevated, border: `1px solid ${CF.borderStrong}`, borderRadius: "12px", padding: "9px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <span style={{ fontSize: "12px", fontWeight: "600", color: CF.textPrimary, textTransform: "capitalize" }}>
              {selectedCategory.category}
            </span>
            <span style={{ fontSize: "11px", color: CF.textSecondary, marginLeft: "8px", fontFamily: CF.mono }}>
              {selectedCategory.count.toLocaleString()} videos ({(((selectedCategory.count || 0) / totalVideos) * 100).toFixed(1)}%) • {(selectedCategory.views || 0).toLocaleString()} views
            </span>
          </div>
          <button onClick={() => onSelectCategory(null)} style={{ border: "none", background: "transparent", color: CF.textMuted, cursor: "pointer", padding: "2px" }}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// Helper Formatters
// -------------------------------------------------------------
function formatTimeRemaining(seconds) {
  if (!seconds || seconds <= 0) return "Expired";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  return `${mins}m left`;
}

function formatRelativeTime(dateString) {
  if (!dateString) return "";
  const now = new Date();
  const past = new Date(dateString);
  const diffSec = Math.floor((now - past) / 1000);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return past.toLocaleDateString();
}

// -------------------------------------------------------------
// Sub-Components & Rows (Cloudflare Enterprise Style)
// -------------------------------------------------------------
const navGroupLabelStyle = {
  fontSize: "10px",
  fontWeight: "600",
  color: CF.textMuted,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  padding: "0 10px 6px 10px",
  userSelect: "none"
};

const SidebarGroupLabel = ({ label }) => {
  const collapsed = React.useContext(SidebarCollapsedCtx);
  if (collapsed) {
    return (
      <div
        aria-hidden="true"
        style={{
          width: "24px",
          height: "1px",
          background: CF.borderSubtle,
          margin: "2px auto 8px auto"
        }}
      />
    );
  }
  return <div style={navGroupLabelStyle}>{label}</div>;
};

const SidebarBtn = ({ active, onClick, icon, label, count, badge, badgeTone = "accent" }) => {
  const collapsed = React.useContext(SidebarCollapsedCtx);
  const tooltip = badge
    ? `${label} · ${badge}`
    : count !== undefined && count !== null
      ? `${label} (${Number(count).toLocaleString()})`
      : label;

  if (collapsed) {
    const dotColor = badgeTone === "danger"
      ? CF.danger
      : badgeTone === "warning"
        ? CF.warning
        : badgeTone === "success"
          ? CF.success
          : CF.accent;
    return (
      <button
        className="cf-nav-item"
        onClick={onClick}
        title={tooltip}
        aria-label={tooltip}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "40px",
          height: "40px",
          margin: "0 auto",
          padding: 0,
          borderRadius: "12px",
          border: `1px solid ${active ? CF.accentBorder : "transparent"}`,
          cursor: "pointer",
          transition: `all 0.18s ${CF.ease}`,
          background: active ? CF.accentBg : "transparent",
          color: active ? CF.accent : CF.textMuted
        }}
      >
        <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>{icon}</span>
        {badge && (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              top: "6px",
              right: "6px",
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              background: dotColor,
              boxShadow: `0 0 0 2px ${CF.bgSurface}`
            }}
          />
        )}
      </button>
    );
  }

  return (
    <button
      className="cf-nav-item"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        padding: "9px 12px",
        borderRadius: "9999px",
        border: `1px solid ${active ? CF.accentBorder : "transparent"}`,
        cursor: "pointer",
        fontSize: "13px",
        fontWeight: active ? "600" : "500",
        transition: `all 0.18s ${CF.ease}`,
        background: active ? CF.accentBg : "transparent",
        color: active ? CF.textPrimary : CF.textSecondary
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
        <span style={{ color: active ? CF.accent : CF.textMuted, display: "flex", flexShrink: 0 }}>{icon}</span>
        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
      </div>
      {badge ? (
        <span style={{
          background: badgeTone === "danger" ? CF.dangerBg : badgeTone === "warning" ? CF.warningBg || CF.accentBg : badgeTone === "success" ? CF.successBg : CF.accentBg,
          border: `1px solid ${badgeTone === "danger" ? CF.dangerBorder : badgeTone === "warning" ? CF.warningBorder || CF.accentBorder : badgeTone === "success" ? CF.successBorder : CF.accentBorder}`,
          color: badgeTone === "danger" ? CF.danger : badgeTone === "warning" ? CF.warning : badgeTone === "success" ? CF.success : CF.accent,
          fontSize: "10px",
          fontWeight: "600",
          fontFamily: CF.mono,
          padding: "2px 8px",
          borderRadius: "9999px",
          whiteSpace: "nowrap"
        }}>
          {badge}
        </span>
      ) : count !== undefined && count !== null ? (
        <span style={{ color: CF.textMuted, fontSize: "11px", fontFamily: CF.mono }}>
          {Number(count).toLocaleString()}
        </span>
      ) : null}
    </button>
  );
};

const StatCard = ({ title, value, subtitle, icon }) => (
  <div className="admin-calm-card" style={{ background: CF.bgSurface, border: `1px solid ${CF.borderSubtle}`, borderRadius: "16px", padding: "18px 20px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "8px" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
      <div style={{ color: CF.textSecondary, fontSize: "11px", fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.05em" }}>{title}</div>
      {icon && <div style={{ width: "28px", height: "28px", borderRadius: "50%", background: CF.bgElevated, display: "flex", alignItems: "center", justifyContent: "center" }}>{icon}</div>}
    </div>
    <div style={{ color: CF.textPrimary, fontSize: "24px", fontWeight: "600", letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>{value}</div>
    {subtitle && <div style={{ color: CF.textMuted, fontSize: "12px", fontVariantNumeric: "tabular-nums" }}>{subtitle}</div>}
  </div>
);

const StorageRow = ({ name, count, total, color }) => {
  const pct = Math.max(1, ((count / total) * 100).toFixed(1));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "5px" }}>
        <span style={{ color: CF.textPrimary, fontWeight: "500" }}>{name}</span>
        <span style={{ color: CF.textMuted, fontFamily: CF.mono }}>{count.toLocaleString()} ({pct}%)</span>
      </div>
      <div style={{ height: "6px", background: CF.bgCanvas, border: `1px solid ${CF.borderSubtle}`, borderRadius: "9999px", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: "9999px", transition: `width 0.35s ${CF.ease}` }} />
      </div>
    </div>
  );
};

const EngagementCard = ({ title, count, delta24h, icon, onClick }) => (
  <div
    role={onClick ? "button" : undefined}
    tabIndex={onClick ? 0 : undefined}
    onClick={onClick}
    onKeyDown={(e) => {
      if (onClick && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        onClick();
      }
    }}
    title={onClick ? `Open ${title} intelligence & breakdown` : undefined}
    className={onClick ? "admin-calm-card admin-engagement-card" : "admin-calm-card"}
    style={{
      background: CF.bgElevated,
      border: `1px solid ${CF.borderSubtle}`,
      borderRadius: "12px",
      padding: "12px 14px",
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "8px",
      textAlign: "left"
    }}
  >
    <div style={{ minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
        <span style={{ fontSize: "11px", color: CF.textMuted, fontWeight: "500" }}>{title}</span>
        {Number(delta24h || 0) > 0 && (
          <span style={{ fontSize: "10px", fontFamily: CF.mono, color: CF.success, fontWeight: "600" }}>
            +{Number(delta24h).toLocaleString()}
          </span>
        )}
      </div>
      <div style={{ fontSize: "15px", fontWeight: "600", color: CF.textPrimary, marginTop: "2px", fontFamily: CF.mono, fontVariantNumeric: "tabular-nums" }}>
        {Number(count || 0).toLocaleString()}
      </div>
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
      {icon}
      {onClick && <ArrowUpRight size={12} color={CF.textMuted} />}
    </div>
  </div>
);

// -------------------------------------------------------------
// Fluid/Flow Calm Enterprise Styles
// -------------------------------------------------------------
const dashboardContainerStyle = { display: "flex", height: "100%", maxHeight: "100%", width: "100vw", background: CF.bgCanvas, color: CF.textPrimary, position: "fixed", zIndex: 999999, top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden", fontFamily: CF.sans };
const sidebarStyle = { width: "248px", height: "100%", background: CF.bgSurface, borderRight: `1px solid ${CF.borderSubtle}`, padding: "18px 14px", display: "flex", flexDirection: "column", justifyContent: "space-between", flexShrink: 0, overflowY: "auto", overflowX: "hidden" };
const logoStyle = { margin: 0, fontSize: "14px", fontWeight: "600", letterSpacing: "-0.01em", color: CF.textPrimary, fontFamily: CF.display };
const mainContentStyle = { flex: 1, display: "flex", flexDirection: "column", height: "100%", maxHeight: "100%", minHeight: 0, minWidth: 0, width: "100%", position: "relative", overflow: "hidden" };
const topBarStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 24px", borderBottom: `1px solid ${CF.borderSubtle}`, background: CF.bgGlass, backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", minWidth: 0, flexShrink: 0, gap: "12px", zIndex: 20 };
const contentAreaStyle = { flex: 1, height: "100%", minHeight: 0, minWidth: 0, width: "100%", overflowY: "auto", overflowX: "hidden", WebkitOverflowScrolling: "touch", overscrollBehaviorY: "contain", touchAction: "pan-y", padding: "24px", background: CF.bgCanvas };
const gridStatsStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" };
const cardContainerStyle = cfStyles.card;
const tableContainerStyle = cfStyles.tableContainer;
const tableNavBtnStyle = { ...cfStyles.iconBtn, width: "30px", height: "30px" };
const tableStyle = cfStyles.table;
const thStyle = cfStyles.th;
const trStyle = cfStyles.tr;
const tdStyle = cfStyles.td;
const badgeStyle = cfStyles.pillBase;
const premiumBadge = cfBadgeStyle("accent");
const freeBadge = cfBadgeStyle("neutral");
const approvedBadge = cfBadgeStyle("success");
const waitingBadge = cfBadgeStyle("warning");
const pendingBadgeStyle = cfBadgeStyle("neutral");
const iconBtnStyle = cfStyles.iconBtn;
const reportActionBtn = { border: "1px solid", borderRadius: "9999px", padding: "6px 12px", fontSize: "11px", fontWeight: "600", cursor: "pointer", transition: `all 0.18s ${CF.ease}` };
const searchBarStyle = { display: "flex", alignItems: "center", gap: "8px", background: CF.bgElevated, border: `1px solid ${CF.borderSubtle}`, padding: "7px 14px", borderRadius: "9999px", width: "260px", marginLeft: "auto", transition: `all 0.18s ${CF.ease}` };
const searchInputStyle = { background: "transparent", border: "none", color: CF.textPrimary, outline: "none", width: "100%", fontSize: "12px" };
const logoutBtnStyle = { ...cfStyles.btnSecondary, width: "100%" };
const refreshBtnStyle = cfStyles.btnSecondary;
const uploadBtnStyle = cfStyles.btnPrimary;
const centerFlex = { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "260px" };
const errorScreenStyle = { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100dvh", width: "100vw", background: CF.bgCanvas, color: CF.textPrimary, position: "absolute", zIndex: 999999, top: 0, left: 0 };
const goBackBtnStyle = cfStyles.btnPrimary;
const modalOverlayStyle = cfStyles.modalOverlay;
const modalBoxStyle = cfStyles.modalBox;
const modalHeaderStyle = cfStyles.modalHeader;
const inputGroupStyle = { display: "flex", flexDirection: "column", gap: "6px", marginBottom: "14px" };
const labelStyle = { fontSize: "11px", color: CF.textSecondary, fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.05em" };
const formInputStyle = cfStyles.input;
const saveBtnStyle = { ...cfStyles.btnPrimary, width: "100%", padding: "10px 14px", marginTop: "6px" };
const paginationStyle = cfStyles.paginationBar;
const pageBtnStyle = cfStyles.pageBtn;
const pageBtnDisabledStyle = cfStyles.pageBtnDisabled;
const pageTextStyle = { fontSize: "12px", color: CF.textMuted, fontWeight: "500" };
