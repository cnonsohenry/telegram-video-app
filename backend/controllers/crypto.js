import axios from "axios";
import crypto from "crypto";
import crmService from "../services/crmService.js";
import { findStarBundleByAmountOrId, creditUserStars, STARS_PER_USD, MIN_STAR_DEPOSIT, MIN_STAR_DEPOSIT_USD } from "../stars.js";
import { createNotification } from "../notifications.js";
import { recordServerBehaviorEvent } from "../behaviorAnalytics.js";

// ==========================================
// 1. GENERATE CRYPTO WALLET ADDRESS
// ==========================================
const VALID_CRYPTO_AMOUNTS_USD = [19, 25, 95, 250];

export const createCryptoPayment = async (req, res, pool) => {
  try {
    const app_user_id = req.user?.id;
    const { 
      amount_usd, 
      crypto_currency, 
      payment_type = 'premium', 
      creator_username, 
      message,
      bundle_id,
      stars_amount
    } = req.body; 

    if (!app_user_id) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    if (!crypto_currency || (payment_type !== 'star_topup' && !amount_usd)) {
      return res.status(400).json({ success: false, error: "Missing required fields" });
    }

    let numericAmount = Number(amount_usd);
    let starBundle = null;
    if (payment_type === 'star_topup') {
      starBundle = findStarBundleByAmountOrId({ bundle_id, stars_amount, amount_usd });
      if (!starBundle || starBundle.stars < MIN_STAR_DEPOSIT || starBundle.price_usd < MIN_STAR_DEPOSIT_USD || starBundle.price_usd > 2000) {
        return res.status(400).json({
          success: false,
          error: `Minimum Star deposit is ${MIN_STAR_DEPOSIT.toLocaleString()} Stars ($${MIN_STAR_DEPOSIT_USD} USD).`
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

    if (payment_type === 'star_topup') {
      orderDescription = `Purchase ${starBundle.stars.toLocaleString()} Stars for User ${app_user_id}`;
    } else if (payment_type === 'creator_sub' || payment_type === 'creator_tip') {
      if (!creator_username) {
        return res.status(400).json({ success: false, error: "Creator username required" });
      }

      // Minimal amount check (NOWPayments network minimal requirement is typically ~$2-$3)
      if (numericAmount < 2 || numericAmount > 1000) {
        return res.status(400).json({ 
          success: false, 
          error: "Crypto payment amount must be between $2 and $1,000 USD." 
        });
      }

      // Look up creator
      const appUserRes = await pool.query(
        "SELECT id, username, display_name FROM app_users WHERE LOWER(username) = LOWER($1)",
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

      creatorId = targetCreator.id;
      if (String(app_user_id) === String(creatorId)) {
        return res.status(400).json({ success: false, error: "You cannot pay yourself" });
      }

      if (payment_type === 'creator_sub') {
        orderDescription = `VIP Subscription to @${targetCreator.username} for User ${app_user_id}`;
      } else {
        orderDescription = `Gift to @${targetCreator.username} from User ${app_user_id}`;
      }
    } else {
      // Platform VIP subscription
      if (!VALID_CRYPTO_AMOUNTS_USD.includes(numericAmount)) {
        return res.status(400).json({ success: false, error: "Invalid subscription package amount" });
      }
    }

    if (!process.env.NOWPAYMENTS_API_KEY) {
      console.error("Missing NOWPAYMENTS_API_KEY in .env file");
      return res.status(500).json({ success: false, error: "Server configuration error" });
    }

    // 1. Log the transaction in your database with metadata and creator link
    const metadata = {
      payment_type,
      stars: starBundle?.stars || null,
      bundle_id: starBundle?.id || null,
      creator_username: targetCreator?.username || null,
      creator_display_name: targetCreator?.display_name || null,
      message: message ? String(message).trim().slice(0, 300) : "",
      duration_days: 30
    };

    const txRes = await pool.query(
      `INSERT INTO transactions (app_user_id, sender_name, expected_amount, status, transaction_type, creator_id, metadata) 
       VALUES ($1, $2, $3, 'PENDING', $4, $5, $6) RETURNING id`,
      [app_user_id, 'CRYPTO', numericAmount, payment_type, creatorId, JSON.stringify(metadata)]
    );
    const orderId = txRes.rows[0].id;

    // 2. Ask NOWPayments to generate a unique wallet address using USD
    const callbackUrl = `${process.env.API_BASE_URL || 'https://naijahomemade.com'}/api/crypto/webhook`;
    const npRes = await axios.post(
      "https://api.nowpayments.io/v1/payment",
      {
        price_amount: numericAmount,
        price_currency: "usd",
        pay_currency: crypto_currency, 
        order_id: orderId.toString(),
        order_description: orderDescription,
        ipn_callback_url: callbackUrl 
      },
      {
        headers: {
          "x-api-key": process.env.NOWPAYMENTS_API_KEY,
          "Content-Type": "application/json"
        }
      }
    );

    metadata.payment_id = npRes.data.payment_id;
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
      metadata: { order_id: orderId, payment_type }
    });

    // 3. Send the Wallet Address and Exact Crypto Amount back to React
    return res.json({
      success: true,
      payment_id: npRes.data.payment_id,
      pay_address: npRes.data.pay_address,
      pay_amount: npRes.data.pay_amount, 
      pay_currency: npRes.data.pay_currency,
      order_id: orderId,
      payment_type,
      creator: targetCreator ? { username: targetCreator.username, display_name: targetCreator.display_name } : null
    });

  } catch (error) {
    const npError = error.response?.data;
    console.error("NOWPayments Create Error:", npError || error.message);
    
    if (npError && npError.code === 'AMOUNT_MINIMAL_ERROR') {
      return res.status(400).json({ 
        success: false, 
        error: "Amount is too low for this coin's network fees. Please select USDT or another coin." 
      });
    }

    res.status(500).json({ success: false, error: "Failed to generate crypto address" });
  }
};

// ==========================================
// HELPER: ORDER FULFILLMENT LOGIC
// ==========================================
export const fulfillCryptoOrder = async (pool, orderId) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const txRes = await client.query(
      `SELECT id, app_user_id, expected_amount, transaction_type, creator_id, metadata, status 
       FROM transactions WHERE id = $1 FOR UPDATE`, 
      [orderId]
    );

    if (txRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return false;
    }

    const tx = txRes.rows[0];
    if (tx.status === 'APPROVED') {
      await client.query('COMMIT');
      return true;
    }

    await client.query(`UPDATE transactions SET status = 'APPROVED' WHERE id = $1`, [orderId]);
    const txType = tx.transaction_type || 'premium';
    let creditedStars = 0;

    if (txType === 'star_topup') {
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
          metadata: { order_id: orderId, bundle_id: tx.metadata?.bundle_id || null }
        });
        creditedStars = starsToCredit;
      }
      console.log(`✅ User ${tx.app_user_id} topped up +${starsToCredit} ⭐ via Crypto ($${tx.expected_amount})!`);
    } else if (txType === 'creator_sub' && tx.creator_id) {
      const starsPaid = Math.round(Number(tx.expected_amount || 0) * STARS_PER_USD);
      await client.query(
        `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
         VALUES ($1, $2, $3, $4, 'active', NOW() + INTERVAL '30 days')
         ON CONFLICT (subscriber_id, creator_id)
         DO UPDATE SET status = 'active', amount_paid = $3, stars_paid = $4, expires_at = NOW() + INTERVAL '30 days'`,
        [tx.app_user_id, tx.creator_id, tx.expected_amount, starsPaid]
      );
      await client.query(
        `INSERT INTO creator_follows (follower_id, creator_id)
         VALUES ($1, $2)
         ON CONFLICT (follower_id, creator_id) DO NOTHING`,
        [tx.app_user_id, tx.creator_id]
      ).catch(() => {});
      console.log(`✅ User ${tx.app_user_id} subscribed to Creator ID ${tx.creator_id} via Crypto ($${tx.expected_amount})!`);
    } else if (txType === 'creator_tip' && tx.creator_id) {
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
        metadata: { order_id: orderId }
      }).catch(() => {});
      console.log(`✅ User ${tx.app_user_id} sent Gift to Creator ID ${tx.creator_id} ($${tx.expected_amount}) via Crypto!`);
    } else {
      // Platform VIP Upgrade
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

    await client.query('COMMIT');

    recordServerBehaviorEvent(pool, {
      userId: tx.app_user_id,
      eventType: "checkout_complete",
      targetType: txType,
      targetId: String(orderId),
      category: "crypto",
      valueNum: Number(tx.expected_amount || 0),
      metadata: { order_id: orderId, credited_stars: creditedStars || 0 }
    });

    if (txType === 'star_topup' && creditedStars > 0) {
      createNotification(pool, {
        userId: tx.app_user_id,
        type: "star_topup",
        title: `+${creditedStars.toLocaleString()} Stars added ⭐`,
        body: "Your crypto payment settled and Stars were credited to your wallet.",
        entityId: String(orderId)
      }).catch(() => {});
    }

    // 🟢 CRM Integration: Record Deal / Revenue & Update User in Twenty CRM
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
            order_id: orderId
          });
        }
      } catch (crmErr) {
        console.error("[CRM-DISPATCH-ERROR]", crmErr.message);
      }
    })();

    return true;
  } catch (dbErr) {
    await client.query('ROLLBACK');
    throw dbErr;
  } finally {
    client.release();
  }
};

