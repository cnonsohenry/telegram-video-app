import { APP_CONFIG } from "../config";
import { getAuthAndViewerHeaders, getViewerId } from "./viewer";

const SESSION_KEY = "nhm_behavior_session_id";
const SESSION_TS_KEY = "nhm_behavior_session_ts";
const SESSION_STARTED_KEY = "nhm_behavior_session_started";
const SESSION_IDLE_MS = 30 * 60 * 1000;
const FLUSH_INTERVAL_MS = 8000;
const FLUSH_THRESHOLD = 12;
const MAX_BATCH_SIZE = 50;
const MAX_BREADCRUMBS = 16;

let eventQueue = [];
let flushTimer = null;
let initialized = false;
let lastDedupMap = new Map();
let visibleSecondsAccum = 0;
let recentBreadcrumbs = [];
let lastDiagnosticError = null;

function randomId(prefix = "sess") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getBehaviorSessionId() {
  if (typeof window === "undefined") return "ssr";
  try {
    const now = Date.now();
    const lastTs = Number(sessionStorage.getItem(SESSION_TS_KEY) || 0);
    let sid = sessionStorage.getItem(SESSION_KEY);
    if (!sid || (lastTs > 0 && now - lastTs > SESSION_IDLE_MS)) {
      sid = randomId("s");
      sessionStorage.setItem(SESSION_KEY, sid);
      sessionStorage.removeItem(SESSION_STARTED_KEY);
    }
    sessionStorage.setItem(SESSION_TS_KEY, String(now));
    return sid;
  } catch {
    return randomId("s");
  }
}

export function getRecentBreadcrumbs() {
  return recentBreadcrumbs.slice(-MAX_BREADCRUMBS);
}

export function getLastDiagnosticError() {
  return lastDiagnosticError ? { ...lastDiagnosticError } : null;
}

function getTrafficContext() {
  if (typeof window === "undefined") return {};
  try {
    const params = new URLSearchParams(window.location.search || "");
    const rawRef = document.referrer || "";
    let refHost = rawRef;
    try {
      if (rawRef) {
        const u = new URL(rawRef);
        refHost = u.hostname === window.location.hostname ? "internal" : u.hostname;
      }
    } catch {
      refHost = rawRef.slice(0, 120);
    }
    return {
      entry_path: `${window.location.pathname || "/"}${window.location.search || ""}`.slice(0, 220),
      referrer: refHost || null,
      utm_source: params.get("utm_source") || params.get("ref") || null,
      utm_medium: params.get("utm_medium") || null,
      utm_campaign: params.get("utm_campaign") || null,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    };
  } catch {
    return {};
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushBehaviorEvents({ useBeacon: false });
  }, FLUSH_INTERVAL_MS);
}

export async function flushBehaviorEvents({ useBeacon = false } = {}) {
  if (typeof window === "undefined" || eventQueue.length === 0) return;

  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  const batch = eventQueue.splice(0, MAX_BATCH_SIZE);
  const sid = getBehaviorSessionId();
  const viewerId = getViewerId();
  const ctx = getTrafficContext();

  const body = JSON.stringify({
    session_id: sid,
    viewer_id: viewerId,
    page_path: `${window.location.pathname || "/"}${window.location.search || ""}`.slice(0, 220),
    ...ctx,
    events: batch,
  });

  const url = `${APP_CONFIG.apiUrl}/api/telemetry/events`;
  const headers = getAuthAndViewerHeaders({
    "Content-Type": "application/json",
    "X-Session-Id": sid,
  });

  const nativeFetch = window.__nhmNativeFetch || window.fetch.bind(window);
  try {
    await nativeFetch(url, {
      method: "POST",
      headers,
      body,
      keepalive: useBeacon,
    });
  } catch {
    if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      try {
        navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
      } catch {
        // Ignore offline/unload beacon errors
      }
    }
  }

  if (eventQueue.length > 0 && !useBeacon) {
    scheduleFlush();
  }
}

