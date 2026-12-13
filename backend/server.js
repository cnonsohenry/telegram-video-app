import "dotenv/config";
import express from "express";
import statusMonitor from "express-status-monitor";
import basicAuth from "express-basic-auth";
import axios from "axios";
import cors from "cors";
import fs from "fs";
import pkg from "pg";
import https from "https";
import crypto from "crypto";
import { rateLimit } from "express-rate-limit";

// 🟢 NEW: Imports for FFmpeg thumbnail extraction & JWT
import { exec } from "child_process";
import util from "util";
import jwt from "jsonwebtoken";
const execPromise = util.promisify(exec);

// Native imports needed for ES Modules to serve frontend files
import path from "path";
import { fileURLToPath } from "url";

// Import Prerender
import prerender from "prerender-node";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"; 
import {
  generateDownloadUrl,
  uploadImageToR2,
  getSignedMediaFallbackUrl,
  ensureVideoThumbnailInR2,
  extractThumbnailFromSource,
  normalizeLocalVideoFile,
} from "./r2.js"; 
import { getWatermarkedDownloadUrl, queueBackgroundPrewatermark } from "./watermark.js";
import { pruneExpiredUnhighlightedStories, pruneOrphanedUploadSessions } from "./storyPruner.js";
import { extractClientInfo, recordVideoDownload } from "./downloadTracker.js";
import adminRoutes, { isAdmin, syncTelegramCreators, migrateLegacyVipToCreator } from "./admin.js";
import authRoutes, { authenticateToken, requireEmailVerified, JWT_SECRET } from "./auth.js";
import creatorRoutes, { setStoriesCacheInvalidator } from "./creator.js";
import messageRoutes from "./messages.js";
import { createNotificationsRouter, createNotification, notifyFollowersOfNewDrop } from "./notifications.js";
import { createUserbotsRouter } from "./userbots.js";
import { ensureStarsSchemaAndMigration, createStarsRouter, STARS_PER_USD } from "./stars.js";
import {
  ensurePersonalizationSchema,
  createPersonalizationRouter,
  resolveViewerIdentity,
  buildNegativeFeedbackClause,
  getUserAffinityProfile,
  getPersonalizedForYouVideos,
  attachWatchStateToVideos,
  recordSearchQuery,
  invalidateForYouCacheForViewer
} from "./personalization.js";
import {
  ensureBehaviorSchema,
  createBehaviorPublicRouter,
  createBehaviorAdminRouter,
  recordServerBehaviorEvent,
  generateDailyUxFrictionBrief
} from "./behaviorAnalytics.js";
import { avatarUrlCache, avatarBufferCache, purgeAvatarCache } from "./avatarCache.js";
import pool from "./db.js";
import { fetchTelegramChat } from "./telegramCreatorSync.js";
import { isAiRefusal, sanitizeAiCaption } from "./sanitizer.js";
import multer from "multer";
import { uploadDirectToStream } from "./controllers/upload_premium.js";
import { verifyPayment } from "./controllers/payment.js";
import {
  createCryptoPayment,
  cryptoWebhook,
  checkCryptoTransaction,
  getCryptoLimits,
  reconcilePendingCryptoTransactions,
} from "./controllers/crypto.js";
import { z } from "zod"; 
import cron from "node-cron";
import { getPrivacyHtml, getTermsHtml, getAboutHtml } from "./legalTemplates.js";

// 🟢 FIX: Catch unhandled promises and exceptions to stop PM2 crash loops
process.on('uncaughtException', (err) => {
  console.error('🔥 Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('🔥 Unhandled Rejection at:', promise, 'reason:', reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_SECRETS = [
  process.env.SIGNING_SECRET,
  process.env.JWT_SECRET,
  process.env.ADMIN_PASSWORD
].filter(Boolean);
const agent = new https.Agent({ family: 4 });

const app = express();
app.set("trust proxy", 1);

// 🛡️ SECURITY: Strict CORS configuration (no wildcard bypass)
const defaultAllowedOrigins = [
  "https://naijahomemade.com",
  "https://www.naijahomemade.com",
  "https://videos.naijahomemade.com",
  "http://localhost:5173",
  "http://localhost:3000"
];
const envOrigins = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(",").map(o => o.trim()).filter(Boolean)
  : [];
const allowedOrigins = Array.from(new Set([...defaultAllowedOrigins, ...envOrigins]));

app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser agents, curl, or same-origin requests with no Origin header
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || allowedOrigins.includes("*")) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));

app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

// 🛡️ SECURITY: Dedicated Rate Limiters for Public & High-Frequency Endpoints
export const commentLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 30, // max 30 comments per 5 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many comments submitted. Please wait 5 minutes before posting again." }
});

export const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // max 5 reports per 15 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many report requests. Please wait a few minutes before submitting another report." }
});

export const shareLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 60, // max 60 shares per 5 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Share rate limit reached." }
});

export const mediaFallbackLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many media recovery requests." }
});

/* =======================================================
   🟢 SEO MIDDLEWARE: CANONICALIZATION & DE-INDEXING
======================================================= */
app.use((req, res, next) => {
  // 1. Prevent Google from indexing Legal/Admin query parameters
  if (req.query.legal || req.path.includes('/legal') || req.path.includes('/admin')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }

  // 2. Force Canonical URLs: 301 Redirect /?v=123 to /v/123
  // This consolidates all ranking power to a single clean URL structure
  if (req.query.v && req.path === '/') {
    return res.redirect(301, `/v/${req.query.v}`);
  }

  next();
});

/* =====================
   SERVER MONITORING (SECURED & OPTIONAL)
===================== */
if (process.env.ENABLE_STATUS_MONITOR === "true" && process.env.ADMIN_PASSWORD) {
  app.use("/status", basicAuth({
    users: { 'admin': process.env.ADMIN_PASSWORD },
    challenge: true,
    unauthorizedResponse: 'Access Denied: Admins Only'
  }));

  app.use(statusMonitor({
    title: `${process.env.APP_NAME || 'Platform'} Server Status`,
    path: '/status',
    spans: [{ interval: 1, retention: 60 }, { interval: 5, retention: 60 }, { interval: 15, retention: 60 }]
  }));
}

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) throw new Error("BOT_TOKEN is missing");

const TELEGRAM_API = `https://api.telegram.org/bot${BOT_TOKEN}`;
const TELEGRAM_FILE_API = `https://api.telegram.org/file/bot${BOT_TOKEN}`;

const r2 = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT, 
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

/* =====================
   Create/Update Tables
===================== */
async function initDatabase() {
  let retries = 5;
  while (retries) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          user_id BIGINT PRIMARY KEY,
          username TEXT,
          full_name TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_users (
          id SERIAL PRIMARY KEY,
          username VARCHAR(50) UNIQUE,
          email VARCHAR(255) UNIQUE NOT NULL,
          password_hash TEXT,
          avatar_url TEXT DEFAULT '/assets/default-avatar.png',
          role VARCHAR(20) DEFAULT 'user',
          created_at TIMESTAMP DEFAULT NOW(),
          settings JSONB DEFAULT '{}'::jsonb,
          google_id VARCHAR(255) UNIQUE
        )
      `);

      await pool.query(`
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_creator BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_managed BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_userbot BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS telegram_user_id BIGINT UNIQUE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS source_channel TEXT;
        ALTER TABLE app_users ALTER COLUMN email DROP NOT NULL;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS display_name TEXT;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS creator_bio TEXT;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS banner_url TEXT DEFAULT 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80';
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS creator_category TEXT DEFAULT 'Creator';
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS subscription_price NUMERIC DEFAULT 0;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS social_links JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS location TEXT DEFAULT '';
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS website TEXT DEFAULT '';
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(20) DEFAULT 'none';
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS kyc_rejection_reason TEXT;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS kyc_verified_at TIMESTAMP;

        UPDATE app_users SET email_verified = TRUE WHERE google_id IS NOT NULL OR is_managed = TRUE OR is_verified = TRUE;
        UPDATE app_users SET kyc_status = 'verified' WHERE (is_managed = TRUE OR is_verified = TRUE) AND (kyc_status IS NULL OR kyc_status IN ('none', 'unverified'));
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS email_verification_codes (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          email VARCHAR(255) NOT NULL,
          code VARCHAR(10) NOT NULL,
          expires_at TIMESTAMP NOT NULL,
          used BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_email_verif_user ON email_verification_codes(user_id);
        ALTER TABLE email_verification_codes ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;

        CREATE TABLE IF NOT EXISTS creator_kyc_requests (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE UNIQUE,
          full_legal_name VARCHAR(150) NOT NULL,
          date_of_birth DATE NOT NULL,
          country VARCHAR(100) NOT NULL,
          id_type VARCHAR(50) NOT NULL,
          id_number VARCHAR(100),
          id_front_url TEXT NOT NULL,
          id_back_url TEXT,
          selfie_url TEXT NOT NULL,
          status VARCHAR(20) DEFAULT 'pending',
          rejection_reason TEXT,
          reviewed_by INTEGER,
          reviewed_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        );
        ALTER TABLE creator_kyc_requests ADD COLUMN IF NOT EXISTS id_number_normalized VARCHAR(100);
        ALTER TABLE creator_kyc_requests ADD COLUMN IF NOT EXISTS id_front_hash VARCHAR(64);
        ALTER TABLE creator_kyc_requests ADD COLUMN IF NOT EXISTS id_back_hash VARCHAR(64);
        ALTER TABLE creator_kyc_requests ADD COLUMN IF NOT EXISTS selfie_hash VARCHAR(64);
        CREATE INDEX IF NOT EXISTS idx_kyc_user ON creator_kyc_requests(user_id);
        CREATE INDEX IF NOT EXISTS idx_kyc_status ON creator_kyc_requests(status);
        CREATE INDEX IF NOT EXISTS idx_kyc_id_num_norm ON creator_kyc_requests(id_type, id_number_normalized);
        CREATE INDEX IF NOT EXISTS idx_kyc_front_hash ON creator_kyc_requests(id_front_hash);
        CREATE INDEX IF NOT EXISTS idx_kyc_selfie_hash ON creator_kyc_requests(selfie_hash);

        CREATE TABLE IF NOT EXISTS kyc_uploaded_files (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          filename VARCHAR(140) NOT NULL UNIQUE,
          r2_key VARCHAR(200) NOT NULL,
          sha256_hash VARCHAR(64) NOT NULL,
          mime_type VARCHAR(50),
          size_bytes INTEGER DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_kyc_uploads_user ON kyc_uploaded_files(user_id);
        CREATE INDEX IF NOT EXISTS idx_kyc_uploads_hash ON kyc_uploaded_files(sha256_hash);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS creator_subscriptions (
          id SERIAL PRIMARY KEY,
          subscriber_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          creator_id BIGINT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(subscriber_id, creator_id)
        );
        ALTER TABLE creator_subscriptions DROP CONSTRAINT IF EXISTS creator_subscriptions_creator_id_fkey;
        ALTER TABLE creator_subscriptions ALTER COLUMN creator_id TYPE BIGINT;
        ALTER TABLE creator_subscriptions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP;
        ALTER TABLE creator_subscriptions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
        ALTER TABLE creator_subscriptions ADD COLUMN IF NOT EXISTS amount_paid NUMERIC DEFAULT 0;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS creator_tips (
          id SERIAL PRIMARY KEY,
          sender_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
          creator_id BIGINT NOT NULL,
          amount NUMERIC NOT NULL,
          message TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        );
        ALTER TABLE creator_tips DROP CONSTRAINT IF EXISTS creator_tips_creator_id_fkey;
        ALTER TABLE creator_tips ALTER COLUMN creator_id TYPE BIGINT;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS creator_follows (
          id SERIAL PRIMARY KEY,
          follower_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          creator_id BIGINT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(follower_id, creator_id)
        );
        ALTER TABLE creator_follows DROP CONSTRAINT IF EXISTS creator_follows_creator_id_fkey;
        ALTER TABLE creator_follows ALTER COLUMN creator_id TYPE BIGINT;
        CREATE INDEX IF NOT EXISTS idx_follows_creator ON creator_follows(creator_id);
        CREATE INDEX IF NOT EXISTS idx_follows_follower ON creator_follows(follower_id);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_subscriptions_creator ON creator_subscriptions(creator_id);
        CREATE INDEX IF NOT EXISTS idx_subscriptions_subscriber ON creator_subscriptions(subscriber_id);
        CREATE INDEX IF NOT EXISTS idx_tips_creator ON creator_tips(creator_id);
        CREATE INDEX IF NOT EXISTS idx_app_users_lower_username ON app_users(LOWER(username));
        CREATE INDEX IF NOT EXISTS idx_app_users_telegram_user_id ON app_users(telegram_user_id);
        CREATE INDEX IF NOT EXISTS idx_app_users_is_managed ON app_users(is_managed);
        CREATE INDEX IF NOT EXISTS idx_app_users_is_userbot ON app_users(id) WHERE is_userbot = TRUE;
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS videos (
          id SERIAL PRIMARY KEY,
          chat_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          file_id TEXT NOT NULL,
          thumb_file_id TEXT,
          uploader_id BIGINT REFERENCES users(user_id),
          category TEXT DEFAULT 'hotties',
          caption TEXT,
          views BIGINT DEFAULT 0,
          cloudflare_id TEXT,
          status TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(chat_id, message_id)
        )
      `);

      await pool.query(`
        ALTER TABLE videos DROP CONSTRAINT IF EXISTS videos_uploader_id_fkey;
        ALTER TABLE videos ADD COLUMN IF NOT EXISTS is_community BOOLEAN DEFAULT FALSE;
        ALTER TABLE videos ADD COLUMN IF NOT EXISTS flags_count INT DEFAULT 0;
        CREATE INDEX IF NOT EXISTS idx_videos_is_community ON videos(is_community);

        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS is_banned BOOLEAN DEFAULT FALSE;
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS ban_reason TEXT;

        CREATE TABLE IF NOT EXISTS video_reports (
          id SERIAL PRIMARY KEY,
          message_id TEXT NOT NULL,
          reporter_id BIGINT,
          reporter_ip TEXT,
          reason VARCHAR(100) NOT NULL,
          details TEXT,
          status VARCHAR(20) DEFAULT 'pending',
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(message_id, reporter_id)
        );
        CREATE INDEX IF NOT EXISTS idx_video_reports_message_id ON video_reports(message_id);
        CREATE INDEX IF NOT EXISTS idx_video_reports_status ON video_reports(status);
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS transactions (
          id SERIAL PRIMARY KEY,
          app_user_id INTEGER REFERENCES app_users(id),
          sender_name TEXT NOT NULL,
          expected_amount NUMERIC NOT NULL,
          status TEXT DEFAULT 'PENDING',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        ALTER TABLE transactions ADD COLUMN IF NOT EXISTS transaction_type TEXT DEFAULT 'premium';
        ALTER TABLE transactions ADD COLUMN IF NOT EXISTS creator_id BIGINT;
        ALTER TABLE transactions ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
        CREATE INDEX IF NOT EXISTS idx_transactions_creator_id ON transactions(creator_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(transaction_type);
      `);

      // Interaction Tables & Counters
      await pool.query(`
        CREATE TABLE IF NOT EXISTS likes (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          message_id TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(user_id, message_id)
        )
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS saves (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          message_id TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(user_id, message_id)
        )
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS comments (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          message_id TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `);

      await pool.query(`CREATE INDEX IF NOT EXISTS idx_comments_message_id_created_at ON comments (message_id, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_comments_user_id ON comments (user_id)`);
      await pool.query(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE`);
      await pool.query(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS media_url TEXT`);
      await pool.query(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS media_type VARCHAR(24)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_comments_parent_id ON comments (parent_id)`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS comment_likes (
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(user_id, comment_id)
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_comment_likes_comment_id ON comment_likes (comment_id)`);
      await pool.query(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS likes_count INT DEFAULT 0`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS comment_dislikes (
          user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
          comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(user_id, comment_id)
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_comment_dislikes_comment_id ON comment_dislikes (comment_id)`);

      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS likes_count BIGINT DEFAULT 0`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS comments_count BIGINT DEFAULT 0`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS shares_count BIGINT DEFAULT 0`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS saves_count BIGINT DEFAULT 0`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS reposts_count BIGINT DEFAULT 0`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS seo_description TEXT`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS search_phrase TEXT`);
      await pool.query(`ALTER TABLE videos ADD COLUMN IF NOT EXISTS media_group_id TEXT`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS reposts (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          message_id TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(user_id, message_id)
        )
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS creator_stories (
          id SERIAL PRIMARY KEY,
          creator_id INT REFERENCES app_users(id) ON DELETE CASCADE,
          username VARCHAR(50) NOT NULL,
          video_url TEXT NOT NULL,
          thumbnail_url TEXT,
          duration NUMERIC DEFAULT 10.0,
          sound_title TEXT DEFAULT 'Trending TikTok Sound',
          created_at TIMESTAMP DEFAULT NOW(),
          expires_at TIMESTAMP DEFAULT (NOW() + INTERVAL '24 hours'),
          is_active BOOLEAN DEFAULT TRUE,
          is_archived BOOLEAN DEFAULT TRUE
        )
      `);
      await pool.query(`ALTER TABLE creator_stories ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT TRUE`);
      await pool.query(`ALTER TABLE creator_stories ADD COLUMN IF NOT EXISTS media_type VARCHAR(16) DEFAULT 'video'`);
      await pool.query(`ALTER TABLE creator_stories ADD COLUMN IF NOT EXISTS caption TEXT`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_stories_active ON creator_stories(username, expires_at)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_stories_is_active ON creator_stories(is_active)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_stories_archived ON creator_stories(username, is_archived)`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS creator_story_highlights (
          id SERIAL PRIMARY KEY,
          creator_id INT REFERENCES app_users(id) ON DELETE CASCADE,
          username VARCHAR(50) NOT NULL,
          title VARCHAR(100) NOT NULL DEFAULT 'Highlights',
          cover_url TEXT,
          story_ids INT[] DEFAULT '{}',
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_highlights_creator ON creator_story_highlights(username)`);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS creator_story_views (
          id SERIAL PRIMARY KEY,
          user_id INT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          story_id INT NOT NULL REFERENCES creator_stories(id) ON DELETE CASCADE,
          viewed_at TIMESTAMP DEFAULT NOW(),
          UNIQUE(user_id, story_id)
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_story_views_user ON creator_story_views(user_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_story_views_story ON creator_story_views(story_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_story_views_user_story ON creator_story_views(user_id, story_id)`);

      // 🟢 CRM: Admin Creator Notes & Vital Signs
      await pool.query(`
        CREATE TABLE IF NOT EXISTS admin_creator_notes (
          id SERIAL PRIMARY KEY,
          creator_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          admin_id BIGINT,
          note_text TEXT NOT NULL,
          tag TEXT DEFAULT 'general',
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_admin_notes_creator ON admin_creator_notes(creator_id)`);

      // 🟢 Direct Messaging: User-to-User & Subscriber-to-Creator DMs
      await pool.query(`
        CREATE TABLE IF NOT EXISTS direct_messages (
          id SERIAL PRIMARY KEY,
          sender_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          recipient_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          body TEXT NOT NULL,
          is_read BOOLEAN DEFAULT FALSE,
          read_at TIMESTAMP NULL,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_dm_sender_recipient ON direct_messages(sender_id, recipient_id, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_dm_recipient_unread ON direct_messages(recipient_id, is_read, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_dm_pair ON direct_messages(LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), id DESC)`);

      await ensurePersonalizationSchema(pool);
      await ensureStarsSchemaAndMigration(pool);
      await ensureBehaviorSchema(pool);

      // Performance indexes eliminating nested-loop seq scans across feeds and joins
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_app_users_id_bigint ON app_users ((id::bigint))`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_app_users_banned_id ON app_users ((id::bigint)) WHERE is_banned = TRUE`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_app_users_banned_tg ON app_users (telegram_user_id) WHERE is_banned = TRUE AND telegram_user_id IS NOT NULL`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_videos_noncomm_created ON videos (created_at DESC) WHERE is_community IS NOT TRUE`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_videos_noncomm_views ON videos (views DESC) WHERE is_community IS NOT TRUE`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_videos_message_id ON videos (message_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_likes_user_recent ON likes (user_id, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_likes_created_at ON likes (created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_likes_message_id ON likes (message_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_saves_user_recent ON saves (user_id, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_saves_created_at ON saves (created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_saves_message_id ON saves (message_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_comments_created_at ON comments (created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_creator_follows_created_at ON creator_follows (created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_video_downloads_user_msg ON video_downloads (user_id, video_message_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_reposts_user_created ON reposts (user_id, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_reposts_message_id ON reposts (message_id)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_stories_active_expires ON creator_stories (expires_at) WHERE is_active = TRUE`);

      // 🛡️ Upload Session Ownership, Quota & Orphan Cleanup Ledger
      await pool.query(`
        CREATE TABLE IF NOT EXISTS media_upload_sessions (
          id SERIAL PRIMARY KEY,
          internal_id TEXT UNIQUE NOT NULL,
          user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          kind VARCHAR(16) NOT NULL,
          media_type VARCHAR(16) NOT NULL DEFAULT 'video',
          category VARCHAR(32) NOT NULL DEFAULT 'community',
          is_vip BOOLEAN NOT NULL DEFAULT FALSE,
          r2_key TEXT NOT NULL,
          thumb_key TEXT,
          expected_bytes BIGINT NOT NULL DEFAULT 0,
          actual_bytes BIGINT,
          expected_mime VARCHAR(64),
          status VARCHAR(20) NOT NULL DEFAULT 'pending',
          reject_reason TEXT,
          client_ip TEXT,
          expires_at TIMESTAMP NOT NULL,
          completed_at TIMESTAMP,
          cleaned_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )
      `);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_upload_sessions_user_created ON media_upload_sessions (user_id, kind, created_at DESC)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_upload_sessions_pending_exp ON media_upload_sessions (status, expires_at) WHERE cleaned_at IS NULL`);
      
      console.log("✅ Database initialized (Admins, App_Users, Videos, Transactions, Stories & Interactions)");

      // Auto-sync Telegram uploaders as managed creators in app_users in background
      syncTelegramCreators(pool).catch((sErr) => {
        console.warn("⚠️ [STARTUP] Telegram creators sync notice:", sErr.message);
      });
      break;
    } catch (err) {
      retries--;
      console.error("❌ DB init failed, retrying...", err.message);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

function signWorkerUrl(filePath) {
  const now = new Date();
  const exp = Math.floor(now.setUTCHours(23, 59, 59, 999) / 1000);
  const payload = `${filePath}:${exp}`;
  const sig = crypto.createHmac("sha256", process.env.SIGNING_SECRET).update(payload).digest("hex");
  return { exp, sig };
}

async function resolveVideoPlaybackUrl(video) {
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
  if (!video.file_id || video.file_id === "none") return null;
  const tgRes = await axios.get(`${TELEGRAM_API}/getFile`, {
    params: { file_id: video.file_id },
    timeout: 5000
  });
  if (!tgRes.data?.result?.file_path) return null;
  const filePath = tgRes.data.result.file_path;
  const { exp, sig } = signWorkerUrl(filePath);
  return `${process.env.WORKER_BASE_URL}/?file_path=${encodeURIComponent(filePath)}&exp=${exp}&sig=${sig}`;
}

/* =====================
   AUTH & ROUTES
===================== */
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/creator", creatorRoutes);
app.use("/api/creators", creatorRoutes);
setStoriesCacheInvalidator(() => { activeStoriesBaseCache = null; });
app.use("/api/messages", messageRoutes);
app.use("/api/notifications", createNotificationsRouter(pool));
app.use("/api/userbots", createUserbotsRouter());
app.use("/api/stars", createStarsRouter({ resolveVideoPlaybackUrl }));
app.use("/api", createBehaviorPublicRouter());
app.use("/api/admin/behavior", createBehaviorAdminRouter({ authenticateToken, isAdmin }));

app.post("/api/verify-payment", authenticateToken, requireEmailVerified, (req, res) => verifyPayment(req, res, pool));
app.get("/api/crypto/limits", (req, res) => getCryptoLimits(req, res));
app.post("/api/crypto/create", authenticateToken, requireEmailVerified, (req, res) => createCryptoPayment(req, res, pool));
app.post("/api/crypto/webhook", (req, res) => cryptoWebhook(req, res, pool));
app.get("/api/crypto/status/:order_id", (req, res) => checkCryptoTransaction(req, res, pool));

/* =====================
   HELPER: Upload Thumbnail to R2
===================== */
async function uploadThumbnailToR2(thumbFileId, chatId, messageId) {
  if (!thumbFileId) return null;
  
  try {
    const fileRes = await axios.get(`${TELEGRAM_API}/getFile`, { params: { file_id: thumbFileId } });
    const filePath = fileRes.data.result.file_path;
    const imageRes = await axios.get(`${TELEGRAM_FILE_API}/${filePath}`, { responseType: "arraybuffer" });
    const buffer = Buffer.from(imageRes.data);

    const key = `thumbs/${chatId}_${messageId}.jpg`;
    await r2.send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: "image/jpeg",
    }));

    console.log(`✅ Webhook: Thumbnail saved to R2 -> ${key}`);
    return key;
  } catch (err) {
    const errorDetail = err.response?.data?.description || err.message;
    console.error(`❌ Webhook Thumbnail Sync Failed: ${errorDetail}`);
    return null;
  }
}

/* =====================
   Webhook (Legacy - Deprecated)
===================== */
app.post("/webhook", (req, res) => {
  // Webhook video ingestion deprecated in favor of API upload engine
  res.sendStatus(200);
});

/* =====================
   PREMIUM UPLOAD (STREAM & R2 THUMBNAIL SUPPORT)
===================== */
const uploadDir = path.join(process.cwd(), "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const upload = multer({ dest: "uploads/" }); 

app.post("/api/admin/upload-premium", upload.single("video"), async (req, res) => {
  let normCleanupPath = null;
  try {
    const { 
      caption, 
      category, 
      uploader_id, 
      media_group_id, 
      upload_target,
      creator_username,
      creator_display_name,
      creator_name,
      subscription_price,
      is_userbot,
      is_community
    } = req.body; 
    const videoFile = req.file;

    // Verify authorization:
    // 1. JWT Bearer token with admin role
    let isAuthorized = false;
    const authHeader = req.headers['authorization'];
    const token = (authHeader && authHeader.split(' ')[1]) || req.query.token;
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded) {
          if (decoded.role === 'admin') {
            isAuthorized = true;
          } else if (decoded.id) {
            const adminCheck = await pool.query("SELECT role FROM app_users WHERE id = $1", [decoded.id]);
            if (adminCheck.rows.length > 0 && adminCheck.rows[0].role === 'admin') {
              isAuthorized = true;
            }
          }
        }
      } catch (e) {}
    }

    // 2. OR API Key / Secret in headers or body or query
    const apiKey = req.headers['x-api-key'] || req.headers['x-api-secret'] || req.body.api_key || req.query.api_key;
    if (!isAuthorized && apiKey && API_SECRETS.includes(apiKey)) {
      isAuthorized = true;
    }

    if (!isAuthorized) {
      if (videoFile && fs.existsSync(videoFile.path)) {
        fs.unlinkSync(videoFile.path);
      }
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (!videoFile) return res.status(400).json({ error: "No video file provided" });

    // Handle creator / uploader resolution without assuming channel ID is user ID
    const rawCategory = category || req.query.category;
    let safeCategory = rawCategory ? rawCategory.toLowerCase().trim() : "baddies";
    const rawCreatorUsername = creator_username || req.query.creator_username;
    const rawChannelId = uploader_id || req.query.uploader_id || req.body.channel_id;
    const cleanChannelStr = rawChannelId ? String(rawChannelId).trim() : null;

    let targetUsername = rawCreatorUsername 
      ? String(rawCreatorUsername).trim().toLowerCase().replace(/[^a-z0-9_]/g, '')
      : null;

    if (!targetUsername && (safeCategory === "premium" || cleanChannelStr === "-1004344719694")) {
      targetUsername = "naijaxxx";
    }

    let creator = null;
    if (targetUsername) {
      const uRes = await pool.query(
        "SELECT * FROM app_users WHERE LOWER(username) = LOWER($1) LIMIT 1",
        [targetUsername]
      );
      if (uRes.rows.length > 0) creator = uRes.rows[0];
    }

    if (!creator && cleanChannelStr) {
      const cRes = await pool.query(
        "SELECT * FROM app_users WHERE source_channel = $1 OR telegram_user_id::text = $1 LIMIT 1",
        [cleanChannelStr]
      );
      if (cRes.rows.length > 0) creator = cRes.rows[0];
    }

    // Determine Star subscription price (official @naijahomemade account stays strictly free; others default 1000..3500 Stars)
    const isOfficialFreeAccount = targetUsername === "naijahomemade" || String(creator?.id || "") === "10512";
    const parsedSubPrice = Number(subscription_price || req.query.subscription_price);
    const defaultStarTiers = [1000, 1500, 2000, 2500, 3000, 3500];
    const subPrice = isOfficialFreeAccount
      ? 0
      : (!isNaN(parsedSubPrice) && parsedSubPrice > 0)
        ? (parsedSubPrice <= 100 ? Math.round(parsedSubPrice * STARS_PER_USD) : Math.round(parsedSubPrice))
        : defaultStarTiers[Math.floor(Math.random() * defaultStarTiers.length)];

    let finalUploaderId;
    let finalDisplayName;

    if (creator) {
      finalUploaderId = creator.id;
      targetUsername = creator.username;
      finalDisplayName = creator.display_name || creator_display_name || req.query.creator_display_name || creator_name || targetUsername;

      // Update source_channel if missing
      if (cleanChannelStr && !creator.source_channel) {
        await pool.query("UPDATE app_users SET source_channel = $1 WHERE id = $2", [cleanChannelStr, creator.id]);
      }
    } else {
      const defaultUname = targetUsername || (cleanChannelStr ? `tg_${cleanChannelStr.replace('-', '')}` : `creator_${Date.now()}`);
      const defaultDname = creator_display_name || req.query.creator_display_name || creator_name || (cleanChannelStr ? `Channel ${cleanChannelStr.replace('-', '')}` : defaultUname);
      
      const newCreatorRes = await pool.query(
        `INSERT INTO app_users (
           username, display_name, email, is_creator, is_managed, 
           source_channel, creator_category, subscription_price, is_verified, 
           banner_url, creator_bio, avatar_url
         ) VALUES ($1, $2, $3, TRUE, TRUE, $4, $5, $6, TRUE, 
           'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80',
           'Official creator channel. Catch all exclusive drops and daily previews here.',
           $7
         )
         RETURNING id, username, display_name`,
        [defaultUname, defaultDname, `${defaultUname}@internal.naijahomemade.com`, cleanChannelStr, safeCategory, subPrice, `/api/avatar?user_id=${defaultUname}`]
      );
      creator = newCreatorRes.rows[0];
      finalUploaderId = creator.id;
      targetUsername = creator.username;
      finalDisplayName = creator.display_name;
    }

    // Ensure uploader exists in users table to satisfy legacy JOINs
    await pool.query(
      `INSERT INTO users (user_id, username, full_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE 
       SET username = COALESCE(EXCLUDED.username, users.username),
           full_name = COALESCE(EXCLUDED.full_name, users.full_name)`,
      [finalUploaderId, targetUsername, finalDisplayName]
    );

    let savedCloudflareId = "none";
    const internalId = `${safeCategory}_${Date.now()}`;

    // 🛑 Probe video duration via ffprobe
    let videoDuration = 0;
    if (videoFile && fs.existsSync(videoFile.path)) {
      try {
        const { stdout } = await execPromise(
          `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoFile.path}"`
        );
        videoDuration = parseFloat(stdout.trim()) || 0;
      } catch (probeErr) {
        console.warn("[UPLOAD-PREMIUM] ffprobe duration check notice:", probeErr.message);
      }
    }

    // 🟢 Trimming / Clipping Feature (Beginning, Center, Ending)
    const trimMode = (req.body.trim_mode || req.query.trim_mode || "full").toLowerCase().trim();
    const reqTrimDuration = parseFloat(req.body.trim_duration || req.query.trim_duration || 0);
    const reqTrimStart = parseFloat(req.body.trim_start || req.query.trim_start);

    if (trimMode && trimMode !== "full" && videoFile && fs.existsSync(videoFile.path)) {
      try {
        const totalDuration = videoDuration;
        console.log(`[TRIM] Total video duration: ${totalDuration}s, mode: ${trimMode}, requested duration: ${reqTrimDuration}s`);

        if (totalDuration > 0) {
          const clipDuration = (reqTrimDuration > 0 && reqTrimDuration < totalDuration)
            ? reqTrimDuration
            : Math.min(totalDuration, 30);

          let startSec = 0;
          if (!isNaN(reqTrimStart) && reqTrimStart >= 0) {
            startSec = Math.min(Math.max(0, reqTrimStart), Math.max(0, totalDuration - clipDuration));
          } else if (trimMode === "beginning") {
            startSec = 0;
          } else if (trimMode === "center" || trimMode === "middle") {
            startSec = Math.max(0, (totalDuration - clipDuration) / 2);
          } else if (trimMode === "ending" || trimMode === "end") {
            startSec = Math.max(0, totalDuration - clipDuration);
          }

          const trimmedPath = `${videoFile.path}_trimmed.mp4`;
          console.log(`[TRIM] Slicing video: start=${startSec.toFixed(2)}s, duration=${clipDuration.toFixed(2)}s`);

          await execPromise(
            `ffmpeg -threads 1 -ss ${startSec} -i "${videoFile.path}" -t ${clipDuration} -map 0:v:0 -map 0:a:0? -vf "scale='if(gte(iw,ih),min(1920,iw),min(1080,iw))':'if(gte(iw,ih),min(1080,ih),min(1920,ih))':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p" -c:v libx264 -profile:v high -level:v 4.1 -preset veryfast -crf 23 -maxrate 2500k -bufsize 5000k -c:a aac -b:a 128k -ac 2 -movflags +faststart "${trimmedPath}" -y`
          );

          if (fs.existsSync(trimmedPath)) {
            fs.unlinkSync(videoFile.path);
            fs.renameSync(trimmedPath, videoFile.path);
            videoDuration = clipDuration;
            console.log(`✅ [TRIM] Video successfully trimmed to ${clipDuration.toFixed(2)}s!`);
          }
        }
      } catch (trimErr) {
        console.error("⚠️ [TRIM] Video trimming failed, keeping original:", trimErr.message);
      }
    }

    const isCommunityUpload = Boolean(
      creator?.is_userbot ||
      is_userbot === true ||
      String(is_userbot || "").toLowerCase() === "true" ||
      is_community === true ||
      String(is_community || "").toLowerCase() === "true"
    );

    if (isCommunityUpload) {
      safeCategory = "community";
    }

    // 🛑 MANDATORY RULE: Managed Creator Duration Policy
    // - Official @naijahomemade account is strictly free and must never route to 'premium'
    // - Other managed creators: videos ABOVE 90s (> 90s) default to 'premium'; <= 90s demote to 'baddies'
    // - Regular/Userbot Community uploads NEVER enter 'premium' regardless of duration.
    const isManagedCreator = Boolean(creator?.is_managed) && !isCommunityUpload;
    if (isOfficialFreeAccount) {
      if (safeCategory === "premium" || safeCategory === "vip") {
        safeCategory = "baddies";
      }
    } else if (isManagedCreator) {
      if (videoDuration > 90) {
        safeCategory = "premium";
        console.log(`💎 [MANAGED CREATOR DURATION] Video duration ${videoDuration.toFixed(1)}s > 90s for @${targetUsername}. Defaulted category to 'premium'.`);
      } else if (safeCategory === "premium" || safeCategory === "vip") {
        safeCategory = "baddies";
        console.log(`⏱️ [MANAGED CREATOR DURATION] Video duration ${videoDuration.toFixed(1)}s <= 90s for @${targetUsername}. Demoted 'premium' to 'baddies'.`);
      }
    }

    // Normalize container/faststart/codec for universal mobile & browser streaming
    const normRes = await normalizeLocalVideoFile(videoFile.path, {
      originalName: videoFile.originalname || "video.mp4",
      threads: 1,
    });
    if (!normRes.valid) {
      if (fs.existsSync(videoFile.path)) {
        try { fs.unlinkSync(videoFile.path); } catch {}
      }
      return res.status(422).json({ error: `Unplayable or corrupted video file (${normRes.reason || "invalid stream"})` });
    }
    const uploadSourcePath = normRes.path || videoFile.path;
    normCleanupPath = normRes.cleanupOutput ? normRes.path : null;
    if (normRes.probe?.duration > 0) {
      videoDuration = normRes.probe.duration;
    }

    try {
      const thumbPath = `${uploadSourcePath}.jpg`;
      await extractThumbnailFromSource(uploadSourcePath, thumbPath, { threads: 1, timeoutMs: 25000 });

      const thumbBuffer = fs.readFileSync(thumbPath);
      await r2.send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: `thumbs/internal_${internalId}.jpg`,
        Body: thumbBuffer,
        ContentType: "image/jpeg",
        CacheControl: "public, max-age=31536000, immutable",
      }));
      fs.unlinkSync(thumbPath); 
      console.log(`🖼️ R2 Thumbnail successfully generated: thumbs/internal_${internalId}.jpg`);
    } catch (ffmpegErr) {
      console.error("⚠️ FFmpeg thumbnail extraction failed:", ffmpegErr.message);
    }

    let cleanCaption = caption ? sanitizeAiCaption(String(caption).trim()) : "";
    if (!cleanCaption || isAiRefusal(cleanCaption)) {
      console.warn(`[UPLOAD-PREMIUM] ⚠️ AI refusal or empty caption detected: '${cleanCaption}'. Replacing with fallback.`);
      if (isCommunityUpload) {
        const communityFallbacks = [
          "just sharing this clip 😂",
          "vibe check 👀",
          "couldn't keep this in my drafts",
          "mood right now 🔥"
        ];
        cleanCaption = communityFallbacks[Math.floor(Math.random() * communityFallbacks.length)];
      } else {
        cleanCaption = safeCategory === "premium"
          ? "Exclusive VIP drop 🔥 Catch the full view now 👀"
          : "Catch this exclusive drop 🔥 Watch the full view now 👀";
      }
    }

    const useR2 = !upload_target || upload_target === "r2";
    if (useR2) {
      const uploadStat = fs.statSync(uploadSourcePath);
      const fileStream = fs.createReadStream(uploadSourcePath);
      const extension = (normRes.transformed || (trimMode && trimMode !== "full"))
        ? "mp4"
        : (videoFile.originalname?.split('.').pop() || "mp4");
      const r2Key = `${safeCategory}/${internalId}.${extension}`; 
      
      await r2.send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: r2Key,
        Body: fileStream,
        ContentLength: uploadStat.size,
        ContentType: normRes.transformed ? "video/mp4" : (videoFile.mimetype || "video/mp4"),
        CacheControl: "public, max-age=31536000, immutable",
      }));
      
      savedCloudflareId = `r2:${r2Key}`;
    } else {
      const cfResult = await uploadDirectToStream(uploadSourcePath, {
        caption: cleanCaption,
        category: safeCategory
      });
      savedCloudflareId = cfResult.uid;
    }

    const roundedDuration = videoDuration > 0 ? Math.round(videoDuration * 10) / 10 : null;
    await pool.query(
      `INSERT INTO videos (chat_id, message_id, file_id, uploader_id, category, caption, cloudflare_id, status, media_group_id, duration, is_community)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ready', $8, $9, $10)`,
      [
        "internal", 
        internalId, 
        "none", 
        finalUploaderId, 
        safeCategory, 
        cleanCaption, 
        savedCloudflareId,
        media_group_id || null,
        roundedDuration,
        isCommunityUpload
      ]
    );

    if (fs.existsSync(videoFile.path)) {
      try { fs.unlinkSync(videoFile.path); } catch {}
    }
    if (normCleanupPath && fs.existsSync(normCleanupPath)) {
      try { fs.unlinkSync(normCleanupPath); } catch {}
    }

    queueBackgroundPrewatermark({ cloudflare_id: savedCloudflareId, message_id: internalId });

    notifyFollowersOfNewDrop(pool, {
      creatorId: finalUploaderId,
      creatorUsername: targetUsername,
      creatorName: finalDisplayName,
      messageId: internalId,
      caption: cleanCaption,
      thumbnailUrl: `${process.env.API_BASE_URL || "https://naijahomemade.com"}/api/thumbnail?chat_id=internal&message_id=${encodeURIComponent(internalId)}`,
      isPremium: safeCategory === "premium"
    });

    res.json({ 
      success: true, 
      videoId: savedCloudflareId,
      message_id: internalId 
    });
  } catch (err) {
    console.error("Admin Upload Error:", err.message);
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    if (normCleanupPath && fs.existsSync(normCleanupPath)) {
      try { fs.unlinkSync(normCleanupPath); } catch {}
    }
    res.status(500).json({ error: "Upload failed" });
  }
});

