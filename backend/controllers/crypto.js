import axios from "axios";
import crypto from "crypto";
import crmService from "../services/crmService.js";
import {
  findStarBundleByAmountOrId,
  creditUserStars,
  isCreatorMonetizationEligible,
  sanitizeAutoFulfill,
  applyAutoFulfillAfterTopup,
  STARS_PER_USD,
  MIN_STAR_DEPOSIT,
  MIN_STAR_DEPOSIT_USD,
} from "../stars.js";
import { createNotification } from "../notifications.js";
import { recordServerBehaviorEvent } from "../behaviorAnalytics.js";

const VALID_CRYPTO_AMOUNTS_USD = [12, 19, 20, 25, 75, 95, 180, 250];
const TRACKED_CRYPTO_COINS = ["usdtbsc", "ton", "ltc", "bnbbsc", "btc", "eth", "usdttrc20"];

let cachedCryptoLimits = null;
let cachedCryptoLimitsAt = 0;
let reconcileInFlightPromise = null;

function sortObjectKeys(value) {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = sortObjectKeys(value[key]);
        return acc;
      }, {});
  }
  return value;
}

/**
 * Fetches and caches live NOWPayments per-coin minimum USD invoice thresholds (5m TTL).
 * Prevents users picking low-cost starter packs ($3–$10) from hitting AMOUNT_MINIMAL_ERROR on USDT-TRC20.
 */
export async function fetchCachedCryptoLimits() {
  const now = Date.now();
  if (cachedCryptoLimits && now - cachedCryptoLimitsAt < 300000) {
    return cachedCryptoLimits;
  }
  const apiKey = (process.env.NOWPAYMENTS_API_KEY || "").trim();
  const fallbackCoins = {
    usdtbsc: { min_usd: 5, ceil_usd: 5 },
    ton: { min_usd: 4, ceil_usd: 4 },
    ltc: { min_usd: 5, ceil_usd: 5 },
    bnbbsc: { min_usd: 5, ceil_usd: 5 },
    btc: { min_usd: 10, ceil_usd: 10 },
    eth: { min_usd: 12, ceil_usd: 12 },
    usdttrc20: { min_usd: 18, ceil_usd: 18 },
  };
  const fallback = {
    min_usd: 18,
    ceil_usd: 18,
    min_any_usd: 4,
    reference_currency: "usdttrc20",
    coins: fallbackCoins,
    source: "fallback",
  };
  if (!apiKey) return fallback;

  try {
    const results = await Promise.allSettled(
      TRACKED_CRYPTO_COINS.map(async (coin) => {
        const resp = await axios.get(
          `https://api.nowpayments.io/v1/min-amount?currency_from=usd&currency_to=${encodeURIComponent(coin)}&fiat_equivalent=usd`,
          { headers: { "x-api-key": apiKey }, timeout: 5500 }
        );
        const fiatMin = Number(resp.data?.fiat_equivalent || 0);
        const rawMin = Number(resp.data?.min_amount || 0);
        // When currency_from=usd, NOWPayments returns min_amount already denominated in USD
        const usdVal = Number.isFinite(rawMin) && rawMin > 0 ? rawMin : fiatMin;
        if (Number.isFinite(usdVal) && usdVal > 0 && usdVal < 500) {
          return { coin, min_usd: Number(usdVal.toFixed(2)), ceil_usd: Math.ceil(usdVal) };
        }
        return { coin, ...fallbackCoins[coin] };
      })
    );

    const coins = { ...fallbackCoins };
    let liveCount = 0;
    for (const r of results) {
      if (r.status === "fulfilled" && r.value?.coin) {
        coins[r.value.coin] = { min_usd: r.value.min_usd, ceil_usd: r.value.ceil_usd };
        liveCount += 1;
      }
    }
    const allMins = Object.values(coins).map((c) => Number(c.ceil_usd || 999));
    const minAnyUsd = Math.min(...allMins);
    const trc = coins.usdttrc20 || fallbackCoins.usdttrc20;

    cachedCryptoLimits = {
      min_usd: trc.min_usd,
      ceil_usd: trc.ceil_usd,
      min_any_usd: Number.isFinite(minAnyUsd) ? minAnyUsd : 5,
      reference_currency: "usdttrc20",
      coins,
      source: liveCount > 0 ? "nowpayments_live" : "fallback",
    };
    cachedCryptoLimitsAt = now;
    return cachedCryptoLimits;
  } catch (err) {
    console.warn("[CRYPTO LIMITS WARN]", err.response?.status || err.message);
  }
  return cachedCryptoLimits || fallback;
}

