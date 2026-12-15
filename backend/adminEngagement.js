/**
 * Comprehensive Platform Engagement Telemetry Engine.
 * Supports drill-down business & growth analytics across:
 *   - likes (Video Likes)
 *   - comments (Comments & Threads)
 *   - saves (Bookmark Saves)
 *   - follows (Creator Follows)
 */

export const ENGAGEMENT_SPECS = {
  likes: {
    key: "likes",
    table: "likes",
    actorCol: "user_id",
    isVideoAction: true,
    label: "Video Likes",
    singular: "like",
    exportDataset: "engagement_likes",
    defaultTimeframe: "30d"
  },
  comments: {
    key: "comments",
    table: "comments",
    actorCol: "user_id",
    isVideoAction: true,
    label: "Comments",
    singular: "comment",
    exportDataset: "engagement_comments",
    defaultTimeframe: "30d"
  },
  saves: {
    key: "saves",
    table: "saves",
    actorCol: "user_id",
    isVideoAction: true,
    label: "Bookmark Saves",
    singular: "save",
    exportDataset: "engagement_saves",
    defaultTimeframe: "30d"
  },
  follows: {
    key: "follows",
    table: "creator_follows",
    actorCol: "follower_id",
    isVideoAction: false,
    label: "Creator Follows",
    singular: "follow",
    exportDataset: "engagement_follows",
    defaultTimeframe: "30d"
  }
};

const TIMEFRAME_CONFIG = {
  "24h": { curInterval: "24 hours", prevStart: "48 hours", bucket: "hour", seriesOffset: "23 hours", step: "1 hour", fmt: "YYYY-MM-DD\"T\"HH24:00", labelFmt: "HH24:00" },
  "7d": { curInterval: "7 days", prevStart: "14 days", bucket: "day", seriesOffset: "6 days", step: "1 day", fmt: "YYYY-MM-DD", labelFmt: "Mon DD" },
  "30d": { curInterval: "30 days", prevStart: "60 days", bucket: "day", seriesOffset: "29 days", step: "1 day", fmt: "YYYY-MM-DD", labelFmt: "Mon DD" },
  "90d": { curInterval: "90 days", prevStart: "180 days", bucket: "day", seriesOffset: "89 days", step: "1 day", fmt: "YYYY-MM-DD", labelFmt: "Mon DD" },
  "all": { curInterval: null, prevStart: null, bucket: "day", seriesOffset: "29 days", step: "1 day", fmt: "YYYY-MM-DD", labelFmt: "Mon DD" }
};

function normalizeTimeframe(raw) {
  const key = String(raw || "30d").trim().toLowerCase();
  return TIMEFRAME_CONFIG[key] ? key : "30d";
}

function normalizeActorFilter(raw) {
  const key = String(raw || "all").trim().toLowerCase();
  if (key === "organic" || key === "userbot") return key;
  return "all";
}

function buildFilteredWhere({ spec, timeframe, actorFilter, category, search, includeTime = true }) {
  const clauses = [];
  const params = [];
  const tf = TIMEFRAME_CONFIG[timeframe];

  if (includeTime && tf.curInterval) {
    clauses.push(`t.created_at >= NOW() - INTERVAL '${tf.curInterval}'`);
  }

  if (actorFilter === "organic") {
    clauses.push(`COALESCE(au.is_userbot, false) = false`);
  } else if (actorFilter === "userbot") {
    clauses.push(`COALESCE(au.is_userbot, false) = true`);
  }

  const cleanCat = String(category || "all").trim();
  if (cleanCat && cleanCat.toLowerCase() !== "all") {
    params.push(cleanCat);
    if (spec.isVideoAction) {
      clauses.push(`LOWER(COALESCE(v.category, '')) = LOWER($${params.length})`);
    } else {
      clauses.push(`LOWER(COALESCE(cr_id.creator_category, cr_tg.creator_category, 'Creator')) = LOWER($${params.length})`);
    }
  }

  const cleanSearch = String(search || "").trim();
  if (cleanSearch) {
    params.push(`%${cleanSearch}%`);
    const pIdx = `$${params.length}`;
    if (spec.isVideoAction) {
      const commentClause = spec.key === "comments" ? ` OR COALESCE(t.content, '') ILIKE ${pIdx}` : "";
      clauses.push(
        `(COALESCE(au.username, '') ILIKE ${pIdx} OR COALESCE(au.display_name, '') ILIKE ${pIdx} OR COALESCE(v.caption, '') ILIKE ${pIdx} OR COALESCE(t.message_id, '') ILIKE ${pIdx} OR COALESCE(cr_id.username, cr_tg.username, '') ILIKE ${pIdx}${commentClause})`
      );
    } else {
      clauses.push(
        `(COALESCE(au.username, '') ILIKE ${pIdx} OR COALESCE(au.display_name, '') ILIKE ${pIdx} OR COALESCE(cr_id.username, cr_tg.username, '') ILIKE ${pIdx} OR COALESCE(cr_id.display_name, cr_tg.display_name, '') ILIKE ${pIdx})`
      );
    }
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    params
  };
}

function getBaseJoins(spec) {
  if (spec.isVideoAction) {
    return `
      LEFT JOIN app_users au ON au.id = t.${spec.actorCol}
      LEFT JOIN videos v ON v.message_id = t.message_id
      LEFT JOIN app_users cr_id ON cr_id.id::bigint = v.uploader_id
      LEFT JOIN app_users cr_tg ON cr_id.id IS NULL AND cr_tg.telegram_user_id = v.uploader_id
    `;
  }
  return `
    LEFT JOIN app_users au ON au.id = t.${spec.actorCol}
    LEFT JOIN app_users cr_id ON cr_id.id::bigint = t.creator_id
    LEFT JOIN app_users cr_tg ON cr_id.id IS NULL AND cr_tg.telegram_user_id = t.creator_id
  `;
}

