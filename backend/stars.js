import express from "express";
import axios from "axios";
import pool from "./db.js";
import { authenticateToken, requireEmailVerified } from "./auth.js";
import { createNotification } from "./notifications.js";
import { invalidateForYouCacheForViewer } from "./personalization.js";
import { sanitizeAiCaption, isAiRefusal } from "./sanitizer.js";
import { recordServerBehaviorEvent } from "./behaviorAnalytics.js";

export const STARS_PER_USD = 100; // 100 Stars = $1 USD ($0.01 per Star)
export const MIN_STAR_DEPOSIT = 1000;
export const MIN_STAR_DEPOSIT_USD = MIN_STAR_DEPOSIT / STARS_PER_USD;
export const MIN_CREATOR_SUB_STARS = 500;   // $5 minimum non-zero monthly VIP rate
export const MAX_CREATOR_SUB_STARS = 10000; // $100 maximum monthly VIP rate
export const STANDARD_CREATOR_TIERS = [
  { id: "entry", label: "Entry", stars: 500, price_usd: 5, ppv_stars: 2 },
  { id: "starter", label: "Starter", stars: 1000, price_usd: 10, ppv_stars: 2 },
  { id: "standard", label: "Standard", stars: 1500, price_usd: 15, ppv_stars: 3 },
  { id: "vip", label: "VIP", stars: 2500, price_usd: 25, ppv_stars: 4 },
  { id: "elite", label: "Elite", stars: 3500, price_usd: 35, ppv_stars: 5 },
];

/**
 * Shared monetization eligibility policy:
 * - Banned accounts can NEVER accept paid subscriptions or PPV unlocks.
 * - Admins and platform-managed creators are eligible.
 * - Independent web creators MUST have verified email + approved 18+ KYC (is_verified && kyc_status === 'verified').
 */
export function isCreatorMonetizationEligible(creator) {
  if (!creator) return false;
  if (creator.is_banned === true) return false;
  if (creator.role === "admin" || creator.is_managed === true) return true;
  return (
    Boolean(creator.is_creator) &&
    Boolean(creator.email_verified) &&
    Boolean(creator.is_verified) &&
    String(creator.kyc_status || "").toLowerCase() === "verified"
  );
}

/**
 * Validates a creator's monthly subscription_price in Stars.
 * Allows 0 (Free) or integers in [MIN_CREATOR_SUB_STARS, MAX_CREATOR_SUB_STARS].
 */
export function validateCreatorSubscriptionPrice(rawPrice) {
  const parsed = Math.round(Number(rawPrice || 0));
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, price: 0, error: "Invalid subscription price." };
  }
  if (parsed === 0) {
    return { ok: true, price: 0, error: null };
  }
  if (parsed < MIN_CREATOR_SUB_STARS || parsed > MAX_CREATOR_SUB_STARS) {
    return {
      ok: false,
      price: parsed,
      error: `Monthly VIP rate must be 0 (Free) or between ${MIN_CREATOR_SUB_STARS.toLocaleString()} Stars ($${MIN_CREATOR_SUB_STARS / STARS_PER_USD}) and ${MAX_CREATOR_SUB_STARS.toLocaleString()} Stars ($${MAX_CREATOR_SUB_STARS / STARS_PER_USD}).`
    };
  }
  return { ok: true, price: parsed, error: null };
}

export const STAR_BUNDLES = [
  { id: "stars_1000", stars: 1000, price_usd: 10, price_ngn: 15000, label: "1,000 Stars", tag: "Starter", bonus_stars: 0 },
  { id: "stars_2000", stars: 2000, price_usd: 20, price_ngn: 30000, label: "2,000 Stars", tag: "Popular", bonus_stars: 0 },
  { id: "stars_5000", stars: 5000, price_usd: 50, price_ngn: 75000, label: "5,000 Stars", tag: "VIP Pack", bonus_stars: 0 },
  { id: "stars_10000", stars: 10000, price_usd: 100, price_ngn: 150000, label: "10,000 Stars", tag: "Whale", bonus_stars: 0 }
];

export const VIP_STAR_PACKAGES = [
  { id: "1_month", label: "1 Month", duration_days: 30, stars: 1900, price_usd: 19 },
  { id: "2_months", label: "2 Months", duration_days: 60, stars: 2500, price_usd: 25 },
  { id: "1_year", label: "1 Year", duration_days: 365, stars: 9500, price_usd: 95 },
  { id: "life_time", label: "LifeTime", duration_days: 3650, stars: 25000, price_usd: 250 }
];

export const GIFT_CATALOG = [
  { id: "rose", name: "Velvet Rose", emoji: "🌹", stars: 50, accent: "#fb7185", tier: "Signature" },
  { id: "flame", name: "Amber Torch", emoji: "🔥", stars: 100, accent: "#f59e0b", tier: "Signature" },
  { id: "kiss", name: "Rouge Seal", emoji: "💋", stars: 200, accent: "#f43f5e", tier: "Curated" },
  { id: "champagne", name: "Reserve Vintage", emoji: "🍾", stars: 500, accent: "#e5c16c", tier: "Curated" },
  { id: "perfume", name: "Atelier Parfum", emoji: "✨", stars: 1000, accent: "#c084fc", tier: "Maison" },
  { id: "bag", name: "Maison Tote", emoji: "👜", stars: 2000, accent: "#d4d4d8", tier: "Maison" },
  { id: "diamond", name: "Brilliant Cut", emoji: "💎", stars: 3000, accent: "#7dd3fc", tier: "Reserve" },
  { id: "crown", name: "Sovereign Crown", emoji: "👑", stars: 5000, accent: "#e5c16c", tier: "Reserve" }
];

/**
 * Computes single-video Star unlock cost (2, 3, 4, or 5 Stars) from a creator's
 * monthly VIP package price (normalized to 100 Stars = $1).
 */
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

export function findStarBundleByAmountOrId({ bundle_id, stars_amount, amount_usd }) {
  if (bundle_id) {
    const found = STAR_BUNDLES.find((b) => b.id === bundle_id);
    if (found) return found;
  }
  const s = Number(stars_amount || 0);
  if (Number.isInteger(s) && s >= MIN_STAR_DEPOSIT && s <= 200000) {
    const exact = STAR_BUNDLES.find((b) => b.stars === s);
    if (exact) return exact;
    return {
      id: `custom_${s}`,
      stars: s,
      price_usd: Math.round((s / STARS_PER_USD) * 100) / 100,
      label: `${s.toLocaleString()} Stars`,
      tag: "Custom",
      bonus_stars: 0
    };
  }
  const usd = Number(amount_usd || 0);
  if (Number.isFinite(usd) && usd >= MIN_STAR_DEPOSIT_USD && usd <= 2000) {
    const stars = Math.round(usd * STARS_PER_USD);
    if (stars < MIN_STAR_DEPOSIT) return null;
    return {
      id: `usd_${usd}`,
      stars,
      price_usd: usd,
      label: `${stars.toLocaleString()} Stars`,
      tag: null,
      bonus_stars: 0
    };
  }
  return null;
}