export const getCryptoLimits = async (req, res) => {
  const limits = await fetchCachedCryptoLimits();
  return res.json({ success: true, ...limits });
};

// ==========================================
// 1. GENERATE CRYPTO WALLET ADDRESS
// ==========================================
export const createCryptoPayment = async (req, res, pool) => {
  let createdOrderId = null;
  let initialMetadata = null;
  try {
    const app_user_id = req.user?.id;
    const {
      amount_usd,
      crypto_currency,
      payment_type = "premium",
      creator_username,
      message,
      bundle_id,
      stars_amount,
      auto_fulfill,
    } = req.body;

    if (!app_user_id) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    if (!crypto_currency || (payment_type !== "star_topup" && !amount_usd)) {
      return res.status(400).json({ success: false, error: "Missing required fields" });
    }

    let numericAmount = Number(amount_usd);
    let starBundle = null;
    if (payment_type === "star_topup") {
      starBundle = findStarBundleByAmountOrId({ bundle_id, stars_amount, amount_usd });
      if (!starBundle || starBundle.stars < MIN_STAR_DEPOSIT || starBundle.price_usd < MIN_STAR_DEPOSIT_USD || starBundle.price_usd > 2000) {
        return res.status(400).json({
          success: false,
          error: `Minimum Star deposit is ${MIN_STAR_DEPOSIT.toLocaleString()} Stars ($${MIN_STAR_DEPOSIT_USD} USD).`,
        });
      }
      numericAmount = Number(starBundle.price_usd);
    }

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ success: false, error: "Invalid payment amount" });
    }

    let creatorId = null;
    let targetCreator = null;
    let orderDescription = `Premium Upgrade for User ${app_user_id}`;

    if (payment_type === "star_topup") {
      orderDescription = `Purchase ${starBundle.stars.toLocaleString()} Stars for User ${app_user_id}`;
    } else if (payment_type === "creator_sub" || payment_type === "creator_tip") {
      if (!creator_username) {
        return res.status(400).json({ success: false, error: "Creator username required" });
      }

      if (numericAmount < 2 || numericAmount > 1000) {
        return res.status(400).json({
          success: false,
          error: "Crypto payment amount must be between $2 and $1,000 USD.",
        });
      }

      const appUserRes = await pool.query(
        `SELECT id, username, display_name, role,
                COALESCE(is_creator, FALSE) AS is_creator,
                COALESCE(is_managed, FALSE) AS is_managed,
                COALESCE(is_verified, FALSE) AS is_verified,
                COALESCE(email_verified, FALSE) AS email_verified,
                COALESCE(kyc_status, 'none') AS kyc_status,
                COALESCE(is_banned, FALSE) AS is_banned,
                COALESCE(subscription_price, 0)::int AS subscription_price
         FROM app_users
         WHERE LOWER(username) = LOWER($1)
         LIMIT 1`,
        [creator_username]
      );
      targetCreator = appUserRes.rows[0];

      if (!targetCreator) {
        const tgRes = await pool.query(
          "SELECT user_id as id, username, full_name as display_name FROM users WHERE LOWER(username) = LOWER($1)",
          [creator_username]
        );
        targetCreator = tgRes.rows[0];
      }

      if (!targetCreator) {
        return res.status(404).json({ success: false, error: "Creator not found" });
      }

      if (targetCreator.is_banned) {
        return res.status(403).json({ success: false, error: "This creator account is currently suspended." });
      }

      creatorId = targetCreator.id;
      if (String(app_user_id) === String(creatorId)) {
        return res.status(400).json({ success: false, error: "You cannot pay yourself" });
      }

      if (payment_type === "creator_sub") {
        if (!isCreatorMonetizationEligible(targetCreator)) {
          return res.status(403).json({
            success: false,
            code: "CREATOR_NOT_MONETIZATION_ELIGIBLE",
            error: "This creator has not completed 18+ identity verification to accept paid VIP subscriptions.",
          });
        }
        const creatorStarPrice = Math.max(0, Math.round(Number(targetCreator.subscription_price || 0)));
        if (creatorStarPrice <= 0) {
          return res.status(400).json({
            success: false,
            error: "This creator offers free access and does not require a paid VIP checkout.",
          });
        }
        const expectedUsd = Number((creatorStarPrice / STARS_PER_USD).toFixed(2));
        if (numericAmount + 0.01 < expectedUsd) {
          return res.status(400).json({
            success: false,
            error: `Creator VIP rate is $${expectedUsd} USD (${creatorStarPrice.toLocaleString()} Stars).`,
          });
        }
        // Always bill the authoritative server-side creator price
        numericAmount = expectedUsd;
        orderDescription = `VIP Subscription to @${targetCreator.username} for User ${app_user_id}`;
      } else {
        orderDescription = `Gift to @${targetCreator.username} from User ${app_user_id}`;
      }
    } else {
      if (!VALID_CRYPTO_AMOUNTS_USD.includes(numericAmount)) {
        return res.status(400).json({ success: false, error: "Invalid subscription package amount" });
      }
    }

    if (!process.env.NOWPAYMENTS_API_KEY) {
      console.error("Missing NOWPAYMENTS_API_KEY in .env file");
      return res.status(500).json({ success: false, error: "Server configuration error" });
    }

    const cleanAutoFulfill = sanitizeAutoFulfill(auto_fulfill);
    const metadata = {
      payment_type,
      stars: starBundle?.stars || null,
      bundle_id: starBundle?.id || null,
      creator_username: targetCreator?.username || null,
      creator_display_name: targetCreator?.display_name || null,
      message: message ? String(message).trim().slice(0, 300) : "",
      duration_days: 30,
      ...(cleanAutoFulfill ? { auto_fulfill: cleanAutoFulfill } : {}),
    };
    initialMetadata = metadata;

    const txRes = await pool.query(
      `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, creator_id, metadata)
       VALUES ($1, $2, $3, 'PENDING', $4, $5, $6) RETURNING id`,
      [app_user_id, "CRYPTO", numericAmount, payment_type, creatorId, JSON.stringify(metadata)]
    );
    const orderId = txRes.rows[0].id;
    createdOrderId = orderId;

    const callbackUrl = `${process.env.API_BASE_URL || "https://naijahomemade.com"}/api/crypto/webhook`;
    const npRes = await axios.post(
      "https://api.nowpayments.io/v1/payment",
      {
        price_amount: numericAmount,
        price_currency: "usd",
        pay_currency: crypto_currency,
        order_id: orderId.toString(),
        order_description: orderDescription,
        ipn_callback_url: callbackUrl,
      },
      {
        headers: {
          "x-api-key": process.env.NOWPAYMENTS_API_KEY,
          "Content-Type": "application/json",
        },
        timeout: 15000,
      }
    );

    metadata.payment_id = npRes.data.payment_id;
    metadata.pay_currency = npRes.data.pay_currency || crypto_currency;
    metadata.pay_amount = npRes.data.pay_amount || null;
    metadata.pay_address = npRes.data.pay_address || null;
    metadata.np_status = npRes.data.payment_status || "waiting";

    await pool.query(
      `UPDATE transactions SET metadata = $1 WHERE id = $2`,
      [JSON.stringify(metadata), orderId]
    );

    recordServerBehaviorEvent(pool, {
      req,
      userId: app_user_id,
      eventType: "checkout_start",
      targetType: payment_type,
      targetId: bundle_id || creator_username || String(numericAmount),
      category: `crypto_${String(crypto_currency || "coin").toLowerCase()}`,
      valueNum: numericAmount,
      metadata: { order_id: orderId, payment_type },
    });

    return res.json({
      success: true,
      payment_id: npRes.data.payment_id,
      pay_address: npRes.data.pay_address,
      pay_amount: npRes.data.pay_amount,
      pay_currency: npRes.data.pay_currency,
      order_id: orderId,
      payment_type,
      creator: targetCreator ? { username: targetCreator.username, display_name: targetCreator.display_name } : null,
    });
  } catch (error) {
    const npError = error.response?.data;
    console.error("NOWPayments Create Error:", npError || error.message);

    // Ensure aborted invoices never linger as phantom PENDING rows in transactions.
    if (createdOrderId) {
      const failMeta = {
        ...(initialMetadata || {}),
        np_error_code: npError?.code || null,
        error: npError?.message || error.message || "Invoice creation failed",
      };
      await pool
        .query(
          `UPDATE transactions
           SET status = 'FAILED', metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb
           WHERE id = $2 AND status = 'PENDING'`,
          [JSON.stringify(failMeta), createdOrderId]
        )
        .catch(() => {});
    }

    if (npError && npError.code === "AMOUNT_MINIMAL_ERROR") {
      const limits = await fetchCachedCryptoLimits().catch(() => ({ ceil_usd: 18, coins: {} }));
      const selectedCoinKey = String(req.body?.crypto_currency || "").toLowerCase();
      const coinMin = limits.coins?.[selectedCoinKey]?.ceil_usd || limits.ceil_usd || 18;
      const altCoins = Object.entries(limits.coins || {})
        .filter(([k, v]) => k !== selectedCoinKey && Number(v?.ceil_usd || 999) <= Number(req.body?.amount_usd || 10))
        .map(([k]) => k.toUpperCase())
        .slice(0, 2);
      const hint = altCoins.length > 0
        ? `Switch to ${altCoins.join(" or ")} (lower minimum) or use Telegram / Bank Transfer.`
        : `Pick a larger pack ($${coinMin}+) or use Telegram / Bank Transfer.`;
      return res.status(400).json({
        success: false,
        code: "AMOUNT_MINIMAL_ERROR",
        min_usd: coinMin,
        coins: limits.coins || {},
        error: `${selectedCoinKey.toUpperCase() || "This coin"} currently requires at least ~$${coinMin} USD. ${hint}`,
      });
    }

    return res.status(500).json({ success: false, error: "Failed to generate crypto address" });
  }
};

