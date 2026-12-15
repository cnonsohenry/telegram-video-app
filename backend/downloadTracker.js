import pool from "./db.js";

const COUNTRY_NAMES = {
  NG: "Nigeria",
  US: "United States",
  GB: "United Kingdom",
  GH: "Ghana",
  ZA: "South Africa",
  KE: "Kenya",
  BJ: "Benin",
  TG: "Togo",
  CM: "Cameroon",
  CI: "Ivory Coast",
  SN: "Senegal",
  EG: "Egypt",
  RW: "Rwanda",
  UG: "Uganda",
  TZ: "Tanzania",
  CA: "Canada",
  DE: "Germany",
  FR: "France",
  IT: "Italy",
  ES: "Spain",
  NL: "Netherlands",
  IN: "India",
  BR: "Brazil",
  AE: "United Arab Emirates",
  AU: "Australia",
  IE: "Ireland",
  MY: "Malaysia",
  PH: "Philippines",
  SE: "Sweden",
  NO: "Norway",
  CH: "Switzerland",
  BE: "Belgium",
  PL: "Poland",
  TR: "Turkey"
};

/**
 * Parses user agent string to extract device type, OS, and browser.
 */
export function parseUserAgent(uaString = "") {
  if (!uaString || typeof uaString !== "string") {
    return { deviceType: "desktop", os: "Unknown", browser: "Unknown" };
  }

  const ua = uaString.toLowerCase();

  // 1. Device Type
  let deviceType = "desktop";
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) {
    deviceType = "tablet";
  } else if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) {
    deviceType = "mobile";
  }

  // 2. Operating System
  let os = "Unknown";
  if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/windows/i.test(ua)) os = "Windows";
  else if (/macintosh|mac os x/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";
  else if (/cros/i.test(ua)) os = "ChromeOS";

  // 3. Browser
  let browser = "Unknown";
  if (/edg/i.test(ua)) browser = "Edge";
  else if (/samsungbrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/opr|opera/i.test(ua)) browser = "Opera";
  else if (/chrome|crios/i.test(ua)) browser = "Chrome";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browser = "Safari";

  return { deviceType, os, browser };
}

/**
 * Extracts client IP and geo information from request headers.
 */
export function extractClientInfo(req) {
  const ip = req.headers["cf-connecting-ip"] || 
             req.headers["x-real-ip"] || 
             (req.headers["x-forwarded-for"] ? req.headers["x-forwarded-for"].split(",")[0].trim() : null) || 
             req.socket?.remoteAddress || 
             "Unknown";

  const rawCountry = (req.headers["cf-ipcountry"] || req.headers["x-country-code"] || "").toUpperCase();
  const countryCode = rawCountry && rawCountry !== "XX" && rawCountry !== "T1" ? rawCountry : "Unknown";
  const countryName = COUNTRY_NAMES[countryCode] || (countryCode !== "Unknown" ? countryCode : "Unknown Location");
  const rawCity = req.headers["cf-ipcity"] || req.headers["x-city"] || null;
  const city = rawCity && rawCity !== "" ? decodeURIComponent(rawCity) : null;
  const userAgent = req.headers["user-agent"] || "Unknown";

  const { deviceType, os, browser } = parseUserAgent(userAgent);

  return {
    ipAddress: ip,
    countryCode,
    countryName,
    city,
    deviceType,
    os,
    browser,
    userAgent
  };
}

/**
 * Records a completed or initiated video download asynchronously.
 * Never throws to callers to preserve fast response times.
 */