function buildGrowthInsights({ spec, summary, categoryBreakdown, hourlyHeatmap, topCreators, opportunities }) {
  const insights = [];
  const total = Number(summary.period_total || 0);
  const organic = Number(summary.period_organic || 0);
  const organicPct = total > 0 ? Math.round((organic / total) * 100) : 0;

  if (total > 0 && summary.userbot_share_pct >= 25) {
    insights.push({
      tone: "warning",
      title: "Bot vs Human Attribution Split",
      detail: `${summary.userbot_share_pct}% of ${spec.label.toLowerCase()} in this window came from automated userbots (${organic.toLocaleString()} real human actions, ${organicPct}%). Toggle "Organic Only" to measure true PMF.`
    });
  } else if (total > 0) {
    insights.push({
      tone: "success",
      title: "Strong Organic Signal Authenticity",
      detail: `${organicPct}% of ${spec.label.toLowerCase()} (${organic.toLocaleString()} actions) originate from real user accounts rather than automated fleet activity.`
    });
  }

  if (Array.isArray(hourlyHeatmap) && hourlyHeatmap.length > 0) {
    const sortedHours = [...hourlyHeatmap].sort((a, b) => b.organic - a.organic);
    const peak = sortedHours[0];
    if (peak && peak.organic > 0) {
      const hourLabel = `${String(peak.hour).padStart(2, "0")}:00 UTC`;
      const peakShare = organic > 0 ? ((peak.organic / organic) * 100).toFixed(1) : "0";
      insights.push({
        tone: "accent",
        title: `Peak Human Window: ${hourLabel}`,
        detail: `${peak.organic.toLocaleString()} organic ${spec.label.toLowerCase()} (${peakShare}% of daily volume) cluster around ${hourLabel}. Schedule high-priority creator drops and alerts 30m beforehand.`
      });
    }
  }

  if (spec.key === "saves") {
    insights.push({
      tone: summary.download_overlap_pct >= 15 ? "success" : "accent",
      title: "Bookmark-to-Download & VIP Intent",
      detail: `${summary.vip_content_share_pct}% of saves target VIP/premium content and ${summary.download_overlap_pct}% converted directly into downloads — saves represent highest-intent return viewers.`
    });
  } else if (spec.key === "likes") {
    insights.push({
      tone: "accent",
      title: "Like-to-Bookmark Deepening Funnel",
      detail: `${summary.bookmark_overlap_pct}% of liked items were also bookmarked for re-watch, with an average resonance rate of ${summary.conversion_rate_pct}% vs views on touched videos.`
    });
  } else if (spec.key === "comments") {
    insights.push({
      tone: summary.reply_ratio_pct >= 15 ? "success" : "accent",
      title: "Conversation & Thread Depth",
      detail: `${summary.reply_ratio_pct}% of comments are peer/creator replies (${summary.media_comment_count} rich media replies). Average comment length is ${summary.avg_comment_length} chars.`
    });
  } else if (spec.key === "follows") {
    insights.push({
      tone: "accent",
      title: "Follower-to-VIP Monetization Funnel",
      detail: `${summary.sub_conversion_pct}% of follow pairs overlap active paid VIP subscriptions, with Top-10 creators capturing ${summary.top10_concentration_pct}% of follow volume.`
    });
  }

  if (Array.isArray(opportunities) && opportunities.length > 0) {
    const topOpp = opportunities[0];
    insights.push({
      tone: "warning",
      title: `Monetization Upsell Opportunity: @${topOpp.username}`,
      detail: `@${topOpp.username} drew ${Number(topOpp.organic_actions || 0).toLocaleString()} organic ${spec.label.toLowerCase()} with ${Number(topOpp.active_subs || 0)} paid subscribers (${topOpp.subscription_price > 0 ? `${topOpp.subscription_price}★ price` : "no VIP paywall set"}).`
    });
  } else if (Array.isArray(categoryBreakdown) && categoryBreakdown.length > 0) {
    const topCat = categoryBreakdown[0];
    insights.push({
      tone: "neutral",
      title: `Leading Niche: ${topCat.category}`,
      detail: `"${topCat.category}" leads with ${Number(topCat.count || 0).toLocaleString()} ${spec.label.toLowerCase()} (${topCat.share_pct}% share across ${Number(topCat.unique_actors || 0).toLocaleString()} unique users).`
    });
  }

  return insights.slice(0, 4);
}