export function trackEvent(eventType, details = {}) {
  if (typeof window === "undefined" || !eventType) return;

  const pagePath = details.page_path || `${window.location.pathname || "/"}${window.location.search || ""}`;
  if (!details.force && pagePath.startsWith("/admin")) return;

  // Lightweight dedup window for accidental rapid double-triggers
  if (details.dedupMs) {
    const key = `${eventType}|${details.target_id || ""}|${details.category || ""}|${details.metadata?.message || ""}`;
    const now = Date.now();
    const prev = lastDedupMap.get(key) || 0;
    if (now - prev < details.dedupMs) return;
    if (lastDedupMap.size > 200) lastDedupMap.clear();
    lastDedupMap.set(key, now);
  }

  if (eventType !== "session_heartbeat") {
    recentBreadcrumbs.push({
      event: String(eventType).slice(0, 64),
      target: details.target_id !== undefined && details.target_id !== null ? String(details.target_id).slice(0, 96) : null,
      category: details.category ? String(details.category).slice(0, 48) : null,
      path: String(pagePath).slice(0, 120),
      at: new Date().toISOString(),
    });
    if (recentBreadcrumbs.length > MAX_BREADCRUMBS) {
      recentBreadcrumbs = recentBreadcrumbs.slice(-MAX_BREADCRUMBS);
    }
  }

  const sid = getBehaviorSessionId();
  const item = {
    session_id: sid,
    event_type: String(eventType).slice(0, 64),
    event_category: details.event_category || undefined,
    target_type: details.target_type ? String(details.target_type).slice(0, 32) : undefined,
    target_id: details.target_id !== undefined && details.target_id !== null ? String(details.target_id).slice(0, 160) : undefined,
    category: details.category ? String(details.category).slice(0, 64) : undefined,
    page_path: String(pagePath).slice(0, 255),
    duration_ms: details.duration_ms ? Math.max(0, Math.round(Number(details.duration_ms) || 0)) : undefined,
    value_num: details.value_num !== undefined && details.value_num !== null ? Number(details.value_num) : undefined,
    metadata: details.metadata && typeof details.metadata === "object" ? details.metadata : undefined,
  };

  eventQueue.push(item);

  if (eventQueue.length >= FLUSH_THRESHOLD || details.immediate) {
    flushBehaviorEvents({ useBeacon: false });
  } else {
    scheduleFlush();
  }
}

export function reportClientIssue(issueKind, details = {}) {
  if (typeof window === "undefined" || !issueKind) return;
  const pagePath = details.page_path || `${window.location.pathname || "/"}${window.location.search || ""}`;
  if (!details.force && pagePath.startsWith("/admin")) return;

  const msg = String(details.message || details.metadata?.message || issueKind).slice(0, 220);
  lastDiagnosticError = {
    kind: String(issueKind).slice(0, 32),
    message: msg,
    component: details.component || details.metadata?.component || null,
    status: details.status || details.value_num || null,
    path: String(pagePath).slice(0, 160),
    at: new Date().toISOString(),
  };

  trackEvent(issueKind, {
    event_category: details.event_category || (issueKind === "playback_stall" ? "performance" : "error"),
    target_type: details.target_type || "client",
    target_id: details.target_id || details.component || msg.slice(0, 120),
    category: details.category || undefined,
    page_path: pagePath,
    duration_ms: details.duration_ms,
    value_num: details.value_num,
    dedupMs: details.dedupMs ?? 10_000,
    immediate: details.immediate !== undefined ? details.immediate : issueKind !== "playback_stall",
    force: details.force,
    metadata: {
      message: msg,
      component: details.component || undefined,
      stack: details.stack ? String(details.stack).slice(0, 900) : undefined,
      ...(details.metadata || {}),
    },
  });
}

const MEDIA_ERR_LABELS = {
  1: "MEDIA_ERR_ABORTED",
  2: "MEDIA_ERR_NETWORK",
  3: "MEDIA_ERR_DECODE",
  4: "MEDIA_ERR_SRC_NOT_SUPPORTED",
};

export function getNetworkContext() {
  if (typeof navigator === "undefined") return {};
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return {};
  const out = {};
  if (conn.effectiveType) out.effective_type = String(conn.effectiveType).slice(0, 16);
  if (Number.isFinite(Number(conn.downlink))) out.downlink_mbps = Number(conn.downlink);
  if (typeof conn.saveData === "boolean") out.save_data = conn.saveData;
  return out;
}

