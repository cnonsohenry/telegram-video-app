import { APP_CONFIG } from "../config";

/**
 * Schema catalog matching backend EXPORT_SCHEMAS 1-to-1.
 */
export const EXPORT_DATASETS = {
  overview: {
    id: "overview",
    label: "Platform Overview Intelligence",
    shortLabel: "Overview KPIs & Trends",
    description: "Executive KPIs, rolling time-series trajectory, category share & top creators.",
    multiSheet: true,
    dateKey: "date",
    dateLabel: "Activity / Metric Date",
    columns: [
      { key: "date", label: "Date (UTC)", core: true },
      { key: "label", label: "Label", core: true },
      { key: "signups", label: "New Signups", core: true },
      { key: "uploads", label: "Video Uploads", core: true },
      { key: "stories", label: "24h Stories", core: true },
      { key: "approved_tx", label: "Approved Orders", core: true },
      { key: "usd_rev", label: "USD Revenue", core: true },
      { key: "ngn_rev", label: "NGN Revenue", core: true }
    ]
  },
  creators: {
    id: "creators",
    label: "Creators & CRM Directory",
    shortLabel: "Creators & CRM",
    description: "Creator profiles, subscriber revenue, Star gifts, catalog metrics & CRM notes count.",
    dateKey: "created_at",
    dateLabel: "Joined At",
    columns: [
      { key: "id", label: "Creator ID", core: true },
      { key: "username", label: "Username", core: true },
      { key: "display_name", label: "Display Name", core: true },
      { key: "email", label: "Email", core: false, pii: true },
      { key: "creator_category", label: "Category", core: true },
      { key: "account_type", label: "Source Type", core: true },
      { key: "is_verified", label: "Verified", core: true },
      { key: "subscription_price", label: "Monthly Rate (Stars)", core: true },
      { key: "subscribers_count", label: "Active Subscribers", core: true },
      { key: "subscription_revenue_usd", label: "Sub Revenue (USD)", core: false },
      { key: "subscription_revenue_stars", label: "Sub Revenue (Stars)", core: false },
      { key: "tips_count", label: "Gift Count", core: false },
      { key: "tips_total", label: "Gifts Total (Stars)", core: true },
      { key: "posts_count", label: "Catalog Videos", core: true },
      { key: "posts_24h", label: "Posts (24h)", core: false },
      { key: "total_views", label: "Total Views", core: true },
      { key: "active_stories_count", label: "Active Stories", core: false },
      { key: "notes_count", label: "CRM Notes", core: false },
      { key: "source_channel", label: "Telegram Source", core: false },
      { key: "last_posted_at", label: "Last Posted At", core: false },
      { key: "created_at", label: "Joined At", core: true }
    ]
  },
  creator_notes: {
    id: "creator_notes",
    label: "Creator CRM Dossier & Notes",
    shortLabel: "CRM Dossier",
    description: "Creator KPI summary paired with private internal CRM pipeline notes log.",
    dateKey: "created_at",
    dateLabel: "Note Created At",
    columns: [
      { key: "id", label: "Note ID", core: true },
      { key: "creator_id", label: "Creator ID", core: false },
      { key: "creator_username", label: "Creator Handle", core: true },
      { key: "tag", label: "Tag", core: true },
      { key: "note_text", label: "Note Text", core: true },
      { key: "admin_username", label: "Author Admin", core: true },
      { key: "created_at", label: "Created At", core: true },
      { key: "updated_at", label: "Updated At", core: false }
    ]
  },
  videos: {
    id: "videos",
    label: "Content Catalog",
    shortLabel: "Content Catalog",
    description: "Indexed videos with category, creator attribution, engagement metrics & storage node.",
    dateKey: "created_at",
    dateLabel: "Uploaded At",
    columns: [
      { key: "id", label: "Video ID", core: true },
      { key: "chat_id", label: "Chat ID", core: false },
      { key: "message_id", label: "Message ID", core: true },
      { key: "caption", label: "Caption", core: true },
      { key: "category", label: "Category", core: true },
      { key: "uploader_username", label: "Uploader Handle", core: true },
      { key: "uploader_is_userbot", label: "Userbot Post", core: false },
      { key: "views", label: "Views", core: true },
      { key: "likes_count", label: "Likes", core: false },
      { key: "comments_count", label: "Comments", core: false },
      { key: "shares_count", label: "Shares", core: false },
      { key: "saves_count", label: "Saves", core: false },
      { key: "reposts_count", label: "Reposts", core: false },
      { key: "downloads_count", label: "Downloads", core: true },
      { key: "duration", label: "Duration (s)", core: false },
      { key: "is_community", label: "Community Post", core: false },
      { key: "flags_count", label: "Flags", core: false },
      { key: "status", label: "Status", core: true },
      { key: "storage_type", label: "Storage Node", core: true },
      { key: "thumbnail_url", label: "Thumbnail URL", core: false },
      { key: "created_at", label: "Uploaded At", core: true }
    ]
  },
  users: {
    id: "users",
    label: "User Accounts Directory",
    shortLabel: "User Accounts",
    description: "Registered user identities, VIP tiers, Star balances, KYC status & moderation flags.",
    dateKey: "created_at",
    dateLabel: "Joined At",
    columns: [
      { key: "id", label: "User ID", core: true },
      { key: "username", label: "Username", core: true },
      { key: "display_name", label: "Display Name", core: false },
      { key: "email", label: "Email", core: true, pii: true },
      { key: "tier", label: "Tier", core: true },
      { key: "role", label: "Role", core: true },
      { key: "is_verified", label: "Verified", core: false },
      { key: "is_creator", label: "Creator", core: false },
      { key: "is_managed", label: "Telegram Managed", core: false },
      { key: "is_userbot", label: "Userbot", core: false },
      { key: "email_verified", label: "Email Verified", core: false },
      { key: "kyc_status", label: "KYC Status", core: true },
      { key: "stars_balance", label: "Stars Balance", core: true },
      { key: "earned_stars", label: "Earned Stars", core: false },
      { key: "is_banned", label: "Banned", core: true },
      { key: "ban_reason", label: "Ban Reason", core: false },
      { key: "created_at", label: "Joined At", core: true }
    ]
  },
  transactions: {
    id: "transactions",
    label: "Financial Transactions Ledger",
    shortLabel: "Transactions",
    description: "Crypto USD & NGN bank transfer records, Stars equivalents, and settlement statuses.",
    dateKey: "created_at",
    dateLabel: "Timestamp",
    columns: [
      { key: "id", label: "Transaction ID", core: true },
      { key: "app_user_id", label: "User ID", core: false },
      { key: "username", label: "Username", core: true },
      { key: "email", label: "Email", core: false, pii: true },
      { key: "sender_name", label: "Sender Name", core: false, pii: true },
      { key: "amount", label: "Amount", core: true },
      { key: "currency", label: "Currency", core: true },
      { key: "stars_amount", label: "Stars Equivalent", core: true },
      { key: "transaction_type", label: "Type", core: true },
      { key: "status", label: "Status", core: true },
      { key: "creator_id", label: "Creator ID", core: false },
      { key: "tx_reference", label: "Reference / Hash", core: false },
      { key: "created_at", label: "Timestamp", core: true }
    ]
  },
  reports: {
    id: "reports",
    label: "Incident & Moderation Queue",
    shortLabel: "Incident Queue",
    description: "Flagged media reports, reporter context, resolution state, and content metadata.",
    dateKey: "created_at",
    dateLabel: "Flagged At",
    columns: [
      { key: "id", label: "Report ID", core: true },
      { key: "status", label: "Resolution Status", core: true },
      { key: "reason", label: "Reason", core: true },
      { key: "details", label: "Details", core: true },
      { key: "message_id", label: "Target Message ID", core: true },
      { key: "video_caption", label: "Clip Caption", core: true },
      { key: "video_category", label: "Category", core: false },
      { key: "video_views", label: "Clip Views", core: false },
      { key: "uploader_username", label: "Uploader Handle", core: true },
      { key: "uploader_display_name", label: "Uploader Name", core: false },
      { key: "reporter_username", label: "Reporter Handle", core: true },
      { key: "reporter_email", label: "Reporter Email", core: false, pii: true },
      { key: "reporter_ip", label: "Reporter IP", core: false, pii: true },
      { key: "created_at", label: "Flagged At", core: true }
    ]
  },
  story_creators: {
    id: "story_creators",
    label: "Story Intelligence — Creator Performance",
    shortLabel: "Story Creators",
    description: "24h, 7d, 30d & all-time story reach, unique viewers, and live reel counts per creator.",
    dateKey: "last_story_at",
    dateLabel: "Latest Story At",
    columns: [
      { key: "creator_id", label: "Creator ID", core: false },
      { key: "creator_username", label: "Creator Handle", core: true },
      { key: "display_name", label: "Display Name", core: true },
      { key: "creator_category", label: "Category", core: true },
      { key: "is_verified", label: "Verified", core: false },
      { key: "is_managed", label: "Telegram Managed", core: false },
      { key: "total_stories_posted", label: "Total Stories", core: true },
      { key: "active_stories", label: "Active Live Stories", core: true },
      { key: "total_views", label: "Total Story Views", core: true },
      { key: "views_24h", label: "24h Views", core: true },
      { key: "views_7d", label: "7d Views", core: true },
      { key: "views_30d", label: "30d Views", core: true },
      { key: "unique_viewers", label: "Unique Viewers", core: true },
      { key: "last_story_at", label: "Latest Story At", core: false }
    ]
  },
  stories: {
    id: "stories",
    label: "Story Catalog Inventory",
    shortLabel: "Story Catalog",
    description: "All creator stories with active/expired state, audio track, view count & TTL remaining.",
    dateKey: "created_at",
    dateLabel: "Posted At",
    columns: [
      { key: "id", label: "Story ID", core: true },
      { key: "creator_id", label: "Creator ID", core: false },
      { key: "username", label: "Creator Handle", core: true },
      { key: "display_name", label: "Display Name", core: true },
      { key: "is_verified", label: "Verified", core: false },
      { key: "sound_title", label: "Audio Track", core: true },
      { key: "duration", label: "Duration (s)", core: true },
      { key: "status_label", label: "Status", core: true },
      { key: "view_count", label: "Total Views", core: true },
      { key: "views_24h", label: "24h Views", core: false },
      { key: "unique_viewers", label: "Unique Viewers", core: true },
      { key: "seconds_remaining", label: "Remaining (s)", core: false },
      { key: "created_at", label: "Posted At", core: true },
      { key: "expires_at", label: "Expires At", core: false },
      { key: "video_url", label: "Video URL", core: false },
      { key: "thumbnail_url", label: "Thumbnail URL", core: false }
    ]
  },
  story_views: {
    id: "story_views",
    label: "Story Views & Audience Telemetry",
    shortLabel: "Story Viewers",
    description: "Authenticated story playback logs & viewer identities (supports story or creator scope).",
    dateKey: "viewed_at",
    dateLabel: "Viewed At",
    columns: [
      { key: "view_id", label: "Event ID", core: false },
      { key: "story_id", label: "Story ID", core: true },
      { key: "viewed_at", label: "Viewed At", core: true },
      { key: "user_id", label: "Viewer ID", core: false },
      { key: "viewer_username", label: "Viewer Handle", core: true },
      { key: "viewer_display_name", label: "Viewer Name", core: true },
      { key: "viewer_email", label: "Viewer Email", core: true, pii: true },
      { key: "viewer_tier", label: "Viewer Tier", core: true },
      { key: "creator_username", label: "Creator Handle", core: true },
      { key: "creator_display_name", label: "Creator Name", core: false },
      { key: "sound_title", label: "Audio Track", core: false },
      { key: "duration", label: "Duration (s)", core: false },
      { key: "is_currently_active", label: "Story Active", core: false }
    ]
  },
  downloads: {
    id: "downloads",
    label: "Video Download Audit Log",
    shortLabel: "Download Audit",
    description: "Authenticated downloads, geolocation, IP addresses, device signatures & watermark flags.",
    dateKey: "downloaded_at",
    dateLabel: "Downloaded At",
    columns: [
      { key: "id", label: "Download ID", core: true },
      { key: "video_id", label: "Video ID", core: false },
      { key: "video_message_id", label: "Message ID", core: true },
      { key: "video_caption", label: "Caption", core: true },
      { key: "video_category", label: "Category", core: true },
      { key: "uploader_username", label: "Creator Handle", core: true },
      { key: "user_id", label: "Downloader ID", core: false },
      { key: "username", label: "Username", core: true },
      { key: "user_email", label: "Email", core: false, pii: true },
      { key: "user_role", label: "Role", core: false },
      { key: "country_code", label: "Country Code", core: false },
      { key: "country_name", label: "Country", core: true },
      { key: "city", label: "City", core: true },
      { key: "ip_address", label: "IP Address", core: true, pii: true },
      { key: "device_type", label: "Device", core: true },
      { key: "os", label: "OS", core: true },
      { key: "browser", label: "Browser", core: false },
      { key: "is_watermarked", label: "Watermarked", core: true },
      { key: "downloaded_at", label: "Downloaded At", core: true }
    ]
  },
  engagement_likes: {
    id: "engagement_likes",
    label: "Video Likes Intelligence",
    shortLabel: "Video Likes",
    description: "Chronological video likes with human/bot attribution, geography, devices, and creator mapping.",
    dateKey: "created_at",
    dateLabel: "Liked At",
    columns: [
      { key: "event_id", label: "Like ID", core: true },
      { key: "created_at", label: "Liked At", core: true },
      { key: "actor_username", label: "User Handle", core: true },
      { key: "is_userbot", label: "Userbot", core: true },
      { key: "is_vip_actor", label: "VIP Actor", core: true },
      { key: "actor_country", label: "Country", core: true },
      { key: "actor_device", label: "Device", core: false },
      { key: "message_id", label: "Video ID", core: true },
      { key: "category", label: "Category", core: true },
      { key: "video_caption", label: "Video Caption", core: false },
      { key: "video_views", label: "Video Views", core: false },
      { key: "creator_username", label: "Creator Handle", core: true }
    ]
  },
  engagement_comments: {
    id: "engagement_comments",
    label: "Comments & Threads Intelligence",
    shortLabel: "Comments",
    description: "Chronological user comments, reply thread flags, attribution, and moderation telemetry.",
    dateKey: "created_at",
    dateLabel: "Posted At",
    columns: [
      { key: "event_id", label: "Comment ID", core: true },
      { key: "created_at", label: "Posted At", core: true },
      { key: "actor_username", label: "User Handle", core: true },
      { key: "is_userbot", label: "Userbot", core: true },
      { key: "is_vip_actor", label: "VIP Actor", core: false },
      { key: "actor_country", label: "Country", core: false },
      { key: "actor_device", label: "Device", core: false },
      { key: "comment_content", label: "Comment", core: true },
      { key: "is_reply", label: "Is Reply", core: true },
      { key: "message_id", label: "Video ID", core: true },
      { key: "category", label: "Category", core: true },
      { key: "creator_username", label: "Creator Handle", core: true }
    ]
  },
  engagement_saves: {
    id: "engagement_saves",
    label: "Bookmark Saves Intelligence",
    shortLabel: "Bookmark Saves",
    description: "High-intent bookmark saves across VIP and public categories with creator and user metadata.",
    dateKey: "created_at",
    dateLabel: "Saved At",
    columns: [
      { key: "event_id", label: "Save ID", core: true },
      { key: "created_at", label: "Saved At", core: true },
      { key: "actor_username", label: "User Handle", core: true },
      { key: "is_userbot", label: "Userbot", core: true },
      { key: "is_vip_actor", label: "VIP Actor", core: true },
      { key: "actor_country", label: "Country", core: true },
      { key: "actor_device", label: "Device", core: false },
      { key: "message_id", label: "Video ID", core: true },
      { key: "category", label: "Category", core: true },
      { key: "video_caption", label: "Video Caption", core: false },
      { key: "video_views", label: "Video Views", core: false },
      { key: "creator_username", label: "Creator Handle", core: true }
    ]
  },
  engagement_follows: {
    id: "engagement_follows",
    label: "Creator Follows & Funnel Intelligence",
    shortLabel: "Creator Follows",
    description: "Follower relationships, organic vs automated network graph, and VIP subscription conversion flags.",
    dateKey: "created_at",
    dateLabel: "Followed At",
    columns: [
      { key: "event_id", label: "Follow ID", core: true },
      { key: "created_at", label: "Followed At", core: true },
      { key: "follower_username", label: "Follower Handle", core: true },
      { key: "is_userbot", label: "Userbot", core: true },
      { key: "is_vip_follower", label: "VIP Follower", core: true },
      { key: "follower_country", label: "Country", core: true },
      { key: "follower_device", label: "Device", core: false },
      { key: "creator_username", label: "Creator Handle", core: true },
      { key: "creator_category", label: "Creator Category", core: true },
      { key: "creator_is_managed", label: "Telegram Managed", core: false },
      { key: "subscribed_vip", label: "Converted VIP Sub", core: true }
    ]
  },
  userbots: {
    id: "userbots",
    label: "Userbots Fleet Directory",
    shortLabel: "Userbots Fleet",
    description: "Autonomous community accounts, persona bios, Telegram sources & 24h engagement telemetry.",
    dateKey: "created_at",
    dateLabel: "Joined At",
    columns: [
      { key: "id", label: "Userbot ID", core: true },
      { key: "username", label: "Handle", core: true },
      { key: "display_name", label: "Display Name", core: true },
      { key: "email", label: "Internal Email", core: false, pii: true },
      { key: "status", label: "Status", core: true },
      { key: "creator_bio", label: "Persona Bio", core: false },
      { key: "location", label: "Location", core: false },
      { key: "source_channel", label: "Telegram Source", core: false },
      { key: "posts_count", label: "Total Posts", core: true },
      { key: "posts_24h", label: "Posts (24h)", core: true },
      { key: "total_views", label: "Total Views", core: true },
      { key: "likes_count", label: "Likes", core: false },
      { key: "likes_24h", label: "Likes (24h)", core: false },
      { key: "comments_count", label: "Comments", core: true },
      { key: "comments_24h", label: "Comments (24h)", core: false },
      { key: "reposts_count", label: "Reposts", core: true },
      { key: "reposts_24h", label: "Reposts (24h)", core: false },
      { key: "saves_count", label: "Saves", core: false },
      { key: "saves_24h", label: "Saves (24h)", core: false },
      { key: "following_count", label: "Following", core: false },
      { key: "follows_24h", label: "Follows (24h)", core: false },
      { key: "followers_count", label: "Followers", core: true },
      { key: "engagements_24h", label: "24h Velocity", core: true },
      { key: "last_action_at", label: "Last Action At", core: true },
      { key: "created_at", label: "Joined At", core: true }
    ]
  },
  userbot_activity: {
    id: "userbot_activity",
    label: "Userbots Autonomous Activity Log",
    shortLabel: "Userbot Activity",
    description: "Chronological community uploads, comments, reposts, likes, saves & follows by userbots.",
    dateKey: "created_at",
    dateLabel: "Timestamp",
    columns: [
      { key: "activity_id", label: "Event ID", core: false },
      { key: "action_type", label: "Action Type", core: true },
      { key: "userbot_id", label: "Userbot ID", core: false },
      { key: "userbot_username", label: "Userbot Handle", core: true },
      { key: "userbot_display_name", label: "Userbot Name", core: true },
      { key: "target_id", label: "Target ID", core: false },
      { key: "target_label", label: "Target Video / User", core: true },
      { key: "detail", label: "Comment / Category", core: true },
      { key: "created_at", label: "Timestamp", core: true }
    ]
  },
  behavior_events: {
    id: "behavior_events",
    label: "User Behavior Event Telemetry",
    shortLabel: "Behavior Events",
    description: "Full captured clickstream, playback, discovery, funnel intent, share channel & social activity events.",
    dateKey: "created_at",
    dateLabel: "Timestamp",
    columns: [
      { key: "id", label: "Event ID", core: false },
      { key: "session_id", label: "Session ID", core: false },
      { key: "user_id", label: "User ID", core: true },
      { key: "username", label: "Username", core: true },
      { key: "viewer_id", label: "Anonymous Viewer ID", core: false },
      { key: "event_type", label: "Event Type", core: true },
      { key: "event_category", label: "Category", core: true },
      { key: "target_type", label: "Target Type", core: false },
      { key: "target_id", label: "Target ID", core: true },
      { key: "category", label: "Content / Channel", core: true },
      { key: "page_path", label: "Page Path", core: false },
      { key: "duration_ms", label: "Duration (ms)", core: false },
      { key: "value_num", label: "Value", core: false },
      { key: "source", label: "Source", core: true },
      { key: "country_code", label: "Country", core: true },
      { key: "device_type", label: "Device", core: true },
      { key: "created_at", label: "Timestamp", core: true }
    ]
  },
  user_sessions: {
    id: "user_sessions",
    label: "User Sessions & Acquisition Log",
    shortLabel: "User Sessions",
    description: "Per-session duration, entry/exit paths, UTM/referrers, geolocation, OS & browser signatures.",
    dateKey: "last_seen_at",
    dateLabel: "Last Seen At",
    columns: [
      { key: "id", label: "Row ID", core: false },
      { key: "session_id", label: "Session ID", core: true },
      { key: "user_id", label: "User ID", core: true },
      { key: "username", label: "Username", core: true },
      { key: "started_at", label: "Started At", core: true },
      { key: "last_seen_at", label: "Last Seen At", core: true },
      { key: "duration_seconds", label: "Duration (s)", core: true },
      { key: "event_count", label: "Events", core: true },
      { key: "page_views", label: "Page Views", core: false },
      { key: "entry_path", label: "Entry Path", core: false },
      { key: "referrer", label: "Referrer", core: true },
      { key: "utm_source", label: "UTM Source", core: true },
      { key: "country_name", label: "Country", core: true },
      { key: "device_type", label: "Device", core: true },
      { key: "browser", label: "Browser", core: false }
    ]
  },
  ai_reports: {
    id: "ai_reports",
    label: "Saved AI Behavioral Briefings",
    shortLabel: "AI Reports",
    description: "Archived platform-wide & user-level AI intelligence briefings and recommended action plans.",
    dateKey: "created_at",
    dateLabel: "Created At",
    columns: [
      { key: "id", label: "Report ID", core: true },
      { key: "scope", label: "Scope", core: true },
      { key: "target_username", label: "Target User", core: true },
      { key: "time_window", label: "Time Window", core: true },
      { key: "focus_area", label: "Focus Area", core: false },
      { key: "model_used", label: "Model", core: true },
      { key: "headline", label: "Headline", core: true },
      { key: "summary_text", label: "Summary", core: true },
      { key: "created_at", label: "Created At", core: true }
    ]
  },
  search: {
    id: "search",
    label: "Global Search Snapshot",
    shortLabel: "Search Results",
    description: "Matched users, videos, creators & transactions for your current global query.",
    multiSheet: true,
    dateKey: "created_at",
    dateLabel: "Created At",
    columns: []
  },
  all_workspaces: {
    id: "all_workspaces",
    label: "Full Platform Executive Workbook",
    shortLabel: "All Workspaces",
    description: "Complete multi-sheet audit workbook combining Overview, Creators, Userbots, Catalog, Users, Transactions, Downloads, Stories & Moderation.",
    multiSheet: true,
    dateKey: "created_at",
    dateLabel: "Activity / Created Date",
    columns: []
  }
};