export async function ensureStarsSchemaAndMigration(db = pool) {
  await db.query(`
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS stars_balance INTEGER DEFAULT 0;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS earned_stars INTEGER DEFAULT 0;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS stars_migrated BOOLEAN DEFAULT FALSE;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS stars_rate_v2_migrated BOOLEAN DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS system_migrations (
      key TEXT PRIMARY KEY,
      applied_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS star_ledger (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      counterparty_id BIGINT,
      tx_type VARCHAR(40) NOT NULL,
      stars_delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      usd_equivalent NUMERIC DEFAULT 0,
      reference_id TEXT,
      title TEXT NOT NULL,
      metadata JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_star_ledger_user_created ON star_ledger(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS premium_video_unlocks (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL,
      media_group_id TEXT,
      creator_id BIGINT,
      stars_paid INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(user_id, message_id)
    );
    ALTER TABLE premium_video_unlocks ADD COLUMN IF NOT EXISTS media_group_id TEXT;
    CREATE INDEX IF NOT EXISTS idx_premium_video_unlocks_user_msg
      ON premium_video_unlocks(user_id, message_id);
    CREATE INDEX IF NOT EXISTS idx_premium_video_unlocks_user_group
      ON premium_video_unlocks(user_id, media_group_id)
      WHERE media_group_id IS NOT NULL AND media_group_id != 'none';

    ALTER TABLE creator_subscriptions ADD COLUMN IF NOT EXISTS stars_paid INTEGER DEFAULT 0;

    ALTER TABLE creator_tips ADD COLUMN IF NOT EXISTS gift_id VARCHAR(40) DEFAULT 'rose';
    ALTER TABLE creator_tips ADD COLUMN IF NOT EXISTS gift_name VARCHAR(80) DEFAULT 'Gift';
    ALTER TABLE creator_tips ADD COLUMN IF NOT EXISTS gift_emoji VARCHAR(16) DEFAULT '🎁';
    ALTER TABLE creator_tips ADD COLUMN IF NOT EXISTS stars_amount INTEGER DEFAULT 0;
    ALTER TABLE creator_tips ADD COLUMN IF NOT EXISTS usd_value NUMERIC DEFAULT 0;
    ALTER TABLE creator_tips ADD COLUMN IF NOT EXISTS quantity INTEGER DEFAULT 1;
  `);

  // One-time idempotent conversion of legacy USD subscription_price -> Stars (100 Stars = $1)
  await db.query(`
    UPDATE app_users
    SET subscription_price = CASE
          WHEN subscription_price > 0 AND subscription_price <= 100 THEN ROUND(subscription_price * ${STARS_PER_USD})
          ELSE COALESCE(subscription_price, 0)
        END,
        stars_migrated = TRUE,
        stars_rate_v2_migrated = TRUE
    WHERE COALESCE(stars_migrated, FALSE) = FALSE;
  `);

  // One-time idempotent v2 rate conversion (50 Stars/$1 -> 100 Stars/$1) for already-migrated accounts
  await db.query(`
    UPDATE app_users
    SET subscription_price = CASE
          WHEN COALESCE(subscription_price, 0) > 0 THEN ROUND(subscription_price * 2)
          ELSE 0
        END,
        stars_balance = ROUND(COALESCE(stars_balance, 0) * 2),
        earned_stars = ROUND(COALESCE(earned_stars, 0) * 2),
        stars_rate_v2_migrated = TRUE
    WHERE COALESCE(stars_migrated, FALSE) = TRUE
      AND COALESCE(stars_rate_v2_migrated, FALSE) = FALSE;
  `);

  // Backfill historical tips & subscriptions into Stars (at 100 Stars = $1) once
  const v2Backfill = await db.query(
    `INSERT INTO system_migrations (key) VALUES ('stars_rate_100_v2')
     ON CONFLICT (key) DO NOTHING
     RETURNING key`
  );
  if (v2Backfill.rows.length > 0) {
    await db.query(`
      UPDATE creator_tips
      SET stars_amount = ROUND(COALESCE(NULLIF(usd_value, 0), amount) * ${STARS_PER_USD}),
          usd_value = COALESCE(NULLIF(usd_value, 0), amount)
      WHERE COALESCE(amount, 0) > 0 AND COALESCE(usd_value, 0) <= 1000;

      UPDATE creator_subscriptions
      SET stars_paid = ROUND(amount_paid * ${STARS_PER_USD})
      WHERE COALESCE(amount_paid, 0) > 0;
    `);
  }

  // Ensure any unflagged historical tips/subs still get populated cleanly
  await db.query(`
    UPDATE creator_tips
    SET stars_amount = ROUND(amount * ${STARS_PER_USD}),
        usd_value = amount,
        gift_id = COALESCE(NULLIF(gift_id, ''), 'rose'),
        gift_name = CASE WHEN COALESCE(gift_name, '') IN ('', 'Gift') THEN 'Legacy Fan Gift ⭐' ELSE gift_name END,
        gift_emoji = COALESCE(NULLIF(gift_emoji, ''), '⭐')
    WHERE COALESCE(stars_amount, 0) = 0 AND COALESCE(amount, 0) > 0;

    UPDATE creator_subscriptions
    SET stars_paid = ROUND(amount_paid * ${STARS_PER_USD})
    WHERE COALESCE(stars_paid, 0) = 0 AND COALESCE(amount_paid, 0) > 0;
  `);
}