// ==========================================
// HELPER: ORDER FULFILLMENT LOGIC
// ==========================================
export const fulfillCryptoOrder = async (pool, orderId, extraMeta = null) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const txRes = await client.query(
      `SELECT id, app_user_id, expected_amount, transaction_type, creator_id, metadata, status
       FROM transactions WHERE id = $1 FOR UPDATE`,
      [orderId]
    );

    if (txRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return false;
    }

    const tx = txRes.rows[0];
    if (tx.status === "APPROVED") {
      if (extraMeta) {
        await client.query(
          `UPDATE transactions SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb WHERE id = $2`,
          [JSON.stringify(extraMeta), orderId]
        );
      }
      await client.query("COMMIT");
      return true;
    }

    const mergedMeta = extraMeta ? { ...(tx.metadata || {}), ...extraMeta } : tx.metadata || {};
    await client.query(`UPDATE transactions SET status = 'APPROVED', metadata = $1::jsonb WHERE id = $2`, [
      JSON.stringify(mergedMeta),
      orderId,
    ]);
    const txType = tx.transaction_type || "premium";
    let creditedStars = 0;
    let autoFulfilled = null;

    if (txType === "star_topup") {
      const starsToCredit = Math.round(
        Number(tx.metadata?.stars || Math.round(Number(tx.expected_amount || 0) * STARS_PER_USD))
      );
      if (starsToCredit > 0) {
        await creditUserStars(client, {
          userId: tx.app_user_id,
          stars: starsToCredit,
          txType: "topup_crypto",
          title: `Purchased ${starsToCredit.toLocaleString()} Stars (Crypto)`,
          referenceId: String(orderId),
          usdEquivalent: Number(tx.expected_amount || 0),
          metadata: { order_id: orderId, bundle_id: tx.metadata?.bundle_id || null },
        });
        creditedStars = starsToCredit;
        if (tx.metadata?.auto_fulfill) {
          autoFulfilled = await applyAutoFulfillAfterTopup(client, {
            userId: tx.app_user_id,
            autoFulfill: tx.metadata.auto_fulfill,
            txId: orderId,
          });
          if (autoFulfilled) {
            mergedMeta.auto_fulfilled = autoFulfilled;
            await client.query(`UPDATE transactions SET metadata = $1::jsonb WHERE id = $2`, [
              JSON.stringify(mergedMeta),
              orderId,
            ]);
          }
        }
      }
      console.log(`✅ User ${tx.app_user_id} topped up +${starsToCredit} ⭐ via Crypto ($${tx.expected_amount})! autoFulfill=${Boolean(autoFulfilled?.fulfilled)}`);
    } else if (txType === "creator_sub" && tx.creator_id) {
      const starsPaid = Math.round(Number(tx.expected_amount || 0) * STARS_PER_USD);
      await client.query(
        `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
         VALUES ($1, $2, $3, $4, 'active', NOW() + INTERVAL '30 days')
         ON CONFLICT (subscriber_id, creator_id)
         DO UPDATE SET status = 'active',
                       amount_paid = $3,
                       stars_paid = $4,
                       expires_at = GREATEST(COALESCE(creator_subscriptions.expires_at, NOW()), NOW()) + INTERVAL '30 days'`,
        [tx.app_user_id, tx.creator_id, tx.expected_amount, starsPaid]
      );
      if (starsPaid > 0) {
        const fanRow = await client.query("SELECT username FROM app_users WHERE id = $1 LIMIT 1", [tx.app_user_id]);
        const fanHandle = fanRow.rows[0]?.username || "member";
        await creditUserStars(client, {
          userId: tx.creator_id,
          stars: starsPaid,
          txType: "sub_earned",
          title: `VIP Subscriber @${fanHandle} (Crypto)`,
          counterpartyId: tx.app_user_id,
          referenceId: String(orderId),
          usdEquivalent: Number(tx.expected_amount || 0),
          countAsEarned: true,
          metadata: { order_id: orderId, paid_via: "crypto", subscriber_id: tx.app_user_id, subscriber_username: fanHandle },
        }).catch((e) => console.warn("[CRYPTO-SUB] Creator Stars credit notice:", e.message));
      }
      await client
        .query(
          `INSERT INTO creator_follows (follower_id, creator_id)
           VALUES ($1, $2)
           ON CONFLICT (follower_id, creator_id) DO NOTHING`,
          [tx.app_user_id, tx.creator_id]
        )
        .catch(() => {});
      console.log(`✅ User ${tx.app_user_id} subscribed to Creator ID ${tx.creator_id} via Crypto ($${tx.expected_amount})!`);
    } else if (txType === "creator_tip" && tx.creator_id) {
      const tipMsg = tx.metadata?.message || "";
      const starsEquivalent = Math.round(Number(tx.expected_amount || 0) * STARS_PER_USD);
      await client.query(
        `INSERT INTO creator_tips (sender_id, creator_id, amount, stars_amount, usd_value, gift_id, gift_name, gift_emoji, message)
         VALUES ($1, $2, $3, $4, $5, 'rose', 'Crypto Fan Gift', '🌹', $6)`,
        [tx.app_user_id, tx.creator_id, starsEquivalent, starsEquivalent, tx.expected_amount, tipMsg]
      );
      await creditUserStars(client, {
        userId: tx.creator_id,
        stars: starsEquivalent,
        txType: "gift_received",
        title: `Received ${starsEquivalent.toLocaleString()} ⭐ Gift via Crypto`,
        counterpartyId: tx.app_user_id,
        usdEquivalent: Number(tx.expected_amount || 0),
        countAsEarned: true,
        metadata: { order_id: orderId },
      }).catch(() => {});
      console.log(`✅ User ${tx.app_user_id} sent Gift to Creator ID ${tx.creator_id} ($${tx.expected_amount}) via Crypto!`);
    } else {
      await client.query(`UPDATE app_users SET is_premium = TRUE WHERE id = $1`, [tx.app_user_id]);
      try {
        const mainCreator = await client.query(
          "SELECT id FROM app_users WHERE id = 458 OR LOWER(username) = 'naijaxxx' LIMIT 1"
        );
        if (mainCreator.rows.length > 0) {
          const starsPaid = Math.round(Number(tx.expected_amount || 0) * STARS_PER_USD);
          await client.query(
            `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
             VALUES ($1, $2, $3, $4, 'active', NOW() + INTERVAL '30 days')
             ON CONFLICT (subscriber_id, creator_id) DO UPDATE
             SET status = 'active', amount_paid = $3, stars_paid = $4, expires_at = NOW() + INTERVAL '30 days'`,
            [tx.app_user_id, mainCreator.rows[0].id, tx.expected_amount || 0, starsPaid]
          );
        }
      } catch (subErr) {
        console.warn("[CRYPTO-VIP] Auto-subscribe notice:", subErr.message);
      }
      console.log(`✅ User ${tx.app_user_id} upgraded to Premium via Crypto!`);
    }

    await client.query("COMMIT");

    recordServerBehaviorEvent(pool, {
      userId: tx.app_user_id,
      eventType: "checkout_complete",
      targetType: txType,
      targetId: String(orderId),
      category: "crypto",
      valueNum: Number(tx.expected_amount || 0),
      metadata: { order_id: orderId, credited_stars: creditedStars || 0 },
    });

    if (txType === "star_topup" && creditedStars > 0) {
      createNotification(pool, {
        userId: tx.app_user_id,
        type: "star_topup",
        title: autoFulfilled?.fulfilled
          ? `Unlocked: ${autoFulfilled.label} ✅`
          : `+${creditedStars.toLocaleString()} Stars added ⭐`,
        body: autoFulfilled?.fulfilled
          ? "Your crypto payment settled and your VIP access is active immediately."
          : "Your crypto payment settled and Stars were credited to your wallet.",
        entityId: String(orderId),
      }).catch(() => {});
    }

    (async () => {
      try {
        const uRes = await pool.query("SELECT email, username, display_name, is_creator, is_premium FROM app_users WHERE id = $1", [tx.app_user_id]);
        const buyer = uRes.rows[0];
        if (buyer) {
          crmService.syncContact(buyer);
          let targetCreatorUname = null;
          if (tx.creator_id) {
            const cRes = await pool.query("SELECT username FROM app_users WHERE id = $1", [tx.creator_id]);
            targetCreatorUname = cRes.rows[0]?.username || null;
          }
          crmService.recordDeal({
            app_user_id: tx.app_user_id,
            user_email: buyer.email,
            username: buyer.username,
            amount_usd: tx.expected_amount,
            transaction_type: txType,
            creator_username: targetCreatorUname,
            order_id: orderId,
          });
        }
      } catch (crmErr) {
        console.error("[CRM-DISPATCH-ERROR]", crmErr.message);
      }
    })();

    return true;
  } catch (dbErr) {
    await client.query("ROLLBACK");
    throw dbErr;
  } finally {
    client.release();
  }
};