/* =====================
   CREATOR 24-HOUR STATUS STORIES ENDPOINTS
===================== */
app.post("/api/stories/push", upload.single("video"), async (req, res) => {
  let storyCleanupPath = null;
  try {
    const apiKey = req.headers['x-api-key'] || req.headers['x-api-secret'] || req.body.api_key || req.query.api_key;
    if (!apiKey || !API_SECRETS.includes(apiKey)) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(401).json({ error: "Unauthorized" });
    }

    const videoFile = req.file;
    if (!videoFile) return res.status(400).json({ error: "No video file provided" });

    const rawUsername = req.body.username || req.query.username;
    if (!rawUsername) {
      if (fs.existsSync(videoFile.path)) fs.unlinkSync(videoFile.path);
      return res.status(400).json({ error: "Missing creator username" });
    }

    const username = String(rawUsername).trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const soundTitle = req.body.sound_title || req.query.sound_title || "Trending TikTok Sound";
    const duration = parseFloat(req.body.duration || req.query.duration || 10.0) || 10.0;
    const internalId = `story_${Date.now()}`;

    const normStory = await normalizeLocalVideoFile(videoFile.path, {
      originalName: videoFile.originalname || "story.mp4",
      threads: 1,
    });
    if (!normStory.valid) {
      if (fs.existsSync(videoFile.path)) {
        try { fs.unlinkSync(videoFile.path); } catch {}
      }
      return res.status(422).json({ error: `Invalid story video file (${normStory.reason || "unplayable"})` });
    }
    const storySourcePath = normStory.path || videoFile.path;
    storyCleanupPath = normStory.cleanupOutput ? normStory.path : null;

    // 1. Generate thumbnail using FFmpeg
    let thumbKey = null;
    try {
      const thumbPath = `${storySourcePath}.jpg`;
      await extractThumbnailFromSource(storySourcePath, thumbPath, { threads: 1, timeoutMs: 25000 });
      if (fs.existsSync(thumbPath)) {
        const thumbBuffer = fs.readFileSync(thumbPath);
        thumbKey = `thumbs/story_${internalId}.jpg`;
        await r2.send(new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: thumbKey,
          Body: thumbBuffer,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=31536000, immutable",
        }));
        fs.unlinkSync(thumbPath);
      }
    } catch (tErr) {
      console.warn("⚠️ [STORY] FFmpeg thumbnail extraction warning:", tErr.message);
    }

    // 2. Upload Story Video to R2
    const storyStat = fs.statSync(storySourcePath);
    const fileStream = fs.createReadStream(storySourcePath);
    const r2Key = `stories/${username}/${internalId}.mp4`;
    await r2.send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: r2Key,
      Body: fileStream,
      ContentLength: storyStat.size,
      ContentType: "video/mp4",
      CacheControl: "public, max-age=31536000, immutable",
    }));

    if (fs.existsSync(videoFile.path)) {
      try { fs.unlinkSync(videoFile.path); } catch {}
    }
    if (storyCleanupPath && fs.existsSync(storyCleanupPath)) {
      try { fs.unlinkSync(storyCleanupPath); } catch {}
    }

    // 3. Resolve Creator from app_users
    const userRes = await pool.query(
      "SELECT id, username, display_name FROM app_users WHERE LOWER(username) = LOWER($1)",
      [username]
    );
    const creatorId = userRes.rows.length > 0 ? userRes.rows[0].id : null;

    // 4. Archive genuinely expired stories for this creator
    await pool.query(
      "UPDATE creator_stories SET is_active = FALSE, is_archived = TRUE WHERE LOWER(username) = LOWER($1) AND expires_at <= NOW()",
      [username]
    );

    // 5. Insert new 24-hour Status Story
    const publicDomain = process.env.R2_PUBLIC_DOMAIN || 'https://bucket.naijahomemade.com';
    const finalVideoUrl = `${publicDomain}/${r2Key}`;
    const finalThumbUrl = thumbKey ? `${publicDomain}/${thumbKey}` : null;

    const insertRes = await pool.query(
      `INSERT INTO creator_stories (
         creator_id, username, video_url, thumbnail_url, duration, sound_title, expires_at, is_active, is_archived
       ) VALUES ($1, $2, $3, $4, $5, $6, NOW() + INTERVAL '24 hours', TRUE, TRUE)
       RETURNING *`,
      [
        creatorId,
        username,
        finalVideoUrl,
        finalThumbUrl,
        duration,
        soundTitle
      ]
    );

    activeStoriesBaseCache = null;

    console.log(`✅ [STORY] Successfully published 24h status story for @${username} (Expires in 24 hours)`);
    return res.json({
      success: true,
      message: `24-hour status story published for @${username}`,
      story: insertRes.rows[0]
    });
  } catch (err) {
    console.error("❌ [STORY PUSH ERROR]", err);
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    if (storyCleanupPath && fs.existsSync(storyCleanupPath)) {
      try { fs.unlinkSync(storyCleanupPath); } catch {}
    }
    return res.status(500).json({ error: "Failed to publish story" });
  }
});

let activeStoriesBaseCache = null;
let activeStoriesBaseInFlight = null;
const ACTIVE_STORIES_CACHE_TTL_MS = 30 * 1000;

async function getActiveStoriesBaseRows() {
  if (activeStoriesBaseCache && Date.now() - activeStoriesBaseCache.createdAt < ACTIVE_STORIES_CACHE_TTL_MS) {
    return activeStoriesBaseCache.rows;
  }
  if (activeStoriesBaseInFlight) return activeStoriesBaseInFlight;

  activeStoriesBaseInFlight = pool.query(
    `SELECT s.id, s.creator_id, s.username, s.video_url, s.thumbnail_url,
            COALESCE(s.media_type, 'video') AS media_type, s.caption,
            s.duration, s.sound_title, s.created_at, s.expires_at,
            COALESCE(u_id.creator_category, u_un.creator_category) AS creator_category,
            COALESCE(u_id.telegram_user_id, u_un.telegram_user_id) AS telegram_user_id,
            COALESCE(u_id.display_name, u_un.display_name, s.username) AS display_name,
            COALESCE(u_id.avatar_url, u_un.avatar_url, '/assets/default-avatar.png') AS avatar_url,
            COALESCE(u_id.is_verified, u_un.is_verified, TRUE) AS is_verified
     FROM creator_stories s
     LEFT JOIN app_users u_id ON s.creator_id = u_id.id
     LEFT JOIN app_users u_un ON u_id.id IS NULL AND LOWER(s.username) = LOWER(u_un.username)
     WHERE s.is_active = TRUE AND s.expires_at > NOW()
     ORDER BY LOWER(s.username), s.created_at ASC`
  )
    .then((r) => {
      activeStoriesBaseCache = { createdAt: Date.now(), rows: r.rows || [] };
      return activeStoriesBaseCache.rows;
    })
    .finally(() => {
      activeStoriesBaseInFlight = null;
    });

  return activeStoriesBaseInFlight;
}

app.get("/api/stories/active", async (req, res) => {
  try {
    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const currentUserId = viewer.userId || null;

    const [baseRows, affinity] = await Promise.all([
      getActiveStoriesBaseRows(),
      getUserAffinityProfile(pool, viewer)
    ]);

    let viewedStoryIds = new Set();
    if (currentUserId && baseRows.length > 0) {
      const storyIds = baseRows.map((r) => r.id).filter(Boolean);
      if (storyIds.length > 0) {
        const viewRes = await pool.query(
          `SELECT story_id FROM creator_story_views WHERE user_id = $1 AND story_id = ANY($2::INT[])`,
          [currentUserId, storyIds]
        );
        viewedStoryIds = new Set(viewRes.rows.map((r) => r.story_id));
      }
    }

    // Group stories by creator
    const creatorsMap = {};
    baseRows.forEach((row) => {
      const uname = String(row.username || '').toLowerCase();
      const hasViewed = Boolean(currentUserId && viewedStoryIds.has(row.id));
      if (!creatorsMap[uname]) {
        const cidStr = row.creator_id ? String(row.creator_id) : "";
        const tgStr = row.telegram_user_id ? String(row.telegram_user_id) : "";
        const isSubscribed = Boolean(
          (cidStr && affinity.subscribedCreatorIds.has(cidStr)) ||
          (tgStr && affinity.subscribedCreatorIds.has(tgStr))
        );
        const isFollowing = Boolean(
          (cidStr && affinity.followedCreatorIds.has(cidStr)) ||
          (tgStr && affinity.followedCreatorIds.has(tgStr))
        );
        const catWeight = row.creator_category
          ? (affinity.categoryWeights.get(String(row.creator_category).toLowerCase().trim()) || 0)
          : 0;

        creatorsMap[uname] = {
          creator_id: row.creator_id,
          username: row.username,
          display_name: row.display_name,
          avatar_url: row.avatar_url,
          is_verified: row.is_verified,
          is_following: isFollowing,
          is_subscribed: isSubscribed,
          _cat_weight: catWeight,
          _latest_ms: 0,
          stories: [],
          has_viewed_all: true
        };
      }
      const createdMs = row.created_at ? new Date(row.created_at).getTime() : 0;
      if (createdMs > creatorsMap[uname]._latest_ms) {
        creatorsMap[uname]._latest_ms = createdMs;
      }
      creatorsMap[uname].stories.push({
        id: row.id,
        creator_id: row.creator_id,
        username: row.username,
        display_name: row.display_name,
        avatar_url: row.avatar_url,
        video_url: currentUserId ? row.video_url : null,
        thumbnail_url: row.thumbnail_url,
        media_type: row.media_type || "video",
        caption: row.caption || "",
        duration: Number(row.duration || (row.media_type === "image" ? 6 : 10)),
        sound_title: row.sound_title,
        created_at: row.created_at,
        expires_at: row.expires_at,
        has_viewed: hasViewed,
        requires_auth: !currentUserId
      });
      if (!hasViewed) {
        creatorsMap[uname].has_viewed_all = false;
      }
    });

    // Prioritize: unviewed stories first -> subscribed/followed -> category affinity -> newest story
    const sortedCreators = Object.values(creatorsMap)
      .sort((a, b) => {
        if (a.has_viewed_all !== b.has_viewed_all) {
          return a.has_viewed_all ? 1 : -1;
        }
        const aRel = a.is_subscribed ? 2 : a.is_following ? 1 : 0;
        const bRel = b.is_subscribed ? 2 : b.is_following ? 1 : 0;
        if (aRel !== bRel) return bRel - aRel;
        if (a._cat_weight !== b._cat_weight) return b._cat_weight - a._cat_weight;
        return b._latest_ms - a._latest_ms;
      })
      .map(({ _cat_weight, _latest_ms, ...rest }) => rest);

    return res.json({
      count: sortedCreators.length,
      creators: sortedCreators
    });
  } catch (err) {
    console.error("❌ [ACTIVE STORIES ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch active stories" });
  }
});

