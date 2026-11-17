import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Send, Search, Lock, Loader2, X, Trash2, Smile, ImagePlus, Play } from "lucide-react";
import { APP_CONFIG } from "../config";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import DirectMessageIcon from "./DirectMessageIcon";
import MediaPickerSheet from "./MediaPickerSheet";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { showToast } from "../utils/toast";
import { useScrollLock } from "../utils/scrollLock";

const DM_QUICK_EMOJIS = ["❤️", "🔥", "😂", "😍", "🥵", "😘", "💯", "🙌"];
const DM_STICKERS = [
  "🔥", "❤️‍🔥", "💋", "😍",
  "🥵", "😈", "💦", "🍑",
  "👀", "👑", "💯", "🎉",
  "🥂", "💸", "💅", "🌹"
];

// Intricate dense WhatsApp-inspired dark monochrome doodle wallpaper (varied scales + micro gap-fillers)
const WHATSAPP_DOODLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="380" viewBox="0 0 380 380" fill="none" stroke="rgba(255,255,255,0.055)" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">
  <!-- Large & medium illustrations -->
  <g transform="translate(26 24) rotate(-14)">
    <circle cx="16" cy="16" r="9"/>
    <ellipse cx="16" cy="16" rx="20" ry="6" transform="rotate(-22 16 16)"/>
  </g>
  <g transform="translate(96 18) rotate(12)">
    <rect x="2" y="6" width="26" height="19" rx="4"/>
    <path d="M8 6l2-4h10l2 4"/>
    <circle cx="15" cy="15.5" r="4.5"/>
    <circle cx="22.5" cy="10.5" r="1"/>
  </g>
  <g transform="translate(168 22) rotate(-8)">
    <path d="M4 12c0-6 6-10 14-10s14 4 14 10-6 10-14 10h-4l-7 5v-5.5C5.2 19.6 4 16 4 12z"/>
    <circle cx="12" cy="12" r="1.2" fill="rgba(255,255,255,0.055)"/>
    <circle cx="18" cy="12" r="1.2" fill="rgba(255,255,255,0.055)"/>
    <circle cx="24" cy="12" r="1.2" fill="rgba(255,255,255,0.055)"/>
  </g>
  <g transform="translate(248 20) rotate(18)">
    <path d="M4 13l18-7v18l-18-7v-4z"/>
    <path d="M8 19l2 8h4l-1-6.5"/>
    <path d="M26 11c2 2 2 6 0 8"/>
  </g>
  <g transform="translate(318 24) rotate(-18)">
    <path d="M5 10l9-8 9 8v15H5V10z"/>
    <rect x="10" y="15" width="8" height="10" rx="1"/>
    <path d="M2 12l12-10 12 10"/>
  </g>

  <g transform="translate(18 96) rotate(15)">
    <rect x="4" y="4" width="24" height="24" rx="5"/>
    <circle cx="11" cy="13" r="1.5"/>
    <circle cx="21" cy="13" r="1.5"/>
    <path d="M10 19c2 3 10 3 12 0"/>
  </g>
  <g transform="translate(88 86) rotate(-16)">
    <path d="M6 20V8a10 10 0 0 1 20 0v12"/>
    <rect x="2" y="16" width="5" height="9" rx="2"/>
    <rect x="25" y="16" width="5" height="9" rx="2"/>
  </g>
  <g transform="translate(160 88) rotate(22)">
    <path d="M3 12l24-9-7 23-5-9-12-5z"/>
    <path d="M27 3L15 17"/>
  </g>
  <g transform="translate(232 90) rotate(-12)">
    <rect x="3" y="8" width="26" height="18" rx="3"/>
    <path d="M3 13h26M8 8l4 5M16 8l4 5M24 8l3 4"/>
    <polygon points="13,17 20,20 13,23"/>
  </g>
  <g transform="translate(316 96) rotate(14)">
    <path d="M15 4l3.5 7 7.5 1-5.5 5.4 1.3 7.6-6.8-3.6-6.8 3.6 1.3-7.6L4 12l7.5-1z"/>
  </g>

  <g transform="translate(20 172) rotate(-20)">
    <path d="M14 2c4 6 9 9 9 15a9 9 0 1 1-18 0c0-4 2.5-7.5 5-10 0 3 2 4 3 4-1-3 0-6 1-9z"/>
  </g>
  <g transform="translate(86 164) rotate(8)">
    <rect x="5" y="11" width="20" height="15" rx="3"/>
    <path d="M9 11V7a6 6 0 0 1 12 0v4"/>
    <circle cx="15" cy="18.5" r="1.8"/>
  </g>
  <g transform="translate(154 156) rotate(-15)">
    <path d="M4 10h22v10a9 9 0 0 1-18 0V10z"/>
    <path d="M26 12h3a3 3 0 0 1 0 6h-3"/>
    <path d="M10 4c-1 2 1 3 0 5M16 3c-1 2 1 3 0 5M22 4c-1 2 1 3 0 5"/>
  </g>
  <g transform="translate(238 164) rotate(24)">
    <polygon points="14,2 25,10 14,27 3,10"/>
    <path d="M3 10h22M14 2l-4 8 4 17 4-17-4-8z"/>
  </g>
  <g transform="translate(312 170) rotate(-10)">
    <circle cx="15" cy="15" r="12"/>
    <ellipse cx="15" cy="15" rx="5.5" ry="12"/>
    <path d="M3 15h24M5 9.5h20M5 20.5h20"/>
  </g>

  <g transform="translate(24 246) rotate(12)">
    <path d="M10 22V7l14-4v15"/>
    <circle cx="7" cy="22" r="3.5"/>
    <circle cx="21" cy="18" r="3.5"/>
  </g>
  <g transform="translate(94 242) rotate(-22)">
    <path d="M4 6l8 16 14-8"/>
    <path d="M12 22v6M8 28h8"/>
    <circle cx="20" cy="7" r="3"/>
  </g>
  <g transform="translate(166 244) rotate(16)">
    <path d="M5 17l3-9 6 5 6-5 3 9H5z"/>
    <path d="M5 21h18"/>
  </g>
  <g transform="translate(244 238) rotate(-14)">
    <rect x="4" y="10" width="22" height="16" rx="2"/>
    <path d="M2 10h26v4H2zM15 10v16"/>
    <path d="M15 10c-2-5-7-5-7-2s4 2 7 2c3 0 7 1 7-2s-5-3-7 2"/>
  </g>
  <g transform="translate(318 244) rotate(20)">
    <path d="M14 3l4 10 9 2-7 6 2 9-8-5-8 5 2-9-7-6 9-2z" opacity="0.9"/>
  </g>

  <g transform="translate(22 318) rotate(-10)">
    <circle cx="14" cy="14" r="11"/>
    <circle cx="14" cy="14" r="3.5"/>
    <circle cx="14" cy="14" r="7" stroke-dasharray="3 3"/>
  </g>
  <g transform="translate(96 316) rotate(16)">
    <path d="M15 3l3 9h9l-7 5 2.5 9-7.5-5.5L7.5 26 10 17 3 12h9z"/>
  </g>
  <g transform="translate(168 318) rotate(-18)">
    <path d="M16 4c-5 0-8 4-8 8 0 6 8 13 8 13s8-7 8-13c0-4-3-8-8-8z"/>
    <circle cx="16" cy="12" r="2.8"/>
  </g>
  <g transform="translate(242 320) rotate(10)">
    <path d="M6 15h6l5-9 4 17 4-8h6"/>
  </g>
  <g transform="translate(314 318) rotate(-24)">
    <path d="M7 10a10 10 0 0 1 16 12 9 9 0 1 1-16-12z"/>
  </g>

  <!-- Medium-small accents filling in intermediate pockets -->
  <g transform="translate(64 46) rotate(24)"><path d="M6 12C2 8 2 2 6 2c2 0 4 2 4 3 0-1 2-3 4-3 4 0 4 6 0 10l-4 3-4-3z"/></g>
  <g transform="translate(142 54) rotate(-20)"><path d="M8 1L2 10h6l-2 7 7-9H7l1-7z"/></g>
  <g transform="translate(214 52) rotate(14)"><path d="M8 1v14M1 8h14" stroke-dasharray="2 2"/><circle cx="8" cy="8" r="3"/></g>
  <g transform="translate(288 54) rotate(-12)"><path d="M2 8a6 6 0 0 1 12 0c0 4-6 8-6 8S2 12 2 8z"/><circle cx="8" cy="7" r="1.5"/></g>
  <g transform="translate(352 60) rotate(28)"><path d="M7 1L5 6 0 7l5 2 2 5 2-5 5-2-5-1-2-5z"/></g>

  <g transform="translate(58 130) rotate(-14)"><path d="M2 10c2-5 8-5 10 0s8 5 10 0"/></g>
  <g transform="translate(132 128) rotate(30)"><polygon points="7,1 13,12 1,12"/></g>
  <g transform="translate(206 130) rotate(-26)"><circle cx="7" cy="7" r="5.5"/><path d="M4.5 7.5l2 2 3.5-4"/></g>
  <g transform="translate(280 128) rotate(12)"><path d="M4 12a8 8 0 0 1 11-7"/><path d="M12 16a8 8 0 0 0-8-8"/></g>
  <g transform="translate(352 134) rotate(-18)"><path d="M6 1v10M1 6h10"/></g>

  <g transform="translate(58 206) rotate(16)"><rect x="2" y="4" width="12" height="9" rx="2"/><path d="M5 4V2M11 4V2M2 8h12"/></g>
  <g transform="translate(132 204) rotate(-18)"><path d="M10 3a7 7 0 1 0 6 10 5.5 5.5 0 0 1-6-10z"/></g>
  <g transform="translate(204 206) rotate(22)"><path d="M2 12l5-5 4 4 6-7"/></g>
  <g transform="translate(278 204) rotate(-25)"><path d="M6 1c2 3 4 4 4 7a4 4 0 1 1-8 0c0-3 2-4 4-7z"/></g>
  <g transform="translate(350 208) rotate(12)"><circle cx="7" cy="7" r="5"/><circle cx="7" cy="7" r="1.5"/></g>

  <g transform="translate(60 282) rotate(-16)"><path d="M7 1l2 5 5 1-3.5 3.5.8 5-4.3-2.5-4.3 2.5.8-5L0 7l5-1z"/></g>
  <g transform="translate(136 284) rotate(18)"><path d="M2 7h12M8 1v12" transform="rotate(45 8 7)"/></g>
  <g transform="translate(210 280) rotate(-12)"><path d="M2 12c0-4 3-7 7-7s7 3 7 7c0 2-1 4-3 5l-4 3v-3c-4 0-7-2-7-5z"/></g>
  <g transform="translate(284 282) rotate(20)"><path d="M3 10l9-8 3 9-12-1z"/></g>
  <g transform="translate(352 286) rotate(-22)"><path d="M6 12C2 9 2 4 6 4c1.5 0 3 1.5 3 2.5 0-1 1.5-2.5 3-2.5 4 0 4 5 0 8l-3 2.5-3-2.5z"/></g>

  <g transform="translate(62 350) rotate(12)"><path d="M2 8c2-4 5-4 7 0s5 4 7 0"/></g>
  <g transform="translate(136 352) rotate(-15)"><polygon points="6,1 11,6 6,11 1,6"/></g>
  <g transform="translate(212 350) rotate(24)"><circle cx="6" cy="6" r="4.5"/><path d="M10.5 6h2M0 6h2M6 0v2M6 10v2"/></g>
  <g transform="translate(286 352) rotate(-20)"><path d="M2 10V4l8-2v6"/><circle cx="2" cy="10" r="1.8"/><circle cx="10" cy="8" r="1.8"/></g>
  <g transform="translate(350 354) rotate(14)"><path d="M6 1v10M1 6h10"/></g>

  <!-- Very small gap-filler micro arts (stars, sparkles, rings, dots, curls, mini triangles) -->
  <circle cx="14" cy="62" r="2"/>
  <circle cx="74" cy="16" r="1.6" fill="rgba(255,255,255,0.055)"/>
  <circle cx="138" cy="16" r="2.2"/>
  <circle cx="222" cy="14" r="1.5" fill="rgba(255,255,255,0.055)"/>
  <circle cx="296" cy="18" r="2.3"/>
  <circle cx="366" cy="16" r="1.5"/>
  <path d="M48 76l2 4 4 1-3 3 .6 4-3.6-2-3.6 2 .6-4-3-3 4-1z"/>
  <path d="M122 68c2-2 5 0 3 3s-4 1-2-1" />
  <circle cx="196" cy="66" r="2.5"/>
  <path d="M266 64l3 5h-6z"/>
  <circle cx="338" cy="68" r="1.8" fill="rgba(255,255,255,0.055)"/>
  <circle cx="12" cy="138" r="2.4"/>
  <circle cx="76" cy="112" r="1.5" fill="rgba(255,255,255,0.055)"/>
  <path d="M114 148l2.5 5 2.5-5"/>
  <circle cx="194" cy="112" r="2"/>
  <path d="M262 114l4 4m0-4l-4 4"/>
  <circle cx="302" cy="152" r="1.8" fill="rgba(255,255,255,0.055)"/>
  <circle cx="368" cy="114" r="2.2"/>
  <path d="M44 152l3-3 3 3"/>
  <circle cx="80" cy="186" r="2"/>
  <circle cx="148" cy="196" r="1.6" fill="rgba(255,255,255,0.055)"/>
  <path d="M222 186l4 2-4 2z"/>
  <circle cx="298" cy="188" r="2.4"/>
  <circle cx="368" cy="186" r="1.5" fill="rgba(255,255,255,0.055)"/>
  <circle cx="14" cy="222" r="2"/>
  <path d="M84 226l3-5 3 5"/>
  <circle cx="152" cy="226" r="2.2"/>
  <path d="M228 222c2-3 5-1 3 2"/>
  <circle cx="302" cy="224" r="1.6" fill="rgba(255,255,255,0.055)"/>
  <circle cx="368" cy="236" r="2"/>
  <circle cx="16" cy="296" r="1.6" fill="rgba(255,255,255,0.055)"/>
  <circle cx="84" cy="300" r="2.3"/>
  <path d="M156 300l2-4 2 4 4 1-3 2.5.6 3.5-3.6-1.8-3.6 1.8.6-3.5-3-2.5 4-1z"/>
  <circle cx="228" cy="302" r="1.8"/>
  <path d="M300 302l3 3m0-3l-3 3"/>
  <circle cx="368" cy="304" r="2.4"/>
  <circle cx="14" cy="364" r="2"/>
  <path d="M90 366l4 2-2 4z"/>
  <circle cx="156" cy="368" r="1.6" fill="rgba(255,255,255,0.055)"/>
  <circle cx="232" cy="368" r="2.2"/>
  <path d="M304 366l2.5-4 2.5 4"/>
  <circle cx="366" cy="366" r="1.8"/>
  <!-- Mid-gap swirls & micro sparkles -->
  <path d="M52 104c1.5-1.5 3.5 0 2.5 2s-3 1.5-2-.5"/>
  <path d="M188 148l2 4 4 1-3 2.5.5 3.5-3.5-1.8-3.5 1.8.5-3.5-3-2.5 4-1z"/>
  <circle cx="266" cy="148" r="1.6" fill="rgba(255,255,255,0.055)"/>
  <path d="M54 242l3 3m0-3l-3 3"/>
  <circle cx="122" cy="264" r="1.8"/>
  <circle cx="200" cy="264" r="1.5" fill="rgba(255,255,255,0.055)"/>
  <path d="M272 264c2-2 4 0 2.5 2.5"/>
  <circle cx="342" cy="264" r="2.2"/>
