import { APP_CONFIG } from "../config";

const VIEWER_ID_KEY = "nhm_viewer_id";
const RESUME_MAP_KEY = "nhm_resume_positions";
const LAST_HOME_CAT_KEY = "nhm_last_home_cat";
const RECENT_SEARCHES_KEY = "recent_searches";

export function getViewerId() {
  if (typeof window === "undefined") return "";
  try {
    let vid = localStorage.getItem(VIEWER_ID_KEY);
    if (vid && vid.length >= 6) return vid;
    const rand =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 24)
        : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(VIEWER_ID_KEY, rand);
    return rand;
  } catch {
    return "";
  }
}

export function getAuthAndViewerHeaders(extra = {}) {
  const headers = { ...extra };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("token");
    if (token) headers.Authorization = `Bearer ${token}`;
    const vid = getViewerId();
    if (vid) headers["X-Viewer-Id"] = vid;
  }
  return headers;
}

export function getPlaybackPrefs() {
  if (typeof window === "undefined") {
    return { autoplayVideos: true, dataSaver: false, muteOnStart: true };
  }
  try {
    return {
      autoplayVideos: localStorage.getItem("autoplay_videos") !== "false",
      dataSaver: localStorage.getItem("data_saver") === "true",
      muteOnStart: localStorage.getItem("mute_start") !== "false"
    };
  } catch {
    return { autoplayVideos: true, dataSaver: false, muteOnStart: true };
  }
}

export function notifyPlaybackPrefsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("playbackSettingsChanged", { detail: getPlaybackPrefs() }));
  }
}

export function formatVideoDuration(sec) {
  const total = Math.floor(Number(sec || 0));
  if (!Number.isFinite(total) || total <= 0) return "";
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function getSavedResumePosition(messageId, serverFallback = 0) {
  if (!messageId) return 0;
  try {
    const raw = localStorage.getItem(RESUME_MAP_KEY);
    if (raw) {
      const map = JSON.parse(raw);
      const entry = map?.[String(messageId)];
      if (entry && typeof entry.pos === "number" && entry.pos > 0) {
        return entry.pos;
      }
    }
  } catch { /* ignore */ }
  return Number(serverFallback || 0);
}

export function saveLocalResumePosition(messageId, positionSec, durationSec = 0) {
  if (!messageId || typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(RESUME_MAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const key = String(messageId);
    const pos = Math.max(0, Number(positionSec || 0));
    const dur = Math.max(0, Number(durationSec || 0));

    if (pos < 3 || (dur > 0 && pos >= dur * 0.92)) {
      delete map[key];
    } else {
      map[key] = { pos: Math.round(pos * 10) / 10, dur: Math.round(dur), ts: Date.now() };
      const keys = Object.keys(map);
      if (keys.length > 100) {
        keys
          .sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0))
          .slice(0, keys.length - 100)
          .forEach((k) => delete map[k]);
      }
    }
    localStorage.setItem(RESUME_MAP_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

export async function reportWatchProgress({
  message_id,
  chat_id = null,
  watch_seconds = 0,
  duration_seconds = 0,
  last_position_seconds = 0,
  completed = false,
  keepalive = false
}) {
  if (!message_id || typeof window === "undefined") return;
  saveLocalResumePosition(message_id, last_position_seconds, duration_seconds);

  try {
    await fetch(`${APP_CONFIG.apiUrl}/api/interactions/watch`, {
      method: "POST",
      headers: getAuthAndViewerHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        message_id: String(message_id),
        chat_id: chat_id ? String(chat_id) : null,
        watch_seconds: Math.round(Math.max(0, Number(watch_seconds || 0)) * 10) / 10,
        duration_seconds: Math.round(Math.max(0, Number(duration_seconds || 0)) * 10) / 10,
        last_position_seconds: Math.round(Math.max(0, Number(last_position_seconds || 0)) * 10) / 10,
        completed: Boolean(completed)
      }),
      keepalive: Boolean(keepalive)
    });
  } catch { /* ignore */ }
}

export async function submitNotInterested(video, reason = "not_interested") {
  if (!video) return false;
  const messageId = video.message_id || video.id;
  if (!messageId) return false;

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("videoNotInterested", { detail: video }));
  }

  try {
    const res = await fetch(`${APP_CONFIG.apiUrl}/api/interactions/not-interested`, {
      method: "POST",
      headers: getAuthAndViewerHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        message_id: String(messageId),
        creator_id: video.uploader_id || null,
        category: video.category || null,
        reason
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function undoNotInterested(messageId) {
  if (!messageId) return false;
  try {
    const res = await fetch(
      `${APP_CONFIG.apiUrl}/api/interactions/not-interested/${encodeURIComponent(String(messageId))}`,
      {
        method: "DELETE",
        headers: getAuthAndViewerHeaders()
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function claimAnonymousViewer() {
  if (typeof window === "undefined") return;
  const token = localStorage.getItem("token");
  const vid = getViewerId();
  if (!token || !vid) return;
  try {
    await fetch(`${APP_CONFIG.apiUrl}/api/interactions/claim-viewer`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Viewer-Id": vid
      },
      body: JSON.stringify({ viewer_id: vid })
    });
  } catch { /* ignore */ }
}

export function rememberHomeCategory(catName) {
  if (!catName || typeof window === "undefined") return;
  try {
    localStorage.setItem(LAST_HOME_CAT_KEY, String(catName).toLowerCase().trim());
  } catch { /* ignore */ }
}

export function getInitialHomeCategoryIndex(categories = [], user = null) {
  if (!Array.isArray(categories) || categories.length === 0) return 0;
  try {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const catParam = params.get("cat");
      if (catParam) {
        const idx = categories.findIndex((c) => c.toLowerCase() === catParam.toLowerCase());
        if (idx !== -1) return idx;
      }

      const lastCat = localStorage.getItem(LAST_HOME_CAT_KEY);
      if (lastCat) {
        const idx = categories.findIndex((c) => c.toLowerCase() === lastCat.toLowerCase());
        if (idx !== -1) return idx;
      }
    }

    const prefCats = user?.settings?.preferred_categories;
    if (Array.isArray(prefCats) && prefCats.length > 0) {
      for (const p of prefCats) {
        const idx = categories.findIndex((c) => c.toLowerCase() === String(p).toLowerCase());
        if (idx !== -1) return idx;
      }
    }
  } catch { /* ignore */ }
  return 0;
}

export function getLocalRecentSearches() {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalRecentSearch(term) {
  if (typeof window === "undefined" || !term?.trim()) return [];
  try {
    const clean = term.trim();
    const prev = getLocalRecentSearches();
    const updated = [clean, ...prev.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

export function removeLocalRecentSearch(term) {
  if (typeof window === "undefined") return [];
  try {
    const prev = getLocalRecentSearches();
    const updated = prev.filter((s) => s !== term);
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}