/* =====================
   api/video (Universal Handler)
===================== */
app.get("/api/video", async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    
    const { chat_id, message_id } = req.query;
    if (!chat_id || !message_id) return res.status(400).json({ error: "Missing parameters" });

    if (req.query.ping === "1") {
      await pool.query(
        `UPDATE videos SET views = views + 1 WHERE chat_id=$1 AND message_id=$2`,
        [chat_id, message_id]
      );
      return res.json({ ok: true });
    }

    const shouldCountView = req.query.noview !== "1";
    let dbRes;
    if (shouldCountView) {
      dbRes = await pool.query(
        `UPDATE videos SET views = views + 1 
         WHERE chat_id=$1 AND message_id=$2 
         RETURNING message_id, media_group_id, file_id, cloudflare_id, category, uploader_id`,
        [chat_id, message_id]
      );
    } else {
      dbRes = await pool.query(
        `SELECT message_id, media_group_id, file_id, cloudflare_id, category, uploader_id FROM videos 
         WHERE chat_id=$1 AND message_id=$2`,
        [chat_id, message_id]
      );
    }

    if (!dbRes.rows.length) {
      return res.status(404).json({ error: "Video not found in database" });
    }

    const video = dbRes.rows[0];

    // 🟢 AUTHENTICATION & ACCESS CONTROL
    let currentUser = null;
    let isAdmin = false;

    const authHeader = req.headers["authorization"];
    const token = (authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null) || req.query.token;

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded?.role === "admin") {
          isAdmin = true;
        }
        if (decoded?.id) {
          const userRes = await pool.query(
            "SELECT id, username, role, is_premium, is_creator, telegram_user_id FROM app_users WHERE id = $1",
            [decoded.id]
          );
          if (userRes.rows.length > 0) {
            currentUser = userRes.rows[0];
            if (currentUser.role === "admin") {
              isAdmin = true;
            }
          }
        }
      } catch (jwtErr) {
        console.warn("[AUTH] Token validation failed on video access:", jwtErr.message);
      }
    }

    // 🟢 ACCESS CONTROL: Protect Premium Videos from unauthorized access & direct scraping
    if (video.category === "premium") {
      let isAuthorized = isAdmin; // Admins have universal platform playback access

      // 1. Resolve video's creator details (if uploader_id is present)
      let videoCreator = null;
      if (video.uploader_id) {
        const uploaderStr = String(video.uploader_id).trim();
        const creatorRes = await pool.query(
          `SELECT id, username, telegram_user_id, role, is_creator, subscription_price 
           FROM app_users 
           WHERE id::text = $1 
              OR (telegram_user_id IS NOT NULL AND telegram_user_id::text = $1)
              OR (username IS NOT NULL AND LOWER(username) = LOWER($1))
           LIMIT 1`,
          [uploaderStr]
        );
        if (creatorRes.rows.length > 0) {
          videoCreator = creatorRes.rows[0];
        }
      }

      const isOfficialSeries = !video.uploader_id ||
        String(video.uploader_id) === "458" ||
        String(video.uploader_id) === "-1004344719694" ||
        (videoCreator?.id && String(videoCreator.id) === "458") ||
        (videoCreator?.username && videoCreator.username.toLowerCase() === "naijaxxx");

      const creatorFee = Number(videoCreator?.subscription_price || 0);

      // 2. If this video belongs to a creator who charges $0 (no fee set), allow free playback for everyone
      if (!isAuthorized && !isOfficialSeries && creatorFee <= 0) {
        isAuthorized = true;
      }

      // 3. Ownership check: Allow creators to watch their own videos
      if (!isAuthorized && currentUser) {
        const uploaderIdStr = video.uploader_id ? String(video.uploader_id).trim() : null;
        const currentUserIdStr = String(currentUser.id);
        const currentTgIdStr = currentUser.telegram_user_id ? String(currentUser.telegram_user_id) : null;

        if (uploaderIdStr && (uploaderIdStr === currentUserIdStr || (currentTgIdStr && uploaderIdStr === currentTgIdStr))) {
          isAuthorized = true;
        } else if (videoCreator) {
          if (videoCreator.id === currentUser.id) {
            isAuthorized = true;
          } else if (videoCreator.telegram_user_id && currentTgIdStr && String(videoCreator.telegram_user_id) === currentTgIdStr) {
            isAuthorized = true;
          } else if (videoCreator.username && currentUser.username && videoCreator.username.toLowerCase() === currentUser.username.toLowerCase()) {
            isAuthorized = true;
          }
        }
      }

      // 4. Platform VIP Check (Official NaijaHomemade VIP series)
      if (!isAuthorized && currentUser?.is_premium && isOfficialSeries) {
        isAuthorized = true;
      }

      // 5. Active Creator Subscription Check
      if (!isAuthorized && currentUser) {
        const uploaderTarget = String(video.uploader_id || "458").trim();
        const targetUsername = videoCreator?.username || (!video.uploader_id ? "naijaxxx" : null);

        const subCheck = await pool.query(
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

        if (subCheck.rows.length > 0) {
          isAuthorized = true;
        }
      }

      // 6. Per-Video Star Unlock Check (2-5 Stars unlock for this clip or album)
      if (!isAuthorized && currentUser) {
        const validGroup =
          video.media_group_id && video.media_group_id !== "none"
            ? String(video.media_group_id).trim()
            : null;
        const unlockRes = await pool.query(
          `SELECT 1 FROM premium_video_unlocks
           WHERE user_id = $1
             AND (message_id = $2 OR ($3::TEXT IS NOT NULL AND media_group_id = $3))
           LIMIT 1`,
          [currentUser.id, String(video.message_id || message_id), validGroup]
        );
        if (unlockRes.rows.length > 0) {
          isAuthorized = true;
        }
      }

      if (!isAuthorized) {
        return res.status(403).json({ error: "Access denied. Unlock with Stars or subscribe to watch this video." });
      }
    }

    if (video.cloudflare_id && video.cloudflare_id !== "none") {
      if (video.cloudflare_id.startsWith("r2:")) {
        const r2Key = video.cloudflare_id.replace("r2:", "");
        if (req.query.fallback === "1") {
          const signedFallbackUrl = await getSignedMediaFallbackUrl(r2Key, { allowPremium: true });
          if (signedFallbackUrl) {
            res.setHeader("Cache-Control", "no-store");
            return res.json({ video_url: signedFallbackUrl, fallback: true });
          }
        }

        const publicDomain = process.env.R2_PUBLIC_DOMAIN || 'https://bucket.naijahomemade.com';
        const staticUrl = `${publicDomain}/${r2Key}`;
        
        return res.json({ video_url: staticUrl });
      } else {
        const cleanId = video.cloudflare_id.split('?')[0];
        const video_url = `https://videodelivery.net/${cleanId}/manifest/video.m3u8`;
        return res.json({ video_url });
      }
    }

    if (!video.file_id || video.file_id === "none") {
       return res.status(400).json({ error: "No video source (Telegram or Cloudflare) found" });
    }

    let tgRes;
    try {
      tgRes = await axios.get(`${TELEGRAM_API}/getFile`, { 
        params: { file_id: video.file_id },
        timeout: 5000
      });
    } catch (tgErr) {
      const tgStatus = tgErr.response?.status;
      const tgDesc = String(tgErr.response?.data?.description || tgErr.message || "");
      if (tgStatus === 400 && /file is too big|wrong file_id|invalid file_id/i.test(tgDesc)) {
        return res.status(422).json({
          error: "This clip is temporarily unavailable for streaming.",
          unplayable: true,
        });
      }
      throw tgErr;
    }

    if (!tgRes.data?.result?.file_path) {
      return res.status(404).json({ error: "Telegram could not find this file" });
    }

    const filePath = tgRes.data.result.file_path;
    const { exp, sig } = signWorkerUrl(filePath);

    const workerUrl = `${process.env.WORKER_BASE_URL}/?file_path=${encodeURIComponent(filePath)}&exp=${exp}&sig=${sig}`;
    
    return res.json({ video_url: workerUrl });

  } catch (err) {
    console.error("❌ Video API Error Detail:", err.response?.data || err.message);
    res.status(500).json({ error: "Playback failed", detail: err.message });
  }
});

// Fallback presigned R2 playback URL when mobile browsers strip Referer and public R2 returns 403
app.get("/api/media-fallback", mediaFallbackLimiter, async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
    if (!rawUrl || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) {
      return res.status(400).json({ error: "Valid media URL required" });
    }
    const signedUrl = await getSignedMediaFallbackUrl(rawUrl, { allowPremium: false });
    if (!signedUrl) {
      return res.status(403).json({ error: "Unsupported or restricted media fallback URL" });
    }
    res.setHeader("Cache-Control", "no-store");
    return res.json({ url: signedUrl, fallback_url: signedUrl });
  } catch (err) {
    console.error("❌ Media Fallback Error:", err.message);
    return res.status(500).json({ error: "Failed to recover media URL" });
  }
});