</svg>`;
const WHATSAPP_CHAT_WALLPAPER = `url("data:image/svg+xml,${encodeURIComponent(WHATSAPP_DOODLE_SVG)}")`;

// Fast stale-while-revalidate caches (memory + sessionStorage) for instant open
const dmInboxCache = new Map();
const dmThreadCache = new Map();

function getStorageKey(uid, suffix) {
  return `dm_v2_${uid || "anon"}_${suffix}`;
}

function getCachedInbox(uid) {
  const key = String(uid || "anon");
  if (dmInboxCache.has(key)) return dmInboxCache.get(key);
  try {
    const raw = sessionStorage.getItem(getStorageKey(key, "inbox"));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        dmInboxCache.set(key, parsed);
        return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function setCachedInbox(uid, list) {
  const key = String(uid || "anon");
  const safeList = Array.isArray(list) ? list : [];
  dmInboxCache.set(key, safeList);
  try {
    sessionStorage.setItem(getStorageKey(key, "inbox"), JSON.stringify(safeList.slice(0, 40)));
  } catch (_) {}
}

function getCachedThread(uid, username) {
  if (!username) return null;
  const cacheKey = `${uid || "anon"}:${String(username).toLowerCase()}`;
  if (dmThreadCache.has(cacheKey)) return dmThreadCache.get(cacheKey);
  try {
    const raw = sessionStorage.getItem(getStorageKey(uid, `thread_${String(username).toLowerCase()}`));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.messages)) {
        dmThreadCache.set(cacheKey, parsed);
        return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function setCachedThread(uid, username, payload) {
  if (!username || !payload) return;
  const cacheKey = `${uid || "anon"}:${String(username).toLowerCase()}`;
  const cleanMsgs = (Array.isArray(payload.messages) ? payload.messages : [])
    .filter((m) => !m._optimistic && Number(m.id) > 0)
    .slice(-60);
  const snapshot = {
    partner: payload.partner || null,
    can_message: payload.can_message !== false,
    requires_subscription: Boolean(payload.requires_subscription),
    is_subscribed: Boolean(payload.is_subscribed),
    reason: payload.reason || "",
    messages: cleanMsgs
  };
  dmThreadCache.set(cacheKey, snapshot);
  try {
    sessionStorage.setItem(
      getStorageKey(uid, `thread_${String(username).toLowerCase()}`),
      JSON.stringify(snapshot)
    );
  } catch (_) {}
}

async function compressImageForDm(file, maxDim = 1280, quality = 0.82) {
  if (!file || !String(file.type || "").startsWith("image/") || file.type === "image/gif") {
    return file;
  }
  try {
    let source = null;
    let width = 0;
    let height = 0;
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } else {
      const objUrl = URL.createObjectURL(file);
      try {
        source = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = objUrl;
        });
        width = source.naturalWidth || source.width;
        height = source.naturalHeight || source.height;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }

    if (!width || !height) return file;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    if (scale === 1 && file.size <= 220 * 1024) {
      if (typeof source.close === "function") source.close();
      return file;
    }

    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(source, 0, 0, targetW, targetH);
    if (typeof source.close === "function") source.close();

    const outType = file.type === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, outType, quality));
    if (!blob || (blob.size >= file.size && scale === 1)) return file;
    const baseName = String(file.name || "photo").replace(/\.[^.]+$/, "");
    const ext = outType === "image/webp" ? "webp" : "jpg";
    return new File([blob], `${baseName}.${ext}`, { type: outType });
  } catch (_) {
    return file;
  }
}

function preloadImageUrl(url, timeoutMs = 2400) {
  return new Promise((resolve) => {
    if (!url) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    const img = new Image();
    img.referrerPolicy = "origin";
    img.onload = () => {
      clearTimeout(timer);
      finish();
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish();
    };
    img.src = url;
  });
}

function resolveSharedPostData(msg) {
  if (!msg) return null;
  if (msg.shared_post && msg.shared_post.message_id) {
    return msg.shared_post;
  }
  const urlMatch =
    (msg.media_type === "post" && msg.media_url
      ? String(msg.media_url).match(/\/v\/([A-Za-z0-9_-]+)/)
      : null) ||
    String(msg.body || "").match(/https?:\/\/[^\s]*\/v\/([A-Za-z0-9_-]+)|(?:^|\s)\/v\/([A-Za-z0-9_-]+)/);
  if (!urlMatch) return null;
  const pid = urlMatch[1] || urlMatch[2];
  if (!pid) return null;
  return {
    message_id: pid,
    caption: "",
    thumbnail_url: `${APP_CONFIG.apiUrl}/og-thumb/${encodeURIComponent(pid)}.jpg`,
    creator_username: null,
    creator_name: "Watch Post",
    creator_avatar: null,
    creator_verified: false
  };
}

function stripSharedPostUrlFromBody(body = "", messageId = "") {
  if (!body || !messageId) return String(body || "").trim();
  const escId = String(messageId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return String(body)
    .replace(new RegExp(`https?:\\/\\/[^\\s]*\\/v\\/${escId}(?:\\?[^\\s]*)?`, "gi"), "")
    .replace(new RegExp(`(?:^|\\s)\\/v\\/${escId}(?:\\?[^\\s]*)?`, "gi"), "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function formatShortTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24 && d.getDate() === now.getDate()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays < 7) {
    return d.toLocaleDateString([], { weekday: "short" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function MessagesModal({
  isOpen,
  initialPartner = null,
  currentUser = null,
  onClose,
  onOpenCreator,
  zIndex = 1000250
}) {
  const userId = currentUser?.id ? String(currentUser.id) : "anon";
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useScrollLock(Boolean(isOpen));

  const [isDesktop, setIsDesktop] = useState(
    typeof window !== "undefined" ? window.innerWidth >= 768 : false
  );
  const [activePartner, setActivePartner] = useState(initialPartner);
  const [openedDirectly, setOpenedDirectly] = useState(Boolean(initialPartner?.username));
  const [viewDirection, setViewDirection] = useState("initial"); // "initial" | "forward" | "back"

  // Inbox state
  const [conversations, setConversations] = useState(() => getCachedInbox(userId) || []);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchUsers, setSearchUsers] = useState([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  // Thread state
  const [threadPartner, setThreadPartner] = useState(initialPartner);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [canMessage, setCanMessage] = useState(true);
  const [requiresSub, setRequiresSub] = useState(false);
  const [blockReason, setBlockReason] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showStickerTray, setShowStickerTray] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState(null);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const latestMsgIdRef = useRef(0);
  const prewarmedThreadsRef = useRef(new Set());
  const localObjectUrlsRef = useRef(new Set());
  const threadAbortRef = useRef(null);

  // Navigation & history refs (avoids stale closures and listener thrashing)
  const wasOpenRef = useRef(false);
  const activePartnerRef = useRef(activePartner);
  activePartnerRef.current = activePartner;
  const openedDirectlyRef = useRef(openedDirectly);
  openedDirectlyRef.current = openedDirectly;
  const lightboxImageUrlRef = useRef(lightboxImageUrl);
  lightboxImageUrlRef.current = lightboxImageUrl;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const pushedModalRef = useRef(false);
  const pushedThreadRef = useRef(null);
  const pushedLightboxRef = useRef(false);
  const closeFallbackTimerRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Cleanup any leftover object URLs when modal unmounts
  useEffect(() => {
    return () => {
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
      }
      localObjectUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch (_) {}
      });
      localObjectUrlsRef.current.clear();
      if (threadAbortRef.current) {
        try { threadAbortRef.current.abort(); } catch (_) {}
        threadAbortRef.current = null;
      }
    };
  }, []);

  const hydrateThreadFromCache = useCallback(
    (partnerObj) => {
      if (!partnerObj?.username) return false;
      const cached = getCachedThread(userId, partnerObj.username);
      if (cached) {
        setThreadPartner(cached.partner || partnerObj);
        setCanMessage(cached.can_message !== false);
        setRequiresSub(Boolean(cached.requires_subscription));
        setBlockReason(cached.reason || "");
        setMessages(cached.messages);
        latestMsgIdRef.current = cached.messages.reduce(
          (mx, m) => Math.max(mx, Number(m.id || 0)),
          0
        );
        setLoadingThread(false);
        return true;
      }
      setThreadPartner(partnerObj);
      setMessages([]);
      latestMsgIdRef.current = 0;
      setLoadingThread(true);
      return false;
    },
    [userId]
  );

  const resetInternalState = useCallback(() => {
    if (threadAbortRef.current) {
      try { threadAbortRef.current.abort(); } catch (_) {}
      threadAbortRef.current = null;
    }
    activePartnerRef.current = null;
    setActivePartner(null);
    setThreadPartner(null);
    setOpenedDirectly(false);
    openedDirectlyRef.current = false;
    setMessages([]);
    setSearchQuery("");
    setSearchUsers([]);
    setDraft("");
    setShowStickerTray(false);
    setShowMediaPicker(false);
    setLightboxImageUrl(null);
    latestMsgIdRef.current = 0;
    pushedModalRef.current = false;
    pushedThreadRef.current = null;
    pushedLightboxRef.current = false;
  }, []);

  const handleCloseWholeModal = useCallback(() => {
    if (closeFallbackTimerRef.current) {
      clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }

    const st = window.history.state || {};
    let stepsBack =
      (pushedLightboxRef.current ? 1 : 0) +
      (pushedThreadRef.current ? 1 : 0) +
      (pushedModalRef.current ? 1 : 0);

    if (stepsBack === 0) {
      stepsBack =
        (st.messagesLightbox ? 1 : 0) +
        (st.messagesThread ? 1 : 0) +
        (st.messagesModal ? 1 : 0);
    }

    if (stepsBack > 0) {
      // Wait for popstate to fire after history rewinds so we never leak a stray popstate to App.jsx
      window.history.go(-stepsBack);
      closeFallbackTimerRef.current = setTimeout(() => {
        closeFallbackTimerRef.current = null;
        resetInternalState();
        if (onCloseRef.current) onCloseRef.current();
      }, 180);
      return;
    }

    resetInternalState();
    if (onCloseRef.current) onCloseRef.current();
  }, [resetInternalState]);

  const openLightbox = useCallback((url) => {
    if (!url) return;
    setLightboxImageUrl(url);
    const st = window.history.state || {};
    if (!st.messagesLightbox) {
      window.history.pushState({ ...st, messagesLightbox: true }, document.title);
      pushedLightboxRef.current = true;
    }
  }, []);

  const closeLightbox = useCallback(() => {
    if (pushedLightboxRef.current && window.history.state?.messagesLightbox) {
      window.history.back();
      return;
    }
    pushedLightboxRef.current = false;
    setLightboxImageUrl(null);
  }, []);

  // Deterministic history + modal lifecycle (runs on isOpen transitions only, no state churn)
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
        closeFallbackTimerRef.current = null;
      }
      resetInternalState();
      return;
    }

    const newlyOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (newlyOpened) {
      setViewDirection("initial");
      setSearchQuery("");
      setSearchUsers([]);
      setDraft("");
      setShowStickerTray(false);
      setShowMediaPicker(false);
      setLightboxImageUrl(null);
      pushedLightboxRef.current = false;

      const currentState = window.history.state || {};
      if (initialPartner?.username) {
        setActivePartner(initialPartner);
        setOpenedDirectly(true);
        openedDirectlyRef.current = true;
        hydrateThreadFromCache(initialPartner);
        const nextState = {
          ...currentState,
          messagesModal: true,
          messagesDirect: initialPartner.username
        };
        delete nextState.messagesThread;
        delete nextState.messagesLightbox;
        window.history.pushState(nextState, document.title);
        pushedModalRef.current = true;
        pushedThreadRef.current = null;
      } else {
        setActivePartner(null);
        setThreadPartner(null);
        setOpenedDirectly(false);
        openedDirectlyRef.current = false;
        setMessages([]);
        latestMsgIdRef.current = 0;
        const cachedInbox = getCachedInbox(userId);
        if (cachedInbox) {
          setConversations(cachedInbox);
          setLoadingInbox(false);
        } else {
          setLoadingInbox(true);
        }
        const nextState = { ...currentState, messagesModal: true };
        delete nextState.messagesThread;
        delete nextState.messagesDirect;
        delete nextState.messagesLightbox;
        window.history.pushState(nextState, document.title);
        pushedModalRef.current = true;
        pushedThreadRef.current = null;
      }
    }

    const handlePopState = (e) => {
      const st = e.state || {};

      // Closing Lightbox via Back
      if (lightboxImageUrlRef.current && !st.messagesLightbox) {
        pushedLightboxRef.current = false;
        setLightboxImageUrl(null);
        if (st.messagesModal) return;
      }

      // Whole modal exited
      if (!st.messagesModal) {
        if (closeFallbackTimerRef.current) {
          clearTimeout(closeFallbackTimerRef.current);
          closeFallbackTimerRef.current = null;
        }
        resetInternalState();
        if (onCloseRef.current) onCloseRef.current();
        return;
      }

      // Inside Inbox <-> Thread stack (when opened via Inbox tab)
      if (!openedDirectlyRef.current) {
        if (!st.messagesThread && activePartnerRef.current) {
          pushedThreadRef.current = null;
          activePartnerRef.current = null;
          if (threadAbortRef.current) {
            try { threadAbortRef.current.abort(); } catch (_) {}
            threadAbortRef.current = null;
          }
          setShowStickerTray(false);
          setShowMediaPicker(false);
          setViewDirection("back");
          setActivePartner(null);
          setThreadPartner(null);
          setMessages([]);
          setLoadingThread(false);
          latestMsgIdRef.current = 0;
        } else if (st.messagesThread) {
          const uname = String(st.messagesThread);
          pushedThreadRef.current = uname;
          if (activePartnerRef.current?.username?.toLowerCase() !== uname.toLowerCase()) {
            const matchedConv = conversationsRef.current.find(
              (c) => c.partner?.username?.toLowerCase() === uname.toLowerCase()
            );
            const targetObj = matchedConv?.partner || { username: uname };
            activePartnerRef.current = targetObj;
            setViewDirection("forward");
            setActivePartner(targetObj);
            hydrateThreadFromCache(targetObj);
          }
        }
      }
    };

    const handleExternalClose = () => {
      handleCloseWholeModal();
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (lightboxImageUrlRef.current) {
          closeLightbox();
        } else {
          handleCloseWholeModal();
        }
      }
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("closeMessagesModal", handleExternalClose);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("closeMessagesModal", handleExternalClose);
      window.removeEventListener("keydown", handleKeyDown);
    };
    // Intentionally depend ONLY on isOpen so internal state transitions never churn listeners or re-push history
  }, [isOpen]);

  // Handle direct-partner switch while modal is already open (e.g. Thread -> CreatorProfile -> Message button)
  useEffect(() => {
    if (!isOpen || !wasOpenRef.current) return;
    if (
      initialPartner?.username &&
      activePartnerRef.current?.username?.toLowerCase() !== initialPartner.username.toLowerCase()
    ) {
      setViewDirection("forward");
      setActivePartner(initialPartner);
      setOpenedDirectly(true);
      openedDirectlyRef.current = true;
      hydrateThreadFromCache(initialPartner);
    }
  }, [isOpen, initialPartner, hydrateThreadFromCache]);

  const fetchInbox = useCallback(
    async (silent = false) => {
      const token = localStorage.getItem("token");
      if (!token) return;
      const hasCached = Boolean(getCachedInbox(userId));
      if (!silent && !hasCached) setLoadingInbox(true);
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/messages/conversations`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          const convList = Array.isArray(data.conversations) ? data.conversations : [];
          setConversations(convList);
          setCachedInbox(userId, convList);

          // Prewarm top 3 conversations cleanly in background (mark_read=0 keeps unread badges intact!)
          convList.slice(0, 3).forEach((conv) => {
            const uname = conv?.partner?.username;
            if (!uname) return;
            const key = `${userId}:${uname.toLowerCase()}`;
            if (prewarmedThreadsRef.current.has(key) || getCachedThread(userId, uname)) return;
            prewarmedThreadsRef.current.add(key);
            fetch(
              `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(uname)}?mark_read=0`,
              { headers: { Authorization: `Bearer ${token}` } }
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((tData) => {
                if (tData && Array.isArray(tData.messages)) {
                  setCachedThread(userId, uname, tData);
                }
              })
              .catch(() => {});
          });
        }
      } catch (err) {
        console.error("Failed to fetch inbox:", err);
      } finally {
        setLoadingInbox(false);
      }
    },
    [userId]
  );

  const fetchThread = useCallback(
    async (partnerUname, incremental = false) => {
      const token = localStorage.getItem("token");
      if (!token || !partnerUname) return;
      if (
        activePartnerRef.current?.username?.toLowerCase() !== String(partnerUname).toLowerCase()
      ) {
        return;
      }

      if (!incremental && threadAbortRef.current) {
        try { threadAbortRef.current.abort(); } catch (_) {}
      }
      const controller = new AbortController();
      threadAbortRef.current = controller;

      const hasCached = Boolean(getCachedThread(userId, partnerUname));
      if (!incremental && !hasCached) setLoadingThread(true);
      try {
        const afterParam =
          incremental && latestMsgIdRef.current > 0 ? `?after_id=${latestMsgIdRef.current}` : "";
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(partnerUname)}${afterParam}`,
          { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        const stillViewing =
          activePartnerRef.current?.username?.toLowerCase() === String(partnerUname).toLowerCase();
        if (!stillViewing) return;

        if (res.ok) {
          const data = await res.json();
          if (
            controller.signal.aborted ||
            activePartnerRef.current?.username?.toLowerCase() !== String(partnerUname).toLowerCase()
          ) {
            return;
          }
          if (data.partner) setThreadPartner(data.partner);
          setCanMessage(Boolean(data.can_message));
          setRequiresSub(Boolean(data.requires_subscription));
          setBlockReason(data.reason || "");

          const incoming = Array.isArray(data.messages) ? data.messages : [];
          if (incremental) {
            if (incoming.length > 0) {
              setMessages((prev) => {
                const seen = new Set(prev.map((m) => m.id));
                const added = incoming.filter((m) => !seen.has(m.id));
                if (added.length === 0) return prev;
                const next = [...prev, ...added];
                setCachedThread(userId, partnerUname, { ...data, messages: next });
                return next;
              });
              window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
            }
          } else {
            setMessages((prev) => {
              // Keep any in-flight optimistic messages so background sync never erases them
              const inFlight = prev.filter((m) => m._optimistic);
              const next = inFlight.length > 0 ? [...incoming, ...inFlight] : incoming;
              setCachedThread(userId, partnerUname, { ...data, messages: incoming });
              return next;
            });
            // Optimistically clear unread badge for this partner in inbox cache
            setConversations((prev) => {
              const idx = prev.findIndex(
                (c) => c.partner?.username?.toLowerCase() === partnerUname.toLowerCase()
              );
              if (idx === -1 || !prev[idx].unread_count) return prev;
              const next = prev.map((c, i) => (i === idx ? { ...c, unread_count: 0 } : c));
              setCachedInbox(userId, next);
              return next;
            });
            window.dispatchEvent(new CustomEvent("messagesUnreadUpdated"));
          }

          const maxId = incoming.reduce(
            (mx, m) => Math.max(mx, Number(m.id || 0)),
            latestMsgIdRef.current
          );
          latestMsgIdRef.current = maxId;
        }
      } catch (err) {
        if (err?.name !== "AbortError") {
          console.error("Failed to fetch thread:", err);
        }
      } finally {
        if (
          activePartnerRef.current?.username?.toLowerCase() === String(partnerUname).toLowerCase()
        ) {
          setLoadingThread(false);
        }
      }
    },
    [userId]
  );

  // Load Inbox or Thread when active state changes (uses cache first for 0ms visual swap)
  useEffect(() => {
    if (!isOpen) return;
    if (activePartner?.username) {
      fetchThread(activePartner.username, false);
    } else {
      fetchInbox(false);
    }
  }, [isOpen, activePartner?.username, fetchThread, fetchInbox]);

  // Live gentle polling while modal is open & tab is visible
  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (activePartner?.username) {
        fetchThread(activePartner.username, true);
      } else {
        fetchInbox(true);
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [isOpen, activePartner?.username, fetchThread, fetchInbox]);

  // Re-check messaging unlock status after user subscribes in overlaid creator profile
  useEffect(() => {
    if (!isOpen || !activePartner?.username) return;
    const onSubscribed = () => {
      fetchThread(activePartner.username, false);
    };
    window.addEventListener("userSubscribed", onSubscribed);
    return () => window.removeEventListener("userSubscribed", onSubscribed);
  }, [isOpen, activePartner?.username, fetchThread]);

  // Auto-scroll thread to newest message (instant on initial open/cached hydration, smooth for live arrivals)
  const prevMsgCountRef = useRef(0);
  useEffect(() => {
    if (!activePartner?.username) {
      prevMsgCountRef.current = 0;
      return;
    }
    if (messagesEndRef.current) {
      const behavior = prevMsgCountRef.current === 0 ? "auto" : "smooth";
      messagesEndRef.current.scrollIntoView({ behavior });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, activePartner?.username]);

  // Inbox user search debounce
  useEffect(() => {
    if (!isOpen || activePartner?.username) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchUsers([]);
      setSearchingUsers(false);
      return;
    }
    setSearchingUsers(true);
    const timer = setTimeout(async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(
          `${APP_CONFIG.apiUrl}/api/messages/search?q=${encodeURIComponent(q)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          const data = await res.json();
          setSearchUsers(Array.isArray(data.users) ? data.users : []);
        }
      } catch (e) {
        console.error("DM search failed:", e);
      } finally {
        setSearchingUsers(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, isOpen, activePartner?.username]);

  const updateInboxSummaryAfterSend = useCallback(
    (targetUname, msg) => {
      if (!targetUname || !msg) return;
      const snippet =
        msg.media_type === "image"
          ? msg.body
            ? `📷 ${msg.body}`
            : "📷 Photo"
          : msg.media_type === "sticker"
            ? msg.body || "Sticker"
            : msg.body || "";

      setConversations((prev) => {
        const idx = prev.findIndex(
          (c) => c.partner?.username?.toLowerCase() === targetUname.toLowerCase()
        );
        if (idx === -1) return prev;
        const updated = {
          ...prev[idx],
          last_message: snippet,
          last_message_at: msg.created_at || new Date().toISOString(),
          is_from_me: true,
          unread_count: 0
        };
        const next = [updated, ...prev.filter((_, i) => i !== idx)];
        setCachedInbox(userId, next);
        return next;
      });
    },
    [userId]
  );

  const sendMessagePayload = async ({ body = "", media_url = null, media_type = null } = {}) => {
    const cleanBody = String(body || "").trim();
    const targetUname = threadPartner?.username || activePartner?.username;
    if ((!cleanBody && !media_url && media_type !== "sticker") || !targetUname || sending) return false;
    const token = localStorage.getItem("token");
    if (!token) return false;

    setSending(true);
    const tempId = -Date.now();
    const optimistic = {
      id: tempId,
      sender_id: currentUser?.id,
      is_from_me: true,
      body: cleanBody,
      media_url: media_url || null,
      media_type: media_type || null,
      created_at: new Date().toISOString(),
      _optimistic: true
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(targetUname)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            body: cleanBody,
            media_url: media_url || null,
            media_type: media_type || null
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.message) {
        setMessages((prev) => {
          const next = prev.map((m) => (m.id === tempId ? data.message : m));
          const existingCache = getCachedThread(userId, targetUname) || {};
          setCachedThread(userId, targetUname, {
            ...existingCache,
            partner: threadPartner || activePartner,
            can_message: canMessage,
            requires_subscription: requiresSub,
            reason: blockReason,
            messages: next
          });
          return next;
        });
        latestMsgIdRef.current = Math.max(latestMsgIdRef.current, Number(data.message.id || 0));
        updateInboxSummaryAfterSend(targetUname, data.message);
        return true;
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        showToast(data.error || "Failed to send message", "error");
        if (data.requires_subscription) {
          setCanMessage(false);
          setRequiresSub(true);
        }
        return false;
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      showToast("Connection error while sending message", "error");
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setDraft("");
    setShowStickerTray(false);
    if (inputRef.current) inputRef.current.style.height = "auto";
    const ok = await sendMessagePayload({ body: text });
    if (!ok) setDraft(text);
  };

  const handleSendSticker = async (sticker) => {
    setShowStickerTray(false);
    await sendMessagePayload({ body: sticker, media_type: "sticker" });
  };

  const handleImagePicked = async (file) => {
    if (!file || uploadingMedia || sending) return;
    const token = localStorage.getItem("token");
    const targetUname = threadPartner?.username || activePartner?.username;
    if (!token || !targetUname) return;

    const captionText = draft.trim();
    setDraft("");
    setShowStickerTray(false);
    if (inputRef.current) inputRef.current.style.height = "auto";

    // Compress first (~20-50ms) or generate local preview immediately
    setUploadingMedia(true);
    const localUrl = URL.createObjectURL(file);
    localObjectUrlsRef.current.add(localUrl);
    const tempId = -Date.now();
    const optimistic = {
      id: tempId,
      sender_id: currentUser?.id,
      is_from_me: true,
      body: captionText,
      media_url: localUrl,
      media_type: "image",
      created_at: new Date().toISOString(),
      _optimistic: true,
      _uploading: true
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const processedFile = await compressImageForDm(file, 1280, 0.82);
      const formData = new FormData();
      formData.append("file", processedFile);

      const upRes = await fetch(`${APP_CONFIG.apiUrl}/api/messages/upload-media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      const upData = await upRes.json().catch(() => ({}));
      if (!upRes.ok || !upData.media_url) {
        throw new Error(upData.error || "Failed to upload picture");
      }

      const sendRes = await fetch(
        `${APP_CONFIG.apiUrl}/api/messages/thread/${encodeURIComponent(targetUname)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            body: captionText,
            media_url: upData.media_url,
            media_type: "image"
          })
        }
      );
      const sendData = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok || !sendData.message) {
        throw new Error(sendData.error || "Failed to send picture");
      }

      // Pre-decode remote CDN URL so swapping off the local blob has zero flicker
      await preloadImageUrl(sendData.message.media_url, 2200);

      setMessages((prev) => {
        const next = prev.map((m) => (m.id === tempId ? sendData.message : m));
        const existingCache = getCachedThread(userId, targetUname) || {};
        setCachedThread(userId, targetUname, {
          ...existingCache,
          partner: threadPartner || activePartner,
          can_message: canMessage,
          requires_subscription: requiresSub,
          reason: blockReason,
          messages: next
        });
        return next;
      });
      latestMsgIdRef.current = Math.max(latestMsgIdRef.current, Number(sendData.message.id || 0));
      updateInboxSummaryAfterSend(targetUname, sendData.message);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (captionText) setDraft(captionText);
      showToast(err.message || "Could not send picture", "error");
    } finally {
      setUploadingMedia(false);
      localObjectUrlsRef.current.delete(localUrl);
      try {
        URL.revokeObjectURL(localUrl);
      } catch (_) {}
    }
  };

  const handleDeleteMessage = async (msgId) => {
    if (!msgId || msgId < 0) return;
    const token = localStorage.getItem("token");
    if (!token) return;
    const targetUname = threadPartner?.username || activePartner?.username;
    setMessages((prev) => {
      const next = prev.filter((m) => m.id !== msgId);
      if (targetUname) {
        const existingCache = getCachedThread(userId, targetUname) || {};
        setCachedThread(userId, targetUname, { ...existingCache, messages: next });
      }
      return next;
    });
    try {
      await fetch(`${APP_CONFIG.apiUrl}/api/messages/${msgId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (_) {}
  };

  const handleSelectPartnerFromInbox = (targetUser) => {
    if (!targetUser?.username) return;
    if (
      activePartnerRef.current?.username?.toLowerCase() ===
      String(targetUser.username).toLowerCase()
    ) {
      return;
    }
    setShowStickerTray(false);
    setShowMediaPicker(false);
    setViewDirection("forward");
    activePartnerRef.current = targetUser;
    setActivePartner(targetUser);
    hydrateThreadFromCache(targetUser);
    if (!openedDirectlyRef.current) {
      const current = window.history.state || {};
      if (current.messagesThread !== targetUser.username) {
        window.history.pushState(
          { ...current, messagesModal: true, messagesThread: targetUser.username },
          document.title
        );
        pushedThreadRef.current = targetUser.username;
      }
    }
  };

  const handleBack = () => {
    if (lightboxImageUrl) {
      closeLightbox();
      return;
    }
    if (activePartner && !openedDirectlyRef.current) {
      if (threadAbortRef.current) {
        try { threadAbortRef.current.abort(); } catch (_) {}
        threadAbortRef.current = null;
      }
      if (pushedThreadRef.current || window.history.state?.messagesThread) {
        window.history.back();
        return;
      }
      activePartnerRef.current = null;
      setViewDirection("back");
      setActivePartner(null);
      setThreadPartner(null);
      setMessages([]);
      setLoadingThread(false);
      fetchInbox(false);
    } else {
      handleCloseWholeModal();
    }
  };

  if (!isOpen) return null;

  const partner = activePartner ? (threadPartner || activePartner) : null;
  const filteredConvs = searchQuery.trim()
    ? conversations.filter((c) => {
        const q = searchQuery.trim().toLowerCase();
        return (
          (c.partner?.username || "").toLowerCase().includes(q) ||
          (c.partner?.display_name || "").toLowerCase().includes(q)
        );
      })
    : conversations;

  const existingPartnerUsernames = new Set(
    conversations.map((c) => (c.partner?.username || "").toLowerCase())
  );
  const newSearchPeople = searchUsers.filter(
    (u) => !existingPartnerUsernames.has((u.username || "").toLowerCase())
  );

  const modalContent = (
    <div
      style={{
        position: "fixed",
        inset: 0,
        height: isDesktop ? "100%" : "100dvh",
        zIndex,
        backgroundColor: isDesktop ? "rgba(0, 0, 0, 0.72)" : "#09090b",
        backdropFilter: isDesktop ? "blur(10px)" : "none",
        WebkitBackdropFilter: isDesktop ? "blur(10px)" : "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        overscrollBehavior: "contain",
        touchAction: isDesktop ? "auto" : "none",
        animation: isDesktop ? "dmBackdropFadeIn 0.18s ease-out forwards" : "none"
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (isDesktop && e.target === e.currentTarget) handleCloseWholeModal();
      }}
    >
      <div
        style={{
          width: isDesktop ? "500px" : "100%",
          maxWidth: isDesktop ? "94vw" : "100%",
          height: isDesktop ? "min(740px, 88vh)" : "100dvh",
          minHeight: isDesktop ? undefined : "100%",
          backgroundColor: partner ? "#0b0c10" : (isDesktop ? "#18181b" : "#09090b"),
          backgroundImage: partner ? WHATSAPP_CHAT_WALLPAPER : "none",
          backgroundRepeat: partner ? "repeat" : undefined,
          backgroundSize: partner ? "380px 380px" : undefined,
          borderRadius: isDesktop ? "20px" : "0",
          boxShadow: isDesktop ? "0 24px 70px rgba(0, 0, 0, 0.85)" : "none",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          overscrollBehavior: "contain",
          touchAction: "pan-y",
          color: "#f4f4f5",
          animation: isDesktop
            ? "dmDesktopModalIn 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards"
            : "dmMobileModalIn 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP HEADER (distinct elevated obsidian bar that stands out cleanly over wallpaper) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "14px 18px" : "12px 14px",
            borderBottom: partner
              ? "1px solid rgba(255, 255, 255, 0.1)"
              : "1px solid rgba(255, 255, 255, 0.08)",
            backgroundColor: partner
              ? "rgba(22, 24, 29, 0.92)"
              : isDesktop
                ? "#1d1e24"
                : "#141418",
            backdropFilter: partner ? "blur(20px)" : "none",
            WebkitBackdropFilter: partner ? "blur(20px)" : "none",
            boxShadow: partner
              ? "0 6px 24px rgba(0, 0, 0, 0.52)"
              : "0 4px 16px rgba(0, 0, 0, 0.35)",
            flexShrink: 0,
            gap: "10px",
            zIndex: 4
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
            <button
              type="button"
              onClick={handleBack}
              style={{
                background: "rgba(255, 255, 255, 0.06)",
                border: "none",
                color: "#f4f4f5",
                cursor: "pointer",
                width: "34px",
                height: "34px",
                marginLeft: "-2px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "50%"
              }}
              aria-label="Back"
            >
              <ArrowLeft size={20} />
            </button>

            {partner ? (
              <div
                onClick={() => {
                  if (onOpenCreator && partner.username) {
                    onOpenCreator(partner.username);
                  }
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  minWidth: 0,
                  cursor: onOpenCreator ? "pointer" : "default"
                }}
              >
                <img
                  src={resolveAvatar(partner.avatar_url, partner.username)}
                  onError={(e) => handleAvatarError(e, partner.username)}
                  alt={partner.display_name || partner.username}
                  style={{
                    width: "38px",
                    height: "38px",
                    borderRadius: "50%",
                    objectFit: "cover",
                    backgroundColor: "#27272a",
                    border: "1px solid rgba(255, 255, 255, 0.14)",
                    flexShrink: 0
                  }}
                />
                <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "2px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                    <span
                      style={getCreatorDisplayNameStyle(
                        partner.username,
                        partner.display_name || partner.username,
                        {
                          fontSize: "15px",
                          fontWeight: "700",
                          lineHeight: "1.2",
                          color: "#f4f4f5",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis"
                        }
                      )}
                    >
                      {partner.display_name || partner.username}
                    </span>
                    {partner.is_verified && <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />}
                  </div>
                  <span style={{ fontSize: "12px", lineHeight: "1.2", color: "#b4b4bd" }}>
                    @{partner.username}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                <DirectMessageIcon size={20} color="#f4f4f5" strokeWidth={2} />
                <span style={{ fontSize: "17px", fontWeight: "800", color: "#f4f4f5" }}>
                  Messages
                </span>
              </div>
            )}
          </div>

          {isDesktop && (
            <button
              type="button"
              onClick={handleCloseWholeModal}
              style={{
                background: "#27272a",
                border: "none",
                color: "#d4d4d8",
                width: "32px",
                height: "32px",
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer"
              }}
              aria-label="Close messages"
            >
              <X size={17} />
            </button>
          )}
        </div>

        {/* BODY */}
        {!partner ? (
          /* ================= INBOX VIEW ================= */
          <div
            key="dm-inbox-view"
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              animation: viewDirection === "back" ? "dmInboxSlideIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)" : "none"
            }}
          >
            <div style={{ padding: "12px 16px 8px 16px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  backgroundColor: "#27272a",
                  borderRadius: "12px",
                  padding: "9px 12px",
                  border: "1px solid rgba(255, 255, 255, 0.06)"
                }}
              >
                <Search size={16} color="#a1a1aa" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations or users..."
                  style={{
                    flex: 1,
                    background: "none",
                    border: "none",
                    outline: "none",
                    color: "#f4f4f5",
                    fontSize: "14px"
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", padding: 0 }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>

            <div
              className="custom-scrollbar"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overscrollBehavior: "contain",
                overscrollBehaviorY: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                padding: "4px 8px 16px 8px"
              }}
            >
              {loadingInbox && conversations.length === 0 ? (
                <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
                  <Loader2 size={24} className="animate-spin" color="#a1a1aa" />
                </div>
              ) : filteredConvs.length === 0 && newSearchPeople.length === 0 && !searchingUsers ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "64px 24px",
                    textAlign: "center",
                    color: "#a1a1aa"
                  }}
                >
                  <div
                    style={{
                      width: "54px",
                      height: "54px",
                      borderRadius: "50%",
                      backgroundColor: "#27272a",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: "12px"
                    }}
                  >
                    <DirectMessageIcon size={24} color="#d4d4d8" strokeWidth={1.9} />
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: "700", color: "#f4f4f5", marginBottom: "6px" }}>
                    {searchQuery.trim() ? "No matching users found" : "No messages yet"}
                  </div>
                  <div style={{ fontSize: "13px", maxWidth: "280px", lineHeight: "1.45" }}>
                    {searchQuery.trim()
                      ? "Try searching another username to start a conversation."
                      : "Message any community user directly from their profile, or subscribe to a creator to unlock creator DMs."}
                  </div>
                </div>
              ) : (
                <>
                  {filteredConvs.map((c) => {
                    const p = c.partner;
                    if (!p) return null;
                    return (
                      <button
                        key={p.id || p.username}
                        type="button"
                        onClick={() => handleSelectPartnerFromInbox(p)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          padding: "11px 10px",
                          borderRadius: "12px",
                          background: "none",
                          border: "none",
                          cursor: "pointer",
                          textAlign: "left",
                          transition: "background-color 0.15s"
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.05)")}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                      >
                        <img
                          src={resolveAvatar(p.avatar_url, p.username)}
                          onError={(e) => handleAvatarError(e, p.username)}
                          alt={p.display_name || p.username}
                          style={{
                            width: "46px",
                            height: "46px",
                            borderRadius: "50%",
                            objectFit: "cover",
                            backgroundColor: "#27272a",
                            flexShrink: 0
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                              <span
                                style={getCreatorDisplayNameStyle(
                                  p.username,
                                  p.display_name || p.username,
                                  {
                                    fontSize: "14.5px",
                                    fontWeight: "700",
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }
                                )}
                              >
                                {p.display_name || p.username}
                              </span>
                              {p.is_verified && <TwitterVerifiedBadge size={13} />}
                            </div>
                            <span style={{ fontSize: "11.5px", color: c.unread_count > 0 ? "#2dd4bf" : "#71717a", flexShrink: 0 }}>
                              {formatShortTime(c.last_message_at)}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "3px" }}>
                            <span
                              style={{
                                fontSize: "13px",
                                color: c.unread_count > 0 ? "#e4e4e7" : "#a1a1aa",
                                fontWeight: c.unread_count > 0 ? "600" : "400",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis"
                              }}
                            >
                              {c.is_from_me ? `You: ${c.last_message}` : c.last_message}
                            </span>
                            {c.unread_count > 0 && (
                              <span
                                style={{
                                  minWidth: "20px",
                                  height: "20px",
                                  padding: "0 6px",
                                  borderRadius: "10px",
                                  backgroundColor: "#14b8a6",
                                  color: "#09090b",
                                  fontSize: "11px",
                                  fontWeight: "800",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  flexShrink: 0
                                }}
                              >
                                {c.unread_count > 99 ? "99+" : c.unread_count}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {newSearchPeople.length > 0 && (
                    <div style={{ marginTop: "10px" }}>
                      <div style={{ padding: "4px 12px 6px 12px", fontSize: "11.5px", fontWeight: "700", color: "#71717a", letterSpacing: "0.04em" }}>
                        START NEW MESSAGE
                      </div>
                      {newSearchPeople.map((u) => (
                        <button
                          key={u.id || u.username}
                          type="button"
                          onClick={() => handleSelectPartnerFromInbox(u)}
                          style={{
                            width: "100%",
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                            padding: "10px",
                            borderRadius: "12px",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            textAlign: "left"
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.05)")}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
                        >
                          <img
                            src={resolveAvatar(u.avatar_url, u.username)}
                            onError={(e) => handleAvatarError(e, u.username)}
                            alt={u.display_name || u.username}
                            style={{
                              width: "42px",
                              height: "42px",
                              borderRadius: "50%",
                              objectFit: "cover",
                              backgroundColor: "#27272a",
                              flexShrink: 0
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: "2px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                              <span
                                style={getCreatorDisplayNameStyle(
                                  u.username,
                                  u.display_name || u.username,
                                  {
                                    fontSize: "14px",
                                    fontWeight: "700",
                                    lineHeight: "1.2",
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }
                                )}
                              >
                                {u.display_name || u.username}
                              </span>
                              {u.is_verified && <TwitterVerifiedBadge size={13} style={{ flexShrink: 0 }} />}
                            </div>
                            <span style={{ fontSize: "12.5px", lineHeight: "1.2", color: "#a1a1aa" }}>@{u.username}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchingUsers && (
                    <div style={{ display: "flex", justifyContent: "center", padding: "12px" }}>
                      <Loader2 size={18} className="animate-spin" color="#a1a1aa" />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          /* ================= 1-ON-1 CHAT THREAD VIEW ================= */
          <div
            key={`dm-thread-${partner.username}`}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              animation: viewDirection === "forward" ? "dmThreadSlideIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)" : "none"
            }}
          >
            <div
              className="custom-scrollbar"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overscrollBehavior: "contain",
                overscrollBehaviorY: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "8px"
              }}
            >
              {loadingThread && messages.length === 0 ? (
                <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
                  <Loader2 size={24} className="animate-spin" color="#a1a1aa" />
                </div>
              ) : messages.length === 0 ? (
                <div
                  style={{
                    margin: "auto",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    padding: "28px 20px",
                    maxWidth: "320px",
                    width: "100%",
                    color: "#a1a1aa"
                  }}
                >
                  <div
                    onClick={() => {
                      if (onOpenCreator && partner.username) onOpenCreator(partner.username);
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: onOpenCreator ? "pointer" : "default"
                    }}
                  >
                    <img
                      src={resolveAvatar(partner.avatar_url, partner.username)}
                      onError={(e) => handleAvatarError(e, partner.username)}
                      alt={partner.display_name || partner.username}
                      style={{
                        display: "block",
                        margin: "0 auto 12px auto",
                        width: "68px",
                        height: "68px",
                        borderRadius: "50%",
                        objectFit: "cover",
                        backgroundColor: "#27272a",
                        border: "1px solid rgba(255, 255, 255, 0.08)"
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "5px",
                        marginBottom: "2px"
                      }}
                    >
                      <span
                        style={getCreatorDisplayNameStyle(
                          partner.username,
                          partner.display_name || partner.username,
                          {
                            fontSize: "16px",
                            fontWeight: "700",
                            color: "#f4f4f5",
                            lineHeight: "1.25"
                          }
                        )}
                      >
                        {partner.display_name || partner.username}
                      </span>
                      {partner.is_verified && <TwitterVerifiedBadge size={15} style={{ flexShrink: 0 }} />}
                    </div>
                    <div style={{ fontSize: "13px", color: "#a1a1aa", marginBottom: "10px" }}>
                      @{partner.username}
                    </div>
                  </div>
                  <div style={{ fontSize: "13px", lineHeight: "1.45", maxWidth: "260px", color: "#a1a1aa" }}>
                    {canMessage
                      ? `Send a message to start chatting with @${partner.username}.`
                      : blockReason || `Subscribe to @${partner.username} to unlock direct messages.`}
                  </div>
                </div>
              ) : (
                messages.map((m) => {
                  const isMine = Boolean(m.is_from_me);
                  const isSticker = m.media_type === "sticker";
                  const isImage = m.media_type === "image" && Boolean(m.media_url);
                  const sharedPost = !isSticker && !isImage ? resolveSharedPostData(m) : null;
                  const cleanSharedNote = sharedPost
                    ? stripSharedPostUrlFromBody(m.body, sharedPost.message_id)
                    : "";
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: isMine ? "flex-end" : "flex-start"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-end", gap: "6px", maxWidth: "82%" }}>
                        {isMine && !m._optimistic && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(m.id)}
                            title="Delete message"
                            style={{
                              background: "none",
                              border: "none",
                              color: "#52525b",
                              cursor: "pointer",
                              padding: "4px",
                              opacity: 0.65
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                        {isSticker ? (
                          <div
                            style={{
                              fontSize: "58px",
                              lineHeight: 1.08,
                              padding: "2px 4px",
                              filter: "drop-shadow(0 3px 10px rgba(0,0,0,0.45))",
                              opacity: m._optimistic ? 0.72 : 1,
                              userSelect: "none"
                            }}
                          >
                            {m.body}
                          </div>
                        ) : sharedPost ? (
                          <div
                            onClick={() => {
                              window.dispatchEvent(
                                new CustomEvent("openSharedVideo", {
                                  detail: { message_id: sharedPost.message_id }
                                })
                              );
                            }}
                            style={{
                              width: "242px",
                              maxWidth: "100%",
                              borderRadius: isMine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                              backgroundColor: isMine ? "#0b3f36" : "#18181b",
                              border: "1px solid rgba(255, 255, 255, 0.11)",
                              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.48)",
                              overflow: "hidden",
                              cursor: "pointer",
                              opacity: m._optimistic ? 0.8 : 1
                            }}
                          >
                            {/* Instagram-style Creator Attribution Header */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                padding: "9px 11px",
                                backgroundColor: "rgba(255, 255, 255, 0.03)",
                                borderBottom: "1px solid rgba(255, 255, 255, 0.06)"
                              }}
                            >
                              {sharedPost.creator_username ? (
                                <img
                                  src={resolveAvatar(sharedPost.creator_avatar, sharedPost.creator_username)}
                                  onError={(e) => handleAvatarError(e, sharedPost.creator_username)}
                                  alt={sharedPost.creator_name || sharedPost.creator_username}
                                  style={{
                                    width: "24px",
                                    height: "24px",
                                    borderRadius: "50%",
                                    objectFit: "cover",
                                    backgroundColor: "#27272a",
                                    flexShrink: 0
                                  }}
                                />
                              ) : (
                                <div
                                  style={{
                                    width: "24px",
                                    height: "24px",
                                    borderRadius: "50%",
                                    backgroundColor: "#27272a",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    flexShrink: 0
                                  }}
                                >
                                  <Play size={11} fill="#e4e4e7" color="#e4e4e7" style={{ marginLeft: "1px" }} />
                                </div>
                              )}
                              <div style={{ minWidth: 0, flex: 1, display: "flex", alignItems: "center", gap: "4px" }}>
                                <span
                                  style={{
                                    fontSize: "12.5px",
                                    fontWeight: "700",
                                    color: "#f4f4f5",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis"
                                  }}
                                >
                                  {sharedPost.creator_name ||
                                    (sharedPost.creator_username ? `@${sharedPost.creator_username}` : "Shared Post")}
                                </span>
                                {sharedPost.creator_verified && (
                                  <TwitterVerifiedBadge size={12} style={{ flexShrink: 0 }} />
                                )}
                              </div>
                              {sharedPost.is_premium && (
                                <span
                                  style={{
                                    fontSize: "10px",
                                    fontWeight: "800",
                                    padding: "2px 6px",
                                    borderRadius: "6px",
                                    backgroundColor: "rgba(255, 255, 255, 0.12)",
                                    color: "#f4f4f5",
                                    flexShrink: 0
                                  }}
                                >
                                  VIP
                                </span>
                              )}
                            </div>

                            {/* Video Thumbnail Area */}
                            <div
                              style={{
                                position: "relative",
                                width: "100%",
                                aspectRatio: "4 / 4.4",
                                maxHeight: "265px",
                                backgroundColor: "#0f1014",
                                overflow: "hidden"
                              }}
                            >
                              <img
                                src={
                                  sharedPost.thumbnail_url ||
                                  `${APP_CONFIG.apiUrl}/og-thumb/${encodeURIComponent(sharedPost.message_id)}.jpg`
                                }
                                alt={sharedPost.caption || "Shared post"}
                                referrerPolicy="origin"
                                decoding="async"
                                loading="eager"
                                onError={(e) => {
                                  if (!e.currentTarget.dataset.fb) {
                                    e.currentTarget.dataset.fb = "1";
                                    e.currentTarget.src = `${APP_CONFIG.apiUrl}/og-thumb/${encodeURIComponent(sharedPost.message_id)}.jpg`;
                                  }
                                }}
                                style={{
                                  display: "block",
                                  width: "100%",
                                  height: "100%",
                                  objectFit: "cover"
                                }}
                              />

                              {/* Centered Frosted Play Badge */}
                              <div
                                style={{
                                  position: "absolute",
                                  inset: 0,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  background:
                                    "linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.06) 55%, rgba(0,0,0,0.74) 100%)"
                                }}
                              >
                                <div
                                  style={{
                                    width: "46px",
                                    height: "46px",
                                    borderRadius: "50%",
                                    backgroundColor: "rgba(9, 9, 11, 0.62)",
                                    backdropFilter: "blur(8px)",
                                    WebkitBackdropFilter: "blur(8px)",
                                    border: "1px solid rgba(255, 255, 255, 0.22)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.5)"
                                  }}
                                >
                                  <Play size={20} fill="#ffffff" color="#ffffff" style={{ marginLeft: "2px" }} />
                                </div>
                              </div>

                              {/* Bottom Caption Overlay on Thumbnail */}
                              {(sharedPost.caption || cleanSharedNote) && (
                                <div
                                  style={{
                                    position: "absolute",
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    padding: "10px 11px 9px 11px",
                                    fontSize: "12.5px",
                                    fontWeight: "600",
                                    lineHeight: "1.35",
                                    color: "#f4f4f5",
                                    display: "-webkit-box",
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: "vertical",
                                    overflow: "hidden",
                                    textShadow: "0 1px 4px rgba(0,0,0,0.85)"
                                  }}
                                >
                                  {sharedPost.caption || cleanSharedNote}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : isImage ? (
                          <div
                            style={{
                              position: "relative",
                              padding: "4px",
                              borderRadius: isMine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                              backgroundColor: isMine ? "#0d4f43" : "#202126",
                              border: isMine
                                ? "1px solid rgba(255, 255, 255, 0.06)"
                                : "1px solid rgba(255, 255, 255, 0.05)",
                              boxShadow: "0 2px 8px rgba(0, 0, 0, 0.38)",
                              opacity: m._optimistic && !m._uploading ? 0.78 : 1,
                              overflow: "hidden"
                            }}
                          >
                            <img
                              src={m.media_url}
                              alt="Attachment"
                              referrerPolicy="origin"
                              decoding="async"
                              loading="eager"
                              onClick={() => openLightbox(m.media_url)}
                              style={{
                                display: "block",
                                width: "100%",
                                maxWidth: "240px",
                                maxHeight: "300px",
                                borderRadius: "14px",
                                objectFit: "cover",
                                cursor: "pointer",
                                backgroundColor: "#111216"
                              }}
                            />
                            {m._uploading && (
                              <div
                                style={{
                                  position: "absolute",
                                  bottom: m.body ? "42px" : "12px",
                                  right: "12px",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "5px",
                                  padding: "4px 9px",
                                  borderRadius: "999px",
                                  backgroundColor: "rgba(9, 9, 11, 0.72)",
                                  backdropFilter: "blur(6px)",
                                  WebkitBackdropFilter: "blur(6px)",
                                  fontSize: "11px",
                                  fontWeight: "600",
                                  color: "#e4e4e7"
                                }}
                              >
                                <Loader2 size={11} className="animate-spin" color="#2dd4bf" />
                                <span>Sending</span>
                              </div>
                            )}
                            {m.body && (
                              <div
                                style={{
                                  padding: "7px 10px 5px 10px",
                                  color: "#f4f4f5",
                                  fontSize: "14px",
                                  lineHeight: "1.4",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word"
                                }}
                              >
                                {m.body}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            style={{
                              padding: "10px 14px",
                              borderRadius: isMine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                              backgroundColor: isMine ? "#0d4f43" : "#202126",
                              border: isMine
                                ? "1px solid rgba(255, 255, 255, 0.06)"
                                : "1px solid rgba(255, 255, 255, 0.05)",
                              color: "#f4f4f5",
                              fontSize: "14px",
                              lineHeight: "1.45",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                              boxShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
                              opacity: m._optimistic ? 0.78 : 1
                            }}
                          >
                            {m.body}
                          </div>
                        )}
                      </div>
                      <span style={{ fontSize: "10.5px", color: "#a1a1aa", marginTop: "3px", padding: "0 4px" }}>
                        {formatShortTime(m.created_at)}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* COMPOSER OR SUBSCRIPTION LOCK BAR (floats transparently over full-height wallpaper) */}
            {!loadingThread && !canMessage ? (
              <div
                style={{
                  padding: "10px 14px",
                  backgroundColor: "transparent",
                  paddingBottom: isDesktop ? "14px" : "calc(14px + env(safe-area-inset-bottom))"
                }}
              >
                <div
                  style={{
                    padding: "11px 14px",
                    borderRadius: "18px",
                    backgroundColor: "rgba(24, 24, 27, 0.9)",
                    backdropFilter: "blur(12px)",
                    WebkitBackdropFilter: "blur(12px)",
                    border: "1px solid rgba(255, 255, 255, 0.09)",
                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    <Lock size={16} color="#a1a1aa" style={{ flexShrink: 0 }} />
                    <span style={{ fontSize: "13px", color: "#d4d4d8" }}>
                      {requiresSub
                        ? `Subscribe to @${partner.username} to send messages`
                        : blockReason || "Messaging unavailable"}
                    </span>
                  </div>
                  {requiresSub && onOpenCreator && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenCreator(partner.username, { autoSubscribe: true });
                      }}
                      style={{
                        padding: "8px 16px",
                        borderRadius: "18px",
                        backgroundColor: "#e4e4e7",
                        color: "#09090b",
                        border: "none",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: "pointer",
                        flexShrink: 0
                      }}
                    >
                      Subscribe
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                style={{
                  backgroundColor: "transparent",
                  paddingBottom: isDesktop ? "12px" : "calc(12px + env(safe-area-inset-bottom))"
                }}
              >
                {/* STICKERS & REACTIONS TRAY */}
                {showStickerTray && (
                  <div
                    style={{
                      margin: "0 12px 8px 12px",
                      padding: "12px",
                      borderRadius: "20px",
                      backgroundColor: "rgba(24, 24, 27, 0.96)",
                      backdropFilter: "blur(16px)",
                      WebkitBackdropFilter: "blur(16px)",
                      border: "1px solid rgba(255, 255, 255, 0.09)",
                      boxShadow: "0 10px 32px rgba(0, 0, 0, 0.65)"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: "8px",
                        padding: "0 2px"
                      }}
                    >
                      <span style={{ fontSize: "12px", fontWeight: "700", color: "#a1a1aa", letterSpacing: "0.04em" }}>
                        STICKERS & REACTIONS
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowStickerTray(false)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#71717a",
                          cursor: "pointer",
                          padding: "2px"
                        }}
                        aria-label="Close stickers"
                      >
                        <X size={15} />
                      </button>
                    </div>

                    {/* Quick inline emojis (append to draft) */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "4px",
                        paddingBottom: "10px",
                        marginBottom: "10px",
                        borderBottom: "1px solid rgba(255, 255, 255, 0.08)"
                      }}
                    >
                      {DM_QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            setDraft((prev) => `${prev}${em}`);
                          }}
                          style={{
                            flex: 1,
                            height: "34px",
                            borderRadius: "10px",
                            border: "none",
                            backgroundColor: "rgba(255, 255, 255, 0.05)",
                            fontSize: "19px",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center"
                          }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>

                    {/* Big WhatsApp-style Sticker Grid (tap sends sticker immediately) */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(4, 1fr)",
                        gap: "8px",
                        maxHeight: "170px",
                        overflowY: "auto"
                      }}
                    >
                      {DM_STICKERS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleSendSticker(st)}
                          style={{
                            height: "52px",
                            borderRadius: "14px",
                            border: "none",
                            backgroundColor: "rgba(255, 255, 255, 0.04)",
                            fontSize: "30px",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center"
                          }}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* FAT WHATSAPP-STYLE COMPOSER CAPSULE + SEND CIRCLE */}
                <div
                  style={{
                    padding: "6px 12px 0 12px",
                    display: "flex",
                    alignItems: "flex-end",
                    gap: "8px"
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      minHeight: "52px",
                      borderRadius: "26px",
                      backgroundColor: "rgba(32, 33, 38, 0.94)",
                      backdropFilter: "blur(14px)",
                      WebkitBackdropFilter: "blur(14px)",
                      border: "1px solid rgba(255, 255, 255, 0.09)",
                      boxShadow: "0 4px 18px rgba(0, 0, 0, 0.42)",
                      display: "flex",
                      alignItems: "flex-end",
                      padding: "4px 6px",
                      gap: "2px",
                      boxSizing: "border-box"
                    }}
                  >
                    {/* Stickers / Emoji Toggle Icon Inside Left */}
                    <button
                      type="button"
                      onClick={() => setShowStickerTray((v) => !v)}
                      aria-label="Stickers and emojis"
                      style={{
                        width: "42px",
                        height: "42px",
                        borderRadius: "50%",
                        border: "none",
                        background: "none",
                        color: showStickerTray ? "#2dd4bf" : "#a1a1aa",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        flexShrink: 0,
                        touchAction: "manipulation"
                      }}
                    >
                      <Smile size={22} strokeWidth={2} />
                    </button>

                    {/* Fat Auto-Expanding Textarea */}
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        e.target.style.height = "auto";
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                      placeholder="Message"
                      style={{
                        flex: 1,
                        minHeight: "42px",
                        maxHeight: "120px",
                        backgroundColor: "transparent",
                        color: "#f4f4f5",
                        border: "none",
                        padding: "10px 4px",
                        fontSize: "15.5px",
                        outline: "none",
                        resize: "none",
                        lineHeight: "1.4",
                        fontFamily: "inherit",
                        boxSizing: "border-box"
                      }}
                    />

                    {/* Picture Picker Icon Inside Right */}
                    <button
                      type="button"
                      disabled={uploadingMedia || sending}
                      onClick={() => setShowMediaPicker(true)}
                      aria-label="Add picture"
                      title="Add picture"
                      style={{
                        width: "42px",
                        height: "42px",
                        borderRadius: "50%",
                        border: "none",
                        background: "none",
                        color: uploadingMedia ? "#2dd4bf" : "#a1a1aa",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: uploadingMedia ? "wait" : "pointer",
                        flexShrink: 0,
                        touchAction: "manipulation"
                      }}
                    >
                      {uploadingMedia ? (
                        <Loader2 size={20} className="animate-spin" color="#2dd4bf" />
                      ) : (
                        <ImagePlus size={21} strokeWidth={2} />
                      )}
                    </button>
                  </div>

                  {/* Matched Chunky Send Button */}
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!draft.trim() || sending}
                    style={{
                      width: "50px",
                      height: "50px",
                      borderRadius: "50%",
                      border: draft.trim() ? "none" : "1px solid rgba(255, 255, 255, 0.08)",
                      backgroundColor: draft.trim() ? "#e4e4e7" : "rgba(32, 33, 38, 0.94)",
                      backdropFilter: "blur(14px)",
                      WebkitBackdropFilter: "blur(14px)",
                      boxShadow: "0 4px 16px rgba(0, 0, 0, 0.42)",
                      color: draft.trim() ? "#09090b" : "#71717a",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: draft.trim() ? "pointer" : "default",
                      flexShrink: 0,
                      transition: "all 0.15s ease"
                    }}
                    aria-label="Send message"
                  >
                    <Send size={19} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* App-Native Picture Picker Sheet */}
      <MediaPickerSheet
        isOpen={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        mediaType="image"
        title="Send picture"
        subtitle="Choose a photo from your library, camera, or files"
        onSelectFile={handleImagePicked}
      />

      {/* Full-Screen Photo Preview Lightbox */}
      {lightboxImageUrl && (
        <div
          onClick={closeLightbox}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: (zIndex || 1000250) + 10,
            backgroundColor: "rgba(0, 0, 0, 0.92)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px"
          }}
        >
          <button
            type="button"
            onClick={closeLightbox}
            aria-label="Close image preview"
            style={{
              position: "absolute",
              top: "18px",
              right: "18px",
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              backgroundColor: "rgba(39, 39, 42, 0.88)",
              border: "none",
              color: "#f4f4f5",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <X size={20} />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Full view"
            referrerPolicy="origin"
            decoding="async"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: "100%",
              maxHeight: "88dvh",
              borderRadius: "14px",
              objectFit: "contain"
            }}
          />
        </div>
      )}
      <style>{`
        @keyframes dmBackdropFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes dmDesktopModalIn {
          from {
            opacity: 0;
            transform: scale(0.96) translate3d(0, 10px, 0);
          }
          to {
            opacity: 1;
            transform: scale(1) translate3d(0, 0, 0);
          }
        }
        @keyframes dmMobileModalIn {
          from {
            opacity: 0;
            transform: translate3d(0, 18px, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        @keyframes dmThreadSlideIn {
          from {
            opacity: 0;
            transform: translate3d(20px, 0, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        @keyframes dmInboxSlideIn {
          from {
            opacity: 0;
            transform: translate3d(-16px, 0, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
      `}</style>
    </div>
  );

  return createPortal(modalContent, document.body);
}
