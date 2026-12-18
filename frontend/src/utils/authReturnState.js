import { isBackgroundScrollLocked, getLockedScrollY } from "./scrollLock";

const STORAGE_KEY = "nhm_post_login_return_v1";
const COOKIE_NAME = "nhm_return_to";
const STATE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const VALID_MAIN_TABS = new Set(["home", "explore", "profile", "admin"]);
const VALID_EXPLORE_TABS = new Set(["for_you", "following", "community"]);

// Passive live navigation state updated by Home.jsx and Explore.jsx (zero re-renders)
const liveNavState = {
  homeCategory: null,
  homeTrendsTimeframe: null,
  homeFeedMode: null,
  exploreTab: null,
  exploreFeedMode: null,
  exploreCategory: null,
  exploreSearchQuery: "",
};

const scrollGetters = {};

export function updateLiveNavState(partial = {}) {
  if (!partial || typeof partial !== "object") return;
  Object.keys(partial).forEach((k) => {
    if (partial[k] !== undefined) {
      liveNavState[k] = partial[k];
    }
  });
  if (typeof window !== "undefined") {
    window.__nhmLiveNavState = { ...liveNavState };
  }
}

export function getLiveNavState() {
  return { ...liveNavState };
}

export function registerTabScrollGetter(tabName, getter) {
  if (!tabName) return () => {};
  scrollGetters[tabName] = getter;
  return () => {
    if (scrollGetters[tabName] === getter) {
      delete scrollGetters[tabName];
    }
  };
}

export function getCurrentTabScrollY(tabName) {
  if (typeof window === "undefined") return 0;
  try {
    const getter = tabName && scrollGetters[tabName];
    if (typeof getter === "function") {
      const val = Number(getter());
      if (Number.isFinite(val) && val >= 0) return Math.round(val);
    }
    if (window.innerWidth <= 1024) {
      const y = isBackgroundScrollLocked()
        ? getLockedScrollY()
        : (window.scrollY || document.documentElement.scrollTop || 0);
      return Math.max(0, Math.round(Number(y) || 0));
    }
  } catch { /* ignore */ }
  return 0;
}

/**
 * Strictly sanitize a same-origin relative path + search string.
 * Prevents open redirects, protocol-relative URLs, auth param loops, and /api or /login traps.
 */
export function sanitizeReturnPath(rawPath) {
  if (typeof rawPath !== "string") return "/";
  let trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 420) return "/";
  if (/[\r\n\t\0]/.test(trimmed)) return "/";
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://naijahomemade.com");
    if (parsed.origin !== "https://naijahomemade.com") return "/";
    const lowerPath = parsed.pathname.toLowerCase().replace(/\/+$/, "") || "/";
    if (lowerPath.startsWith("/api/") || lowerPath === "/api") return "/";
    if (lowerPath === "/login") return "/?tab=profile";
    parsed.searchParams.delete("auth_token");
    parsed.searchParams.delete("auth_error");
    const qs = parsed.searchParams.toString();
    return `${parsed.pathname}${qs ? `?${qs}` : ""}` || "/";
  } catch {
    return "/";
  }
}

/**
 * Build a clean canonical relative URL representing the user's current view so even
 * server-side Google OAuth redirect lands straight back on the right route.
 */