/* =====================
   api/videos/:identifier/download (Strict Auth & Email Verification Gated)
   Rule: Only logged in and email verified users should be able to download videos
===================== */
app.get(["/api/videos/:identifier/download", "/api/video/:identifier/download", "/api/video/download"], async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

    const identifier = req.params.identifier || req.query.message_id || req.query.id;
    if (!identifier) {
      return res.status(400).json({ error: "Missing video identifier" });
    }

    // 1. Authentication Check
    const authHeader = req.headers["authorization"];
    const token = (authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null) || req.query.token;

    if (!token) {
      return res.status(401).json({ 
        error: "Please log in to download videos.", 
        requires_auth: true 
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (jwtErr) {
      return res.status(401).json({ 
        error: "Session expired. Please log in again to download videos.", 
        requires_auth: true 
      });
    }

    // 2. Query user from DB for email verification & role
    const userRes = await pool.query(
      "SELECT id, username, email, role, is_premium, COALESCE(email_verified, FALSE) as email_verified FROM app_users WHERE id = $1",
      [decoded.id]
    );

    if (userRes.rows.length === 0) {
      return res.status(401).json({ error: "User account not found.", requires_auth: true });
    }

    const currentUser = userRes.rows[0];
    const isAdmin = currentUser.role === "admin";
    const isEmailVerified = Boolean(currentUser.email_verified || isAdmin);

    // 🛑 STRICT RULE: Only logged in and email verified users can download videos
    if (!isEmailVerified) {
      return res.status(403).json({
        error: "Email verification required. Please verify your email address to download videos.",
        requires_email_verification: true,
        email: currentUser.email
      });
    }

    // 3. Locate video in DB
    const dbRes = await pool.query(
      `SELECT id, chat_id, message_id, media_group_id, file_id, cloudflare_id, category, uploader_id, caption 
       FROM videos 
       WHERE message_id = $1 OR id::text = $1`,
      [String(identifier)]
    );

    if (dbRes.rows.length === 0) {
      return res.status(404).json({ error: "Video not found in catalog." });
    }

    const video = dbRes.rows[0];

    // 4. Access Control for VIP / Premium Videos
    if (video.category === "premium") {
      let isAuthorized = isAdmin;
      if (!isAuthorized && video.uploader_id && Number(video.uploader_id) === Number(currentUser.id)) {
        isAuthorized = true;
      }
      if (!isAuthorized && video.uploader_id) {
        const uploaderTarget = String(video.uploader_id).trim();
        const subCheck = await pool.query(
          `SELECT 1 FROM creator_subscriptions cs
           WHERE cs.subscriber_id = $1
             AND (cs.creator_id::text = $2 OR cs.creator_id IN (SELECT id FROM app_users WHERE telegram_user_id::text = $2 OR id::text = $2))
             AND cs.status = 'active'
             AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
           LIMIT 1`,
          [currentUser.id, uploaderTarget]
        );
        if (subCheck.rows.length > 0) isAuthorized = true;
      }
      if (!isAuthorized) {
        const validGroup =
          video.media_group_id && video.media_group_id !== "none"
            ? String(video.media_group_id).trim()
            : null;
        const unlockRes = await pool.query(
          `SELECT 1 FROM premium_video_unlocks
           WHERE user_id = $1
             AND (message_id = $2 OR ($3::TEXT IS NOT NULL AND media_group_id = $3))
           LIMIT 1`,
          [currentUser.id, String(video.message_id || identifier), validGroup]
        );
        if (unlockRes.rows.length > 0) isAuthorized = true;
      }
      if (!isAuthorized) {
        return res.status(403).json({ error: "Unlock with Stars or subscribe to download premium videos." });
      }
    }

    const clientInfo = extractClientInfo(req);
    const safeFilename = `naijahomemade-${video.message_id || video.id}.mp4`;

    // 5. Generate secure presigned download URL with dynamic watermark applied
    try {
      const watermarkedUrl = await getWatermarkedDownloadUrl(video, safeFilename, signWorkerUrl);
      if (watermarkedUrl) {
        // Asynchronously log audit download record & increment counter
        recordVideoDownload({
          video,
          currentUser,
          clientInfo,
          isWatermarked: true
        });

        return res.json({
          success: true,
          download_url: watermarkedUrl,
          filename: safeFilename
        });
      }
    } catch (wmErr) {
      console.error("⚠️ Watermark on download failed, falling back to raw source:", wmErr.message);
    }

    // Fallback to raw source if watermarking was not possible
    if (video.cloudflare_id && video.cloudflare_id !== "none") {
      if (video.cloudflare_id.startsWith("r2:")) {
        const downloadUrl = await generateDownloadUrl(video.cloudflare_id, safeFilename);
        recordVideoDownload({
          video,
          currentUser,
          clientInfo,
          isWatermarked: false
        });
        return res.json({ 
          success: true, 
          download_url: downloadUrl,
          filename: safeFilename
        });
      } else {
        const cleanId = video.cloudflare_id.split('?')[0];
        const downloadUrl = `https://videodelivery.net/${cleanId}/downloads/default.mp4`;
        recordVideoDownload({
          video,
          currentUser,
          clientInfo,
          isWatermarked: false
        });
        return res.json({ 
          success: true, 
          download_url: downloadUrl,
          filename: safeFilename 
        });
      }
    }

    if (video.file_id && video.file_id !== "none") {
      let tgRes;
      try {
        tgRes = await axios.get(`${TELEGRAM_API}/getFile`, {
          params: { file_id: video.file_id },
          timeout: 5000
        });
      } catch (tgErr) {
        const tgStatus = tgErr.response?.status;
        const tgDesc = String(tgErr.response?.data?.description || tgErr.message || "");
        if (tgStatus === 400 && /file is too big|wrong file_id|invalid file_id/i.test(tgDesc)) {
          return res.status(422).json({
            error: "This clip is temporarily unavailable for download.",
            unplayable: true,
          });
        }
        throw tgErr;
      }
      if (tgRes.data?.result?.file_path) {
        const filePath = tgRes.data.result.file_path;
        const { exp, sig } = signWorkerUrl(filePath);
        const workerUrl = `${process.env.WORKER_BASE_URL}/?file_path=${encodeURIComponent(filePath)}&exp=${exp}&sig=${sig}&download=1`;
        recordVideoDownload({
          video,
          currentUser,
          clientInfo,
          isWatermarked: false
        });
        return res.json({ 
          success: true, 
          download_url: workerUrl,
          filename: safeFilename 
        });
      }
    }

    return res.status(404).json({ error: "Media source not found for download." });
  } catch (err) {
    console.error("❌ Video Download API Error:", err.message);
    res.status(500).json({ error: "Failed to generate video download.", detail: err.message });
  }
});

/* =====================
   HELPER: Sign Thumbnail URL
===================== */
function signThumbnail(chatId, messageId) {
  const payload = `${chatId}:${messageId}`;
  return crypto
    .createHmac("sha256", process.env.SIGNING_SECRET)
    .update(payload)
    .digest("hex");
}

/* =====================
   HELPER: Direct Thumbnail URL Generator (Zero-Redirect CDN Fast-Path)
===================== */
const getDirectThumbnailUrl = (v, apiBaseUrl) => {
  if (v.cloudflare_id && v.cloudflare_id !== "none" && !v.cloudflare_id.startsWith("r2:")) {
    const cleanId = v.cloudflare_id.split('?')[0];
    return `https://videodelivery.net/${cleanId}/thumbnails/thumbnail.jpg?time=1s&height=600`;
  }
  if (v.chat_id === "internal") {
    return `https://bucket.naijahomemade.com/thumbs/internal_${v.message_id}.jpg`;
  }
  const sig = signThumbnail(v.chat_id, v.message_id);
  return `${apiBaseUrl}/thumbnail?chat_id=${encodeURIComponent(v.chat_id)}&message_id=${encodeURIComponent(v.message_id)}&sig=${sig}`;
};

// Direct same-origin JPEG endpoint for social link-preview crawlers (bypasses R2 bucket hotlink 403s)
const getSeoThumbnailUrl = (v, baseUrl) => {
  const cleanBase = (baseUrl || process.env.FRONTEND_URL || "https://naijahomemade.com").replace(/\/+$/, "");
  const identifier = encodeURIComponent(v.message_id || v.id);
  return `${cleanBase}/og-thumb/${identifier}.jpg`;
};

/* =====================
   HELPER: SEO template cache + escaping
===================== */
const INDEX_PATH = path.join(__dirname, '../frontend/dist', 'index.html');
let templateCache = { html: null, mtimeMs: 0 };

function getTemplate() {
  const stat = fs.statSync(INDEX_PATH);
  if (!templateCache.html || stat.mtimeMs !== templateCache.mtimeMs) {
    templateCache = { html: fs.readFileSync(INDEX_PATH, 'utf8'), mtimeMs: stat.mtimeMs };
  }
  return templateCache.html;
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(unsafe = '') {
  return String(unsafe)
    .replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeJsonForScriptTag(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function stripDefaultSeoTags(html) {
  return html
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<meta[^>]+name=["'](description|robots|twitter:[^"']+)["'][^>]*>/gi, '')
    .replace(/<meta[^>]+property=["'](og:[^"']+)["'][^>]*>/gi, '')
    .replace(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
}

function buildSeoTags({ pageTitle, description, thumbUrl, canonicalUrl, appName, schema, videoUrl, isVideo = true, robots = 'index, follow, max-image-preview:large, max-video-preview:-1' }) {
  const title = escapeHtml(pageTitle);
  const desc = escapeHtml(description);
  const escapedThumb = escapeHtml(thumbUrl);
  const escapedCanonical = escapeHtml(canonicalUrl);
  const escapedAppName = escapeHtml(appName);
  const escapedRobots = escapeHtml(robots);

  let extraVideoTags = '';
  if (isVideo && videoUrl) {
    const escapedVideo = escapeHtml(videoUrl);
    extraVideoTags = `
    <meta property="og:video" content="${escapedVideo}">
    <meta property="og:video:secure_url" content="${escapedVideo}">
    <meta property="og:video:type" content="text/html">
    <meta property="og:video:width" content="1080">
    <meta property="og:video:height" content="1920">
    <meta name="twitter:card" content="player">
    <meta name="twitter:player" content="${escapedVideo}">
    <meta name="twitter:player:width" content="1080">
    <meta name="twitter:player:height" content="1920">`;
  } else {
    extraVideoTags = `
    <meta name="twitter:card" content="summary_large_image">`;
  }

  return `
    <title>${title}</title>
    <meta name="description" content="${desc}">
    <meta name="robots" content="${escapedRobots}">
    <link rel="canonical" href="${escapedCanonical}" />
    <meta property="og:locale" content="en_US">
    <meta property="og:type" content="${isVideo ? 'video.other' : 'website'}">
    <meta property="og:site_name" content="${escapedAppName}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${desc}">
    <meta property="og:image" content="${escapedThumb}">
    <meta property="og:image:secure_url" content="${escapedThumb}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:alt" content="${title}">
    <meta property="og:url" content="${escapedCanonical}">
    ${extraVideoTags}
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${desc}">
    <meta name="twitter:image" content="${escapedThumb}">
    <meta name="twitter:image:src" content="${escapedThumb}">
    <script type="application/ld+json">${safeJsonForScriptTag(schema)}</script>
  </head>`;
}

/* =====================
   Share Link & SEO Injector
===================== */
app.get('/v/:message_id', async (req, res) => {
  try {
    const { message_id } = req.params;
    const frontendUrl = process.env.FRONTEND_URL || 'https://naijahomemade.com';
    const appName = process.env.APP_NAME || 'NaijaHomemade';

    const result = await pool.query(`
      SELECT v.*, u.username as uploader_name
      FROM videos v
      LEFT JOIN users u ON v.uploader_id = u.user_id
      WHERE (v.message_id = $1 OR v.id::text = $1)
        AND (v.status = 'ready' OR v.status IS NULL)
        AND (v.status != 'flagged' AND v.status != 'deleted')
        AND (v.flags_count < 5 OR v.flags_count IS NULL)
      LIMIT 1
    `, [message_id]);

    if (!result.rows.length) return res.redirect(302, '/');

    const video = result.rows[0];
    const isPremium = video.category === 'premium';
    const robots = isPremium
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large, max-video-preview:-1';

    const thumbUrl = getSeoThumbnailUrl(video, frontendUrl);

    const safeCategory = video.category
      ? video.category.charAt(0).toUpperCase() + video.category.slice(1)
      : 'Video';

    const pageTitle = video.caption
      ? `${video.caption} | Trending Naija ${safeCategory}`
      : `Nigerian Homemade ${safeCategory} — Watch Now`;

    let seoDescription = video.seo_description || null;
    if (!seoDescription) {
      try {
        const expandRes = await axios.post(
          `${process.env.PYTHON_SERVICE_URL}/api/expand-caption`,
          { caption: video.caption || '', category: video.category },
          { timeout: 5000 }
        );
        if (expandRes.data.status === 'success') {
          seoDescription = expandRes.data.description;
          await pool.query(`UPDATE videos SET seo_description = $1 WHERE message_id = $2`, [seoDescription, message_id]);
        }
      } catch (e) {
        console.error('expand-caption failed:', e.message);
      }
    }

    const finalDescription = seoDescription
      || `Watch exclusive Nigerian homemade ${safeCategory} videos on ${appName}.`;

    const canonicalUrl = `${frontendUrl}/v/${message_id}`;
    const embedUrl = `${frontendUrl}/embed/${message_id}`;

    const schema = {
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      name: pageTitle,
      description: finalDescription,
      thumbnailUrl: [thumbUrl],
      uploadDate: new Date(video.created_at || Date.now()).toISOString(),
      embedUrl: embedUrl,
      isFamilyFriendly: "false",
      interactionStatistic: [
        {
          '@type': 'InteractionCounter',
          interactionType: { '@type': 'https://schema.org/WatchAction' },
          userInteractionCount: Number(video.views || 0)
        },
        {
          '@type': 'InteractionCounter',
          interactionType: { '@type': 'https://schema.org/LikeAction' },
          userInteractionCount: Number(video.likes_count || 0)
        }
      ],
      author: { '@type': 'Person', name: video.uploader_name || 'Member' }
    };

    const seoTags = buildSeoTags({
      pageTitle,
      description: finalDescription,
      thumbUrl,
      canonicalUrl,
      appName,
      schema,
      videoUrl: embedUrl,
      isVideo: true,
      robots
    });

    let html = getTemplate();

    if (!/<\/head>/i.test(html)) {
      throw new Error('SEO injector: no </head> tag in build template');
    }

    html = stripDefaultSeoTags(html).replace('</head>', seoTags);

    res.send(html);
  } catch (err) {
    console.error('Share Link Error:', err.message);
    res.redirect('/');
  }
});

/* =====================
   Standalone Embed Video Player
   Used by Twitter Player Cards & Google Video Sitemap (<video:player_loc>)
===================== */
app.get('/embed/:message_id', async (req, res) => {
  try {
    const { message_id } = req.params;
    const frontendUrl = process.env.FRONTEND_URL || 'https://naijahomemade.com';
    const publicDomain = process.env.R2_PUBLIC_DOMAIN || 'https://bucket.naijahomemade.com';
    const apiBaseUrl = process.env.API_BASE_URL || 'https://naijahomemade.com';

    const result = await pool.query(
      `SELECT chat_id, message_id, file_id, cloudflare_id, category, caption, views, uploader_id 
       FROM videos 
       WHERE message_id = $1 LIMIT 1`,
      [message_id]
    );

    if (!result.rows.length) {
      return res.status(404).send('<!DOCTYPE html><html><body style="background:#000;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">Video not found</body></html>');
    }

    const video = result.rows[0];

    // Premium videos cannot be embedded without active subscription
    if (video.category === 'premium') {
      return res.redirect(302, `/v/${encodeURIComponent(message_id)}`);
    }

    let videoUrl = '';
    let isHls = false;

    if (video.cloudflare_id && video.cloudflare_id !== 'none') {
      if (video.cloudflare_id.startsWith('r2:')) {
        const r2Key = video.cloudflare_id.replace('r2:', '');
        videoUrl = `${publicDomain}/${r2Key}`;
      } else {
        const cleanId = video.cloudflare_id.split('?')[0];
        videoUrl = `https://videodelivery.net/${cleanId}/manifest/video.m3u8`;
        isHls = true;
      }
    } else {
      videoUrl = `${apiBaseUrl}/api/video?chat_id=${encodeURIComponent(video.chat_id)}&message_id=${encodeURIComponent(video.message_id)}&noview=1`;
    }

    const thumbUrl = getDirectThumbnailUrl(video, apiBaseUrl);

    const title = escapeHtml(video.caption || 'NaijaHomemade Video');
    const watchUrl = `${frontendUrl}/v/${encodeURIComponent(message_id)}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title}</title>
  <style>
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background-color: #000; overflow: hidden;
      display: flex; align-items: center; justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .player-container {
      position: relative; width: 100%; height: 100%;
      display: flex; align-items: center; justify-content: center;
      background: #000;
    }
    video {
      width: 100%; height: 100%; max-height: 100vh;
      object-fit: contain; background: #000;
    }
    .watermark {
      position: absolute; top: 12px; right: 12px; z-index: 10;
      background: rgba(0, 0, 0, 0.65); padding: 5px 10px; border-radius: 6px;
      color: #fff; font-size: 11px; font-weight: 700; text-decoration: none;
      backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
      letter-spacing: -0.3px; transition: opacity 0.2s;
    }
    .watermark:hover { opacity: 0.85; }
    .watermark span { color: #ff3b30; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
</head>
<body>
  <div class="player-container">
    <a href="${watchUrl}" target="_blank" rel="noopener" class="watermark">
      Naija<span>homemade</span>
    </a>
    <video id="player" controls playsinline poster="${escapeHtml(thumbUrl)}" preload="metadata"></video>
  </div>
  <script>
    const video = document.getElementById('player');
    const src = ${JSON.stringify(videoUrl)};
    const isHls = ${isHls};
    if (isHls && window.Hls && window.Hls.isSupported()) {
      const hls = new Hls({ startLevel: 0 });
      hls.loadSource(src);
      hls.attachMedia(video);
    } else {
      video.src = src;
    }
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) {
    console.error('Embed Player Error:', err.message);
    res.status(500).send('Video player error');
  }
});

/* =====================
   HELPER: Universal Content Safety Filter
   Strictly hides deleted, flagged, high-flag, or banned-creator videos across all feeds
===================== */
const VIDEO_SAFE_SQL = `(v.status = 'ready' OR v.status IS NULL) AND (v.status != 'flagged' AND v.status != 'deleted') AND (v.flags_count < 5 OR v.flags_count IS NULL) AND NOT EXISTS (SELECT 1 FROM app_users b1 WHERE b1.is_banned = TRUE AND b1.id::bigint = v.uploader_id) AND NOT EXISTS (SELECT 1 FROM app_users b2 WHERE b2.is_banned = TRUE AND b2.telegram_user_id = v.uploader_id)`;

/* =====================
   HELPER: Community Content Filter
   Matches all contents posted by web creators (flagged is_community)
===================== */
const IS_COMMUNITY_SQL = `(v.is_community = TRUE AND ${VIDEO_SAFE_SQL})`;

/* =====================
   HELPER: Base Mapper (Used by Videos, Suggestions & Groups)
===================== */
const mapVideoToResponse = (v, apiBaseUrl) => {
  const thumbnailUrl = getDirectThumbnailUrl(v, apiBaseUrl);

  const isPremium = v.category === "premium";
  const isWebUpload = v.chat_id === "internal" || (v.cloudflare_id && v.cloudflare_id.startsWith("r2:"));
  let uploaderName = v.uploader_name;
  let uploaderHandle = v.uploader_handle;

  // Fallback to @naijaxxx for legacy VIP videos or videos explicitly belonging to 458 or -1004344719694
  const isLegacyOrNaijaHomemade = String(v.uploader_id) === "458" || String(v.uploader_id) === "-1004344719694" || (!isWebUpload && (!v.uploader_id || String(v.uploader_id) === "0"));

  if (isPremium && isLegacyOrNaijaHomemade) {
    if (!uploaderHandle || uploaderHandle === "creator" || uploaderHandle === "Member" || uploaderHandle === "naijahomemade") {
      uploaderHandle = "naijaxxx";
    }
    if (!uploaderName || uploaderName === "Member" || uploaderName === "creator" || uploaderName === "Naija Homemade Series") {
      uploaderName = "Naija xxx";
    }
  } else {
    uploaderName = uploaderName || "Member";
    uploaderHandle = uploaderHandle || uploaderName || "creator";
  }

  const rawAvatarUrl = v.avatar_url && typeof v.avatar_url === "string" ? v.avatar_url.trim() : "";
  let cleanAvatarUrl = rawAvatarUrl && !rawAvatarUrl.includes("default-avatar")
    ? (rawAvatarUrl.includes("bucket.naijahomemade.com/avatars/")
        ? rawAvatarUrl.replace("https://bucket.naijahomemade.com/avatars/", `${(apiBaseUrl || "https://naijahomemade.com").replace(/\/+$/, "")}/avatars/`)
        : rawAvatarUrl)
    : null;

  if (uploaderHandle === "naijaxxx" || String(v.uploader_id) === "458") {
    cleanAvatarUrl = "/api/avatar?user_id=-1004344719694&v=canonical_v1";
  }

  let publicVideoUrl = null;
  if (!isPremium && v.cloudflare_id && v.cloudflare_id !== "none") {
    if (v.cloudflare_id.startsWith("r2:")) {
      const publicDomain = process.env.R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com";
      publicVideoUrl = `${publicDomain}/${v.cloudflare_id.replace("r2:", "")}`;
    } else {
      const cleanId = v.cloudflare_id.split("?")[0];
      publicVideoUrl = `https://videodelivery.net/${cleanId}/manifest/video.m3u8`;
    }
  }

  return {
    id: v.id,
    chat_id: v.chat_id,
    message_id: v.message_id,
    views: v.views,
    caption: v.caption,
    category: v.category,
    is_premium: isPremium,
    is_community: Boolean(v.is_community),
    is_verified: v.is_verified !== undefined ? Boolean(v.is_verified) : true,
    subscription_price: Number(v.subscription_price || 0),
    uploader_id: v.uploader_id,
    uploader_name: uploaderName,
    uploader_handle: uploaderHandle,
    avatar_url: cleanAvatarUrl,
    created_at: v.created_at,
    thumbnail_url: thumbnailUrl,
    ...(publicVideoUrl ? { video_url: publicVideoUrl } : {}),
    media_group_id: v.media_group_id || null,
    is_group: Number(v.group_count || 1) > 1, 
    group_count: Number(v.group_count || 1),
    likes_count: Number(v.likes_count || 0),
    comments_count: Number(v.comments_count || 0),
    shares_count: Number(v.shares_count || 0),
    saves_count: Number(v.saves_count || 0),
    reposts_count: Number(v.reposts_count || 0),
    ...(v.reposted_at ? { reposted_at: v.reposted_at } : {}),
    ...(v.reposted_by
      ? { reposted_by: v.reposted_by }
      : v.repost_actor_id
        ? {
            reposted_by: {
              id: Number(v.repost_actor_id),
              username: v.repost_actor_username || "creator",
              display_name: v.repost_actor_display_name || v.repost_actor_username || "Creator",
              is_verified: Boolean(v.repost_actor_verified)
            }
          }
        : {}),
    ...(v.is_reposted !== undefined ? { is_reposted: Boolean(v.is_reposted) } : {}),
    ...(v.is_liked !== undefined ? { is_liked: Boolean(v.is_liked) } : {}),
    ...(v.is_saved !== undefined ? { is_saved: Boolean(v.is_saved) } : {}),
    duration: v.duration ? Number(v.duration) : null,
    x_score: v.x_score !== undefined ? Number(v.x_score) : undefined
  };
};

/* =====================
   HELPER: Attach Album Siblings (1 batched indexed query via idx_videos_group_created)
   Guarantees accurate group_count, is_group, and instant pre-attached group_videos
   across Explore, Following, Gallery, Community, and Search without per-card /api/group waterfalls.
===================== */
const attachAlbumSiblingsToVideos = async (mappedVideos, apiBaseUrl) => {
  if (!Array.isArray(mappedVideos) || mappedVideos.length === 0) return mappedVideos;
  const groupIds = Array.from(
    new Set(
      mappedVideos
        .filter((v) => v?.media_group_id && v.media_group_id !== "none")
        .map((v) => String(v.media_group_id))
    )
  );
  if (groupIds.length === 0) return mappedVideos;

  try {
    const sibRes = await pool.query(
      `SELECT v.*,
         COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
         COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
         COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS avatar_url,
         COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) AS is_verified,
         COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) AS subscription_price
       FROM videos v
       LEFT JOIN users u ON v.uploader_id = u.user_id
       LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
       LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
       WHERE v.media_group_id = ANY($1::text[])
         AND ${VIDEO_SAFE_SQL}
       ORDER BY v.created_at ASC, v.id ASC`,
      [groupIds]
    );

    const byGroup = new Map();
    for (const row of sibRes.rows) {
      const gid = String(row.media_group_id);
      if (!byGroup.has(gid)) byGroup.set(gid, []);
      byGroup.get(gid).push({
        ...mapVideoToResponse(row, apiBaseUrl),
        is_group: false,
        group_count: 1
      });
    }

    return mappedVideos.map((v) => {
      const gid = v?.media_group_id && v.media_group_id !== "none" ? String(v.media_group_id) : null;
      if (!gid || !byGroup.has(gid)) return v;
      const siblings = byGroup.get(gid);
      if (siblings.length <= 1) {
        return {
          ...v,
          is_group: false,
          group_count: 1
        };
      }
      return {
        ...v,
        is_group: true,
        group_count: siblings.length,
        group_videos: siblings
      };
    });
  } catch (err) {
    console.warn("[ALBUM SIBLINGS ATTACH NOTICE]", err.message);
    return mappedVideos;
  }
};

/* =====================
   HELPER: Author Diversity Interleaving (X-style recommendation)
   Prevents author clustering in timelines (max consecutive items from same creator)
===================== */
const interleaveByAuthor = (items, maxConsecutive = 2) => {
  if (!items || items.length <= 2) return items;
  const result = [];
  const pool = [...items];
  
  while (pool.length > 0) {
    let nextIdx = 0;
    const candidate = pool[0];
    const candAuthor = candidate.uploader_id || candidate.uploader_handle || candidate.uploader_name;
    
    let consecutiveCount = 0;
    for (let i = result.length - 1; i >= 0; i--) {
      const prevAuthor = result[i].uploader_id || result[i].uploader_handle || result[i].uploader_name;
      if (prevAuthor && candAuthor && String(prevAuthor) === String(candAuthor)) {
        consecutiveCount++;
      } else {
        break;
      }
    }
    
    if (consecutiveCount >= maxConsecutive) {
      const diffIdx = pool.findIndex(item => {
        const itemAuthor = item.uploader_id || item.uploader_handle || item.uploader_name;
        return !itemAuthor || !candAuthor || String(itemAuthor) !== String(candAuthor);
      });
      if (diffIdx !== -1) {
        nextIdx = diffIdx;
      }
    }
    
    result.push(pool.splice(nextIdx, 1)[0]);
  }
  return result;
};

/* =====================
   COUNT & SUGGESTION CACHES (In-Memory 5m/3m TTL + singleflight dedup)
===================== */
const countCache = new Map();
const countInFlight = new Map();
const COUNT_CACHE_TTL = 5 * 60 * 1000;

const suggestionPoolCache = new Map();
const suggestionInFlight = new Map();
const SUGGESTION_POOL_TTL = 3 * 60 * 1000;

async function getFastSuggestions(isCommunity, category, communityCondition) {
  const key = `sugg:${isCommunity ? 1 : 0}:${category === "amateurs" || category === "amateur" ? "amateur" : "std"}`;
  const cached = suggestionPoolCache.get(key);
  let poolRows;
  if (cached && Date.now() - cached.timestamp < SUGGESTION_POOL_TTL) {
    poolRows = cached.rows;
  } else if (suggestionInFlight.has(key)) {
    poolRows = await suggestionInFlight.get(key);
  } else {
    const q = `
      WITH RecentSafe AS (
        SELECT v.id
        FROM videos v
        WHERE ${communityCondition}
        ORDER BY v.created_at DESC
        LIMIT 80
      )
      SELECT v.*,
        COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
        COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
        COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS avatar_url,
        COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) AS subscription_price
      FROM RecentSafe r
      JOIN videos v ON v.id = r.id
      LEFT JOIN users u ON v.uploader_id = u.user_id
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
    `;
    const p = pool.query(q)
      .then((res) => {
        const rows = res.rows || [];
        suggestionPoolCache.set(key, { rows, timestamp: Date.now() });
        return rows;
      })
      .catch((err) => {
        console.error("Suggest query error:", err);
        return [];
      })
      .finally(() => suggestionInFlight.delete(key));
    suggestionInFlight.set(key, p);
    poolRows = await p;
  }

  if (poolRows.length <= 10) return poolRows;
  // Pick 10 varied items in O(n) via partial Fisher-Yates shuffle on small cached slice
  const copy = [...poolRows];
  for (let i = copy.length - 1; i > 0 && copy.length - i <= 10; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(-10);
}

app.use(
  "/api",
  createPersonalizationRouter({
    pool,
    jwtSecret: JWT_SECRET,
    mapVideoToResponse,
    interleaveByAuthor,
    VIDEO_SAFE_SQL
  })
);

app.get("/api/health", (req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

/* =====================
   List videos
===================== */
app.get("/api/videos", async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.max(1, Math.min(50, Number(req.query.limit || 12)));
    const offset = (page - 1) * limit;

    // 🟢 Extract feed, sort and seed parameters
    const feed = (req.query.feed || "").toLowerCase().trim();
    const sort = (req.query.sort || "").toLowerCase().trim();
    const seed = req.query.seed ? String(req.query.seed).trim() : Math.floor(Math.random() * 1000000).toString();
    const rawCategory = req.query.category ? String(req.query.category).toLowerCase().trim() : "";
    const isCommunity = req.query.community === "true" || rawCategory === "community";
    const apiBaseUrl = process.env.API_BASE_URL;

    // 1. Personalized "Following" Feed (Creators user follows or subscribes to)
    if (feed === "following" || sort === "following") {
      if (!viewer.userId) {
        return res.json({
          page,
          limit,
          total: 0,
          hasMore: false,
          requires_auth: true,
          videos: [],
          suggestions: []
        });
      }

      const affinity = await getUserAffinityProfile(pool, viewer);
      const followedSet = new Set([...affinity.followedCreatorIds, ...affinity.subscribedCreatorIds]);
      const followedNums = Array.from(
        new Set(Array.from(followedSet).map((id) => Number(id)).filter((n) => Number.isFinite(n)))
      );

      if (followedNums.length === 0) {
        return res.json({
          page,
          limit,
          total: 0,
          hasMore: false,
          following_count: 0,
          videos: [],
          suggestions: []
        });
      }

      const fParams = [followedNums];
      const negSql = buildNegativeFeedbackClause(viewer, fParams, "v");
      fParams.push(limit, offset);
      const limIdx = fParams.length - 1;
      const offIdx = fParams.length;

      const followingQuery = `
        WITH FollowedOriginals AS (
          SELECT
            v.id,
            CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END AS post_key,
            v.created_at AS activity_at,
            NULL::BIGINT AS repost_actor_id,
            NULL::TIMESTAMP AS reposted_at,
            ROW_NUMBER() OVER(
              PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
              ORDER BY v.created_at ASC
            ) AS rn,
            COUNT(*) OVER(
              PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
            ) AS group_count
          FROM videos v
          WHERE v.uploader_id = ANY($1::BIGINT[])
            AND ${VIDEO_SAFE_SQL}
            ${negSql}
        ),
        FollowedReposts AS (
          SELECT
            v.id,
            CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END AS post_key,
            r.created_at AS activity_at,
            r.user_id::BIGINT AS repost_actor_id,
            r.created_at AS reposted_at,
            1::BIGINT AS group_count
          FROM reposts r
          JOIN videos v ON v.message_id = r.message_id
          WHERE r.user_id = ANY($1::BIGINT[])
            AND LOWER(COALESCE(v.category, '')) != 'premium'
            AND ${VIDEO_SAFE_SQL}
            ${negSql}
            AND NOT EXISTS (SELECT 1 FROM app_users b_r WHERE b_r.id = r.user_id AND b_r.is_banned = TRUE)
        ),
        CombinedFollowing AS (
          SELECT id, post_key, activity_at, repost_actor_id, reposted_at, group_count
          FROM FollowedOriginals WHERE rn = 1
          UNION ALL
          SELECT id, post_key, activity_at, repost_actor_id, reposted_at, group_count
          FROM FollowedReposts
        ),
        DeduplicatedFollowing AS (
          SELECT *,
            ROW_NUMBER() OVER(PARTITION BY post_key ORDER BY activity_at DESC, id ASC) AS post_rn
          FROM CombinedFollowing
        ),
        PagedFollowed AS (
          SELECT id, activity_at, repost_actor_id, reposted_at, group_count
          FROM DeduplicatedFollowing
          WHERE post_rn = 1
          ORDER BY activity_at DESC
          LIMIT $${limIdx} OFFSET $${offIdx}
        )
        SELECT v.*,
          p.group_count,
          p.reposted_at,
          p.repost_actor_id,
          ra.username AS repost_actor_username,
          COALESCE(ra.display_name, ra.username) AS repost_actor_display_name,
          COALESCE(ra.is_verified, FALSE) AS repost_actor_verified,
          COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
          COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
          COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS avatar_url,
          COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) AS is_verified,
          COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) AS subscription_price
        FROM PagedFollowed p
        JOIN videos v ON v.id = p.id
        LEFT JOIN app_users ra ON ra.id = p.repost_actor_id
        LEFT JOIN users u ON v.uploader_id = u.user_id
        LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
        LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
        ORDER BY p.activity_at DESC
      `;

      const fRes = await pool.query(followingQuery, fParams);
      const rawFollowed = interleaveByAuthor(fRes.rows, 2).map((v) => mapVideoToResponse(v, apiBaseUrl));
      const followedWithAlbums = await attachAlbumSiblingsToVideos(rawFollowed, apiBaseUrl);
      const enriched = await attachWatchStateToVideos(pool, viewer, followedWithAlbums);

      return res.json({
        page,
        limit,
        total: enriched.length < limit ? offset + enriched.length : offset + enriched.length + limit,
        hasMore: fRes.rows.length === limit,
        following_count: followedNums.length,
        videos: enriched,
        suggestions: []
      });
    }

    // 2. Personalized "For You" Hybrid Ranker
    const isForYouPersonalized =
      sort === "for_you" || sort === "algo" || sort === "algorithm" || sort === "personalized" || sort === "x";

    if (isForYouPersonalized) {
      const catArg = rawCategory && rawCategory !== "trends" ? rawCategory : "all";
      const ranked = await getPersonalizedForYouVideos(pool, {
        viewer,
        category: catArg,
        page,
        limit,
        seed,
        isCommunity,
        apiBaseUrl,
        mapVideoToResponse,
        interleaveByAuthor,
        attachAlbumSiblings: (slice) => attachAlbumSiblingsToVideos(slice, apiBaseUrl),
        VIDEO_SAFE_SQL
      });

      return res.json({
        page,
        limit,
        total: ranked.total,
        hasMore: ranked.hasMore,
        personalized: true,
        videos: ranked.videos,
        suggestions: []
      });
    }

    const isRandom = sort === "random" || sort === "explore" || req.query.random === "true";
    
    // 🟢 Extract timeframe from query (defaults to all_time, or weekly if sort is weekly_best/weekly)
    const timeframe = req.query.timeframe || (sort === "weekly_best" || sort === "weekly" ? "weekly" : "all_time");
    
    const isTrends = rawCategory === "trends";
    const isTrending = sort === "weekly_best" || sort === "weekly" || sort === "trending" || sort === "views" || sort === "most_viewed" || isTrends;
    const isRecent = sort === "recent" || sort === "latest" || sort === "newest";

    // 🟢 "trends" is a feed mode across all videos, NOT a physical database category
    const category = (!isTrends && rawCategory) ? rawCategory : (isRandom || isTrending || isRecent ? "all" : "hotties");
    
    const communityCondition = isCommunity 
      ? `(v.is_community = TRUE AND ${VIDEO_SAFE_SQL})` 
      : (category === "amateurs" || category === "amateur")
        ? `(${VIDEO_SAFE_SQL})`
        : `(v.is_community IS NOT TRUE AND ${VIDEO_SAFE_SQL})`;

    let query;
    let queryValues = [];
    let countTimeFilter = `WHERE ${communityCondition}`;

    const hasCategory = category && category !== "all" && category !== "community" && category !== "trends";

    if (isRandom) {
      // 🟢 Random sorting across catalog videos with deterministic seed + negative feedback filtering
      const whereParts = [`WHERE ${communityCondition}`];
      if (hasCategory) {
        queryValues.push(category);
        whereParts.push(`AND (category = $${queryValues.length} OR ($${queryValues.length} = 'amateurs' AND category = 'amateur'))`);
      }
      const negSql = buildNegativeFeedbackClause(viewer, queryValues, "v");
      if (negSql) whereParts.push(negSql);

      queryValues.push(seed, limit, offset);
      const seedParam = `$${queryValues.length - 2}`;
      const limitOffsetPlaceholders = `LIMIT $${queryValues.length - 1} OFFSET $${queryValues.length}`;

      query = `
        WITH DistinctVideos AS (
          SELECT 
            v.id,
            ROW_NUMBER() OVER(
              PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END 
              ORDER BY v.created_at ASC
            ) as rn,
            COUNT(*) OVER(
              PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
            ) as group_count
          FROM videos v
          ${whereParts.join(" ")}
        ),
        PagedIds AS (
          SELECT id, group_count, MD5(id::text || ${seedParam}) as rnd
          FROM DistinctVideos
          WHERE rn = 1
          ORDER BY rnd ASC
          ${limitOffsetPlaceholders}
        )
        SELECT v.*,
          p.group_count,
          COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
          COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
          COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
          COALESCE(au_id.is_verified, au_tg.is_verified, true) as is_verified,
          COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
        FROM PagedIds p
        JOIN videos v ON v.id = p.id
        LEFT JOIN users u ON v.uploader_id = u.user_id
        LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
        LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
        ORDER BY p.rnd ASC
      `;
    } else if (isTrending) {
      // 🟢 Set the time filter based on the requested timeframe (weekly = 7 days, monthly = 30 days, all_time = no date filter)
      let timeInterval = null;
      if (timeframe === "weekly" || sort === "weekly_best" || sort === "weekly") {
        timeInterval = "7 days";
      } else if (timeframe === "monthly") {
        timeInterval = "30 days";
      } else if (timeframe === "all_time") {
        timeInterval = null;
      }

      const whereParts = [`WHERE ${communityCondition}`];
      if (hasCategory) {
        queryValues.push(category);
        whereParts.push(`AND (category = $${queryValues.length} OR ($${queryValues.length} = 'amateurs' AND category = 'amateur'))`);
        countTimeFilter = timeInterval
          ? `WHERE (category = $1 OR ($1 = 'amateurs' AND category = 'amateur')) AND v.created_at >= NOW() - INTERVAL '${timeInterval}' AND ${communityCondition}`
          : `WHERE (category = $1 OR ($1 = 'amateurs' AND category = 'amateur')) AND ${communityCondition}`;
      } else {
        countTimeFilter = timeInterval
          ? `WHERE v.created_at >= NOW() - INTERVAL '${timeInterval}' AND ${communityCondition}`
          : `WHERE ${communityCondition}`;
      }
      if (timeInterval) {
        whereParts.push(`AND v.created_at >= NOW() - INTERVAL '${timeInterval}'`);
      }
      const negSql = buildNegativeFeedbackClause(viewer, queryValues, "v");
      if (negSql) whereParts.push(negSql);

      queryValues.push(limit, offset);
      const limitOffsetPlaceholders = `LIMIT $${queryValues.length - 1} OFFSET $${queryValues.length}`;

      query = `
        WITH GroupedVideos AS (
          SELECT
            v.id,
            v.views,
            ROW_NUMBER() OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END ORDER BY v.views DESC) as rn,
            COUNT(*) OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END) as group_count
          FROM videos v 
          ${whereParts.join(" ")}
        ),
        PagedVideos AS (
          SELECT id, group_count FROM GroupedVideos WHERE rn = 1 ORDER BY views DESC ${limitOffsetPlaceholders}
        )
        SELECT v.*,
          p.group_count,
          COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
          COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
          COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
          COALESCE(au_id.is_verified, au_tg.is_verified, true) as is_verified,
          COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
        FROM PagedVideos p
        JOIN videos v ON v.id = p.id
        LEFT JOIN users u ON v.uploader_id = u.user_id
        LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
        LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
        ORDER BY v.views DESC
      `;
    } else {
      const whereParts = [`WHERE ${communityCondition}`];
      if (hasCategory) {
        queryValues.push(category);
        whereParts.push(`AND (category = $${queryValues.length} OR ($${queryValues.length} = 'amateurs' AND category = 'amateur'))`);
      }
      const negSql = buildNegativeFeedbackClause(viewer, queryValues, "v");
      if (negSql) whereParts.push(negSql);

      // Fast bounded index slice for shallow timeline pages avoids sorting all 24k+ rows on ORDER BY created_at DESC
      const useFastRecentWindow = offset < 180;
      if (useFastRecentWindow) {
        const recentWindowLimit = Math.max(600, (offset + limit) * 8);
        queryValues.push(recentWindowLimit, limit, offset);
        const winParam = `$${queryValues.length - 2}`;
        const limitOffsetPlaceholders = `LIMIT $${queryValues.length - 1} OFFSET $${queryValues.length}`;
        query = `
          WITH RecentWindow AS (
            SELECT v.id, v.created_at, v.media_group_id, v.message_id
            FROM videos v
            ${whereParts.join(" ")}
            ORDER BY v.created_at DESC
            LIMIT ${winParam}
          ),
          GroupedVideos AS (
            SELECT
              rw.id,
              rw.created_at,
              ROW_NUMBER() OVER(PARTITION BY CASE WHEN rw.media_group_id IS NOT NULL AND rw.media_group_id != 'none' THEN rw.media_group_id ELSE rw.message_id END ORDER BY rw.created_at ASC) as rn,
              COUNT(*) OVER(PARTITION BY CASE WHEN rw.media_group_id IS NOT NULL AND rw.media_group_id != 'none' THEN rw.media_group_id ELSE rw.message_id END) as group_count
            FROM RecentWindow rw
          ),
          PagedVideos AS (
            SELECT id, group_count FROM GroupedVideos WHERE rn = 1 ORDER BY created_at DESC ${limitOffsetPlaceholders}
          )
          SELECT v.*,
            p.group_count,
            COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
            COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
            COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
            COALESCE(au_id.is_verified, au_tg.is_verified, true) as is_verified,
            COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
          FROM PagedVideos p
          JOIN videos v ON v.id = p.id
          LEFT JOIN users u ON v.uploader_id = u.user_id
          LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
          LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
          ORDER BY v.created_at DESC
        `;
      } else {
        queryValues.push(limit, offset);
        const limitOffsetPlaceholders = `LIMIT $${queryValues.length - 1} OFFSET $${queryValues.length}`;
        query = `
          WITH GroupedVideos AS (
            SELECT
              v.id,
              v.created_at,
              ROW_NUMBER() OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END ORDER BY v.created_at ASC) as rn,
              COUNT(*) OVER(PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END) as group_count
            FROM videos v
            ${whereParts.join(" ")}
          ),
          PagedVideos AS (
            SELECT id, group_count FROM GroupedVideos WHERE rn = 1 ORDER BY created_at DESC ${limitOffsetPlaceholders}
          )
          SELECT v.*,
            p.group_count,
            COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
            COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
            COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
            COALESCE(au_id.is_verified, au_tg.is_verified, true) as is_verified,
            COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
          FROM PagedVideos p
          JOIN videos v ON v.id = p.id
          LEFT JOIN users u ON v.uploader_id = u.user_id
          LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
          LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
          ORDER BY v.created_at DESC
        `;
      }
    }

    let countPromise;
    if (isRandom) {
      countPromise = Promise.resolve(15000);
    } else {
      let countQuery;
      let countValues;
      let cacheKey;
      if (isTrending) {
        countQuery = `SELECT COUNT(DISTINCT CASE WHEN media_group_id IS NOT NULL AND media_group_id != 'none' THEN media_group_id ELSE message_id END) FROM videos v ${countTimeFilter}`;
        countValues = hasCategory ? [category] : [];
        cacheKey = `count:trends:${hasCategory ? category : 'all'}:${timeframe}:${isCommunity}`;
      } else if (hasCategory) {
        countQuery = `SELECT COUNT(DISTINCT CASE WHEN media_group_id IS NOT NULL AND media_group_id != 'none' THEN media_group_id ELSE message_id END) FROM videos v WHERE (category = $1 OR ($1 = 'amateurs' AND category = 'amateur')) AND ${communityCondition}`;
        countValues = [category];
        cacheKey = `count:${category}:${isCommunity}`;
      } else {
        countQuery = `SELECT COUNT(DISTINCT CASE WHEN media_group_id IS NOT NULL AND media_group_id != 'none' THEN media_group_id ELSE message_id END) FROM videos v WHERE ${communityCondition}`;
        countValues = [];
        cacheKey = `count:all:${isCommunity}`;
      }

      const now = Date.now();
      const cachedCount = countCache.get(cacheKey);
      if (cachedCount && (now - cachedCount.timestamp < COUNT_CACHE_TTL)) {
        countPromise = Promise.resolve(cachedCount.total);
      } else if (countInFlight.has(cacheKey)) {
        countPromise = countInFlight.get(cacheKey);
      } else {
        const p = pool.query(countQuery, countValues).then(res => {
          const total = Number(res.rows[0]?.count || 0);
          countCache.set(cacheKey, { total, timestamp: Date.now() });
          return total;
        }).catch(err => {
          console.error("Count query error:", err);
          return 0;
        }).finally(() => countInFlight.delete(cacheKey));
        countInFlight.set(cacheKey, p);
        countPromise = p;
      }
    }

    let suggestPromise;
    if (page === 1 && !isRandom) {
      suggestPromise = getFastSuggestions(isCommunity, category, communityCondition);
    } else {
      suggestPromise = Promise.resolve([]);
    }

    const [videosRes, total, suggestions] = await Promise.all([
      pool.query(query, queryValues),
      countPromise,
      suggestPromise
    ]);

    const rawVideos = isRandom ? interleaveByAuthor(videosRes.rows, 2) : videosRes.rows;
    const withAlbums = await attachAlbumSiblingsToVideos(
      rawVideos.map(v => mapVideoToResponse(v, apiBaseUrl)),
      apiBaseUrl
    );
    const mappedVideos = await attachWatchStateToVideos(pool, viewer, withAlbums);

    res.json({
      page,
      limit,
      total,
      hasMore: (offset + videosRes.rows.length) < total,
      videos: mappedVideos,
      suggestions: suggestions.map(v => mapVideoToResponse(v, apiBaseUrl))
    });
  } catch (err) {
    console.error("DB Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

/* =====================
   COMMUNITY VIDEOS ENDPOINT
   Exclusively returns contents posted by web creators (and no one else)
===================== */
app.get("/api/community/videos", async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.max(1, Math.min(50, Number(req.query.limit || 12)));
    const offset = (page - 1) * limit;
    const q = req.query.q ? String(req.query.q).trim() : "";
    const apiBaseUrl = process.env.API_BASE_URL;

    let searchJoin = "";
    let searchClause = "";
    let queryValues = [limit, offset];
    let countValues = [];
    if (q) {
      searchJoin = "LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id";
      searchClause = "AND (v.caption ILIKE $3 OR COALESCE(au_id.username, au_tg.username) ILIKE $3 OR COALESCE(au_id.display_name, au_tg.display_name) ILIKE $3)";
      queryValues = [limit, offset, `%${q}%`];
      countValues = [`%${q}%`];
    }
    const negSql = buildNegativeFeedbackClause(viewer, queryValues, "v");

    const query = `
      WITH DistinctCommunity AS (
        SELECT
          v.id,
          v.created_at,
          ROW_NUMBER() OVER(
            PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
            ORDER BY v.created_at ASC
          ) as rn,
          COUNT(*) OVER(
            PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
          ) as group_count
        FROM videos v
        ${searchJoin}
        WHERE ${IS_COMMUNITY_SQL}
        ${searchClause}
        ${negSql}
      ),
      PagedCommunity AS (
        SELECT id, group_count
        FROM DistinctCommunity
        WHERE rn = 1
        ORDER BY created_at DESC
        LIMIT $1 OFFSET $2
      )
      SELECT v.*,
        p.group_count,
        COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Creator') as uploader_name,
        COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
        COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
        COALESCE(au_id.is_verified, au_tg.is_verified, true) as is_verified,
        COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
      FROM PagedCommunity p
      JOIN videos v ON v.id = p.id
      LEFT JOIN users u ON v.uploader_id = u.user_id
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
      ORDER BY v.created_at DESC
    `;

    const cacheKey = `count:community:${q || "all"}`;
    const cachedCount = countCache.get(cacheKey);
    let countPromise;
    if (cachedCount && (Date.now() - cachedCount.timestamp < COUNT_CACHE_TTL)) {
      countPromise = Promise.resolve(cachedCount.total);
    } else {
      const countQuery = q
        ? `SELECT COUNT(DISTINCT CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END)
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE ${IS_COMMUNITY_SQL}
           AND (v.caption ILIKE $1 OR COALESCE(au_id.username, au_tg.username) ILIKE $1 OR COALESCE(au_id.display_name, au_tg.display_name) ILIKE $1)`
        : `SELECT COUNT(DISTINCT CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END)
           FROM videos v
           WHERE ${IS_COMMUNITY_SQL}`;
      countPromise = pool.query(countQuery, countValues).then(r => {
        const total = Number(r.rows[0]?.count || 0);
        countCache.set(cacheKey, { total, timestamp: Date.now() });
        return total;
      }).catch(() => 0);
    }

    const [videosRes, total] = await Promise.all([
      pool.query(query, queryValues),
      countPromise
    ]);

    let videos = videosRes.rows.map(v => mapVideoToResponse(v, apiBaseUrl));
    if (!q && videos.length > 2) {
      videos = interleaveByAuthor(videos, 2);
    }
    videos = await attachAlbumSiblingsToVideos(videos, apiBaseUrl);
    videos = await attachWatchStateToVideos(pool, viewer, videos);
    const hasMore = offset + videosRes.rows.length < total;

    return res.json({
      success: true,
      page,
      limit,
      total,
      hasMore,
      videos
    });
  } catch (err) {
    console.error("[COMMUNITY VIDEOS ERROR]", err);
    return res.status(500).json({ error: "Failed to fetch community videos" });
  }
});

/* =====================
   Fetch Album Contents via Lazy Load
===================== */
app.get("/api/group", async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    
    const { media_group_id } = req.query;
    if (!media_group_id || media_group_id === 'none') return res.status(400).json({error: "Invalid group"});
    
    const query = `
      SELECT v.*, 
        COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
        COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
        COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
        COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) as is_verified,
        COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
      FROM videos v 
      LEFT JOIN users u ON v.uploader_id = u.user_id 
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
      WHERE v.media_group_id = $1 
        AND ${VIDEO_SAFE_SQL}
      ORDER BY v.created_at ASC, v.id ASC
    `;
    const { rows } = await pool.query(query, [media_group_id]);
    const apiBaseUrl = process.env.API_BASE_URL;
    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const mapped = rows.map(v => ({ 
      ...mapVideoToResponse(v, apiBaseUrl), 
      is_group: false,
      group_count: 1
    }));
    const enriched = viewer?.userId
      ? await attachWatchStateToVideos(pool, viewer, mapped)
      : mapped;
    
    res.json(enriched);
  } catch (err) {
    console.error("Group fetch error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

/* =====================
   SEARCH ENDPOINT 
===================== */
const searchSchema = z.object({
  q: z.string().trim().max(100, "Search query is too long").optional().default(""), 
  page: z.coerce.number().int().positive().default(1), 
  limit: z.coerce.number().int().positive().max(50).default(12), 
  type: z.enum(["all", "videos", "creators"]).optional().default("all"),
});

app.get("/api/search", async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  
  const parsed = searchSchema.safeParse(req.query);
  
  if (!parsed.success) {
    const errorMessage = parsed.error?.issues?.[0]?.message || "Invalid search parameters";
    return res.status(400).json({ error: errorMessage });
  }

  const { q, page, limit, type } = parsed.data;

  try {
    const apiBaseUrl = process.env.API_BASE_URL; 
    const offset = (page - 1) * limit;

    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const currentUserId = viewer.userId || null;

    const cleanQ = q.replace(/^@/, "").trim();
    const searchParam = `%${cleanQ}%`;
    const tokens = cleanQ.split(/\s+/).filter(w => w.length > 0);

    let formattedCreators = [];
    let formattedVideos = [];
    let hasMore = false;

    // 1. Search Creators if type is 'all' (page 1) or 'creators'
    const shouldSearchCreators = (type === "creators" || (type === "all" && page === 1)) && cleanQ.length > 0;
    
    if (shouldSearchCreators) {
      const creatorLimit = type === "creators" ? limit : 8;
      const creatorOffset = type === "creators" ? offset : 0;

      const creatorParams = [currentUserId, searchParam, cleanQ];
      const creatorTokenConditions = [];

      tokens.forEach(tok => {
        creatorParams.push(`%${tok}%`);
        const idx = creatorParams.length;
        creatorTokenConditions.push(`CONCAT_WS(' ', u.username, u.display_name, u.creator_category, u.creator_bio) ILIKE $${idx}`);
      });

      const creatorMatchCondition = creatorTokenConditions.length > 0
        ? `(${creatorTokenConditions.join(" AND ")})`
        : `CONCAT_WS(' ', u.username, u.display_name, u.creator_category, u.creator_bio) ILIKE $2`;

      const cLimitIdx = creatorParams.length + 1;
      const cOffsetIdx = creatorParams.length + 2;
      creatorParams.push(creatorLimit, creatorOffset);

      const creatorQuery = `
        SELECT u.id, u.username, u.display_name, 
               CASE 
                 WHEN u.avatar_url IS NOT NULL AND u.avatar_url != '' AND u.avatar_url NOT LIKE '%default-avatar%' THEN u.avatar_url 
                 ELSE '/api/avatar?user_id=' || COALESCE(u.telegram_user_id, u.id) 
               END as avatar_url, 
               u.banner_url, u.creator_category, 
               u.creator_bio, u.is_verified, u.is_creator, u.is_managed, COALESCE(u.is_userbot, FALSE) as is_userbot, u.role,
               u.subscription_price, u.telegram_user_id,
               COALESCE(followers.cnt, 0)::INT as followers_count,
               COALESCE(v_count.cnt, 0)::INT as video_count,
               CASE 
                 WHEN $1::INTEGER IS NOT NULL AND my_follow.id IS NOT NULL THEN TRUE 
                 ELSE FALSE 
               END as is_following
        FROM app_users u
        LEFT JOIN (
          SELECT creator_id, COUNT(*) as cnt 
          FROM creator_follows 
          GROUP BY creator_id
        ) followers ON (followers.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND followers.creator_id = u.telegram_user_id))
        LEFT JOIN (
          SELECT uploader_id, COUNT(*) as cnt
          FROM videos
          GROUP BY uploader_id
        ) v_count ON (v_count.uploader_id = u.id OR (u.telegram_user_id IS NOT NULL AND v_count.uploader_id = u.telegram_user_id))
        LEFT JOIN creator_follows my_follow ON (
          my_follow.follower_id = $1::INTEGER AND 
          (my_follow.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND my_follow.creator_id = u.telegram_user_id))
        )
        WHERE COALESCE(u.is_banned, FALSE) = FALSE
          AND NULLIF(TRIM(u.username), '') IS NOT NULL
          AND (${creatorMatchCondition})
        ORDER BY 
          CASE WHEN LOWER(u.username) = LOWER($3) THEN 1
               WHEN LOWER(u.username) LIKE LOWER($3) || '%' THEN 2
               WHEN LOWER(COALESCE(u.display_name, '')) = LOWER($3) THEN 3
               WHEN CONCAT_WS(' ', u.username, u.display_name) ILIKE $2 THEN 4
               ELSE 5
          END,
          CASE WHEN (
            u.is_creator = TRUE 
            OR u.is_managed = TRUE 
            OR COALESCE(u.subscription_price, 0) > 0 
            OR u.role = 'creator'
          ) THEN 0 ELSE 1 END,
          followers_count DESC, video_count DESC, u.id DESC
        LIMIT $${cLimitIdx} OFFSET $${cOffsetIdx}
      `;

      const creatorRes = await pool.query(creatorQuery, creatorParams);

      formattedCreators = creatorRes.rows.map(c => {
        const isUserbot = Boolean(c.is_userbot);
        const isCreatorAccount = !isUserbot && Boolean(
          c.is_creator ||
          c.is_managed ||
          c.role === "creator" ||
          Number(c.subscription_price || 0) > 0
        );
        return {
          id: c.id,
          username: c.username,
          display_name: c.display_name || c.username,
          avatar_url: c.avatar_url && c.avatar_url.startsWith("/api/avatar") && apiBaseUrl 
            ? `${apiBaseUrl}${c.avatar_url}` 
            : (c.avatar_url || "/assets/default-avatar.png"),
          banner_url: c.banner_url || "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80",
          creator_category: isCreatorAccount ? (c.creator_category || "Model & Creator") : "Community Member",
          creator_bio: c.creator_bio || "",
          is_creator: isCreatorAccount,
          is_userbot: isUserbot,
          is_verified: Boolean(c.is_verified),
          subscription_price: Number(c.subscription_price || 0),
          telegram_user_id: c.telegram_user_id,
          followers_count: Number(c.followers_count || 0),
          video_count: Number(c.video_count || 0),
          is_following: Boolean(c.is_following)
        };
      });
    }

    // 2. Search Videos if type is 'all' or 'videos'
    if (type === "all" || type === "videos") {
      const isCommunity = req.query.community === "true" || req.query.category === "community";
      const communityCondition = isCommunity 
        ? `(v.is_community = TRUE AND ${VIDEO_SAFE_SQL})` 
        : `(${VIDEO_SAFE_SQL})`;

      const videoParams = [searchParam]; // $1 = '%cleanQ%'
      const videoTokenConditions = [];

      tokens.forEach(tok => {
        videoParams.push(`%${tok}%`);
        const idx = videoParams.length;
        videoTokenConditions.push(`CONCAT_WS(' ', v.caption, v.search_phrase, v.seo_description, v.category, COALESCE(au_id.username, au_tg.username), COALESCE(au_id.display_name, au_tg.display_name), u.username) ILIKE $${idx}`);
      });

      const videoMatchCondition = videoTokenConditions.length > 0
        ? `(${videoTokenConditions.join(" AND ")})`
        : `CONCAT_WS(' ', v.caption, v.search_phrase, v.seo_description, v.category, COALESCE(au_id.username, au_tg.username), COALESCE(au_id.display_name, au_tg.display_name), u.username) ILIKE $1`;

      const negSql = buildNegativeFeedbackClause(viewer, videoParams, "v");
      const vLimitIdx = videoParams.length + 1;
      const vOffsetIdx = videoParams.length + 2;
      videoParams.push(limit, offset);

      const searchQuery = `
        WITH MatchedVideos AS (
          SELECT
            v.id,
            CASE 
              WHEN v.caption ILIKE $1 THEN 1
              WHEN v.search_phrase ILIKE $1 THEN 2
              WHEN CONCAT_WS(' ', v.caption, v.search_phrase) ILIKE $1 THEN 3
              ELSE 4
            END AS rank_score,
            v.views,
            v.created_at,
            ROW_NUMBER() OVER(
              PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
              ORDER BY v.created_at ASC, v.id ASC
            ) AS rn,
            COUNT(*) OVER(
              PARTITION BY CASE WHEN v.media_group_id IS NOT NULL AND v.media_group_id != 'none' THEN v.media_group_id ELSE v.message_id END
            ) AS group_count
          FROM videos v 
          LEFT JOIN users u ON v.uploader_id = u.user_id 
          LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
          LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
          WHERE ${communityCondition}
            AND (${videoMatchCondition})
            ${negSql}
        ),
        PagedSearch AS (
          SELECT id, group_count, rank_score, views, created_at
          FROM MatchedVideos
          WHERE rn = 1
          ORDER BY rank_score ASC, views DESC, created_at DESC
          LIMIT $${vLimitIdx} OFFSET $${vOffsetIdx}
        )
        SELECT v.*,
          p.group_count,
          COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
          COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
          COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
          COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) as is_verified,
          COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
        FROM PagedSearch p
        JOIN videos v ON v.id = p.id
        LEFT JOIN users u ON v.uploader_id = u.user_id 
        LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
        LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
        ORDER BY p.rank_score ASC, p.views DESC, p.created_at DESC
      `;
      
      const { rows } = await pool.query(searchQuery, videoParams);
      const searchWithAlbums = await attachAlbumSiblingsToVideos(
        rows.map(v => mapVideoToResponse(v, apiBaseUrl)),
        apiBaseUrl
      );
      formattedVideos = await attachWatchStateToVideos(pool, viewer, searchWithAlbums);
    }

    if (type === "creators") {
      hasMore = formattedCreators.length === limit;
    } else {
      hasMore = formattedVideos.length === limit;
    }

    if (page === 1 && cleanQ.length >= 2) {
      const totalResultsCount = formattedCreators.length + formattedVideos.length;
      recordSearchQuery(pool, viewer, cleanQ, {
        resultsCount: totalResultsCount,
        searchType: type,
      });
      recordServerBehaviorEvent(pool, {
        req,
        userId: currentUserId,
        viewerId: viewer.viewerId,
        eventType: "search_execute",
        targetType: "search",
        targetId: cleanQ,
        category: type,
        metadata: {
          query: cleanQ,
          results_count: totalResultsCount,
          creators_count: formattedCreators.length,
          videos_count: formattedVideos.length,
          page
        }
      });
    }

    res.json({ 
      creators: formattedCreators,
      videos: formattedVideos,
      hasMore,
      type
    });
  } catch (error) {
    console.error("Search API Error:", error.message);
    res.status(500).json({ error: "Search failed" });
  }
});

/* =====================
   Video Details Helper
===================== */
app.get("/api/video/details", async (req, res) => {
  try {
    const { message_id } = req.query;
    if (!message_id) return res.status(400).json({ error: "Missing message_id" });

    const result = await pool.query(`
      SELECT v.chat_id, v.message_id, v.media_group_id, v.caption, v.views, v.uploader_id, v.category, v.cloudflare_id,
             COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') as uploader_name,
             COALESCE(au_id.username, au_tg.username, u.username, 'creator') as uploader_handle,
             COALESCE(au_id.avatar_url, au_tg.avatar_url, '') as avatar_url,
             COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) as is_verified,
             COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) as subscription_price
      FROM videos v 
      LEFT JOIN users u ON v.uploader_id = u.user_id 
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
      WHERE v.message_id = $1 LIMIT 1
    `, [message_id]);

    if (!result.rows.length) return res.status(404).json({ error: "Video not found" });

    const row = result.rows[0];
    const viewer = resolveViewerIdentity(req, JWT_SECRET);
    const detailPayload = {
      ...row,
      is_premium: String(row.category || "").toLowerCase().trim() === "premium",
      thumbnail_url: getDirectThumbnailUrl(row, process.env.API_BASE_URL || "https://naijahomemade.com"),
    };
    const [enriched] = viewer?.userId
      ? await attachWatchStateToVideos(pool, viewer, [detailPayload])
      : [detailPayload];
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: "Server error" });
  }
});

/* =======================================================
   INTERACTION SUITE (LIKES, COMMENTS, SAVES)
======================================================= */
app.get("/api/interactions/state/:message_id", authenticateToken, async (req, res) => {
  try {
    const { message_id } = req.params;
    const user_id = req.user.id;
    
    const [likeRes, saveRes, repostRes] = await Promise.all([
      pool.query("SELECT 1 FROM likes WHERE user_id=$1 AND message_id=$2", [user_id, message_id]),
      pool.query("SELECT 1 FROM saves WHERE user_id=$1 AND message_id=$2", [user_id, message_id]),
      pool.query("SELECT 1 FROM reposts WHERE user_id=$1 AND message_id=$2", [user_id, message_id]).catch(() => ({ rows: [] }))
    ]);
    
    let isFollowing = false;
    let isSubscribed = false;
    const videoRes = await pool.query("SELECT uploader_id FROM videos WHERE message_id = $1 LIMIT 1", [message_id]);
    if (videoRes.rows.length > 0 && videoRes.rows[0].uploader_id) {
      const uploaderId = String(videoRes.rows[0].uploader_id).trim();
      const [followRes, subRes] = await Promise.all([
        pool.query(
          `SELECT 1 FROM creator_follows cf
           WHERE cf.follower_id = $1 
             AND (
               cf.creator_id::text = $2 
               OR cf.creator_id IN (SELECT id FROM app_users WHERE telegram_user_id::text = $2 OR id::text = $2)
               OR cf.creator_id IN (SELECT telegram_user_id FROM app_users WHERE id::text = $2 OR telegram_user_id::text = $2)
             )
           LIMIT 1`,
          [user_id, uploaderId]
        ),
        pool.query(
          `SELECT 1 FROM creator_subscriptions cs
           WHERE cs.subscriber_id = $1 
             AND (
               cs.creator_id::text = $2 
               OR cs.creator_id IN (SELECT id FROM app_users WHERE telegram_user_id::text = $2 OR id::text = $2)
               OR cs.creator_id IN (SELECT telegram_user_id FROM app_users WHERE id::text = $2 OR telegram_user_id::text = $2)
             )
             AND cs.status = 'active'
             AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
           LIMIT 1`,
          [user_id, uploaderId]
        )
      ]);
      isFollowing = followRes.rows.length > 0;
      isSubscribed = subRes.rows.length > 0;
    }

    res.json({
      isLiked: likeRes.rows.length > 0,
      isSaved: saveRes.rows.length > 0,
      isReposted: repostRes.rows.length > 0,
      isFollowing: isFollowing,
      isSubscribed: isSubscribed
    });
  } catch (err) {
    res.status(500).json({ error: "State fetch failed" });
  }
});

app.get("/api/interactions/liked", authenticateToken, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const user_id = req.user.id;
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 12);
    const offset = (page - 1) * limit;
    const apiBaseUrl = process.env.API_BASE_URL;

    const countRes = await pool.query("SELECT COUNT(*) FROM likes WHERE user_id = $1", [user_id]);
    const total = Number(countRes.rows[0]?.count || 0);

    const query = `
      SELECT v.*, 
        COALESCE(au.display_name, au.username, u.username, 'Member') as uploader_name,
        COALESCE(au.username, u.username, 'creator') as uploader_handle,
        COALESCE(au.avatar_url, '') as avatar_url
      FROM likes l
      JOIN videos v ON l.message_id = v.message_id
      LEFT JOIN users u ON v.uploader_id = u.user_id
      LEFT JOIN app_users au ON (v.uploader_id = au.id OR v.uploader_id = au.telegram_user_id)
      WHERE l.user_id = $1
      ORDER BY l.created_at DESC
      LIMIT $2 OFFSET $3
    `;

    const { rows } = await pool.query(query, [user_id, limit, offset]);
    res.json({
      page,
      limit,
      total,
      videos: rows.map(v => mapVideoToResponse(v, apiBaseUrl))
    });
  } catch (err) {
    console.error("Liked videos error:", err);
    res.status(500).json({ error: "Failed to fetch liked videos" });
  }
});

app.get("/api/interactions/saved", authenticateToken, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const user_id = req.user.id;
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 12);
    const offset = (page - 1) * limit;
    const apiBaseUrl = process.env.API_BASE_URL;

    const countRes = await pool.query("SELECT COUNT(*) FROM saves WHERE user_id = $1", [user_id]);
    const total = Number(countRes.rows[0]?.count || 0);

    const query = `
      SELECT v.*, 
        COALESCE(au.display_name, au.username, u.username, 'Member') as uploader_name,
        COALESCE(au.username, u.username, 'creator') as uploader_handle,
        COALESCE(au.avatar_url, '') as avatar_url,
        COALESCE(au.subscription_price, 0) as subscription_price
      FROM saves s
      JOIN videos v ON s.message_id = v.message_id
      LEFT JOIN users u ON v.uploader_id = u.user_id
      LEFT JOIN app_users au ON (v.uploader_id = au.id OR v.uploader_id = au.telegram_user_id)
      WHERE s.user_id = $1
      ORDER BY s.created_at DESC
      LIMIT $2 OFFSET $3
    `;

    const { rows } = await pool.query(query, [user_id, limit, offset]);
    res.json({
      page,
      limit,
      total,
      videos: rows.map(v => mapVideoToResponse(v, apiBaseUrl))
    });
  } catch (err) {
    console.error("Saved videos error:", err);
    res.status(500).json({ error: "Failed to fetch saved videos" });
  }
});