export const EXPORT_TIME_RANGE_OPTIONS = [
  { id: "all", label: "All Time", hint: "Full history" },
  { id: "daily", label: "Daily", hint: "Last 24 hours" },
  { id: "weekly", label: "Weekly", hint: "Last 7 days" },
  { id: "monthly", label: "Monthly", hint: "Last 30 days" },
  { id: "yearly", label: "Yearly", hint: "Last 365 days" },
  { id: "custom", label: "Custom", hint: "Start & end dates" }
];

export function formatIsoDateInput(dateVal = new Date()) {
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function inferInitialTimeRange(filters = {}) {
  const todayStr = formatIsoDateInput(new Date());
  const thirtyDaysAgoStr = formatIsoDateInput(Date.now() - 29 * 86400000);
  if (filters.timeRange === "custom" || filters.startDate || filters.endDate) {
    return {
      timeRange: "custom",
      startDate: filters.startDate ? String(filters.startDate).slice(0, 10) : thirtyDaysAgoStr,
      endDate: filters.endDate ? String(filters.endDate).slice(0, 10) : todayStr
    };
  }
  const raw = String(filters.timeRange || filters.timeframe || "all").trim().toLowerCase();
  if (raw === "today" || raw === "daily" || raw === "24h" || raw === "1d") {
    return { timeRange: "daily", startDate: todayStr, endDate: todayStr };
  }
  if (raw === "7d" || raw === "7" || raw === "weekly") {
    return { timeRange: "weekly", startDate: formatIsoDateInput(Date.now() - 6 * 86400000), endDate: todayStr };
  }
  if (raw === "14d" || raw === "14") {
    return { timeRange: "custom", startDate: formatIsoDateInput(Date.now() - 13 * 86400000), endDate: todayStr };
  }
  if (raw === "30d" || raw === "30" || raw === "monthly") {
    return { timeRange: "monthly", startDate: thirtyDaysAgoStr, endDate: todayStr };
  }
  if (raw === "365d" || raw === "365" || raw === "1y" || raw === "yearly" || raw === "year") {
    return { timeRange: "yearly", startDate: formatIsoDateInput(Date.now() - 364 * 86400000), endDate: todayStr };
  }
  return { timeRange: "all", startDate: thirtyDaysAgoStr, endDate: todayStr };
}

export function resolveClientTimeBounds({ timeRange = "all", startDate = "", endDate = "" } = {}) {
  const preset = String(timeRange || "all").trim().toLowerCase();
  if (preset === "all") {
    return { isBounded: false, preset: "all", startMs: null, endMs: null, startIso: null, endIso: null, label: "All Time", slug: "all", isValid: true };
  }
  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const presetMap = {
    daily: { ms: dayMs, label: "Daily (Last 24h)", slug: "daily" },
    weekly: { ms: 7 * dayMs, label: "Weekly (Last 7d)", slug: "weekly" },
    monthly: { ms: 30 * dayMs, label: "Monthly (Last 30d)", slug: "monthly" },
    yearly: { ms: 365 * dayMs, label: "Yearly (Last 365d)", slug: "yearly" }
  };
  if (presetMap[preset]) {
    const startMs = nowMs - presetMap[preset].ms;
    return {
      isBounded: true,
      preset,
      startMs,
      endMs: nowMs,
      startIso: new Date(startMs).toISOString(),
      endIso: new Date(nowMs).toISOString(),
      label: presetMap[preset].label,
      slug: presetMap[preset].slug,
      isValid: true
    };
  }
  // Custom range
  const parseDateMs = (str, isEnd) => {
    if (!str || !String(str).trim()) return null;
    const clean = String(str).trim();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(clean)
      ? new Date(`${clean}T${isEnd ? "23:59:59.999" : "00:00:00.000"}Z`)
      : new Date(clean);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  };
  const startMs = parseDateMs(startDate, false);
  const endMs = parseDateMs(endDate, true);
  if (startMs === null && endMs === null) {
    return { isBounded: true, preset: "custom", startMs: null, endMs: null, startIso: null, endIso: null, label: "Select custom dates", slug: "custom", isValid: false, error: "Choose at least a Start Date or End Date." };
  }
  if (startMs !== null && endMs !== null && startMs > endMs) {
    return { isBounded: true, preset: "custom", startMs, endMs, startIso: null, endIso: null, label: "Invalid date order", slug: "custom", isValid: false, error: "Start Date must be on or before End Date." };
  }
  const sLab = startMs !== null ? new Date(startMs).toISOString().slice(0, 10) : "Origin";
  const eLab = endMs !== null ? new Date(endMs).toISOString().slice(0, 10) : "Now";
  return {
    isBounded: true,
    preset: "custom",
    startMs,
    endMs,
    startIso: startMs !== null ? new Date(startMs).toISOString() : null,
    endIso: endMs !== null ? new Date(endMs).toISOString() : null,
    label: `Custom (${sLab} → ${eLab})`,
    slug: `${sLab}_to_${eLab}`,
    isValid: true
  };
}

export function filterRowsByTimeRange(rows, dataset, timeRangeConfig) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const bounds = resolveClientTimeBounds(timeRangeConfig);
  if (!bounds.isBounded || !bounds.isValid) return rows;
  const dateKey = EXPORT_DATASETS[dataset]?.dateKey || "created_at";
  return rows.filter((row) => {
    const rawVal = row?.[dateKey];
    if (!rawVal) return false;
    const ms = new Date(rawVal).getTime();
    if (Number.isNaN(ms)) return false;
    if (bounds.startMs !== null && ms < bounds.startMs) return false;
    if (bounds.endMs !== null && ms > bounds.endMs) return false;
    return true;
  });
}

