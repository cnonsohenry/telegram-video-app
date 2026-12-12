/* =======================================================
   Backend: Creator Monetization Reconciliation & Paywall Audit
   File: backend/creatorMonetizationAudit.js
======================================================= */
import {
  STARS_PER_USD,
  MIN_STAR_DEPOSIT,
  MIN_CREATOR_SUB_STARS,
  MAX_CREATOR_SUB_STARS,
  VIP_STAR_PACKAGES,
  STANDARD_CREATOR_TIERS,
} from "./stars.js";

function toNum(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

function pct(part, total, decimals = 1) {
  const t = toNum(total);
  if (t <= 0) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((toNum(part) / t) * 100 * factor) / factor;
}

/**
 * Computes a complete live reconciliation of all monetized creators against:
 * 1. Verification & 18+ KYC eligibility
 * 2. VIP subscription pricing & tier configuration (plus PPV star mapping)
 * 3. Content readiness (VIP clip availability behind active paywalls)
 * 4. Paid conversions, realized revenue, and earned_stars ledger parity
 * 5. Paywall revenue efficiency funnel over the requested lookback window
 *
 * Uses strictly indexed numeric joins and narrow CTEs (no OR + ::text casts).
 */
export async function fetchCreatorMonetizationReconciliation(pool, { days = 30 } = {}) {
  const safeDays = Math.max(1, Math.min(365, Math.round(Number(days) || 30)));

  const [
    eligibilityRes,
    kycPipelineRes,
    pricingRes,
    tierBandsRes,
    contentRes,
    subsRes,
    txAllRes,
    txWinRes,
    tipsPpvLedgerRes,
    funnelRes,
    uncapturedRes,
    topDemandRes,
    ineligibleListRes,
    manualKycListRes,
    unverifiedVipListRes,
    compedStaleSubsRes,
    convertingListRes,
  ] = await Promise.all([
    // 1. Creator eligibility & verification matrix
    pool.query(`
      WITH verified_kyc_users AS (
        SELECT DISTINCT user_id FROM creator_kyc_requests WHERE status = 'verified'
      ),
      creators AS (
        SELECT
          u.id,
          COALESCE(u.is_managed, FALSE) AS is_managed,
          COALESCE(u.is_creator, FALSE) AS is_creator,
          COALESCE(u.is_verified, FALSE) AS is_verified,
          COALESCE(u.email_verified, FALSE) AS email_verified,
          COALESCE(u.kyc_status, 'none') AS kyc_status,
          COALESCE(u.is_banned, FALSE) AS is_banned,
          COALESCE(u.subscription_price, 0)::numeric AS subscription_price,
          u.role,
          (vk.user_id IS NOT NULL) AS has_kyc_doc
        FROM app_users u
        LEFT JOIN verified_kyc_users vk ON vk.user_id = u.id
        WHERE (u.is_creator = TRUE OR u.is_managed = TRUE OR COALESCE(u.subscription_price, 0) > 0)
          AND COALESCE(u.is_userbot, FALSE) = FALSE
      )
      SELECT
        COUNT(*)::int AS total_creators,
        COUNT(*) FILTER (WHERE is_managed)::int AS managed_creators,
        COUNT(*) FILTER (WHERE NOT is_managed)::int AS web_creators,
        COUNT(*) FILTER (WHERE subscription_price > 0)::int AS monetized_creators,
        COUNT(*) FILTER (WHERE subscription_price = 0)::int AS free_creators,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND is_managed AND NOT is_banned)::int AS managed_monetized,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND NOT is_banned AND email_verified AND is_verified AND kyc_status = 'verified')::int AS verified_web_monetized,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND NOT is_banned AND email_verified AND is_verified AND kyc_status = 'verified' AND has_kyc_doc)::int AS verified_web_with_kyc_doc,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND NOT is_banned AND email_verified AND is_verified AND kyc_status = 'verified' AND NOT has_kyc_doc)::int AS verified_web_manual_override,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND role != 'admin' AND (is_banned OR NOT email_verified OR NOT is_verified OR kyc_status != 'verified'))::int AS ineligible_monetized_total,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND role != 'admin' AND NOT is_banned AND email_verified AND (NOT is_verified OR kyc_status != 'verified'))::int AS unverified_email_verified,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND role != 'admin' AND NOT is_banned AND NOT email_verified)::int AS unverified_email_unverified,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND is_banned)::int AS banned_monetized
      FROM creators
    `),

    // 2. KYC queue & verified non-creator funnel leakage
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM creator_kyc_requests WHERE status = 'pending') AS pending_kyc_requests,
        (SELECT COUNT(*)::int FROM creator_kyc_requests WHERE status = 'verified') AS approved_kyc_requests,
        (SELECT COUNT(*)::int FROM creator_kyc_requests WHERE status = 'rejected') AS rejected_kyc_requests,
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_managed, FALSE) = FALSE AND COALESCE(is_userbot, FALSE) = FALSE AND kyc_status = 'verified' AND COALESCE(is_creator, FALSE) = FALSE) AS verified_not_yet_creator,
        (SELECT COUNT(*)::int FROM app_users WHERE COALESCE(is_managed, FALSE) = FALSE AND COALESCE(is_userbot, FALSE) = FALSE AND kyc_status = 'verified' AND is_creator = TRUE AND COALESCE(subscription_price, 0) = 0) AS verified_web_free_creators
    `),

    // 3. Pricing statistics across monetized creators
    pool.query(`
      SELECT
        COALESCE(MIN(subscription_price), 0)::int AS min_price_stars,
        COALESCE(MAX(subscription_price), 0)::int AS max_price_stars,
        COALESCE(ROUND(AVG(subscription_price)), 0)::int AS avg_price_stars,
        COALESCE(ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY subscription_price)), 0)::int AS median_price_stars,
        COUNT(DISTINCT subscription_price) FILTER (WHERE is_managed = TRUE)::int AS distinct_price_points_managed,
        COUNT(DISTINCT subscription_price) FILTER (WHERE COALESCE(is_managed, FALSE) = FALSE)::int AS distinct_price_points_web,
        COUNT(*) FILTER (WHERE subscription_price < ${MIN_CREATOR_SUB_STARS})::int AS below_min_stars_floor,
        COUNT(*) FILTER (WHERE subscription_price < ${MIN_STAR_DEPOSIT})::int AS below_min_deposit,
        COUNT(*) FILTER (WHERE subscription_price < 1800)::int AS below_crypto_min,
        COUNT(*) FILTER (WHERE subscription_price > 3500)::int AS above_3500_stars
      FROM app_users
      WHERE (is_creator = TRUE OR is_managed = TRUE OR COALESCE(subscription_price, 0) > 0)
        AND COALESCE(is_userbot, FALSE) = FALSE
        AND COALESCE(subscription_price, 0) > 0
    `),

    // 4. Tier band distribution
    pool.query(`
      SELECT
        CASE
          WHEN subscription_price < ${MIN_CREATOR_SUB_STARS} THEN 'below_500'
          WHEN subscription_price < ${MIN_STAR_DEPOSIT} THEN '500_999'
          WHEN subscription_price = ${MIN_STAR_DEPOSIT} THEN '1000'
          WHEN subscription_price < 1800 THEN '1001_1799'
          WHEN subscription_price <= 2000 THEN '1800_2000'
          WHEN subscription_price <= 3000 THEN '2001_3000'
          WHEN subscription_price <= 3500 THEN '3001_3500'
          ELSE 'above_3500'
        END AS band,
        COUNT(*) FILTER (WHERE is_managed = TRUE)::int AS managed_count,
        COUNT(*) FILTER (WHERE COALESCE(is_managed, FALSE) = FALSE)::int AS web_count,
        COUNT(*)::int AS total_count
      FROM app_users
      WHERE (is_creator = TRUE OR is_managed = TRUE OR COALESCE(subscription_price, 0) > 0)
        AND COALESCE(is_userbot, FALSE) = FALSE
        AND COALESCE(subscription_price, 0) > 0
      GROUP BY 1
    `),

    // 5. Content readiness (VIP clips behind paywalls) using split indexed numeric joins
    pool.query(`
      WITH v_agg AS (
        SELECT
          v.uploader_id,
          COUNT(*)::int AS total_vids,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(v.category, '')) = 'premium')::int AS vip_vids,
          COUNT(*) FILTER (WHERE COALESCE(v.duration, 0) > 90)::int AS over_90s_vids,
          COALESCE(SUM(v.views), 0)::bigint AS total_views,
          COALESCE(SUM(v.views) FILTER (WHERE LOWER(COALESCE(v.category, '')) = 'premium'), 0)::bigint AS vip_views
        FROM videos v
        WHERE v.uploader_id IS NOT NULL
        GROUP BY v.uploader_id
      ),
      c_stats AS (
        SELECT
          u.id,
          COALESCE(u.is_managed, FALSE) AS is_managed,
          COALESCE(u.subscription_price, 0)::numeric AS subscription_price,
          COALESCE(u.is_verified, FALSE) AS is_verified,
          COALESCE(u.email_verified, FALSE) AS email_verified,
          COALESCE(u.kyc_status, 'none') AS kyc_status,
          COALESCE(u.is_banned, FALSE) AS is_banned,
          u.role,
          COALESCE(v1.total_vids, 0) + COALESCE(v2.total_vids, 0) AS total_vids,
          COALESCE(v1.vip_vids, 0) + COALESCE(v2.vip_vids, 0) AS vip_vids,
          COALESCE(v1.over_90s_vids, 0) + COALESCE(v2.over_90s_vids, 0) AS over_90s_vids,
          COALESCE(v1.vip_views, 0) + COALESCE(v2.vip_views, 0) AS vip_views
        FROM app_users u
        LEFT JOIN v_agg v1 ON v1.uploader_id = u.id::bigint
        LEFT JOIN v_agg v2 ON u.telegram_user_id IS NOT NULL AND u.telegram_user_id != u.id::bigint AND v2.uploader_id = u.telegram_user_id
        WHERE (u.is_creator = TRUE OR u.is_managed = TRUE OR COALESCE(u.subscription_price, 0) > 0)
          AND COALESCE(u.is_userbot, FALSE) = FALSE
      )
      SELECT
        COUNT(*) FILTER (WHERE subscription_price > 0 AND vip_vids >= 3)::int AS healthy_vip_3plus,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND vip_vids BETWEEN 1 AND 2)::int AS thin_vip_1_2,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND vip_vids = 0)::int AS empty_paywall_0_vip,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND total_vids = 0)::int AS zero_any_videos,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND is_managed AND vip_vids = 0)::int AS managed_empty_paywall,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND NOT is_managed AND vip_vids = 0)::int AS web_empty_paywall,
        COUNT(*) FILTER (WHERE subscription_price > 0 AND is_managed AND vip_vids = 0 AND over_90s_vids > 0)::int AS managed_over_90s_not_vip,
        COALESCE(SUM(vip_vids) FILTER (WHERE subscription_price > 0), 0)::int AS monetized_vip_videos,
        COALESCE(SUM(vip_views) FILTER (WHERE subscription_price > 0), 0)::bigint AS monetized_vip_views,
        COUNT(*) FILTER (WHERE NOT is_managed AND role != 'admin' AND (NOT is_verified OR kyc_status != 'verified' OR NOT email_verified) AND vip_vids > 0)::int AS unverified_web_creators_with_vip,
        COALESCE(SUM(vip_vids) FILTER (WHERE NOT is_managed AND role != 'admin' AND (NOT is_verified OR kyc_status != 'verified' OR NOT email_verified)), 0)::int AS unverified_web_vip_videos_total,
        COUNT(*) FILTER (WHERE subscription_price = 0 AND vip_vids > 0)::int AS free_creators_with_vip_videos,
        COALESCE(SUM(vip_vids) FILTER (WHERE subscription_price = 0), 0)::int AS free_creators_vip_videos_total
      FROM c_stats
    `),

    // 6. Creator subscriptions audit
    pool.query(`
      SELECT
        COUNT(*)::int AS total_rows,
        COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()))::int AS active_subs_valid,
        COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) AND (COALESCE(amount_paid, 0) > 0 OR COALESCE(stars_paid, 0) > 0))::int AS active_subs_paid,
        COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) AND COALESCE(amount_paid, 0) = 0 AND COALESCE(stars_paid, 0) = 0)::int AS active_subs_comped_zero,
        COUNT(*) FILTER (WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= NOW())::int AS stale_expired_marked_active,
        COUNT(DISTINCT creator_id) FILTER (WHERE COALESCE(amount_paid, 0) > 0 OR COALESCE(stars_paid, 0) > 0)::int AS converting_creators_all_time,
        COUNT(DISTINCT creator_id) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) AND (COALESCE(amount_paid, 0) > 0 OR COALESCE(stars_paid, 0) > 0))::int AS converting_creators_active,
        ROUND(COALESCE(SUM(amount_paid), 0)::numeric, 2)::float AS sub_table_paid_usd,
        COALESCE(SUM(stars_paid), 0)::bigint AS sub_table_paid_stars
      FROM creator_subscriptions
    `),

    // 7. Approved transactions all-time
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE transaction_type = 'creator_sub')::int AS creator_sub_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE transaction_type = 'creator_sub'), 0)::numeric, 2)::float AS creator_sub_usd,
        COUNT(*) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount < 1000)::int AS platform_vip_crypto_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount < 1000), 0)::numeric, 2)::float AS platform_vip_crypto_usd,
        COUNT(*) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount >= 1000)::int AS platform_vip_ngn_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount >= 1000), 0)::numeric, 2)::float AS platform_vip_ngn_sum,
        COUNT(*) FILTER (WHERE transaction_type = 'star_topup')::int AS star_topup_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE transaction_type = 'star_topup'), 0)::numeric, 2)::float AS star_topup_usd,
        COUNT(*) FILTER (WHERE transaction_type = 'video_unlock')::int AS ppv_unlock_tx_count,
        COUNT(DISTINCT app_user_id)::int AS unique_buyers_all_time,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE expected_amount < 1000), 0)::numeric, 2)::float AS total_usd,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE expected_amount >= 1000), 0)::numeric, 2)::float AS total_ngn
      FROM transactions
      WHERE status = 'APPROVED'
    `),

    // 8. Approved transactions in window
    pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE transaction_type = 'creator_sub')::int AS creator_sub_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE transaction_type = 'creator_sub'), 0)::numeric, 2)::float AS creator_sub_usd,
        COUNT(*) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount < 1000)::int AS platform_vip_crypto_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount < 1000), 0)::numeric, 2)::float AS platform_vip_crypto_usd,
        COUNT(*) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount >= 1000)::int AS platform_vip_ngn_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE COALESCE(transaction_type, 'premium') = 'premium' AND expected_amount >= 1000), 0)::numeric, 2)::float AS platform_vip_ngn_sum,
        COUNT(*) FILTER (WHERE transaction_type = 'star_topup')::int AS star_topup_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE transaction_type = 'star_topup'), 0)::numeric, 2)::float AS star_topup_usd,
        COUNT(*)::int AS total_approved_txns,
        COUNT(DISTINCT app_user_id)::int AS unique_buyers_window,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE expected_amount < 1000), 0)::numeric, 2)::float AS total_usd,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE expected_amount >= 1000), 0)::numeric, 2)::float AS total_ngn
      FROM transactions
      WHERE status = 'APPROVED'
        AND created_at >= NOW() - make_interval(days => $1::int)`,
      [safeDays]
    ),

    // 9. Tips, PPV unlocks, Star ledger & earned_stars parity
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM creator_tips) AS tips_count,
        (SELECT COALESCE(SUM(stars_amount), 0)::bigint FROM creator_tips) AS tips_stars,
        (SELECT ROUND(COALESCE(SUM(usd_value), 0)::numeric, 2)::float FROM creator_tips) AS tips_usd,
        (SELECT COUNT(*)::int FROM creator_tips WHERE sender_id::bigint = creator_id) AS self_tip_count,
        (SELECT COUNT(*)::int FROM premium_video_unlocks) AS ppv_unlocks_count,
        (SELECT COALESCE(SUM(stars_paid), 0)::bigint FROM premium_video_unlocks) AS ppv_unlocks_stars,
        (SELECT COUNT(*)::int FROM star_ledger) AS star_ledger_rows,
        (SELECT COUNT(*)::int FROM app_users WHERE (is_creator = TRUE OR is_managed = TRUE) AND COALESCE(earned_stars, 0) > 0) AS creators_with_earned_stars,
        (SELECT COALESCE(SUM(earned_stars), 0)::bigint FROM app_users WHERE is_creator = TRUE OR is_managed = TRUE) AS sum_earned_stars
    `),

    // 10. Paywall & Monetization behavioral funnel in window
    pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE event_type = 'ppv_modal_open')::int AS ppv_modal_opens,
        COUNT(*) FILTER (WHERE event_type = 'subscribe_modal_open')::int AS subscribe_modal_opens,
        COUNT(*) FILTER (WHERE event_type = 'star_store_open')::int AS star_store_opens,
        COUNT(*) FILTER (WHERE event_type = 'tip_modal_open')::int AS tip_modal_opens,
        COUNT(*) FILTER (WHERE event_type IN ('paywall_view', 'ppv_modal_open', 'subscribe_modal_open', 'star_store_open', 'tip_modal_open'))::int AS total_monetization_intents,
        COUNT(DISTINCT COALESCE(user_id::text, session_id)) FILTER (WHERE event_type IN ('paywall_view', 'ppv_modal_open', 'subscribe_modal_open', 'star_store_open', 'tip_modal_open'))::int AS unique_intent_actors,
        COUNT(*) FILTER (WHERE event_type = 'checkout_start')::int AS checkout_starts,
        COUNT(DISTINCT COALESCE(user_id::text, session_id)) FILTER (WHERE event_type = 'checkout_start')::int AS unique_checkout_actors,
        COUNT(*) FILTER (WHERE event_type = 'checkout_abandon')::int AS checkout_abandons,
        COUNT(DISTINCT COALESCE(user_id::text, session_id)) FILTER (WHERE event_type = 'checkout_abandon')::int AS unique_abandon_actors,
        COUNT(*) FILTER (WHERE event_type IN ('checkout_complete', 'subscription_created', 'video_unlock', 'gift_sent'))::int AS paid_events
      FROM user_activity_events
      WHERE created_at >= NOW() - make_interval(days => $1::int)
        AND event_type IN (
          'paywall_view', 'paywall_abandon', 'ppv_modal_open', 'subscribe_modal_open',
          'star_store_open', 'tip_modal_open', 'checkout_start', 'checkout_abandon',
          'checkout_error', 'checkout_complete', 'subscription_created', 'video_unlock', 'gift_sent'
        )`,
      [safeDays]
    ),

    // 11. Uncaptured checkout invoice demand in window
    pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'EXPIRED' AND transaction_type = 'creator_sub')::int AS expired_creator_sub_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE status = 'EXPIRED' AND transaction_type = 'creator_sub'), 0)::numeric, 2)::float AS expired_creator_sub_usd,
        COUNT(*) FILTER (WHERE status = 'EXPIRED' AND transaction_type = 'star_topup')::int AS expired_star_topup_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE status = 'EXPIRED' AND transaction_type = 'star_topup'), 0)::numeric, 2)::float AS expired_star_topup_usd,
        COUNT(*) FILTER (WHERE status IN ('PENDING', 'WAITING') AND transaction_type = 'star_topup' AND expected_amount < 1000)::int AS pending_star_topup_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE status IN ('PENDING', 'WAITING') AND transaction_type = 'star_topup' AND expected_amount < 1000), 0)::numeric, 2)::float AS pending_star_topup_usd,
        COUNT(*) FILTER (WHERE status = 'FAILED' AND expected_amount < 1000)::int AS failed_usd_count,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE status = 'FAILED' AND expected_amount < 1000), 0)::numeric, 2)::float AS failed_usd_sum,
        ROUND(COALESCE(SUM(expected_amount) FILTER (WHERE status IN ('EXPIRED', 'PENDING', 'WAITING', 'FAILED') AND expected_amount < 1000), 0)::numeric, 2)::float AS total_uncaptured_usd
      FROM transactions
      WHERE created_at >= NOW() - make_interval(days => $1::int)`,
      [safeDays]
    ),

    // 12. Top 10 paywall demand creators in window
    pool.query(
      `WITH raw_ev AS (
        SELECT
          event_type,
          target_type,
          target_id,
          COALESCE(user_id::text, session_id) AS actor
        FROM user_activity_events
        WHERE created_at >= NOW() - make_interval(days => $1::int)
          AND event_type IN ('ppv_modal_open', 'subscribe_modal_open', 'checkout_start')
      ),
      vid_map AS (
        SELECT DISTINCT ON (v.message_id)
          v.message_id,
          COALESCE(au1.username, au2.username) AS uname
        FROM videos v
        LEFT JOIN app_users au1 ON au1.id::bigint = v.uploader_id
        LEFT JOIN app_users au2 ON au1.id IS NULL AND au2.telegram_user_id = v.uploader_id
        WHERE v.message_id IN (SELECT DISTINCT target_id FROM raw_ev WHERE target_type = 'video' AND target_id IS NOT NULL)
      ),
      attributed AS (
        SELECT
          LOWER(COALESCE(
            CASE WHEN e.target_type IN ('creator', 'creator_sub') THEN e.target_id END,
            vm.uname
          )) AS uname_lower,
          e.event_type,
          e.actor
        FROM raw_ev e
        LEFT JOIN vid_map vm ON e.target_type = 'video' AND vm.message_id = e.target_id
      ),
      agg AS (
        SELECT
          uname_lower,
          COUNT(*) FILTER (WHERE event_type = 'ppv_modal_open')::int AS ppv_opens,
          COUNT(*) FILTER (WHERE event_type = 'subscribe_modal_open')::int AS sub_opens,
          COUNT(*) FILTER (WHERE event_type = 'checkout_start')::int AS checkouts,
          COUNT(DISTINCT actor)::int AS unique_actors
        FROM attributed
        WHERE uname_lower IS NOT NULL AND uname_lower != '' AND uname_lower != 'creator'
        GROUP BY uname_lower
        ORDER BY (COUNT(*) FILTER (WHERE event_type IN ('ppv_modal_open', 'subscribe_modal_open'))) DESC
        LIMIT 10
      )
      SELECT
        u.id,
        COALESCE(u.username, a.uname_lower) AS username,
        COALESCE(u.is_managed, FALSE) AS is_managed,
        COALESCE(u.subscription_price, 0)::int AS subscription_price,
        a.ppv_opens,
        a.sub_opens,
        a.checkouts,
        a.unique_actors,
        (SELECT COUNT(*)::int FROM videos v WHERE v.uploader_id = u.id::bigint AND LOWER(COALESCE(v.category, '')) = 'premium') AS vip_videos,
        (SELECT COUNT(*)::int FROM creator_subscriptions cs WHERE cs.creator_id = u.id::bigint AND cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW())) AS active_subs
      FROM agg a
      LEFT JOIN app_users u ON LOWER(u.username) = a.uname_lower
      ORDER BY (a.ppv_opens + a.sub_opens) DESC`,
      [safeDays]
    ),

    // 13. Ineligible monetized creators detail list
    pool.query(`
      WITH v_agg AS (
        SELECT uploader_id, COUNT(*)::int AS total_vids,
               COUNT(*) FILTER (WHERE LOWER(COALESCE(category, '')) = 'premium')::int AS vip_vids
        FROM videos WHERE uploader_id IS NOT NULL GROUP BY uploader_id
      )
      SELECT
        u.id, u.username, u.email,
        COALESCE(u.subscription_price, 0)::int AS subscription_price,
        COALESCE(u.email_verified, FALSE) AS email_verified,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.kyc_status, 'none') AS kyc_status,
        COALESCE(u.is_banned, FALSE) AS is_banned,
        COALESCE(va.total_vids, 0)::int AS total_videos,
        COALESCE(va.vip_vids, 0)::int AS vip_videos,
        u.created_at
      FROM app_users u
      LEFT JOIN v_agg va ON va.uploader_id = u.id::bigint
      WHERE COALESCE(u.is_managed, FALSE) = FALSE
        AND COALESCE(u.is_userbot, FALSE) = FALSE
        AND u.role != 'admin'
        AND COALESCE(u.subscription_price, 0) > 0
        AND (COALESCE(u.is_banned, FALSE) = TRUE OR COALESCE(u.email_verified, FALSE) = FALSE OR COALESCE(u.is_verified, FALSE) = FALSE OR COALESCE(u.kyc_status, 'none') != 'verified')
      ORDER BY COALESCE(va.vip_vids, 0) DESC, u.subscription_price DESC, u.id ASC
      LIMIT 50
    `),

    // 14. Manual KYC override creators (verified in app_users without creator_kyc_requests verified record)
    pool.query(`
      SELECT
        u.id, u.username, u.email,
        COALESCE(u.subscription_price, 0)::int AS subscription_price,
        u.kyc_verified_at, u.created_at
      FROM app_users u
      WHERE COALESCE(u.is_managed, FALSE) = FALSE
        AND COALESCE(u.is_userbot, FALSE) = FALSE
        AND (u.kyc_status = 'verified' OR u.is_verified = TRUE)
        AND NOT EXISTS (SELECT 1 FROM creator_kyc_requests k WHERE k.user_id = u.id AND k.status = 'verified')
      ORDER BY u.subscription_price DESC, u.id ASC
      LIMIT 20
    `),

    // 15. Unverified web creators holding live VIP videos
    pool.query(`
      SELECT
        u.id, u.username,
        COALESCE(u.subscription_price, 0)::int AS subscription_price,
        COALESCE(u.email_verified, FALSE) AS email_verified,
        COALESCE(u.kyc_status, 'none') AS kyc_status,
        COUNT(v.id)::int AS vip_videos,
        COALESCE(SUM(v.views), 0)::bigint AS vip_views
      FROM app_users u
      JOIN videos v ON v.uploader_id = u.id::bigint
      WHERE COALESCE(u.is_managed, FALSE) = FALSE
        AND COALESCE(u.is_userbot, FALSE) = FALSE
        AND u.role != 'admin'
        AND (COALESCE(u.is_verified, FALSE) = FALSE OR COALESCE(u.kyc_status, 'none') != 'verified' OR COALESCE(u.email_verified, FALSE) = FALSE)
        AND LOWER(COALESCE(v.category, '')) = 'premium'
      GROUP BY u.id
      ORDER BY vip_videos DESC, u.id ASC
      LIMIT 30
    `),

    // 16. Comped ($0) or stale-expired active subscriptions
    pool.query(`
      SELECT
        cs.id, cs.subscriber_id, su.username AS subscriber_username, su.role AS subscriber_role,
        cs.creator_id, cu.username AS creator_username,
        COALESCE(cu.subscription_price, 0)::int AS creator_price_stars,
        COALESCE(cs.amount_paid, 0)::float AS amount_paid,
        COALESCE(cs.stars_paid, 0)::int AS stars_paid,
        cs.status, cs.created_at, cs.expires_at,
        CASE
          WHEN cs.status = 'active' AND cs.expires_at IS NOT NULL AND cs.expires_at <= NOW() THEN 'stale_expired'
          WHEN COALESCE(cs.amount_paid, 0) = 0 AND COALESCE(cs.stars_paid, 0) = 0 THEN 'comped_zero'
          ELSE 'other'
        END AS anomaly_type
      FROM creator_subscriptions cs
      LEFT JOIN app_users su ON su.id = cs.subscriber_id
      LEFT JOIN app_users cu ON cu.id::bigint = cs.creator_id
      WHERE (cs.status = 'active' AND cs.expires_at IS NOT NULL AND cs.expires_at <= NOW())
         OR (cs.status = 'active' AND COALESCE(cs.amount_paid, 0) = 0 AND COALESCE(cs.stars_paid, 0) = 0)
      ORDER BY cs.created_at DESC
      LIMIT 30
    `),

    // 17. Creators who have actually converted subscribers
    pool.query(`
      SELECT
        cs.creator_id,
        COALESCE(cu.username, 'unknown') AS username,
        COALESCE(cu.is_managed, FALSE) AS is_managed,
        COALESCE(cu.kyc_status, 'none') AS kyc_status,
        COALESCE(cu.subscription_price, 0)::int AS current_price_stars,
        COUNT(*)::int AS total_subs,
        COUNT(*) FILTER (WHERE cs.status = 'active' AND (cs.expires_at IS NULL OR cs.expires_at > NOW()))::int AS active_subs,
        COUNT(*) FILTER (WHERE COALESCE(cs.amount_paid, 0) > 0 OR COALESCE(cs.stars_paid, 0) > 0)::int AS paid_subs,
        COUNT(*) FILTER (WHERE COALESCE(cs.amount_paid, 0) = 0 AND COALESCE(cs.stars_paid, 0) = 0)::int AS free_subs,
        ROUND(COALESCE(SUM(cs.amount_paid), 0)::numeric, 2)::float AS sub_revenue_usd,
        COALESCE(SUM(cs.stars_paid), 0)::bigint AS sub_revenue_stars
      FROM creator_subscriptions cs
      LEFT JOIN app_users cu ON cu.id::bigint = cs.creator_id
      GROUP BY 1,2,3,4,5
      ORDER BY paid_subs DESC, total_subs DESC
      LIMIT 25
    `),
  ]);

  const el = eligibilityRes.rows[0] || {};
  const kp = kycPipelineRes.rows[0] || {};
  const pr = pricingRes.rows[0] || {};
  const ct = contentRes.rows[0] || {};
  const sb = subsRes.rows[0] || {};
  const txa = txAllRes.rows[0] || {};
  const txw = txWinRes.rows[0] || {};
  const tpl = tipsPpvLedgerRes.rows[0] || {};
  const fn = funnelRes.rows[0] || {};
  const unc = uncapturedRes.rows[0] || {};

  const monetizedTotal = toNum(el.monetized_creators);
  const eligibleMonetized = toNum(el.managed_monetized) + toNum(el.verified_web_monetized);
  const ineligibleMonetized = toNum(el.ineligible_monetized_total);

  const bandMeta = [
    { band: "below_500", label: "< 500★ (<$5 · Below Floor)", ppv_unlock_stars: 2, status: "anomaly" },
    { band: "500_999", label: "500–999★ ($5–$9 · Below $10 Min Deposit)", ppv_unlock_stars: 2, status: "warn" },
    { band: "1000", label: "1,000★ ($10 · Starter Tier)", ppv_unlock_stars: 2, status: "ok" },
    { band: "1001_1799", label: "1,001–1,799★ ($11–$17 · Below ~$18 Crypto Min)", ppv_unlock_stars: 3, status: "warn" },
    { band: "1800_2000", label: "1,800–2,000★ ($18–$20 · Standard Tier)", ppv_unlock_stars: 3, status: "ok" },
    { band: "2001_3000", label: "2,001–3,000★ ($21–$30 · VIP Tier)", ppv_unlock_stars: 4, status: "ok" },
    { band: "3001_3500", label: "3,001–3,500★ ($31–$35 · Elite Tier)", ppv_unlock_stars: 5, status: "ok" },
    { band: "above_3500", label: "> 3,500★ (>$35 · High Outlier)", ppv_unlock_stars: 5, status: "warn" },
  ];
  const bandLookup = new Map(tierBandsRes.rows.map((r) => [r.band, r]));
  const tierBands = bandMeta.map((m) => {
    const row = bandLookup.get(m.band);
    const total = toNum(row?.total_count);
    return {
      ...m,
      managed_count: toNum(row?.managed_count),
      web_count: toNum(row?.web_count),
      total_count: total,
      share_pct: pct(total, monetizedTotal),
    };
  });

  const expectedEarnedStars = toNum(sb.sub_table_paid_stars) + toNum(tpl.tips_stars) + toNum(tpl.ppv_unlocks_stars);
  const actualEarnedStars = toNum(tpl.sum_earned_stars);
  const ledgerGapStars = Math.max(0, expectedEarnedStars - actualEarnedStars);

  const totalIntents = toNum(fn.total_monetization_intents);
  const checkoutStarts = toNum(fn.checkout_starts);
  const windowApprovedCount = toNum(txw.total_approved_txns);
  const windowApprovedUsd = toNum(txw.total_usd);

  const controlGaps = [];
  if (ineligibleMonetized > 0) {
    controlGaps.push({
      severity: "CRITICAL",
      code: "INELIGIBLE_MONETIZED_CREATORS",
      title: `${ineligibleMonetized} unverified web creator(s) have active paid subscription pricing`,
      count: ineligibleMonetized,
      detail: `${toNum(el.unverified_email_verified)} have verified email but no 18+ KYC; ${toNum(el.unverified_email_unverified)} have neither verified email nor KYC.`,
      remediation_action: "zero_unverified_prices",
    });
  }
  if (toNum(ct.unverified_web_vip_videos_total) > 0) {
    controlGaps.push({
      severity: "CRITICAL",
      code: "UNVERIFIED_WEB_VIP_VIDEOS",
      title: `${toNum(ct.unverified_web_vip_videos_total)} live VIP video(s) belong to ${toNum(ct.unverified_web_creators_with_vip)} unverified web creator(s)`,
      count: toNum(ct.unverified_web_vip_videos_total),
      detail: `Includes ${toNum(ct.free_creators_vip_videos_total)} VIP clip(s) on $0 free accounts that bypass paywalls while appearing in VIP feeds.`,
      remediation_action: "demote_unverified_vip_videos",
    });
  }
  if (toNum(sb.stale_expired_marked_active) > 0) {
    controlGaps.push({
      severity: "HIGH",
      code: "STALE_EXPIRED_SUBSCRIPTIONS",
      title: `${toNum(sb.stale_expired_marked_active)} expired subscription(s) still marked status='active'`,
      count: toNum(sb.stale_expired_marked_active),
      detail: "Expired creator_subscriptions rows distort raw status='active' reporting unless transitioned to 'expired'.",
      remediation_action: "expire_stale_subscriptions",
    });
  }
  if (toNum(ct.empty_paywall_0_vip) > 0) {
    controlGaps.push({
      severity: "HIGH",
      code: "EMPTY_PAYWALLS",
      title: `${toNum(ct.empty_paywall_0_vip)} of ${monetizedTotal} monetized creators (${pct(ct.empty_paywall_0_vip, monetizedTotal)}%) have 0 VIP videos`,
      count: toNum(ct.empty_paywall_0_vip),
      detail: `${toNum(ct.managed_empty_paywall)} managed (${toNum(ct.managed_over_90s_not_vip)} have >90s public clips) and ${toNum(ct.web_empty_paywall)} web creators display paid subscribe CTAs with no exclusive VIP vault.`,
      remediation_action: null,
    });
  }
  if (toNum(pr.below_min_stars_floor) > 0 || toNum(pr.below_min_deposit) > 0) {
    controlGaps.push({
      severity: "MEDIUM",
      code: "SUB_MINIMUM_PRICING",
      title: `${toNum(pr.below_min_deposit)} monetized creator(s) priced below $10 min Star deposit (${toNum(pr.below_min_stars_floor)} below $5 floor)`,
      count: toNum(pr.below_min_deposit),
      detail: `${toNum(pr.below_crypto_min)} creators sit below ~$18 direct NOWPayments crypto minimum; managed creators span ${toNum(pr.distinct_price_points_managed)} fragmented price points.`,
      remediation_action: null,
    });
  }
  if (toNum(el.verified_web_manual_override) > 0) {
    controlGaps.push({
      severity: "MEDIUM",
      code: "MANUAL_KYC_OVERRIDES",
      title: `${manualKycListRes.rows.length} verified web creator(s) have no verified KYC document in creator_kyc_requests`,
      count: manualKycListRes.rows.length,
      detail: "Legacy or admin-toggled verifications without an uploaded 18+ KYC packet on file.",
      remediation_action: null,
    });
  }
  if (ledgerGapStars > 0) {
    controlGaps.push({
      severity: "HIGH",
      code: "EARNED_STARS_LEDGER_GAP",
      title: `Earned Stars ledger gap of ${ledgerGapStars.toLocaleString()}★ ($${(ledgerGapStars / STARS_PER_USD).toFixed(2)})`,
      count: ledgerGapStars,
      detail: `Subscriptions/tips record ${expectedEarnedStars.toLocaleString()}★ historically while app_users.earned_stars holds ${actualEarnedStars.toLocaleString()}★ (${toNum(tpl.star_ledger_rows)} star_ledger rows).`,
      remediation_action: null,
    });
  }
  if (totalIntents >= 20 && windowApprovedCount === 0) {
    controlGaps.push({
      severity: "CRITICAL",
      code: "ZERO_WINDOW_CONVERSION",
      title: `0.0% paywall conversion across ${totalIntents.toLocaleString()} intents & $${toNum(unc.total_uncaptured_usd).toLocaleString()} uncaptured checkout invoices (${safeDays}d)`,
      count: checkoutStarts,
      detail: `${checkoutStarts} checkout starts and ${toNum(fn.checkout_abandons).toLocaleString()} abandons produced $0 approved revenue in the last ${safeDays}d.`,
      remediation_action: null,
    });
  }

  return {
    window_days: safeDays,
    generated_at: new Date().toISOString(),
    eligibility: {
      total_creators: toNum(el.total_creators),
      managed_creators: toNum(el.managed_creators),
      web_creators: toNum(el.web_creators),
      monetized_creators: monetizedTotal,
      free_creators: toNum(el.free_creators),
      eligible_monetized_total: eligibleMonetized,
      eligible_monetized_pct: pct(eligibleMonetized, monetizedTotal),
      managed_monetized: toNum(el.managed_monetized),
      verified_web_monetized: toNum(el.verified_web_monetized),
      verified_web_with_kyc_doc: toNum(el.verified_web_with_kyc_doc),
      verified_web_manual_override: toNum(el.verified_web_manual_override),
      ineligible_monetized_total: ineligibleMonetized,
      ineligible_monetized_pct: pct(ineligibleMonetized, monetizedTotal),
      unverified_email_verified: toNum(el.unverified_email_verified),
      unverified_email_unverified: toNum(el.unverified_email_unverified),
      banned_monetized: toNum(el.banned_monetized),
      pending_kyc_requests: toNum(kp.pending_kyc_requests),
      approved_kyc_requests: toNum(kp.approved_kyc_requests),
      rejected_kyc_requests: toNum(kp.rejected_kyc_requests),
      verified_not_yet_creator: toNum(kp.verified_not_yet_creator),
      verified_web_free_creators: toNum(kp.verified_web_free_creators),
    },
    pricing_and_tiers: {
      stars_per_usd: STARS_PER_USD,
      min_star_deposit: MIN_STAR_DEPOSIT,
      min_creator_sub_stars: MIN_CREATOR_SUB_STARS,
      max_creator_sub_stars: MAX_CREATOR_SUB_STARS,
      min_price_stars: toNum(pr.min_price_stars),
      max_price_stars: toNum(pr.max_price_stars),
      avg_price_stars: toNum(pr.avg_price_stars),
      median_price_stars: toNum(pr.median_price_stars),
      distinct_price_points_managed: toNum(pr.distinct_price_points_managed),
      distinct_price_points_web: toNum(pr.distinct_price_points_web),
      below_min_stars_floor: toNum(pr.below_min_stars_floor),
      below_min_deposit: toNum(pr.below_min_deposit),
      below_crypto_min: toNum(pr.below_crypto_min),
      above_3500_stars: toNum(pr.above_3500_stars),
      tier_bands: tierBands,
      standard_creator_tiers: STANDARD_CREATOR_TIERS,
      platform_vip_packages: VIP_STAR_PACKAGES,
    },
    content_readiness: {
      healthy_vip_3plus: toNum(ct.healthy_vip_3plus),
      thin_vip_1_2: toNum(ct.thin_vip_1_2),
      has_any_vip: toNum(ct.healthy_vip_3plus) + toNum(ct.thin_vip_1_2),
      has_any_vip_pct: pct(toNum(ct.healthy_vip_3plus) + toNum(ct.thin_vip_1_2), monetizedTotal),
      empty_paywall_0_vip: toNum(ct.empty_paywall_0_vip),
      empty_paywall_pct: pct(ct.empty_paywall_0_vip, monetizedTotal),
      zero_any_videos: toNum(ct.zero_any_videos),
      managed_empty_paywall: toNum(ct.managed_empty_paywall),
      web_empty_paywall: toNum(ct.web_empty_paywall),
      managed_over_90s_not_vip: toNum(ct.managed_over_90s_not_vip),
      monetized_vip_videos: toNum(ct.monetized_vip_videos),
      monetized_vip_views: toNum(ct.monetized_vip_views),
      unverified_web_creators_with_vip: toNum(ct.unverified_web_creators_with_vip),
      unverified_web_vip_videos_total: toNum(ct.unverified_web_vip_videos_total),
      free_creators_with_vip_videos: toNum(ct.free_creators_with_vip_videos),
      free_creators_vip_videos_total: toNum(ct.free_creators_vip_videos_total),
    },
    conversions_and_revenue: {
      converting_creators_all_time: toNum(sb.converting_creators_all_time),
      converting_creators_active: toNum(sb.converting_creators_active),
      creator_conversion_rate_pct: pct(sb.converting_creators_all_time, monetizedTotal, 2),
      active_subs_valid: toNum(sb.active_subs_valid),
      active_subs_paid: toNum(sb.active_subs_paid),
      active_subs_comped_zero: toNum(sb.active_subs_comped_zero),
      stale_expired_marked_active: toNum(sb.stale_expired_marked_active),
      sub_table_paid_usd: toNum(sb.sub_table_paid_usd),
      sub_table_paid_stars: toNum(sb.sub_table_paid_stars),
      tx_approved_all_time: {
        creator_sub_count: toNum(txa.creator_sub_count),
        creator_sub_usd: toNum(txa.creator_sub_usd),
        platform_vip_crypto_count: toNum(txa.platform_vip_crypto_count),
        platform_vip_crypto_usd: toNum(txa.platform_vip_crypto_usd),
        platform_vip_ngn_count: toNum(txa.platform_vip_ngn_count),
        platform_vip_ngn_sum: toNum(txa.platform_vip_ngn_sum),
        star_topup_count: toNum(txa.star_topup_count),
        star_topup_usd: toNum(txa.star_topup_usd),
        ppv_unlock_tx_count: toNum(txa.ppv_unlock_tx_count),
        unique_buyers: toNum(txa.unique_buyers_all_time),
        total_usd: toNum(txa.total_usd),
        total_ngn: toNum(txa.total_ngn),
      },
      tx_approved_window: {
        creator_sub_count: toNum(txw.creator_sub_count),
        creator_sub_usd: toNum(txw.creator_sub_usd),
        platform_vip_crypto_count: toNum(txw.platform_vip_crypto_count),
        platform_vip_crypto_usd: toNum(txw.platform_vip_crypto_usd),
        platform_vip_ngn_count: toNum(txw.platform_vip_ngn_count),
        platform_vip_ngn_sum: toNum(txw.platform_vip_ngn_sum),
        star_topup_count: toNum(txw.star_topup_count),
        star_topup_usd: toNum(txw.star_topup_usd),
        total_approved_txns: windowApprovedCount,
        unique_buyers: toNum(txw.unique_buyers_window),
        total_usd: windowApprovedUsd,
        total_ngn: toNum(txw.total_ngn),
      },
      tips_all_time: {
        count: toNum(tpl.tips_count),
        stars: toNum(tpl.tips_stars),
        usd: toNum(tpl.tips_usd),
        self_tip_count: toNum(tpl.self_tip_count),
      },
      ppv_unlocks_all_time: {
        count: toNum(tpl.ppv_unlocks_count),
        stars: toNum(tpl.ppv_unlocks_stars),
        usd: Number((toNum(tpl.ppv_unlocks_stars) / STARS_PER_USD).toFixed(2)),
      },
      ledger_parity: {
        star_ledger_rows: toNum(tpl.star_ledger_rows),
        creators_with_earned_stars: toNum(tpl.creators_with_earned_stars),
        sum_earned_stars: actualEarnedStars,
        expected_sub_plus_tip_stars: expectedEarnedStars,
        parity_gap_stars: ledgerGapStars,
      },
    },
    paywall_efficiency: {
      window_days: safeDays,
      ppv_modal_opens: toNum(fn.ppv_modal_opens),
      subscribe_modal_opens: toNum(fn.subscribe_modal_opens),
      star_store_opens: toNum(fn.star_store_opens),
      tip_modal_opens: toNum(fn.tip_modal_opens),
      total_monetization_intents: totalIntents,
      unique_intent_actors: toNum(fn.unique_intent_actors),
      checkout_starts: checkoutStarts,
      unique_checkout_actors: toNum(fn.unique_checkout_actors),
      checkout_abandons: toNum(fn.checkout_abandons),
      unique_abandon_actors: toNum(fn.unique_abandon_actors),
      paid_events: toNum(fn.paid_events),
      modal_to_checkout_pct: pct(checkoutStarts, totalIntents, 2),
      checkout_to_paid_pct: pct(windowApprovedCount, checkoutStarts, 2),
      intent_to_paid_pct: pct(windowApprovedCount, totalIntents, 2),
      revenue_per_1k_intents_usd: totalIntents > 0 ? Number(((windowApprovedUsd / totalIntents) * 1000).toFixed(2)) : 0,
      uncaptured_invoices_window: {
        expired_creator_sub_count: toNum(unc.expired_creator_sub_count),
        expired_creator_sub_usd: toNum(unc.expired_creator_sub_usd),
        expired_star_topup_count: toNum(unc.expired_star_topup_count),
        expired_star_topup_usd: toNum(unc.expired_star_topup_usd),
        pending_star_topup_count: toNum(unc.pending_star_topup_count),
        pending_star_topup_usd: toNum(unc.pending_star_topup_usd),
        failed_usd_count: toNum(unc.failed_usd_count),
        failed_usd_sum: toNum(unc.failed_usd_sum),
        total_uncaptured_usd: toNum(unc.total_uncaptured_usd),
      },
      top_demand_creators: topDemandRes.rows,
    },
    control_gaps: controlGaps,
    anomalies: {
      ineligible_monetized_creators: ineligibleListRes.rows,
      manual_kyc_override_creators: manualKycListRes.rows,
      unverified_vip_video_creators: unverifiedVipListRes.rows,
      comped_or_stale_subscriptions: compedStaleSubsRes.rows,
      converting_creators: convertingListRes.rows,
    },
  };
}