export async function recordVideoDownload({
  video,
  currentUser,
  clientInfo,
  isWatermarked = true
}) {
  try {
    if (!video || !currentUser) return;

    // Fetch creator details if uploader_id exists
    let uploaderUsername = null;
    if (video.uploader_id) {
      try {
        const uploaderRes = await pool.query(
          "SELECT username FROM app_users WHERE id = $1 LIMIT 1",
          [video.uploader_id]
        );
        if (uploaderRes.rows.length > 0) {
          uploaderUsername = uploaderRes.rows[0].username;
        }
      } catch (err) {}
    }

    // 1. Insert download record
    await pool.query(
      `INSERT INTO video_downloads (
        video_id,
        video_message_id,
        video_caption,
        video_category,
        uploader_id,
        uploader_username,
        user_id,
        username,
        user_email,
        user_role,
        ip_address,
        country_code,
        country_name,
        city,
        device_type,
        browser,
        os,
        user_agent,
        is_watermarked,
        downloaded_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, NOW())`,
      [
        video.id || null,
        video.message_id ? String(video.message_id) : String(video.id),
        video.caption ? video.caption.slice(0, 500) : "",
        video.category || "general",
        video.uploader_id || null,
        uploaderUsername,
        currentUser.id,
        currentUser.username || "Anonymous",
        currentUser.email || null,
        currentUser.role || "user",
        clientInfo?.ipAddress || "Unknown",
        clientInfo?.countryCode || "Unknown",
        clientInfo?.countryName || "Unknown",
        clientInfo?.city || null,
        clientInfo?.deviceType || "desktop",
        clientInfo?.browser || "Unknown",
        clientInfo?.os || "Unknown",
        clientInfo?.userAgent ? clientInfo.userAgent.slice(0, 500) : "",
        Boolean(isWatermarked)
      ]
    );

    // 2. Increment video downloads count
    if (video.id) {
      await pool.query(
        "UPDATE videos SET downloads_count = COALESCE(downloads_count, 0) + 1 WHERE id = $1",
        [video.id]
      );
    }

    // 3. Record download telemetry event in user_activity_events
    try {
      await pool.query(
        `INSERT INTO user_activity_events
          (user_id, event_type, event_category, target_type, target_id, category, metadata, source, country_code, device_type)
         VALUES ($1, 'download', 'engagement', 'video', $2, $3, $4::jsonb, 'server', $5, $6)`,
        [
          currentUser.id || null,
          video.message_id ? String(video.message_id) : String(video.id || ""),
          video.category || "general",
          JSON.stringify({ is_watermarked: Boolean(isWatermarked), uploader_username: uploaderUsername || null }),
          clientInfo?.countryCode || null,
          clientInfo?.deviceType || null
        ]
      );
    } catch {}
  } catch (err) {
    console.error("⚠️ [DOWNLOAD-TRACKER] Error logging download:", err.message);
  }
}

/**
 * Retrieves comprehensive download intelligence, filtered logs, and aggregations for the Admin Dashboard.
 */
