import "dotenv/config";
import axios from "axios";
import { findStarBundleByAmountOrId, creditUserStars, STARS_PER_USD, MIN_STAR_DEPOSIT, MIN_STAR_DEPOSIT_USD } from "../stars.js";
import { createNotification } from "../notifications.js";
import { recordServerBehaviorEvent } from "../behaviorAnalytics.js";

const VALID_AMOUNTS = [1, 2, 5, 10, 19, 20, 25, 50, 95, 100, 250, 1500, 3000, 7500, 15000, 25000, 30000, 75000, 125000, 150000, 250000];
const NGN_TO_STARS_MAP = {
  15000: 1000,
  25000: 1700,
  30000: 2000,
  75000: 5000,
  125000: 9000,
  150000: 10000,
  250000: 17000
};

export const verifyPayment = async (req, res, pool) => {
  try {
    const app_user_id = req.user?.id;
    const { sender_name, amount, payment_type = "premium", bundle_id, stars_amount } = req.body;

    if (!app_user_id) {
      return res.status(401).json({ success: false, error: "Authentication required" });
    }

    if (!sender_name || !sender_name.trim() || !amount) {
      return res.status(400).json({ success: false, error: "Missing required fields" });
    }

    const numericAmount = Number(amount);
    if (!VALID_AMOUNTS.includes(numericAmount)) {
      return res.status(400).json({ success: false, error: "Invalid payment package amount" });
    }

    const cleanSenderName = sender_name.trim().slice(0, 100);
    const isStarTopup = payment_type === "star_topup";
    let starsToCredit = 0;
    if (isStarTopup) {
      const bundle = findStarBundleByAmountOrId({
        bundle_id,
        stars_amount,
        amount_usd: numericAmount <= 2000 ? numericAmount : undefined
      });
      starsToCredit = NGN_TO_STARS_MAP[numericAmount] || bundle?.stars || 0;
      if (!starsToCredit || starsToCredit < MIN_STAR_DEPOSIT) {
        return res.status(400).json({
          success: false,
          error: `Minimum Star deposit is ${MIN_STAR_DEPOSIT.toLocaleString()} Stars (₦15,000 / $${MIN_STAR_DEPOSIT_USD}).`
        });
      }
    }

    // 1. Log or update the attempt in the database
    const txMeta = JSON.stringify({ payment_type, bundle_id: bundle_id || null, stars: starsToCredit || 0 });
    let txRes = await pool.query(
      `SELECT id FROM transactions WHERE app_user_id = $1 AND status = 'PENDING' ORDER BY id DESC LIMIT 1`,
      [app_user_id]
    );

    if (txRes.rowCount === 0) {
      await pool.query(
        `INSERT INTO transactions (app_user_id, sender_name, expected_amount, transaction_type, metadata)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          app_user_id,
          cleanSenderName,
          numericAmount,
          isStarTopup ? "star_topup" : "premium",
          txMeta
        ]
      );
      recordServerBehaviorEvent(pool, {
        req,
        userId: app_user_id,
        eventType: "checkout_start",
        targetType: isStarTopup ? "star_pack" : "plan",
        targetId: bundle_id || String(numericAmount),
        category: "bank_transfer",
        valueNum: numericAmount,
        metadata: { payment_type, stars: starsToCredit || 0 }
      });
    } else {
      await pool.query(
        `UPDATE transactions SET sender_name = $1, expected_amount = $2, transaction_type = $3, metadata = $4 WHERE id = $5`,
        [cleanSenderName, numericAmount, isStarTopup ? "star_topup" : "premium", txMeta, txRes.rows[0].id]
      );
    }

    // 2. Ping the Python AI Engine running on port 8000
    const pythonRes = await axios.post(`${process.env.PYTHON_SERVICE_URL}/api/verify-transfer`, {
      sender_name: cleanSenderName,
      expected_amount: numericAmount.toString()
    }, { timeout: 10000 });

    const engineData = pythonRes.data;

    // 3. Process the AI's decision
    if (engineData.status === 'success') {
      const client = await pool.connect();
      let newStarBalance = null;
      try {
        await client.query('BEGIN');
        const updRes = await client.query(
          `UPDATE transactions SET status = 'APPROVED' WHERE app_user_id = $1 AND status = 'PENDING' RETURNING id`,
          [app_user_id]
        );
        const approvedTxId = updRes.rows[0]?.id || null;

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
          title: `+${starsToCredit.toLocaleString()} Stars added ⭐`,
          body: `Your bank transfer was verified. New balance: ${(newStarBalance || 0).toLocaleString()} ⭐.`,
          entityId: String(app_user_id)
        }).catch(() => {});
      }

      recordServerBehaviorEvent(pool, {
        req,
        userId: app_user_id,
        eventType: "checkout_complete",
        targetType: isStarTopup ? "star_pack" : "plan",
        targetId: bundle_id || String(numericAmount),
        category: "bank_transfer",
        valueNum: numericAmount,
        metadata: { payment_type, stars_credited: starsToCredit || 0 }
      });

      return res.json({
        success: true,
        payment_type: isStarTopup ? "star_topup" : "premium",
        stars_credited: starsToCredit || 0,
        stars_balance: newStarBalance,
        message: isStarTopup
          ? `Payment verified! +${starsToCredit.toLocaleString()} ⭐ added to your Stars wallet.`
          : "Payment verified successfully! Welcome to Premium.",
        extractedName: engineData.extracted_name
      });
    } else {
      // ⏳ Still waiting for the bank email to arrive...
      return res.json({
        success: false,
        status: 'pending',
        message: engineData.message || "Payment matching in progress..."
      });
    }
  } catch (error) {
    console.error("Payment Bridge Error:", error.message);
    res.status(500).json({ success: false, message: "Internal server error connecting to billing engine." });
  }
};