app.get("/api/interactions/reposts", authenticateToken, async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    const user_id = req.user.id;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.max(1, Math.min(50, Number(req.query.limit || 12)));
    const offset = (page - 1) * limit;
    const apiBaseUrl = process.env.API_BASE_URL;

    const [countRes, actorRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)
         FROM reposts r
         JOIN videos v ON r.message_id = v.message_id
         WHERE r.user_id = $1
           AND LOWER(COALESCE(v.category, '')) != 'premium'
           AND ${VIDEO_SAFE_SQL}`,
        [user_id]
      ),
      pool.query(
        "SELECT id, username, COALESCE(display_name, username) AS display_name, COALESCE(is_verified, FALSE) AS is_verified FROM app_users WHERE id = $1 LIMIT 1",
        [user_id]
      )
    ]);

    const total = Number(countRes.rows[0]?.count || 0);
    const actor = actorRes.rows[0] || {
      id: user_id,
      username: req.user.username || "user",
      display_name: req.user.username || "You",
      is_verified: false
    };

    const query = `
      SELECT v.*,
        r.created_at AS reposted_at,
        COALESCE(au_id.display_name, au_tg.display_name, au_id.username, au_tg.username, u.username, 'Member') AS uploader_name,
        COALESCE(au_id.username, au_tg.username, u.username, 'creator') AS uploader_handle,
        COALESCE(au_id.avatar_url, au_tg.avatar_url, '') AS avatar_url,
        COALESCE(au_id.is_verified, au_tg.is_verified, TRUE) AS is_verified,
        COALESCE(au_id.subscription_price, au_tg.subscription_price, 0) AS subscription_price
      FROM reposts r
      JOIN videos v ON r.message_id = v.message_id
      LEFT JOIN users u ON v.uploader_id = u.user_id
      LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
      LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
      WHERE r.user_id = $1
        AND LOWER(COALESCE(v.category, '')) != 'premium'
        AND ${VIDEO_SAFE_SQL}
      ORDER BY r.created_at DESC
      LIMIT $2 OFFSET $3
    `;

    const { rows } = await pool.query(query, [user_id, limit, offset]);
    const albumGroupIds = [...new Set(
      rows
        .filter((row) => row.media_group_id && row.media_group_id !== "none")
        .map((row) => String(row.media_group_id))
    )];
    if (albumGroupIds.length > 0) {
      const gcRes = await pool.query(
        `SELECT media_group_id, COUNT(*)::int AS cnt
         FROM videos
         WHERE media_group_id = ANY($1::TEXT[])
           AND (status = 'ready' OR status IS NULL)
           AND (status != 'flagged' AND status != 'deleted')
         GROUP BY media_group_id`,
        [albumGroupIds]
      );
      const gcMap = new Map(gcRes.rows.map((row) => [String(row.media_group_id), Number(row.cnt || 1)]));
      rows.forEach((row) => {
        if (row.media_group_id && gcMap.has(String(row.media_group_id))) {
          row.group_count = gcMap.get(String(row.media_group_id));
        }
      });
    }

    const reposterInfo = {
      id: Number(actor.id),
      username: actor.username,
      display_name: actor.display_name,
      is_verified: Boolean(actor.is_verified)
    };

    const mapped = rows.map((row) => ({
      ...mapVideoToResponse(row, apiBaseUrl),
      is_reposted: true,
      reposted_at: row.reposted_at,
      reposted_by: reposterInfo
    }));

    const enriched = await attachWatchStateToVideos(pool, { userId: user_id }, mapped);
    res.json({ page, limit, total, hasMore: offset + enriched.length < total, videos: enriched });
  } catch (err) {
    console.error("Reposted videos error:", err);
    res.status(500).json({ error: "Failed to fetch reposted videos" });
  }
});

app.post("/api/interactions/repost", authenticateToken, requireEmailVerified, async (req, res) => {
  try {
    const message_id = String(req.body?.message_id || "").trim();
    const user_id = req.user.id;
    if (!message_id) {
      return res.status(400).json({ error: "Missing message_id" });
    }

    const vidRes = await pool.query(
      `SELECT message_id, category, caption, COALESCE(reposts_count, 0) AS reposts_count
       FROM videos
       WHERE message_id = $1
         AND (status = 'ready' OR status IS NULL)
         AND (status != 'flagged' AND status != 'deleted')
       LIMIT 1`,
      [message_id]
    );
    if (vidRes.rows.length === 0) {
      return res.status(404).json({ error: "Post not found" });
    }
    const videoRow = vidRes.rows[0];
    if (String(videoRow.category || "").toLowerCase().trim() === "premium") {
      return res.status(403).json({ error: "VIP Exclusive content cannot be reposted publicly" });
    }

    const delRes = await pool.query(
      "DELETE FROM reposts WHERE user_id = $1 AND message_id = $2 RETURNING id",
      [user_id, message_id]
    );

    if (delRes.rows.length > 0) {
      const upd = await pool.query(
        "UPDATE videos SET reposts_count = GREATEST(COALESCE(reposts_count, 0) - 1, 0) WHERE message_id = $1 RETURNING COALESCE(reposts_count, 0) AS reposts_count",
        [message_id]
      );
      invalidateForYouCacheForViewer({ userId: user_id });
      recordServerBehaviorEvent(pool, {
        req,
        userId: user_id,
        eventType: "unrepost",
        targetType: "video",
        targetId: message_id,
        category: videoRow.category || null
      });
      return res.json({
        reposted: false,
        reposts_count: Number(upd.rows[0]?.reposts_count || 0)
      });
    }

    const insRes = await pool.query(
      "INSERT INTO reposts (user_id, message_id) VALUES ($1, $2) ON CONFLICT (user_id, message_id) DO NOTHING RETURNING id",
      [user_id, message_id]
    );

    let nextCount = Number(videoRow.reposts_count || 0);
    if (insRes.rows.length > 0) {
      const upd = await pool.query(
        "UPDATE videos SET reposts_count = COALESCE(reposts_count, 0) + 1 WHERE message_id = $1 RETURNING COALESCE(reposts_count, 0) AS reposts_count",
        [message_id]
      );
      nextCount = Number(upd.rows[0]?.reposts_count || nextCount + 1);

      Promise.all([
        pool.query("SELECT username, COALESCE(display_name, username) AS display_name FROM app_users WHERE id = $1 LIMIT 1", [user_id]),
        pool.query(
          `SELECT COALESCE(au_id.id, au_tg.id) AS owner_id, v.caption
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE v.message_id = $1 AND COALESCE(au_id.id, au_tg.id) IS NOT NULL
           LIMIT 1`,
          [message_id]
        )
      ]).then(([actorRes, ownerRes]) => {
        const ownerId = ownerRes.rows[0]?.owner_id;
        if (!ownerId || Number(ownerId) === Number(user_id)) return;
        const actorName = actorRes.rows[0]?.display_name || actorRes.rows[0]?.username || "Someone";
        const actorHandle = actorRes.rows[0]?.username || null;
        createNotification(pool, {
          userId: ownerId,
          actorId: user_id,
          type: "repost",
          title: `${actorName} reposted your post`,
          body: ownerRes.rows[0]?.caption ? String(ownerRes.rows[0].caption).slice(0, 120) : "",
          entityId: message_id,
          creatorUsername: actorHandle
        });
      }).catch(() => {});
    }

    invalidateForYouCacheForViewer({ userId: user_id });
    recordServerBehaviorEvent(pool, {
      req,
      userId: user_id,
      eventType: "repost",
      targetType: "video",
      targetId: message_id,
      category: videoRow.category || null
    });
    return res.json({
      reposted: true,
      reposts_count: nextCount
    });
  } catch (err) {
    console.error("Repost toggle error:", err);
    return res.status(500).json({ error: "Repost toggle failed" });
  }
});

app.post("/api/interactions/like", authenticateToken, requireEmailVerified, async (req, res) => {
  try {
    const { message_id } = req.body;
    const user_id = req.user.id; 

    const existing = await pool.query("SELECT id FROM likes WHERE user_id=$1 AND message_id=$2", [user_id, message_id]);
    if (existing.rows.length > 0) {
      await pool.query("DELETE FROM likes WHERE id=$1", [existing.rows[0].id]);
      await pool.query("UPDATE videos SET likes_count = GREATEST(likes_count - 1, 0) WHERE message_id=$1", [message_id]);
      invalidateForYouCacheForViewer({ userId: user_id });
      recordServerBehaviorEvent(pool, { req, userId: user_id, eventType: "unlike", targetType: "video", targetId: message_id });
      res.json({ liked: false });
    } else {
      await pool.query("INSERT INTO likes (user_id, message_id) VALUES ($1, $2)", [user_id, message_id]);
      await pool.query("UPDATE videos SET likes_count = likes_count + 1 WHERE message_id=$1", [message_id]);
      invalidateForYouCacheForViewer({ userId: user_id });
      recordServerBehaviorEvent(pool, { req, userId: user_id, eventType: "like", targetType: "video", targetId: message_id });
      res.json({ liked: true });

      Promise.all([
        pool.query("SELECT username, COALESCE(display_name, username) AS display_name FROM app_users WHERE id=$1 LIMIT 1", [user_id]),
        pool.query(
          `SELECT COALESCE(au_id.id, au_tg.id) AS owner_id, v.chat_id, v.caption
           FROM videos v
           LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
           LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
           WHERE v.message_id = $1 AND COALESCE(au_id.id, au_tg.id) IS NOT NULL LIMIT 1`,
          [message_id]
        )
      ]).then(([actorRes, ownerRes]) => {
        const ownerId = ownerRes.rows[0]?.owner_id;
        if (!ownerId || ownerId === user_id) return;
        const actorName = actorRes.rows[0]?.display_name || actorRes.rows[0]?.username || "Someone";
        const actorHandle = actorRes.rows[0]?.username || null;
        createNotification(pool, {
          userId: ownerId,
          actorId: user_id,
          type: "like",
          title: `${actorName} liked your post`,
          body: ownerRes.rows[0]?.caption ? String(ownerRes.rows[0].caption).slice(0, 120) : "",
          entityId: message_id,
          creatorUsername: actorHandle
        });
      }).catch(() => {});
    }
  } catch (err) {
    res.status(500).json({ error: "Like toggle failed" });
  }
});

app.post("/api/interactions/save", authenticateToken, requireEmailVerified, async (req, res) => {
  try {
    const { message_id } = req.body;
    const user_id = req.user.id; 

    const existing = await pool.query("SELECT id FROM saves WHERE user_id=$1 AND message_id=$2", [user_id, message_id]);
    if (existing.rows.length > 0) {
      await pool.query("DELETE FROM saves WHERE id=$1", [existing.rows[0].id]);
      await pool.query("UPDATE videos SET saves_count = GREATEST(saves_count - 1, 0) WHERE message_id=$1", [message_id]);
      invalidateForYouCacheForViewer({ userId: user_id });
      recordServerBehaviorEvent(pool, { req, userId: user_id, eventType: "unsave", targetType: "video", targetId: message_id });
      res.json({ saved: false });
    } else {
      await pool.query("INSERT INTO saves (user_id, message_id) VALUES ($1, $2)", [user_id, message_id]);
      await pool.query("UPDATE videos SET saves_count = saves_count + 1 WHERE message_id=$1", [message_id]);
      invalidateForYouCacheForViewer({ userId: user_id });
      recordServerBehaviorEvent(pool, { req, userId: user_id, eventType: "save", targetType: "video", targetId: message_id });
      res.json({ saved: true });
    }
  } catch (err) {
    res.status(500).json({ error: "Save toggle failed" });
  }
});

app.post("/api/interactions/share", shareLimiter, async (req, res) => {
  try {
    const { message_id, target_type, target_id, channel } = req.body || {};
    const resolvedTargetId = target_id || message_id;
    if (!resolvedTargetId) return res.status(400).json({ error: "Missing share target" });
    if (message_id) {
      await pool.query("UPDATE videos SET shares_count = shares_count + 1 WHERE message_id=$1", [message_id]);
    }
    recordServerBehaviorEvent(pool, {
      req,
      eventType: "share",
      targetType: target_type || (message_id ? "video" : "content"),
      targetId: String(resolvedTargetId),
      category: channel || "native",
      metadata: { channel: channel || "native", message_id: message_id || null }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Share logging failed" });
  }
});

const commentUploadDir = fs.existsSync("/var/tmp") ? "/var/tmp/comment_uploads" : "/tmp/comment_uploads";
try { fs.mkdirSync(commentUploadDir, { recursive: true }); } catch (_) {}
const uploadCommentImage = multer({
  dest: commentUploadDir,
  limits: { fileSize: 15 * 1024 * 1024 }
});

app.post("/api/comments/upload-media", authenticateToken, commentLimiter, requireEmailVerified, uploadCommentImage.single("file"), async (req, res) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: "No image file provided" });
  }
  try {
    const uploaded = await uploadImageToR2(file.path, "comment_media", file.originalname || "photo.jpg");
    return res.json({
      success: true,
      media_url: uploaded.staticUrl,
      media_type: "image"
    });
  } catch (err) {
    console.error("[COMMENT UPLOAD MEDIA ERROR]", err.message);
    return res.status(400).json({ error: err.message || "Failed to upload image" });
  } finally {
    if (file?.path && fs.existsSync(file.path)) {
      try { fs.unlinkSync(file.path); } catch (_) {}
    }
  }
});

app.post("/api/comments", authenticateToken, commentLimiter, requireEmailVerified, async (req, res) => {
  try {
    const { message_id, content, parent_id, media_url, media_type } = req.body;
    const user_id = req.user.id;

    let cleanContent = typeof content === "string" ? content.trim() : "";
    if (cleanContent.length > 1000) {
      return res.status(400).json({ error: "Comment must be under 1,000 characters." });
    }

    const allowedCommentMedia = new Set(["image", "sticker"]);
    const rawMediaType = typeof media_type === "string" ? media_type.trim().toLowerCase() : null;
    const mediaType = rawMediaType && allowedCommentMedia.has(rawMediaType) ? rawMediaType : null;
    const mediaUrl = mediaType === "image" && typeof media_url === "string" && media_url.trim()
      ? media_url.trim().slice(0, 1000)
      : null;

    if (!cleanContent && !mediaUrl && mediaType !== "sticker") {
      return res.status(400).json({ error: "Comment cannot be empty" });
    }

    let parentIdVal = parent_id ? parseInt(parent_id, 10) : null;

    // If no parent_id was explicitly provided, infer parent_id from leading @mention
    if (!parentIdVal && cleanContent.startsWith("@")) {
      const match = cleanContent.match(/^@([a-zA-Z0-9_]+)\s*/);
      if (match) {
        const targetUsername = match[1];
        const parentLookup = await pool.query(`
          SELECT c.id FROM comments c 
          JOIN app_users u ON c.user_id = u.id 
          WHERE c.message_id = $1 AND LOWER(u.username) = LOWER($2) AND c.parent_id IS NULL
          ORDER BY c.created_at DESC LIMIT 1
        `, [message_id, targetUsername]);
        if (parentLookup.rows.length > 0) {
          parentIdVal = parentLookup.rows[0].id;
        }
      }
    }

    // Since replies are nested under their parent comment, strip leading @mention from reply content
    if (parentIdVal && cleanContent.startsWith("@")) {
      cleanContent = cleanContent.replace(/^@\w+\s*/, "").trim();
    }

    if (!cleanContent && !mediaUrl && mediaType !== "sticker") {
      return res.status(400).json({ error: "Comment cannot be empty" });
    }

    const result = await pool.query(
      "INSERT INTO comments (user_id, message_id, content, parent_id, media_url, media_type) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
      [user_id, message_id, cleanContent, parentIdVal, mediaUrl, mediaType]
    );
    await pool.query("UPDATE videos SET comments_count = comments_count + 1 WHERE message_id=$1", [message_id]);
    
    const user = await pool.query("SELECT username, COALESCE(display_name, username) AS display_name, avatar_url, COALESCE(is_verified, FALSE) AS is_verified FROM app_users WHERE id=$1", [user_id]);
    
    res.json({ success: true, comment: { ...result.rows[0], ...user.rows[0], user_liked: false, user_disliked: false, likes_count: 0 } });

    recordServerBehaviorEvent(pool, {
      req,
      userId: user_id,
      eventType: "comment_create",
      targetType: "video",
      targetId: String(message_id),
      metadata: {
        comment_id: result.rows[0]?.id || null,
        is_reply: Boolean(parentIdVal),
        has_media: Boolean(mediaUrl || mediaType)
      }
    });

    const actorName = user.rows[0]?.display_name || user.rows[0]?.username || "Someone";
    const actorHandle = user.rows[0]?.username || null;
    const notifBody = cleanContent ? cleanContent.slice(0, 140) : (mediaType === "image" ? "Sent a photo" : "");
    if (parentIdVal) {
      pool.query("SELECT user_id FROM comments WHERE id = $1 LIMIT 1", [parentIdVal])
        .then((pRes) => {
          const parentOwner = pRes.rows[0]?.user_id;
          if (parentOwner && parentOwner !== user_id) {
            createNotification(pool, {
              userId: parentOwner,
              actorId: user_id,
              type: "comment_reply",
              title: `${actorName} replied to your comment`,
              body: notifBody,
              entityId: message_id,
              creatorUsername: actorHandle
            });
          }
        }).catch(() => {});
    } else {
      pool.query(
        `SELECT COALESCE(au_id.id, au_tg.id) AS owner_id
         FROM videos v
         LEFT JOIN app_users au_id ON au_id.id::bigint = v.uploader_id
         LEFT JOIN app_users au_tg ON au_id.id IS NULL AND au_tg.telegram_user_id = v.uploader_id
         WHERE v.message_id = $1 AND COALESCE(au_id.id, au_tg.id) IS NOT NULL LIMIT 1`,
        [message_id]
      ).then((vRes) => {
        const ownerId = vRes.rows[0]?.owner_id;
        if (ownerId && ownerId !== user_id) {
          createNotification(pool, {
            userId: ownerId,
            actorId: user_id,
            type: "comment",
            title: `${actorName} commented on your post`,
            body: notifBody,
            entityId: message_id,
            creatorUsername: actorHandle
          });
        }
      }).catch(() => {});
    }
  } catch (err) {
    res.status(500).json({ error: "Failed to post comment" });
  }
});

app.get("/api/comments/:message_id", async (req, res) => {
  try {
    const { message_id } = req.params;
    let userId = null;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      try {
        const decoded = jwt.verify(authHeader.split(" ")[1], JWT_SECRET);
        userId = decoded.id;
      } catch (e) {}
    }

    const { rows } = await pool.query(`
      SELECT 
        c.id,
        c.user_id,
        c.content, 
        c.parent_id,
        c.media_url,
        c.media_type,
        c.created_at, 
        COALESCE(c.likes_count, 0) as likes_count,
        u.username, 
        COALESCE(u.display_name, u.username) AS display_name,
        u.avatar_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        ${userId ? `EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = $2) AS user_liked,` : `false AS user_liked,`}
        ${userId ? `EXISTS(SELECT 1 FROM comment_dislikes cd WHERE cd.comment_id = c.id AND cd.user_id = $2) AS user_disliked` : `false AS user_disliked`}
      FROM comments c
      LEFT JOIN app_users u ON c.user_id = u.id
      WHERE c.message_id = $1
      ORDER BY c.created_at ASC
      LIMIT 250
    `, userId ? [message_id, userId] : [message_id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch comments" });
  }
});

app.delete("/api/comments/:comment_id", authenticateToken, async (req, res) => {
  const commentId = Number(req.params.comment_id);
  if (!commentId) return res.status(400).json({ error: "Invalid comment id" });
  try {
    const isAdminUser = req.user?.role === "admin";
    const delRes = await pool.query(
      `DELETE FROM comments
       WHERE id = $1 AND (user_id = $2 OR $3 = TRUE)
       RETURNING id, message_id`,
      [commentId, req.user.id, isAdminUser]
    );
    if (delRes.rowCount === 0) {
      return res.status(404).json({ error: "Comment not found or unauthorized" });
    }
    const msgId = delRes.rows[0].message_id;
    const countRes = await pool.query("SELECT COUNT(*)::INT AS cnt FROM comments WHERE message_id = $1", [msgId]);
    const remainingCount = Number(countRes.rows[0]?.cnt || 0);
    await pool.query("UPDATE videos SET comments_count = $1 WHERE message_id = $2", [remainingCount, msgId]);
    return res.json({ success: true, id: commentId, message_id: msgId, comments_count: remainingCount });
  } catch (err) {
    console.error("[DELETE COMMENT ERROR]", err.message);
    return res.status(500).json({ error: "Failed to delete comment" });
  }
});

app.post("/api/comments/:comment_id/like", authenticateToken, requireEmailVerified, async (req, res) => {
  try {
    const { comment_id } = req.params;
    const user_id = req.user.id;

    const existing = await pool.query(
      "SELECT 1 FROM comment_likes WHERE user_id = $1 AND comment_id = $2",
      [user_id, comment_id]
    );

    let user_liked = false;
    if (existing.rows.length > 0) {
      await pool.query(
        "DELETE FROM comment_likes WHERE user_id = $1 AND comment_id = $2",
        [user_id, comment_id]
      );
      await pool.query(
        "UPDATE comments SET likes_count = GREATEST(0, COALESCE(likes_count, 1) - 1) WHERE id = $1",
        [comment_id]
      );
      user_liked = false;
    } else {
      await pool.query(
        "INSERT INTO comment_likes (user_id, comment_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [user_id, comment_id]
      );
      await pool.query(
        "UPDATE comments SET likes_count = COALESCE(likes_count, 0) + 1 WHERE id = $1",
        [comment_id]
      );
      // Liking removes any existing dislike
      await pool.query(
        "DELETE FROM comment_dislikes WHERE user_id = $1 AND comment_id = $2",
        [user_id, comment_id]
      );
      user_liked = true;
    }

    const updated = await pool.query(
      "SELECT COALESCE(likes_count, 0) as likes_count FROM comments WHERE id = $1",
      [comment_id]
    );
    recordServerBehaviorEvent(pool, {
      req,
      userId: user_id,
      eventType: "comment_like",
      targetType: "comment",
      targetId: String(comment_id),
      valueNum: user_liked ? 1 : 0
    });
    res.json({ 
      success: true, 
      user_liked, 
      user_disliked: false, 
      likes_count: Number(updated.rows[0]?.likes_count || 0) 
    });
  } catch (err) {
    console.error("Failed to like comment:", err);
    res.status(500).json({ error: "Failed to toggle comment like" });
  }
});

app.post("/api/comments/:comment_id/dislike", authenticateToken, requireEmailVerified, async (req, res) => {
  try {
    const { comment_id } = req.params;
    const user_id = req.user.id;

    const existingDislike = await pool.query(
      "SELECT 1 FROM comment_dislikes WHERE user_id = $1 AND comment_id = $2",
      [user_id, comment_id]
    );

    let user_disliked = false;
    if (existingDislike.rows.length > 0) {
      // Toggle dislike off
      await pool.query(
        "DELETE FROM comment_dislikes WHERE user_id = $1 AND comment_id = $2",
        [user_id, comment_id]
      );
      user_disliked = false;
    } else {
      // Toggle dislike on
      await pool.query(
        "INSERT INTO comment_dislikes (user_id, comment_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [user_id, comment_id]
      );
      user_disliked = true;

      // Disliking removes any existing like and decrements likes_count
      const existingLike = await pool.query(
        "DELETE FROM comment_likes WHERE user_id = $1 AND comment_id = $2 RETURNING 1",
        [user_id, comment_id]
      );
      if (existingLike.rows.length > 0) {
        await pool.query(
          "UPDATE comments SET likes_count = GREATEST(0, COALESCE(likes_count, 1) - 1) WHERE id = $1",
          [comment_id]
        );
      }
    }

    const updated = await pool.query(
      "SELECT COALESCE(likes_count, 0) as likes_count FROM comments WHERE id = $1",
      [comment_id]
    );
    recordServerBehaviorEvent(pool, {
      req,
      userId: user_id,
      eventType: "comment_dislike",
      targetType: "comment",
      targetId: String(comment_id),
      valueNum: user_disliked ? 1 : 0
    });
    res.json({ 
      success: true, 
      user_disliked, 
      user_liked: false, 
      likes_count: Number(updated.rows[0]?.likes_count || 0) 
    });
  } catch (err) {
    console.error("Failed to dislike comment:", err);
    res.status(500).json({ error: "Failed to toggle comment dislike" });
  }
});

// 🟢 REPORT A VIDEO FOR ABUSE / COPYRIGHT / ILLEGAL CONTENT (Strictly Registered & Email Verified Only)
app.post("/api/videos/:message_id/report", authenticateToken, reportLimiter, async (req, res) => {
  try {
    const { message_id } = req.params;
    const { reason, details } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: "Please select a reason for reporting." });
    }

    // 🛑 STRICT REQUIREMENT: Only registered, email-verified accounts can report posts
    const reporterId = req.user?.id;
    if (!reporterId) {
      return res.status(401).json({ error: "Please log in to report content." });
    }

    const userRes = await pool.query(
      "SELECT id, username, email, COALESCE(email_verified, FALSE) as email_verified, role, is_banned FROM app_users WHERE id = $1",
      [reporterId]
    );

    if (userRes.rows.length === 0) {
      return res.status(401).json({ error: "Account not found. Please log in." });
    }

    const reporter = userRes.rows[0];
    if (reporter.is_banned) {
      return res.status(403).json({ error: "Your account is suspended." });
    }

    if (!reporter.email_verified && reporter.role !== "admin") {
      return res.status(403).json({
        error: "Only registered and email-verified accounts can report content. Please verify your email in Settings.",
        requires_email_verification: true
      });
    }

    const rawIp = req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "";
    const reporterIp = String(rawIp).split(",")[0].trim().slice(0, 50);
    const cleanReason = String(reason).trim().slice(0, 100);
    const cleanDetails = details ? String(details).trim().slice(0, 500) : "";

    // Verify video exists by message_id OR id
    const vidCheck = await pool.query(
      "SELECT id, message_id, flags_count FROM videos WHERE message_id = $1 OR id::text = $1 LIMIT 1",
      [message_id]
    );
    if (vidCheck.rows.length === 0) {
      return res.status(404).json({ error: "Video not found." });
    }

    const actualMessageId = vidCheck.rows[0].message_id;

    // 🛑 ANTI-ABUSE DEDUPLICATION: Check if this verified user has already reported this video
    const dupCheck = await pool.query(
      `SELECT id FROM video_reports 
       WHERE message_id = $1 AND reporter_id = $2::BIGINT LIMIT 1`,
      [actualMessageId, reporterId]
    );

    if (dupCheck.rows.length > 0) {
      return res.json({ 
        success: true, 
        message: "You have already submitted a report for this video. Our moderation team is reviewing it." 
      });
    }

    // Insert unique report
    await pool.query(
      `INSERT INTO video_reports (message_id, reporter_id, reporter_ip, reason, details, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')`,
      [actualMessageId, reporterId, reporterIp, cleanReason, cleanDetails]
    );

    // Increment flags_count on the video and flag automatically if threshold reached
    const updateRes = await pool.query(
      `UPDATE videos 
       SET flags_count = COALESCE(flags_count, 0) + 1,
           status = CASE WHEN COALESCE(flags_count, 0) + 1 >= 5 THEN 'flagged' ELSE status END
       WHERE message_id = $1 OR id::text = $1
       RETURNING flags_count, status`,
      [actualMessageId]
    );

    if (updateRes.rows.length > 0 && updateRes.rows[0].flags_count >= 5) {
      console.warn(`⚠️ [AUTO-MODERATION] Video ${actualMessageId} reached 5 authenticated flags and was flagged for moderation review.`);
    }

    recordServerBehaviorEvent(pool, {
      req,
      userId: reporterId,
      eventType: "report_submit",
      targetType: "video",
      targetId: String(actualMessageId),
      category: cleanReason
    });

    return res.json({ 
      success: true, 
      message: "Thank you. Your report has been submitted for moderation review." 
    });
  } catch (err) {
    console.error("[REPORT VIDEO ERROR]", err);
    return res.status(500).json({ error: "Failed to submit report. Please try again." });
  }
});