export function buildCanonicalReturnPath(snapshot = {}) {
  if (snapshot.viewingCreator) {
    const cleanHandle = String(snapshot.viewingCreator).replace(/^@+/, "").trim();
    if (cleanHandle) return `/@${encodeURIComponent(cleanHandle)}`;
  }
  if (snapshot.activeVideo?.message_id) {
    return `/v/${encodeURIComponent(String(snapshot.activeVideo.message_id))}`;
  }
  if (snapshot.activeLegalPage) {
    const lp = String(snapshot.activeLegalPage).toLowerCase().trim();
    if (lp === "privacy") return "/privacy";
    if (lp === "terms") return "/terms";
    return `/?legal=${encodeURIComponent(lp)}`;
  }

  const tab = VALID_MAIN_TABS.has(snapshot.activeTab) ? snapshot.activeTab : "home";
  if (snapshot.showDiscoverCreators) {
    return `/?tab=${encodeURIComponent(tab)}&discover=creators`;
  }
  if (tab === "explore") {
    const params = new URLSearchParams();
    params.set("tab", "explore");
    if (snapshot.exploreTab && VALID_EXPLORE_TABS.has(snapshot.exploreTab)) {
      params.set("explore_tab", snapshot.exploreTab);
    }
    if (snapshot.exploreCategory) {
      params.set("category", String(snapshot.exploreCategory));
    }
    if (snapshot.exploreSearchQuery && String(snapshot.exploreSearchQuery).trim()) {
      params.set("q", String(snapshot.exploreSearchQuery).trim());
    }
    return `/?${params.toString()}`;
  }
  if (tab === "home") {
    if (snapshot.homeCategory) {
      return `/?cat=${encodeURIComponent(String(snapshot.homeCategory))}`;
    }
    return "/?tab=home";
  }
  if (tab === "profile") {
    return "/?tab=profile";
  }
  if (tab === "admin") {
    return "/?admin=true";
  }
  if (typeof window !== "undefined") {
    return sanitizeReturnPath(`${window.location.pathname || "/"}${window.location.search || ""}`);
  }
  return "/";
}

export function buildTabBaseUrl(snapshot = {}) {
  const tab = VALID_MAIN_TABS.has(snapshot.activeTab) ? snapshot.activeTab : "home";
  if (tab === "explore") {
    const params = new URLSearchParams();
    params.set("tab", "explore");
    if (snapshot.exploreTab && VALID_EXPLORE_TABS.has(snapshot.exploreTab)) {
      params.set("explore_tab", snapshot.exploreTab);
    }
    if (snapshot.exploreCategory) {
      params.set("category", String(snapshot.exploreCategory));
    }
    if (snapshot.exploreSearchQuery && String(snapshot.exploreSearchQuery).trim()) {
      params.set("q", String(snapshot.exploreSearchQuery).trim());
    }
    return `/?${params.toString()}`;
  }
  if (tab === "home") {
    if (snapshot.homeCategory) {
      return `/?cat=${encodeURIComponent(String(snapshot.homeCategory))}`;
    }
    return "/?tab=home";
  }
  if (tab === "profile") return "/?tab=profile";
  if (tab === "admin") return "/?admin=true";
  return "/";
}

