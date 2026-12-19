import "dotenv/config";
import axios from "axios";
import {
  findStarBundleByAmountOrId,
  creditUserStars,
  sanitizeAutoFulfill,
  applyAutoFulfillAfterTopup,
  STARS_PER_USD,
  MIN_STAR_DEPOSIT,
  MIN_STAR_DEPOSIT_USD
} from "../stars.js";
import { getBankTransferSettings } from "../paymentSettings.js";
import { createNotification } from "../notifications.js";
import { recordServerBehaviorEvent } from "../behaviorAnalytics.js";

const VALID_AMOUNTS = [
  1, 2, 3, 5, 10, 12, 19, 20, 25, 50, 75, 95, 100, 180, 250,
  1500, 3000, 3500, 6000, 7500, 12000, 14000, 15000, 24000, 25000,
  30000, 60000, 75000, 90000, 120000, 125000, 150000, 215000, 250000
];
const NGN_TO_STARS_MAP = {
  3500: 300,
  6000: 500,
  12000: 1000,
  14000: 1200,
  15000: 1000,
  24000: 2000,
  25000: 1700,
  30000: 2000,
  60000: 5000,
  75000: 5000,
  90000: 7500,
  120000: 10000,
  125000: 9000,
  150000: 10000,
  215000: 18000,
  250000: 17000
};