// ==========================================
// 2. THE SILENT WEBHOOK (IPN)
// ==========================================
export const cryptoWebhook = async (req, res, pool) => {
  try {
    const sig = req.headers['x-nowpayments-sig'];
    if (!sig) return res.status(400).send("No signature provided");

    if (!process.env.NOWPAYMENTS_IPN_SECRET) {
      console.error("Missing NOWPAYMENTS_IPN_SECRET in .env file");
      return res.status(500).send("Server configuration error");
    }

    const sortedBody = Object.keys(req.body).sort().reduce((acc, key) => {
      acc[key] = req.body[key];
      return acc;
    }, {});

    const hmac = crypto.createHmac('sha512', process.env.NOWPAYMENTS_IPN_SECRET);
    hmac.update(JSON.stringify(sortedBody));
    const calculatedSig = hmac.digest('hex');

    const sigBuffer = Buffer.from(sig, 'utf8');
    const calcBuffer = Buffer.from(calculatedSig, 'utf8');

    if (sigBuffer.length !== calcBuffer.length || !crypto.timingSafeEqual(sigBuffer, calcBuffer)) {
      console.error("❌ Fake Crypto Webhook Blocked!");
      return res.status(403).send("Invalid signature");
    }

    const { payment_status, order_id } = req.body;
    console.log(`🔔 Crypto Webhook Received! Order: ${order_id}, Status: ${payment_status}`);

    if (payment_status === 'finished' || payment_status === 'confirmed') {
      await fulfillCryptoOrder(pool, order_id);
    }

    res.status(200).send("OK");
  } catch (error) {
    console.error("NOWPayments Webhook Error:", error.message);
    res.status(500).send("Server Error");
  }
};