export function resolveStorageNode(videoOrUrl) {
  const url =
    typeof videoOrUrl === "string"
      ? videoOrUrl
      : String(videoOrUrl?.src || videoOrUrl?.video_url || videoOrUrl?.currentSrc || "");
  const cfId = typeof videoOrUrl === "object" && videoOrUrl ? String(videoOrUrl.cloudflare_id || "") : "";

  if (/videodelivery\.net|cloudflarestream\.com/i.test(url) || (cfId && cfId !== "none" && !cfId.startsWith("r2:"))) {
    return "stream";
  }
  if (/r2\.cloudflarestorage\.com|bucket\.naijahomemade\.com|\.r2\.dev/i.test(url) || cfId.startsWith("r2:")) {
    return "r2";
  }
  if (/workers\.dev|\/api\/stream|\/api\/videos\/stream|\/stream\?/i.test(url)) {
    return "worker";
  }
  return url ? "other" : "unknown";
}

const seenImpressionIds = new Set();
const pendingImpressions = new Map();
let impressionTimer = null;

export function flushCardImpressions({ immediate = false } = {}) {
  if (impressionTimer) {
    clearTimeout(impressionTimer);
    impressionTimer = null;
  }
  if (pendingImpressions.size === 0) return;

  const entries = Array.from(pendingImpressions.values());
  pendingImpressions.clear();

  for (const item of entries) {
    trackEvent("card_impressions_batch", {
      event_category: "discovery",
      target_type: item.surface,
      category: item.category,
      value_num: item.count,
      dedupMs: 0,
      immediate,
      metadata: {
        count: item.count,
        surface: item.surface,
      },
    });
  }
}

export function recordCardImpression(messageId, surface = "home", category = "general") {
  if (typeof window === "undefined" || !messageId) return;
  if (window.location?.pathname?.startsWith("/admin")) return;

  const idKey = String(messageId);
  if (seenImpressionIds.has(idKey)) return;
  if (seenImpressionIds.size >= 2500) {
    seenImpressionIds.clear();
  }
  seenImpressionIds.add(idKey);

  const cleanSurf = String(surface || "feed").toLowerCase().slice(0, 32);
  const cleanCat = String(category || "general").toLowerCase().slice(0, 48);
  const bucketKey = `${cleanSurf}|${cleanCat}`;
  const existing = pendingImpressions.get(bucketKey);
  if (existing) {
    existing.count += 1;
  } else {
    pendingImpressions.set(bucketKey, { surface: cleanSurf, category: cleanCat, count: 1 });
  }

  let totalPending = 0;
  for (const v of pendingImpressions.values()) totalPending += v.count;
  if (totalPending >= 24) {
    flushCardImpressions({ immediate: false });
  } else if (!impressionTimer) {
    impressionTimer = setTimeout(() => flushCardImpressions({ immediate: false }), 8000);
  }
}

export function reportPlaybackError({
  component = "Player",
  targetType = "video",
  targetId = null,
  category = null,
  videoEl = null,
  message = null,
  code = null,
} = {}) {
  const errCode = code ?? videoEl?.error?.code ?? null;
  // Code 1 (ABORTED) typically happens cleanly when navigating away or switching slides
  if (Number(errCode) === 1 && !message) return;

  const rawSrc = videoEl?.currentSrc || videoEl?.getAttribute?.("src") || videoEl?.src || "";
  if (videoEl && !rawSrc && !message) return;
  let srcHost = null;
  try {
    if (rawSrc) srcHost = new URL(rawSrc, window.location.origin).hostname;
  } catch {
    srcHost = null;
  }

  const label = MEDIA_ERR_LABELS[Number(errCode)] || "PLAYBACK_FAILED";
  const errMsg = message || `${label}${srcHost ? ` (${srcHost})` : ""}`;

  reportClientIssue("playback_error", {
    target_type: targetType,
    target_id: targetId,
    category,
    component,
    value_num: errCode ? Number(errCode) : undefined,
    message: errMsg,
    dedupMs: 12_000,
    immediate: true,
    metadata: {
      component,
      code: errCode ? Number(errCode) : undefined,
      code_label: label,
      src_host: srcHost || undefined,
      storage_node: resolveStorageNode({ src: rawSrc }),
      ...getNetworkContext(),
      ready_state: typeof videoEl?.readyState === "number" ? videoEl.readyState : undefined,
      network_state: typeof videoEl?.networkState === "number" ? videoEl.networkState : undefined,
    },
  });
}

const SILENT_NETWORK_ABORT_PATHS = new Set([
  "/api/interactions/watch",
  "/api/messages/unread-count",
  "/api/notifications/unread-count",
  "/api/stories/active",
]);