/* =======================================================
   🟢 BULLETPROOF THUMBNAIL ROUTE 
======================================================= */
const FALLBACK_THUMB_SVG = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%">
    <rect width="400" height="400" fill="#121214"/>
    <circle cx="200" cy="200" r="36" fill="rgba(255,255,255,0.06)"/>
    <polygon points="192,184 218,200 192,216" fill="rgba(255,255,255,0.3)"/>
  </svg>`
);

// 🟢 In-memory caches to eliminate redundant network & DB roundtrips under high concurrency
const existingR2Thumbs = new Set();
const ogThumbBufferCache = new Map();
const OG_THUMB_CACHE_MAX = 200;
const OG_THUMB_CACHE_TTL_MS = 3600 * 1000;
let fallbackRasterLogoCache = null;

function setOgThumbCache(key, entry) {
  if (ogThumbBufferCache.size >= OG_THUMB_CACHE_MAX) {
    const oldestKey = ogThumbBufferCache.keys().next().value;
    if (oldestKey !== undefined) ogThumbBufferCache.delete(oldestKey);
  }
  ogThumbBufferCache.set(key, { ...entry, expiresAt: Date.now() + OG_THUMB_CACHE_TTL_MS });
}

function getFallbackRasterLogo() {
  if (fallbackRasterLogoCache) return fallbackRasterLogoCache;
  const candidates = [
    path.join(__dirname, "../frontend/dist/logo-512.png"),
    "/var/www/videos/logo-512.png"
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        fallbackRasterLogoCache = { buffer: fs.readFileSync(p), contentType: "image/png" };
        return fallbackRasterLogoCache;
      }
    } catch (_) {}
  }
  return null;
}

async function fetchThumbnailBytes(video) {
  if (!video || !video.message_id) return null;
  const chatId = video.chat_id || "internal";
  const cacheKey = `${chatId}_${video.message_id}`;
  const cached = ogThumbBufferCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  // 1. Cloudflare Stream video
  if (video.cloudflare_id && video.cloudflare_id !== "none" && !video.cloudflare_id.startsWith("r2:")) {
    const cleanId = video.cloudflare_id.split("?")[0];
    try {
      const cfRes = await axios.get(`https://videodelivery.net/${cleanId}/thumbnails/thumbnail.jpg?time=1s&height=600`, {
        responseType: "arraybuffer",
        timeout: 5000
      });
      const entry = {
        buffer: Buffer.from(cfRes.data),
        contentType: cfRes.headers["content-type"] || "image/jpeg"
      };
      setOgThumbCache(cacheKey, entry);
      return entry;
    } catch (_) {}
  }

  // 2. Direct Cloudflare R2 GetObject (bypasses bucket.naijahomemade.com hotlink 403s)
  const r2KeysToTry = [`thumbs/${chatId}_${video.message_id}.jpg`];
  if (chatId !== "internal") {
    r2KeysToTry.push(`thumbs/internal_${video.message_id}.jpg`);
  }

  for (const r2Key of r2KeysToTry) {
    try {
      const r2Obj = await r2.send(new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: r2Key
      }));
      if (r2Obj?.Body) {
        const bytes = await r2Obj.Body.transformToByteArray();
        if (bytes && bytes.length > 0) {
          existingR2Thumbs.add(r2Key);
          const entry = {
            buffer: Buffer.from(bytes),
            contentType: r2Obj.ContentType || "image/jpeg"
          };
          setOgThumbCache(cacheKey, entry);
          return entry;
        }
      }
    } catch (_) {}
  }

  // 3. Fallback: Legacy Telegram thumb_file_id -> R2 backfill
  let thumbFileId = video.thumb_file_id;
  if (!thumbFileId) {
    try {
      const dbRes = await pool.query(
        "SELECT thumb_file_id FROM videos WHERE message_id = $1 AND ($2::text = '' OR chat_id = $2) LIMIT 1",
        [String(video.message_id), chatId || ""]
      );
      thumbFileId = dbRes.rows[0]?.thumb_file_id;
    } catch (_) {}
  }

  if (thumbFileId) {
    try {
      const fileRes = await axios.get(`${TELEGRAM_API}/getFile`, {
        params: { file_id: thumbFileId },
        timeout: 5000
      });
      if (fileRes.data?.result?.file_path) {
        const imageRes = await axios.get(`${TELEGRAM_FILE_API}/${fileRes.data.result.file_path}`, {
          responseType: "arraybuffer",
          timeout: 6000
        });
        const buffer = Buffer.from(imageRes.data);
        const primaryKey = `thumbs/${chatId}_${video.message_id}.jpg`;
        r2.send(new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: primaryKey,
          Body: buffer,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=31536000, immutable"
        }))
        .then(() => existingR2Thumbs.add(primaryKey))
        .catch(() => {});

        const entry = { buffer, contentType: "image/jpeg" };
        setOgThumbCache(cacheKey, entry);
        return entry;
      }
    } catch (_) {}
  }

  // 4. Last-resort FFmpeg repair for R2-hosted videos whose JPEG thumbnail was missed at upload
  let r2CloudId = video.cloudflare_id;
  if (!r2CloudId) {
    try {
      const dbRes = await pool.query(
        "SELECT cloudflare_id FROM videos WHERE message_id = $1 AND ($2::text = '' OR chat_id = $2) LIMIT 1",
        [String(video.message_id), chatId || ""]
      );
      r2CloudId = dbRes.rows[0]?.cloudflare_id;
    } catch (_) {}
  }
  if (r2CloudId && r2CloudId.startsWith("r2:")) {
    const r2VideoKey = r2CloudId.replace(/^r2:/, "");
    const primaryThumbKey = chatId === "internal"
      ? `thumbs/internal_${video.message_id}.jpg`
      : `thumbs/${chatId}_${video.message_id}.jpg`;
    const repaired = await ensureVideoThumbnailInR2(r2VideoKey, primaryThumbKey);
    if (repaired?.ok) {
      existingR2Thumbs.add(primaryThumbKey);
      if (repaired.buffer) {
        const entry = { buffer: repaired.buffer, contentType: "image/jpeg" };
        setOgThumbCache(cacheKey, entry);
        return entry;
      }
      try {
        const r2Obj = await r2.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: primaryThumbKey }));
        const bytes = await r2Obj?.Body?.transformToByteArray();
        if (bytes && bytes.length > 0) {
          const entry = { buffer: Buffer.from(bytes), contentType: r2Obj.ContentType || "image/jpeg" };
          setOgThumbCache(cacheKey, entry);
          return entry;
        }
      } catch (_) {}
    }
  }

  return null;
}