export async function fetchEngagementAnalytics(pool, type, rawQuery = {}) {
  const spec = ENGAGEMENT_SPECS[String(type || "").toLowerCase()];
  if (!spec) {
    const err = new Error(`Unsupported engagement telemetry type: ${type}`);
    err.statusCode = 400;
    throw err;
  }

  const timeframe = normalizeTimeframe(rawQuery.timeframe || spec.defaultTimeframe);
  const actorFilter = normalizeActorFilter(rawQuery.actor);
  const category = String(rawQuery.category || "all").trim();
  const search = String(rawQuery.search || "").trim();
  const page = Math.max(1, parseInt(rawQuery.page, 10) || 1);
  const limit = Math.min(100, Math.max(10, parseInt(rawQuery.limit, 10) || 25));
  const offset = (page - 1) * limit;

  const tfCfg = TIMEFRAME_CONFIG[timeframe];
  const joinsSql = getBaseJoins(spec);
  const { whereSql, params } = buildFilteredWhere({ spec, timeframe, actorFilter, category, search, includeTime: true });
  const { whereSql: nonTimeWhereSql, params: nonTimeParams } = buildFilteredWhere({
    spec,
    timeframe,
    actorFilter,
    category,
    search,
    includeTime: false
  });

  const actorIsBotExpr = "COALESCE(au.is_userbot, false)";
  const creatorIdExpr = "COALESCE(cr_id.id, cr_tg.id)";
  const targetExpr = spec.isVideoAction ? "t.message_id" : creatorIdExpr;

  const prevPeriodPromise = tfCfg.curInterval
    ? pool.query(
        `
        SELECT COUNT(*)::int AS prev_total
        FROM ${spec.table} t
        ${joinsSql}
        ${nonTimeWhereSql ? `${nonTimeWhereSql} AND` : "WHERE"} t.created_at >= NOW() - INTERVAL '${tfCfg.prevStart}'
          AND t.created_at < NOW() - INTERVAL '${tfCfg.curInterval}'
      `,
        nonTimeParams
      )
    : Promise.resolve({ rows: [{ prev_total: 0 }] });

  const signalExtrasPromise = (async () => {
    if (spec.key === "likes") {
      return pool.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM saves s WHERE s.user_id = t.user_id AND s.message_id = t.message_id))::int AS bookmark_overlap_count,
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM video_downloads vd WHERE vd.user_id = t.user_id AND vd.video_message_id = t.message_id))::int AS download_overlap_count,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(v.category, '')) = 'premium')::int AS vip_content_count,
          COALESCE((SELECT SUM(COALESCE(v2.views, 0)) FROM videos v2 WHERE v2.message_id IN (SELECT DISTINCT t2.message_id FROM ${spec.table} t2 ${joinsSql.replace(/\bt\./g, "t2.")} ${whereSql.replace(/\bt\./g, "t2.")})), 0)::bigint AS touched_views
        FROM ${spec.table} t
        ${joinsSql}
        ${whereSql}
      `,
        params
      );
    }
    if (spec.key === "comments") {
      return pool.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE t.parent_id IS NOT NULL)::int AS reply_count,
          COUNT(*) FILTER (WHERE t.parent_id IS NULL)::int AS root_count,
          COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(t.media_url, '')), '') IS NOT NULL)::int AS media_comment_count,
          ROUND(AVG(LENGTH(COALESCE(t.content, ''))))::int AS avg_comment_length,
          COALESCE(SUM(COALESCE(t.likes_count, 0)), 0)::int AS total_comment_likes,
          (SELECT COUNT(*)::int FROM comment_dislikes) AS total_comment_dislikes,
          COALESCE((SELECT SUM(COALESCE(v2.views, 0)) FROM videos v2 WHERE v2.message_id IN (SELECT DISTINCT t2.message_id FROM comments t2 ${joinsSql.replace(/\bt\./g, "t2.")} ${whereSql.replace(/\bt\./g, "t2.")})), 0)::bigint AS touched_views
        FROM comments t
        ${joinsSql}
        ${whereSql}
      `,
        params
      );
    }
    if (spec.key === "saves") {
      const likesWindowWhere = tfCfg.curInterval ? `WHERE l.created_at >= NOW() - INTERVAL '${tfCfg.curInterval}'` : "";
      return pool.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM video_downloads vd WHERE vd.user_id = t.user_id AND vd.video_message_id = t.message_id))::int AS download_overlap_count,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(v.category, '')) = 'premium')::int AS vip_content_count,
          (SELECT COUNT(*)::int FROM likes l ${likesWindowWhere}) AS window_likes_total,
          COALESCE((SELECT SUM(COALESCE(v2.views, 0)) FROM videos v2 WHERE v2.message_id IN (SELECT DISTINCT t2.message_id FROM saves t2 ${joinsSql.replace(/\bt\./g, "t2.")} ${whereSql.replace(/\bt\./g, "t2.")})), 0)::bigint AS touched_views
        FROM saves t
        ${joinsSql}
        ${whereSql}
      `,
        params
      );
    }
    // follows
    return pool.query(
      `
      SELECT
        COUNT(*) FILTER (
          WHERE EXISTS (
            SELECT 1 FROM creator_subscriptions cs
            WHERE cs.subscriber_id = t.follower_id
              AND cs.creator_id = t.creator_id
              AND cs.status = 'active'
          )
        )::int AS sub_converted_pairs,
        COUNT(*) FILTER (WHERE COALESCE(cr_id.is_managed, cr_tg.is_managed, false) = true)::int AS managed_creator_follows,
        COUNT(*) FILTER (WHERE COALESCE(cr_id.is_managed, cr_tg.is_managed, false) = false)::int AS web_creator_follows,
        (
          SELECT COALESCE(SUM(cnt), 0)::int FROM (
            SELECT COUNT(*) AS cnt
            FROM creator_follows cf2
            ${tfCfg.curInterval ? `WHERE cf2.created_at >= NOW() - INTERVAL '${tfCfg.curInterval}'` : ""}
            GROUP BY cf2.creator_id
            ORDER BY cnt DESC
            LIMIT 10
          ) t10
        ) AS top10_creator_follows
      FROM creator_follows t
      ${joinsSql}
      ${whereSql}
    `,
      params
    );
  })();

  const topVideosPromise = spec.isVideoAction
    ? pool.query(
        `
        WITH grouped AS (
          SELECT
            t.message_id,
            COUNT(*)::int AS period_actions,
            COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS organic_actions,
            COUNT(DISTINCT t.${spec.actorCol})::int AS unique_actors,
            MAX(t.created_at) AS last_action_at
          FROM ${spec.table} t
          ${joinsSql}
          ${whereSql}
          GROUP BY t.message_id
          ORDER BY period_actions DESC, last_action_at DESC
          LIMIT 12
        )
        SELECT
          g.message_id,
          g.period_actions,
          g.organic_actions,
          g.unique_actors,
          g.last_action_at,
          v.chat_id,
          v.caption,
          COALESCE(v.category, 'uncategorized') AS category,
          v.cloudflare_id,
          COALESCE(v.views, 0)::bigint AS views,
          COALESCE(v.likes_count, 0)::int AS all_likes,
          COALESCE(v.saves_count, 0)::int AS all_saves,
          COALESCE(v.comments_count, 0)::int AS all_comments,
          COALESCE(v.downloads_count, 0)::int AS all_downloads,
          COALESCE(cu_id.id, cu_tg.id) AS creator_id,
          COALESCE(cu_id.username, cu_tg.username, 'creator') AS creator_username,
          COALESCE(cu_id.display_name, cu_tg.display_name, cu_id.username, cu_tg.username, 'Creator') AS creator_display_name,
          COALESCE(cu_id.is_managed, cu_tg.is_managed, false) AS creator_is_managed
        FROM grouped g
        LEFT JOIN videos v ON v.message_id = g.message_id
        LEFT JOIN app_users cu_id ON cu_id.id::bigint = v.uploader_id
        LEFT JOIN app_users cu_tg ON cu_id.id IS NULL AND cu_tg.telegram_user_id = v.uploader_id
        ORDER BY g.period_actions DESC, v.views DESC NULLS LAST
      `,
        params
      )
    : Promise.resolve({ rows: [] });

  const [
    allTimeRes,
    periodRes,
    prevPeriodRes,
    extrasRes,
    trajectoryRes,
    hourlyRes,
    categoryRes,
    tierRes,
    countryRes,
    deviceRes,
    topVideosRes,
    topCreatorsRes,
    powerUsersRes,
    streamCountRes,
    streamRowsRes
  ] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS all_time_total,
        COUNT(*) FILTER (WHERE COALESCE(au.is_userbot, false) = false)::int AS all_time_organic,
        COUNT(*) FILTER (WHERE COALESCE(au.is_userbot, false) = true)::int AS all_time_userbot,
        COUNT(*) FILTER (WHERE t.created_at >= NOW() - INTERVAL '24 hours')::int AS vel_24h,
        COUNT(*) FILTER (WHERE t.created_at >= NOW() - INTERVAL '24 hours' AND COALESCE(au.is_userbot, false) = false)::int AS vel_24h_organic,
        COUNT(*) FILTER (WHERE t.created_at >= NOW() - INTERVAL '7 days')::int AS vel_7d,
        COUNT(*) FILTER (WHERE t.created_at >= NOW() - INTERVAL '7 days' AND COALESCE(au.is_userbot, false) = false)::int AS vel_7d_organic,
        COUNT(*) FILTER (WHERE t.created_at >= NOW() - INTERVAL '30 days')::int AS vel_30d
      FROM ${spec.table} t
      LEFT JOIN app_users au ON au.id = t.${spec.actorCol}
    `),
    pool.query(
      `
      SELECT
        COUNT(*)::int AS period_total,
        COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS period_organic,
        COUNT(*) FILTER (WHERE ${actorIsBotExpr} = true)::int AS period_userbot,
        COUNT(DISTINCT t.${spec.actorCol})::int AS unique_actors,
        COUNT(DISTINCT t.${spec.actorCol}) FILTER (WHERE COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW())))::int AS vip_actors,
        COUNT(DISTINCT t.${spec.actorCol}) FILTER (WHERE COALESCE(au.email_verified, false) = true)::int AS verified_actors,
        COUNT(DISTINCT ${targetExpr})::int AS unique_targets
      FROM ${spec.table} t
      ${joinsSql}
      ${whereSql}
    `,
      params
    ),
    prevPeriodPromise,
    signalExtrasPromise,
    pool.query(
      `
      WITH buckets AS (
        SELECT generate_series(
          DATE_TRUNC('${tfCfg.bucket}', NOW() - INTERVAL '${tfCfg.seriesOffset}'),
          DATE_TRUNC('${tfCfg.bucket}', NOW()),
          '${tfCfg.step}'::interval
        ) AS b
      ),
      agg AS (
        SELECT
          DATE_TRUNC('${tfCfg.bucket}', t.created_at) AS b,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS organic,
          COUNT(*) FILTER (WHERE ${actorIsBotExpr} = true)::int AS userbot,
          COUNT(DISTINCT t.${spec.actorCol}) FILTER (WHERE COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW())))::int AS vip_actors
          ${
            spec.key === "comments"
              ? `, COUNT(*) FILTER (WHERE t.parent_id IS NOT NULL)::int AS secondary`
              : spec.isVideoAction
                ? `, COUNT(*) FILTER (WHERE LOWER(COALESCE(v.category, '')) = 'premium')::int AS secondary`
                : `, COUNT(DISTINCT t.creator_id)::int AS secondary`
          }
        FROM ${spec.table} t
        ${joinsSql}
        ${nonTimeWhereSql ? `${nonTimeWhereSql} AND` : "WHERE"} t.created_at >= NOW() - INTERVAL '${tfCfg.seriesOffset}' - INTERVAL '1 hour'
        GROUP BY 1
      )
      SELECT
        TO_CHAR(buckets.b, '${tfCfg.fmt}') AS date,
        TO_CHAR(buckets.b, '${tfCfg.labelFmt}') AS label,
        COALESCE(agg.total, 0)::int AS total,
        COALESCE(agg.organic, 0)::int AS organic,
        COALESCE(agg.userbot, 0)::int AS userbot,
        COALESCE(agg.vip_actors, 0)::int AS vip_actors,
        COALESCE(agg.secondary, 0)::int AS secondary
      FROM buckets
      LEFT JOIN agg ON buckets.b = agg.b
      ORDER BY buckets.b ASC
    `,
      nonTimeParams
    ),
    pool.query(
      `
      WITH hrs AS (SELECT generate_series(0, 23) AS hr),
      agg AS (
        SELECT
          EXTRACT(HOUR FROM t.created_at)::int AS hr,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS organic
        FROM ${spec.table} t
        ${joinsSql}
        ${whereSql}
        GROUP BY 1
      )
      SELECT hrs.hr AS hour, COALESCE(agg.total, 0)::int AS total, COALESCE(agg.organic, 0)::int AS organic
      FROM hrs
      LEFT JOIN agg ON hrs.hr = agg.hr
      ORDER BY hrs.hr ASC
    `,
      params
    ),
    pool.query(
      spec.isVideoAction
        ? `
        SELECT
          LOWER(COALESCE(NULLIF(TRIM(v.category), ''), 'uncategorized')) AS category,
          COUNT(*)::int AS count,
          COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS organic_count,
          COUNT(DISTINCT t.${spec.actorCol})::int AS unique_actors,
          COUNT(DISTINCT t.message_id)::int AS unique_targets
        FROM ${spec.table} t
        ${joinsSql}
        ${whereSql}
        GROUP BY 1
        ORDER BY count DESC
        LIMIT 12
      `
        : `
        SELECT
          COALESCE(NULLIF(TRIM(cr_id.creator_category), ''), NULLIF(TRIM(cr_tg.creator_category), ''), 'Creator') AS category,
          COUNT(*)::int AS count,
          COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS organic_count,
          COUNT(DISTINCT t.follower_id)::int AS unique_actors,
          COUNT(DISTINCT t.creator_id)::int AS unique_targets
        FROM creator_follows t
        ${joinsSql}
        ${whereSql}
        GROUP BY 1
        ORDER BY count DESC
        LIMIT 12
      `,
      params
    ),
    pool.query(
      `
      SELECT
        CASE
          WHEN ${actorIsBotExpr} = true THEN 'Userbot Fleet'
          WHEN COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW())) THEN 'VIP Member'
          WHEN COALESCE(au.email_verified, false) = true THEN 'Verified Free'
          ELSE 'Unverified Free'
        END AS label,
        COUNT(*)::int AS actions,
        COUNT(DISTINCT t.${spec.actorCol})::int AS unique_users
      FROM ${spec.table} t
      ${joinsSql}
      ${whereSql}
      GROUP BY 1
      ORDER BY actions DESC
    `,
      params
    ),
    pool.query(
      `
      SELECT
        COALESCE(NULLIF(UPPER(TRIM(au.signup_country)), ''), 'UNKNOWN') AS country,
        COUNT(*)::int AS actions,
        COUNT(DISTINCT t.${spec.actorCol})::int AS unique_users
      FROM ${spec.table} t
      ${joinsSql}
      ${whereSql ? `${whereSql} AND` : "WHERE"} ${actorIsBotExpr} = false
      GROUP BY 1
      ORDER BY actions DESC
      LIMIT 10
    `,
      params
    ),
    pool.query(
      `
      SELECT
        COALESCE(NULLIF(LOWER(TRIM(au.signup_device)), ''), 'unknown') AS device,
        COUNT(*)::int AS actions,
        COUNT(DISTINCT t.${spec.actorCol})::int AS unique_users
      FROM ${spec.table} t
      ${joinsSql}
      ${whereSql ? `${whereSql} AND` : "WHERE"} ${actorIsBotExpr} = false
      GROUP BY 1
      ORDER BY actions DESC
      LIMIT 6
    `,
      params
    ),
    topVideosPromise,
    pool.query(
      `
      WITH target_creators AS (
        SELECT
          ${creatorIdExpr} AS cid,
          COUNT(*)::int AS period_actions,
          COUNT(*) FILTER (WHERE ${actorIsBotExpr} = false)::int AS organic_actions,
          COUNT(DISTINCT t.${spec.actorCol})::int AS unique_actors
        FROM ${spec.table} t
        ${joinsSql}
        ${whereSql}
        GROUP BY 1
        HAVING ${creatorIdExpr} IS NOT NULL
        ORDER BY organic_actions DESC, period_actions DESC
        LIMIT 20
      ),
      creator_refs AS (
        SELECT
          tc.*,
          u.username,
          COALESCE(u.display_name, u.username) AS display_name,
          u.avatar_url,
          COALESCE(u.creator_category, 'Creator') AS creator_category,
          COALESCE(u.is_verified, false) AS is_verified,
          COALESCE(u.is_managed, false) AS is_managed,
          COALESCE(u.subscription_price, 0)::numeric AS subscription_price,
          u.kyc_status,
          u.telegram_user_id
        FROM target_creators tc
        JOIN app_users u ON u.id = tc.cid
      ),
      creator_ref_ids AS (
        SELECT cid, cid::bigint AS ref_id FROM creator_refs
        UNION
        SELECT cid, telegram_user_id AS ref_id FROM creator_refs WHERE telegram_user_id IS NOT NULL
      ),
      creator_vids AS (
        SELECT
          cr.cid,
          COUNT(v.id)::int AS catalog_posts,
          COALESCE(SUM(v.views), 0)::bigint AS catalog_views
        FROM creator_ref_ids cr
        JOIN videos v ON v.uploader_id = cr.ref_id
        GROUP BY cr.cid
      ),
      creator_sub_counts AS (
        SELECT
          cr.cid,
          COUNT(cs.id)::int AS active_subs
        FROM creator_ref_ids cr
        JOIN creator_subscriptions cs ON cs.creator_id = cr.ref_id
          AND cs.status = 'active'
          AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
        GROUP BY cr.cid
      )
      SELECT
        cr.cid AS creator_id,
        cr.username,
        cr.display_name,
        cr.avatar_url,
        cr.creator_category,
        cr.is_verified,
        cr.is_managed,
        cr.subscription_price::float AS subscription_price,
        cr.kyc_status,
        cr.period_actions,
        cr.organic_actions,
        cr.unique_actors,
        COALESCE(cv.catalog_posts, 0)::int AS catalog_posts,
        COALESCE(cv.catalog_views, 0)::bigint AS catalog_views,
        COALESCE(cs.active_subs, 0)::int AS active_subs
      FROM creator_refs cr
      LEFT JOIN creator_vids cv ON cv.cid = cr.cid
      LEFT JOIN creator_sub_counts cs ON cs.cid = cr.cid
      ORDER BY cr.organic_actions DESC, cr.period_actions DESC
      LIMIT 15
    `,
      params
    ),
    pool.query(
      `
      WITH ranked_actors AS (
        SELECT
          t.${spec.actorCol} AS actor_id,
          COUNT(*)::int AS period_actions,
          MAX(t.created_at) AS last_action_at
        FROM ${spec.table} t
        ${joinsSql}
        ${whereSql}
        GROUP BY t.${spec.actorCol}
        ORDER BY period_actions DESC, last_action_at DESC
        LIMIT 12
      )
      SELECT
        ra.actor_id AS user_id,
        ra.period_actions,
        ra.last_action_at,
        u.username,
        COALESCE(u.display_name, u.username) AS display_name,
        u.avatar_url,
        (COALESCE(u.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = u.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS is_premium,
        COALESCE(u.is_userbot, false) AS is_userbot,
        COALESCE(u.email_verified, false) AS email_verified,
        COALESCE(u.stars_balance, 0)::int AS stars_balance,
        u.signup_country,
        u.signup_device,
        (SELECT COUNT(*)::int FROM creator_subscriptions cs WHERE cs.subscriber_id = ra.actor_id AND cs.status = 'active') AS creator_subs_count
      FROM ranked_actors ra
      LEFT JOIN app_users u ON u.id = ra.actor_id
      ORDER BY ra.period_actions DESC, ra.last_action_at DESC
    `,
      params
    ),
    pool.query(
      `
      SELECT COUNT(*)::int AS total
      FROM ${spec.table} t
      ${joinsSql}
      ${whereSql}
    `,
      params
    ),
    pool.query(
      spec.isVideoAction
        ? `
        SELECT
          t.id AS event_id,
          t.created_at,
          t.${spec.actorCol} AS user_id,
          t.message_id,
          au.username AS actor_username,
          COALESCE(au.display_name, au.username) AS actor_display_name,
          au.avatar_url AS actor_avatar_url,
          (COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS actor_is_premium,
          COALESCE(au.is_userbot, false) AS actor_is_userbot,
          COALESCE(au.email_verified, false) AS actor_email_verified,
          au.signup_country AS actor_country,
          au.signup_device AS actor_device,
          v.chat_id,
          v.caption AS video_caption,
          COALESCE(v.category, 'uncategorized') AS video_category,
          v.cloudflare_id,
          COALESCE(v.views, 0)::bigint AS video_views,
          COALESCE(cr_id.id, cr_tg.id) AS creator_id,
          COALESCE(cr_id.username, cr_tg.username) AS creator_username,
          COALESCE(cr_id.display_name, cr_tg.display_name, cr_id.username, cr_tg.username) AS creator_display_name,
          COALESCE(cr_id.is_managed, cr_tg.is_managed, false) AS creator_is_managed
          ${
            spec.key === "comments"
              ? `, t.content AS comment_content, t.parent_id AS comment_parent_id, t.media_url AS comment_media_url, t.media_type AS comment_media_type, COALESCE(t.likes_count, 0)::int AS comment_likes`
              : spec.key === "saves"
                ? `, EXISTS(SELECT 1 FROM video_downloads vd WHERE vd.user_id = t.user_id AND vd.video_message_id = t.message_id) AS converted_download`
                : `, EXISTS(SELECT 1 FROM saves s WHERE s.user_id = t.user_id AND s.message_id = t.message_id) AS also_saved`
          }
        FROM ${spec.table} t
        ${joinsSql}
        ${whereSql}
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `
        : `
        SELECT
          t.id AS event_id,
          t.created_at,
          t.follower_id AS user_id,
          t.creator_id AS target_creator_id,
          au.username AS actor_username,
          COALESCE(au.display_name, au.username) AS actor_display_name,
          au.avatar_url AS actor_avatar_url,
          (COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS actor_is_premium,
          COALESCE(au.is_userbot, false) AS actor_is_userbot,
          COALESCE(au.email_verified, false) AS actor_email_verified,
          au.signup_country AS actor_country,
          au.signup_device AS actor_device,
          COALESCE(cr_id.id, cr_tg.id) AS creator_id,
          COALESCE(cr_id.username, cr_tg.username) AS creator_username,
          COALESCE(cr_id.display_name, cr_tg.display_name, cr_id.username, cr_tg.username) AS creator_display_name,
          COALESCE(cr_id.creator_category, cr_tg.creator_category, 'Creator') AS creator_category,
          COALESCE(cr_id.is_managed, cr_tg.is_managed, false) AS creator_is_managed,
          COALESCE(cr_id.is_verified, cr_tg.is_verified, false) AS creator_is_verified,
          EXISTS(
            SELECT 1 FROM creator_subscriptions cs
            WHERE cs.subscriber_id = t.follower_id AND cs.creator_id = t.creator_id AND cs.status = 'active'
          ) AS has_subscribed
        FROM creator_follows t
        ${joinsSql}
        ${whereSql}
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `,
      [...params, limit, offset]
    )
  ]);

  const at = allTimeRes.rows[0] || {};
  const pr = periodRes.rows[0] || {};
  const prevTotal = Number(prevPeriodRes.rows[0]?.prev_total || 0);
  const ex = extrasRes.rows[0] || {};
  const periodTotal = Number(pr.period_total || 0);
  const periodOrganic = Number(pr.period_organic || 0);
  const periodUserbot = Number(pr.period_userbot || 0);
  const uniqueActors = Number(pr.unique_actors || 0);
  const vipActors = Number(pr.vip_actors || 0);

  const growthPct =
    tfCfg.curInterval && prevTotal > 0
      ? Number((((periodTotal - prevTotal) / prevTotal) * 100).toFixed(1))
      : null;

  const summary = {
    type: spec.key,
    label: spec.label,
    timeframe,
    actor_filter: actorFilter,
    all_time_total: Number(at.all_time_total || 0),
    all_time_organic: Number(at.all_time_organic || 0),
    all_time_userbot: Number(at.all_time_userbot || 0),
    vel_24h: Number(at.vel_24h || 0),
    vel_24h_organic: Number(at.vel_24h_organic || 0),
    vel_7d: Number(at.vel_7d || 0),
    vel_7d_organic: Number(at.vel_7d_organic || 0),
    vel_30d: Number(at.vel_30d || 0),
    period_total: periodTotal,
    period_organic: periodOrganic,
    period_userbot: periodUserbot,
    prev_period_total: prevTotal,
    growth_pct: growthPct,
    organic_share_pct: periodTotal > 0 ? Number(((periodOrganic / periodTotal) * 100).toFixed(1)) : 0,
    userbot_share_pct: periodTotal > 0 ? Number(((periodUserbot / periodTotal) * 100).toFixed(1)) : 0,
    unique_actors: uniqueActors,
    vip_actors: vipActors,
    vip_actor_share_pct: uniqueActors > 0 ? Number(((vipActors / uniqueActors) * 100).toFixed(1)) : 0,
    verified_actors: Number(pr.verified_actors || 0),
    unique_targets: Number(pr.unique_targets || 0),
    avg_actions_per_actor: uniqueActors > 0 ? Number((periodTotal / uniqueActors).toFixed(2)) : 0
  };

  if (spec.key === "likes") {
    const touchedViews = Number(ex.touched_views || 0);
    summary.touched_views = touchedViews;
    summary.conversion_rate_pct = touchedViews > 0 ? Number(((periodTotal / touchedViews) * 100).toFixed(2)) : 0;
    summary.bookmark_overlap_count = Number(ex.bookmark_overlap_count || 0);
    summary.bookmark_overlap_pct = periodTotal > 0 ? Number(((summary.bookmark_overlap_count / periodTotal) * 100).toFixed(1)) : 0;
    summary.download_overlap_count = Number(ex.download_overlap_count || 0);
    summary.download_overlap_pct = periodTotal > 0 ? Number(((summary.download_overlap_count / periodTotal) * 100).toFixed(1)) : 0;
    summary.vip_content_share_pct = periodTotal > 0 ? Number(((Number(ex.vip_content_count || 0) / periodTotal) * 100).toFixed(1)) : 0;
  } else if (spec.key === "comments") {
    const touchedViews = Number(ex.touched_views || 0);
    summary.touched_views = touchedViews;
    summary.conversion_rate_pct = touchedViews > 0 ? Number(((periodTotal / touchedViews) * 100).toFixed(2)) : 0;
    summary.reply_count = Number(ex.reply_count || 0);
    summary.root_count = Number(ex.root_count || 0);
    summary.reply_ratio_pct = periodTotal > 0 ? Number(((summary.reply_count / periodTotal) * 100).toFixed(1)) : 0;
    summary.media_comment_count = Number(ex.media_comment_count || 0);
    summary.avg_comment_length = Number(ex.avg_comment_length || 0);
    summary.total_comment_likes = Number(ex.total_comment_likes || 0);
    summary.total_comment_dislikes = Number(ex.total_comment_dislikes || 0);
  } else if (spec.key === "saves") {
    const touchedViews = Number(ex.touched_views || 0);
    const windowLikes = Number(ex.window_likes_total || 0);
    summary.touched_views = touchedViews;
    summary.conversion_rate_pct = touchedViews > 0 ? Number(((periodTotal / touchedViews) * 100).toFixed(2)) : 0;
    summary.download_overlap_count = Number(ex.download_overlap_count || 0);
    summary.download_overlap_pct = periodTotal > 0 ? Number(((summary.download_overlap_count / periodTotal) * 100).toFixed(1)) : 0;
    summary.vip_content_share_pct = periodTotal > 0 ? Number(((Number(ex.vip_content_count || 0) / periodTotal) * 100).toFixed(1)) : 0;
    summary.save_to_like_ratio_pct = windowLikes > 0 ? Number(((periodTotal / windowLikes) * 100).toFixed(1)) : 0;
  } else {
    const top10 = Number(ex.top10_creator_follows || 0);
    const managedF = Number(ex.managed_creator_follows || 0);
    summary.sub_converted_pairs = Number(ex.sub_converted_pairs || 0);
    summary.sub_conversion_pct = periodTotal > 0 ? Number(((summary.sub_converted_pairs / periodTotal) * 100).toFixed(2)) : 0;
    summary.managed_share_pct = periodTotal > 0 ? Number(((managedF / periodTotal) * 100).toFixed(1)) : 0;
    summary.web_share_pct = periodTotal > 0 ? Number((100 - summary.managed_share_pct).toFixed(1)) : 0;
    summary.top10_concentration_pct = periodTotal > 0 ? Number(((top10 / periodTotal) * 100).toFixed(1)) : 0;
  }

  const categoryBreakdown = categoryRes.rows.map((r) => ({
    category: r.category,
    count: Number(r.count || 0),
    organic_count: Number(r.organic_count || 0),
    unique_actors: Number(r.unique_actors || 0),
    unique_targets: Number(r.unique_targets || 0),
    share_pct: periodTotal > 0 ? Number(((Number(r.count || 0) / periodTotal) * 100).toFixed(1)) : 0
  }));

  const tierTotal = tierRes.rows.reduce((s, r) => s + Number(r.actions || 0), 0) || 1;
  const countryTotal = countryRes.rows.reduce((s, r) => s + Number(r.actions || 0), 0) || 1;
  const deviceTotal = deviceRes.rows.reduce((s, r) => s + Number(r.actions || 0), 0) || 1;

  const topCreators = topCreatorsRes.rows.map((c) => {
    const acts = Number(c.period_actions || 0);
    const subs = Number(c.active_subs || 0);
    return {
      ...c,
      catalog_views: Number(c.catalog_views || 0),
      paid_sub_conversion_pct: acts > 0 ? Number(((subs / acts) * 100).toFixed(2)) : 0
    };
  });

  const opportunities = topCreators
    .filter((c) => !c.is_managed && Number(c.organic_actions || 0) >= 3 && (Number(c.active_subs || 0) === 0 || Number(c.subscription_price || 0) === 0))
    .slice(0, 5);

  const topVideos = topVideosRes.rows.map((v) => {
    const views = Number(v.views || 0);
    const pa = Number(v.period_actions || 0);
    return {
      ...v,
      views,
      action_rate_pct: views > 0 ? Number(((pa / views) * 100).toFixed(2)) : 0
    };
  });

  const totalMatching = Number(streamCountRes.rows[0]?.total || 0);
  const hourlyHeatmap = hourlyRes.rows;

  const insights = buildGrowthInsights({
    spec,
    summary,
    categoryBreakdown,
    hourlyHeatmap,
    topCreators,
    opportunities
  });

  return {
    type: spec.key,
    label: spec.label,
    summary,
    trajectory: trajectoryRes.rows,
    hourly_heatmap: hourlyHeatmap,
    category_breakdown: categoryBreakdown,
    audience_segments: {
      tiers: tierRes.rows.map((r) => ({
        label: r.label,
        actions: Number(r.actions || 0),
        unique_users: Number(r.unique_users || 0),
        share_pct: Number(((Number(r.actions || 0) / tierTotal) * 100).toFixed(1))
      })),
      countries: countryRes.rows.map((r) => ({
        country: r.country,
        actions: Number(r.actions || 0),
        unique_users: Number(r.unique_users || 0),
        share_pct: Number(((Number(r.actions || 0) / countryTotal) * 100).toFixed(1))
      })),
      devices: deviceRes.rows.map((r) => ({
        device: r.device,
        actions: Number(r.actions || 0),
        unique_users: Number(r.unique_users || 0),
        share_pct: Number(((Number(r.actions || 0) / deviceTotal) * 100).toFixed(1))
      }))
    },
    top_videos: topVideos,
    top_creators: topCreators,
    opportunities,
    power_users: powerUsersRes.rows,
    insights,
    stream: streamRowsRes.rows,
    pagination: {
      total: totalMatching,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalMatching / limit))
    }
  };
}