/**
 * Shared NOWPayments status transition helper used by webhooks, status polls, and reconciliation jobs.
 */
async function applyNowPaymentsStatus(pool, orderId, npData = {}) {
  const npStatus = String(npData.payment_status || "").trim().toLowerCase();
  const metaPatch = {
    np_status: npStatus || null,
    np_checked_at: new Date().toISOString(),
  };
  if (npData.payment_id) metaPatch.payment_id = npData.payment_id;
  if (npData.pay_currency) metaPatch.pay_currency = npData.pay_currency;
  if (npData.pay_amount != null) metaPatch.pay_amount = npData.pay_amount;
  if (npData.actually_paid != null) metaPatch.actually_paid = npData.actually_paid;
  if (npData.outcome_amount != null) metaPatch.outcome_amount = npData.outcome_amount;

  if (npStatus === "finished" || npStatus === "confirmed") {
    await fulfillCryptoOrder(pool, orderId, metaPatch);
    return { db_status: "APPROVED", np_status: npStatus };
  }

  let nextDbStatus = null;
  if (npStatus === "expired") nextDbStatus = "EXPIRED";
  else if (npStatus === "failed") nextDbStatus = "FAILED";
  else if (npStatus === "refunded") nextDbStatus = "REFUNDED";
  else if (npStatus === "partially_paid") nextDbStatus = "PARTIALLY_PAID";
  else if (npStatus === "confirming" || npStatus === "sending") nextDbStatus = "WAITING";

  if (nextDbStatus) {
    const upd = await pool.query(
      `UPDATE transactions
       SET status = CASE WHEN status = 'APPROVED' THEN status ELSE $1 END,
           metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
       WHERE id = $3
       RETURNING status`,
      [nextDbStatus, JSON.stringify(metaPatch), orderId]
    );
    return { db_status: upd.rows[0]?.status || nextDbStatus, np_status: npStatus };
  }

  // Keep existing PENDING/WAITING status, just refresh np_status timestamp in metadata
  const keep = await pool.query(
    `UPDATE transactions
     SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb
     WHERE id = $2
     RETURNING status`,
    [JSON.stringify(metaPatch), orderId]
  );
  return { db_status: keep.rows[0]?.status || "PENDING", np_status: npStatus || "waiting" };
}