/**
 * Executes safe, idempotent, auditable remediation actions on monetization control gaps.
 */
export async function executeCreatorMonetizationRemediation(pool, { actions = [], adminId = null } = {}) {
  const allowed = new Set(["zero_unverified_prices", "demote_unverified_vip_videos", "expire_stale_subscriptions"]);
  const selected = Array.isArray(actions) ? actions.filter((a) => allowed.has(a)) : [];
  if (selected.length === 0) {
    return {
      applied: [],
      zeroed_creators: 0,
      demoted_vip_videos: 0,
      expired_subscriptions: 0,
      affected_creators: [],
    };
  }

  const client = await pool.connect();
  const result = {
    applied: selected,
    zeroed_creators: 0,
    demoted_vip_videos: 0,
    expired_subscriptions: 0,
    affected_creators: [],
  };

  try {
    await client.query("BEGIN");

    if (selected.includes("zero_unverified_prices")) {
      const targetRes = await client.query(`
        SELECT id, username, COALESCE(subscription_price, 0)::int AS prev_price,
               COALESCE(email_verified, FALSE) AS email_verified,
               COALESCE(kyc_status, 'none') AS kyc_status
        FROM app_users
        WHERE COALESCE(is_managed, FALSE) = FALSE
          AND COALESCE(is_userbot, FALSE) = FALSE
          AND role != 'admin'
          AND COALESCE(subscription_price, 0) > 0
          AND (COALESCE(is_banned, FALSE) = TRUE OR COALESCE(email_verified, FALSE) = FALSE OR COALESCE(is_verified, FALSE) = FALSE OR COALESCE(kyc_status, 'none') != 'verified')
        FOR UPDATE
      `);

      if (targetRes.rows.length > 0) {
        const ids = targetRes.rows.map((r) => r.id);
        await client.query(
          `UPDATE app_users SET subscription_price = 0 WHERE id = ANY($1::int[])`,
          [ids]
        );
        result.zeroed_creators = targetRes.rows.length;
        result.affected_creators = targetRes.rows.map((r) => ({
          id: r.id,
          username: r.username,
          previous_subscription_price: r.prev_price,
          email_verified: r.email_verified,
          kyc_status: r.kyc_status,
        }));

        // Preserve audit trail in admin_creator_notes so previous price is never lost
        for (const r of targetRes.rows) {
          const noteText = `[Monetization Audit] Reset subscription_price from ${r.prev_price} Stars to 0 (missing 18+ KYC / email verification: email_verified=${r.email_verified}, kyc_status=${r.kyc_status}). Creator can re-enable pricing after KYC approval.`;
          await client
            .query(
              `INSERT INTO admin_creator_notes (creator_id, admin_id, note_text, tag, created_at, updated_at)
               VALUES ($1, $2, $3, 'compliance', NOW(), NOW())`,
              [r.id, adminId || null, noteText]
            )
            .catch(() => {});
        }
      }
    }

    if (selected.includes("demote_unverified_vip_videos")) {
      const demoteRes = await client.query(`
        UPDATE videos v
        SET category = 'community',
            is_community = TRUE
        FROM app_users u
        WHERE v.uploader_id = u.id::bigint
          AND COALESCE(u.is_managed, FALSE) = FALSE
          AND COALESCE(u.is_userbot, FALSE) = FALSE
          AND u.role != 'admin'
          AND (COALESCE(u.is_verified, FALSE) = FALSE OR COALESCE(u.kyc_status, 'none') != 'verified' OR COALESCE(u.email_verified, FALSE) = FALSE)
          AND LOWER(COALESCE(v.category, '')) = 'premium'
        RETURNING v.id, v.uploader_id
      `);
      result.demoted_vip_videos = demoteRes.rowCount || 0;
    }

    if (selected.includes("expire_stale_subscriptions")) {
      const expRes = await client.query(`
        UPDATE creator_subscriptions
        SET status = 'expired'
        WHERE status = 'active'
          AND expires_at IS NOT NULL
          AND expires_at <= NOW()
        RETURNING id
      `);
      result.expired_subscriptions = expRes.rowCount || 0;
    }

    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