export const EXPORT_FORMAT_OPTIONS = [
  { id: "xlsx", label: "Excel Workbook", ext: ".xlsx", hint: "Multi-sheet native Excel" },
  { id: "csv", label: "CSV Spreadsheet", ext: ".csv", hint: "UTF-8 BOM • Formula-safe" },
  { id: "json", label: "JSON Bundle", ext: ".json", hint: "Structured + audit metadata" },
  { id: "ndjson", label: "NDJSON Stream", ext: ".ndjson", hint: "Warehouse / SIEM lines" },
  { id: "tsv", label: "TSV Tab-Delimited", ext: ".tsv", hint: "Clean tab import" },
  { id: "html", label: "HTML Report", ext: ".html", hint: "Standalone archived doc" },
  { id: "print_pdf", label: "Print / Save PDF", ext: "PDF", hint: "System print dialog" }
];

function maskEmailClient(email) {
  if (!email || typeof email !== "string") return "";
  const t = email.trim();
  const at = t.indexOf("@");
  if (at <= 1) return at > 0 ? `***${t.slice(at)}` : "***";
  return `${t.slice(0, 2)}***${t.slice(at)}`;
}

function maskIpClient(ip) {
  if (!ip || typeof ip !== "string") return "";
  const t = ip.trim();
  if (!t || t.toLowerCase() === "unknown") return t;
  if (t.includes(".")) {
    const parts = t.split(".");
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  }
  return "***";
}

