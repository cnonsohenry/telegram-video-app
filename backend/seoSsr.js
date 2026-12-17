import axios from "axios";
import pool from "./db.js";
import { getPrivacyHtml, getTermsHtml, getAboutHtml } from "./legalTemplates.js";

export const BOT_UA_REGEX =
  /googlebot|bingbot|yandex|baiduspider|twitterbot|facebookexternalhit|rogerbot|linkedinbot|embedly|quora link preview|showyoubot|outbrain|pinterest\/0\.|pinterestbot|slackbot|vkshare|w3c_validator|whatsapp|telegrambot|applebot|exobot|discordbot|duckduckbot|petalbot|semrushbot|ahrefsbot/i;

export const SITEMAP_PAGE_SIZE = 5000;
const SITEMAP_TTL_MS = 60 * 60 * 1000; // 1 hour
const FEED_SSR_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CREATOR_SSR_TTL_MS = 2 * 60 * 1000; // 2 minutes
const MAX_CREATOR_SSR_CACHE = 400;

export const ROBOTS_TXT_CONTENT = `User-agent: *
Allow: /
Allow: /v/
Allow: /embed/
Allow: /explore
Allow: /og-thumb/
Allow: /avatars/
Allow: /avatar
Allow: /thumbnail
Allow: /api/videos
Allow: /api/video
Allow: /api/video/details
Allow: /api/creator/
Allow: /api/creators/
Allow: /api/community/
Allow: /api/group
Allow: /api/stories/active
Allow: /api/avatar
Allow: /api/thumbnail
Allow: /api/og-thumb/
Disallow: /api/auth/
Disallow: /api/admin/
Disallow: /api/payment/
Disallow: /api/crypto/
Disallow: /api/messages/
Disallow: /api/notifications/
Disallow: /api/interactions/
Disallow: /api/download
Disallow: /api/userbots/
Disallow: /api/stars/
Disallow: /api/analytics/
Disallow: /api/behavior/
Disallow: /api/report
Disallow: /api/search
Disallow: /status
Disallow: /admin
Disallow: /login
Disallow: /*?token=*
Disallow: /*?legal=*
Disallow: /*?search=*
Disallow: /*?q=*
Disallow: /*?_r=*
Disallow: /*?tab=profile*
Disallow: /*?admin=*

Sitemap: https://naijahomemade.com/sitemap.xml
`;

export const PUBLIC_CATEGORIES = {
  knacks: {
    label: "Knacks",
    title: "Naija Knacks Videos - Authentic Nigerian Homemade Clips | NaijaHomemade",
    description:
      "Stream authentic Naija knacks, verified Nigerian homemade videos, and trending creator uploads in HD on NaijaHomemade.",
    heading: "Naija Knacks — Trending Nigerian Homemade Videos",
    intro:
      "Browse the latest and most-watched Nigerian homemade knacks videos uploaded by verified creators across Africa.",
  },
  baddies: {
    label: "Baddies",
    title: "Exclusive Naija Baddies Videos & Creators | NaijaHomemade",
    description:
      "Watch verified Naija baddies, trending Nigerian models, and exclusive homemade clips updated daily on NaijaHomemade.",
    heading: "Naija Baddies — Featured Models & Homemade Clips",
    intro:
      "Explore verified Nigerian baddies, daily creator video drops, and top-rated African homemade clips.",
  },
  hotties: {
    label: "Hotties",
    title: "Trending Naija Hotties Videos | NaijaHomemade",
    description:
      "Watch trending Nigerian hotties videos, spicy amateur clips, and verified creators streaming daily on NaijaHomemade.",
    heading: "Naija Hotties — Trending Nigerian Creator Videos",
    intro:
      "Discover hot Nigerian homemade videos, amateur creator drops, and trending clips curated daily.",
  },
  amateurs: {
    label: "Amateurs",
    title: "Nigerian Amateur Homemade Videos | NaijaHomemade",
    description:
      "Watch real Nigerian amateur homemade videos, candid creator clips, and verified independent uploads on NaijaHomemade.",
    heading: "Naija Amateurs — Real Nigerian Homemade Clips",
    intro:
      "Stream authentic amateur homemade videos from independent Nigerian and African creators.",
  },
  college: {
    label: "College",
    title: "Naija College Videos & Young Adult Creators | NaijaHomemade",
    description:
      "Watch trending Naija college 18+ homemade videos and verified campus creator uploads on NaijaHomemade.",
    heading: "Naija College — 18+ Campus Creator Videos",
    intro:
      "Explore trending 18+ Nigerian college creator clips and verified homemade uploads.",
  },
  shots: {
    label: "Shots",
    title: "Naija Shots — Short Homemade Video Clips | NaijaHomemade",
    description:
      "Watch quick Naija shots, vertical short-form homemade clips, and rapid daily creator highlights on NaijaHomemade.",
    heading: "Naija Shots — Short-Form Homemade Clips",
    intro:
      "Enjoy bite-sized Nigerian homemade video clips and rapid creator reels.",
  },
  trends: {
    label: "Trends",
    title: "Latest Naija Trends & Viral Videos | NaijaHomemade",
    description:
      "Catch up on the latest viral Nigerian trends, top-viewed homemade clips, and trending creator uploads on NaijaHomemade.",
    heading: "Naija Trends — Most Popular Viral Videos",
    intro:
      "Stream the most-watched and fastest-rising Nigerian homemade videos across every category.",
  },
  community: {
    label: "Community",
    title: "NaijaHomemade Community Videos & Creator Uploads | NaijaHomemade",
    description:
      "Watch community-uploaded Nigerian homemade videos directly from verified independent creators on NaijaHomemade.",
    heading: "Community Uploads — Independent Creator Videos",
    intro:
      "Browse original community uploads posted directly by verified NaijaHomemade creators.",
  },
};

export const LEGAL_PAGE_META = {
  privacy: {
    canonicalPath: "/privacy",
    title: "Privacy Policy - NaijaHomemade",
    description:
      "Official Privacy Notice and data protection policies for NaijaHomemade.",
  },
  terms: {
    canonicalPath: "/terms",
    title: "Terms of Service - NaijaHomemade",
    description:
      "Official Terms of Service, 18+ eligibility, and user agreement for NaijaHomemade.",
  },
  about: {
    canonicalPath: "/about",
    title: "About Us - NaijaHomemade",
    description:
      "Learn about NaijaHomemade, the premier African video creator platform and streaming community.",
  },
  dmca: {
    canonicalPath: "/dmca",
    title: "DMCA & Copyright Takedown Policy - NaijaHomemade",
    description:
      "Submit DMCA copyright takedown notices and intellectual property removal requests on NaijaHomemade.",
  },
  2257: {
    canonicalPath: "/2257",
    title: "18 U.S.C. § 2257 Compliance Notice - NaijaHomemade",
    description:
      "Record-keeping compliance statement and 18+ performer verification policy for NaijaHomemade.",
  },
  contact: {
    canonicalPath: "/contact",
    title: "Contact & Support - NaijaHomemade",
    description:
      "Get in touch with NaijaHomemade support for creator verification, safety reports, or account inquiries.",
  },
  cookies: {
    canonicalPath: "/cookies",
    title: "Cookie Policy - NaijaHomemade",
    description:
      "Information on essential cookies, session storage, and privacy preferences used by NaijaHomemade.",
  },
};

export const DEFAULT_STATIC_SEO_PAGES = {
  home: {
    key: "home",
    group: "Core",
    path: "/",
    label: "Home Page",
    title: "Naija Homemade Videos - Trending Nigerian Creators & Clips | NaijaHomemade",
    description:
      "Watch trending Nigerian homemade videos for free on NaijaHomemade.com. Discover verified African creators, daily uploads, and exclusive clips in HD.",
    heading: "Naija Homemade Videos — African Creator Community & Video Platform",
    intro:
      "Stream authentic Nigerian homemade videos, discover verified African creators, and explore trending clips updated daily.",
    robots: "index, follow, max-image-preview:large, max-video-preview:-1",
  },
  explore: {
    key: "explore",
    group: "Core",
    path: "/explore",
    label: "Explore Page",
    title: "Explore Trending Nigerian Homemade Videos & Creators | NaijaHomemade",
    description:
      "Discover and stream trending Nigerian creators, verified models, and exclusive homemade videos on NaijaHomemade.",
    heading: "Explore Trending Nigerian Homemade Videos & Creators",
    intro: "Discover verified Nigerian creators, viral homemade clips, and daily community drops.",
    robots: "index, follow, max-image-preview:large, max-video-preview:-1",
  },
};

export function getAllDefaultSeoPages() {
  const list = [DEFAULT_STATIC_SEO_PAGES.home, DEFAULT_STATIC_SEO_PAGES.explore];
  for (const [k, meta] of Object.entries(PUBLIC_CATEGORIES)) {
    list.push({
      key: `cat:${k}`,
      group: "Category",
      path: `/?cat=${k}`,
      label: `Category: ${meta.label}`,
      title: meta.title,
      description: meta.description,
      heading: meta.heading,
      intro: meta.intro,
      robots: "index, follow, max-image-preview:large, max-video-preview:-1",
    });
  }
  for (const [k, meta] of Object.entries(LEGAL_PAGE_META)) {
    list.push({
      key: `legal:${k}`,
      group: "Legal & Info",
      path: meta.canonicalPath,
      label: meta.title.split(" - ")[0],
      title: meta.title,
      description: meta.description,
      heading: meta.title.split(" - ")[0],
      intro: meta.description,
      robots: "index, follow, max-image-preview:large, max-video-preview:-1",
    });
  }
  return list;
}