export const verifyPayment = async (req, res, pool) => {
  try {
    const app_user_id = req.user?.id;
    const { sender_name, amount, payment_type = "premium", bundle_id, stars_amount, auto_fulfill } = req.body;

    if (!app_user_id) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    if (!sender_name || !sender_name.trim() || !amount) {
      return res.status(400).json({ success: false, error: "Missing required fields" });
    }

    const numericAmount = Math.round(Number(amount));
    const bankSettings = await getBankTransferSettings(pool).catch(() => ({ ngn_per_usd: 1200 }));
    const ngnRate = Math.max(500, Number(bankSettings?.ngn_per_usd || 1200));

    const cleanSenderName = sender_name.trim().slice(0, 100);
    const isStarTopup = payment_type === "star_topup";
    const cleanAutoFulfill = sanitizeAutoFulfill(auto_fulfill);
    let starsToCredit = 0;

    if (isStarTopup) {
      const bundle = findStarBundleByAmountOrId({
        bundle_id,
        stars_amount,
        amount_usd: numericAmount <= 2000 ? numericAmount : undefined
      });
      if (NGN_TO_STARS_MAP[numericAmount]) {
        starsToCredit = NGN_TO_STARS_MAP[numericAmount];
      } else if (bundle?.stars && numericAmount >= Math.round((bundle.stars / STARS_PER_USD) * ngnRate * 0.9)) {
        starsToCredit = bundle.stars;
      } else if (numericAmount >= 3000 && numericAmount <= 500000) {
        starsToCredit = Math.round((numericAmount / ngnRate) * STARS_PER_USD);
      }
      if (!starsToCredit || starsToCredit < MIN_STAR_DEPOSIT) {
        return res.status(400).json({
          success: false,
          error: `Minimum Star deposit is ${MIN_STAR_DEPOSIT.toLocaleString()} Stars (₦3,500 / $${MIN_STAR_DEPOSIT_USD}).`
        });
      }
    } else if (!VALID_AMOUNTS.includes(numericAmount)) {
      return res.status(400).json({ success: false, error: "Invalid payment package amount" });
    }

    // 1. Log or update the bank transfer attempt in the database
    const txMetaObj = {
      payment_type,
      gateway: "bank_transfer",
      bundle_id: bundle_id || null,
      stars: starsToCredit || 0,
      ...(cleanAutoFulfill ? { auto_fulfill: cleanAutoFulfill } : {})
    };
    const txMeta = JSON.stringify(txMetaObj);
    let txRes = await pool.query(
      `SELECT id FROM transactions
       WHERE app_user_id = $1 AND status = 'PENDING' AND expected_amount >= 1000
       ORDER BY id DESC LIMIT 1`,
      [app_user_id]
    );

    let pendingTxId = txRes.rows[0]?.id || null;
    if (!pendingTxId) {
      const ins = await pool.query(
        `INSERT INTO transactions (app_user_id, sender_name, expected_amount, transaction_type, metadata)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         RETURNING id`,
        [
          app_user_id,
          cleanSenderName,
          numericAmount,
          isStarTopup ? "star_topup" : "premium",
          txMeta
        ]
      );
      pendingTxId = ins.rows[0]?.id || null;
      recordServerBehaviorEvent(pool, {
        req,
        userId: app_user_id,
        eventType: "checkout_start",
        targetType: isStarTopup ? "star_pack" : "plan",
        targetId: bundle_id || String(numericAmount),
        category: "bank_transfer",
        valueNum: numericAmount,
        metadata: { payment_type, stars: starsToCredit || 0, order_id: pendingTxId }
      });
    } else {
      await pool.query(
        `UPDATE transactions SET sender_name = $1, expected_amount = $2, transaction_type = $3, metadata = $4::jsonb WHERE id = $5`,
        [cleanSenderName, numericAmount, isStarTopup ? "star_topup" : "premium", txMeta, pendingTxId]
      );
    }

    // 2. Ping the Python AI Bank Alert Engine (gracefully stays PENDING for Admin 1-click approve if engine is busy)
    let engineData = { status: "pending", message: "Transfer logged! Auto-checking bank alert — tap Re-Check in 30s or wait for instant confirmation." };
    if (process.env.PYTHON_SERVICE_URL) {
      try {
        const pythonRes = await axios.post(`${process.env.PYTHON_SERVICE_URL}/api/verify-transfer`, {
          sender_name: cleanSenderName,
          expected_amount: numericAmount.toString()
        }, { timeout: 10000 });
        if (pythonRes?.data) engineData = pythonRes.data;
      } catch (pyErr) {
        console.warn("[BANK VERIFY ENGINE FALLBACK]", pyErr.message);
      }
    }

    // 3. Process the AI's decision
    if (engineData.status === 'success') {
      const client = await pool.connect();
      let newStarBalance = null;
      let autoFulfilled = null;
      try {
        await client.query('BEGIN');
        const updRes = await client.query(
          `UPDATE transactions SET status = 'APPROVED' WHERE id = $1 AND status = 'PENDING' RETURNING id, metadata`,
          [pendingTxId]
        );
        const approvedTxId = updRes.rows[0]?.id || pendingTxId;

        if (isStarTopup && starsToCredit > 0) {
          const credit = await creditUserStars(client, {
            userId: app_user_id,
            stars: starsToCredit,
            txType: "topup_bank",
            title: `Purchased ${starsToCredit.toLocaleString()} Stars (Bank Transfer)`,
            referenceId: approvedTxId ? String(approvedTxId) : `bank_${Date.now()}`,
            usdEquivalent: Number((starsToCredit / STARS_PER_USD).toFixed(2)),
            metadata: { ngn_amount: numericAmount, bundle_id: bundle_id || null }
          });
          newStarBalance = credit.balance_after;
          if (cleanAutoFulfill) {
            autoFulfilled = await applyAutoFulfillAfterTopup(client, {
              userId: app_user_id,
              autoFulfill: cleanAutoFulfill,
              txId: approvedTxId
            });
            if (autoFulfilled) {
              if (autoFulfilled.balance_after != null) newStarBalance = autoFulfilled.balance_after;
              await client.query(
                `UPDATE transactions SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb WHERE id = $2`,
                [JSON.stringify({ auto_fulfilled: autoFulfilled }), approvedTxId]
              );
            }
          }
        } else {
          await client.query(
            `UPDATE app_users SET is_premium = TRUE WHERE id = $1`,
            [app_user_id]
          );

          // Auto-subscribe user to official @naijaxxx VIP creator
          try {
            const mainCreator = await client.query(
              "SELECT id FROM app_users WHERE id = 458 OR LOWER(username) = 'naijaxxx' LIMIT 1"
            );
            if (mainCreator.rows.length > 0) {
              await client.query(
                `INSERT INTO creator_subscriptions (subscriber_id, creator_id, amount_paid, stars_paid, status, expires_at)
                 VALUES ($1, $2, $3, $4, 'active', NOW() + INTERVAL '30 days')
                 ON CONFLICT (subscriber_id, creator_id) DO UPDATE
                 SET status = 'active', amount_paid = $3, stars_paid = $4, expires_at = NOW() + INTERVAL '30 days'`,
                [app_user_id, mainCreator.rows[0].id, numericAmount, numericAmount <= 500 ? Math.round(numericAmount * STARS_PER_USD) : 0]
              );
            }
          } catch (subErr) {
            console.warn("[VERIFY-PAYMENT] Creator subscription notice:", subErr.message);
          }
        }

        await client.query('COMMIT');
      } catch (dbErr) {
        await client.query('ROLLBACK');
        throw dbErr;
      } finally {
        client.release();
      }

      if (isStarTopup && starsToCredit > 0) {
        createNotification(pool, {
          userId: app_user_id,
          type: "star_topup",
          title: autoFulfilled?.fulfilled
            ? `Unlocked: ${autoFulfilled.label} ✅`
            : `+${starsToCredit.toLocaleString()} Stars added ⭐`,
          body: autoFulfilled?.fulfilled
            ? `Your bank transfer was verified and ${autoFulfilled.label} is now active.`
            : `Your bank transfer was verified. New balance: ${(newStarBalance || 0).toLocaleString()} ⭐.`,
          entityId: String(pendingTxId || app_user_id)
        }).catch(() => {});
      }

      recordServerBehaviorEvent(pool, {
        req,
        userId: app_user_id,
        eventType: "checkout_complete",
        targetType: autoFulfilled?.fulfilled ? autoFulfilled.type : (isStarTopup ? "star_pack" : "plan"),
        targetId: bundle_id || String(numericAmount),
        category: "bank_transfer",
        valueNum: numericAmount,
        metadata: { payment_type, stars_credited: starsToCredit || 0, auto_fulfilled: autoFulfilled }
      });

      return res.json({
        success: true,
        order_id: pendingTxId,
        payment_type: isStarTopup ? "star_topup" : "premium",
        stars_credited: starsToCredit || 0,
        stars_balance: newStarBalance,
        auto_fulfilled: autoFulfilled,
        message: autoFulfilled?.fulfilled
          ? `Payment verified! ${autoFulfilled.label} is unlocked now.`
          : isStarTopup
            ? `Payment verified! +${starsToCredit.toLocaleString()} ⭐ added to your Stars wallet.`
            : "Payment verified successfully! Welcome to Premium.",
        extractedName: engineData.extracted_name
      });
    } else {
      // ⏳ Still waiting for bank alert (or admin manual approval in AdminDashboard)
      return res.json({
        success: false,
        status: 'pending',
        order_id: pendingTxId,
        message: engineData.message || "Transfer submitted! Waiting for your bank alert — tap Check Again in 30s or wait for auto-approval."
      });
    }
  } catch (error) {
    console.error("Payment Bridge Error:", error.message);
    res.status(500).json({ success: false, message: "Internal server error connecting to billing engine." });
  }
};