function normalizeCell(val) {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? "" : val.toISOString();
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") return Number.isFinite(val) ? val : "";
  if (typeof val === "object") {
    try { return JSON.stringify(val); } catch { return String(val); }
  }
  return String(val);
}

function sanitizeCsvCell(raw, delimiter = ",") {
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  let str = String(normalizeCell(raw));
  if (str.length > 0) {
    const first = str[0];
    const isNegNum = first === "-" && /^-\d+(\.\d+)?$/.test(str);
    if (!isNegNum && (first === "=" || first === "+" || first === "-" || first === "@" || first === "\t" || first === "\r")) {
      str = `'${str}`;
    }
  }
  const mustQuote = str.includes('"') || str.includes("\n") || str.includes("\r") || str.includes(delimiter);
  return mustQuote ? `"${str.replace(/"/g, '""')}"` : str;
}

function enrichClientRow(row, dataset) {
  if (!row || typeof row !== "object") return {};
  if (dataset === "users") {
    return {
      ...row,
      display_name: row.display_name || row.username || "",
      tier: row.tier || (row.is_premium ? "Premium" : "Free")
    };
  }
  if (dataset === "creators") {
    return {
      ...row,
      account_type: row.account_type || (row.is_managed ? "Telegram Managed" : "Web Creator")
    };
  }
  if (dataset === "userbots") {
    return {
      ...row,
      status: row.status || (row.is_banned ? "Suspended" : "Active")
    };
  }
  if (dataset === "transactions") {
    const amt = Number(row.amount ?? row.expected_amount ?? 0);
    return {
      ...row,
      amount: amt,
      currency: row.currency || (amt >= 1000 ? "NGN" : "USD"),
      stars_amount: row.stars_amount ?? row.metadata?.stars ?? ""
    };
  }
  if (dataset === "stories") {
    return {
      ...row,
      status_label: row.status_label || (row.is_currently_active ? "Active" : "Expired")
    };
  }
  if (dataset === "story_views") {
    const isVip = row.viewer_is_premium ?? row.is_premium;
    return {
      ...row,
      viewer_username: row.viewer_username || row.username || "Anonymous",
      viewer_display_name: row.viewer_display_name || row.display_name || row.viewer_username || row.username || "Anonymous",
      viewer_email: row.viewer_email || row.email || "",
      viewer_tier: row.viewer_tier || (isVip ? "VIP" : "Free")
    };
  }
  if (dataset === "reports") {
    return {
      ...row,
      video_caption: row.video_caption ?? row.caption ?? "",
      video_category: row.video_category ?? row.category ?? "",
      video_views: row.video_views ?? row.views ?? 0
    };
  }
  return row;
}