export async function creditUserStars(
  client,
  {
    userId,
    stars,
    txType = "topup_crypto",
    title = "Purchased Stars",
    counterpartyId = null,
    referenceId = null,
    usdEquivalent = 0,
    countAsEarned = false,
    metadata = {}
  }
) {
  const starInt = Math.round(Number(stars || 0));
  if (!userId || !Number.isFinite(starInt) || starInt <= 0) {
    throw new Error("Invalid Star credit amount");
  }

  const rowRes = await client.query(
    `SELECT id, COALESCE(stars_balance, 0) AS stars_balance, COALESCE(earned_stars, 0) AS earned_stars
     FROM app_users
     WHERE id = $1
     FOR UPDATE`,
    [userId]
  );
  if (rowRes.rows.length === 0) {
    throw new Error("Recipient account not found");
  }

  const currentBal = Number(rowRes.rows[0].stars_balance || 0);
  const newBalance = currentBal + starInt;
  const currentEarned = Number(rowRes.rows[0].earned_stars || 0);
  const newEarned = countAsEarned ? currentEarned + starInt : currentEarned;

  await client.query(
    `UPDATE app_users
     SET stars_balance = $1,
         earned_stars = $2
     WHERE id = $3`,
    [newBalance, newEarned, userId]
  );

  await client.query(
    `INSERT INTO star_ledger (
       user_id, counterparty_id, tx_type, stars_delta, balance_after,
       usd_equivalent, reference_id, title, metadata
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      userId,
      counterpartyId || null,
      txType,
      starInt,
      newBalance,
      usdEquivalent || Number((starInt / STARS_PER_USD).toFixed(2)),
      referenceId ? String(referenceId) : null,
      title,
      JSON.stringify(metadata || {})
    ]
  );

  return { balance_after: newBalance, earned_after: newEarned };
}

export async function spendStarsAtomic(
  client,
  {
    userId,
    stars,
    txType,
    title,
    counterpartyId = null,
    referenceId = null,
    metadata = {}
  }
) {
  const starCost = Math.round(Number(stars || 0));
  if (!userId || !Number.isFinite(starCost) || starCost <= 0) {
    throw new Error("Invalid Star spend amount");
  }

  const rowRes = await client.query(
    `SELECT id, COALESCE(stars_balance, 0) AS stars_balance
     FROM app_users
     WHERE id = $1
     FOR UPDATE`,
    [userId]
  );
  if (rowRes.rows.length === 0) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  const currentBal = Number(rowRes.rows[0].stars_balance || 0);
  if (currentBal < starCost) {
    const err = new Error(`Insufficient Stars balance. You have ${currentBal.toLocaleString()} ⭐, need ${starCost.toLocaleString()} ⭐.`);
    err.statusCode = 402;
    err.code = "INSUFFICIENT_STARS";
    err.current_balance = currentBal;
    err.required_stars = starCost;
    err.shortfall = starCost - currentBal;
    throw err;
  }

  const newBalance = currentBal - starCost;
  await client.query(`UPDATE app_users SET stars_balance = $1 WHERE id = $2`, [newBalance, userId]);

  await client.query(
    `INSERT INTO star_ledger (
       user_id, counterparty_id, tx_type, stars_delta, balance_after,
       usd_equivalent, reference_id, title, metadata
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      userId,
      counterpartyId || null,
      txType,
      -starCost,
      newBalance,
      Number((starCost / STARS_PER_USD).toFixed(2)),
      referenceId ? String(referenceId) : null,
      title,
      JSON.stringify(metadata || {})
    ]
  );

  return { balance_after: newBalance };
}

async function resolveCreatorTarget(db, identifier) {
  const clean = String(identifier || "").replace(/^@+/, "").trim();
  if (!clean) return null;
  const isNum = /^\d+$/.test(clean);
  const res = await db.query(
    `SELECT id, username, display_name, avatar_url, COALESCE(subscription_price, 0)::int AS subscription_price,
            telegram_user_id, role,
            COALESCE(is_creator, FALSE) AS is_creator,
            COALESCE(is_managed, FALSE) AS is_managed,
            COALESCE(is_verified, FALSE) AS is_verified,
            COALESCE(email_verified, FALSE) AS email_verified,
            COALESCE(kyc_status, 'none') AS kyc_status,
            COALESCE(is_banned, FALSE) AS is_banned
     FROM app_users
     WHERE LOWER(username) = LOWER($1) OR ($2::BOOLEAN AND id = $3::BIGINT)
     LIMIT 1`,
    [clean, isNum, isNum ? clean : 0]
  );
  return res.rows[0] || null;
}

async function resolveDefaultVideoPlaybackUrl(video) {
  if (!video) return null;
  if (video.cloudflare_id && video.cloudflare_id !== "none") {
    if (video.cloudflare_id.startsWith("r2:")) {
      const r2Key = video.cloudflare_id.replace("r2:", "");
      const publicDomain = process.env.R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com";
      return `${publicDomain}/${r2Key}`;
    }
    const cleanId = video.cloudflare_id.split("?")[0];
    return `https://videodelivery.net/${cleanId}/manifest/video.m3u8`;
  }
  return null;
}