const handleOgThumbRequest = async (req, res) => {
  try {
    const rawId = String(req.params.identifier || "").trim();
    const cleanId = rawId.replace(/\.(jpg|jpeg|png|webp)$/i, "");
    if (!cleanId) {
      const fallback = getFallbackRasterLogo();
      if (fallback) {
        res.set({ "Content-Type": fallback.contentType, "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
        return res.send(fallback.buffer);
      }
      return res.status(404).end();
    }

    const dbRes = await pool.query(
      `SELECT id, chat_id, message_id, file_id, thumb_file_id, cloudflare_id
       FROM videos
       WHERE message_id = $1 OR id::text = $1
       LIMIT 1`,
      [cleanId]
    );

    if (dbRes.rows.length > 0) {
      const img = await fetchThumbnailBytes(dbRes.rows[0]);
      if (img && img.buffer) {
        res.set({
          "Content-Type": img.contentType || "image/jpeg",
          "Content-Length": img.buffer.length,
          "Cache-Control": "public, max-age=86400, s-maxage=604800, immutable",
          "Access-Control-Allow-Origin": "*"
        });
        return res.send(img.buffer);
      }
    }

    const fallback = getFallbackRasterLogo();
    if (fallback) {
      res.set({ "Content-Type": fallback.contentType, "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
      return res.send(fallback.buffer);
    }
    return res.status(404).end();
  } catch (err) {
    console.error("[OG-THUMB ERROR]", err.message);
    const fallback = getFallbackRasterLogo();
    if (fallback) {
      res.set({ "Content-Type": fallback.contentType, "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
      return res.send(fallback.buffer);
    }
    return res.status(500).end();
  }
};

app.get(["/og-thumb/:identifier", "/api/og-thumb/:identifier"], handleOgThumbRequest);

const handleThumbnailRequest = async (req, res) => {
  const { chat_id, message_id } = req.query;
  // If invalid request, return clean dark SVG fallback
  if (!chat_id || !message_id) {
    res.set({ "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" });
    return res.send(FALLBACK_THUMB_SVG);
  }

  const ua = req.headers["user-agent"] || "";
  const isRepairRequest = req.query.repair === "1";
  const isCrawlerOrNoReferer = isRepairRequest || BOT_UA_REGEX.test(ua) || !req.headers.referer;
  if (isCrawlerOrNoReferer) {
    try {
      const dbRes = await pool.query(
        "SELECT id, chat_id, message_id, thumb_file_id, cloudflare_id FROM videos WHERE chat_id=$1 AND message_id=$2 LIMIT 1",
        [chat_id, message_id]
      );
      const videoObj = dbRes.rows[0] || { chat_id, message_id };
      const img = await fetchThumbnailBytes(videoObj);
      if (img && img.buffer) {
        res.set({
          "Content-Type": img.contentType || "image/jpeg",
          "Content-Length": img.buffer.length,
          "Cache-Control": "public, max-age=86400, s-maxage=604800, immutable",
          "Access-Control-Allow-Origin": "*"
        });
        return res.send(img.buffer);
      }
      if (isRepairRequest) {
        return res.status(404).end();
      }
      const fallback = getFallbackRasterLogo();
      if (fallback) {
        res.set({ "Content-Type": fallback.contentType, "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
        return res.send(fallback.buffer);
      }
    } catch (_) {}
    if (isRepairRequest) {
      return res.status(404).end();
    }
  }
  
  const fileName = `thumbs/${chat_id}_${message_id}.jpg`;
  const r2PublicDomain = process.env.R2_PUBLIC_DOMAIN || 'https://bucket.naijahomemade.com';

  // 🟢 1. Fast-Path: If internal video or verified in R2, redirect to Cloudflare R2 CDN instantly (< 1ms)
  if (chat_id === "internal" || existingR2Thumbs.has(fileName)) {
    res.set({
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*"
    });
    return res.redirect(301, `${r2PublicDomain}/${fileName}`);
  }

  try {
    // 2. Check if already in R2 via fast HeadObjectCommand
    try {
      await r2.send(new HeadObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: fileName
      }));
      existingR2Thumbs.add(fileName);
      res.set({
        "Cache-Control": "public, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*"
      });
      return res.redirect(301, `${r2PublicDomain}/${fileName}`);
    } catch (r2Err) {
      // Not in R2 yet, fall through to Telegram DB fetch
    }

    // 3. Fetch from Telegram DB
    const dbRes = await pool.query(
      "SELECT thumb_file_id, cloudflare_id FROM videos WHERE chat_id=$1 AND message_id=$2 LIMIT 1", 
      [chat_id, message_id]
    );
    
    // If video is hosted on Cloudflare Stream, redirect to high-res Cloudflare thumbnail
    if (dbRes.rows[0]?.cloudflare_id && dbRes.rows[0].cloudflare_id !== "none" && !dbRes.rows[0].cloudflare_id.startsWith("r2:")) {
      const cleanId = dbRes.rows[0].cloudflare_id.split('?')[0];
      res.set({
        "Cache-Control": "public, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*"
      });
      return res.redirect(301, `https://videodelivery.net/${cleanId}/thumbnails/thumbnail.jpg?time=1s&height=600`);
    }

    if (!dbRes.rows.length || !dbRes.rows[0].thumb_file_id) {
      res.set({ "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" });
      return res.send(FALLBACK_THUMB_SVG);
    }

    // 4. Strict 5-second timeout on Telegram getFile and download to eliminate 504 timeouts
    const fileRes = await axios.get(`${TELEGRAM_API}/getFile`, { 
      params: { file_id: dbRes.rows[0].thumb_file_id },
      timeout: 5000 
    });
    const imageRes = await axios.get(`${TELEGRAM_FILE_API}/${fileRes.data.result.file_path}`, { 
      responseType: "arraybuffer",
      timeout: 6000 
    });
    const buffer = Buffer.from(imageRes.data);

    // 5. Upload to R2 in the background for all subsequent requests
    r2.send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: fileName,
      Body: buffer,
      ContentType: "image/jpeg",
      CacheControl: "public, max-age=31536000, immutable"
    }))
    .then(() => existingR2Thumbs.add(fileName))
    .catch(e => console.error("R2 Background Upload Failed:", e.message));

    res.set({
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*"
    });
    return res.send(buffer);

  } catch (err) {
    // Failsafe: return clean SVG placeholder with short cache so it retries without hanging
    res.set({ "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
    return res.send(FALLBACK_THUMB_SVG);
  }
};

app.get("/api/thumbnail", handleThumbnailRequest);
app.get("/thumbnail", handleThumbnailRequest);
app.get("/api/thumb", handleThumbnailRequest);
app.get("/thumb", handleThumbnailRequest);

/* =======================================================
   🟢 BULLETPROOF AVATAR ROUTE (Cached & Dynamic Telegram/TikTok SVG Generator)
======================================================= */
const AVATAR_GRADIENTS = [
  { name: "Sunset Coral",   start: "#FF5E62", end: "#FF9966" },
  { name: "Neon Violet",    start: "#8A2387", end: "#E94057" },
  { name: "Electric Blue",  start: "#2563EB", end: "#60A5FA" },
  { name: "Emerald Mint",   start: "#059669", end: "#34D399" },
  { name: "Vibrant Amber",  start: "#D97706", end: "#FBBF24" },
  { name: "Royal Violet",   start: "#7C3AED", end: "#A78BFA" },
  { name: "Aqua Cyan",      start: "#0891B2", end: "#22D3EE" },
  { name: "Rose Crimson",   start: "#E11D48", end: "#FB7185" },
  { name: "Indigo Dusk",    start: "#4F46E5", end: "#818CF8" },
  { name: "Warm Tangerine", start: "#EA580C", end: "#FB923C" },
];

function getBackendAvatarInitial(nameOrUser) {
  if (!nameOrUser) return "";
  let raw = "";
  if (typeof nameOrUser === "object") {
    raw = nameOrUser.display_name || nameOrUser.displayName || nameOrUser.username || "";
  } else {
    raw = String(nameOrUser);
  }
  const clean = raw.replace(/^[@#\s"'`]+/, "").trim();
  if (!clean || /^-?\d+$/.test(clean)) return "";
  const match = clean.match(/[\p{L}\p{N}]/u);
  if (match) return match[0].toUpperCase();
  const graphemes = Array.from(clean);
  return graphemes.length > 0 ? graphemes[0] : "";
}

function getBackendAvatarGradient(identifier) {
  if (identifier === null || identifier === undefined) return AVATAR_GRADIENTS[0];
  let index = 0;
  if (typeof identifier === "number" && !isNaN(identifier)) {
    index = Math.abs(identifier) % AVATAR_GRADIENTS.length;
  } else {
    const str = String(identifier).trim().toLowerCase();
    if (/^-?\d+$/.test(str)) {
      index = Math.abs(parseInt(str, 10)) % AVATAR_GRADIENTS.length;
    } else {
      let hash = 0;
      for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
      }
      index = Math.abs(hash) % AVATAR_GRADIENTS.length;
    }
  }
  return AVATAR_GRADIENTS[index] || AVATAR_GRADIENTS[0];
}

function generateBackendAvatarSvg(nameOrUser, identifier) {
  const initial = getBackendAvatarInitial(nameOrUser);
  const targetId = identifier || (typeof nameOrUser === "object" ? (nameOrUser.id || nameOrUser.username) : nameOrUser) || "user";
  const gradient = getBackendAvatarGradient(targetId);
  const gradId = `avg_${(gradient.name || "g").replace(/\s+/g, "_")}_${String(targetId).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}`;
  const isSilhouette = !initial || initial === "?";
  const content = isSilhouette
    ? `<path d="M50 48a14 14 0 1 0 0-28 14 14 0 0 0 0 28zm0 7c-13.3 0-26 7.4-26 19v4h52v-4c0-11.6-12.7-19-26-19z" fill="#ffffff" fill-opacity="0.95"/>`
    : `<text x="50%" y="53%" font-family="-apple-system, BlinkMacSystemFont, &apos;Segoe UI&apos;, Roboto, sans-serif" font-size="44" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="central">${initial}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <defs>
    <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${gradient.start}"/>
      <stop offset="100%" stop-color="${gradient.end}"/>
    </linearGradient>
  </defs>
  <circle cx="50" cy="50" r="50" fill="url(#${gradId})"/>
  ${content}
</svg>`;
}

const handleAvatarRequest = async (req, res) => {
  res.set({
    "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
    "Access-Control-Allow-Origin": "*"
  });

  let cleanStr = "";
  let userRow = null;
  let cacheKey = "";
  try {
    const rawId = req.query.user_id || req.query.username || req.query.channel;
    
    // Prevent bad requests from breaking the image
    if (!rawId || rawId === 'undefined' || rawId === 'null') {
      const fallbackSvg = generateBackendAvatarSvg("", "unknown");
      res.set({
        "Content-Type": "image/svg+xml",
        "Cache-Control": "public, max-age=300",
        "Access-Control-Allow-Origin": "*"
      });
      return res.send(fallbackSvg);
    }

    cleanStr = String(rawId).trim().replace(/^@/, "");

    // Map obsolete 1881815190 directly to the active Naija Homemade Telegram channel
    if (cleanStr === '1881815190' || cleanStr.toLowerCase() === 'naijahomemade') {
      cleanStr = '-1003971009997';
    }

    // 🟢 Canonical mapping for official creator @naijaxxx (ID: 458) -> Telegram channel -1004344719694
    // Crucial: Telegram public handle @naijaxxx belongs to an unrelated legacy channel (-1001254495917).
    // All avatar lookups for naijaxxx, 458, or @naijaxxx must strictly resolve to channel -1004344719694!
    if (cleanStr === '458' || cleanStr.toLowerCase() === 'naijaxxx') {
      cleanStr = '-1004344719694';
    }

    const versionParam = req.query.v || req.query.t || req.query._;
    cacheKey = versionParam ? `${cleanStr.toLowerCase()}_v${versionParam}` : cleanStr.toLowerCase();

    // 🟢 0. Ultra Fast-Path: In-memory image buffer cache hit (< 1ms instant delivery)
    const cachedBuf = avatarBufferCache.get(cacheKey);
    if (cachedBuf && cachedBuf.expiresAt > Date.now()) {
      res.set({
        "Content-Type": cachedBuf.contentType || "image/jpeg",
        "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable", 
        "Access-Control-Allow-Origin": "*"
      });
      return res.send(cachedBuf.buffer);
    }

    // 🟢 1. Fast-Path: In-memory redirect cache hit (1 hour TTL)
    const cached = avatarUrlCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.set({ "Cache-Control": versionParam ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400" : "no-cache, no-store, must-revalidate" });
      return res.redirect(cached.targetUrl);
    }

    const numericId = /^-?\d+$/.test(cleanStr) ? Number(cleanStr) : null;

    // Check if user exists in app_users and has a custom avatar_url
    try {
      const userRes = await pool.query(
        `SELECT id, username, telegram_user_id, source_channel, avatar_url, creator_bio, display_name 
         FROM app_users 
         WHERE ${numericId !== null 
           ? "((id = $1::BIGINT OR telegram_user_id = $1::BIGINT OR source_channel = $2) OR (username IS NOT NULL AND LOWER(username) = LOWER($2)))" 
           : "((username IS NOT NULL AND LOWER(username) = LOWER($1)) OR source_channel = $1)"} 
         LIMIT 1`,
        numericId !== null ? [numericId, cleanStr] : [cleanStr]
      );
      if (userRes.rows.length > 0) {
        userRow = userRes.rows[0];
        if (userRow.avatar_url && 
            !userRow.avatar_url.includes('/api/avatar') && 
            !userRow.avatar_url.includes('/avatar?') &&
            !userRow.avatar_url.includes('default-avatar')) {

          // 🟢 1a. If avatar is stored in R2, stream image buffer directly to eliminate Cloudflare WAF Hotlink blocks
          if (userRow.avatar_url.includes('/avatars/')) {
            const avatarFilename = userRow.avatar_url.split('/avatars/').pop().split('?')[0];
            const r2Key = `avatars/${avatarFilename}`;
            try {
              const getObj = await r2.send(new GetObjectCommand({
                Bucket: process.env.R2_BUCKET_NAME || "videos-bucket",
                Key: r2Key
              }));
              const chunks = [];
              for await (const chunk of getObj.Body) chunks.push(chunk);
              const imgBuf = Buffer.concat(chunks);
              const contentType = getObj.ContentType || "image/jpeg";
              
              const entry = { buffer: imgBuf, contentType, expiresAt: Date.now() + 86400000 };
              avatarBufferCache.set(cacheKey, entry);
              avatarBufferCache.set(cleanStr.toLowerCase(), entry);
              if (numericId !== null) avatarBufferCache.set(String(numericId), entry);

              res.set({
                "Content-Type": contentType,
                "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable",
                "Access-Control-Allow-Origin": "*"
              });
              return res.send(imgBuf);
            } catch (r2Err) {
              console.warn(`[AVATAR R2 FETCH FAIL] ${r2Key}:`, r2Err.message);
            }
          }

          // 🟢 1b. For external URLs (Google OAuth), redirect with short edge TTL unless explicitly versioned
          const edgeTtl = versionParam ? 604800 : 0;
          avatarUrlCache.set(cacheKey, { targetUrl: userRow.avatar_url, expiresAt: Date.now() + 300000 });
          res.set({ "Cache-Control": versionParam ? `public, max-age=86400, s-maxage=${edgeTtl}` : "no-cache, no-store, must-revalidate" });
          return res.redirect(userRow.avatar_url);
        }
      }
    } catch (dbErr) {
      // Ignore DB error and proceed to R2 / Telegram lookup
    }

    // 🟢 2. R2 Durable Cache Lookup FIRST (prevents Telegram flood/timeouts after PM2 restarts!)
    const r2KeyCandidates = [];
    for (const alias of [userRow?.source_channel, userRow?.telegram_user_id, userRow?.username, cleanStr]) {
      if (!alias) continue;
      const safeKey = String(alias).replace(/[^a-zA-Z0-9_-]/g, "_");
      const candidateKey = `avatars/creator_${safeKey}.jpg`;
      if (!r2KeyCandidates.includes(candidateKey)) r2KeyCandidates.push(candidateKey);
    }

    for (const r2Key of r2KeyCandidates) {
      try {
        const getObj = await r2.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME || "videos-bucket", Key: r2Key }));
        if (getObj && getObj.Body) {
          const chunks = [];
          for await (const chunk of getObj.Body) chunks.push(chunk);
          const imgBuf = Buffer.concat(chunks);
          if (imgBuf.length > 100) {
            const contentType = getObj.ContentType || "image/jpeg";
            const entry = { buffer: imgBuf, contentType, expiresAt: Date.now() + 86400000 };
            avatarBufferCache.set(cacheKey, entry);
            avatarBufferCache.set(cleanStr.toLowerCase(), entry);
            if (numericId !== null) avatarBufferCache.set(String(numericId), entry);
            res.set({
              "Content-Type": contentType,
              "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable",
              "Access-Control-Allow-Origin": "*"
            });
            return res.send(imgBuf);
          }
        }
      } catch (_) {}
    }

    // Determine candidate identifiers to query on Telegram
    const candidates = [];
    if (cleanStr === '-1004344719694' || userRow?.username?.toLowerCase() === 'naijaxxx' || String(userRow?.id) === '458') {
      candidates.push('-1004344719694');
    } else {
      if (userRow?.source_channel) candidates.push(userRow.source_channel);
      if (userRow?.telegram_user_id) candidates.push(String(userRow.telegram_user_id));
      if (numericId !== null) candidates.push(String(numericId));
      if (userRow?.username && !userRow.username.startsWith("tg_")) candidates.push(`@${userRow.username}`);
      if (cleanStr.startsWith("@") || cleanStr.startsWith("http")) candidates.push(cleanStr);
      else if (numericId === null) candidates.push(`@${cleanStr}`);
    }

    let fileId = null;
    let foundChatData = null;

    for (const target of candidates) {
      const chatRes = await fetchTelegramChat(target);
      if (chatRes.ok && chatRes.data) {
        foundChatData = chatRes.data;
        if (chatRes.data.photo) {
          fileId = chatRes.data.photo.big_file_id || chatRes.data.photo.small_file_id;
          break;
        }
      }
    }

    // If channel photo not found, and we have a positive user ID, try getUserProfilePhotos
    const targetUserId = userRow?.telegram_user_id || (numericId && numericId > 0 ? numericId : null);
    if (!fileId && targetUserId && Number(targetUserId) > 0) {
      try {
        const photosRes = await axios.get(`${TELEGRAM_API}/getUserProfilePhotos`, {
          params: { user_id: targetUserId, limit: 1 },
          timeout: 4000
        });
        const photos = photosRes.data?.result?.photos;
        if (photos && photos.length > 0) {
          fileId = photos[0][photos[0].length - 1]?.file_id || photos[0][0]?.file_id;
        }
      } catch (e) {}
    }

    // If bio was returned from getChat and userRow has generic/empty bio, update in background
    if (userRow && foundChatData) {
      const newBio = foundChatData.description || foundChatData.bio;
      if (newBio && !isAiRefusal(newBio) && (!userRow.creator_bio || isAiRefusal(userRow.creator_bio) || userRow.creator_bio.startsWith("Official creator channel") || userRow.creator_bio.startsWith("Official Telegram channel"))) {
        pool.query("UPDATE app_users SET creator_bio = $1 WHERE id = $2", [newBio.trim().slice(0, 500), userRow.id]).catch(() => {});
      }
    }

    if (!fileId) {
      const displayNameOrUname = userRow?.display_name || userRow?.username || (/^-?\d+$/.test(cleanStr) ? "" : cleanStr);
      const targetId = userRow?.id || cleanStr;
      const dynamicSvg = generateBackendAvatarSvg(displayNameOrUname, targetId);
      res.set({
        "Content-Type": "image/svg+xml",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Access-Control-Allow-Origin": "*"
      });
      return res.send(dynamicSvg);
    }

    const fileRes = await axios.get(`${TELEGRAM_API}/getFile`, { params: { file_id: fileId }, timeout: 5000 });
    const imageRes = await axios.get(`${TELEGRAM_FILE_API}/${fileRes.data.result.file_path}`, { responseType: "arraybuffer", timeout: 6000 });
    const imageBuffer = Buffer.from(imageRes.data);

    // Cache image buffer in memory for 24 hours under all known aliases
    const bufferEntry = { buffer: imageBuffer, contentType: "image/jpeg", expiresAt: Date.now() + 86400000 };
    avatarBufferCache.set(cacheKey, bufferEntry);
    avatarBufferCache.set(cleanStr.toLowerCase(), bufferEntry);
    if (numericId !== null) avatarBufferCache.set(String(numericId), bufferEntry);
    if (userRow?.telegram_user_id) avatarBufferCache.set(String(userRow.telegram_user_id), bufferEntry);
    if (userRow?.username) avatarBufferCache.set(userRow.username.toLowerCase(), bufferEntry);
    if (userRow?.source_channel) avatarBufferCache.set(userRow.source_channel.toLowerCase(), bufferEntry);
    if (cleanStr === '-1004344719694' || userRow?.username?.toLowerCase() === 'naijaxxx' || String(userRow?.id) === '458') {
      avatarBufferCache.set('naijaxxx', bufferEntry);
      avatarBufferCache.set('@naijaxxx', bufferEntry);
      avatarBufferCache.set('458', bufferEntry);
      avatarBufferCache.set('-1004344719694', bufferEntry);
    }

    // Persist fetched Telegram avatar to R2 in background so future cold starts never fail
    if (r2KeyCandidates.length > 0 && imageBuffer.length > 100) {
      r2.send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME || "videos-bucket",
        Key: r2KeyCandidates[0],
        Body: imageBuffer,
        ContentType: "image/jpeg",
        CacheControl: "public, max-age=604800"
      })).catch(() => {});
    }

    res.set({
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable", 
      "Access-Control-Allow-Origin": "*"
    });
    return res.send(imageBuffer);
  } catch (err) {
    // Never cache transient fallback SVGs on Cloudflare Edge, and never extract "1" from -100... channel IDs
    const displayNameOrUname = userRow?.display_name || userRow?.username || (/^-?\d+$/.test(cleanStr) ? "" : cleanStr);
    const targetId = userRow?.id || cleanStr || "user";
    const fallbackSvg = generateBackendAvatarSvg(displayNameOrUname, targetId);
    res.set({
      "Content-Type": "image/svg+xml",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Access-Control-Allow-Origin": "*"
    });
    return res.send(fallbackSvg);
  }
};

app.get("/avatar", handleAvatarRequest);
app.get("/avatar.jpg", handleAvatarRequest);
app.get("/api/avatar", handleAvatarRequest);
app.get("/api/avatar.jpg", handleAvatarRequest);

/* =======================================================
   DIRECT AVATAR STREAMING FROM R2
   GET /avatars/:filename
   Direct origin delivery bypassing Cloudflare WAF Hotlink Protection
======================================================= */
app.get("/avatars/:filename", async (req, res) => {
  const filename = String(req.params.filename || "").replace(/[^a-zA-Z0-9_.-]/g, "");
  if (!filename) return res.status(404).send("Not found");

  const cacheKey = `avatars/${filename}`.toLowerCase();
  const cached = avatarBufferCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.set({
      "Content-Type": cached.contentType || "image/jpeg",
      "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable",
      "Access-Control-Allow-Origin": "*"
    });
    return res.send(cached.buffer);
  }

  try {
    const getObj = await r2.send(new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME || "videos-bucket",
      Key: `avatars/${filename}`
    }));
    const chunks = [];
    for await (const chunk of getObj.Body) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    const contentType = getObj.ContentType || "image/jpeg";

    avatarBufferCache.set(cacheKey, { buffer: buf, contentType, expiresAt: Date.now() + 86400000 });

    res.set({
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=604800, s-maxage=2592000, immutable",
      "Access-Control-Allow-Origin": "*"
    });
    return res.send(buf);
  } catch (err) {
    const fallbackSvg = generateBackendAvatarSvg(filename.slice(0, 4), filename);
    res.set({
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*"
    });
    return res.send(fallbackSvg);
  }
});