/**
 * Queries NOWPayments live for one transaction row and syncs DB state + fulfillment.
 */
export async function syncSingleCryptoTransaction(pool, txRow) {
  if (!txRow) return { db_status: null, np_status: null, skipped: true };
  if (txRow.status === "APPROVED") return { db_status: "APPROVED", np_status: txRow.metadata?.np_status || "finished", skipped: true };

  const paymentId = txRow.metadata?.payment_id;
  if (!paymentId) {
    const ageMs = Date.now() - new Date(txRow.created_at || 0).getTime();
    if (ageMs > 3600_000) {
      await pool.query(
        `UPDATE transactions
         SET status = 'FAILED',
             metadata = COALESCE(metadata, '{}'::jsonb) || '{"error":"No payment_id recorded (pre-wallet failure)"}'::jsonb
         WHERE id = $1 AND status IN ('PENDING', 'WAITING')`,
        [txRow.id]
      );
      return { db_status: "FAILED", np_status: "orphan_no_payment_id" };
    }
    return { db_status: txRow.status, np_status: "missing_payment_id", skipped: true };
  }

  const apiKey = (process.env.NOWPAYMENTS_API_KEY || "").trim();
  if (!apiKey) return { db_status: txRow.status, np_status: "missing_api_key", skipped: true };

  const npCheck = await axios.get(`https://api.nowpayments.io/v1/payment/${paymentId}`, {
    headers: { "x-api-key": apiKey },
    timeout: 8000,
  });
  return applyNowPaymentsStatus(pool, txRow.id, npCheck.data || {});
}