function maskClientRows(rows, maskPii) {
  if (!maskPii || !Array.isArray(rows)) return rows || [];
  return rows.map((row) => {
    const copy = { ...row };
    for (const k of ["email", "user_email", "reporter_email", "viewer_email"]) {
      if (copy[k]) copy[k] = maskEmailClient(copy[k]);
    }
    for (const k of ["ip_address", "reporter_ip"]) {
      if (copy[k]) copy[k] = maskIpClient(copy[k]);
    }
    if (copy.sender_name) copy.sender_name = "***";
    return copy;
  });
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  link.className = "no-pop";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Triggers the system print / Save-as-PDF flow cleanly inside a hidden iframe (no popup blockers).
 */
export function printHtmlInHiddenFrame(htmlString) {
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.setAttribute("aria-hidden", "true");
  document.body.appendChild(frame);

  frame.onload = () => {
    setTimeout(() => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (frame.parentNode) frame.parentNode.removeChild(frame);
        }, 1500);
      }
    }, 150);
  };
  frame.srcdoc = htmlString;
}

function buildClientHtmlReport({ title, dataset, adminUsername, maskPii, columns, rows, timeRangeLabel = "All Time" }) {
  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const ths = columns.map(c => `<th>${esc(c.label || c.key)}</th>`).join("");
  const trs = rows.length === 0
    ? `<tr><td colspan="${Math.max(1, columns.length)}" style="text-align:center;padding:20px;color:#6b7280">No records in view</td></tr>`
    : rows.map(r => `<tr>${columns.map(c => `<td>${esc(normalizeCell(r?.[c.key]))}</td>`).join("")}</tr>`).join("");

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  body { font-family: Inter, -apple-system, sans-serif; padding: 24px; color: #111827; margin: 0; font-size: 12px; }
  h1 { margin: 0 0 4px 0; font-size: 18px; }
  .meta { color: #4b5563; font-size: 11px; margin-bottom: 16px; font-family: monospace; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #17191d; color: #fff; text-align: left; padding: 7px 9px; font-size: 10px; text-transform: uppercase; }
  td { padding: 6px 9px; border-top: 1px solid #e5e7eb; word-break: break-word; }
  tr:nth-child(even) td { background: #f9fafb; }
</style></head><body>
  <h1>${esc(title)} (Current View)</h1>
  <div class="meta">Dataset: ${esc(dataset)} • Period: ${esc(timeRangeLabel)} • Rows: ${rows.length} • Exported By: @${esc(adminUsername || "admin")} • PII Masked: ${maskPii ? "Yes" : "No"} • ${esc(new Date().toISOString())}</div>
  <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
</body></html>`;
}

/**
 * Exports currently loaded/visible rows directly in-browser without waiting for server round-trip.
 */
export function runClientViewExport({
  dataset,
  format,
  columns,
  rows,
  maskPii = false,
  adminUsername = "admin",
  timeRange = "all",
  startDate = "",
  endDate = ""
}) {
  const meta = EXPORT_DATASETS[dataset] || { label: dataset, columns: [] };
  const activeCols = (columns && columns.length > 0 ? columns : meta.columns || []);
  const timeBounds = resolveClientTimeBounds({ timeRange, startDate, endDate });
  if (!timeBounds.isValid) {
    throw new Error(timeBounds.error || "Invalid time range");
  }
  const timeFilteredRows = filterRowsByTimeRange(rows || [], dataset, { timeRange, startDate, endDate });
  const enrichedRows = timeFilteredRows.map((r) => enrichClientRow(r, dataset));
  const sanitizedRows = maskClientRows(enrichedRows, maskPii);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const rangePart = timeBounds.isBounded ? `_${timeBounds.slug.replace(/[^a-z0-9_-]/gi, "_")}` : "";
  const filename = `nhm_${dataset}_view${rangePart}_${dateStamp}.${format === "print_pdf" ? "pdf" : format}`;

  if (format === "print_pdf") {
    const html = buildClientHtmlReport({
      title: meta.label || dataset,
      dataset,
      adminUsername,
      maskPii,
      columns: activeCols,
      rows: sanitizedRows,
      timeRangeLabel: timeBounds.label
    });
    printHtmlInHiddenFrame(html);
    return { filename, rowCount: sanitizedRows.length, format: "print_pdf" };
  }

  if (format === "html") {
    const html = buildClientHtmlReport({
      title: meta.label || dataset,
      dataset,
      adminUsername,
      maskPii,
      columns: activeCols,
      rows: sanitizedRows,
      timeRangeLabel: timeBounds.label
    });
    triggerBlobDownload(new Blob([html], { type: "text/html;charset=utf-8" }), filename);
    return { filename, rowCount: sanitizedRows.length, format: "html" };
  }

  if (format === "json") {
    const payload = JSON.stringify({
      exported_at: new Date().toISOString(),
      exported_by: adminUsername,
      scope: "current_view",
      dataset,
      time_range: timeBounds.preset,
      time_range_label: timeBounds.label,
      start_date: timeBounds.startIso,
      end_date: timeBounds.endIso,
      mask_pii: maskPii,
      total_rows: sanitizedRows.length,
      columns: activeCols,
      rows: sanitizedRows
    }, null, 2);
    triggerBlobDownload(new Blob([payload], { type: "application/json;charset=utf-8" }), filename);
    return { filename, rowCount: sanitizedRows.length, format: "json" };
  }

  if (format === "ndjson") {
    const keys = activeCols.map(c => c.key);
    const lines = sanitizedRows.map(r => {
      const obj = {};
      for (const k of keys) obj[k] = r?.[k] ?? null;
      return JSON.stringify(obj);
    }).join("\n") + (sanitizedRows.length > 0 ? "\n" : "");
    triggerBlobDownload(new Blob([lines], { type: "application/x-ndjson;charset=utf-8" }), filename);
    return { filename, rowCount: sanitizedRows.length, format: "ndjson" };
  }

  const delimiter = format === "tsv" ? "\t" : ",";
  const headerLine = activeCols.map(c => sanitizeCsvCell(c.label || c.key, delimiter)).join(delimiter);
  const bodyLines = sanitizedRows.map(r => activeCols.map(c => sanitizeCsvCell(r?.[c.key], delimiter)).join(delimiter));
  const text = `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}\r\n`;
  const mime = format === "tsv" ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8";
  triggerBlobDownload(new Blob([text], { type: mime }), filename);
  return { filename, rowCount: sanitizedRows.length, format };
}

/**
 * Fetches full server-side filtered export in any format (XLSX, CSV, JSON, NDJSON, TSV, HTML, or Print-PDF).
 */
export async function runServerDatasetExport({
  dataset,
  format = "xlsx",
  selectedColumnKeys = null,
  maskPii = false,
  filters = {},
  sortConfig = null,
  limit = 10000,
  timeRange = "all",
  startDate = "",
  endDate = ""
}) {
  const actualFormat = format === "print_pdf" ? "html" : format;
  const params = new URLSearchParams();
  params.set("dataset", dataset);
  params.set("format", actualFormat);
  params.set("limit", String(limit || 10000));
  if (maskPii) params.set("maskPii", "1");

  const timeBounds = resolveClientTimeBounds({ timeRange, startDate, endDate });
  if (!timeBounds.isValid) {
    throw new Error(timeBounds.error || "Invalid time range");
  }
  params.set("timeRange", timeBounds.preset);
  if (timeBounds.preset === "custom") {
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);
  }

  if (Array.isArray(selectedColumnKeys) && selectedColumnKeys.length > 0) {
    params.set("columns", selectedColumnKeys.join(","));
  }
  if (sortConfig?.key) {
    params.set("sortKey", sortConfig.key);
    params.set("sortDir", sortConfig.direction || "desc");
  }

  const timeKeys = new Set(["timeframe", "timeRange", "startDate", "endDate"]);
  for (const [k, v] of Object.entries(filters || {})) {
    if (timeKeys.has(k)) continue;
    if (v !== null && v !== undefined && v !== "" && v !== "all") {
      params.set(k, String(v));
    }
  }

  const res = await fetch(`${APP_CONFIG.apiUrl}/api/admin/export?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${localStorage.getItem("token")}`
    }
  });

  if (!res.ok) {
    let msg = "Failed to export dataset";
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch {
      /* ignore non-JSON error body */
    }
    throw new Error(msg);
  }

  const rowCountHeader = res.headers.get("X-Export-Rows");
  const rowCount = rowCountHeader ? parseInt(rowCountHeader, 10) : null;
  const disp = res.headers.get("Content-Disposition") || "";
  const fnameMatch = disp.match(/filename="([^"]+)"/i);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = fnameMatch ? fnameMatch[1] : `nhm_${dataset}_${dateStamp}.${actualFormat}`;

  if (format === "print_pdf") {
    const html = await res.text();
    printHtmlInHiddenFrame(html);
    return { filename: filename.replace(/\.html$/i, ".pdf"), rowCount, format: "print_pdf" };
  }

  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
  return { filename, rowCount, format: actualFormat };
}