// ==========================================
// 3. CHECK TRANSACTION STATUS (For React Polling)
// ==========================================
export const checkCryptoTransaction = async (req, res, pool) => {
  try {
    const { order_id } = req.params;
    const tx = await pool.query(
      `SELECT id, status, transaction_type, creator_id, expected_amount, metadata 
       FROM transactions WHERE id = $1`, 
      [order_id]
    );
    
    if (tx.rows.length === 0) return res.status(404).json({ error: "Transaction not found" });

    let currentStatus = tx.rows[0].status;

    // Fallback: If still PENDING and payment_id is recorded, check NOWPayments status directly
    const paymentId = tx.rows[0].metadata?.payment_id;
    if (currentStatus === 'PENDING' && paymentId && process.env.NOWPAYMENTS_API_KEY) {
      try {
        const npCheck = await axios.get(
          `https://api.nowpayments.io/v1/payment/${paymentId}`,
          {
            headers: { "x-api-key": process.env.NOWPAYMENTS_API_KEY },
            timeout: 6000
          }
        );
        const npStatus = npCheck.data?.payment_status;
        if (npStatus === 'finished' || npStatus === 'confirmed') {
          await fulfillCryptoOrder(pool, order_id);
          currentStatus = 'APPROVED';
        }
      } catch (checkErr) {
        // Silently continue if NOWPayments check fails
      }
    }
    
    res.json({ 
      success: true, 
      status: currentStatus,
      transaction_type: tx.rows[0].transaction_type,
      creator_id: tx.rows[0].creator_id,
      metadata: tx.rows[0].metadata
    });
  } catch (error) {
    console.error("Status Check Error:", error.message);
    res.status(500).json({ error: "Server error" });
  }
};