export async function getAdminDownloadsData({
  page = 1,
  limit = 25,
  maxLimit = 100,
  includeStats = true,
  search = "",
  category = "all",
  timeframe = "all",
  startDate = null,
  endDate = null,
  device = "all"
}) {
  const safeMax = Math.min(25000, Math.max(100, Number(maxLimit) || 100));
  const safeLimit = Math.min(safeMax, Math.max(1, Number(limit) || 25));
  const offset = (Math.max(1, Number(page)) - 1) * safeLimit;

  const whereConditions = ["1=1"];
  const queryParams = [];

  // Search filter (username, email, video_id, message_id, caption, country, ip)
  if (search && search.trim() !== "") {
    queryParams.push(`%${search.trim().toLowerCase()}%`);
    const pIndex = queryParams.length;
    whereConditions.push(`(
      LOWER(vd.username) LIKE $${pIndex} OR
      LOWER(vd.user_email) LIKE $${pIndex} OR
      LOWER(vd.video_message_id) LIKE $${pIndex} OR
      LOWER(vd.video_caption) LIKE $${pIndex} OR
      LOWER(vd.country_name) LIKE $${pIndex} OR
      LOWER(vd.ip_address) LIKE $${pIndex} OR
      LOWER(vd.uploader_username) LIKE $${pIndex}
    )`);
  }

  // Category filter
  if (category && category !== "all") {
    queryParams.push(category.toLowerCase());
    whereConditions.push(`vd.video_category = $${queryParams.length}`);
  }

  // Device filter
  if (device && device !== "all") {
    queryParams.push(device.toLowerCase());
    whereConditions.push(`LOWER(vd.device_type) = $${queryParams.length}`);
  }

  // Timeframe & custom date-range filter
  const parseBound = (val, isEnd) => {
    if (!val) return null;
    const str = String(val).trim();
    if (!str) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const d = new Date(`${str}T${isEnd ? "23:59:59.999" : "00:00:00.000"}Z`);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };
  const normStart = parseBound(startDate, false);
  const normEnd = parseBound(endDate, true);
  if (normStart || normEnd) {
    if (normStart) {
      queryParams.push(normStart);
      whereConditions.push(`vd.downloaded_at >= $${queryParams.length}::timestamptz::timestamp`);
    }
    if (normEnd) {
      queryParams.push(normEnd);
      whereConditions.push(`vd.downloaded_at <= $${queryParams.length}::timestamptz::timestamp`);
    }
  } else {
    const tf = String(timeframe || "all").trim().toLowerCase();
    if (tf === "today" || tf === "daily" || tf === "24h" || tf === "1d") {
      whereConditions.push("vd.downloaded_at >= NOW() - INTERVAL '24 hours'");
    } else if (tf === "7d" || tf === "weekly") {
      whereConditions.push("vd.downloaded_at >= NOW() - INTERVAL '7 days'");
    } else if (tf === "30d" || tf === "monthly") {
      whereConditions.push("vd.downloaded_at >= NOW() - INTERVAL '30 days'");
    } else if (tf === "365d" || tf === "yearly" || tf === "1y") {
      whereConditions.push("vd.downloaded_at >= NOW() - INTERVAL '365 days'");
    }
  }

  const whereClause = whereConditions.join(" AND ");

  // 1. Fetch paginated downloads list joined with app_users (downloader & creator) and videos (for thumbnail)
  const listParams = [...queryParams, safeLimit, offset];
  const listQuery = `
    SELECT 
      vd.id,
      vd.video_id,
      vd.video_message_id,
      vd.video_caption,
      vd.video_category,
      vd.uploader_id,
      vd.uploader_username,
      vd.user_id,
      vd.username,
      vd.user_email,
      vd.user_role,
      vd.ip_address,
      vd.country_code,
      vd.country_name,
      vd.city,
      vd.device_type,
      vd.browser,
      vd.os,
      vd.user_agent,
      vd.is_watermarked,
      vd.downloaded_at,
      u.avatar_url as user_avatar,
      (COALESCE(u.is_premium, false) = true OR EXISTS (SELECT 1 FROM creator_subscriptions cs_v WHERE cs_v.subscriber_id = u.id AND cs_v.status = 'active' AND (cs_v.expires_at IS NULL OR cs_v.expires_at > NOW()))) as user_is_premium,
      u.is_creator as user_is_creator,
      cr.display_name as creator_display_name,
      cr.avatar_url as creator_avatar,
      v.thumb_file_id,
      v.cloudflare_id
    FROM video_downloads vd
    LEFT JOIN app_users u ON vd.user_id = u.id
    LEFT JOIN app_users cr ON vd.uploader_id = cr.id
    LEFT JOIN videos v ON vd.video_id = v.id
    WHERE ${whereClause}
    ORDER BY vd.downloaded_at DESC
    LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
  `;

  // 2. Fetch total count for pagination
  const countQuery = `
    SELECT COUNT(*) as total
    FROM video_downloads vd
    WHERE ${whereClause}
  `;

  // 3. Overall KPI Stats (independent of list search for high-level context)
  const statsQuery = `
    SELECT 
      COUNT(*) as total_downloads,
      COUNT(*) FILTER (WHERE downloaded_at >= NOW() - INTERVAL '24 hours') as today_downloads,
      COUNT(*) FILTER (WHERE downloaded_at >= NOW() - INTERVAL '7 days') as week_downloads,
      COUNT(DISTINCT user_id) as unique_users,
      COUNT(DISTINCT video_id) as unique_videos
    FROM video_downloads
  `;

  // 4. Top downloaded videos
  const topVideosQuery = `
    SELECT 
      vd.video_id,
      vd.video_message_id,
      vd.video_caption,
      vd.video_category,
      vd.uploader_username,
      v.thumb_file_id,
      v.cloudflare_id,
      COUNT(*) as download_count
    FROM video_downloads vd
    LEFT JOIN videos v ON vd.video_id = v.id
    GROUP BY vd.video_id, vd.video_message_id, vd.video_caption, vd.video_category, vd.uploader_username, v.thumb_file_id, v.cloudflare_id
    ORDER BY download_count DESC
    LIMIT 6
  `;

  // 5. Geographic Breakdown (Top countries)
  const topCountriesQuery = `
    SELECT 
      COALESCE(country_code, 'Unknown') as country_code,
      COALESCE(country_name, 'Unknown') as country_name,
      COUNT(*) as count
    FROM video_downloads
    GROUP BY country_code, country_name
    ORDER BY count DESC
    LIMIT 8
  `;

  // 6. Device breakdown
  const deviceQuery = `
    SELECT 
      COALESCE(device_type, 'desktop') as device_type,
      COUNT(*) as count
    FROM video_downloads
    GROUP BY device_type
  `;

  // 7. Category breakdown
  const categoryQuery = `
    SELECT 
      COALESCE(video_category, 'other') as category,
      COUNT(*) as count
    FROM video_downloads
    GROUP BY video_category
    ORDER BY count DESC
    LIMIT 8
  `;

  if (!includeStats) {
    const [listRes, countRes] = await Promise.all([
      pool.query(listQuery, listParams),
      pool.query(countQuery, queryParams)
    ]);
    const total = parseInt(countRes.rows[0]?.total || "0", 10);
    const totalPages = Math.ceil(total / safeLimit);
    return {
      downloads: listRes.rows,
      pagination: {
        total,
        page: Number(page),
        limit: safeLimit,
        totalPages: totalPages > 0 ? totalPages : 1
      },
      stats: null
    };
  }

  // Execute in parallel
  const [
    listRes, 
    countRes, 
    statsRes, 
    topVideosRes, 
    topCountriesRes, 
    deviceRes, 
    categoryRes
  ] = await Promise.all([
    pool.query(listQuery, listParams),
    pool.query(countQuery, queryParams),
    pool.query(statsQuery),
    pool.query(topVideosQuery),
    pool.query(topCountriesQuery),
    pool.query(deviceQuery),
    pool.query(categoryQuery)
  ]);

  const total = parseInt(countRes.rows[0]?.total || "0", 10);
  const totalPages = Math.ceil(total / safeLimit);

  return {
    downloads: listRes.rows,
    pagination: {
      total,
      page: Number(page),
      limit: safeLimit,
      totalPages: totalPages > 0 ? totalPages : 1
    },
    stats: {
      total_downloads: parseInt(statsRes.rows[0]?.total_downloads || "0", 10),
      today_downloads: parseInt(statsRes.rows[0]?.today_downloads || "0", 10),
      week_downloads: parseInt(statsRes.rows[0]?.week_downloads || "0", 10),
      unique_users: parseInt(statsRes.rows[0]?.unique_users || "0", 10),
      unique_videos: parseInt(statsRes.rows[0]?.unique_videos || "0", 10),
      top_videos: topVideosRes.rows,
      top_countries: topCountriesRes.rows,
      device_breakdown: deviceRes.rows,
      category_breakdown: categoryRes.rows
    }
  };
}