export async function fetchEngagementExportRows(pool, type, query = {}, limit = 10000) {
  const spec = ENGAGEMENT_SPECS[String(type || "").toLowerCase()];
  if (!spec) throw new Error(`Invalid engagement export type: ${type}`);
  const timeframe = normalizeTimeframe(query.timeframe || query.timeRange || "all");
  const actorFilter = normalizeActorFilter(query.actor || "all");
  const category = String(query.category || "all").trim();
  const search = String(query.search || query.q || "").trim();
  const joinsSql = getBaseJoins(spec);
  const { whereSql, params } = buildFilteredWhere({ spec, timeframe, actorFilter, category, search, includeTime: true });
  const safeLimit = Math.min(25000, Math.max(1, Number(limit) || 10000));

  const sql = spec.isVideoAction
    ? `
      SELECT
        t.id AS event_id,
        t.created_at,
        au.username AS actor_username,
        COALESCE(au.is_userbot, false) AS is_userbot,
        (COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS is_vip_actor,
        COALESCE(au.signup_country, 'UNKNOWN') AS actor_country,
        COALESCE(au.signup_device, 'unknown') AS actor_device,
        t.message_id,
        COALESCE(v.category, 'uncategorized') AS category,
        LEFT(COALESCE(v.caption, ''), 120) AS video_caption,
        COALESCE(v.views, 0)::bigint AS video_views,
        COALESCE(cr_id.username, cr_tg.username, '') AS creator_username
        ${spec.key === "comments" ? `, LEFT(COALESCE(t.content, ''), 200) AS comment_content, (t.parent_id IS NOT NULL) AS is_reply` : ""}
      FROM ${spec.table} t
      ${joinsSql}
      ${whereSql}
      ORDER BY t.created_at DESC, t.id DESC
      LIMIT $${params.length + 1}
    `
    : `
      SELECT
        t.id AS event_id,
        t.created_at,
        au.username AS follower_username,
        COALESCE(au.is_userbot, false) AS is_userbot,
        (COALESCE(au.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = au.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) AS is_vip_follower,
        COALESCE(au.signup_country, 'UNKNOWN') AS follower_country,
        COALESCE(au.signup_device, 'unknown') AS follower_device,
        COALESCE(cr_id.username, cr_tg.username, '') AS creator_username,
        COALESCE(cr_id.creator_category, cr_tg.creator_category, 'Creator') AS creator_category,
        COALESCE(cr_id.is_managed, cr_tg.is_managed, false) AS creator_is_managed,
        EXISTS(
          SELECT 1 FROM creator_subscriptions cs
          WHERE cs.subscriber_id = t.follower_id AND cs.creator_id = t.creator_id AND cs.status = 'active'
        ) AS subscribed_vip
      FROM creator_follows t
      ${joinsSql}
      ${whereSql}
      ORDER BY t.created_at DESC, t.id DESC
      LIMIT $${params.length + 1}
    `;

  const res = await pool.query(sql, [...params, safeLimit]);
  return res.rows;
}
