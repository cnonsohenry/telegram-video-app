export const STARS_PER_USD = 100; // 100 Stars = $1 USD ($0.01 / Star)
export const TELEGRAM_XTR_PER_USD = 55;
export const MIN_STAR_DEPOSIT = 300; // $3 / ₦3,500 Starter Pack
export const MIN_CREATOR_SUB_STARS = 500;
export const MAX_CREATOR_SUB_STARS = 10000;

export const STAR_BUNDLES = [
  { id: "stars_300", stars: 300, price_usd: 3, price_ngn: 3500, label: "300 Stars", tag: "Starter" },
  { id: "stars_500", stars: 500, price_usd: 5, price_ngn: 6000, label: "500 Stars", tag: "Quick Pack" },
  { id: "stars_1000", stars: 1000, price_usd: 10, price_ngn: 12000, label: "1,000 Stars", tag: "Popular" },
  { id: "stars_2000", stars: 2000, price_usd: 20, price_ngn: 24000, label: "2,000 Stars", tag: "VIP Pack" },
  { id: "stars_5000", stars: 5000, price_usd: 50, price_ngn: 60000, label: "5,000 Stars", tag: "Pro" },
  { id: "stars_10000", stars: 10000, price_usd: 100, price_ngn: 120000, label: "10,000 Stars", tag: "Whale" },
];

export const VIP_STAR_PACKAGES = [
  { id: "1_month", label: "1 Month", stars: 1200, price_usd: 12, price_ngn: 14000, duration_days: 30, desc: "All 180+ VIP Creators" },
  { id: "2_months", label: "2 Months", stars: 2000, price_usd: 20, price_ngn: 24000, duration_days: 60, popular: true, desc: "Best Value · $10/mo" },
  { id: "1_year", label: "1 Year", stars: 7500, price_usd: 75, price_ngn: 90000, duration_days: 365, desc: "Save 48% · Full Year" },
  { id: "life_time", label: "LifeTime", stars: 18000, price_usd: 180, price_ngn: 215000, duration_days: 3650, desc: "One-Time Forever VIP" },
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

export const CREATOR_STAR_PRESETS = [500, 700, 1000, 1500, 2500];

export function getPremiumVideoUnlockStars(videoOrPrice) {
  const raw =
    typeof videoOrPrice === "object" && videoOrPrice !== null
      ? videoOrPrice.subscription_price
      : videoOrPrice;
  const price = Number(raw || 0);
  if (!Number.isFinite(price) || price <= 0) return 75;
  const starsPrice = price <= 100 ? price * STARS_PER_USD : price;
  if (starsPrice <= 500) return 50;   // <= $5 / mo -> $0.50/clip
  if (starsPrice <= 1000) return 75;  // $5.01 - $10 / mo -> $0.75/clip
  if (starsPrice <= 1500) return 100; // $10.01 - $15 / mo -> $1.00/clip
  return 150; // > $15 / mo -> $1.50/clip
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

export function buildExactPackForStars(starsNeeded, ngnPerUsd = 1200) {
  const need = Math.max(MIN_STAR_DEPOSIT, Math.ceil(Number(starsNeeded || 0)));
  const exactBundle = STAR_BUNDLES.find((b) => b.stars === need);
  if (exactBundle) return exactBundle;
  const priceUsd = Math.round((need / STARS_PER_USD) * 100) / 100;
  const vipMatch = VIP_STAR_PACKAGES.find((p) => p.stars === need);
  const priceNgn = vipMatch?.price_ngn || Math.round(priceUsd * (Number(ngnPerUsd) || 1200));
  return {
    id: `custom_${need}`,
    stars: need,
    price_usd: priceUsd,
    price_ngn: priceNgn,
    label: `${formatStars(need)} Stars`,
    tag: "Exact Amount"
  };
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

export function openPaywallModal() {
  window.dispatchEvent(new CustomEvent("openPaywall"));
}

export function openPremiumUnlockModal({ video, onUnlocked, onOpenCreator } = {}) {
  if (!video) return;
  window.dispatchEvent(
    new CustomEvent("openPremiumUnlock", {
      detail: { video, onUnlocked, onOpenCreator }
    })
  );
}