/* -------------------------------------------------------
   LIVE DB SEO META OVERRIDES (60s TTL cache)
------------------------------------------------------- */
let _seoOverridesTableReady = false;
let _seoOverridesCache = { map: {}, expires: 0 };

export async function ensureSeoOverridesTable() {
  if (_seoOverridesTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS seo_meta_overrides (
      page_key TEXT PRIMARY KEY,
      title TEXT,
      description TEXT,
      heading TEXT,
      intro TEXT,
      robots TEXT,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  _seoOverridesTableReady = true;
}

export async function loadSeoMetaOverrides(force = false) {
  if (!force && Date.now() < _seoOverridesCache.expires) {
    return _seoOverridesCache.map;
  }
  try {
    await ensureSeoOverridesTable();
    const { rows } = await pool.query(
      `SELECT page_key, title, description, heading, intro, robots, updated_by, updated_at FROM seo_meta_overrides`
    );
    const map = {};
    for (const r of rows) {
      map[r.page_key] = r;
    }
    _seoOverridesCache = { map, expires: Date.now() + 60_000 };
    return map;
  } catch {
    return _seoOverridesCache.map || {};
  }
}

export async function upsertSeoMetaOverride(pageKey, fields = {}, updatedBy = "admin") {
  await ensureSeoOverridesTable();
  const cleanKey = String(pageKey || "").trim();
  if (!cleanKey) throw new Error("page_key is required");
  const { rows } = await pool.query(
    `INSERT INTO seo_meta_overrides (page_key, title, description, heading, intro, robots, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (page_key) DO UPDATE SET
       title = EXCLUDED.title,
       description = EXCLUDED.description,
       heading = EXCLUDED.heading,
       intro = EXCLUDED.intro,
       robots = EXCLUDED.robots,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [
      cleanKey,
      fields.title ? String(fields.title).trim().slice(0, 160) : null,
      fields.description ? String(fields.description).trim().slice(0, 320) : null,
      fields.heading ? String(fields.heading).trim().slice(0, 180) : null,
      fields.intro ? String(fields.intro).trim().slice(0, 400) : null,
      fields.robots ? String(fields.robots).trim().slice(0, 120) : null,
      String(updatedBy || "admin").slice(0, 60),
    ]
  );
  _seoOverridesCache.expires = 0;
  return rows[0];
}

export async function deleteSeoMetaOverride(pageKey) {
  await ensureSeoOverridesTable();
  const cleanKey = String(pageKey || "").trim();
  await pool.query(`DELETE FROM seo_meta_overrides WHERE page_key = $1`, [cleanKey]);
  _seoOverridesCache.expires = 0;
  return { deleted: true, page_key: cleanKey };
}

/* -------------------------------------------------------
   LIGHTWEIGHT LIVE CRAWLER / BOT TELEMETRY (in-memory)
------------------------------------------------------- */
const _botStats = {
  started_at: new Date().toISOString(),
  total_hits: 0,
  by_bot: {},
  by_status: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 },
  by_route: { home: 0, explore: 0, category: 0, video: 0, creator: 0, sitemap: 0, robots: 0, media: 0, legal: 0, other: 0 },
  recent: [],
};

function _identifyBotFamily(ua = "") {
  const s = String(ua || "").toLowerCase();
  if (s.includes("googlebot")) return "Googlebot";
  if (s.includes("bingbot")) return "Bingbot";
  if (s.includes("yandex")) return "Yandex";
  if (s.includes("duckduckbot")) return "DuckDuckBot";
  if (s.includes("applebot")) return "Applebot";
  if (s.includes("telegrambot")) return "TelegramBot";
  if (s.includes("twitterbot")) return "Twitterbot";
  if (s.includes("facebookexternalhit")) return "Facebook";
  if (s.includes("whatsapp")) return "WhatsApp";
  if (s.includes("discordbot")) return "Discordbot";
  if (s.includes("ahrefsbot")) return "AhrefsBot";
  if (s.includes("semrushbot")) return "SemrushBot";
  if (s.includes("petalbot")) return "PetalBot";
  if (s.includes("baiduspider")) return "BaiduSpider";
  return "OtherBot";
}

function _classifySeoRoute(urlPath = "") {
  const p = String(urlPath || "/").split("?")[0].toLowerCase();
  const hasCat = String(urlPath || "").includes("cat=");
  if (p === "/robots.txt") return "robots";
  if (p === "/sitemap.xml" || p.startsWith("/sitemaps/")) return "sitemap";
  if (p.startsWith("/v/") || p.startsWith("/embed/")) return "video";
  if (p.startsWith("/@")) return "creator";
  if (p.startsWith("/og-thumb/") || p.startsWith("/api/og-thumb/") || p.startsWith("/avatars/") || p.startsWith("/api/avatar")) return "media";
  if (p === "/explore") return "explore";
  if (p === "/" && hasCat) return "category";
  if (p === "/") return "home";
  if (["/privacy", "/terms", "/about", "/dmca", "/2257", "/contact", "/cookies"].includes(p)) return "legal";
  return "other";
}

export function getBotTelemetrySnapshot() {
  return {
    started_at: _botStats.started_at,
    total_hits: _botStats.total_hits,
    by_bot: { ..._botStats.by_bot },
    by_status: { ..._botStats.by_status },
    by_route: { ..._botStats.by_route },
    recent: _botStats.recent.slice(0, 80),
  };
}

export function resetBotTelemetry() {
  _botStats.started_at = new Date().toISOString();
  _botStats.total_hits = 0;
  _botStats.by_bot = {};
  _botStats.by_status = { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 };
  _botStats.by_route = { home: 0, explore: 0, category: 0, video: 0, creator: 0, sitemap: 0, robots: 0, media: 0, legal: 0, other: 0 };
  _botStats.recent = [];
}

/* -------------------------------------------------------
   RUNTIME CACHE BRIDGE FOR ADMIN SEO COMMAND CENTER
------------------------------------------------------- */
let _seoCacheBridge = null;

export function getSeoCacheStats() {
  if (!_seoCacheBridge) {
    return { sitemap_entries: 0, feed_ssr_entries: 0, creator_ssr_entries: 0, override_entries: Object.keys(_seoOverridesCache.map || {}).length };
  }
  return {
    ..._seoCacheBridge.getStats(),
    override_entries: Object.keys(_seoOverridesCache.map || {}).length,
  };
}

export function clearSeoCaches(target = "all") {
  _seoOverridesCache.expires = 0;
  if (!_seoCacheBridge) return { cleared: 0, target };
  return _seoCacheBridge.clear(target);
}

export function normalizeLegalKey(pathname = "") {
  const p = String(pathname || "").toLowerCase().replace(/\/+$/, "");
  if (p === "/privacy" || p === "/privacy-policy") return "privacy";
  if (p === "/terms" || p === "/terms-of-service" || p === "/tos") return "terms";
  if (p === "/about") return "about";
  if (p === "/dmca") return "dmca";
  if (p === "/2257") return "2257";
  if (p === "/contact") return "contact";
  if (p === "/cookies") return "cookies";
  return null;
}

function getExtraLegalHtml(legalKey) {
  const wrap = (heading, paragraphs) => `
    <article style="line-height:1.75;color:#d6d3cc;font-size:15px;max-width:840px;margin:0 auto;padding:32px 16px;">
      <h1 style="font-size:28px;color:#f2efe9;margin:0 0 16px 0;font-weight:700;">${heading}</h1>
      ${paragraphs.map((p) => `<p style="margin:0 0 14px 0;">${p}</p>`).join("\n")}
      <p style="margin-top:24px;"><a href="/" style="color:#f43f5e;text-decoration:none;font-weight:600;">Return to NaijaHomemade Home</a> &middot; <a href="/privacy" style="color:#a1a1aa;text-decoration:none;">Privacy Policy</a> &middot; <a href="/terms" style="color:#a1a1aa;text-decoration:none;">Terms of Service</a></p>
    </article>`;

  if (legalKey === "dmca") {
    return wrap("DMCA &amp; Copyright Takedown Policy", [
      "NaijaHomemade respects the intellectual property rights of creators and copyright owners and responds expeditiously to valid Digital Millennium Copyright Act (DMCA) takedown notices.",
      "To request removal of allegedly infringing or non-consensual content, send the exact URL(s), proof of ownership or authorization, and your contact details to <strong>support@naijahomemade.com</strong>.",
      "Verified removal requests are processed promptly, and repeat infringers are permanently banned from the platform.",
    ]);
  }
  if (legalKey === "2257") {
    return wrap("18 U.S.C. &sect; 2257 Compliance Statement", [
      "All performers, models, and creators appearing on NaijaHomemade are strictly required to be at least 18 years of age at the time of content creation.",
      "Independent creators who monetize or publish adult media on NaijaHomemade complete identity and 18+ age verification before creator privileges are granted.",
      "Questions regarding compliance or content removal may be directed to <strong>support@naijahomemade.com</strong>.",
    ]);
  }
  if (legalKey === "contact") {
    return wrap("Contact NaijaHomemade Support", [
      "Need assistance with your account, creator verification, billing, safety reports, or copyright inquiries?",
      "Email our Trust &amp; Safety and Support team at <strong>support@naijahomemade.com</strong> and include your username or the relevant page URL for fastest handling.",
    ]);
  }
  if (legalKey === "cookies") {
    return wrap("Cookie &amp; Storage Policy", [
      "NaijaHomemade uses essential cookies and browser storage to maintain signed-in sessions, remember 18+ age confirmation, protect against abuse, and deliver smooth video playback.",
      "You can manage or clear site cookies at any time through your browser privacy settings.",
    ]);
  }
  return "";
}

export function getLegalSsrHtml(legalKey) {
  if (legalKey === "privacy") return getPrivacyHtml();
  if (legalKey === "terms") return getTermsHtml();
  if (legalKey === "about") return getAboutHtml();
  return getExtraLegalHtml(legalKey);
}

export function formatDurationHuman(seconds) {
  const secs = Math.round(Number(seconds || 0));
  if (!Number.isFinite(secs) || secs <= 0) return "";
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

export function formatDurationIso8601(seconds) {
  const secs = Math.round(Number(seconds || 0));
  if (!Number.isFinite(secs) || secs <= 0) return null;
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  let out = "PT";
  if (hrs > 0) out += `${hrs}H`;
  if (mins > 0) out += `${mins}M`;
  if (rem > 0 || out === "PT") out += `${rem}S`;
  return out;
}

function cleanSingleLine(text = "") {
  return String(text || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateAtWord(text = "", maxLen = 72) {
  const clean = cleanSingleLine(text);
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > Math.floor(maxLen * 0.55) ? cut.slice(0, lastSpace) : cut).trim() + "…";
}

function formatShortRef(messageId = "") {
  const str = String(messageId || "").replace(/[^a-zA-Z0-9]/g, "");
  return str.length > 6 ? `#${str.slice(-6)}` : `#${str || "clip"}`;
}

function formatCategoryLabel(category = "") {
  const raw = String(category || "").trim().toLowerCase();
  if (!raw) return "Homemade";
  if (PUBLIC_CATEGORIES[raw]) return PUBLIC_CATEGORIES[raw].label;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Generates guaranteed-unique SEO title, H1, and description for every video,
 * eliminating duplicate titles/descriptions across empty-caption or repeated-caption uploads.
 */
export function buildUniqueVideoMeta(video, appName = "NaijaHomemade") {
  const safeCategory = formatCategoryLabel(video.category);
  const rawCaption = cleanSingleLine(video.caption || "");
  const uploaderName = cleanSingleLine(video.uploader_name || "");
  const uploaderHandle = cleanSingleLine(video.uploader_handle || "").replace(/^@+/, "");
  const creatorLabel =
    uploaderName && uploaderName.toLowerCase() !== "member"
      ? uploaderName
      : uploaderHandle && uploaderHandle.toLowerCase() !== "creator"
        ? `@${uploaderHandle}`
        : "";
  const shortRef = formatShortRef(video.message_id || video.id);
  const durationText = formatDurationHuman(video.duration);
  const createdDate = video.created_at ? new Date(video.created_at) : null;
  const dateText =
    createdDate && !Number.isNaN(createdDate.getTime())
      ? createdDate.toLocaleDateString("en-US", { month: "short", year: "numeric" })
      : "";

  let h1Title;
  let pageTitle;
  if (rawCaption) {
    const captionCore = truncateAtWord(rawCaption, 68);
    const needsRef = rawCaption.length < 18 && !creatorLabel;
    h1Title = creatorLabel
      ? `${captionCore} — ${creatorLabel}`
      : needsRef
        ? `${captionCore} (${shortRef})`
        : captionCore;
    pageTitle = creatorLabel
      ? `${truncateAtWord(rawCaption, 54)} by ${creatorLabel} | Naija ${safeCategory} - ${appName}`
      : `${truncateAtWord(rawCaption, 62)}${needsRef ? ` (${shortRef})` : ""} | Naija ${safeCategory} - ${appName}`;
  } else {
    h1Title = creatorLabel
      ? `${creatorLabel} — Nigerian Homemade ${safeCategory} Video (${shortRef})`
      : `Nigerian Homemade ${safeCategory} Video (${shortRef})`;
    pageTitle = `${h1Title} | ${appName}`;
  }

  const rawSeoDesc = cleanSingleLine(video.seo_description || "");
  let finalDescription = "";
  if (rawSeoDesc && rawSeoDesc.length >= 45) {
    finalDescription = rawSeoDesc;
  } else {
    const pieces = [];
    if (rawCaption) {
      pieces.push(`Watch "${truncateAtWord(rawCaption, 110)}"`);
    } else {
      pieces.push(`Watch this exclusive Nigerian homemade ${safeCategory.toLowerCase()} video (${shortRef})`);
    }
    if (creatorLabel) pieces.push(`by ${creatorLabel}`);
    if (durationText) pieces.push(`(${durationText})`);
    if (dateText) pieces.push(`uploaded ${dateText}`);
    pieces.push(
      `on ${appName}. Stream HD African homemade ${safeCategory.toLowerCase()} clips and discover verified Nigerian creators.`
    );
    finalDescription = rawSeoDesc
      ? `${rawSeoDesc} ${pieces.join(" ")}`
      : pieces.join(" ");
  }

  return {
    safeCategory,
    categorySlug: String(video.category || "").trim().toLowerCase(),
    creatorLabel,
    uploaderHandle,
    shortRef,
    durationText,
    dateText,
    h1Title,
    pageTitle: pageTitle.slice(0, 120),
    finalDescription: finalDescription.slice(0, 320),
    sitemapTitle: pageTitle.slice(0, 100),
    sitemapDescription: finalDescription.slice(0, 2048),
  };
}

// Non-blocking background caption expansion queue (max 3 concurrent, never delays HTTP TTFB)
let expandInFlight = 0;
const expandAttempted = new Set();

export function queueBackgroundCaptionExpand(video) {
  if (!video || !video.message_id || video.seo_description) return;
  if (!process.env.PYTHON_SERVICE_URL) return;
  if (expandInFlight >= 3 || expandAttempted.has(video.message_id)) return;

  if (expandAttempted.size > 5000) {
    expandAttempted.clear();
  }
  expandAttempted.add(video.message_id);
  expandInFlight += 1;

  axios
    .post(
      `${process.env.PYTHON_SERVICE_URL}/api/expand-caption`,
      { caption: video.caption || "", category: video.category },
      { timeout: 5000 }
    )
    .then(async (expandRes) => {
      if (expandRes.data?.status === "success" && expandRes.data?.description) {
        await pool.query(
          `UPDATE videos SET seo_description = $1 WHERE message_id = $2 AND (seo_description IS NULL OR seo_description = '')`,
          [expandRes.data.description, video.message_id]
        );
      }
    })
    .catch(() => {
      // Silent best-effort background backfill; never impacts request status or latency
    })
    .finally(() => {
      expandInFlight = Math.max(0, expandInFlight - 1);
    });
}

export function resolveSameOriginAvatarUrl(creator, frontendUrl) {
  const base = (frontendUrl || "https://naijahomemade.com").replace(/\/+$/, "");
  if (
    Number(creator?.id) === 458 ||
    String(creator?.username || "").toLowerCase() === "naijaxxx"
  ) {
    return `${base}/api/avatar?user_id=-1004344719694&v=canonical_v1`;
  }
  const raw = String(creator?.avatar_url || "").trim();
  if (raw) {
    if (raw.includes("bucket.naijahomemade.com/avatars/")) {
      return raw.replace("https://bucket.naijahomemade.com/avatars/", `${base}/avatars/`);
    }
    if (raw.startsWith("/")) {
      return `${base}${raw}`;
    }
    if (raw.startsWith("https://naijahomemade.com/") || raw.startsWith("http://")) {
      return raw;
    }
  }
  const idParam = encodeURIComponent(creator?.username || creator?.id || "creator");
  return `${base}/api/avatar?user_id=${idParam}`;
}

export function injectSeoAndSsrBody(rawHtml, seoTags, ssrInnerHtml) {
  let html = rawHtml;
  if (seoTags) {
    html = html.replace("</head>", seoTags);
  }
  if (ssrInnerHtml) {
    // Strip the global fallback sr-only H1 so each SSR page has exactly ONE unique H1
    html = html.replace(
      /<!--\s*Accessible SEO Main Heading for Search Crawlers\s*-->\s*<h1[^>]*>[\s\S]*?<\/h1>/i,
      ""
    );
    const wrapped = `<div id="root"><main data-ssr="1" style="min-height:100dvh;background:#09090b;color:#e4e4e7;font-family:'Inter',-apple-system,BlinkMacSystemFont,sans-serif;padding:24px 16px 56px;"><div style="max-width:960px;margin:0 auto;">${ssrInnerHtml}</div></main></div>`;
    html = html.replace('<div id="root"></div>', wrapped);
  }
  return html;
}

export function buildNotFoundHtml({ statusCode = 404, title = "Page Not Found", message = "The page or video you are looking for is unavailable or has been removed.", escapeHtml }) {
  const esc = escapeHtml;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, follow">
  <title>${esc(title)} | NaijaHomemade</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#e4e4e7;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;padding:24px;text-align:center;}
    main{max-width:460px;background:#18181b;border:1px solid #27272a;border-radius:16px;padding:32px 24px;}
    h1{margin:0 0 12px;font-size:24px;color:#f4f4f5;}
    p{margin:0 0 22px;font-size:14px;line-height:1.6;color:#a1a1aa;}
    nav{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;}
    a{display:inline-block;padding:10px 18px;border-radius:10px;text-decoration:none;font-size:14px;font-weight:600;}
    .primary{background:#e4e4e7;color:#09090b;}
    .secondary{background:#27272a;color:#e4e4e7;}
  </style>
</head>
<body>
  <main>
    <h1>${statusCode} — ${esc(title)}</h1>
    <p>${esc(message)}</p>
    <nav>
      <a href="/" class="primary">Back to Home</a>
      <a href="/explore" class="secondary">Explore Trending</a>
    </nav>
  </main>
</body>
</html>`;
}

export function registerSeoAndSitemapRoutes({
  app,
  VIDEO_SAFE_SQL,
  getTemplate,
  stripDefaultSeoTags,
  buildSeoTags,
  getSeoThumbnailUrl,
  escapeHtml,
  escapeXml,
}) {
  const getFrontendUrl = () =>
    (process.env.FRONTEND_URL || "https://naijahomemade.com").replace(/\/+$/, "");
  const getAppName = () => process.env.APP_NAME || "NaijaHomemade";

  // Lightweight Crawler / Bot Telemetry Middleware (skips internal admin self-probes)
  app.use((req, res, next) => {
    const ua = req.headers["user-agent"] || "";
    if (!ua || req.headers["x-seo-self-probe"] === "1" || !BOT_UA_REGEX.test(ua)) {
      return next();
    }
    const started = Date.now();
    const bot = _identifyBotFamily(ua);
    const fullUrl = String(req.originalUrl || req.url || "/").slice(0, 220);
    const routeType = _classifySeoRoute(fullUrl);
    res.on("finish", () => {
      const code = res.statusCode || 200;
      const bucket = code >= 500 ? "5xx" : code >= 400 ? "4xx" : code >= 300 ? "3xx" : "2xx";
      _botStats.total_hits += 1;
      _botStats.by_bot[bot] = (_botStats.by_bot[bot] || 0) + 1;
      _botStats.by_status[bucket] = (_botStats.by_status[bucket] || 0) + 1;
      _botStats.by_route[routeType] = (_botStats.by_route[routeType] || 0) + 1;
      _botStats.recent.unshift({
        at: new Date().toISOString(),
        bot,
        path: fullUrl,
        route_type: routeType,
        status: code,
        latency_ms: Math.max(0, Date.now() - started),
      });
      if (_botStats.recent.length > 200) _botStats.recent.length = 200;
    });
    return next();
  });

  /* -------------------------------------------------------
     CACHED PUBLIC FEED & RELATED VIDEOS SNAPSHOTS (5m TTL)
  ------------------------------------------------------- */
  const feedSsrCache = new Map(); // key -> { data, expires }
  const feedSsrInFlight = new Map();

  async function getCachedFeedSnapshot(cacheKey, loader) {
    const cached = feedSsrCache.get(cacheKey);
    if (cached && Date.now() < cached.expires) {
      return cached.data;
    }
    if (feedSsrInFlight.has(cacheKey)) {
      return feedSsrInFlight.get(cacheKey);
    }
    const promise = (async () => {
      try {
        const data = await loader();
        feedSsrCache.set(cacheKey, { data, expires: Date.now() + FEED_SSR_TTL_MS });
        return data;
      } finally {
        feedSsrInFlight.delete(cacheKey);
      }
    })();
    feedSsrInFlight.set(cacheKey, promise);
    return promise;
  }

  async function loadPublicVideosForSsr(categoryKey = "home", limit = 24) {
    return getCachedFeedSnapshot(`videos:${categoryKey}:${limit}`, async () => {
      const catLower = String(categoryKey || "home").toLowerCase();
      let whereExtra = `AND LOWER(COALESCE(v.category, '')) != 'premium'`;
      let orderClause = `ORDER BY v.created_at DESC, v.id DESC`;
      const params = [limit];

      if (catLower === "trends" || catLower === "explore") {
        orderClause = `ORDER BY COALESCE(v.views, 0) DESC, v.created_at DESC`;
      } else if (catLower === "community") {
        whereExtra += ` AND v.is_community = TRUE`;
      } else if (catLower === "amateurs") {
        whereExtra += ` AND LOWER(COALESCE(v.category, '')) IN ('amateurs', 'amateur')`;
      } else if (catLower !== "home" && PUBLIC_CATEGORIES[catLower]) {
        whereExtra += ` AND LOWER(COALESCE(v.category, '')) = $2`;
        params.push(catLower);
      }

      const sql = `
        WITH picked AS (
          SELECT v.id, v.message_id, v.caption, v.category, v.views, v.duration, v.created_at, v.seo_description, v.uploader_id
          FROM videos v
          WHERE ${VIDEO_SAFE_SQL}
            ${whereExtra}
          ${orderClause}
          LIMIT $1
        )
        SELECT v.id, v.message_id, v.caption, v.category, v.views, v.duration, v.created_at, v.seo_description,
               COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.full_name, u.username, '') AS uploader_name,
               COALESCE(au_id.username, au_tg.username, u.username, '') AS uploader_handle
        FROM picked v
        LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
        LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
        LEFT JOIN users u ON v.uploader_id = u.user_id
        ${orderClause}
      `;
      const res = await pool.query(sql, params);
      return res.rows;
    });
  }

  async function loadFeaturedCreatorsForSsr(limit = 12) {
    return getCachedFeedSnapshot(`creators:featured:${limit}`, async () => {
      const res = await pool.query(
        `SELECT u.id, u.username, u.display_name, u.avatar_url, u.creator_category, u.is_verified
         FROM app_users u
         WHERE u.username IS NOT NULL
           AND TRIM(u.username) != ''
           AND COALESCE(u.is_banned, FALSE) = FALSE
           AND COALESCE(u.is_userbot, FALSE) = FALSE
           AND COALESCE(u.settings->>'private_profile', 'false') != 'true'
           AND (u.is_creator = TRUE OR u.is_managed = TRUE)
         ORDER BY u.is_verified DESC NULLS LAST, u.last_active_at DESC NULLS LAST, u.id ASC
         LIMIT $1`,
        [limit]
      );
      return res.rows;
    });
  }

  function renderVideoGridCardsHtml(videos, frontendUrl, appName) {
    if (!videos || !videos.length) return "";
    const items = videos
      .map((v, idx) => {
        const meta = buildUniqueVideoMeta(v, appName);
        const href = `/v/${encodeURIComponent(v.message_id)}`;
        const thumb = getSeoThumbnailUrl(v, frontendUrl);
        const loadingAttr = idx < 4 ? "eager" : "lazy";
        const creatorMarkup = meta.uploaderHandle
          ? `<a href="/@${encodeURIComponent(meta.uploaderHandle)}" style="color:#a1a1aa;text-decoration:none;font-size:12px;">@${escapeHtml(meta.uploaderHandle)}</a>`
          : `<span style="color:#a1a1aa;font-size:12px;">${escapeHtml(meta.safeCategory)}</span>`;
        return `<article style="background:#18181b;border:1px solid #27272a;border-radius:12px;overflow:hidden;">
          <a href="${href}" style="display:block;text-decoration:none;color:#f4f4f5;">
            <img src="${escapeHtml(thumb)}" alt="${escapeHtml(meta.h1Title)}" width="320" height="200" loading="${loadingAttr}" style="width:100%;height:180px;object-fit:cover;display:block;background:#09090b;" />
            <div style="padding:10px 12px 6px;">
              <h2 style="margin:0;font-size:14px;line-height:1.35;font-weight:600;color:#f4f4f5;">${escapeHtml(truncateAtWord(meta.h1Title, 78))}</h2>
            </div>
          </a>
          <div style="padding:0 12px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            ${creatorMarkup}
            <span style="color:#71717a;font-size:12px;">${Number(v.views || 0).toLocaleString()} views</span>
          </div>
        </article>`;
      })
      .join("\n");

    return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;">${items}</div>`;
  }

  function renderCategoryNavHtml(activeKey = "") {
    const links = [
      { key: "home", href: "/", label: "Home" },
      { key: "explore", href: "/explore", label: "Explore" },
      { key: "knacks", href: "/?cat=knacks", label: "Knacks" },
      { key: "baddies", href: "/?cat=baddies", label: "Baddies" },
      { key: "hotties", href: "/?cat=hotties", label: "Hotties" },
      { key: "amateurs", href: "/?cat=amateurs", label: "Amateurs" },
      { key: "trends", href: "/?cat=trends", label: "Trends" },
      { key: "college", href: "/?cat=college", label: "College" },
      { key: "shots", href: "/?cat=shots", label: "Shots" },
    ];
    return `<nav aria-label="Categories" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px;">
      ${links
        .map((l) => {
          const isActive = l.key === activeKey;
          return `<a href="${l.href}" style="padding:6px 12px;border-radius:999px;font-size:13px;font-weight:600;text-decoration:none;${
            isActive
              ? "background:#e4e4e7;color:#09090b;"
              : "background:#27272a;color:#e4e4e7;"
          }">${l.label}</a>`;
        })
        .join("")}
    </nav>`;
  }

  function renderCreatorsStripHtml(creators, frontendUrl) {
    if (!creators || !creators.length) return "";
    const pills = creators
      .map((c) => {
        const displayName = cleanSingleLine(c.display_name || c.username);
        const avatar = resolveSameOriginAvatarUrl(c, frontendUrl);
        return `<a href="/@${encodeURIComponent(c.username)}" style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:#18181b;border:1px solid #27272a;border-radius:999px;text-decoration:none;color:#f4f4f5;font-size:13px;">
          <img src="${escapeHtml(avatar)}" alt="${escapeHtml(displayName)}" width="28" height="28" loading="lazy" style="width:28px;height:28px;border-radius:50%;object-fit:cover;background:#27272a;" />
          <span>${escapeHtml(displayName)}</span>
        </a>`;
      })
      .join("");
    return `<section style="margin:0 0 24px;">
      <h2 style="font-size:16px;font-weight:700;margin:0 0 12px;color:#f4f4f5;">Verified Nigerian Creators</h2>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">${pills}</div>
    </section>`;
  }

  /* -------------------------------------------------------
     CREATOR PROFILE SSR HANDLER (/@:username & /?creator=)
  ------------------------------------------------------- */
  const creatorSsrCache = new Map(); // lowerUsername -> { data, expires }

  async function lookupCreatorSsrData(rawUsername) {
    const cleanHandle = String(rawUsername || "").trim().replace(/^@+/, "");
    if (!cleanHandle || cleanHandle.length > 120) return null;

    const cacheKey = cleanHandle.toLowerCase();
    const cached = creatorSsrCache.get(cacheKey);
    if (cached && Date.now() < cached.expires) {
      return cached.data;
    }

    const isNumeric = /^-?\d+$/.test(cleanHandle);
    let creatorRes = await pool.query(
      `SELECT id, username, display_name, avatar_url, creator_bio, creator_category,
              is_verified, is_creator, is_managed, is_banned, telegram_user_id, settings, created_at
       FROM app_users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`,
      [cleanHandle]
    );

    if (!creatorRes.rows.length && isNumeric) {
      creatorRes = await pool.query(
        `SELECT id, username, display_name, avatar_url, creator_bio, creator_category,
                is_verified, is_creator, is_managed, is_banned, telegram_user_id, settings, created_at
         FROM app_users
         WHERE id = $1::bigint OR telegram_user_id = $1::bigint
         LIMIT 1`,
        [cleanHandle]
      );
    }

    if (!creatorRes.rows.length) {
      creatorRes = await pool.query(
        `SELECT id, username, display_name, avatar_url, creator_bio, creator_category,
                is_verified, is_creator, is_managed, is_banned, telegram_user_id, settings, created_at
         FROM app_users
         WHERE LOWER(COALESCE(display_name, '')) = LOWER($1) OR source_channel = $1
         LIMIT 1`,
        [cleanHandle]
      );
    }

    if (!creatorRes.rows.length) {
      return null;
    }

    const creator = creatorRes.rows[0];
    if (creator.is_banned) {
      return { banned: true };
    }

    const uploaderIds = [Number(creator.id)];
    if (creator.telegram_user_id && Number(creator.telegram_user_id) !== Number(creator.id)) {
      uploaderIds.push(Number(creator.telegram_user_id));
    }

    const isPrivate =
      creator.settings &&
      (creator.settings.private_profile === true || creator.settings.private_profile === "true");

    const [videosRes, countRes, followersRes] = await Promise.all([
      isPrivate
        ? Promise.resolve({ rows: [] })
        : pool.query(
            `SELECT v.id, v.message_id, v.caption, v.category, v.views, v.duration, v.created_at, v.seo_description
             FROM videos v
             WHERE v.uploader_id = ANY($1::bigint[])
               AND ${VIDEO_SAFE_SQL}
               AND LOWER(COALESCE(v.category, '')) != 'premium'
             ORDER BY v.created_at DESC, v.id DESC
             LIMIT 24`,
            [uploaderIds]
          ),
      isPrivate
        ? Promise.resolve({ rows: [{ total: 0 }] })
        : pool.query(
            `SELECT COUNT(*)::int AS total
             FROM videos v
             WHERE v.uploader_id = ANY($1::bigint[])
               AND ${VIDEO_SAFE_SQL}
               AND LOWER(COALESCE(v.category, '')) != 'premium'`,
            [uploaderIds]
          ),
      pool
        .query(
          `SELECT COUNT(*)::int AS total
           FROM creator_follows
           WHERE creator_id = $1 OR ($2::bigint IS NOT NULL AND creator_id = $2::bigint)`,
          [creator.id, creator.telegram_user_id || null]
        )
        .catch(() => ({ rows: [{ total: 0 }] })),
    ]);

    const payload = {
      creator,
      isPrivate,
      publicVideoCount: Number(countRes.rows[0]?.total || 0),
      followerCount: Number(followersRes.rows[0]?.total || 0),
      videos: videosRes.rows.map((v) => ({
        ...v,
        uploader_name: creator.display_name || creator.username,
        uploader_handle: creator.username,
      })),
    };

    if (creatorSsrCache.size >= MAX_CREATOR_SSR_CACHE) {
      const oldestKey = creatorSsrCache.keys().next().value;
      if (oldestKey) creatorSsrCache.delete(oldestKey);
    }
    creatorSsrCache.set(cacheKey, { data: payload, expires: Date.now() + CREATOR_SSR_TTL_MS });
    return payload;
  }

  async function renderCreatorProfileSsr(req, res, rawUsername) {
    try {
      const frontendUrl = getFrontendUrl();
      const appName = getAppName();
      const data = await lookupCreatorSsrData(rawUsername);

      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");

      if (!data || data.banned) {
        res.setHeader("X-Robots-Tag", "noindex, follow");
        return res.status(404).send(
          buildNotFoundHtml({
            statusCode: 404,
            title: "Creator Not Found",
            message: "This creator profile does not exist or is no longer available.",
            escapeHtml,
          })
        );
      }

      const { creator, isPrivate, publicVideoCount, followerCount, videos } = data;
      const cleanHandle = creator.username || String(rawUsername).replace(/^@+/, "");
      const displayName = cleanSingleLine(creator.display_name || cleanHandle);
      const canonicalUrl = `${frontendUrl}/@${encodeURIComponent(cleanHandle)}`;
      const avatarUrl = resolveSameOriginAvatarUrl(creator, frontendUrl);
      const categoryLabel = cleanSingleLine(creator.creator_category || "Nigerian Creator");
      const rawBio = cleanSingleLine(creator.creator_bio || "");
      const description = (
        rawBio
          ? `${displayName} (@${cleanHandle}) on ${appName}: ${rawBio} Watch ${publicVideoCount} public videos and follow ${followerCount.toLocaleString()} fans.`
          : `Watch official Nigerian homemade videos by ${displayName} (@${cleanHandle}) on ${appName}. ${publicVideoCount} public videos and ${followerCount.toLocaleString()} followers in ${categoryLabel}.`
      ).slice(0, 300);
      const pageTitle = `${displayName} (@${cleanHandle}) — Nigerian Homemade Videos | ${appName}`;
      const robots = isPrivate
        ? "noindex, follow"
        : "index, follow, max-image-preview:large, max-video-preview:-1";

      const schema = {
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        url: canonicalUrl,
        name: pageTitle,
        description,
        mainEntity: {
          "@type": "Person",
          name: displayName,
          alternateName: `@${cleanHandle}`,
          url: canonicalUrl,
          image: avatarUrl,
          description: rawBio || description,
          interactionStatistic: {
            "@type": "InteractionCounter",
            interactionType: "https://schema.org/FollowAction",
            userInteractionCount: followerCount,
          },
        },
      };

      const seoTags = buildSeoTags({
        pageTitle,
        description,
        thumbUrl: avatarUrl,
        canonicalUrl,
        appName,
        schema,
        isVideo: false,
        robots,
      });

      const ssrInner = `
        ${renderCategoryNavHtml("")}
        <header style="display:flex;align-items:center;gap:16px;margin-bottom:24px;padding:20px;background:#18181b;border:1px solid #27272a;border-radius:16px;">
          <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}" width="84" height="84" style="width:84px;height:84px;border-radius:50%;object-fit:cover;background:#27272a;flex-shrink:0;" />
          <div>
            <h1 style="margin:0 0 6px;font-size:24px;line-height:1.25;color:#f4f4f5;">${escapeHtml(displayName)} <span style="color:#a1a1aa;font-weight:500;font-size:17px;">@${escapeHtml(cleanHandle)}</span></h1>
            <p style="margin:0 0 8px;color:#d4d4d8;font-size:14px;line-height:1.5;">${escapeHtml(rawBio || `Official ${categoryLabel} profile on ${appName}.`)}</p>
            <p style="margin:0;color:#a1a1aa;font-size:13px;">${followerCount.toLocaleString()} Followers &middot; ${publicVideoCount.toLocaleString()} Public Videos &middot; ${escapeHtml(categoryLabel)}</p>
          </div>
        </header>
        <section>
          <h2 style="font-size:17px;font-weight:700;margin:0 0 14px;color:#f4f4f5;">Latest Public Videos by ${escapeHtml(displayName)}</h2>
          ${
            videos.length
              ? renderVideoGridCardsHtml(videos, frontendUrl, appName)
              : `<p style="color:#a1a1aa;font-size:14px;">Explore more trending Nigerian creators and homemade clips on <a href="/explore" style="color:#f43f5e;">${escapeHtml(appName)} Explore</a>.</p>`
          }
        </section>`;

      const baseHtml = stripDefaultSeoTags(getTemplate());
      const finalHtml = injectSeoAndSsrBody(baseHtml, seoTags, ssrInner);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(finalHtml);
    } catch (err) {
      console.error("[CREATOR SSR ERROR]", err.message);
      res.setHeader("Retry-After", "60");
      return res.status(500).send(
        buildNotFoundHtml({
          statusCode: 500,
          title: "Temporary Server Error",
          message: "Unable to load this creator profile right now. Please try again shortly.",
          escapeHtml,
        })
      );
    }
  }

  /* -------------------------------------------------------
     VIDEO WATCH PAGE SSR (/v/:message_id)
  ------------------------------------------------------- */
  async function handleVideoWatchPage(req, res) {
    try {
      const cleanMsgId = String(req.params.message_id || "").trim();
      const frontendUrl = getFrontendUrl();
      const appName = getAppName();

      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");

      if (!cleanMsgId || cleanMsgId.length > 180) {
        res.setHeader("X-Robots-Tag", "noindex, follow");
        return res.status(404).send(
          buildNotFoundHtml({
            statusCode: 404,
            title: "Video Not Found",
            message: "This video link is invalid or no longer available.",
            escapeHtml,
          })
        );
      }

      const buildSelectSql = (whereClause) => `
        SELECT v.id, v.chat_id, v.message_id, v.media_group_id, v.caption, v.category,
               v.views, v.likes_count, v.comments_count, v.duration, v.created_at,
               v.seo_description, v.status, v.flags_count, v.cloudflare_id, v.uploader_id,
               COALESCE(au_id.username, au_tg.username, u.username, '') AS uploader_handle,
               COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.full_name, u.username, '') AS uploader_name,
               COALESCE(au_id.is_banned, au_tg.is_banned, FALSE) AS uploader_banned
        FROM videos v
        LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
        LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
        LEFT JOIN users u ON v.uploader_id = u.user_id
        WHERE ${whereClause}
        LIMIT 1
      `;

      let result = await pool.query(buildSelectSql("v.message_id = $1"), [cleanMsgId]);
      if (!result.rows.length && /^\d+$/.test(cleanMsgId)) {
        result = await pool.query(buildSelectSql("v.id = $1::bigint"), [cleanMsgId]);
      }

      if (!result.rows.length) {
        res.setHeader("X-Robots-Tag", "noindex, follow");
        return res.status(404).send(
          buildNotFoundHtml({
            statusCode: 404,
            title: "Video Not Found",
            message: "This video could not be found or has been removed.",
            escapeHtml,
          })
        );
      }

      const video = result.rows[0];

      // Deleted videos return 410 Gone; flagged/banned/unready return 404 Not Found
      if (video.status === "deleted") {
        res.setHeader("X-Robots-Tag", "noindex, follow");
        return res.status(410).send(
          buildNotFoundHtml({
            statusCode: 410,
            title: "Video Removed",
            message: "This video has been permanently removed by its creator or moderation.",
            escapeHtml,
          })
        );
      }

      const isUnavailable =
        (video.status && video.status !== "ready") ||
        video.status === "flagged" ||
        (video.flags_count != null && Number(video.flags_count) >= 5) ||
        video.uploader_banned === true;

      if (isUnavailable) {
        res.setHeader("X-Robots-Tag", "noindex, follow");
        return res.status(404).send(
          buildNotFoundHtml({
            statusCode: 404,
            title: "Video Unavailable",
            message: "This video is currently unavailable.",
            escapeHtml,
          })
        );
      }

      // Consolidate legacy numeric /v/<id> URLs onto canonical /v/<message_id>
      if (video.message_id && String(video.message_id) !== cleanMsgId) {
        return res.redirect(301, `/v/${encodeURIComponent(video.message_id)}`);
      }

      const isPremium = String(video.category || "").toLowerCase() === "premium";
      const robots = isPremium
        ? "noindex, follow"
        : "index, follow, max-image-preview:large, max-video-preview:-1";

      const meta = buildUniqueVideoMeta(video, appName);
      const thumbUrl = getSeoThumbnailUrl(video, frontendUrl);
      const canonicalUrl = `${frontendUrl}/v/${encodeURIComponent(video.message_id)}`;
      const embedUrl = `${frontendUrl}/embed/${encodeURIComponent(video.message_id)}`;

      // Trigger best-effort background caption expansion without slowing HTTP response
      if (!video.seo_description) {
        queueBackgroundCaptionExpand(video);
      }

      const isoDuration = formatDurationIso8601(video.duration);
      const authorObj = {
        "@type": "Person",
        name: meta.creatorLabel || "Creator",
      };
      if (meta.uploaderHandle) {
        authorObj.url = `${frontendUrl}/@${encodeURIComponent(meta.uploaderHandle)}`;
      }

      const schema = {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: meta.h1Title,
        description: meta.finalDescription,
        thumbnailUrl: [thumbUrl],
        uploadDate: new Date(video.created_at || Date.now()).toISOString(),
        isFamilyFriendly: "false",
        interactionStatistic: [
          {
            "@type": "InteractionCounter",
            interactionType: { "@type": "https://schema.org/WatchAction" },
            userInteractionCount: Number(video.views || 0),
          },
          {
            "@type": "InteractionCounter",
            interactionType: { "@type": "https://schema.org/LikeAction" },
            userInteractionCount: Number(video.likes_count || 0),
          },
        ],
        author: authorObj,
      };
      if (!isPremium) {
        schema.embedUrl = embedUrl;
      }
      if (isoDuration) {
        schema.duration = isoDuration;
      }

      const seoTags = buildSeoTags({
        pageTitle: meta.pageTitle,
        description: meta.finalDescription,
        thumbUrl,
        canonicalUrl,
        appName,
        schema,
        videoUrl: isPremium ? null : embedUrl,
        isVideo: !isPremium,
        robots,
      });

      // Related public videos from cached category snapshot (0ms DB overhead on warm cache)
      const relatedPoolKey = PUBLIC_CATEGORIES[meta.categorySlug] ? meta.categorySlug : "home";
      let relatedVideos = [];
      try {
        const poolRows = await loadPublicVideosForSsr(relatedPoolKey, 12);
        relatedVideos = poolRows
          .filter((r) => String(r.message_id) !== String(video.message_id))
          .slice(0, 8);
      } catch (_) {}

      const categoryHref = PUBLIC_CATEGORIES[meta.categorySlug]
        ? `/?cat=${encodeURIComponent(meta.categorySlug)}`
        : "/explore";

      const creatorLinkHtml = meta.uploaderHandle
        ? `<a href="/@${encodeURIComponent(meta.uploaderHandle)}" style="color:#f4f4f5;font-weight:600;text-decoration:none;">${escapeHtml(meta.creatorLabel || "@" + meta.uploaderHandle)}</a>`
        : `<span>${escapeHtml(meta.creatorLabel || "Verified Creator")}</span>`;

      const statsPieces = [
        `${Number(video.views || 0).toLocaleString()} views`,
        `${Number(video.likes_count || 0).toLocaleString()} likes`,
      ];
      if (meta.durationText) statsPieces.push(meta.durationText);
      if (meta.dateText) statsPieces.push(meta.dateText);

      const ssrInner = `
        <nav aria-label="Breadcrumb" style="font-size:13px;color:#a1a1aa;margin-bottom:16px;">
          <a href="/" style="color:#a1a1aa;text-decoration:none;">Home</a> &rsaquo;
          <a href="${categoryHref}" style="color:#a1a1aa;text-decoration:none;">${escapeHtml(meta.safeCategory)}</a> &rsaquo;
          <span style="color:#e4e4e7;">${escapeHtml(truncateAtWord(meta.h1Title, 48))}</span>
        </nav>
        <article style="background:#18181b;border:1px solid #27272a;border-radius:16px;overflow:hidden;margin-bottom:28px;">
          <figure style="margin:0;background:#09090b;">
            <img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(meta.h1Title)}" width="960" height="540" style="width:100%;max-height:460px;object-fit:contain;display:block;background:#000;" />
          </figure>
          <div style="padding:20px;">
            <h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;color:#f4f4f5;">${escapeHtml(meta.h1Title)}</h1>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:13px;color:#a1a1aa;margin-bottom:14px;">
              <span>By ${creatorLinkHtml}</span>
              <span>&middot;</span>
              <a href="${categoryHref}" style="color:#f43f5e;text-decoration:none;font-weight:600;">${escapeHtml(meta.safeCategory)}</a>
              <span>&middot;</span>
              <span>${escapeHtml(statsPieces.join(" · "))}</span>
            </div>
            <p style="margin:0;color:#d4d4d8;font-size:14px;line-height:1.65;">${escapeHtml(meta.finalDescription)}</p>
          </div>
        </article>
        ${
          relatedVideos.length
            ? `<section>
                <h2 style="font-size:17px;font-weight:700;margin:0 0 14px;color:#f4f4f5;">More ${escapeHtml(PUBLIC_CATEGORIES[meta.categorySlug]?.label || "Trending")} Homemade Videos</h2>
                ${renderVideoGridCardsHtml(relatedVideos, frontendUrl, appName)}
              </section>`
            : ""
        }`;

      const rawHtml = getTemplate();
      if (!/<\/head>/i.test(rawHtml)) {
        throw new Error("SEO injector: no </head> tag in build template");
      }

      const finalHtml = injectSeoAndSsrBody(stripDefaultSeoTags(rawHtml), seoTags, ssrInner);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(finalHtml);
    } catch (err) {
      console.error("[VIDEO SSR ERROR]", err.message);
      res.setHeader("Retry-After", "60");
      return res.status(500).send(
        buildNotFoundHtml({
          statusCode: 500,
          title: "Temporary Server Error",
          message: "Unable to load this video page right now. Please refresh shortly.",
          escapeHtml,
        })
      );
    }
  }

  /* -------------------------------------------------------
     ROOT, EXPLORE, CATEGORY & LEGAL SSR HANDLER
  ------------------------------------------------------- */
  async function handleLandingAndLegalSsr(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();

    const pathname = req.path.toLowerCase().replace(/\/+$/, "") || "/";
    const legalKey = normalizeLegalKey(pathname);
    const isRoot = pathname === "/";
    const isExplore = pathname === "/explore";

    if (!isRoot && !isExplore && !legalKey) {
      return next();
    }

    // Delegate /?creator=<username> cleanly to Creator Profile SSR (canonical -> /@username)
    if (isRoot && req.query.creator) {
      return renderCreatorProfileSsr(req, res, req.query.creator);
    }

    try {
      const frontendUrl = getFrontendUrl();
      const appName = getAppName();
      const overridesMap = await loadSeoMetaOverrides();
      const homeOv = overridesMap.home || {};
      let pageTitle =
        homeOv.title ||
        DEFAULT_STATIC_SEO_PAGES.home.title;
      let description =
        homeOv.description ||
        DEFAULT_STATIC_SEO_PAGES.home.description;
      let canonicalUrl = `${frontendUrl}/`;
      let robots = homeOv.robots || "index, follow, max-image-preview:large, max-video-preview:-1";
      let ssrInner = "";

      const hasNoisyQuery =
        req.query.search !== undefined ||
        req.query.q !== undefined ||
        req.query.token !== undefined ||
        req.query.legal !== undefined ||
        req.query._r !== undefined ||
        req.query.admin !== undefined ||
        (req.query.tab && String(req.query.tab).toLowerCase() === "profile");

      if (legalKey) {
        const lm = LEGAL_PAGE_META[legalKey];
        const lOv = overridesMap[`legal:${legalKey}`] || {};
        pageTitle = lOv.title || lm.title;
        description = lOv.description || lm.description;
        if (lOv.robots) robots = lOv.robots;
        canonicalUrl = `${frontendUrl}${lm.canonicalPath}`;
        ssrInner = getLegalSsrHtml(legalKey);
      } else {
        const tabParam = req.query.tab ? String(req.query.tab).toLowerCase() : "";
        const catParam = req.query.cat ? String(req.query.cat).toLowerCase().trim() : "";

        if (isExplore || tabParam === "explore") {
          const exOv = overridesMap.explore || {};
          pageTitle = exOv.title || DEFAULT_STATIC_SEO_PAGES.explore.title;
          description = exOv.description || DEFAULT_STATIC_SEO_PAGES.explore.description;
          if (exOv.robots) robots = exOv.robots;
          const exHeading = exOv.heading || DEFAULT_STATIC_SEO_PAGES.explore.heading;
          const exIntro = exOv.intro || DEFAULT_STATIC_SEO_PAGES.explore.intro;
          canonicalUrl = `${frontendUrl}/explore`;
          const [videos, creators] = await Promise.all([
            loadPublicVideosForSsr("explore", 24),
            loadFeaturedCreatorsForSsr(12),
          ]);
          ssrInner = `
            ${renderCategoryNavHtml("explore")}
            <header style="margin-bottom:20px;">
              <h1 style="margin:0 0 8px;font-size:26px;color:#f4f4f5;">${escapeHtml(exHeading)}</h1>
              <p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.55;">${escapeHtml(exIntro)}</p>
            </header>
            ${renderCreatorsStripHtml(creators, frontendUrl)}
            <section>
              <h2 style="font-size:17px;font-weight:700;margin:0 0 14px;color:#f4f4f5;">Trending Public Videos</h2>
              ${renderVideoGridCardsHtml(videos, frontendUrl, appName)}
            </section>`;
        } else if (catParam === "premium") {
          pageTitle = "VIP Premium Nigerian Creators & Videos | NaijaHomemade";
          description =
            "Access VIP premium content from verified Nigerian homemade creators and exclusive series on NaijaHomemade.";
          canonicalUrl = `${frontendUrl}/?cat=premium`;
          robots = "noindex, follow";
          const creators = await loadFeaturedCreatorsForSsr(12);
          ssrInner = `
            ${renderCategoryNavHtml("")}
            <header style="margin-bottom:20px;">
              <h1 style="margin:0 0 8px;font-size:26px;color:#f4f4f5;">VIP Premium Creators on ${escapeHtml(appName)}</h1>
              <p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.55;">Subscribe directly to verified Nigerian creators to unlock full-length exclusive videos.</p>
            </header>
            ${renderCreatorsStripHtml(creators, frontendUrl)}`;
        } else if (catParam && PUBLIC_CATEGORIES[catParam]) {
          const catMeta = PUBLIC_CATEGORIES[catParam];
          const cOv = overridesMap[`cat:${catParam}`] || {};
          pageTitle = cOv.title || catMeta.title;
          description = cOv.description || catMeta.description;
          if (cOv.robots) robots = cOv.robots;
          const catHeading = cOv.heading || catMeta.heading;
          const catIntro = cOv.intro || catMeta.intro;
          canonicalUrl = `${frontendUrl}/?cat=${encodeURIComponent(catParam)}`;
          const videos = await loadPublicVideosForSsr(catParam, 24);
          ssrInner = `
            ${renderCategoryNavHtml(catParam)}
            <header style="margin-bottom:20px;">
              <h1 style="margin:0 0 8px;font-size:26px;color:#f4f4f5;">${escapeHtml(catHeading)}</h1>
              <p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.55;">${escapeHtml(catIntro)}</p>
            </header>
            <section>
              ${renderVideoGridCardsHtml(videos, frontendUrl, appName)}
            </section>`;
        } else {
          if (catParam && !PUBLIC_CATEGORIES[catParam]) {
            robots = "noindex, follow";
          }
          const hHeading = homeOv.heading || DEFAULT_STATIC_SEO_PAGES.home.heading;
          const hIntro = homeOv.intro || DEFAULT_STATIC_SEO_PAGES.home.intro;
          const [videos, creators] = await Promise.all([
            loadPublicVideosForSsr("home", 24),
            loadFeaturedCreatorsForSsr(12),
          ]);
          ssrInner = `
            ${renderCategoryNavHtml("home")}
            <header style="margin-bottom:20px;">
              <h1 style="margin:0 0 8px;font-size:26px;color:#f4f4f5;">${escapeHtml(hHeading)}</h1>
              <p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.55;">${escapeHtml(hIntro)}</p>
            </header>
            ${renderCreatorsStripHtml(creators, frontendUrl)}
            <section>
              <h2 style="font-size:17px;font-weight:700;margin:0 0 14px;color:#f4f4f5;">Latest Nigerian Homemade Videos</h2>
              ${renderVideoGridCardsHtml(videos, frontendUrl, appName)}
            </section>`;
        }
      }

      if (hasNoisyQuery) {
        robots = "noindex, follow";
      }

      const schema = {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "WebSite",
            "@id": `${frontendUrl}/#website`,
            url: frontendUrl,
            name: appName,
            description,
            potentialAction: {
              "@type": "SearchAction",
              target: `${frontendUrl}/?search={search_term_string}`,
              "query-input": "required name=search_term_string",
            },
          },
          {
            "@type": "Organization",
            "@id": `${frontendUrl}/#organization`,
            name: appName,
            url: frontendUrl,
            logo: `${frontendUrl}/logo-512.png?v=3`,
          },
        ],
      };

      const seoTags = buildSeoTags({
        pageTitle,
        description,
        thumbUrl: `${frontendUrl}/logo-512.png?v=3`,
        canonicalUrl,
        appName,
        schema,
        isVideo: false,
        robots,
      });

      const rawHtml = getTemplate();
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.setHeader("Content-Type", "text/html; charset=utf-8");

      if (/<\/head>/i.test(rawHtml)) {
        const finalHtml = injectSeoAndSsrBody(stripDefaultSeoTags(rawHtml), seoTags, ssrInner);
        return res.send(finalHtml);
      }
      return res.send(rawHtml);
    } catch (err) {
      console.error("[LANDING SSR ERROR]", err.message);
      return next();
    }
  }

  /* -------------------------------------------------------
     SITEMAP INDEX & CHILD SITEMAPS (1h singleflight cache)
  ------------------------------------------------------- */
  const sitemapStore = new Map(); // key -> { xml, expires }
  const sitemapInFlight = new Map();

  async function getCachedSitemapXml(key, builder) {
    const cached = sitemapStore.get(key);
    if (cached && Date.now() < cached.expires) {
      return cached.xml;
    }
    if (sitemapInFlight.has(key)) {
      return sitemapInFlight.get(key);
    }
    const promise = (async () => {
      try {
        const xml = await builder();
        sitemapStore.set(key, { xml, expires: Date.now() + SITEMAP_TTL_MS });
        return xml;
      } finally {
        sitemapInFlight.delete(key);
      }
    })();
    sitemapInFlight.set(key, promise);
    return promise;
  }

  async function getIndexableVideoCount() {
    const cached = sitemapStore.get("__video_count__");
    if (cached && Date.now() < cached.expires) {
      return cached.xml;
    }
    if (sitemapInFlight.has("__video_count__")) {
      return sitemapInFlight.get("__video_count__");
    }
    const promise = (async () => {
      try {
        const res = await pool.query(`
          SELECT COUNT(DISTINCT CASE
            WHEN v.media_group_id IS NOT NULL AND v.media_group_id != '' AND v.media_group_id != 'none'
            THEN v.media_group_id
            ELSE v.message_id
          END)::int AS total
          FROM videos v
          WHERE ${VIDEO_SAFE_SQL}
            AND LOWER(COALESCE(v.category, '')) != 'premium'
        `);
        const total = Number(res.rows[0]?.total || 0);
        sitemapStore.set("__video_count__", { xml: total, expires: Date.now() + SITEMAP_TTL_MS });
        return total;
      } finally {
        sitemapInFlight.delete("__video_count__");
      }
    })();
    sitemapInFlight.set("__video_count__", promise);
    return promise;
  }

  // Register routes cleanly
  app.get("/v/:message_id", handleVideoWatchPage);
  app.get("/@:username", (req, res) => renderCreatorProfileSsr(req, res, req.params.username));

  app.get("/robots.txt", (req, res) => {
    res.type("text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(ROBOTS_TXT_CONTENT);
  });

  app.get("/sitemap.xml", async (req, res) => {
    try {
      const xml = await getCachedSitemapXml("index", async () => {
        const baseUrl = getFrontendUrl();
        const totalVideos = await getIndexableVideoCount();
        const totalVideoPages = Math.max(1, Math.ceil(totalVideos / SITEMAP_PAGE_SIZE));
        const nowIso = new Date().toISOString();

        let out = `<?xml version="1.0" encoding="UTF-8"?>\n`;
        out += `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
        out += `  <sitemap>\n    <loc>${escapeXml(`${baseUrl}/sitemaps/pages.xml`)}</loc>\n    <lastmod>${nowIso}</lastmod>\n  </sitemap>\n`;
        out += `  <sitemap>\n    <loc>${escapeXml(`${baseUrl}/sitemaps/creators.xml`)}</loc>\n    <lastmod>${nowIso}</lastmod>\n  </sitemap>\n`;
        for (let page = 1; page <= totalVideoPages; page += 1) {
          out += `  <sitemap>\n    <loc>${escapeXml(`${baseUrl}/sitemaps/videos-${page}.xml`)}</loc>\n    <lastmod>${nowIso}</lastmod>\n  </sitemap>\n`;
        }
        out += `</sitemapindex>\n`;
        return out;
      });
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(xml);
    } catch (err) {
      console.error("[SITEMAP INDEX ERROR]", err.message);
      return res.status(500).end();
    }
  });

  app.get("/sitemaps/pages.xml", async (req, res) => {
    try {
      const xml = await getCachedSitemapXml("pages", async () => {
        const baseUrl = getFrontendUrl();
        const pages = [
          { loc: `${baseUrl}/`, changefreq: "hourly", priority: "1.0" },
          { loc: `${baseUrl}/explore`, changefreq: "hourly", priority: "0.9" },
          { loc: `${baseUrl}/?cat=knacks`, changefreq: "daily", priority: "0.9" },
          { loc: `${baseUrl}/?cat=baddies`, changefreq: "daily", priority: "0.9" },
          { loc: `${baseUrl}/?cat=hotties`, changefreq: "daily", priority: "0.9" },
          { loc: `${baseUrl}/?cat=amateurs`, changefreq: "daily", priority: "0.8" },
          { loc: `${baseUrl}/?cat=trends`, changefreq: "daily", priority: "0.9" },
          { loc: `${baseUrl}/?cat=college`, changefreq: "daily", priority: "0.8" },
          { loc: `${baseUrl}/?cat=shots`, changefreq: "daily", priority: "0.8" },
          { loc: `${baseUrl}/about`, changefreq: "monthly", priority: "0.5" },
          { loc: `${baseUrl}/privacy`, changefreq: "monthly", priority: "0.4" },
          { loc: `${baseUrl}/terms`, changefreq: "monthly", priority: "0.4" },
        ];
        let out = `<?xml version="1.0" encoding="UTF-8"?>\n`;
        out += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
        for (const p of pages) {
          out += `  <url>\n    <loc>${escapeXml(p.loc)}</loc>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>\n`;
        }
        out += `</urlset>\n`;
        return out;
      });
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(xml);
    } catch (err) {
      console.error("[SITEMAP PAGES ERROR]", err.message);
      return res.status(500).end();
    }
  });

  app.get("/sitemaps/creators.xml", async (req, res) => {
    try {
      const xml = await getCachedSitemapXml("creators", async () => {
        const baseUrl = getFrontendUrl();
        const result = await pool.query(`
          SELECT u.username, COALESCE(u.last_active_at, u.created_at, NOW()) AS lastmod
          FROM app_users u
          WHERE u.username IS NOT NULL
            AND TRIM(u.username) != ''
            AND COALESCE(u.is_banned, FALSE) = FALSE
            AND COALESCE(u.is_userbot, FALSE) = FALSE
            AND COALESCE(u.settings->>'private_profile', 'false') != 'true'
            AND (u.is_creator = TRUE OR u.is_managed = TRUE)
          ORDER BY u.is_verified DESC NULLS LAST, u.last_active_at DESC NULLS LAST, u.id ASC
          LIMIT 10000
        `);

        let out = `<?xml version="1.0" encoding="UTF-8"?>\n`;
        out += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
        for (const c of result.rows) {
          const handle = encodeURIComponent(String(c.username).trim());
          const lastmod = new Date(c.lastmod || Date.now()).toISOString();
          out += `  <url>\n    <loc>${escapeXml(`${baseUrl}/@${handle}`)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
        }
        out += `</urlset>\n`;
        return out;
      });
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(xml);
    } catch (err) {
      console.error("[SITEMAP CREATORS ERROR]", err.message);
      return res.status(500).end();
    }
  });

  app.get("/sitemaps/videos-:page.xml", async (req, res) => {
    try {
      const pageNum = parseInt(req.params.page, 10);
      if (!Number.isInteger(pageNum) || pageNum < 1) {
        return res.status(404).end();
      }
      const totalVideos = await getIndexableVideoCount();
      const totalPages = Math.max(1, Math.ceil(totalVideos / SITEMAP_PAGE_SIZE));
      if (pageNum > totalPages) {
        return res.status(404).end();
      }

      const xml = await getCachedSitemapXml(`videos:${pageNum}`, async () => {
        const baseUrl = getFrontendUrl();
        const appName = getAppName();
        const offset = (pageNum - 1) * SITEMAP_PAGE_SIZE;

        const result = await pool.query(
          `WITH dedup AS (
             SELECT v.id, v.message_id, v.chat_id, v.cloudflare_id, v.caption, v.category,
                    v.views, v.duration, v.created_at, v.seo_description, v.uploader_id,
                    ROW_NUMBER() OVER (
                      PARTITION BY CASE
                        WHEN v.media_group_id IS NOT NULL AND v.media_group_id != '' AND v.media_group_id != 'none'
                        THEN v.media_group_id
                        ELSE v.message_id
                      END
                      ORDER BY v.created_at ASC, v.id ASC
                    ) AS grp_rn
             FROM videos v
             WHERE ${VIDEO_SAFE_SQL}
               AND LOWER(COALESCE(v.category, '')) != 'premium'
           ),
           page_rows AS (
             SELECT id, message_id, chat_id, cloudflare_id, caption, category,
                    views, duration, created_at, seo_description, uploader_id
             FROM dedup
             WHERE grp_rn = 1
             ORDER BY created_at DESC, id DESC
             LIMIT $1 OFFSET $2
           )
           SELECT v.id, v.message_id, v.chat_id, v.cloudflare_id, v.caption, v.category,
                  v.views, v.duration, v.created_at, v.seo_description,
                  COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.full_name, u.username, '') AS uploader_name,
                  COALESCE(au_id.username, au_tg.username, u.username, '') AS uploader_handle
           FROM page_rows v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           LEFT JOIN users u ON v.uploader_id = u.user_id
           ORDER BY v.created_at DESC, v.id DESC`,
          [SITEMAP_PAGE_SIZE, offset]
        );

        let out = `<?xml version="1.0" encoding="UTF-8"?>\n`;
        out += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n`;

        for (const video of result.rows) {
          const encodedId = encodeURIComponent(video.message_id);
          const thumbUrl = getSeoThumbnailUrl(video, baseUrl);
          const meta = buildUniqueVideoMeta(video, appName);
          const pubDate = new Date(video.created_at || Date.now()).toISOString();
          const viewCount = Math.max(0, parseInt(video.views, 10) || 0);
          const durationSecs = Math.round(Number(video.duration || 0));

          out += `  <url>\n`;
          out += `    <loc>${escapeXml(`${baseUrl}/v/${encodedId}`)}</loc>\n`;
          out += `    <lastmod>${pubDate}</lastmod>\n`;
          out += `    <priority>0.8</priority>\n`;
          out += `    <video:video>\n`;
          out += `      <video:thumbnail_loc>${escapeXml(thumbUrl)}</video:thumbnail_loc>\n`;
          out += `      <video:title>${escapeXml(meta.sitemapTitle)}</video:title>\n`;
          out += `      <video:description>${escapeXml(meta.sitemapDescription)}</video:description>\n`;
          // Use player_loc ONLY (same-origin /embed/:id returns 200; R2 bucket.naijahomemade.com returns 403 to Googlebot)
          out += `      <video:player_loc allow_embed="yes">${escapeXml(`${baseUrl}/embed/${encodedId}`)}</video:player_loc>\n`;
          if (durationSecs >= 1 && durationSecs <= 28800) {
            out += `      <video:duration>${durationSecs}</video:duration>\n`;
          }
          out += `      <video:view_count>${viewCount}</video:view_count>\n`;
          out += `      <video:publication_date>${pubDate}</video:publication_date>\n`;
          out += `      <video:family_friendly>no</video:family_friendly>\n`;
          out += `      <video:category>${escapeXml(meta.safeCategory)}</video:category>\n`;
          out += `    </video:video>\n`;
          out += `  </url>\n`;
        }

        out += `</urlset>\n`;
        return out;
      });

      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.send(xml);
    } catch (err) {
      console.error("[SITEMAP VIDEOS ERROR]", err.message);
      return res.status(500).end();
    }
  });

  _seoCacheBridge = {
    getStats: () => ({
      sitemap_entries: sitemapStore.size,
      sitemap_keys: Array.from(sitemapStore.keys()),
      feed_ssr_entries: feedSsrCache.size,
      creator_ssr_entries: creatorSsrCache.size,
    }),
    clear: (target = "all") => {
      let cleared = 0;
      if (target === "all" || target === "sitemaps") {
        cleared += sitemapStore.size;
        sitemapStore.clear();
      }
      if (target === "all" || target === "feed") {
        cleared += feedSsrCache.size;
        feedSsrCache.clear();
      }
      if (target === "all" || target === "creators") {
        cleared += creatorSsrCache.size;
        creatorSsrCache.clear();
      }
      return { cleared, target };
    },
  };

  return { handleLandingAndLegalSsr };
}