export function createStarsRouter({ resolveVideoPlaybackUrl } = {}) {
  const router = express.Router();

  router.get("/catalog", (_req, res) => {
    res.json({
      success: true,
      stars_per_usd: STARS_PER_USD,
      min_deposit_stars: MIN_STAR_DEPOSIT,
      min_deposit_usd: MIN_STAR_DEPOSIT_USD,
      bundles: STAR_BUNDLES,
      vip_packages: VIP_STAR_PACKAGES,
      gifts: GIFT_CATALOG
    });
  });

  router.get("/wallet", authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const [userRes, ledgerRes] = await Promise.all([
        pool.query(
          `SELECT id, username, COALESCE(stars_balance, 0)::int AS stars_balance,
                  COALESCE(earned_stars, 0)::int AS earned_stars, is_premium, is_creator
           FROM app_users WHERE id = $1 LIMIT 1`,
          [userId]
        ),
        pool.query(
          `SELECT sl.id, sl.tx_type, sl.stars_delta, sl.balance_after, sl.usd_equivalent,
                  sl.reference_id, sl.title, sl.metadata, sl.created_at,
                  u.username AS counterparty_username, u.display_name AS counterparty_display_name
           FROM star_ledger sl
           LEFT JOIN app_users u ON u.id = sl.counterparty_id
           WHERE sl.user_id = $1
           ORDER BY sl.created_at DESC, sl.id DESC
           LIMIT 50`,
          [userId]
        )
      ]);

      if (userRes.rows.length === 0) {
        return res.status(404).json({ error: "Account not found" });
      }

      const w = userRes.rows[0];
      return res.json({
        success: true,
        stars_per_usd: STARS_PER_USD,
        stars_balance: Number(w.stars_balance || 0),
        earned_stars: Number(w.earned_stars || 0),
        ledger: ledgerRes.rows,
        wallet: w,
        history: ledgerRes.rows
      });
    } catch (err) {
      console.error("[STARS WALLET ERROR]", err);
      return res.status(500).json({ error: "Failed to load Star wallet" });
    }
  });

  // Spend Stars for Platform VIP Pass (1 Month / 2 Months / 1 Year / LifeTime)
  router.post("/spend/platform-vip", authenticateToken, requireEmailVerified, async (req, res) => {
    const userId = req.user.id;
    const packageId = String(req.body?.package_id || "").trim();
    const pkg = VIP_STAR_PACKAGES.find((p) => p.id === packageId);
    if (!pkg) {
      return res.status(400).json({ error: "Invalid VIP package selected" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const spendRes = await spendStarsAtomic(client, {
        userId,
        stars: pkg.stars,
        txType: "platform_vip",
        title: `VIP Access Pass (${pkg.label})`,
        referenceId: pkg.id,
        metadata: { package_id: pkg.id, duration_days: pkg.duration_days }
      });

      await client.query(`UPDATE app_users SET is_premium = TRUE WHERE id = $1`, [userId]);

      const mainCreator = await client.query(
        "SELECT id FROM app_users WHERE id = 458 OR LOWER(username) = 'naijaxxx' LIMIT 1"
      );
      if (mainCreator.rows.length > 0) {
        await client.query(
          `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
           VALUES ($1, $2, $3, $4, 'active', NOW() + ($5 || ' days')::INTERVAL)
           ON CONFLICT (subscriber_id, creator_id) DO UPDATE
           SET status = 'active',
               amount_paid = $3,
               stars_paid = $4,
               expires_at = GREATEST(COALESCE(creator_subscriptions.expires_at, NOW()), NOW()) + ($5 || ' days')::INTERVAL`,
          [userId, mainCreator.rows[0].id, pkg.price_usd, pkg.stars, String(pkg.duration_days)]
        );
      }

      await client.query(
        `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, metadata)
         VALUES ($1, 'STARS', $2, 'APPROVED', 'premium', $3::jsonb)`,
        [userId, pkg.price_usd, JSON.stringify({ paid_via: "stars", stars: pkg.stars, package_id: pkg.id })]
      );

      await client.query("COMMIT");
      invalidateForYouCacheForViewer({ userId });

      recordServerBehaviorEvent(pool, {
        req,
        userId,
        eventType: "checkout_complete",
        targetType: "plan",
        targetId: pkg.id,
        category: "stars",
        valueNum: pkg.price_usd,
        metadata: { stars: pkg.stars, label: pkg.label }
      });

      return res.json({
        success: true,
        stars_balance: spendRes.balance_after,
        package: pkg,
        message: `VIP Access (${pkg.label}) unlocked with ${pkg.stars.toLocaleString()} ⭐!`
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "INSUFFICIENT_STARS") {
        return res.status(402).json({
          success: false,
          code: err.code,
          error: err.message,
          current_balance: err.current_balance,
          required_stars: err.required_stars,
          shortfall: err.shortfall
        });
      }
      console.error("[SPEND PLATFORM VIP STARS ERROR]", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to unlock VIP Pass" });
    } finally {
      client.release();
    }
  });

  // Spend Stars for Creator VIP Monthly Subscription
  router.post("/spend/creator-sub", authenticateToken, requireEmailVerified, async (req, res) => {
    const subscriberId = req.user.id;
    const creatorUsername = req.body?.creator_username;
    if (!creatorUsername) {
      return res.status(400).json({ error: "Missing creator_username" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const target = await resolveCreatorTarget(client, creatorUsername);
      if (!target) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Creator not found" });
      }
      if (Number(target.id) === Number(subscriberId)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "You cannot subscribe to yourself" });
      }
      if (target.is_banned) {
        await client.query("ROLLBACK");
        return res.status(403).json({ error: "This creator account is currently suspended." });
      }

      const starPrice = Math.max(0, Math.round(Number(target.subscription_price || 0)));
      if (starPrice > 0 && !isCreatorMonetizationEligible(target)) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          error: "This creator has not completed 18+ identity verification to accept paid VIP subscriptions.",
          code: "CREATOR_NOT_MONETIZATION_ELIGIBLE"
        });
      }
      const usdValue = Number((starPrice / STARS_PER_USD).toFixed(2));
      let newFanBalance = null;

      if (starPrice > 0) {
        const spendRes = await spendStarsAtomic(client, {
          userId: subscriberId,
          stars: starPrice,
          txType: "creator_sub",
          title: `VIP Subscription to @${target.username}`,
          counterpartyId: target.id,
          referenceId: target.username,
          metadata: { creator_id: target.id, creator_username: target.username, duration_days: 30 }
        });
        newFanBalance = spendRes.balance_after;

        const fanRow = await client.query("SELECT username FROM app_users WHERE id = $1 LIMIT 1", [subscriberId]);
        const fanHandle = fanRow.rows[0]?.username || "member";
        await creditUserStars(client, {
          userId: target.id,
          stars: starPrice,
          txType: "sub_earned",
          title: `VIP Subscriber @${fanHandle}`,
          counterpartyId: subscriberId,
          usdEquivalent: usdValue,
          countAsEarned: true,
          metadata: { subscriber_id: subscriberId, subscriber_username: fanHandle }
        });
      } else {
        const bRes = await client.query("SELECT COALESCE(stars_balance, 0)::int AS stars_balance FROM app_users WHERE id = $1", [subscriberId]);
        newFanBalance = Number(bRes.rows[0]?.stars_balance || 0);
      }

      await client.query(
        `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
         VALUES ($1, $2, $3, $4, 'active', NOW() + INTERVAL '30 days')
         ON CONFLICT (subscriber_id, creator_id) DO UPDATE
         SET status = 'active',
             amount_paid = $3,
             stars_paid = $4,
             expires_at = GREATEST(COALESCE(creator_subscriptions.expires_at, NOW()), NOW()) + INTERVAL '30 days'`,
        [subscriberId, target.id, usdValue, starPrice]
      );

      await client.query(
        `INSERT INTO creator_follows (follower_id, creator_id) VALUES ($1, $2) ON CONFLICT (follower_id, creator_id) DO NOTHING`,
        [subscriberId, target.id]
      );

      if (starPrice > 0) {
        await client.query(
          `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, creator_id, metadata)
           VALUES ($1, 'STARS', $2, 'APPROVED', 'creator_sub', $3, $4::jsonb)`,
          [subscriberId, usdValue, target.id, JSON.stringify({ paid_via: "stars", stars: starPrice, creator_username: target.username })]
        );
      }

      const subCountRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM creator_subscriptions
         WHERE creator_id = $1 AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW())`,
        [target.id]
      );
      const fanMetaRes = await client.query(
        "SELECT username, COALESCE(display_name, username) AS display_name FROM app_users WHERE id = $1 LIMIT 1",
        [subscriberId]
      );

      await client.query("COMMIT");
      invalidateForYouCacheForViewer({ userId: subscriberId });

      const fanName = fanMetaRes.rows[0]?.display_name || fanMetaRes.rows[0]?.username || "A fan";
      const fanHandle = fanMetaRes.rows[0]?.username || null;
      createNotification(pool, {
        userId: target.id,
        actorId: subscriberId,
        type: "subscribe",
        title: `${fanName} unlocked VIP (${starPrice.toLocaleString()} Stars)`,
        body: fanHandle ? `@${fanHandle} joined your VIP membership` : "New VIP subscriber",
        entityId: fanHandle || String(subscriberId),
        creatorUsername: fanHandle
      });

      recordServerBehaviorEvent(pool, {
        req,
        userId: subscriberId,
        eventType: "subscription_created",
        targetType: "creator",
        targetId: String(target.id),
        category: "stars",
        valueNum: starPrice,
        metadata: { creator_username: target.username, stars: starPrice }
      });

      return res.json({
        success: true,
        subscribed: true,
        stars_balance: newFanBalance,
        stars_spent: starPrice,
        subscribers_count: Number(subCountRes.rows[0]?.cnt || 0),
        message: `Subscribed to @${target.username} for ${starPrice.toLocaleString()} Stars.`
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "INSUFFICIENT_STARS") {
        return res.status(402).json({
          success: false,
          code: err.code,
          error: err.message,
          current_balance: err.current_balance,
          required_stars: err.required_stars,
          shortfall: err.shortfall
        });
      }
      console.error("[SPEND CREATOR SUB STARS ERROR]", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to subscribe with Stars" });
    } finally {
      client.release();
    }
  });

  // Spend Stars to send a collectible Gift to a Creator (replaces Legacy Tips)
  router.post("/spend/gift", authenticateToken, requireEmailVerified, async (req, res) => {
    const senderId = req.user.id;
    const creatorUsername = req.body?.creator_username;
    const giftId = String(req.body?.gift_id || "rose").trim();
    const quantity = Math.min(20, Math.max(1, parseInt(req.body?.quantity, 10) || 1));
    let rawNote = req.body?.message ? sanitizeAiCaption(String(req.body.message).trim()) : "";
    if (rawNote && isAiRefusal(rawNote)) rawNote = "";
    const giftNote = rawNote.slice(0, 220);

    const gift = GIFT_CATALOG.find((g) => g.id === giftId);
    if (!gift) {
      return res.status(400).json({ error: "Invalid gift selected" });
    }
    if (!creatorUsername) {
      return res.status(400).json({ error: "Missing creator_username" });
    }

    const totalStars = gift.stars * quantity;
    const usdValue = Number((totalStars / STARS_PER_USD).toFixed(2));

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const target = await resolveCreatorTarget(client, creatorUsername);
      if (!target) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Creator not found" });
      }
      if (Number(target.id) === Number(senderId)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "You cannot send a gift to yourself" });
      }

      const spendRes = await spendStarsAtomic(client, {
        userId: senderId,
        stars: totalStars,
        txType: "gift_sent",
        title: `Sent ${quantity > 1 ? `${quantity}x ` : ""}${gift.name} to @${target.username}`,
        counterpartyId: target.id,
        referenceId: gift.id,
        metadata: { gift_id: gift.id, gift_name: gift.name, gift_emoji: gift.emoji, quantity, note: giftNote }
      });

      const senderRow = await client.query(
        "SELECT username, COALESCE(display_name, username) AS display_name FROM app_users WHERE id = $1 LIMIT 1",
        [senderId]
      );
      const senderHandle = senderRow.rows[0]?.username || "fan";
      const senderDisplayName = senderRow.rows[0]?.display_name || senderHandle;

      await creditUserStars(client, {
        userId: target.id,
        stars: totalStars,
        txType: "gift_received",
        title: `Received ${quantity > 1 ? `${quantity}x ` : ""}${gift.name} from @${senderHandle}`,
        counterpartyId: senderId,
        usdEquivalent: usdValue,
        countAsEarned: true,
        metadata: { gift_id: gift.id, gift_name: gift.name, gift_emoji: gift.emoji, quantity, sender_username: senderHandle }
      });

      const giftIns = await client.query(
        `INSERT INTO creator_tips (sender_id, creator_id, amount, stars_amount, usd_value, gift_id, gift_name, gift_emoji, quantity, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, created_at`,
        [senderId, target.id, totalStars, totalStars, usdValue, gift.id, gift.name, gift.emoji, quantity, giftNote]
      );

      await client.query(
        `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, creator_id, metadata)
         VALUES ($1, 'STARS', $2, 'APPROVED', 'creator_tip', $3, $4::jsonb)`,
        [
          senderId,
          usdValue,
          target.id,
          JSON.stringify({ paid_via: "stars", stars: totalStars, gift_id: gift.id, gift_name: gift.name, gift_emoji: gift.emoji, quantity, message: giftNote })
        ]
      );

      // Deliver interactive Gift card straight into Creator DM thread
      try {
        await client.query(
          `ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS media_url TEXT;
           ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS media_type VARCHAR(24);`
        );
        const dmGiftPayload = JSON.stringify({
          gift_id: gift.id,
          name: gift.name,
          emoji: gift.emoji,
          stars: totalStars,
          unit_stars: gift.stars,
          quantity,
          accent: gift.accent,
          note: giftNote
        });
        const dmBody = giftNote
          ? `Sent ${quantity > 1 ? `${quantity}x ` : ""}${gift.name} (${totalStars.toLocaleString()} Stars) — "${giftNote}"`
          : `Sent ${quantity > 1 ? `${quantity}x ` : ""}${gift.name} (${totalStars.toLocaleString()} Stars)`;
        await client.query(
          `INSERT INTO direct_messages (sender_id, recipient_id, body, is_read, media_url, media_type)
           VALUES ($1, $2, $3, FALSE, $4, 'gift')`,
          [senderId, target.id, dmBody, dmGiftPayload]
        );
      } catch (dmErr) {
        console.warn("[GIFT DM DELIVERY NOTICE]", dmErr.message);
      }

      await client.query("COMMIT");

      createNotification(pool, {
        userId: target.id,
        actorId: senderId,
        type: "gift",
        title: `${senderDisplayName} sent ${quantity > 1 ? `${quantity}x ` : ""}${gift.name}`,
        body: `+${totalStars.toLocaleString()} Stars credited${giftNote ? ` · "${giftNote}"` : ""}`,
        entityId: senderHandle,
        creatorUsername: senderHandle
      });

      recordServerBehaviorEvent(pool, {
        req,
        userId: senderId,
        eventType: "tip_sent",
        targetType: "creator",
        targetId: String(target.id),
        category: gift.id,
        valueNum: totalStars,
        metadata: { creator_username: target.username, usd_value: usdValue, quantity, gift_name: gift.name }
      });

      return res.json({
        success: true,
        gift: {
          id: giftIns.rows[0]?.id,
          gift_id: gift.id,
          name: gift.name,
          emoji: gift.emoji,
          quantity,
          stars: totalStars,
          created_at: giftIns.rows[0]?.created_at
        },
        stars_balance: spendRes.balance_after,
        message: `Sent ${quantity > 1 ? `${quantity}x ` : ""}${gift.name} to @${target.username}.`
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "INSUFFICIENT_STARS") {
        return res.status(402).json({
          success: false,
          code: err.code,
          error: err.message,
          current_balance: err.current_balance,
          required_stars: err.required_stars,
          shortfall: err.shortfall
        });
      }
      console.error("[SPEND GIFT STARS ERROR]", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to send gift" });
    } finally {
      client.release();
    }
  });

  // Spend 2-5 Stars for single VIP Video (or Album) unlock based on creator's monthly price
  router.post("/spend/video-unlock", authenticateToken, requireEmailVerified, async (req, res) => {
    const userId = req.user.id;
    const rawIdentifier = String(req.body?.message_id || req.body?.video_id || "").trim();
    if (!rawIdentifier) {
      return res.status(400).json({ error: "Missing message_id" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const vidRes = await client.query(
        `SELECT id, chat_id, message_id, file_id, cloudflare_id, category, uploader_id, media_group_id, caption
         FROM videos
         WHERE message_id = $1 OR id::text = $1
         LIMIT 1`,
        [rawIdentifier]
      );
      if (vidRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Video not found" });
      }
      const video = vidRes.rows[0];
      const validGroupId =
        video.media_group_id && video.media_group_id !== "none"
          ? String(video.media_group_id).trim()
          : null;

      const userRes = await client.query(
        `SELECT id, username, role, is_premium, telegram_user_id, COALESCE(stars_balance, 0)::int AS stars_balance
         FROM app_users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      if (userRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Account not found" });
      }
      const currentUser = userRes.rows[0];
      const isAdmin = currentUser.role === "admin";

      let videoCreator = null;
      if (video.uploader_id) {
        const uploaderStr = String(video.uploader_id).trim();
        const isNumUploader = /^-?\d+$/.test(uploaderStr);
        const cRes = isNumUploader
          ? await client.query(
              `SELECT id, username, display_name, telegram_user_id, role,
                      COALESCE(is_creator, FALSE) AS is_creator,
                      COALESCE(is_managed, FALSE) AS is_managed,
                      COALESCE(is_verified, FALSE) AS is_verified,
                      COALESCE(email_verified, FALSE) AS email_verified,
                      COALESCE(kyc_status, 'none') AS kyc_status,
                      COALESCE(is_banned, FALSE) AS is_banned,
                      COALESCE(subscription_price, 0)::numeric AS subscription_price
               FROM app_users
               WHERE id::bigint = $1::bigint OR telegram_user_id = $1::bigint
               LIMIT 1`,
              [uploaderStr]
            )
          : await client.query(
              `SELECT id, username, display_name, telegram_user_id, role,
                      COALESCE(is_creator, FALSE) AS is_creator,
                      COALESCE(is_managed, FALSE) AS is_managed,
                      COALESCE(is_verified, FALSE) AS is_verified,
                      COALESCE(email_verified, FALSE) AS email_verified,
                      COALESCE(kyc_status, 'none') AS kyc_status,
                      COALESCE(is_banned, FALSE) AS is_banned,
                      COALESCE(subscription_price, 0)::numeric AS subscription_price
               FROM app_users
               WHERE LOWER(username) = LOWER($1)
               LIMIT 1`,
              [uploaderStr]
            );
        if (cRes.rows.length > 0) {
          videoCreator = cRes.rows[0];
        }
      }

      const isOfficialSeries =
        !video.uploader_id ||
        String(video.uploader_id) === "458" ||
        String(video.uploader_id) === "-1004344719694" ||
        String(videoCreator?.id || "") === "458" ||
        String(videoCreator?.username || "").toLowerCase() === "naijaxxx";

      if (!videoCreator && isOfficialSeries) {
        const offRes = await client.query(
          `SELECT id, username, display_name, telegram_user_id, COALESCE(subscription_price, 1500)::numeric AS subscription_price
           FROM app_users WHERE id = 458 OR LOWER(username) = 'naijaxxx' LIMIT 1`
        );
        if (offRes.rows.length > 0) videoCreator = offRes.rows[0];
      }

      const creatorFee = Number(videoCreator?.subscription_price || 0);
      const effectiveSubPrice = creatorFee > 0 ? creatorFee : (isOfficialSeries ? 1500 : 0);

      let alreadyHasAccess =
        String(video.category || "").toLowerCase().trim() !== "premium" ||
        isAdmin ||
        (!isOfficialSeries && creatorFee <= 0) ||
        Boolean(currentUser.is_premium && isOfficialSeries);

      if (!alreadyHasAccess && video.uploader_id) {
        const uploaderStr = String(video.uploader_id).trim();
        const currentTgStr = currentUser.telegram_user_id ? String(currentUser.telegram_user_id) : null;
        if (
          uploaderStr === String(currentUser.id) ||
          (currentTgStr && uploaderStr === currentTgStr) ||
          (videoCreator?.id && Number(videoCreator.id) === Number(currentUser.id)) ||
          (videoCreator?.username && currentUser.username && videoCreator.username.toLowerCase() === currentUser.username.toLowerCase())
        ) {
          alreadyHasAccess = true;
        }
      }

      if (!alreadyHasAccess) {
        const uploaderTarget = String(video.uploader_id || "458").trim();
        const targetUsername = videoCreator?.username || (!video.uploader_id ? "naijaxxx" : null);
        const subCheck = await client.query(
          `SELECT 1 FROM creator_subscriptions cs
           WHERE (cs.subscriber_id = $1 OR ($2::BIGINT IS NOT NULL AND cs.subscriber_id = $2::BIGINT))
             AND (
               cs.creator_id::text = $3
               OR cs.creator_id IN (SELECT id FROM app_users WHERE telegram_user_id::text = $3 OR id::text = $3)
               OR cs.creator_id IN (SELECT telegram_user_id FROM app_users WHERE id::text = $3 OR telegram_user_id::text = $3)
               ${targetUsername ? "OR cs.creator_id IN (SELECT id FROM app_users WHERE LOWER(username) = LOWER($4)) OR cs.creator_id IN (SELECT telegram_user_id FROM app_users WHERE LOWER(username) = LOWER($4) AND telegram_user_id IS NOT NULL)" : ""}
             )
             AND cs.status = 'active'
             AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
           LIMIT 1`,
          targetUsername
            ? [currentUser.id, currentUser.telegram_user_id || null, uploaderTarget, targetUsername]
            : [currentUser.id, currentUser.telegram_user_id || null, uploaderTarget]
        );
        if (subCheck.rows.length > 0) alreadyHasAccess = true;
      }

      if (!alreadyHasAccess) {
        const unlockCheck = await client.query(
          `SELECT 1 FROM premium_video_unlocks
           WHERE user_id = $1
             AND (message_id = $2 OR ($3::TEXT IS NOT NULL AND media_group_id = $3))
           LIMIT 1`,
          [userId, video.message_id, validGroupId]
        );
        if (unlockCheck.rows.length > 0) alreadyHasAccess = true;
      }

      let starsSpent = 0;
      let newBalance = Number(currentUser.stars_balance || 0);
      const unlockCost = getPremiumVideoUnlockStars(effectiveSubPrice);

      if (!alreadyHasAccess && videoCreator && !isOfficialSeries && !isCreatorMonetizationEligible(videoCreator)) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          error: "This creator is not verified for paid VIP unlocks.",
          code: "CREATOR_NOT_MONETIZATION_ELIGIBLE"
        });
      }

      if (!alreadyHasAccess) {
        const creatorLabel = videoCreator?.username ? `@${videoCreator.username}` : "VIP";
        const spendRes = await spendStarsAtomic(client, {
          userId,
          stars: unlockCost,
          txType: "video_unlock",
          title: `Unlocked VIP clip (${creatorLabel})`,
          counterpartyId: videoCreator?.id || null,
          referenceId: video.message_id,
          metadata: {
            message_id: video.message_id,
            media_group_id: validGroupId,
            creator_id: videoCreator?.id || null,
            creator_username: videoCreator?.username || null,
            creator_sub_price: effectiveSubPrice
          }
        });
        starsSpent = unlockCost;
        newBalance = spendRes.balance_after;

        const usdValue = Number((unlockCost / STARS_PER_USD).toFixed(2));
        if (videoCreator?.id && Number(videoCreator.id) !== Number(userId)) {
          await creditUserStars(client, {
            userId: videoCreator.id,
            stars: unlockCost,
            txType: "video_unlock_earned",
            title: `VIP clip unlocked by @${currentUser.username || "fan"}`,
            counterpartyId: userId,
            referenceId: video.message_id,
            usdEquivalent: usdValue,
            countAsEarned: true,
            metadata: {
              message_id: video.message_id,
              media_group_id: validGroupId,
              buyer_id: userId,
              buyer_username: currentUser.username || null
            }
          });
        }

        await client.query(
          `INSERT INTO premium_video_unlocks (user_id, message_id, media_group_id, creator_id, stars_paid)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, message_id) DO NOTHING`,
          [userId, video.message_id, validGroupId, videoCreator?.id || null, unlockCost]
        );

        await client.query(
          `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, creator_id, metadata)
           VALUES ($1, 'STARS', $2, 'APPROVED', 'video_unlock', $3, $4::jsonb)`,
          [
            userId,
            usdValue,
            videoCreator?.id || null,
            JSON.stringify({
              paid_via: "stars",
              stars: unlockCost,
              message_id: video.message_id,
              media_group_id: validGroupId,
              creator_username: videoCreator?.username || null
            })
          ]
        );
      }

      const unlocksRes = await client.query(
        `SELECT message_id, media_group_id FROM premium_video_unlocks
         WHERE user_id = $1 ORDER BY created_at DESC LIMIT 3000`,
        [userId]
      );

      await client.query("COMMIT");
      invalidateForYouCacheForViewer({ userId });

      const videoUrl = resolveVideoPlaybackUrl
        ? await resolveVideoPlaybackUrl(video).catch(() => null)
        : await resolveDefaultVideoPlaybackUrl(video);

      if (starsSpent > 0) {
        if (videoCreator?.id && Number(videoCreator.id) !== Number(userId)) {
          createNotification(pool, {
            userId: videoCreator.id,
            actorId: userId,
            type: "video_unlock",
            title: `${currentUser.username ? `@${currentUser.username}` : "A fan"} unlocked your VIP video`,
            body: `+${starsSpent} Stars credited`,
            entityId: String(video.message_id),
            creatorUsername: currentUser.username || null
          });
        }

        recordServerBehaviorEvent(pool, {
          req,
          userId,
          eventType: "video_unlock",
          targetType: "video",
          targetId: String(video.message_id),
          category: "stars",
          valueNum: starsSpent,
          metadata: {
            creator_id: videoCreator?.id || null,
            creator_username: videoCreator?.username || null,
            stars: starsSpent
          }
        });
      }

      const unlockedVideoIds = unlocksRes.rows.map((r) => String(r.message_id));
      const unlockedGroupIds = [...new Set(unlocksRes.rows.map((r) => r.media_group_id).filter((g) => g && g !== "none"))];

      return res.json({
        success: true,
        already_unlocked: starsSpent === 0,
        stars_spent: starsSpent,
        stars_balance: newBalance,
        message_id: video.message_id,
        media_group_id: validGroupId,
        video_url: videoUrl,
        unlocked_video_ids: unlockedVideoIds,
        unlocked_group_ids: unlockedGroupIds,
        message: starsSpent > 0
          ? `Video unlocked for ${starsSpent} ⭐!`
          : "Video already unlocked."
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "INSUFFICIENT_STARS") {
        return res.status(402).json({
          success: false,
          code: err.code,
          error: err.message,
          current_balance: err.current_balance,
          required_stars: err.required_stars,
          shortfall: err.shortfall
        });
      }
      console.error("[SPEND VIDEO UNLOCK STARS ERROR]", err);
      return res.status(err.statusCode || 500).json({ error: err.message || "Failed to unlock video" });
    } finally {
      client.release();
    }
  });

  // Create Native Telegram Stars (XTR) Invoice Link for Mini App Users
  router.post("/telegram/create-invoice", authenticateToken, requireEmailVerified, async (req, res) => {
    const BOT_TOKEN = process.env.BOT_TOKEN;
    if (!BOT_TOKEN) {
      return res.status(503).json({ error: "Telegram Stars invoice gateway not configured" });
    }
    const bundle = findStarBundleByAmountOrId(req.body || {});
    if (!bundle || bundle.stars < MIN_STAR_DEPOSIT) {
      return res.status(400).json({
        error: `Minimum Star deposit is ${MIN_STAR_DEPOSIT.toLocaleString()} Stars ($${MIN_STAR_DEPOSIT_USD} USD).`
      });
    }

    try {
      const txRes = await pool.query(
        `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, metadata)
         VALUES ($1, 'TELEGRAM_STARS', $2, 'PENDING', 'star_topup', $3::jsonb)
         RETURNING id`,
        [
          req.user.id,
          bundle.price_usd,
          JSON.stringify({ bundle_id: bundle.id, stars: bundle.stars, gateway: "telegram_xtr" })
        ]
      );
      const orderId = txRes.rows[0].id;
      const payload = JSON.stringify({ order_id: orderId, user_id: req.user.id, stars: bundle.stars });

      const tgRes = await axios.post(
        `https://api.telegram.org/bot${BOT_TOKEN}/createInvoiceLink`,
        {
          title: `${bundle.stars.toLocaleString()} App Stars ⭐`,
          description: `Add ${bundle.stars.toLocaleString()} Stars to your NaijaHomemade wallet for Subscriptions & Creator Gifts.`,
          payload,
          provider_token: "",
          currency: "XTR",
          prices: [{ label: `${bundle.stars} Stars`, amount: bundle.stars }]
        },
        { timeout: 10000 }
      );

      if (!tgRes.data?.ok || !tgRes.data?.result) {
        return res.status(502).json({ error: tgRes.data?.description || "Telegram failed to create invoice" });
      }

      recordServerBehaviorEvent(pool, {
        req,
        userId: req.user.id,
        eventType: "checkout_start",
        targetType: "star_pack",
        targetId: bundle.id,
        category: "telegram_xtr",
        valueNum: bundle.price_usd,
        metadata: { stars: bundle.stars, order_id: orderId }
      });

      return res.json({
        success: true,
        order_id: orderId,
        invoice_link: tgRes.data.result,
        invoice_url: tgRes.data.result,
        stars: bundle.stars
      });
    } catch (err) {
      console.error("[TG STARS INVOICE ERROR]", err.response?.data || err.message);
      return res.status(500).json({ error: "Failed to initialize Telegram Stars invoice" });
    }
  });

  // Telegram Bot Webhook for pre_checkout_query & successful_payment (XTR Stars)
  router.post("/telegram/webhook", async (req, res) => {
    const BOT_TOKEN = process.env.BOT_TOKEN;
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET || process.env.SIGNING_SECRET?.slice(0, 32);
    const receivedSecret = req.headers["x-telegram-bot-api-secret-token"];
    if (expectedSecret && receivedSecret && receivedSecret !== expectedSecret) {
      return res.sendStatus(403);
    }

    try {
      const update = req.body || {};

      // 1. Answer Telegram Stars PreCheckoutQuery immediately (must respond <10s)
      if (update.pre_checkout_query && BOT_TOKEN) {
        const pcq = update.pre_checkout_query;
        let ok = false;
        let errorMsg = "Order invalid or expired.";
        try {
          const parsed = JSON.parse(pcq.invoice_payload || "{}");
          if (parsed.order_id && parsed.stars) {
            const ord = await pool.query("SELECT id, status FROM transactions WHERE id = $1 LIMIT 1", [parsed.order_id]);
            if (ord.rows.length > 0 && ord.rows[0].status === "PENDING") {
              ok = true;
            }
          }
        } catch (_) {}

        await axios.post(`https://api.telegram.org/bot${BOT_TOKEN}/answerPreCheckoutQuery`, {
          pre_checkout_query_id: pcq.id,
          ok,
          ...(ok ? {} : { error_message: errorMsg })
        }).catch(() => {});

        return res.sendStatus(200);
      }

      // 2. Handle successful Telegram Stars payment -> credit wallet atomically
      const sp = update.message?.successful_payment;
      if (sp && sp.currency === "XTR") {
        const parsed = JSON.parse(sp.invoice_payload || "{}");
        const orderId = Number(parsed.order_id);
        if (orderId) {
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            const txRes = await client.query(
              "SELECT id, app_user_id, expected_amount, status, metadata FROM transactions WHERE id = $1 FOR UPDATE",
              [orderId]
            );
            const tx = txRes.rows[0];
            if (tx && tx.status !== "APPROVED") {
              const starsToCredit = Number(parsed.stars || tx.metadata?.stars || sp.total_amount || 0);
              await client.query("UPDATE transactions SET status = 'APPROVED' WHERE id = $1", [orderId]);
              if (starsToCredit > 0) {
                await creditUserStars(client, {
                  userId: tx.app_user_id,
                  stars: starsToCredit,
                  txType: "topup_telegram",
                  title: `Topped up ${starsToCredit.toLocaleString()} ⭐ via Telegram Stars`,
                  referenceId: sp.telegram_payment_charge_id || String(orderId),
                  usdEquivalent: tx.expected_amount,
                  metadata: { order_id: orderId, charge_id: sp.telegram_payment_charge_id }
                });
              }
            }
            await client.query("COMMIT");
          } catch (e) {
            await client.query("ROLLBACK").catch(() => {});
            console.error("[TG STARS FULFILL ERROR]", e.message);
          } finally {
            client.release();
          }
        }
      }

      return res.sendStatus(200);
    } catch (err) {
      console.error("[TG WEBHOOK ERROR]", err.message);
      return res.sendStatus(200);
    }
  });

  return router;
}