function setReturnCookie(path) {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  try {
    const safePath = sanitizeReturnPath(path);
    const isHttps = window.location.protocol === "https:";
    // SameSite=None; Secure allows top-level cross-site POST (Google GIS ux_mode="redirect") to carry the cookie
    const attrs = isHttps
      ? "Path=/; Max-Age=900; SameSite=None; Secure"
      : "Path=/; Max-Age=900; SameSite=Lax";
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent(safePath)}; ${attrs}`;
  } catch { /* ignore */ }
}

function clearReturnCookie() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  try {
    const isHttps = window.location.protocol === "https:";
    const attrs = isHttps
      ? "Path=/; Max-Age=0; SameSite=None; Secure"
      : "Path=/; Max-Age=0; SameSite=Lax";
    document.cookie = `${COOKIE_NAME}=; ${attrs}`;
  } catch { /* ignore */ }
}

function readRawStoredState() {
  if (typeof window === "undefined") return null;
  const sources = [];
  try {
    const ss = window.sessionStorage.getItem(STORAGE_KEY);
    if (ss) sources.push(ss);
  } catch { /* ignore */ }
  try {
    const ls = window.localStorage.getItem(STORAGE_KEY);
    if (ls) sources.push(ls);
  } catch { /* ignore */ }

  let newest = null;
  for (const raw of sources) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") continue;
      const savedAt = Number(parsed.savedAt || 0);
      if (!savedAt || Date.now() - savedAt > STATE_TTL_MS) continue;
      if (!newest || savedAt > Number(newest.savedAt || 0)) {
        newest = parsed;
      }
    } catch { /* ignore */ }
  }
  return newest;
}

function compactPartner(partner) {
  if (!partner || typeof partner !== "object" || !partner.username) return null;
  return {
    id: partner.id ?? null,
    username: String(partner.username),
    display_name: partner.display_name || partner.username,
    avatar_url: partner.avatar_url || null,
    is_verified: Boolean(partner.is_verified),
    is_creator: Boolean(partner.is_creator),
  };
}

function sanitizePendingIntent(intent) {
  if (!intent || typeof intent !== "object" || !intent.type) return null;
  switch (intent.type) {
    case "messages":
      return { type: "messages", partner: compactPartner(intent.partner) };
    case "notifications":
      return { type: "notifications" };
    case "starStore":
      return {
        type: "starStore",
        initialTab: intent.initialTab || "buy",
        shortfall: Number(intent.shortfall || 0),
        recommendedBundleId: intent.recommendedBundleId || null,
      };
    case "premiumUnlock":
      if (!intent.message_id) return null;
      return {
        type: "premiumUnlock",
        message_id: String(intent.message_id),
        chat_id: intent.chat_id ? String(intent.chat_id) : null,
      };
    case "story":
      if (!intent.username) return null;
      return {
        type: "story",
        username: String(intent.username).replace(/^@+/, "").trim(),
      };
    case "upload":
      return { type: "upload" };
    case "action":
      return { type: "action", action: String(intent.action || "continue") };
    default:
      return null;
  }
}

function compactVideoRef(video) {
  if (!video || typeof video !== "object" || !video.message_id) return null;
  return {
    message_id: String(video.message_id),
    chat_id: video.chat_id ? String(video.chat_id) : null,
    category: video.category || null,
    is_premium: Boolean(video.category === "premium" || video.is_premium),
  };
}

/**
 * Capture current UI state before initiating login (in-app or Google redirect).
 * Preserves any existing recent resumable pendingIntent unless explicitly replaced.
 */
export function captureAuthReturnState(snapshot = {}) {
  if (typeof window === "undefined") return null;

  const existing = readRawStoredState();
  const nav = getLiveNavState();

  const activeTab = VALID_MAIN_TABS.has(snapshot.activeTab)
    ? snapshot.activeTab
    : (VALID_MAIN_TABS.has(window.__activeTab) ? window.__activeTab : "home");

  const incomingIntent =
    snapshot.pendingIntent !== undefined
      ? sanitizePendingIntent(snapshot.pendingIntent)
      : undefined;

  let finalIntent = null;
  if (incomingIntent && incomingIntent.type !== "action") {
    finalIntent = incomingIntent;
  } else if (existing?.pendingIntent && existing.pendingIntent.type !== "action") {
    finalIntent = existing.pendingIntent;
  } else if (incomingIntent) {
    finalIntent = incomingIntent;
  } else if (existing?.pendingIntent) {
    finalIntent = existing.pendingIntent;
  }

  const viewingCreator = snapshot.viewingCreator
    ? String(snapshot.viewingCreator).replace(/^@+/, "").trim()
    : null;

  const activeVideo = compactVideoRef(snapshot.activeVideo);
  const activeCommentVideo = compactVideoRef(snapshot.activeCommentVideo);

  const rawPath = sanitizeReturnPath(
    `${window.location.pathname || "/"}${window.location.search || ""}`
  );

  const payload = {
    version: 1,
    savedAt: Date.now(),
    activeTab,
    scrollY:
      typeof snapshot.scrollY === "number" && Number.isFinite(snapshot.scrollY)
        ? Math.max(0, Math.round(snapshot.scrollY))
        : getCurrentTabScrollY(activeTab),
    homeCategory: snapshot.homeCategory ?? nav.homeCategory ?? null,
    homeTrendsTimeframe: snapshot.homeTrendsTimeframe ?? nav.homeTrendsTimeframe ?? null,
    homeFeedMode: snapshot.homeFeedMode ?? nav.homeFeedMode ?? null,
    exploreTab:
      snapshot.exploreTab && VALID_EXPLORE_TABS.has(snapshot.exploreTab)
        ? snapshot.exploreTab
        : (nav.exploreTab && VALID_EXPLORE_TABS.has(nav.exploreTab) ? nav.exploreTab : null),
    exploreFeedMode: snapshot.exploreFeedMode ?? nav.exploreFeedMode ?? null,
    exploreCategory: snapshot.exploreCategory !== undefined ? snapshot.exploreCategory : nav.exploreCategory,
    exploreSearchQuery:
      snapshot.exploreSearchQuery !== undefined
        ? String(snapshot.exploreSearchQuery || "")
        : String(nav.exploreSearchQuery || ""),
    viewingCreator,
    creatorAutoSubscribe: Boolean(snapshot.creatorAutoSubscribe),
    activeVideo,
    activeCommentVideo,
    showDiscoverCreators: Boolean(snapshot.showDiscoverCreators),
    showPaywall: Boolean(snapshot.showPaywall),
    activeLegalPage: snapshot.activeLegalPage ? String(snapshot.activeLegalPage) : null,
    pendingIntent: finalIntent,
    rawPath,
    path: "/",
  };

  payload.path = sanitizeReturnPath(buildCanonicalReturnPath(payload));

  try {
    const serialized = JSON.stringify(payload);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, serialized);
    } catch { /* ignore */ }
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch { /* ignore */ }
  } catch { /* ignore */ }

  setReturnCookie(payload.path);
  return payload;
}

export function peekStoredAuthReturnState() {
  return readRawStoredState();
}

export function clearAuthReturnState() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore */ }
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore */ }
  clearReturnCookie();
}

export function consumePendingAuthIntent() {
  const stored = readRawStoredState();
  const intent = stored?.pendingIntent || null;
  clearAuthReturnState();
  return intent;
}

/**
 * Boot-time redirect detection (evaluated ONCE synchronously on page load before
 * React mounts or App.jsx strips ?auth_token= / ?auth_error= from window.location.search).
 * This allows synchronously mounted App.jsx AND asynchronously lazy-mounted Home.jsx / Explore.jsx
 * to read the exact pre-login snapshot for this single boot cycle, while immediately clearing
 * storage so subsequent manual refreshes behave normally.
 */
const BOOT_INFO = (() => {
  if (typeof window === "undefined") {
    return { isAuthRedirect: false, hadAuthToken: false, hadAuthError: false, authError: null, state: null };
  }
  try {
    const params = new URLSearchParams(window.location.search || "");
    const hadAuthToken = Boolean(params.get("auth_token"));
    const rawAuthError = params.get("auth_error");
    const hadAuthError = Boolean(rawAuthError);
    const isAuthRedirect = hadAuthToken || hadAuthError;
    if (!isAuthRedirect) {
      return { isAuthRedirect: false, hadAuthToken: false, hadAuthError: false, authError: null, state: null };
    }
    const stored = readRawStoredState();
    clearAuthReturnState();
    return {
      isAuthRedirect: true,
      hadAuthToken,
      hadAuthError,
      authError: rawAuthError || null,
      state: stored,
    };
  } catch {
    return { isAuthRedirect: false, hadAuthToken: false, hadAuthError: false, authError: null, state: null };
  }
})();

const consumedScrollTabs = new Set();

export function getBootAuthReturnInfo() {
  return BOOT_INFO;
}

export function getBootAuthReturnState() {
  return BOOT_INFO.isAuthRedirect ? BOOT_INFO.state : null;
}

export function consumeBootScrollRestore(tabName) {
  if (!BOOT_INFO.isAuthRedirect || !BOOT_INFO.state) return 0;
  if (BOOT_INFO.state.activeTab !== tabName) return 0;
  if (consumedScrollTabs.has(tabName)) return 0;
  // Do not force background scroll when returning directly into a fullscreen overlay
  if (
    BOOT_INFO.state.viewingCreator ||
    BOOT_INFO.state.activeVideo?.message_id ||
    BOOT_INFO.state.showDiscoverCreators ||
    BOOT_INFO.state.activeLegalPage
  ) {
    consumedScrollTabs.add(tabName);
    return 0;
  }
  consumedScrollTabs.add(tabName);
  const y = Number(BOOT_INFO.state.scrollY || 0);
  return Number.isFinite(y) && y > 24 ? Math.round(y) : 0;
}