export async function verifySingleCryptoTransactionById(pool, txId) {
  const { rows } = await pool.query(
    `SELECT id, app_user_id, expected_amount, status, transaction_type, creator_id, metadata, created_at
     FROM transactions
     WHERE id = $1`,
    [txId]
  );
  if (!rows.length) return null;
  const result = await syncSingleCryptoTransaction(pool, rows[0]);
  return { id: rows[0].id, ...result };
}

/**
 * Reconciles open PENDING/WAITING crypto orders with NOWPayments so dropped IPNs auto-fulfill
 * and expired/abandoned invoices transition cleanly to EXPIRED/FAILED instead of cluttering Pending.
 */
export async function reconcilePendingCryptoTransactions(pool, { lookbackDays = 45, batchLimit = 400 } = {}) {
  if (reconcileInFlightPromise) return reconcileInFlightPromise;

  reconcileInFlightPromise = (async () => {
    const stats = {
      checked: 0,
      approved: 0,
      expired: 0,
      failed: 0,
      refunded: 0,
      partially_paid: 0,
      waiting: 0,
      orphan_failed: 0,
      legacy_expired: 0,
      errors: 0,
    };

    try {
      // 1. Mark pre-wallet orphan failures older than 1h cleanly as FAILED
      const orphanRes = await pool.query(`
        UPDATE transactions
        SET status = 'FAILED',
            metadata = COALESCE(metadata, '{}'::jsonb) || '{"error":"orphan_no_payment_id"}'::jsonb
        WHERE status IN ('PENDING', 'WAITING')
          AND expected_amount < 1000
          AND COALESCE(sender_name, '') != 'TELEGRAM_STARS'
          AND (metadata->>'payment_id') IS NULL
          AND created_at < NOW() - INTERVAL '1 hour'
      `);
      stats.orphan_failed = orphanRes.rowCount || 0;

      // 2. Fetch recent PENDING/WAITING USD rows that have a NOWPayments payment_id
      const { rows } = await pool.query(
        `SELECT id, app_user_id, expected_amount, status, transaction_type, creator_id, metadata, created_at
         FROM transactions
         WHERE status IN ('PENDING', 'WAITING')
           AND expected_amount < 1000
           AND (metadata->>'payment_id') IS NOT NULL
           AND created_at >= NOW() - make_interval(days => $1::int)
         ORDER BY COALESCE(metadata->>'np_checked_at', '') ASC, id DESC
         LIMIT $2`,
        [Math.max(1, Math.min(90, Number(lookbackDays) || 45)), Math.max(10, Math.min(1000, Number(batchLimit) || 400))]
      );

      const BATCH_SIZE = 6;
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const chunk = rows.slice(i, i + BATCH_SIZE);
        await Promise.all(
          chunk.map(async (row) => {
            try {
              const res = await syncSingleCryptoTransaction(pool, row);
              stats.checked += 1;
              if (res.db_status === "APPROVED") stats.approved += 1;
              else if (res.db_status === "EXPIRED") stats.expired += 1;
              else if (res.db_status === "FAILED") stats.failed += 1;
              else if (res.db_status === "REFUNDED") stats.refunded += 1;
              else if (res.db_status === "PARTIALLY_PAID") stats.partially_paid += 1;
              else stats.waiting += 1;
            } catch {
              stats.errors += 1;
            }
          })
        );
      }

      // 3. Sweep >lookbackDays legacy zombie crypto rows (expired long past NOWPayments window)
      const legacyRes = await pool.query(
        `UPDATE transactions
         SET status = 'EXPIRED',
             metadata = COALESCE(metadata, '{}'::jsonb) || '{"np_status":"expired_legacy_sweep"}'::jsonb
         WHERE status IN ('PENDING', 'WAITING')
           AND expected_amount < 1000
           AND created_at < NOW() - make_interval(days => $1::int)`,
        [Math.max(30, Number(lookbackDays) || 45)]
      );
      stats.legacy_expired = legacyRes.rowCount || 0;

      if (stats.approved > 0 || stats.expired > 0 || stats.orphan_failed > 0 || stats.legacy_expired > 0) {
        console.log("[CRYPTO RECONCILE]", JSON.stringify(stats));
      }
      return stats;
    } finally {
      reconcileInFlightPromise = null;
    }
  })();

  return reconcileInFlightPromise;
}