function normalizeApiPath(rawPath = "") {
  return String(rawPath || "")
    .replace(/^(\/api\/creator\/)[^/]+/i, "$1:username")
    .replace(/^(\/api\/interactions\/state\/)[^/]+/i, "$1:id")
    .replace(/^(\/api\/videos\/)[^/]+(\/download)/i, "$1:id$2")
    .replace(/^(\/api\/video\/)[^/]+(\/download)/i, "$1:id$2");
}

function isThirdPartyNoiseError({ message = "", filename = "", stack = "" } = {}) {
  const msg = String(message || "");
  const lowerMsg = msg.toLowerCase();
  const originTrace = `${filename || ""}\n${stack || ""}`.toLowerCase();

  if (/resizeobserver loop/i.test(msg)) return true;
  if (msg === "Script error." && !stack) return true;
  // Browser-injected reader/extension/shadow-DOM media scripts (Firefox iOS, DarkReader, Safari controls)
  if (/__firefox__|darkreader|emptyranges/i.test(`${msg}\n${stack || ""}`)) {
    return true;
  }
  if (/webkit-masked-url:\/\/|chrome-extension:\/\/|moz-extension:\/\/|safari-extension:\/\/|safari-web-extension:\/\/|@user-script:|about:blank/.test(originTrace)) {
    return true;
  }
  if (/window\.ethereum|ethereum\.selectedaddress|standardselectors/.test(`${lowerMsg}\n${originTrace}`)) {
    return true;
  }
  if (/_0x[a-f0-9]{4,}/i.test(`${msg}\n${stack || ""}`) && !originTrace.includes("/assets/")) {
    return true;
  }
  if (filename && /^https?:\/\//i.test(filename) && typeof window !== "undefined") {
    try {
      const fileOrigin = new URL(filename).origin.toLowerCase();
      if (fileOrigin !== window.location.origin.toLowerCase() && !originTrace.includes("/assets/")) {
        return true;
      }
    } catch {
      // Ignore malformed URLs
    }
  }
  return false;
}