/* =====================
   ROBOTS.TXT
===================== */
app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.send(`User-agent: *
Allow: /
Allow: /v/
Allow: /explore
Disallow: /api/
Disallow: /status
Disallow: /admin
Disallow: /login
Disallow: /*?token=*
Disallow: /*?legal=*

Sitemap: https://naijahomemade.com/sitemap.xml
`);
});

/* =======================================================
   DYNAMIC SITEMAP.XML (GOOGLE VIDEO SITEMAP SPECIFICATION)
======================================================= */
let sitemapCache = { xml: null, expires: 0 };

app.get('/sitemap.xml', async (req, res) => {
  try {
    if (sitemapCache.xml && Date.now() < sitemapCache.expires) {
      res.header('Content-Type', 'application/xml');
      res.header('Cache-Control', 'public, max-age=3600');
      return res.send(sitemapCache.xml);
    }

    const result = await pool.query(`
      SELECT message_id, chat_id, cloudflare_id, caption, category, views, created_at, seo_description
      FROM videos 
      WHERE (status = 'ready' OR status IS NULL)
        AND (category IS NULL OR category != 'premium')
      ORDER BY created_at DESC 
      LIMIT 5000
    `);

    const baseUrl = process.env.FRONTEND_URL || 'https://naijahomemade.com';
    const apiBaseUrl = process.env.API_BASE_URL || 'https://naijahomemade.com';
    const publicDomain = process.env.R2_PUBLIC_DOMAIN || 'https://bucket.naijahomemade.com';

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n`;

    // Static & Category landing pages (Free public sections only)
    const staticPages = [
      { loc: `${baseUrl}/`, changefreq: 'hourly', priority: '1.0' },
      { loc: `${baseUrl}/explore`, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/?cat=hotties`, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/?cat=knacks`, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/?cat=baddies`, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/?cat=trends`, changefreq: 'daily', priority: '0.9' }
    ];

    staticPages.forEach(p => {
      xml += `  <url>\n`;
      xml += `    <loc>${p.loc}</loc>\n`;
      xml += `    <changefreq>${p.changefreq}</changefreq>\n`;
      xml += `    <priority>${p.priority}</priority>\n`;
      xml += `  </url>\n`;
    });

    result.rows.forEach(video => {
      const thumbUrl = getSeoThumbnailUrl(video, baseUrl);

      const safeCategory = video.category
        ? video.category.charAt(0).toUpperCase() + video.category.slice(1)
        : 'Video';

      const title = (video.caption
        ? `${video.caption} | Trending Naija ${safeCategory}`
        : `Nigerian Homemade ${safeCategory} Video`).slice(0, 100);

      const desc = (video.seo_description || video.caption
        ? `${video.caption} - Watch exclusive Nigerian homemade ${safeCategory} videos.`
        : `Watch exclusive Nigerian homemade ${safeCategory} videos on NaijaHomemade.`).slice(0, 2048);

      const pubDate = new Date(video.created_at || Date.now()).toISOString();
      const viewCount = Math.max(0, parseInt(video.views, 10) || 0);

      let contentLocXml = '';
      if (video.cloudflare_id && video.cloudflare_id !== 'none') {
        let contentUrl = '';
        if (video.cloudflare_id.startsWith('r2:')) {
          const r2Key = video.cloudflare_id.replace('r2:', '');
          contentUrl = `${publicDomain}/${r2Key}`;
        } else {
          const cleanId = video.cloudflare_id.split('?')[0];
          contentUrl = `https://videodelivery.net/${cleanId}/manifest/video.m3u8`;
        }
        if (contentUrl) {
          contentLocXml = `      <video:content_loc>${escapeXml(contentUrl)}</video:content_loc>\n`;
        }
      }

      xml += `  <url>\n`;
      xml += `    <loc>${baseUrl}/v/${video.message_id}</loc>\n`;
      xml += `    <lastmod>${pubDate}</lastmod>\n`;
      xml += `    <changefreq>never</changefreq>\n`;
      xml += `    <priority>0.8</priority>\n`;
      xml += `    <video:video>\n`;
      xml += `      <video:thumbnail_loc>${escapeXml(thumbUrl)}</video:thumbnail_loc>\n`;
      xml += `      <video:title>${escapeXml(title)}</video:title>\n`;
      xml += `      <video:description>${escapeXml(desc)}</video:description>\n`;
      if (contentLocXml) {
        xml += contentLocXml;
      }
      xml += `      <video:player_loc allow_embed="yes" autoplay="ap=1">${baseUrl}/embed/${video.message_id}</video:player_loc>\n`;
      xml += `      <video:view_count>${viewCount}</video:view_count>\n`;
      xml += `      <video:publication_date>${pubDate}</video:publication_date>\n`;
      xml += `      <video:family_friendly>no</video:family_friendly>\n`;
      xml += `      <video:category>${escapeXml(safeCategory)}</video:category>\n`;
      xml += `    </video:video>\n`;
      xml += `  </url>\n`;
    });

    xml += `</urlset>`;

    sitemapCache = {
      xml,
      expires: Date.now() + 3600 * 1000 // 1 hour TTL
    };

    res.header('Content-Type', 'application/xml');
    res.header('Cache-Control', 'public, max-age=3600');
    res.send(xml);
  } catch (err) {
    console.error('Sitemap error:', err);
    res.status(500).end();
  }
});

/* =======================================================
   ⚡ FAST SERVER-SIDE BOT SEO INJECTOR (ROOT & CATEGORIES)
   Intercepts search crawlers and social link scrapers in <15ms
   without 15-second headless Chromium rendering lag.
======================================================= */
const BOT_UA_REGEX = /googlebot|bingbot|yandex|baiduspider|twitterbot|facebookexternalhit|rogerbot|linkedinbot|embedly|quora link preview|showyoubot|outbrain|pinterest\/0\.|pinterestbot|slackbot|vkshare|w3c_validator|whatsapp|telegrambot|applebot|exobot|discordbot/i;

app.use((req, res, next) => {
  const ua = req.headers['user-agent'] || '';
  const isBot = BOT_UA_REGEX.test(ua) || req.query._escaped_fragment_ !== undefined;

  if (!isBot) return next();

  // Intercept root, /explore, and public legal policy paths
  const legalPaths = ['/privacy', '/privacy-policy', '/terms', '/terms-of-service', '/tos', '/dmca', '/2257', '/about', '/contact', '/cookies'];
  if (req.path !== '/' && req.path !== '/explore' && !legalPaths.includes(req.path)) {
    return next();
  }

  try {
    const frontendUrl = process.env.FRONTEND_URL || 'https://naijahomemade.com';
    const appName = process.env.APP_NAME || 'NaijaHomemade';
    let pageTitle = 'Naija Homemade Videos - NaijaPorn & Trending Nigerian Creators | Naijahomemade';
    let description = 'Watch Best Naija Homemade porn videos for free on Naijahomemade.com. Discover high quality Most Relevant Naija XXX movies, leaks, and verified creator clips.';
    let canonicalUrl = `${frontendUrl}/`;
    let robots = 'index, follow, max-image-preview:large, max-video-preview:-1';

    if (req.path === '/privacy' || req.path === '/privacy-policy') {
      pageTitle = 'Privacy Policy - NaijaHomemade';
      description = 'Official Privacy Notice and data protection policies for NaijaHomemade.';
      canonicalUrl = `${frontendUrl}/privacy`;
    } else if (req.path === '/terms' || req.path === '/terms-of-service' || req.path === '/tos') {
      pageTitle = 'Terms of Service - NaijaHomemade';
      description = 'Official Terms of Service and user agreement for NaijaHomemade.';
      canonicalUrl = `${frontendUrl}/terms`;
    } else if (req.path === '/about') {
      pageTitle = 'About Us - NaijaHomemade';
      description = 'Learn about NaijaHomemade, the premier African video creator platform and streaming community.';
      canonicalUrl = `${frontendUrl}/about`;
    } else if (req.path === '/explore') {
      pageTitle = 'Explore Trending Nigerian Homemade Videos & Creators | NaijaHomemade';
      description = 'Discover and stream trending Nigerian creators, verified models, and exclusive homemade videos on NaijaHomemade.';
      canonicalUrl = `${frontendUrl}/explore`;
    } else {
      const cat = req.query.cat ? String(req.query.cat).toLowerCase() : '';
      if (cat === 'hotties') {
        pageTitle = 'Trending Naija Hotties Videos | NaijaHomemade';
        description = 'Watch trending Nigerian hotties videos, spicy amateur clips, and exclusive creators on NaijaHomemade.';
        canonicalUrl = `${frontendUrl}/?cat=hotties`;
      } else if (cat === 'knacks') {
        pageTitle = 'Naija Knacks Videos - Explicit Nigerian Homemade Clips | NaijaHomemade';
        description = 'Stream the best Naija knacks, adult Nigerian homemade videos, and explicit creator uploads on NaijaHomemade.';
        canonicalUrl = `${frontendUrl}/?cat=knacks`;
      } else if (cat === 'baddies') {
        pageTitle = 'Exclusive Naija Baddies Videos | NaijaHomemade';
        description = 'Watch verified Naija baddies, trending hot models, and exclusive adult content on NaijaHomemade.';
        canonicalUrl = `${frontendUrl}/?cat=baddies`;
      } else if (cat === 'trends') {
        pageTitle = 'Latest Naija Trends & Viral Videos | NaijaHomemade';
        description = 'Catch up on the latest viral Nigerian trends, homemade leaks, and trending adult creator clips on NaijaHomemade.';
        canonicalUrl = `${frontendUrl}/?cat=trends`;
      } else if (cat === 'premium') {
        pageTitle = 'VIP Premium Nigerian Creators & Videos | NaijaHomemade';
        description = 'Access VIP premium content from top verified Nigerian homemade creators and exclusive series on NaijaHomemade.';
        canonicalUrl = `${frontendUrl}/?cat=premium`;
        robots = 'noindex, follow';
      }
    }

    const schema = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          '@id': `${frontendUrl}/#website`,
          url: frontendUrl,
          name: appName,
          description: 'Watch Best Naija Homemade porn videos for free on Naijahomemade.com.',
          potentialAction: {
            '@type': 'SearchAction',
            target: `${frontendUrl}/?search={search_term_string}`,
            'query-input': 'required name=search_term_string'
          }
        },
        {
          '@type': 'Organization',
          '@id': `${frontendUrl}/#organization`,
          name: appName,
          url: frontendUrl,
          logo: `${frontendUrl}/logo-512.png?v=3`
        }
      ]
    };

    const seoTags = buildSeoTags({
      pageTitle,
      description,
      thumbUrl: `${frontendUrl}/logo-512.png?v=3`,
      canonicalUrl,
      appName,
      schema,
      isVideo: false,
      robots
    });

    let html = getTemplate();
    if (/<\/head>/i.test(html)) {
      html = stripDefaultSeoTags(html).replace('</head>', seoTags);
      if (req.path === '/privacy' || req.path === '/privacy-policy') {
        html = html.replace('<div id="root"></div>', `<div id="root">${getPrivacyHtml()}</div>`);
      } else if (req.path === '/terms' || req.path === '/terms-of-service' || req.path === '/tos') {
        html = html.replace('<div id="root"></div>', `<div id="root">${getTermsHtml()}</div>`);
      } else if (req.path === '/about') {
        html = html.replace('<div id="root"></div>', `<div id="root">${getAboutHtml()}</div>`);
      }
      return res.send(html);
    }
  } catch (err) {
    console.error('Fast Bot SEO error:', err.message);
  }

  next();
});

/* =======================================================
   🤖 PRERENDER MIDDLEWARE (SELF-HOSTED FALLBACK)
======================================================= */
// 1. Point it to your new local engine
prerender.set('prerenderServiceUrl', 'https://codedloud.com/');

// 2. Add the bots you want to trigger the renderer
prerender.crawlerUserAgents.push('ExoBot');
prerender.crawlerUserAgents.push('exobot');
prerender.crawlerUserAgents.push('TelegramBot');
prerender.crawlerUserAgents.push('Twitterbot');

// 3. Use the middleware
app.use(prerender);

/* =======================================================
   SERVE THE COMPILED FRONTEND
======================================================= */
app.use(express.static(path.join(__dirname, '../frontend/dist'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

// 🟢 SSR for Google OAuth verification, Trust & Safety reviewers, and legal crawlers
app.get(['/privacy', '/privacy-policy', '/terms', '/terms-of-service', '/tos', '/about'], (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  try {
    let html = getTemplate();
    if (req.path === '/privacy' || req.path === '/privacy-policy') {
      html = html.replace('<div id="root"></div>', `<div id="root">${getPrivacyHtml()}</div>`);
    } else if (req.path === '/terms' || req.path === '/terms-of-service' || req.path === '/tos') {
      html = html.replace('<div id="root"></div>', `<div id="root">${getTermsHtml()}</div>`);
    } else if (req.path === '/about') {
      html = html.replace('<div id="root"></div>', `<div id="root">${getAboutHtml()}</div>`);
    }
    res.setHeader('Content-Type', 'text/html; charset=UTF-8');
    return res.send(html);
  } catch (err) {
    res.sendFile(path.join(__dirname, '../frontend/dist', 'index.html'));
  }
});

// 🟢 301 Permanent Redirect for crawler/bot .php requests (e.g. /venor.php) to preserve Google Search SEO
app.get(/\.php$/i, (req, res) => {
  return res.redirect(301, '/');
});

app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(__dirname, '../frontend/dist', 'index.html'));
});

/* =======================================================
   🛡️ ENCRYPTED CLOUDFLARE R2 DATABASE BACKUPS (AES-256-GCM)
======================================================= */
async function backupDatabaseToR2() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `db-backup-${timestamp}.dump`;
  const localBackupPath = path.join(__dirname, fileName);

  console.log(`📦 [DB BACKUP] Starting automated encrypted PostgreSQL backup...`);

  try {
    // 1. Execute pg_dump directly using existing connection string
    await execPromise(`pg_dump "${process.env.DATABASE_URL}" -F c -f "${localBackupPath}"`);
    console.log(`✅ [DB BACKUP] Local dump successful. Encrypting with AES-256-GCM...`);

    // 2. Cryptographic Encryption: Derive 256-bit key from server secret
    const secretSeed = process.env.BACKUP_ENCRYPTION_KEY || process.env.JWT_SECRET || "secure_backup_salt_naijahomemade_2026";
    const encKey = crypto.createHash("sha256").update(secretSeed).digest();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);

    const dumpBuffer = fs.readFileSync(localBackupPath);
    const encrypted = Buffer.concat([cipher.update(dumpBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();

    // Binary layout: [IV (16 bytes)] + [AuthTag (16 bytes)] + [Encrypted Dump]
    const encryptedPayload = Buffer.concat([iv, authTag, encrypted]);

    // High-entropy 192-bit unguessable path to prevent bucket scanning
    const secureFolder = crypto.randomBytes(24).toString("hex");
    const r2Key = `database_backups/${secureFolder}/${fileName}.enc`;

    await r2.send(new PutObjectCommand({
      Bucket: process.env.R2_BACKUP_BUCKET || process.env.R2_BUCKET_NAME,
      Key: r2Key,
      Body: encryptedPayload,
      ContentType: "application/octet-stream", 
    }));

    console.log(`✅ [DB BACKUP] AES-256-GCM encrypted backup securely stored in R2: ${r2Key}`);

  } catch (error) {
    console.error(`❌ [DB BACKUP] Fatal backup error:`, error.message);
  } finally {
    // 3. Bulletproof Cleanup: Always wipe the local plain file to prevent SSD exposure
    if (fs.existsSync(localBackupPath)) {
      fs.unlinkSync(localBackupPath);
      console.log(`🧹 [DB BACKUP] Local temporary file removed.`);
    }
  }
}

// 🟢 Schedule the backup to run automatically at 3:00 AM every single day
cron.schedule("0 3 * * *", () => {
  backupDatabaseToR2();
});

// 🟢 Daily AI UX-Friction & Error Brief (08:30 UTC daily)
cron.schedule("30 8 * * *", () => {
  void generateDailyUxFrictionBrief();
});

// 🟢 Daily R2 Story Pruner (04:15 UTC daily): cleans expired (>7d) unhighlighted automated stories
cron.schedule("15 4 * * *", () => {
  pruneExpiredUnhighlightedStories(pool, { graceDays: 7, maxDelete: 1500 }).catch((err) => {
    console.warn("⚠️ [STORY PRUNER] Scheduled sweep error:", err.message);
  });
});

// 🟢 Crypto Reconciliation & Expiry Sweep (every 10m): recovers missed IPNs and closes expired invoices
cron.schedule("*/10 * * * *", () => {
  reconcilePendingCryptoTransactions(pool, { lookbackDays: 30, batchLimit: 250 }).catch((err) => {
    console.warn("⚠️ [CRYPTO RECONCILE] Scheduled sweep error:", err.message);
  });
});

// 🧹 Upload Session Orphan Sweeper (every 15m): purges abandoned/rejected R2 uploads so storage never bloats
cron.schedule("*/15 * * * *", () => {
  pruneOrphanedUploadSessions(pool, { batchLimit: 200, graceMinutes: 10 }).catch((err) => {
    console.warn("⚠️ [UPLOAD ORPHAN SWEEPER] Scheduled sweep error:", err.message);
  });
});

const PORT = process.env.PORT || 3000;
await initDatabase();
app.listen(PORT, () => {
  console.log(`🚀 Server running on PORT ${PORT}`);
  setTimeout(() => {
    reconcilePendingCryptoTransactions(pool, { lookbackDays: 45, batchLimit: 350 }).catch((err) => {
      console.warn("⚠️ [CRYPTO RECONCILE] Startup sweep warning:", err.message);
    });
  }, 45000);
});