// ==========================================
// 2. THE SILENT WEBHOOK (IPN)
// ==========================================
export const cryptoWebhook = async (req, res, pool) => {
  try {
    const sig = req.headers["x-nowpayments-sig"];
    if (!sig) return res.status(400).send("No signature provided");

    if (!process.env.NOWPAYMENTS_IPN_SECRET) {
      console.error("Missing NOWPAYMENTS_IPN_SECRET in .env file");
      return res.status(500).send("Server configuration error");
    }

    const sortedBody = sortObjectKeys(req.body || {});
    const hmac = crypto.createHmac("sha512", process.env.NOWPAYMENTS_IPN_SECRET);
    hmac.update(JSON.stringify(sortedBody));
    const calculatedSig = hmac.digest("hex");

    const sigBuffer = Buffer.from(String(sig), "utf8");
    const calcBuffer = Buffer.from(calculatedSig, "utf8");

    if (sigBuffer.length !== calcBuffer.length || !crypto.timingSafeEqual(sigBuffer, calcBuffer)) {
      console.error("❌ Fake Crypto Webhook Blocked!");
      return res.status(403).send("Invalid signature");
    }

    const { payment_status, order_id } = req.body || {};
    console.log(`🔔 Crypto Webhook Received! Order: ${order_id}, Status: ${payment_status}`);

    if (order_id) {
      await applyNowPaymentsStatus(pool, order_id, req.body || {});
    }

    return res.status(200).send("OK");
  } catch (error) {
    console.error("NOWPayments Webhook Error:", error.message);
    return res.status(500).send("Server Error");
  }
};

