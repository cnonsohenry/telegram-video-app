export const STARS_PER_USD = 100; // 100 Stars = $1 USD ($0.01 / Star)
export const MIN_STAR_DEPOSIT = 1000;
export const MIN_CREATOR_SUB_STARS = 500;
export const MAX_CREATOR_SUB_STARS = 10000;

export const STAR_BUNDLES = [
  { id: "stars_1000", stars: 1000, price_usd: 10, price_ngn: 15000, label: "1,000 Stars", tag: "Starter" },
  { id: "stars_2000", stars: 2000, price_usd: 20, price_ngn: 30000, label: "2,000 Stars", tag: "Popular" },
  { id: "stars_5000", stars: 5000, price_usd: 50, price_ngn: 75000, label: "5,000 Stars", tag: "VIP Pack" },
  { id: "stars_10000", stars: 10000, price_usd: 100, price_ngn: 150000, label: "10,000 Stars", tag: "Whale" },
];

export const VIP_STAR_PACKAGES = [
  { id: "1_month", label: "1 Month", stars: 1900, price_usd: 19, duration_days: 30, desc: "Billed via Stars" },
  { id: "2_months", label: "2 Months", stars: 2500, price_usd: 25, duration_days: 60, popular: true, desc: "Best Monthly Rate" },
  { id: "1_year", label: "1 Year", stars: 9500, price_usd: 95, duration_days: 365, desc: "Full Year VIP" },
  { id: "life_time", label: "LifeTime", stars: 25000, price_usd: 250, duration_days: 3650, desc: "Forever Access" },
];

export const GIFT_CATALOG = [
  { id: "rose", name: "Velvet Rose", emoji: "🌹", stars: 50, accent: "#fb7185", tier: "Signature" },
  { id: "flame", name: "Amber Torch", emoji: "🔥", stars: 100, accent: "#f59e0b", tier: "Signature" },
  { id: "kiss", name: "Rouge Seal", emoji: "💋", stars: 200, accent: "#f43f5e", tier: "Curated" },
  { id: "champagne", name: "Reserve Vintage", emoji: "🍾", stars: 500, accent: "#e5c16c", tier: "Curated" },
  { id: "perfume", name: "Atelier Parfum", emoji: "✨", stars: 1000, accent: "#c084fc", tier: "Maison" },
  { id: "bag", name: "Maison Tote", emoji: "👜", stars: 2000, accent: "#d4d4d8", tier: "Maison" },
  { id: "diamond", name: "Brilliant Cut", emoji: "💎", stars: 3000, accent: "#7dd3fc", tier: "Reserve" },
  { id: "crown", name: "Sovereign Crown", emoji: "👑", stars: 5000, accent: "#e5c16c", tier: "Reserve" },
];

export const CREATOR_STAR_PRESETS = [500, 1000, 1500, 2500, 3500];

export function getPremiumVideoUnlockStars(videoOrPrice) {
  const raw =
    typeof videoOrPrice === "object" && videoOrPrice !== null
      ? videoOrPrice.subscription_price
      : videoOrPrice;
  const price = Number(raw || 0);
  if (!Number.isFinite(price) || price <= 0) return 3;
  const starsPrice = price <= 100 ? price * STARS_PER_USD : price;
  if (starsPrice <= 1000) return 2; // <= $10 / mo
  if (starsPrice <= 2000) return 3; // $10.01 - $20 / mo
  if (starsPrice <= 3000) return 4; // $20.01 - $30 / mo
  return 5; // > $30 / mo
}

export function formatStars(value) {
  const num = Math.max(0, Math.round(Number(value || 0)));
  return num.toLocaleString();
}

export function starsToUsd(stars) {
  const num = Math.max(0, Number(stars || 0));
  const usd = num / STARS_PER_USD;
  return usd >= 10 && Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2).replace(/\.00$/, "")}`;
}

export function recommendBundleForShortfall(shortfallStars) {
  const need = Math.max(MIN_STAR_DEPOSIT, Math.ceil(Number(shortfallStars || 0)));
  return STAR_BUNDLES.find((b) => b.stars >= need) || STAR_BUNDLES[STAR_BUNDLES.length - 1];
}

export function parseGiftMessagePayload(msg) {
  if (!msg || msg.media_type !== "gift") return null;
  try {
    if (msg.media_url) {
      const parsed = typeof msg.media_url === "string" ? JSON.parse(msg.media_url) : msg.media_url;
      if (parsed && parsed.gift_id) return parsed;
    }
  } catch (_) {}
  return {
    gift_id: "rose",
    name: "Star Gift",
    emoji: "🎁",
    stars: 25,
    quantity: 1,
    accent: "#f59e0b",
    note: ""
  };
}

export function openStarStoreModal(detail = {}) {
  window.dispatchEvent(new CustomEvent("openStarStore", { detail }));
}

export function openPremiumUnlockModal({ video, onUnlocked, onOpenCreator } = {}) {
  if (!video) return;
  window.dispatchEvent(
    new CustomEvent("openPremiumUnlock", {
      detail: { video, onUnlocked, onOpenCreator }
    })
  );
}