export function initBehaviorTracker() {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;

  let isPageUnloading = false;
  const markUnloading = () => { isPageUnloading = true; };
  const handlePageShow = () => { isPageUnloading = false; };

  const sid = getBehaviorSessionId();
  try {
    if (!sessionStorage.getItem(SESSION_STARTED_KEY)) {
      sessionStorage.setItem(SESSION_STARTED_KEY, "1");
      trackEvent("session_start", {
        target_type: "session",
        target_id: sid,
        metadata: getTrafficContext(),
      });
    }
  } catch {
    // Ignore storage restricted modes
  }

  const heartbeatInterval = setInterval(() => {
    if (document.visibilityState === "visible") {
      visibleSecondsAccum += 60;
      trackEvent("session_heartbeat", {
        target_type: "session",
        target_id: getBehaviorSessionId(),
        duration_ms: 60_000,
        value_num: visibleSecondsAccum,
      });
    }
  }, 60_000);

  const handleVisibility = () => {
    if (document.visibilityState === "hidden") {
      flushBehaviorEvents({ useBeacon: true });
    }
  };

  const handlePageHide = () => {
    isPageUnloading = true;
    trackEvent("session_end", {
      target_type: "session",
      target_id: getBehaviorSessionId(),
      value_num: visibleSecondsAccum,
    });
    flushBehaviorEvents({ useBeacon: true });
  };

  const isTransientBackgroundFetchError = (msg = "") => {
    const isNetErr = /failed to fetch|load failed|networkerror when attempting to fetch resource|internet connection appears to be offline|cancelled|abort/i.test(msg);
    if (!isNetErr) return false;
    return (
      isPageUnloading ||
      document.visibilityState !== "visible" ||
      (typeof navigator !== "undefined" && navigator.onLine === false)
    );
  };

  const handleWindowError = (event) => {
    const msg = String(event?.message || event?.error?.message || "");
    if (!msg) return;
    if (isThirdPartyNoiseError({ message: msg, filename: event?.filename, stack: event?.error?.stack })) return;
    reportClientIssue("js_error", {
      component: event?.filename ? String(event.filename).split("/").pop()?.split("?")[0] : "window",
      message: msg,
      stack: event?.error?.stack || `${event?.filename || ""}:${event?.lineno || 0}:${event?.colno || 0}`,
      dedupMs: 8000,
      immediate: true,
    });
  };

  const handleUnhandledRejection = (event) => {
    const reason = event?.reason;
    const name = String(reason?.name || "");
    if (name === "AbortError") return;
    const msg =
      typeof reason === "string"
        ? reason
        : reason?.message
          ? String(reason.message)
          : "Unhandled Promise Rejection";
    if (!msg || /AbortError|The user aborted a request/i.test(msg)) return;
    if (isTransientBackgroundFetchError(msg)) return;
    // Bare mobile browser network rejection without an app stack frame (e.g. Safari "Load failed")
    if (/^(load failed|failed to fetch|networkerror when attempting to fetch resource)$/i.test(msg.trim()) && !String(reason?.stack || "").includes("/assets/")) {
      return;
    }
    if (isThirdPartyNoiseError({ message: msg, stack: reason?.stack })) return;
    reportClientIssue("promise_error", {
      component: "Promise",
      message: msg,
      stack: reason?.stack || "",
      dedupMs: 8000,
      immediate: true,
    });
  };

  // Non-invasive fetch instrumentation for 5xx / network outages on own API
  let restoreFetch = null;
  if (typeof window.fetch === "function" && !window.__nhmFetchWrapped) {
    const nativeFetch = window.fetch.bind(window);
    window.__nhmNativeFetch = nativeFetch;
    window.__nhmFetchWrapped = true;

    const apiBase = String(APP_CONFIG.apiUrl || "").replace(/\/+$/, "");

    window.fetch = async (input, init) => {
      const rawUrl = typeof input === "string" ? input : input?.url || "";
      const isTelemetry = rawUrl.includes("/api/telemetry");
      const isApiCall =
        !isTelemetry &&
        (rawUrl.startsWith("/api/") || (apiBase && rawUrl.startsWith(apiBase)));

      if (!isApiCall) {
        return nativeFetch(input, init);
      }

      const start = Date.now();
      const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
      let cleanPath = rawUrl;
      try {
        cleanPath = new URL(rawUrl, window.location.origin).pathname;
      } catch {
        cleanPath = rawUrl.split("?")[0].slice(0, 140);
      }

      const groupedPath = normalizeApiPath(cleanPath);

      try {
        const res = await nativeFetch(input, init);
        if (res && res.status >= 500) {
          reportClientIssue("api_error", {
            target_type: "api",
            target_id: `${method} ${groupedPath}`,
            component: groupedPath,
            value_num: res.status,
            duration_ms: Date.now() - start,
            message: `${method} ${groupedPath} -> HTTP ${res.status}`,
            dedupMs: 10_000,
            immediate: true,
            metadata: { method, path: cleanPath, status: res.status },
          });
        }
        return res;
      } catch (err) {
        const isKeepalive = Boolean(init?.keepalive || (typeof input === "object" && input?.keepalive));
        const shouldSuppressNetErr =
          method === "GET" ||
          err?.name === "AbortError" ||
          isKeepalive ||
          isPageUnloading ||
          document.visibilityState !== "visible" ||
          SILENT_NETWORK_ABORT_PATHS.has(cleanPath) ||
          (typeof navigator !== "undefined" && navigator.onLine === false);
        if (!shouldSuppressNetErr) {
          reportClientIssue("api_error", {
            target_type: "api",
            target_id: `${method} ${groupedPath}`,
            component: groupedPath,
            value_num: 0,
            duration_ms: Date.now() - start,
            message: `${method} ${groupedPath}: ${err?.message || "Network error"}`,
            dedupMs: 12_000,
            immediate: true,
            metadata: { method, path: cleanPath, status: 0, message: err?.message },
          });
        }
        throw err;
      }
    };

    restoreFetch = () => {
      if (window.__nhmFetchWrapped && window.__nhmNativeFetch) {
        window.fetch = window.__nhmNativeFetch;
        window.__nhmFetchWrapped = false;
      }
    };
  }

  // Lightweight passive Web Vitals + one-time non-intrusive Ad-Blocker probe
  let lcpMs = 0;
  let clsVal = 0;
  let inpMs = 0;
  let vitalsFlushed = false;
  const perfObservers = [];

  if (typeof PerformanceObserver === "function" && !window.location.pathname.startsWith("/admin")) {
    try {
      const lcpObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.startTime > lcpMs) lcpMs = entry.startTime;
        }
      });
      lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
      perfObservers.push(lcpObs);
    } catch {}

    try {
      const clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput && Number.isFinite(entry.value)) {
            clsVal += entry.value;
          }
        }
      });
      clsObs.observe({ type: "layout-shift", buffered: true });
      perfObservers.push(clsObs);
    } catch {}

    try {
      const inpObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (Number(entry.duration) > inpMs) inpMs = Number(entry.duration);
        }
      });
      inpObs.observe({ type: "event", durationThreshold: 40, buffered: true });
      perfObservers.push(inpObs);
    } catch {}
  }

  const flushPerfAndImpressions = () => {
    flushCardImpressions({ immediate: false });
    if (!vitalsFlushed && (lcpMs > 0 || clsVal > 0 || inpMs > 0) && !window.location.pathname.startsWith("/admin")) {
      vitalsFlushed = true;
      trackEvent("web_vitals", {
        event_category: "performance",
        target_type: "page",
        target_id: window.location.pathname || "/",
        duration_ms: Math.round(lcpMs),
        metadata: {
          lcp_ms: lcpMs > 0 ? Math.round(lcpMs) : undefined,
          cls: Number(clsVal.toFixed(3)),
          inp_ms: inpMs > 0 ? Math.round(inpMs) : undefined,
          device_memory: typeof navigator !== "undefined" ? navigator.deviceMemory : undefined,
          ...getNetworkContext(),
        },
      });
    }
  };

  const handlePerfVisibility = () => {
    if (document.visibilityState === "hidden") {
      flushPerfAndImpressions();
    }
  };

  let adblockTimer = null;
  if (!window.location.pathname.startsWith("/admin")) {
    adblockTimer = setTimeout(() => {
      try {
        const isExempt = typeof window.__nhmIsBootAdExempt === "function" && window.__nhmIsBootAdExempt();
        if (isExempt) return;
        const bait = document.createElement("div");
        bait.className = "adsbox ad-banner pub_300x250 ad-unit";
        bait.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:10px;height:10px;pointer-events:none;";
        bait.innerHTML = "&nbsp;";
        document.body?.appendChild(bait);
        const cs = window.getComputedStyle(bait);
        const domBlocked = bait.offsetHeight === 0 || cs.display === "none" || cs.visibility === "hidden";
        bait.remove();
        const providerMissing = typeof window.AdProvider === "undefined";
        const isBlocked = Boolean(domBlocked || providerMissing);
        trackEvent("adblock_detected", {
          event_category: "ads",
          target_type: "client",
          target_id: isBlocked ? "blocked" : "clear",
          value_num: isBlocked ? 1 : 0,
          dedupMs: 12 * 3600 * 1000,
          metadata: {
            dom_blocked: domBlocked,
            provider_missing: providerMissing,
          },
        });
      } catch {}
    }, 3000);
  }

  const emitAgeGate = (kind) => {
    if (!kind || window.location.pathname.startsWith("/admin")) return;
    trackEvent(kind, {
      event_category: "auth",
      target_type: "age_gate",
      target_id: String(kind).replace(/^age_gate_/, ""),
      dedupMs: 5000,
    });
  };
  if (Array.isArray(window.__nhmAgeGateQueue) && window.__nhmAgeGateQueue.length > 0) {
    const queued = window.__nhmAgeGateQueue.splice(0, 10);
    for (const k of queued) emitAgeGate(k);
  }
  const handleAgeGateEvent = (e) => {
    if (e?.detail) emitAgeGate(e.detail);
  };

  window.addEventListener("nhmAgeGate", handleAgeGateEvent);
  window.addEventListener("error", handleWindowError);
  window.addEventListener("unhandledrejection", handleUnhandledRejection);
  document.addEventListener("visibilitychange", handleVisibility);
  document.addEventListener("visibilitychange", handlePerfVisibility);
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("pagehide", flushPerfAndImpressions);
  window.addEventListener("beforeunload", markUnloading);
  window.addEventListener("pageshow", handlePageShow);

  return () => {
    clearInterval(heartbeatInterval);
    if (adblockTimer) clearTimeout(adblockTimer);
    for (const obs of perfObservers) {
      try { obs.disconnect(); } catch {}
    }
    window.removeEventListener("nhmAgeGate", handleAgeGateEvent);
    window.removeEventListener("error", handleWindowError);
    window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    document.removeEventListener("visibilitychange", handleVisibility);
    document.removeEventListener("visibilitychange", handlePerfVisibility);
    window.removeEventListener("pagehide", handlePageHide);
    window.removeEventListener("pagehide", flushPerfAndImpressions);
    window.removeEventListener("beforeunload", markUnloading);
    window.removeEventListener("pageshow", handlePageShow);
    if (restoreFetch) restoreFetch();
    initialized = false;
  };
}