// ==========================================
// 3. CHECK TRANSACTION STATUS (For React Polling)
// ==========================================
export const checkCryptoTransaction = async (req, res, pool) => {
  try {
    const { order_id } = req.params;
    const tx = await pool.query(
      `SELECT id, app_user_id, expected_amount, status, transaction_type, creator_id, metadata, created_at
       FROM transactions WHERE id = $1`,
      [order_id]
    );

    if (tx.rows.length === 0) return res.status(404).json({ error: "Transaction not found" });

    let currentStatus = tx.rows[0].status;
    let currentMeta = tx.rows[0].metadata || {};

    if ((currentStatus === "PENDING" || currentStatus === "WAITING") && currentMeta?.payment_id && process.env.NOWPAYMENTS_API_KEY) {
      try {
        const synced = await syncSingleCryptoTransaction(pool, tx.rows[0]);
        if (synced?.db_status) currentStatus = synced.db_status;
        if (currentStatus === "APPROVED") {
          const fresh = await pool.query(`SELECT metadata FROM transactions WHERE id = $1`, [order_id]);
          if (fresh.rows[0]?.metadata) currentMeta = fresh.rows[0].metadata;
        }
      } catch {
        // Silently continue if NOWPayments API fails temporarily
      }
    }

    return res.json({
      success: true,
      status: currentStatus,
      transaction_type: tx.rows[0].transaction_type,
      creator_id: tx.rows[0].creator_id,
      metadata: currentMeta,
      auto_fulfilled: currentMeta?.auto_fulfilled || null,
    });
  } catch (error) {
    console.error("Status Check Error:", error.message);
    return res.status(500).json({ error: "Server error" });
  }
};
